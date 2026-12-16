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
