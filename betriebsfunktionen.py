"""Erweiterungen für Disposition, Baustelle, Fuhrpark und Anlagen."""
import datetime as dt
import calendar
import math
from domain import SPECS, TRANSITIONS, spec, COMMON, CUSTOMER, PROPERTY, EMP, PROJECT, ASSET

VEHICLE="vehicle|Fahrzeug|ref:vehicles"
SPECS.update({
 "vehicles":spec("Fahrzeuge",COMMON+";plate|Kennzeichen|text;odometer|Kilometerstand bei Anlage|int;tuv|HU fällig|date;insurance|Versicherung fällig|date;notes|Notizen|long"),
 "trips":spec("Fahrtenbuch",VEHICLE+";"+EMP+";"+PROJECT+";date|Datum|date;from|Start|text;to|Ziel|text;purpose|Zweck|text;start_km|Kilometerstand Start|int;end_km|Kilometerstand Ende|int;type|Fahrtart|select:Dienstlich,Privat,Arbeitsweg","Entwurf"),
 "absences":spec("Abwesenheiten",EMP+";type|Art|select:Urlaub,Krank,Fortbildung,Schulung,Sonstiges;start|Von|date;end|Bis|date;notes|Bemerkung|long","Eingereicht"),
 "workmodels":spec("Arbeitszeitmodelle",COMMON+";"+EMP+";minutes|Sollminuten pro Arbeitstag|int;days|Arbeitstage pro Woche|int;valid|Gültig ab|date"),
 "diary":spec("Bautagebuch",COMMON+";"+PROJECT+";"+EMP+";date|Datum|date;weather|Wetter|text;work|Arbeiten|long;issues|Besonderheiten|long","Entwurf"),
 "materials":spec("Materialnachweis",COMMON+";"+PROJECT+";"+EMP+";item|Artikel|ref:items;quantity|Stück|int;cost|Kosten netto je Stück|money;date|Datum|date","Entwurf"),
 "costs":spec("Projektkosten",COMMON+";"+PROJECT+";type|Kostenart|select:Material,Lohn,Fahrt,Fremdleistung,Sonstige;amount|Betrag netto|money;date|Datum|date;notes|Belegreferenz|text","Entwurf"),
 "receipts":spec("Eingangsbelege",COMMON+";supplier|Lieferant|ref:suppliers;"+PROJECT+";date|Belegdatum|date;net|Netto|money;tax|USt. Prozent|int;reference|Belegnummer|text;notes|Prüfhinweise|long","Entwurf"),
 "readings":spec("Anlagenmesswerte",ASSET+";date|Messzeit|datetime;metric|Messgröße|select:Temperatur °C,Druck bar,Leistung kW,Fehlercode;value|Messwert|text;low|Untergrenze optional|text;high|Obergrenze optional|text;fault|Störmeldung|text;source|Quelle|text","Erfasst"),
 "rooms":spec("Raumaufmaß",COMMON+";"+PROJECT+";length|Länge m|text;width|Breite m|text;height|Höhe m|text;openings|Öffnungsfläche m²|text;source|Messquelle|select:Manuell,LiDAR Import;notes|Notizen|long","Entwurf"),
 "bath":spec("Badplanung",COMMON+";room|Raum|ref:rooms;fixture|Objekt|select:Waschtisch,WC,Dusche,Badewanne;length|Länge m|text;width|Breite m|text;x|X Position m|text;y|Y Position m|text","Entwurf"),
 "closures":spec("Monatsabschlüsse",COMMON+";month|Monat YYYY-MM|text;notes|Prüfvermerk|long","Entwurf"),
 "catalogs":spec("Produktkataloge",COMMON+";supplier|Lieferant|ref:suppliers;manufacturer|Hersteller|ref:manufacturers;format|Format|select:CSV,IDS,OMD,DATANORM;notes|Adapterstatus|long"),
})
TRANSITIONS.update({
 "trips":{"Entwurf":["Abgeschlossen"]},
 "absences":{"Eingereicht":["Freigegeben","Abgelehnt"]},
 "diary":{"Entwurf":["Abgeschlossen"]},
 "materials":{"Entwurf":["Freigegeben"]},
 "costs":{"Entwurf":["Freigegeben"]},
 "receipts":{"Entwurf":["Geprüft","Abgelehnt"]},
 "rooms":{"Entwurf":["Geprüft"]},
 "bath":{"Entwurf":["Geprüft"]},
 "closures":{"Entwurf":["Abgeschlossen"]},
})
SPECS["calls"]["fields"] += [
 {"key":"summary","label":"Gesprächszusammenfassung","type":"long"},
 {"key":"callback","label":"Rückruf bis","type":"datetime"},
 {"key":"consent","label":"Hinweis / Einwilligung dokumentiert","type":"text"},
]

def number(v, name, minimum=0):
    try: n=float(v)
    except (ValueError,TypeError): raise ValueError(name+" ist ungültig.") from None
    if not math.isfinite(n) or not minimum<=n<=1e9: raise ValueError(name+" ist außerhalb des Bereichs.")
    return n

def validate(kind,d,db):
    if kind=="trips":
        if not all(d.get(k) is not None for k in ("vehicle","date","start_km","end_km","from","to","purpose","type")):
            raise ValueError("Fahrzeug, Datum, Strecke und Fahrtzweck erforderlich.")
        if d["end_km"]<d["start_km"]: raise ValueError("Endstand liegt vor Startstand.")
    if kind=="absences":
        if not d.get("employee") or not d.get("start") or not d.get("end") or d["end"]<d["start"]:
            raise ValueError("Mitarbeiter und gültiger Zeitraum erforderlich.")
    if kind=="workmodels" and (not 0<(d.get("minutes") or 0)<=1440 or not 0<(d.get("days") or 0)<=7):
        raise ValueError("Arbeitszeitmodell prüfen.")
    if kind=="readings":
        if not d.get("asset") or not d.get("date") or not d.get("metric"): raise ValueError("Anlage, Zeitpunkt und Messgröße erforderlich.")
        if d["metric"]!="Fehlercode":
            number(d.get("value"),"Messwert",-273.15)
            lo=number(d["low"],"Untergrenze",-273.15) if d.get("low") is not None else None
            hi=number(d["high"],"Obergrenze",-273.15) if d.get("high") is not None else None
            if lo is not None and hi is not None and lo>hi: raise ValueError("Grenzwerte sind vertauscht.")
        elif not d.get("value"): raise ValueError("Fehlercode erforderlich.")
    if kind=="rooms":
        for k in ("length","width","height"): number(d.get(k),k,0.01)
        openings=number(d.get("openings") or 0,"Öffnungen")
        if openings>2*(float(d["length"])+float(d["width"]))*float(d["height"]):
            raise ValueError("Öffnungen überschreiten die Wandfläche.")
    if kind=="bath":
        if not d.get("room") or not d.get("fixture"): raise ValueError("Raum und Objekt erforderlich.")
        for k in ("length","width"): number(d.get(k),k,0.01)
        for k in ("x","y"): number(d.get(k),k)
        import json
        row=db.execute("SELECT data FROM records WHERE kind='rooms' AND id=?",(d["room"],)).fetchone()
        room=json.loads(row[0])
        if float(d["x"])+float(d["length"])>float(room["length"]) or float(d["y"])+float(d["width"])>float(room["width"]):
            raise ValueError("Objekt liegt außerhalb des Raumes.")
    if kind=="closures":
        import re
        if not re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])",d.get("month") or ""): raise ValueError("Monat als YYYY-MM angeben.")
        for row in db.execute("SELECT data FROM records WHERE kind='closures'"):
            import json
            if json.loads(row[0]).get("month")==d["month"]: raise ValueError("Monat bereits erfasst.")

def insights(records):
    alerts=[]
    latest={}
    for r in sorted(records,key=lambda x:(x["data"].get("date") or "",x["id"])):
        d=r["data"]; k=r["kind"]
        if k=="readings": latest[(d.get("asset"),d.get("metric"))]=r
        if k=="vehicles":
            for field in ("tuv","insurance"):
                date=d.get(field)
                if date and dt.date.fromisoformat(date)<=dt.date.today()+dt.timedelta(days=30):
                    alerts.append({"record":r["id"],"text":d.get("name","Fahrzeug")+" · "+field+" fällig "+date})
        if k=="maintenance" and r["status"]=="Aktiv" and d.get("due") and d["due"]<=dt.date.today().isoformat():
            alerts.append({"record":r["id"],"text":"Wartung fällig · "+str(d.get("name"))})
    for r in latest.values():
        d=r["data"]; warning=bool(d.get("fault"))
        if d.get("metric")!="Fehlercode":
            v=float(d["value"])
            warning=warning or (d.get("low") is not None and v<float(d["low"])) or (d.get("high") is not None and v>float(d["high"]))
        else: warning=True
        if warning: alerts.append({"record":r["id"],"text":"Anlagenmeldung · "+str(d.get("fault") or d.get("metric"))})
    return alerts

def costing(records,project):
    revenue=sum(r.get("totals",{}).get("net",0) for r in records if r["kind"]=="invoices" and r["status"] in ("Gebucht","Teilbezahlt","Bezahlt","Storniert") and r["data"].get("project")==project)
    costs=sum(r["data"].get("amount") or 0 for r in records if r["kind"]=="costs" and r["status"]=="Freigegeben" and r["data"].get("project")==project)
    return {"revenue":revenue,"costs":costs,"result":revenue-costs}
