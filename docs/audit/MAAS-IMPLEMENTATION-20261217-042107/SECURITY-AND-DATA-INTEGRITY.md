# MAAS Implementation Audit — Security & Data Integrity

## Beobachtungen (Code/Evidenz)

### Authentifizierung / Gerätebindung
- Registrierung öffentlich deaktiviert: `POST /auth/register` liefert 404 (`apps/api/src/app.ts`).
- Device-Enrollment per `enrollSecret` + Fingerprint (`/auth/device/enroll`), Geräte werden `ACTIVE`/upserted.
- Login erfordert `email+password+deviceFingerprint`; nur aktive Geräte akzeptiert (`DEVICE_NOT_AUTHORIZED`).
- JWT-Session (`HS256`, 12h) enthält `sub/role/deviceId/email` (`packages/security/src/index.ts`).
- Passwortprüfung: PBKDF2 (`pbkdf2:...`) oder Legacy SHA256 (`maas:<password>`); Seed nutzt Legacy-Dev-Hash (`packages/db/prisma/seed.ts`).

### Autorisierung (RBAC)
- Rollen/Permissions statisch in `packages/shared/src/roles.ts`; Enforcement per `requirePerm`.
- Audit-Log-Endpunkt ist auf `audit:read` begrenzt (BUCHHALTUNG/ADMIN/GF lt. Matrix).
- Unit-Test belegt Admin darf `devices:manage`, Monteur nicht `invoices:approve` (`packages/shared/src/roles.test.ts`).

### Audit / Nachvollziehbarkeit
- Mutierende Endpunkte schreiben `auditLog`-Einträge (Customer/Property/Asset/ServiceCase/WorkOrder/Appointment/Material/Supplier/Manufacturer/Voice/Workflow/Job/Kill-Switch).
- Workflow/Job-Engine schreibt zusätzlich WorkflowEvents/Job-Status/AuditLogs.

### Datenintegrität / Engine
- Workflow-Transitions werden geprüft (`ILLEGAL_TRANSITION`); Steps transaktional aktualisiert.
- Job-Engine nutzt Idempotency-Key (Unique + Race-Handling), Leasing, Fencing-Token-Prüfung (`LEASE_FENCE_LOST`), Retry/Backoff, Dead-Letter, Reclaim/Sweep.
- ServiceCase-Workflow prüft Kundenbezug vor Start (`VALIDATION_CUSTOMER_MISSING`).

### Betrieb / Exposure
- CORS auf `origin:false` gesetzt (keine offene Browser-CORS-Freigabe).
- Keine Rate-Limits, keine Account-Lockout-Logik, keine MFA, keine Session-Revocation-Liste.
- Keine Backup/Restore-Skripte, keine CI-Sicherheitsprüfungen, keine Deployment-Hardening-Konfig im Repo.

## Befunde / Risiken

| ID | Schwere | Befund | Evidenz | Risiko | Empfohlene nächste Maßnahme |
|---|---|---|---|---|---|
| SEC-01 | P0 | Unsichere Default-Secrets für JWT/Device-Enrollment im Code-Fallback | `apps/api/src/app.ts` config Defaults | Bei fehlender Env-Konfiguration schwache/bekannte Secrets | Startup fail-fast wenn Secrets fehlen/zu kurz/nicht gesetzt |
| SEC-02 | P1 | Legacy-SHA256-Passwortpfad + Dev-Seed-Hash | `app.ts` `verifyPassword` legacy; `seed.ts` SHA256 | Schwächere Alt-Passwortpfade/Inkonsistenz | Migrationspfad auf PBKDF2/Argon2, Legacy nur kontrolliert migrieren |
| SEC-03 | P1 | Keine Benutzerverwaltung/Passwortwechsel/Disable-Endpunkte | nur Login/Enroll; kein User-CRUD | Operative Risiken bei Mitarbeiterwechsel | Admin-API für User/Device Lifecycle + Audit |
| SEC-04 | P1 | Kein Rate-Limit/Lockout/Abuse-Schutz auf Auth-Endpunkten | `app.ts` login/enroll ohne Limiter | Brute-Force/Abuse-Risiko bei Netzexposition | Rate-Limit + Lockout + Monitoring |
| SEC-05 | P1 | "Betrieb ohne Anmeldung" unvereinbar mit aktuellem Schutzmodell ohne Netzisolation | Auth erforderlich; keine Zero-Login-Mode-Implementierung | Unbeabsichtigte Datenexposition bei LAN/Remote-Freigabe | Expliziten Betriebsmodus entscheiden: lokal-only + OS/User-Absicherung oder Login beibehalten |
| SEC-06 | P1 | Keine Backup/Restore/DR-Verfahren im Code/Script | keine Scripts/Docs dafür | Datenverlust-Risiko | pg_dump/restore-Runbook + Restore-Test |
| SEC-07 | P2 | Lint prüft nur 2 einfache Muster | `scripts/lint.mjs` | begrenzte Sicherheitswirkung | echte SAST/Dependency/Secret-Scans ergänzen (lokal) |
| DI-01 | P0 | Geschäftsobjekte für Rechnung/Zahlung fehlen | Schema/API ohne Invoice/Payment | keine belastbare Abrechnung, Risiko manueller Schattenprozesse | Domänenmodell + Constraints + Tests vor Nutzung |
| DI-02 | P1 | Keine Idempotenz/Conflict-Strategie für mobile Offline-Sync (da Sync fehlt) | keine Sync-Endpunkte/Tabellen | spätere Dubletten/Konflikte bei Nachrüstung | Sync-Protokoll mit Idempotency Keys/Versionen designen |
| DI-03 | P1 | Audit-Logs nicht manipulationsgeschützt signiert/append-only | `AuditLog` normale Tabelle | begrenzte forensische Belastbarkeit | DB-Rechte/Append-only-Strategie/Export-Hardening |

## Datenschutz / lokale Verarbeitung (Beobachtung)
- README/Docs behaupten local-first/DSGVO-orientiert; Code enthält lokale DB/kein Cloud-LLM-SDK.
- Voice-Events speichern Transkript/Summary in DB; Recording-Flag default aus (`MAAS_CALL_RECORDING_DEFAULT`).
- Keine Lösch-/Aufbewahrungsmechanik im Code gefunden (nur Doku-Plan).

## Grenzen
- Keine Pen-Test-/Runtime-Sicherheitsprüfung durchgeführt.
- Keine rechtliche DSGVO/GoBD-Konformitätsbewertung.
