# Werkfeld – Handwerk mobil

Eigenständiger lokaler Feldservice-Prototyp für Handwerksbetriebe. Die öffentlich beschriebene MeisterQ-App diente als funktionale Orientierung. Gestaltung, Datenmodell und Implementierung sind eigenständig. Es werden keine MeisterQ-Konten, internen Schnittstellen oder Originaldateien verwendet.

## Start

Voraussetzung ist Node.js 20 oder neuer. Im Verzeichnis dieser App ausführen.

```sh
npm test
npm start
```

Danach http://127.0.0.1:3000 öffnen. Mit `PORT=3001 npm start` kann ein anderer Port gewählt werden. Es sind keine npm-Abhängigkeiten oder kostenpflichtigen Dienste erforderlich.

## Funktionen

- Tagesübersicht, Kalender, Auftragsliste und Auftragsdetails
- Aufträge anlegen, Termin und Status ändern, Berichte und Fotos speichern
- Stempeluhr mit Pause, Wochenübersicht, manuelle Zeiten und lokale Urlaubsvormerkung
- Kundenkontakte mit Anruf, E-Mail und optionaler Navigation über einen externen Kartendienst
- Projekte mit Mängeln, Aufgaben, Textdokumente und Sortiment
- Lokaler, regelbasierter Assistent für Termine, Kunden und Zeiten
- IndexedDB-Speicherung, Änderungsverlauf, JSON-Backup und Import
- Responsive Oberfläche und Offline-App-Shell nach dem ersten erfolgreichen Laden

## Betrieb und Grenzen

Die App startet mit fiktiven Beispieldaten. Daten bleiben im Browserprofil und werden durch Löschen der Websitedaten entfernt. Backups enthalten auch Fotos und sollten geschützt aufbewahrt werden. Browser und Geräte teilen keine Daten. Der lokale Änderungsbestand ist eine Grundlage für spätere Synchronisierung, besitzt derzeit aber keinen Betriebsserver oder automatischen Versand.

Der Assistent nutzt lokale Suchregeln. Diktat hängt von der Browserunterstützung ab und kann je nach Browser einen externen Sprachdienst verwenden. Navigationslinks öffnen auf Wunsch einen externen Kartendienst. Die App besitzt derzeit keine Benutzeranmeldung, Rollenprüfung oder serverseitige Zugriffskontrolle. Sie ist für lokale Tests vorgesehen. Für den betrieblichen Einsatz fehlen unter anderem Mandantentrennung, serverseitige Autorisierung, sichere Synchronisierung und Backup-Verfahren.

## Einordnung in SHK-MAAS

Dieses Verzeichnis ist ein separat startbares Modul. Es verändert die bestehende ERP-Laufzeit nicht. Die lokalen Vorgänge können später über eine abgesicherte API mit dem ERP verbunden werden. Eine solche Verbindung ist noch nicht implementiert.
