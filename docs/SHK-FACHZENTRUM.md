# SHK-Fachzentrum

Lokale Erweiterung von MAAS Office AI. Die öffentliche Beschreibung von SHK Pro diente als Funktionsübersicht. Formeln, Datenmodelle und Oberflächen sind eigenständig.

## Bedienung

Nach Installation der Workspace-Abhängigkeiten:

```sh
npm run db:generate
npm run build
npm run typecheck
npm run test:unit
```

Eine separate Testdatenbank konfigurieren und die Migrationen einschließlich `0003_shk_business` mit `npm run -w @maas/db migrate:deploy` anwenden. Die Migration wurde während der Entwicklung nicht auf eine Betriebsdatenbank angewendet. Anmeldung und Gerätefreigabe erfolgen über das vorhandene System.

```sh
npm run dev:api
npm run dev:web
npm run -w @maas/monteur dev
```

Web läuft auf 127.0.0.1:5173, Monteur auf 127.0.0.1:5174, API auf 127.0.0.1:3001. Entwicklungs-Proxys leiten /api an die lokale API weiter. Keine Standardzugänge für den Betriebsbetrieb verwenden.

## Funktionsumfang

| Bereich | Umgesetzt | Grenze |
| --- | --- | --- |
| Fachrechner | Heizlast-Überschlag, Wärmeübertragung, Lüftung, Volumenstrom, Rohr, Druckverlust, Heizkörper, Fußbodenheizung, Wärmepumpe, Speicher, PV, Schall, Kühlung, Wasser, Raummaße | Vereinfachte Modelle. Keine zertifizierte DIN-Berechnung oder Förderzusage. |
| Betriebsdaten | Angebote, Rechnungsentwürfe, Zahlungshinweis, Wartungsverträge, Projekte, Bautagebuch, Rapport mit Material und Bestätigungsname | Interne Freigaben. Bestätigungsname ist keine qualifizierte elektronische Signatur. |
| Buchhaltung | Belege, Steuersummen, Projektkosten aus freigegebenen Ausgaben, CSV und Druck | Keine vollständige Finanzbuchhaltung oder DATEV-zertifizierte Schnittstelle. |
| E-Rechnung | UBL-XML-Entwurf für freigegebene Rechnungen, mit manuellen Parteien- und Zahlungsdaten | Vor Einsatz mit passender KoSIT-Konfiguration validieren. Keine bestätigte XRechnung-Konformität, kein Versand und kein steuerliches Nummernkreissystem. |
| Zeiten | Stempeluhr im Monteur-Tab mit Pause, Auftragsbezug, Soll/Ist-Differenz, Abwesenheiten, CSV und Druck | Sollzeit im Büro prüfen. Monatsabschluss und Lohnabrechnung bleiben offen. |
| Fuhrpark | Fahrzeugdaten, HU-/Versicherungsfristen, Fahrten mit Kilometerdifferenz | Manuelle Einträge. Keine Zusicherung einer finanzamtskonformen manipulationssicheren Fahrtenbuchführung. |
| Monitoring | Manuelle Messwerte, Grenzwertprüfung und lokale Hinweise | Keine laufende Herstellertelemetrie oder Push-Benachrichtigung. |
| Telefon | Bestehende Voice-Ereignisse und Zusammenfassungen, zusätzliche Telefonnotizen | Kein aktivierter Live-Telefonanbieter und keine automatische Anrufannahme. |
| Fachhilfe | Lokale regelbasierte Rechner- und Bedienhinweise | Kein Sprachmodell oder verifizierter Normenchat. |
| Raum und Typenschild | Manuelle Raummaße, optionale lokale OCR für Bilder/PDF | Keine native LiDAR-Messung, OCR-Ergebnisse müssen geprüft werden. |
| Monteur | Zugewiesene offene Aufträge, Rapportentwurf und Zeitbuchung | Online zur lokalen API; keine geräteübergreifende Offline-Synchronisierung. |

## Optionale Texterkennung

Die API nutzt bei expliziter Aktivierung lokale Programme `tesseract` mit Sprachdaten `deu+eng` und `pdftotext`. Diese Programme werden nicht automatisch installiert. `MAAS_LOCAL_OCR_ENABLED=true` aktiviert die Funktion. Uploads sind auf 3 MB begrenzt und werden zur lokalen API übertragen. Die API speichert die Datei dabei nicht. Vor Einsatz Parser und Ressourcenbegrenzung auf dem Zielsystem prüfen.

## Freigaben und Daten

Datensätze starten als Entwurf. Freigabe und Zahlungsvermerk erfordern passende Rollen. Änderungen verwenden eine Revision und werden im Audit protokolliert. Freigegebene Datensätze sind über die Bearbeitungsroute gesperrt. Externe Zahlungen, Bestellungen und Nachrichten werden nicht ausgelöst. Die bestehenden Sicherheits- und Datenschutzkonzepte gelten weiterhin. Vor Pilotbetrieb sind Datenbank-, Rollen-, Wiederherstellungs- und End-to-End-Tests erforderlich.

## Referenzen

- Funktionsübersicht: https://apps.apple.com/de/app/shk-pro-heizlast-ki-chat/id6759857198
- XRechnung und Prüfartefakte: https://xeinkauf.de/xrechnung
- KoSIT-Validierung: https://github.com/itplr-kosit/validator-configuration-xrechnung
