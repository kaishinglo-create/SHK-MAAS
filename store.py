import calendar
import datetime as dt
import json
import sqlite3
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from domain import SPECS, TRANSITIONS
import betriebsfunktionen as betrieb

def dbopen(path):
    db=sqlite3.connect(path,timeout=15)
    db.row_factory=sqlite3.Row
    db.execute("PRAGMA foreign_keys=ON")
    return db

def init(path):
    with dbopen(path) as db:
        db.executescript("""
        CREATE TABLE IF NOT EXISTS records(id INTEGER PRIMARY KEY, kind TEXT NOT NULL, data TEXT NOT NULL,
          status TEXT NOT NULL, created TEXT NOT NULL, updated TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1);
        CREATE INDEX IF NOT EXISTS records_kind ON records(kind);
        CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY, action TEXT, kind TEXT, record_id INTEGER, detail TEXT, created TEXT);
        CREATE TABLE IF NOT EXISTS links(source INTEGER REFERENCES records(id), target INTEGER REFERENCES records(id),
          action TEXT, PRIMARY KEY(source,action));
        CREATE TABLE IF NOT EXISTS payments(id INTEGER PRIMARY KEY, invoice INTEGER REFERENCES records(id), cents INTEGER NOT NULL, created TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS stock(id INTEGER PRIMARY KEY, item INTEGER REFERENCES records(id), delta INTEGER NOT NULL,
          reason TEXT NOT NULL, created TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS files(id INTEGER PRIMARY KEY, record_id INTEGER REFERENCES records(id), name TEXT NOT NULL,
          mime TEXT NOT NULL, content BLOB NOT NULL, created TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
        """)

def stamp(): return dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")
def audit(db,action,kind,rid,detail=""):
    db.execute("INSERT INTO audit(action,kind,record_id,detail,created) VALUES(?,?,?,?,?)",(action,kind,rid,detail,stamp()))
def unpack(row):
    if not row: raise ValueError("Eintrag nicht gefunden.")
    out=dict(row); out["data"]=json.loads(out["data"]); return out
def get(db,kind,rid):
    return unpack(db.execute("SELECT * FROM records WHERE kind=? AND id=?",(kind,rid)).fetchone())
def list_all(path):
    with dbopen(path) as db:
        return [unpack(r) for r in db.execute("SELECT * FROM records ORDER BY id DESC")]
def cents(v):
    try:
        n=Decimal(str(v))
        if not n.is_finite() or not 0<=n<=Decimal("100000000"): raise ValueError("Ungültiger Betrag.")
        return int((n*100).quantize(Decimal("1"),rounding=ROUND_HALF_UP))
    except InvalidOperation: raise ValueError("Ungültiger Betrag.")
def quantity(v):
    try:
        n=Decimal(str(v))
        if not n.is_finite() or not 0<n<=1000000: raise ValueError("Ungültige Menge.")
        return n
    except InvalidOperation: raise ValueError("Ungültige Menge.")
def integer(v):
    if isinstance(v,bool) or str(v).strip()!=str(int(v)) or not 0<=int(v)<=1000000000: raise ValueError("Ungültige Ganzzahl.")
    return int(v)
def totals(data):
    net=sum(int((quantity(l["qty"])*l["price"]).quantize(Decimal("1"),rounding=ROUND_HALF_UP)) for l in data.get("lines",[]))
    tax=int((Decimal(net)*Decimal(data.get("tax",19))/100).quantize(Decimal("1"),rounding=ROUND_HALF_UP))
    sign=-1 if data.get("kind")=="Storno" else 1
    return {"net":sign*net,"tax":sign*tax,"gross":sign*(net+tax)}

def validate(db,kind,raw,normalized=False):
    if kind not in SPECS or not isinstance(raw,dict): raise ValueError("Ungültiger Bereich.")
    data={}
    for f in SPECS[kind]["fields"]:
        k=f["key"]; typ=f["type"]; v=raw.get(k)
        if typ=="lines":
            if not isinstance(v,list) or not v or len(v)>200: raise ValueError("Mindestens eine Position erforderlich.")
            lines=[]
            for l in v:
                if not isinstance(l,dict): raise ValueError("Ungültige Position.")
                name=str(l.get("name","")).strip()[:300]
                if not name: raise ValueError("Positionsbezeichnung fehlt.")
                price=integer(l.get("price",0)) if normalized else cents(l.get("price",0))
                item=l.get("item")
                if item: get(db,"items",integer(item))
                if kind=="orders" and not item: raise ValueError("Einkaufsposition benötigt einen Lagerartikel.")
                lines.append(dict(name=name,qty=str(quantity(l.get("qty",1))),price=price,item=integer(item) if item else None))
            data[k]=lines
        elif v is None or v=="":
            data[k]=None
        elif typ.startswith("ref:"):
            rid=integer(v); get(db,typ[4:],rid); data[k]=rid
        elif typ=="money": data[k]=integer(v) if normalized else cents(v)
        elif typ=="int":
            data[k]=integer(v)
            if k=="tax" and data[k]>100: raise ValueError("USt. muss zwischen 0 und 100 liegen.")
        elif typ.startswith("select:"):
            if v not in typ[7:].split(","): raise ValueError("Ungültige Auswahl: "+f["label"])
            data[k]=v
        elif typ in ("date","datetime"):
            if not isinstance(v,str): raise ValueError("Ungültiges Datum.")
            (dt.date.fromisoformat(v) if typ=="date" else dt.datetime.fromisoformat(v))
            data[k]=v
        else:
            if not isinstance(v,str) or len(v)>10000: raise ValueError("Ungültiger Text.")
            data[k]=v.strip()
    if "name" in data and not data["name"]: raise ValueError("Bezeichnung fehlt.")
    if kind=="calls" and not data.get("topic"): raise ValueError("Anliegen fehlt.")
    if kind=="times" and (not data.get("employee") or not data.get("date") or not data.get("minutes")): raise ValueError("Mitarbeiter, Datum und Minuten erforderlich.")
    if kind in ("offers","confirmations","invoices"):
        if not data.get("customer"): raise ValueError("Kunde erforderlich.")
        if data.get("tax") is None: raise ValueError("Steuersatz erforderlich.")
    if kind=="invoices" and data.get("kind")=="Storno": raise ValueError("Storno nur über die Stornofunktion.")
    if kind=="appointments" and not data.get("start"): raise ValueError("Beginn erforderlich.")
    if kind=="appointments" and data.get("end") and data["end"]<=data["start"]: raise ValueError("Ende muss nach Beginn liegen.")
    if kind=="maintenance" and (data.get("interval") or 0)>120: raise ValueError("Intervall höchstens 120 Monate.")
    if kind=="maintenance" and (not data.get("interval") or not data.get("due")): raise ValueError("Intervall und Fälligkeit erforderlich.")
    betrieb.validate(kind,data,db)
    return data

def insert(db,kind,data,status=None):
    t=stamp()
    rid=db.execute("INSERT INTO records(kind,data,status,created,updated) VALUES(?,?,?,?,?)",
      (kind,json.dumps(data,ensure_ascii=False),status or SPECS[kind]["initial"],t,t)).lastrowid
    audit(db,"Angelegt",kind,rid)
    return rid
def update(db,r,status=None):
    db.execute("UPDATE records SET data=?,status=?,updated=?,version=version+1 WHERE id=?",
      (json.dumps(r["data"],ensure_ascii=False),status or r["status"],stamp(),r["id"]))
def create(path,kind,raw):
    with dbopen(path) as db:
        db.execute("BEGIN IMMEDIATE")
        return insert(db,kind,validate(db,kind,raw))
def edit(path,kind,rid,raw,version):
    with dbopen(path) as db:
        db.execute("BEGIN IMMEDIATE")
        r=get(db,kind,rid)
        if r["version"]!=version: raise ValueError("Eintrag wurde zwischenzeitlich geändert. Bitte neu laden.")
        if r["status"] not in ("Entwurf","Aktiv","Geplant","Neu","Offen","Eingereicht") or kind in ("orders",) and r["status"]!="Entwurf":
            raise ValueError("Dieser Status erlaubt keine Bearbeitung.")
        if kind=="closures": raise ValueError("Monatsabschluss bitte neu anlegen.")
        new=validate(db,kind,raw)
        if kind=="rooms":
            for row in db.execute("SELECT data FROM records WHERE kind='bath'"):
                fixture=json.loads(row[0])
                if fixture.get("room")==rid and (float(fixture["x"])+float(fixture["length"])>float(new["length"]) or float(fixture["y"])+float(fixture["width"])>float(new["width"])):
                    raise ValueError("Vorhandene Badobjekte liegen außerhalb der neuen Raummaße.")
        if kind=="items" and new.get("stock")!=r["data"].get("stock"): raise ValueError("Bestand nur über Lagerbewegungen ändern.")
        r["data"]=new; update(db,r); audit(db,"Bearbeitet",kind,rid)
def transition(path,kind,rid,target):
    with dbopen(path) as db:
        db.execute("BEGIN IMMEDIATE")
        r=get(db,kind,rid)
        if target not in TRANSITIONS.get(kind,{}).get(r["status"],[]): raise ValueError("Statuswechsel nicht erlaubt.")
        if kind=="invoices" and target in ("Teilbezahlt","Bezahlt"): raise ValueError("Zahlung über Zahlungsbuchung erfassen.")
        if kind=="invoices" and target=="Gebucht" and totals(r["data"])["gross"]<=0:
            raise ValueError("Rechnung benötigt einen positiven Gesamtbetrag.")
        if kind=="invoices" and target=="Gebucht" and (r["data"].get("tax") is None or not r["data"].get("due")):
            raise ValueError("Steuersatz und Fälligkeit erforderlich.")
        if kind=="orders" and target=="Geliefert":
            for l in r["data"]["lines"]:
                qty=quantity(l["qty"])
                if qty!=int(qty): raise ValueError("Lagerzugang benötigt ganze Stückzahlen.")
                db.execute("INSERT INTO stock(item,delta,reason,created) VALUES(?,?,?,?)",(l["item"],int(qty),"Einkauf "+str(rid),stamp()))
        update(db,r,target); audit(db,"Status",kind,rid,r["status"]+" → "+target)
def convert(path,kind,rid):
    target={"offers":"confirmations","confirmations":"invoices","calls":"service"}.get(kind)
    if not target: raise ValueError("Keine Umwandlung verfügbar.")
    allowed={"offers":"Angenommen","confirmations":"Bestätigt","calls":None}
    with dbopen(path) as db:
        db.execute("BEGIN IMMEDIATE")
        r=get(db,kind,rid)
        if allowed[kind] and r["status"]!=allowed[kind]: raise ValueError("Vorher erforderlichen Status setzen.")
        if db.execute("SELECT 1 FROM links WHERE source=? AND action=?",(rid,target)).fetchone():
            raise ValueError("Bereits umgewandelt.")
        old=r["data"]
        if kind=="calls":
            raw={"name":(old.get("topic") or "Kundendienst")[:100],"customer":old.get("customer"),"priority":old.get("priority") or "Normal","notes":old.get("topic")}
        else:
            raw={**old,"offer":rid if kind=="offers" else None,"confirmation":rid if kind=="confirmations" else None,
                 "kind":"Standard","due":(dt.date.today()+dt.timedelta(days=30)).isoformat()}
        data=validate(db,target,raw,normalized=True)
        new=insert(db,target,data)
        db.execute("INSERT INTO links VALUES(?,?,?)",(rid,new,target)); audit(db,"Umgewandelt",kind,rid,str(new))
        return new
def payment(path,rid,amount):
    amount=cents(amount)
    if amount<=0: raise ValueError("Positiver Betrag erforderlich.")
    with dbopen(path) as db:
        db.execute("BEGIN IMMEDIATE"); r=get(db,"invoices",rid)
        if r["status"] not in ("Gebucht","Teilbezahlt"): raise ValueError("Rechnung ist nicht offen.")
        paid=db.execute("SELECT COALESCE(SUM(cents),0) FROM payments WHERE invoice=?",(rid,)).fetchone()[0]
        gross=totals(r["data"])["gross"]
        if paid+amount>gross: raise ValueError("Zahlung übersteigt den Restbetrag.")
        db.execute("INSERT INTO payments(invoice,cents,created) VALUES(?,?,?)",(rid,amount,stamp()))
        update(db,r,"Bezahlt" if paid+amount==gross else "Teilbezahlt")
        audit(db,"Zahlung", "invoices",rid,str(amount))
def schedule(path,rid):
    with dbopen(path) as db:
        db.execute("BEGIN IMMEDIATE"); r=get(db,"maintenance",rid); d=r["data"]
        if r["status"]!="Aktiv": raise ValueError("Vertrag pausiert.")
        due=dt.date.fromisoformat(d["due"])
        key="Termin "+due.isoformat()
        if db.execute("SELECT 1 FROM links WHERE source=? AND action=?",(rid,key)).fetchone(): raise ValueError("Termin bereits erstellt.")
        appointment=validate(db,"appointments",{"name":r["data"]["name"],"start":due.isoformat()+"T09:00","type":"Wartung"})
        new=insert(db,"appointments",appointment)
        db.execute("INSERT INTO links VALUES(?,?,?)",(rid,new,key))
        month=due.month-1+d["interval"]; year=due.year+month//12; month=month%12+1
        d["due"]=dt.date(year,month,min(due.day,calendar.monthrange(year,month)[1])).isoformat()
        update(db,r); audit(db,"Wartung geplant","maintenance",rid,str(new))
        return new
def stock_adjust(path,rid,delta,reason):
    if type(delta)!=int or not delta or abs(delta)>1000000 or not isinstance(reason,str) or not reason.strip(): raise ValueError("Menge und Grund erforderlich.")
    with dbopen(path) as db:
        db.execute("BEGIN IMMEDIATE"); get(db,"items",rid)
        if stock_count(db,rid)+delta<0: raise ValueError("Bestand würde negativ.")
        db.execute("INSERT INTO stock(item,delta,reason,created) VALUES(?,?,?,?)",(rid,delta,reason[:300],stamp()))
        audit(db,"Lagerbewegung","items",rid,str(delta))
def stock_count(db,rid):
    r=get(db,"items",rid)
    return (r["data"].get("stock") or 0)+db.execute("SELECT COALESCE(SUM(delta),0) FROM stock WHERE item=?",(rid,)).fetchone()[0]
def extras(path):
    with dbopen(path) as db:
        stock={str(r[0]):stock_count(db,r[0]) for r in db.execute("SELECT id FROM records WHERE kind='items'")}
        paid={str(r[0]):r[1] for r in db.execute("SELECT invoice,SUM(cents) FROM payments GROUP BY invoice")}
        return dict(stock=stock,paid=paid,
          audit=[dict(r) for r in db.execute("SELECT * FROM audit ORDER BY id DESC LIMIT 200")],
          files=[dict(r) for r in db.execute("SELECT id,record_id,name,mime,created FROM files ORDER BY id DESC")],
          links=[dict(r) for r in db.execute("SELECT * FROM links")])


def cancel_invoice(path,rid):
    with dbopen(path) as db:
        db.execute("BEGIN IMMEDIATE")
        r=get(db,"invoices",rid)
        if r["status"]!="Gebucht" or r["data"].get("kind")=="Storno":
            raise ValueError("Nur gebuchte, unbezahlte Rechnungen können hier storniert werden.")
        raw={**r["data"],"name":"Storno zu #"+str(rid),"kind":"Standard"}
        d=validate(db,"invoices",raw,normalized=True)
        d["kind"]="Storno"
        new=insert(db,"invoices",d,"Gebucht")
        db.execute("INSERT INTO links VALUES(?,?,?)",(rid,new,"Storno"))
        update(db,r,"Storniert"); audit(db,"Storniert","invoices",rid,"Stornobeleg #"+str(new))
        return new

def import_rows(path,kind,rows,commit=False):
    if kind not in ("customers","suppliers","items") or not isinstance(rows,list) or not 1<=len(rows)<=1000:
        raise ValueError("Importiert werden 1 bis 1000 Kunden, Lieferanten oder Artikel.")
    with dbopen(path) as db:
        db.execute("BEGIN IMMEDIATE")
        valid=[validate(db,kind,row) for row in rows]
        def identity(row):
            return ("sku",row["sku"].casefold()) if kind=="items" and row.get("sku") else ("name",row["name"].casefold())
        existing={identity(json.loads(r[0])) for r in db.execute("SELECT data FROM records WHERE kind=?",(kind,))}
        if commit and type(commit)!=bool: raise ValueError("Ungültige Bestätigung.")
        fresh=[]; skipped=0
        for row in valid:
            key=identity(row)
            if key in existing: skipped+=1; continue
            existing.add(key);fresh.append(row)
        if commit:
            for row in fresh: insert(db,kind,row)
            audit(db,"Import",kind,None,f"{len(fresh)} neu, {skipped} übersprungen")
        return {"new":len(fresh),"skipped":skipped}

def settings(path,values):
    allowed=("company","address","tax_id","email","phone","iban")
    if not isinstance(values,dict): raise ValueError("Ungültige Einstellungen.")
    with dbopen(path) as db:
        db.execute("BEGIN IMMEDIATE")
        for key in allowed:
            value=values.get(key,"")
            if not isinstance(value,str) or len(value)>300: raise ValueError("Ungültiger Wert.")
            db.execute("INSERT OR REPLACE INTO settings(key,value) VALUES(?,?)",(key,value.strip()))
        audit(db,"Einstellungen geändert","settings",None)

def read_settings(path):
    with dbopen(path) as db:
        return dict(db.execute("SELECT key,value FROM settings"))
