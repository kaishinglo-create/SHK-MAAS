# AGENT-RUNTIME (Plan)

Status: NOT_STARTED (Sprint 3 blockiert durch Sprint 2 Gate)

## Ziel
Kontrollierte lokale Agent-Ausführung mit Registry, Tool-Allowlist, Freigabe-Gates, Audit, Ressourcenlimits.

## Kernverträge (Sprint 2 vorbereitet)
- `packages/agents`: AgentContract, requiresApproval(), AgentTask-Schema.
- Keine unbeschränkten DB-Tools; nur explizite Tool-Contracts.

## Sprint 3 Umsetzung
- Agent Registry + Tool Registry + Policy Engine
- Execution Log / Trace pro Agent-Run
- Kill-Switch + Limits (Timeout/Rate/Budget)
- Human Approval Gate vor Außenwirkungen
