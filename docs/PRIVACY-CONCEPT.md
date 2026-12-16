# PRIVACY-CONCEPT – MAAS (DSGVO-orientiert)

Stand: 2026-12-16 | Status: DRAFT_FOR_IMPLEMENTATION (keine Rechtsberatung)

## Grundsätze
- Datenminimierung, Zweckbindung, Speicherbegrenzung, Integrität/Vertraulichkeit.
- Local-first: personenbezogene Daten standardmäßig lokal.
- Keine Übermittlung an Drittanbieter ohne dokumentierte Rechtsgrundlage, AVV/TOMs und Freigabe.

## Datenkategorien
- Kunden-/Kontakt-/Objektdaten, Termin-/Auftragsdaten, Kommunikationsprotokolle, Rechnungsdaten, Mitarbeiter-/Gerätedaten.

## Technische/organisatorische Maßnahmen
- RBAC + Gerätebindung + Audit-Log.
- Verschlüsselung in Transit und für Backups/Offline-Caches.
- Löschkonzept/Retentionsregeln (insb. Kommunikations-/Aufzeichnungsdaten).
- Gesprächsaufzeichnung **standardmäßig deaktiviert**; falls aktiviert: Opt-in, Hinweis, Zweck, Frist, Zugriff protokolliert.
- Export/Löschanfragen prozessual unterstützt (Datenklassen/Referenzen nachvollziehbar).
- Keine echten Kundendaten im Pilot ohne Freigabe.

## Offene Klärungen (Owner/Legal)
- Rechtsgrundlagen je Prozess (Vertrag, berechtigtes Interesse, Einwilligung).
- AVV/DPA für ggf. genutzte Telefonie/Integrationsanbieter.
- Aufbewahrungsfristen (GoBD/steuerlich vs. DSGVO-Löschung).
