# MAAS SHK

Eigenständiges System für den SHK-Betrieb Maas. Das Repository enthält die MAAS-Office-AI-Struktur mit TypeScript-Workspaces sowie einen lokal startbaren Python-ERP-Prototyp.

## Lokales SHK-ERP

Mit Python 3.10 oder neuer im Repository starten.

```bash
python3 server.py
```

Danach http://127.0.0.1:8766 öffnen. Die Daten liegen standardmäßig in `data/`. Optional ist `python3 server.py --port 9000 --data-dir /pfad/zur/datenablage` möglich.

| Bereich | Verfügbare Funktionen im lokalen ERP |
|---|---|
| Büro | Kunden, Objekte, Anlagen, Aufgaben, Kalender, Telefonnotizen |
| Belege | Angebote, Auftragsbestätigungen, Rechnungsentwürfe, Buchung, Zahlungen, Storno, Mahnentwurf, PDF |
| Projekte | Projekte, Bautagebuch, Berichte mit Unterschriftsanhang, Materialnachweise, Kosten und Nachkalkulation |
| Service | Kundendienst, Wartungsverträge, Terminplanung, manuelle Messwerte mit Grenzwertmeldungen |
| Fachrechner | 51 Rechner für Wärme, Hydraulik, Sanitär, PV, Schall und Wirtschaftlichkeit |
| Raumplanung | Raumaufmaß, Grundriss und schematische räumliche Badansicht |
| Einkauf | Lieferanten, Artikel, Bestellungen, Lagerbewegungen und CSV-Spaltenzuordnung |
| Personal | Mitarbeiter, Teams, Zeitbuchungen, Abwesenheiten, Arbeitszeitmodelle und Monatsübersicht |
| Fuhrpark | Fahrzeuge, Fälligkeitshinweise und Fahrtenbuch |
| Daten | CSV-Import mit Vorschau, CSV-Export, PDF und UBL-XML-Entwurf |
| Assistenz | Lokale Suche, Rechnerauswahl und KI-Kontingentbuchungen |

Die Funktionen sind unabhängig vom TypeScript-Backend ausführbar. Eine gemeinsame Datenbank oder automatische Synchronisierung mit den Workspaces ist noch nicht angebunden. Die Fachrechner dienen der Vorplanung. Normgerechte Nachweise und Herstellerwerte müssen fachlich geprüft werden.

## Prüfung

```bash
python3 -m unittest -v
node --check app.js
node --check fach-ui.js
```

Die Tests verwenden temporäre SQLite-Datenbanken. Für die Python-Oberfläche sind keine zusätzlichen Pakete erforderlich.

## Grenzen und Anbindungen

Der Server bindet ausschließlich an 127.0.0.1 und ist für einen vertrauenswürdigen Einzelplatz vorgesehen. Vor Mehrbenutzerbetrieb sind Authentifizierung, Rechteprüfung, TLS, Backups, Wiederherstellung und Sicherheitsprüfung erforderlich. Die mobile Ansicht ist responsiv. Native LiDAR-Erfassung, Offline-Synchronisierung einer Monteur-App und Live-Telefonie sind offen.

Telefonannahme und Messwerte werden lokal erfasst. Echtzeitmonitoring, Modellaufrufe und Großhandels-/Hersteller-APIs benötigen konkrete Anbieteradapter und freigegebene Zugänge. CSV-Zuordnung unterstützt lokale Artikeldaten. Die Badansicht nutzt manuelle Maße und schematische Objektkörper.

UBL ist ein unvalidierter XML-Entwurf. XRechnung, ZUGFeRD, DATEV und GoBD-konformer Betrieb benötigen zusätzliche Umsetzung und Fachprüfung. Es werden keine Nachrichten, Bestellungen oder Zahlungen extern ausgelöst.

## Bestehende Projektstruktur

`apps/` und `packages/` enthalten die TypeScript-Workspaces. Architektur, Roadmap und Register liegen unter `docs/` und `registry/`. Die Python-Dateien im Wurzelverzeichnis bilden den eigenständig startbaren lokalen ERP-Prototyp.

- `fachrechner.py` enthält den Rechnerkatalog und die Berechnungen.
- `betriebsfunktionen.py` ergänzt Fachmodule, Prüfungen und Auswertungen.
- `dokumente.py` erzeugt lokale PDF- und XML-Entwürfe.
- `fach-ui.js` ergänzt die Oberfläche.
