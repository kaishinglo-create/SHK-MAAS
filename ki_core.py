#!/usr/bin/env python3
"""Lokale KI-Verbrauchsverwaltung für MAAS SHK Office."""
import argparse
import datetime as dt
import hmac
import json
import secrets
import sqlite3
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parent
BERLIN = ZoneInfo("Europe/Berlin")
MODULES = ("Backoffice", "Kundendienst", "Monteur-App", "Einkauf", "Wartung", "Telefonassistenz")

def now():
    return dt.datetime.now(BERLIN)

def integer(value, minimum=0):
    if type(value) is not int or not minimum <= value <= 1_000_000_000:
        raise ValueError(f"Ganzzahl zwischen {minimum} und 1000000000 erforderlich.")
    return value

def connect(path):
    db = sqlite3.connect(path, timeout=10)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys=ON")
    return db

def init(path):
    with connect(path) as db:
        db.executescript("""
        CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY CHECK(id=1), quota INTEGER NOT NULL);
        INSERT OR IGNORE INTO settings VALUES (1, 100000);
        CREATE TABLE IF NOT EXISTS members (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, quota INTEGER);
        CREATE TABLE IF NOT EXISTS usage (id INTEGER PRIMARY KEY, member_id INTEGER NOT NULL REFERENCES members(id),
          module TEXT NOT NULL, tokens INTEGER NOT NULL CHECK(tokens>0), month TEXT NOT NULL, created TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY, action TEXT NOT NULL, detail TEXT NOT NULL, created TEXT NOT NULL);
        """)

def log(db, action, detail):
    db.execute("INSERT INTO audit(action,detail,created) VALUES (?,?,?)", (action, detail, now().isoformat(timespec="seconds")))

def snapshot(path):
    date = now()
    month = date.strftime("%Y-%m")
    with connect(path) as db:
        quota = db.execute("SELECT quota FROM settings WHERE id=1").fetchone()[0]
        used = db.execute("SELECT COALESCE(SUM(tokens),0) FROM usage WHERE month=?", (month,)).fetchone()[0]
        members = [dict(r) for r in db.execute("""SELECT m.id,m.name,m.quota,COALESCE(SUM(u.tokens),0) AS used
          FROM members m LEFT JOIN usage u ON u.member_id=m.id AND u.month=? GROUP BY m.id ORDER BY m.name""", (month,))]
        modules = [dict(r) for r in db.execute("SELECT module,SUM(tokens) AS used FROM usage WHERE month=? GROUP BY module ORDER BY used DESC", (month,))]
        audit = [dict(r) for r in db.execute("SELECT action,detail,created FROM audit ORDER BY id DESC LIMIT 50")]
    next_month = (date.replace(day=28) + dt.timedelta(days=4)).replace(day=1)
    return dict(month=month, next_month=next_month.date().isoformat(), quota=quota, used=used,
                percent=round(100*used/quota, 1) if quota else None, members=members, modules=modules, audit=audit, available_modules=MODULES)

def change(path, action, data):
    if not isinstance(data, dict):
        raise ValueError("JSON-Objekt erforderlich.")
    with connect(path) as db:
        db.execute("BEGIN IMMEDIATE")
        if action == "quota":
            quota = integer(data.get("quota"))
            db.execute("UPDATE settings SET quota=? WHERE id=1", (quota,))
            log(db, "Kontingent geändert", str(quota))
        elif action == "member":
            name = data.get("name", "")
            if not isinstance(name, str) or not name.strip() or len(name.strip()) > 80:
                raise ValueError("Name mit höchstens 80 Zeichen erforderlich.")
            quota = data.get("quota")
            if quota is not None:
                integer(quota)
            db.execute("INSERT INTO members(name,quota) VALUES (?,?)", (name.strip(), quota))
            log(db, "Teammitglied angelegt", name.strip())
        elif action == "member-limit":
            member = integer(data.get("id"), 1)
            quota = data.get("quota")
            if quota is not None:
                integer(quota)
            if db.execute("UPDATE members SET quota=? WHERE id=?", (quota, member)).rowcount != 1:
                raise ValueError("Teammitglied nicht gefunden.")
            log(db, "Teamlimit geändert", f"ID {member}: {quota if quota is not None else 'kein Einzellimit'}")
        elif action == "usage":
            member = integer(data.get("id"), 1)
            tokens = integer(data.get("tokens"), 1)
            module = data.get("module")
            if module not in MODULES:
                raise ValueError("Unbekanntes SHK-Modul.")
            date = now()
            month = date.strftime("%Y-%m")
            row = db.execute("SELECT quota FROM members WHERE id=?", (member,)).fetchone()
            if row is None:
                raise ValueError("Teammitglied nicht gefunden.")
            total = db.execute("SELECT COALESCE(SUM(tokens),0) FROM usage WHERE month=?", (month,)).fetchone()[0]
            limit = db.execute("SELECT quota FROM settings WHERE id=1").fetchone()[0]
            personal = db.execute("SELECT COALESCE(SUM(tokens),0) FROM usage WHERE month=? AND member_id=?", (month, member)).fetchone()[0]
            if total + tokens > limit or (row["quota"] is not None and personal + tokens > row["quota"]):
                raise ValueError("Monatslimit überschritten. Vorgang abgelehnt.")
            db.execute("INSERT INTO usage(member_id,module,tokens,month,created) VALUES (?,?,?,?,?)",
                       (member, module, tokens, month, date.isoformat(timespec="seconds")))
            log(db, "Verbrauch erfasst", f"ID {member} · {module} · {tokens} Tokens")
        else:
            raise ValueError("Unbekannte Aktion.")
        return {"ok": True}

def serve(path, port):
    token = secrets.token_urlsafe(32)
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass
        def respond(self, status, content, mime):
            self.send_response(status)
            self.send_header("Content-Type", mime)
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("X-Frame-Options", "DENY")
            self.send_header("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self'; frame-ancestors 'none'; base-uri 'none'")
            self.end_headers()
            self.wfile.write(content)
        def json(self, status, data):
            self.respond(status, json.dumps(data, ensure_ascii=False).encode(), "application/json; charset=utf-8")
        def valid_host(self):
            return self.headers.get("Host") in (f"127.0.0.1:{self.server.server_port}", f"localhost:{self.server.server_port}")
        def do_GET(self):
            if not self.valid_host():
                return self.json(403, {"error": "Host abgelehnt."})
            if self.path == "/":
                html = (ROOT / "index.html").read_text(encoding="utf-8").replace("__TOKEN__", token)
                self.respond(200, html.encode(), "text/html; charset=utf-8")
            elif self.path in ("/app.js", "/style.css"):
                mime = "text/javascript" if self.path.endswith(".js") else "text/css"
                self.respond(200, (ROOT / self.path[1:]).read_bytes(), mime + "; charset=utf-8")
            elif self.path == "/api/status":
                self.json(200, snapshot(path))
            else:
                self.json(404, {"error": "Nicht gefunden."})
        def do_POST(self):
            if not self.valid_host() or not hmac.compare_digest(self.headers.get("X-CSRF-Token", ""), token):
                return self.json(403, {"error": "Zugriff abgelehnt."})
            origin = self.headers.get("Origin")
            if origin and origin not in (f"http://127.0.0.1:{self.server.server_port}", f"http://localhost:{self.server.server_port}"):
                return self.json(403, {"error": "Origin abgelehnt."})
            if not self.path.startswith("/api/") or self.headers.get_content_type() != "application/json":
                return self.json(400, {"error": "Ungültige Anfrage."})
            try:
                size = int(self.headers.get("Content-Length", "0"))
                if not 0 < size <= 8192:
                    raise ValueError("Ungültige Größe.")
                data = json.loads(self.rfile.read(size))
                self.json(200, change(path, self.path[5:], data))
            except (ValueError, sqlite3.IntegrityError, UnicodeError) as exc:
                self.json(400, {"error": str(exc) if not isinstance(exc, sqlite3.IntegrityError) else "Name bereits vorhanden oder Daten ungültig."})
    with ThreadingHTTPServer(("127.0.0.1", port), Handler) as server:
        print(f"MAAS SHK KI-Verwaltung: http://127.0.0.1:{server.server_port}", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8766)
    parser.add_argument("--db", type=Path, default=ROOT / "maas.sqlite3")
    args = parser.parse_args()
    init(args.db)
    serve(args.db, args.port)
