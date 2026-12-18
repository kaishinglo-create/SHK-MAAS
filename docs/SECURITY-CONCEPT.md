# SECURITY-CONCEPT – MAAS

Stand: 2026-12-16 | Status: DRAFT_FOR_IMPLEMENTATION

## Ziele
Single-Company-Isolation, minimale Angriffsfläche, nachvollziehbare Aktionen, sichere Offline-Fähigkeit.

## Maßnahmen (MVP -> Ausbau)
- **Zugriff:** kein Public Signup; Device-Enrollment durch Admin; Gerätezertifikat/Token; Mitarbeiter-RBAC; session binding an Gerät.
- **Netzwerk:** Backoffice nur intern/VPN/Tailscale o.ä.; TLS; keine ungeschützten öffentlichen Endpunkte.
- **Secrets:** lokale Secret-Datei/OS-keystore/Vault-Äquivalent; keine Secrets im Repo; Rotation dokumentiert.
- **Startup-Config-Validierung (P0-SEC-001, umgesetzt):** `MAAS_JWT_SECRET` und `MAAS_DEVICE_ENROLL_SECRET` müssen vor API-Start explizit gesetzt sein. Fehlende, leere und bekannte unsichere Beispiel-/Platzhalterwerte werden abgelehnt; der Server startet nicht. Mindestlängen (JWT >= 32 Zeichen, Enrollment >= 16 Zeichen) sind nur Mindestanforderungen und **kein** Entropienachweis — Werte müssen zufällig und nicht erratbar sein.
- **Daten:** PostgreSQL Rollenleast-privilege; Verschlüsselung at-rest für Backups/Device-Cache; sensible Felder klassifiziert.
- **Audit:** append-only Audit-Log für Login, Datenzugriff, Mutationen, Agent-Aktionen, Freigaben, Exporte.
- **Agenten:** Tool-Allowlist, Zod I/O, Policy-Gates, Rate-Limits, Kill-Switch, Prompt-Injection-Filter (Input/Tool-Output/Knowledge).
- **Integrationen:** Adapter-Sandbox, allowlisted Domains/Endpoints, keine Credentials im Prompt, keine Bestellungen ohne Approval.
- **Betrieb:** Backups, Restore-Tests, Healthchecks, Incident-Log, Update-Prozess.
- **Mobile:** Geräte-MDM/Remote-Wipe-Fähigkeit organisatorisch + App-seitiger Token-Revoke; lokaler Cache verschlüsselt.

## Verbote
- Keine echte Bestellung/Rechnung ohne Freigabe.
- Keine Sicherheits-/Reparaturanweisungen an Endkunden durch KI.
- Keine automatische Umgehung von Freigaben durch Self-Healing.
