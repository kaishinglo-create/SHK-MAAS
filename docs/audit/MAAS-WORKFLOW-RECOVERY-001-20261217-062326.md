# MAAS WORKFLOW RECOVERY 001 — Fortsetzung genehmigter, nicht finalisierter Workflows

- **TASK-ID:** MAAS-WORKFLOW-RECOVERY-001
- **Zeitpunkt:** 2026-12-17 06:23:26 CET
- **Branch/HEAD:** `feature/maas-03-automation-engine` @ `fc27e65a956d6ea8ce8039a1ecfc93b8ee6d178e`
- **Grundlage:** `docs/audit/MAAS-UI-CORE-001-20261217-061101.md`
- **Schutz:** keine Installation/kein Commit/Push/Merge/Deploy; keine produktive DB/keine externen Provider/keine echten Zugangsdaten; nur SHK/MAAS; bestehende Engine/Finalisierung wiederverwendet.

## 1) Recovery-Vertrag

- **Endpunkt:** `POST /workflows/instances/:id/finalize` (bestehende API-Konventionen, parametrisierte Instanz-ID).
- **Berechtigung:** `requirePerm('workorders:write')` + Auth/Device-Prüfung wie bestehende mutierende Workflow-Endpunkte. Unauthentifiziert => 401, unberechtigt (z. B. Monteur) => 403.
- **Zulässiger Zustand (recoverable):** Workflow `RUNNING`, Approval-Request für `work_order_approval`/Step `approval` = `APPROVED`, Step `approval` = `COMPLETED`, `persist_work_order` = `PENDING`, `write_audit` = `PENDING`.
- **Abgelehnt (409):** nicht gefunden (404), Approval nicht `APPROVED` (pending/rejected/missing), Instanz nicht recoverable (`FAILED`/`CANCELLED`/`WAITING_APPROVAL` etc.), widersprüchlicher/teilfinalisierter Zustand (`FINALIZATION_STATE_INVALID`).
- **STOP:** serverseitig vor Mutation geprüft (`respectKillSwitch`); bei aktivem STOP 409 `KILL_SWITCH_ACTIVE`, keine Mutation, kein automatisches Aufheben.
- **Keine erneute Genehmigung / keine neue Instanz:** Endpoint finalisiert nur bestehende Instanz; keine Approval-Entscheidung, kein Start.
- **Idempotenz bei bereits abgeschlossen:** vollständig finalisierte Instanz (`COMPLETED`, persist+audit `COMPLETED`) liefert bestehenden Ergebniszustand ohne neue Seiteneffekte zurück.
- **Bestehender STOP-Vertrag für laufende Transaktionen bleibt:** Wirksamkeit vor Aktionsbeginn; laufende DB-Transaktion wird nicht mittendrin abgebrochen.

## 2) Atomik / Konkurrenz

- Wiederverwendung von `finalizeApprovedServiceCaseWorkflow` (bestehende Finalisierungsroutine), erweitert um explizite Zustandsprüfung + idempotenten Completed-Return.
- **DB-Transaktion (Serializable)** umfasst: Zustand-Re-Read/Guards, Step-Running/WO-Erstellung/Appointment-Erstellung/Step-Completion/Audit/Workflow-Completion. Commit nur vollständig.
- **Konkurrenzschutz:** DB-Transaktion + Zustandsbedingungen (`PENDING`-Guard) + Serializable; bei P2034-Konflikt wird nach Rollback geprüft, ob bereits finalisiert -> bestehendes Ergebnis (kein Duplikat). Kein In-Memory-Lock als alleiniger Schutz.
- **Rollback:** Fehler nach erstem Schreibvorgang (z. B. nach WO-Create) => Transaktion rollbackt vollständig; kein verwaister WO/Termin/kein Erfolgsaudit; Retry möglich.
- **Keine historischen Migrationen verändert.**

## 3) UI-Verhalten

- `apps/web/src/pages/OfficeFlow.tsx`: bei bestätigtem Zustand „freigegeben, Ausführung ausstehend“ (`RUNNING`, approval completed, persist pending) erscheint Aktion **„Ausführung fortsetzen“** (nur im Login-Gate/autorisierten Ablauf). Ruft `POST /workflows/instances/:id/finalize` auf.
- Während Request: Busy-State verhindert Mehrfachklick.
- Nach Erfolg/Konflikt/Fehler: echter Backend-Zustand wird neu geladen.
- STOP: verständliche Sperrmeldung; kein Auto-Disable; nach Aufhebung erneut versuchbar.
- Timeout/unklarer Fehler: kein neuer Workflow; Hinweis, dass Recovery sicher erneut versucht werden kann.
- Arbeitsauftrag/Termin werden nur bei belegtem Backend-Zustand angezeigt.
- `apps/web/src/pages/Approvals.tsx`: Hinweis aktualisiert auf vorhandenen Recovery-Endpunkt/UI-Pfad (kein erneutes Approve/neuer Workflow).

## 4) Tests (isoliertes PostgreSQL, synthetisch, seriell)

Datei: `apps/api/src/workflow-recovery.integration.test.ts` (Temp-PG 17, Migrationen 0001–0003, synthetische Daten, Cleanup).

| Fall | Ergebnis |
|---|---|
| Freigegeben, nicht finalisiert (synthetisch vorbereitet: Approval via Engine entschieden, Finalisierung nicht ausgeführt) -> Recovery erfolgreich | PASS |
| Wiederholte Recovery -> gleiches Ergebnis, keine Duplikate (1 WO/1 Termin/1 Erfolgsaudit) | PASS |
| Zwei parallele Recovery-Aufrufe -> kein Duplikat; konsistentes Ergebnis | PASS |
| Recovery parallel zur normalen Finalisierung -> genau 1 WO/1 Termin | PASS |
| STOP aktiv -> keine Mutation (409) | PASS |
| Nach STOP-Aufhebung -> Recovery erfolgreich | PASS |
| Unauthentifiziert/Unberechtigt -> 401/403, keine Mutation | PASS |
| Pending/Reject/Cancel -> 409, keine Folgeaktionen | PASS |
| Fehler nach erstem Schreibvorgang -> kompletter Rollback, kein WO/Termin/Erfolgsaudit | PASS |
| Retry nach Fehler -> genau eine erfolgreiche Finalisierung | PASS |

**Hinweis:** „Freigegeben, nicht finalisiert“ wurde im Test synthetisch vorbereitet (Engine-Entscheidung ohne Finalisierung). Das belegt den Recovery-Vertrag; es ist kein separater realer Bedien-E2E.

## 5) Regressionen / Verifikation

- `node --import tsx --test apps/api/src/workflow-recovery.integration.test.ts` — PASS (9/9)
- `node --import tsx --test apps/api/src/core-flow.integration.test.ts` — PASS
- `node --import tsx --test apps/api/src/core-flow-002.integration.test.ts` — PASS (9/9)
- `node --import tsx --test apps/api/src/engine/engine.integration.test.ts` — PASS
- `node --import tsx --test apps/api/src/engine/hardening.integration.test.ts` — PASS
- `npm run lint` — PASS
- `npm run -w @maas/api typecheck` — PASS
- `npm run -w @maas/web typecheck` — PASS
- `npm run -w @maas/api build` — PASS
- `npm run -w @maas/web build` — PASS

**Browser-E2E:** BLOCKED (kein Browser/Playwright-Runtime im Umfeld; keine erneute breite Browser-Suche/Installation). API-Tests sind kein Browsernachweis.

## 6) Eigene Änderungen

- `apps/api/src/engine/service-case-workflow.ts` — Recovery-/Finalisierungsvertrag gehärtet (Zustandsguards, idempotenter Completed-Return, Serializable, P2034-safe).
- `apps/api/src/app.ts` — Endpoint `POST /workflows/instances/:id/finalize` (authz + STOP + Fehler-Mapping); Approve-Route auf neue Fehlerbehandlung abgestimmt.
- `apps/web/src/pages/OfficeFlow.tsx` — Aktion „Ausführung fortsetzen“ + Reload/Fehlerbehandlung.
- `apps/web/src/pages/Approvals.tsx` — Hinweis auf Recovery-Pfad aktualisiert.
- `apps/api/src/workflow-recovery.integration.test.ts` — Recovery-Integrationstests.
- `docs/audit/MAAS-WORKFLOW-RECOVERY-001-20261217-062326.md` — Bericht.

## 7) Verbleibende Grenzen

- Keine Browser-E2E-Bestätigung (BLOCKED).
- Recovery-Endpunkt ist generisch für den bestehenden Service-Case-Finalisierungsvertrag; andere Workflow-Typen bräuchten eigene Finalisierungsverträge.
- Bei sehr engem Serializable-Konfliktfenster kann ein paralleler Aufrufer 409 `FINALIZATION_CONFLICT` erhalten (kein Duplikat, Retry sicher); UI lädt Zustand neu und erlaubt erneuten Versuch.
- Keine Produktionsreife behauptet.
