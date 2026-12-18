# MAAS-INFRA-01 – Remote-Access-Security (Hybrid)

Stand: 2026-12-16. Gilt für `MAAS_RUNTIME_MODE=hybrid`. Keine ungeschützte Veröffentlichung lokaler APIs oder Datenbanken.

## 1. Sicherheitsziele

- Vertraulichkeit: SHK-Kunden-/Betriebsdaten nur für authentisierte, autorisierte Geräte/Nutzer.
- Integrität: keine unautorisierte Änderung von Aufträgen/Freigaben/Rechnungsdaten.
- Nachvollziehbarkeit: Audit-Log für sicherheitsrelevante Aktionen.
- Verfügbarkeit: kontrollierter Remote-Zugriff ohne lokale Kernkompromittierung.

## 2. Referenz-Design

```text
Internet
  -> (VPN/Zero-Trust Tunnel + MFA)
    -> Reverse Proxy (TLS, Rate-Limit, WAF-Regeln)
      -> MAAS API (Fastify, localhost/LAN)
        -> PostgreSQL (localhost/private LAN only)
```

## 3. Pflichtkontrollen

### Netzwerk
- DB-Port (5432) nur localhost/private Netz, nie WAN.
- API nur hinter Reverse Proxy oder VPN.
- Firewall deny-by-default inbound.
- Rate-Limits auf Login/Voice/Webhook/Write-Endpunkten.

### Identität & Geräte
- Kein Public-Registration-Endpunkt (Ist-Stand: 404).
- Device-Enrollment nur mit `MAAS_DEVICE_ENROLL_SECRET` aus sicherem Secret-Store.
- Rollen/RBAC serverseitig erzwingen (Ist-Stand vorhanden).
- Starke Passwörter/MFA auf Gateway-Ebene (zusätzlich zu App-Login).

### Transport
- HTTPS extern verpflichtend (TLS 1.2+; bevorzugt 1.3).
- HSTS am externen Proxy.
- Interne Verbindungen ebenfalls geschützt, wo praktikabel.

### Secrets
- Secrets nur in Env/Secret-Store, nie im Repo.
- Rotation für JWT/Enroll/Webhook-Secrets planen.
- Getrennte Secrets pro Test/Prod.

### Audit & Monitoring
- Audit-Log für Login, Device-Enroll, Freigaben, Job-Kill-Switch, Admin-Aktionen.
- Zugriff logs (Proxy + API) mit Zeitstempel/IP/User-Agent.
- Alarm bei Login-Fehler-Spikes, ungewöhnlichen Device-Enrollments, DB-Fehlern, Job-Dead-Letter-Anstieg.

### Daten & Backups
- Kanonische DB bleibt lokal.
- Backup vor Exponierung neuer Remote-Features.
- Restore-Drill dokumentiert.

## 4. Offline-Synchronisierung (Monteur)

- Sync-API nur authentifiziert + device-authorized.
- Jede Mutation mit Idempotency-Key.
- Serverseitige Konfliktauflösung deterministisch protokollieren.
- Fotos/Dokumente: Upload erst nach Auth; Metadaten und Datei-Referenz atomar verknüpfen.
- Bei Konflikt: keine stille Datenverlust-Überschreibung; Audit-Eintrag.

## 5. Incident-Minimum

- Kill-Switch für Jobs vorhanden (bestehend) – Runbook definieren.
- Remote-Zugriff schnell deaktivierbar (Tunnel/VPN aus).
- Compromised Device: Device-Status sperren, Sessions invalidieren, Audit prüfen.
- Secret-Leak: Secret rotieren, betroffene Tokens entwerten, Logs prüfen.

## 6. Explizit verboten

- PostgreSQL direkt öffentlich.
- API ohne Auth/TLS öffentlich.
- Produktivdaten in Testumgebung.
- Neue externe Provider ohne Owner-/Datenschutz-Freigabe.
