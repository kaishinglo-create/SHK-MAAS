# MAAS Seed Closure

- **TASK-ID:** MAAS-SEED-CLOSURE-001
- **Zeitpunkt:** 2026-12-17 05:25:06 CET
- **Branch/HEAD:** `feature/maas-03-automation-engine` @ `fc27e65a956d6ea8ce8039a1ecfc93b8ee6d178e`
- **Basis:** `docs/audit/MAAS-P0-SEC-002-CLOSURE-20261217-051615.md` (offener Seed-Wiederholungs-Subtest)

## Ursache (exakt)

- Der fehlgeschlagene Subtest im vorherigen Closure-Lauf scheiterte nach dem ersten Seed-Lauf beim zweiten Seed-Lauf mit `P2002 Unique constraint failed on the fields: (\`sku\`)` bei `prisma.material.create()` (`packages/db/prisma/seed.ts`, Material `MAT-0001`).
- Einordnung: **(b) echte Nicht-Idempotenz des regulären Seeds**. Der Seed verwendete für Geschäftsdatensätze `create` ohne stabile Upsert-Identität (Customer/Property/Asset/ServiceCase/WorkOrder/Appointment/Material/CallRecord/CallSummary/AuditLog). Dadurch würden beim Wiederholungslauf Duplikate bzw. Unique-Kollisionen entstehen.
- Die vorherige Testkorrektur hatte dies durch Löschen von Nicht-User-Zeilen zwischen den beiden Seed-Aufrufen verdeckt (Test-Fixture-Workaround) — dieser Workaround wurde entfernt.

## Fix (begrenzt, nicht destruktiv)

Datei: `packages/db/prisma/seed.ts`

- Stabile synthetische IDs für alle Seed-Datensätze eingeführt.
- Alle Seed-Schreiboperationen auf nicht-destruktive Upserts umgestellt (`update:{}`), stabile Identitäten:
  - Rollen/User/Device/Supplier/Manufacturer/Material: bestehende natürliche Unique-Keys.
  - Customer/Property/Asset/ServiceCase/WorkOrder/Appointment/CallRecord/AuditLog: stabile Seed-IDs.
  - CallSummary: stabil über `callRecordId` (unique).
- Bestehende Werte werden bei Wiederholungslauf nicht überschrieben/zurückgesetzt; keine Löschungen.
- User-Passwörter bleiben unverändert (`update:{}`) und neue Nutzer erhalten pro Erstellung individuell gesalzenen PBKDF2-Hash (`hashPassword()` pro Nutzer).

## Tatsächliche Prüfung

Umgebung: isoliertes temporäres PostgreSQL 17 (mkdtemp/initdb/pg_ctl), frisches migriertes Schema, keine bestehende DB, Ressourcencheck vorher (RAM/Load). Keine Bereinigung/kein Reset zwischen den beiden Seed-Aufrufen.

Befehl (seriell, nur Seed-Subtests):

`node --import tsx --test --test-name-pattern="seed" apps/api/src/password-migration.integration.test.ts`

Ergebnis:
- PASS `seed: new users get modern individually salted hashes; rerun preserves existing passwords`
  - regulärer Seed zweimal gegen dasselbe Schema ausgeführt, kein Cleanup zwischen Läufen.
  - beide Aufrufe erfolgreich.
  - keine unerwünschten doppelten Datensätze (Row-Counts vor/nach 2. Lauf identisch).
  - bestehende Nutzerpasswörter unverändert (Admin-Marker-Hash erhalten, Monteur-Hash unverändert).
  - neu angelegte Nutzer haben moderne, unterschiedliche Salts (`pbkdf2:*`, unterschiedlich).
  - bestehende Geschäftsdatensätze/Rollen unverändert (repräsentativ Customer/Material per stabiler ID/SKU identisch).
- PASS `seed: missing input fails clearly (documented behavior)`
  - fehlende `MAAS_SEED_INITIAL_PASSWORD` => klarer Fehler.

Hinweis zur Ausführung: Der Test-Name-Filter wurde auf "seed" gesetzt; die Testdatei führte dennoch die übrigen Subtests derselben Datei mit aus (alle PASS). Die Login-/CAS-Implementierung war unverändert; die zusätzliche Ausführung war unbeabsichtigt, aber ohne negative Nebenwirkung.

## Weitere Verifikation

- `npm run lint` — PASS (27 source files checked)
- `npm run -w @maas/db typecheck` — PASS

## Eigene Änderungen (dieser Lauf)

- Geändert: `packages/db/prisma/seed.ts` (idempotente, nicht-destruktive Seed-Upserts mit stabilen IDs).
- Geändert: `apps/api/src/password-migration.integration.test.ts` (Seed-Subtest: echter Doppel-Run ohne Cleanup/Reset; keine Fixture-Löschung).
- Neu: `docs/audit/MAAS-SEED-CLOSURE-20261217-052506.md`.

## Bewertung

Seed-Wiederholbarkeit im geprüften lokalen Umfang nachgewiesen. **P0-SEC-002 kann inklusive dieses Teilumfangs als lokal geschlossen markiert werden** (nur geprüfter lokaler Umfang). Keine Bestandsmigration, keine Produktionsreife behauptet.
