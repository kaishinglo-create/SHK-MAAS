# MAAS Office AI

Lokaler SHK-ERP-Prototyp für einen Betrieb. Die TypeScript-Anwendung enthält ein Büro-Cockpit, eine Monteur-Webansicht, eine Fastify-API und PostgreSQL/Prisma. Der ursprüngliche Python-Prototyp im Repository bleibt separat erhalten.

## Funktionsumfang

- Kunden, Objekte, Anlagen, Servicefälle, Arbeitsaufträge, Zuweisung und Terminvorschläge mit Bestätigung
- Angebote, Aufträge und Rechnungsentwürfe mit Freigabe und Weiterführung
- Bestellungen, Lagerplätze, Wareneingang und begründete Bestandsänderungen
- Wartungspläne mit fälligen Aufgaben, Zeiterfassung, Montageberichte, Aufgaben, Preislisten und Dokumentreferenzen
- Rechnungsfreigabe und Erfassung von Teil- und Vollzahlungen
- Monteuransicht für zugewiesene Aufträge, Statusmeldungen und Berichte mit Zeitangabe
- Telefonereignisse und Zusammenfassungen über API, lokaler KI-Entwurfsmodus, optional lokales Ollama-Modell
- Rollen, Geräteverwaltung, Audit-Protokoll, Workflow-Freigaben, Job-Engine und Kill-Switch

## Lokaler Start

Vorausgesetzt werden Node.js 22 oder neuer und eine eigene PostgreSQL-Datenbank. Nur lokale Testdaten verwenden.

1. Abhängigkeiten installieren und Client erzeugen
   ```bash
   npm ci
   npm run db:generate
   npm run build
   ```
2. Umgebungsvariablen für die jeweilige Shell setzen. Für beide Schlüssel unabhängige Zufallswerte verwenden.
   ```bash
   export DATABASE_URL='postgresql://USER:PASSWORD@127.0.0.1:5432/maas?schema=public'
   export MAAS_JWT_SECRET="$(openssl rand -hex 32)"
   export MAAS_DEVICE_ENROLL_SECRET="$(openssl rand -hex 32)"
   npm run -w @maas/db migrate:deploy
   ```
3. Für eine leere Datenbank einmalig einen Administrator anlegen. Passwort und Schlüssel sicher verwalten und nach dem Bootstrap aus der Shell entfernen.
   ```bash
   export MAAS_BOOTSTRAP_EMAIL='admin@example.invalid'
   export MAAS_BOOTSTRAP_DEVICE='office-device-001'
   read -rs MAAS_BOOTSTRAP_PASSWORD
   export MAAS_BOOTSTRAP_PASSWORD
   npm run db:bootstrap
   unset MAAS_BOOTSTRAP_PASSWORD MAAS_BOOTSTRAP_EMAIL MAAS_BOOTSTRAP_DEVICE
   ```
4. API und Oberfläche in separaten Shells mit derselben Datenbank- und Schlüsselkonfiguration starten
   ```bash
   npm run dev:api
   npm run dev:web
   ```
   Büro unter http://127.0.0.1:5173, Monteuransicht mit `npm run -w @maas/monteur dev` unter http://127.0.0.1:5174. Die Gerätekennung beim ersten Login entspricht `MAAS_BOOTSTRAP_DEVICE`. Weitere Geräte können mit dem Registrierungsschlüssel angemeldet werden. Eine Gerätekennung ist kein hardwaregebundener Sicherheitsnachweis.

## KI und Integrationen

Standardmäßig wird eine lokale Vorlage erzeugt. Ein lokales Ollama-Modell lässt sich mit `MAAS_ENABLE_LOCAL_AI=true` und `MAAS_OLLAMA_MODEL` aktivieren. Der API-Aufruf erfolgt an `127.0.0.1:11434`. Das Monatskontingent zählt konservative lokale Einheiten aus Eingabebytes und Ausgabeplatzhalter. Entwürfe benötigen menschliche Prüfung. Es werden keine Cloud-Modelle automatisch aufgerufen.

## Prüfungen

```bash
npm run build
npm run lint
npm run test:unit
MAAS_TEST_DATABASE_URL='postgresql://USER:PASSWORD@127.0.0.1:5432/maas_test?schema=public' npm run test:erp
```

Der ERP-Integrationstest benötigt eine isolierte, migrierte Testdatenbank und legt Testdatensätze an. Die älteren Integrations- und DB-Tests starten eigene PostgreSQL-17-Instanzen und benötigen die Programme unter `/usr/lib/postgresql/17/bin` sowie einen Benutzer ohne root-Rechte.

## Grenzen

Die Anwendung ist ein Prototyp. Rechnungsnummern und Zahlungsstatus dienen der lokalen Erprobung. Steuerliche Pflichtangaben, GoBD-konforme Buchführung, revisionssichere Belegarchivierung, Storno- und Korrekturverfahren sowie verbindliche Buchungsschnittstellen sind offen. Dokumente sind Referenzen, kein Dateiarchiv. Die Monteuransicht benötigt eine aktive Verbindung. Live-Telefonie, Großhändler- und Hersteller-APIs benötigen separat geprüfte Adapter und Zugangsdaten. Vor einem Betrieb mit echten Daten sind unter anderem Datenschutz-, Sicherheits-, Backup- und Wiederherstellungstests erforderlich.

## Erweiterter Stand

Das Journal erzeugt ausgeglichene, unveränderliche Buchungssätze. Rechnungen werden nach Freigabe gesondert gebucht. Zahlungen und Gegenbuchungen erhalten eigene Sätze. Perioden können endgültig geschlossen werden. Die Datenbank erzwingt Ausgeglichenheit und verhindert Änderungen an Journalzeilen. Die Konten sind interne Beispielkonten und benötigen eine fachliche Kontenrahmen-Zuordnung.

### E-Rechnungen

Für einfache EUR-Rechnungen mit einheitlichem Steuersatz 7 % oder 19 % gibt es einen XRechnung-UBL-Export. Beim Buchen werden Verkäufer- und Käuferdaten sowie Leistungsdatum, Fälligkeit und Käuferreferenz eingefroren. `MAAS_EINVOICE_SELLER` erwartet JSON mit `name`, `street`, `zip`, `city`, `country`, `email`, `vatId`, `contact`, `phone` und `iban`. Beim Kunden müssen Anschrift und E-Mail vorliegen. Die Rechnungsfelder sind vor dem Buchen auszufüllen.

Der Export erfordert einen lokal installierten Validator-Wrapper unter `MAAS_XRECHNUNG_VALIDATOR`. Er erhält den XML-Dateipfad als einziges Argument und muss ausschließlich bei erfolgreicher Prüfung mit Exitcode 0 enden. Geeignet ist ein zur Zielversion passender KoSIT-Validator mit XRechnung-Konfiguration. Erfolgreich geprüfte XML-Dateien werden unveränderlich gespeichert. Der Validator selbst und eine fachliche Abnahme sind noch einzurichten. Steuerliche Sonderfälle, Steuererklärungen, vollständige Kreditoren- und Anlagenbuchhaltung sowie eine geprüfte GoBD-Verfahrensdokumentation sind offen.

### Telefonie

Twilio ist standardmäßig deaktiviert. Für den Betrieb werden Account-SID, Auth-Token, öffentliche HTTPS-Origin und eine feste Weiterleitungsnummer über die `MAAS_TWILIO_*`-Variablen benötigt. Im Twilio-Konto den eingehenden Voice-Webhook auf `/twilio/voice` und den Status-Callback auf `/twilio/status` als POST einstellen. Die öffentliche Origin muss exakt der von Twilio aufgerufenen Origin entsprechen. Signaturen werden mit dem offiziellen SDK geprüft. Wiederholte Ereignisse werden dedupliziert. Gespräche werden weitergeleitet und nicht aufgezeichnet. Live-Test und Kostenfreigabe stehen aus.

### Lieferanten

Der HTTPS-Adapter verwendet einen konfigurierten Lieferanten und Bearer-Token. `MAAS_SUPPLIER_BASE_URL` bezeichnet die vertrauenswürdige Basis-URL. `MAAS_SUPPLIER_ID` ist die UUID des passenden lokalen Lieferanten. `GET /products?query=...` erwartet JSON mit `items` und je Artikel `sku`, `name`, optional `priceCents` und `availability`. `POST /orders` erwartet `reference`, `supplierId` und `items` mit `sku` und `quantity`. Die Antwort enthält `orderId`. Der Header `Idempotency-Key` enthält die lokale Bestell-ID.

Bestellungen sind zusätzlich durch `MAAS_SUPPLIER_ORDER_ENABLED` gesperrt. Bei unklarem Ausgang muss der Lieferant vor einer erneuten Übermittlung geprüft werden. Der konkrete Großhändler muss diesen Vertrag unterstützen oder einen eigenen Adapter erhalten. Es wurden keine echten Bestellungen ausgelöst.

### Offline-Berichte

Die produktiv gebaute Monteur-Webansicht speichert zuletzt geladene Aufträge und ausstehende Berichte in IndexedDB. Nach erfolgreicher Anmeldung und Wiederverbindung werden Berichte mit stabiler Client-ID übertragen. Der Server prüft Benutzer, Auftragszuweisung und Nutzdaten-Hash. Konflikte bleiben zur Prüfung auf dem Gerät. Auftragsstatusänderungen erfordern eine Verbindung. Die PWA benötigt HTTPS oder localhost und eine gemeinsame Origin mit dem API-Reverse-Proxy unter `/api`. Ein verlorenes Gerät kann lokal gespeicherte Daten enthalten. Geräteschutz und Löschkonzept sind vor dem Einsatz zu prüfen.

### Abnahme vor Produktion

- Steuerberatung, Buchungsregeln, Kontenplan, Periodenabschluss und E-Rechnungs-Validator fachlich abnehmen.
- Originalbelege, Aufbewahrung, Zugriffsschutz, manipulationsgeschützte Backups und Wiederherstellung prüfen.
- Twilio und den konkreten Lieferanten in einer Testumgebung mit eigenen Zugangsdaten prüfen.
- Offline-Konflikte, Geräteverlust, Sitzungsablauf und Browser-Speichergrenzen testen.
- Datenbankrollen und getrennte Betriebs- und Migrationsrechte einrichten. Die Anwendung benötigt für Produktion eingeschränkte Rechte.

Referenzen für die fachliche Prüfung

- [BMF zur E-Rechnung](https://www.bundesfinanzministerium.de/Content/DE/FAQ/e-rechnung.html)
- [Twilio zur Webhook-Validierung](https://www.twilio.com/docs/usage/security)
