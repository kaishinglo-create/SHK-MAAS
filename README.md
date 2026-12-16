# MAAS SHK ERP

Eigenständiges lokales ERP für Sanitär, Heizung und Klima. Die Arbeitsabläufe orientieren sich an der öffentlich sichtbaren und im angemeldeten Bereich beschriebenen Funktionalität von MeisterQ. Der Code und die Oberfläche wurden eigenständig erstellt.

## Start

Python 3.10+ mit Zeitzonendaten für Europe/Berlin genügt. Es sind keine zusätzlichen Python-Pakete erforderlich.

```bash
python3 server.py
```

Danach http://127.0.0.1:8766 öffnen. Strg+C beendet den Server. Optional lassen sich Port und Datenverzeichnis festlegen.

```bash
python3 server.py --port 9000 --data-dir ./data
```

Die Datenbanken werden beim ersten Start im Datenverzeichnis angelegt. Dieses Verzeichnis regelmäßig sichern und nicht in Git einchecken.

## Arbeitsbereiche

| Bereich | Lokal implementiert |
|---|---|
| Arbeitsplatz | Tageskennzahlen, Aufgaben, Kalender mit Monatsansicht |
| CRM | Kunden, Lieferanten, Objekte, Anlagen, Hersteller |
| Belege | Angebote, Auftragsbestätigungen, Rechnungsentwürfe, Buchung, Zahlung, Storno für unbezahlte Rechnungen |
| Projekte | Projektstatus, Priorität, Budget, Berichte und Anhänge |
| Kundendienst | Telefonnotizen, Dringlichkeit, Disposition, Status und Übernahme in einen Einsatz |
| Wartung | Verträge, Intervalle und Planung des nächsten Termins |
| Einkauf | Artikel, Preise, Bestellungen, Wareneingang bei vollständiger Lieferung, Lagerbewegungen |
| Personal | Mitarbeiter, Teams, Zeiterfassung und Einzelgenehmigung |
| Auswertung | Umsatz, offene Forderungen, freigegebene Stunden und Mindestbestände |
| Daten | CSV-Export, geprüfter CSV-Import für Kunden, Lieferanten und Artikel |
| Assistenz | Lokale Datensuche und Öffnen eines Angebotsentwurfs |
| KI-Nutzung | Monatskontingente, Teamlimits, Verbrauchsbuchungen und Protokoll |
| Betrieb | Firmenstammdaten und Änderungsprotokoll |

## Beispielablauf

1. Kunden und bei Bedarf Objekt und Anlage anlegen.
2. Angebot mit Positionen und Steuersatz erstellen.
3. Angebot auf „Versandbereit“ und nach tatsächlicher Annahme auf „Angenommen“ setzen.
4. Über „Weiterführen“ eine Auftragsbestätigung anlegen und bestätigen.
5. Die Bestätigung in einen Rechnungsentwurf übernehmen. Fälligkeit, Positionen und Steuer prüfen.
6. Rechnung buchen und Zahlung erfassen. Ein unbezahlter gebuchter Beleg kann einen Stornobeleg erhalten.

## Tests

```bash
python3 -m unittest -v
```

Optional bei installiertem Node.js die JavaScript-Syntax prüfen.

```bash
node --check app.js
```

Tests verwenden temporäre Datenbanken. Sie prüfen Belegkette, Zahlungen, Storno, Lager, Wartung, Import, Versionskonflikte, KI-Limits und HTTP-Zugriffsschutz.

## Betriebsgrenzen

Dieser Stand ist ein lokaler Entwicklungsprototyp für einen vertrauenswürdigen Einzelplatz. Der Server lauscht ausschließlich auf 127.0.0.1. Host-, Origin- und CSRF-Prüfungen schützen lokale Schreibzugriffe. Es gibt keine Benutzeranmeldung oder durchgesetzte Rollenrechte. Die Personal-Funktionsfelder sind Stammdaten. Für Mehrbenutzerbetrieb und mobile Geräte im Netz werden Authentifizierung, Rechte, TLS, Betriebskonzept und Sicherheitsprüfung benötigt.

Die Oberfläche ist mobil responsiv. Eine separate Offline-Synchronisierung der Monteur-App ist noch nicht implementiert. Fotos und PDF-Dateien können bis 5 MB lokal angehängt werden.

## Offene Integrationen

- Telefonie und HalloPetra, WhatsApp, E-Mail und echte KI-Modelle benötigen jeweils einen Anbieteradapter und freigegebene Zugangsdaten. Die Telefonannahme arbeitet derzeit mit manuellen Einträgen.
- IDS/OMD, DATANORM und Hersteller-APIs benötigen konkrete Lieferanten- beziehungsweise Formatadapter. Der generische CSV-Import und die lokale Artikelverwaltung sind vorhanden.
- CSV-Exporte und Druckansichten sind implementiert. Ein validierter DATEV-Export, XRechnung/ZUGFeRD, vollständige GoBD-Prozesse und gesetzeskonforme Belegnummernkreise sind noch zu entwickeln und fachlich abzunehmen.
- Die KI-Verbrauchsbuchung prüft lokale Limits. Vor einem Modellaufruf sind Reservierung, tatsächliche Abrechnung und Freigabe anzubinden.
- Versand, externe Bestellungen und Anrufe werden nicht automatisch ausgelöst. Für Echtbetrieb fehlen unter anderem Rollenprüfung, manipulationsgeschütztes Audit, Backup-/Restore-Verfahren und fachliche Abnahme.

## Struktur

- `server.py` HTTP-Server und lokale API
- `domain.py` Felder und Statusübergänge
- `store.py` Datenhaltung, Validierung und Geschäftsvorgänge
- `ki_core.py` lokale KI-Kontingente
- `index.html`, `app.js`, `style.css` Oberfläche
- `test_erp.py` automatisierte Tests
