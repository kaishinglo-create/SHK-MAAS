"""Form definitions for the local SHK ERP. References are checked on write."""
# field syntax name|label|type (ref:module, text, long, date, datetime, int, money, bool, select)
def fields(s):
    return [dict(zip(("key","label","type"), p.split("|"))) for p in s.split(";") if p]
def spec(label, s, initial="Aktiv"):
    return {"label":label,"fields":fields(s),"initial":initial}
COMMON="name|Bezeichnung|text"
CUSTOMER="customer|Kunde|ref:customers"
PROPERTY="property|Objekt|ref:properties"
EMP="employee|Mitarbeiter|ref:employees"
PROJECT="project|Projekt|ref:projects"
ASSET="asset|Anlage|ref:assets"
SPECS={
"customers":spec("Kunden","name|Name / Firma|text;category|Kategorie|select:Privat,Gewerbe,Hausverwaltung,Öffentlich;address|Anschrift|text;email|E-Mail|text;phone|Telefon|text;notes|Notizen|long"),
"suppliers":spec("Lieferanten","name|Firma|text;address|Anschrift|text;email|E-Mail|text;phone|Telefon|text;shop|Shop / Kennung|text"),
"properties":spec("Objekte",COMMON+";"+CUSTOMER+";address|Adresse|text"),
"manufacturers":spec("Hersteller",COMMON+";website|Website|text;notes|Hinweise / Kontakt|long"),
"assets":spec("Anlagen",COMMON+";"+PROPERTY+";manufacturer|Hersteller|ref:manufacturers;model|Modell|text;serial|Seriennummer|text;installed|Einbaudatum|date"),
"employees":spec("Mitarbeiter","name|Name|text;role|Funktion|select:Büro,Monteur,Disposition,Leitung;rate|Stundensatz netto|money;phone|Telefon|text"),
"teams":spec("Teams",COMMON+";lead|Teamleitung|ref:employees"),
"projects":spec("Projekte",COMMON+";"+CUSTOMER+";"+PROPERTY+";priority|Priorität|select:Normal,Hoch,Dringend;budget|Budget netto|money;notes|Beschreibung|long","Geplant"),
"offers":spec("Angebote",COMMON+";"+CUSTOMER+";"+PROJECT+";valid|Gültig bis|date;lines|Positionen|lines;tax|USt. Prozent|int;notes|Bemerkung|long","Entwurf"),
"confirmations":spec("Auftragsbestätigungen",COMMON+";"+CUSTOMER+";"+PROJECT+";offer|Angebot|ref:offers;lines|Positionen|lines;tax|USt. Prozent|int","Entwurf"),
"invoices":spec("Rechnungen",COMMON+";"+CUSTOMER+";"+PROJECT+";confirmation|Auftragsbestätigung|ref:confirmations;kind|Rechnungstyp|select:Standard,Abschlag,Teil,Schluss;due|Fällig am|date;lines|Positionen|lines;tax|USt. Prozent|int;notes|Bemerkung|long","Entwurf"),
"calls":spec("Telefonannahme",CUSTOMER+";caller|Anrufer|text;phone|Rückrufnummer|text;topic|Anliegen|long;priority|Dringlichkeit|select:Normal,Hoch,Notfall","Neu"),
"service":spec("Kundendienst",COMMON+";"+CUSTOMER+";"+PROPERTY+";"+ASSET+";"+EMP+";priority|Dringlichkeit|select:Normal,Hoch,Notfall;date|Termin|datetime;duration|Dauer Stunden|int;notes|Problem / Bericht|long","Neu"),
"appointments":spec("Kalender",COMMON+";"+EMP+";"+PROJECT+";start|Beginn|datetime;end|Ende|datetime;type|Typ|select:Kundendienst,Wartung,Montage,Aufmaß,Büro","Geplant"),
"maintenance":spec("Wartungsverträge",COMMON+";"+CUSTOMER+";"+ASSET+";interval|Intervall Monate|int;due|Nächste Fälligkeit|date;price|Preis netto|money","Aktiv"),
"orders":spec("Einkauf",COMMON+";supplier|Lieferant|ref:suppliers;"+PROJECT+";lines|Positionen|lines;expected|Lieferdatum|date","Entwurf"),
"items":spec("Artikel & Lager",COMMON+";sku|Artikelnummer|text;supplier|Lieferant|ref:suppliers;cost|EK netto|money;price|VK netto|money;stock|Anfangsbestand|int;minimum|Mindestbestand|int"),
"services":spec("Leistungskatalog",COMMON+";price|Preis netto|money;unit|Einheit|text"),
"rates":spec("Stundensätze",COMMON+";price|Satz netto|money"),
"times":spec("Zeiterfassung",EMP+";"+PROJECT+";service|Einsatz|ref:service;date|Datum|date;minutes|Minuten|int;notes|Tätigkeit|long","Eingereicht"),
"reports":spec("Baustellenberichte",COMMON+";"+PROJECT+";"+EMP+";date|Datum|date;notes|Arbeiten / Messwerte / Material|long;signature|Unterzeichner|text","Entwurf"),
"tasks":spec("Aufgaben",COMMON+";"+EMP+";"+PROJECT+";due|Fällig am|date;notes|Beschreibung|long","Offen"),
}
TRANSITIONS={
"projects":{"Geplant":["In Bearbeitung","Abgebrochen"],"In Bearbeitung":["Abgeschlossen","Abgebrochen"]},
"offers":{"Entwurf":["Versandbereit"],"Versandbereit":["Angenommen","Abgelehnt","Abgelaufen"]},
"confirmations":{"Entwurf":["Bestätigt"]},
"invoices":{"Entwurf":["Gebucht"],"Gebucht":["Teilbezahlt","Bezahlt"],"Teilbezahlt":["Bezahlt"]},
"calls":{"Neu":["Bearbeitet","Rückruf"] ,"Rückruf":["Bearbeitet"]},
"service":{"Neu":["Geplant","Geparkt"],"Geparkt":["Geplant"],"Geplant":["In Arbeit","Abgesagt"],"In Arbeit":["Erledigt"],"Erledigt":["Abrechnungsbereit"]},
"appointments":{"Geplant":["Erledigt","Abgesagt"]},
"maintenance":{"Aktiv":["Pausiert"],"Pausiert":["Aktiv"]},
"orders":{"Entwurf":["Bestellt","Storniert"],"Bestellt":["Geliefert","Storniert"]},
"times":{"Eingereicht":["Freigegeben","Abgelehnt"]},
"reports":{"Entwurf":["Abgeschlossen"]},
"tasks":{"Offen":["Erledigt"]},
}
