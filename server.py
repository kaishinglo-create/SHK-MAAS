#!/usr/bin/env python3
import argparse
import csv
import hmac
import io
import json
import mimetypes
import secrets
import sqlite3
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse, parse_qs, quote
import store
import ki_core
import fachrechner
import betriebsfunktionen as betrieb
import dokumente
from domain import SPECS, TRANSITIONS

ROOT=Path(__file__).resolve().parent

def state(db,ki):
    rows=store.list_all(db)
    for r in rows:
        if "lines" in r["data"]: r["totals"]=store.totals(r["data"])
    return dict(records=rows,specs=SPECS,transitions=TRANSITIONS,**store.extras(db),ki=ki_core.snapshot(ki),settings=store.read_settings(db), calculators=fachrechner.CATALOG, alerts=betrieb.insights(rows))

def safe_cell(v):
    s=str(v if v is not None else "")
    return "'"+s if s.lstrip().startswith(("=","+","-","@","\t","\r")) else s

def run(db,ki,port):
    token=secrets.token_urlsafe(32)
    class Handler(BaseHTTPRequestHandler):
        def log_message(self,*_): pass
        def valid(self):
            return self.headers.get("Host") in (f"127.0.0.1:{self.server.server_port}",f"localhost:{self.server.server_port}")
        def send(self,status,data,mime,filename=None):
            self.send_response(status);self.send_header("Content-Type",mime)
            self.send_header("Cache-Control","no-store");self.send_header("X-Content-Type-Options","nosniff")
            self.send_header("X-Frame-Options","DENY")
            self.send_header("Content-Security-Policy","default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
            if filename: self.send_header("Content-Disposition","attachment; filename*=UTF-8''"+quote(filename,safe=""))
            self.end_headers(); self.wfile.write(data)
        def json(self,status,obj):
            self.send(status,json.dumps(obj,ensure_ascii=False).encode(),"application/json; charset=utf-8")
        def do_GET(self):
            if not self.valid(): return self.json(403,{"error":"Host abgelehnt."})
            p=urlparse(self.path); path=p.path
            if path=="/":
                return self.send(200,(ROOT/"index.html").read_text().replace("__TOKEN__",token).encode(),"text/html; charset=utf-8")
            if path in ("/app.js","/fach-ui.js","/style.css"):
                return self.send(200,(ROOT/path[1:]).read_bytes(),("text/javascript" if path.endswith(".js") else "text/css")+"; charset=utf-8")
            if path=="/api/state": return self.json(200,state(db,ki))
            if path in ("/api/document","/api/ubl-draft","/api/costing"):
                try:
                    q=parse_qs(p.query); rid=int(q.get("id",["0"])[0])
                    kind=q.get("kind",["invoices"])[0]
                    if path=="/api/costing":
                        with store.dbopen(db) as conn: store.get(conn,"projects",rid)
                        rows=store.list_all(db)
                        for row in rows:
                            if "lines" in row["data"]: row["totals"]=store.totals(row["data"])
                        return self.json(200,betrieb.costing(rows,rid))
                    if kind not in ("offers","confirmations","invoices"): raise ValueError("Belegart ungültig.")
                    with store.dbopen(db) as conn:
                        record=store.get(conn,kind,rid)
                        cid=record["data"].get("customer")
                        customer=store.get(conn,"customers",cid)["data"] if cid else {}
                    settings=store.read_settings(db)
                    if path=="/api/document":
                        return self.send(200,dokumente.pdf(record,settings,customer),"application/pdf",kind+"-"+str(rid)+".pdf")
                    return self.send(200,dokumente.ubl_draft(record,settings,customer),"application/xml","UBL-ENTWURF-"+str(rid)+".xml")
                except (ValueError,TypeError,KeyError): return self.json(400,{"error":"Beleg oder Stammdaten prüfen."})
            if path=="/api/export":
                kind=parse_qs(p.query).get("kind",[""])[0]
                if kind not in SPECS: return self.json(400,{"error":"Unbekannter Bereich."})
                out=io.StringIO(); w=csv.writer(out,delimiter=";")
                keys=[f["key"] for f in SPECS[kind]["fields"]]
                w.writerow(["ID","Status"]+keys)
                for r in store.list_all(db):
                    if r["kind"]==kind:
                        w.writerow([r["id"],r["status"]]+[safe_cell(json.dumps(r["data"].get(k),ensure_ascii=False) if isinstance(r["data"].get(k),list) else r["data"].get(k)) for k in keys])
                return self.send(200,("\ufeff"+out.getvalue()).encode(),"text/csv; charset=utf-8",kind+".csv")
            if path.startswith("/api/file/"):
                try:
                    fid=int(path.rsplit("/",1)[1])
                    with store.dbopen(db) as conn: row=conn.execute("SELECT * FROM files WHERE id=?",(fid,)).fetchone()
                    if not row: raise ValueError()
                    return self.send(200,row["content"],"application/octet-stream",row["name"])
                except ValueError: return self.json(404,{"error":"Datei nicht gefunden."})
            self.json(404,{"error":"Nicht gefunden."})
        def do_POST(self):
            origin=self.headers.get("Origin")
            if not self.valid() or not hmac.compare_digest(self.headers.get("X-CSRF-Token",""),token) or (origin and origin not in (f"http://127.0.0.1:{self.server.server_port}",f"http://localhost:{self.server.server_port}")):
                return self.json(403,{"error":"Zugriff abgelehnt."})
            if self.headers.get_content_type()!="application/json": return self.json(400,{"error":"JSON erforderlich."})
            try:
                size=int(self.headers.get("Content-Length","0"))
                if not 0<size<=8_000_000: raise ValueError("Anfrage zu groß oder leer.")
                d=json.loads(self.rfile.read(size))
                if not isinstance(d,dict): raise ValueError("Objekt erforderlich.")
                op=urlparse(self.path).path.removeprefix("/api/")
                if op=="create": result=store.create(db,d["kind"],d["data"])
                elif op=="edit": result=store.edit(db,d["kind"],int(d["id"]),d["data"],d["version"])
                elif op=="transition": result=store.transition(db,d["kind"],int(d["id"]),d["status"])
                elif op=="convert": result=store.convert(db,d["kind"],int(d["id"]))
                elif op=="payment": result=store.payment(db,int(d["id"]),d["amount"])
                elif op=="cancel": result=store.cancel_invoice(db,int(d["id"]))
                elif op=="import": result=store.import_rows(db,d["kind"],d["rows"],d.get("commit") is True)
                elif op=="schedule": result=store.schedule(db,int(d["id"]))
                elif op=="stock": result=store.stock_adjust(db,int(d["id"]),d["delta"],d["reason"])
                elif op=="settings": result=store.settings(db,d["data"])
                elif op=="ki": result=ki_core.change(ki,d["action"],d["data"])
                elif op=="attachment":
                    import base64
                    raw=base64.b64decode(d["content"],validate=True)
                    name=Path(d["name"]).name[:180]
                    mime=d.get("mime","application/octet-stream")
                    if not name or not raw or len(raw)>5_000_000 or mime not in ("image/jpeg","image/png","image/webp","application/pdf","text/plain"):
                        raise ValueError("Nur Bilder, PDF oder Text bis 5 MB.")
                    with store.dbopen(db) as conn:
                        rid=int(d["id"]); row=conn.execute("SELECT kind FROM records WHERE id=?",(rid,)).fetchone()
                        if not row: raise ValueError("Eintrag nicht gefunden.")
                        conn.execute("INSERT INTO files(record_id,name,mime,content,created) VALUES(?,?,?,?,?)",(rid,name,mime,raw,store.stamp()))
                        store.audit(conn,"Datei angehängt",row["kind"],rid,name)
                    result=None
                else: raise ValueError("Unbekannte Aktion.")
                self.json(200,{"ok":True,"result":result})
            except (ValueError,TypeError,KeyError,OverflowError,sqlite3.Error) as e:
                self.json(400,{"error":str(e) if not isinstance(e,sqlite3.Error) else "Datenbankfehler."})
    with ThreadingHTTPServer(("127.0.0.1",port),Handler) as server:
        print(f"MAAS SHK ERP: http://127.0.0.1:{server.server_port}",flush=True)
        try: server.serve_forever()
        except KeyboardInterrupt: pass

if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("--port",type=int,default=8766)
    p.add_argument("--data-dir",type=Path,default=ROOT/"data")
    a=p.parse_args();a.data_dir.mkdir(parents=True,exist_ok=True)
    db=a.data_dir/"erp.sqlite3";ki=a.data_dir/"ki.sqlite3"
    store.init(db);ki_core.init(ki);run(db,ki,a.port)
