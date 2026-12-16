# MAAS-00 / 07 — Agent Registry (A11)

| Quelle | Agentenbestand (gezählt/gelesen) | Runtime/Queue | Governance | MAAS-Klasse |
|---|---|---|---|---|
| CarryOS | `packages/agent-core` (~45 Dateien): `runtime.ts`, tool-fabric/ (registry, capability-token, credential-broker, omnitool-authorization), runtime-job-envelope; Worker-Prozessoren (workflow-agent, workflow-run, connector-sync, core-domain-events) | Redis/BullMQ-artig, persistente Jobs | Tool-Fabric mit Capability-Tokens + Credential-Broker — stärkstes Governance-Muster im Vergleich | EXTRACT (Muster), REPLACE (Plattformkontext) |
| SHK-Office | `apps/agents/src/mastra/agents/` ~40 Dateien (shk/telefon/office/monteur + Marketing: content/community/creative/strategy/director); `packages/plugins/shk/src/{agents,workflows,events,permissions}.ts`; `packages/core/src/queues/{transactional,persistent}-queue.ts` | Mastra (Cloud-LLM: Anthropic/OpenAI hart verdrahtet, z. B. `claude-sonnet-4-*`) + eigene Queues | Rollen/Permissions-Mapping (`permissions.ts`) als RBAC-Referenz | EXTRACT (Prompts/Governance-Ideen), DROP (Mastra-Runtime + Marketing-Agents) |
| opengewerk / haustechnik | **Keine Agent-Runtime** (Grep: nur Job-Screens `jobs.tsx`, Aktivitäten) | keine Queue-Engine gefunden; Transaktionen/DB als Workflow-Anker (anzunehmen: Sync-Spalten) | — | BUILD_NEW |
| opengewerk-api-spec/-kanzlei/-website | keine Agents | — | — | — |
| MAAS-Scaffold | `packages/agents`: zod `agentTaskSchema`, `AgentContract {allowedTools, requiresHumanApprovalFor}`, `requiresApproval()` + Tests | **kein Executor** (PLANNED) | Freigabe-Allowlist-Ansatz vorhanden | BUILD_NEW (Runtime auf EXTRACT-Muster) |
| Deep Learning (A12, quer) | **Keine** DL-Frameworks (TF/PyTorch/ONNX = 0 Treffer); SHK `MockEmbeddingProvider` (Hash-basiert, 256-dim); Cloud-LLM-Konfigurationen nur SHK | — | — | BUILD_NEW/optional, keine Übernahme |

## Zielbild MAAS (ein Runtime, keine Parallelen)

Eine schlanke, lokale Agent-Runtime: typisierte Tool-Contracts, Capability-Tokens nach CarryOS-Muster (EXTRACT), menschliche Freigaben für Side-Effects (Bestellung/Versand/Rechnung), lokaler Model-Router (kein Cloud-Zwang, keine Paid-Fallbacks), vollständiges Audit je Tool-Call. SHK-Telefon-/Office-/Monteur-Prompts nur als Verhaltensreferenz (proprietär-Gate). Keine zweite Workflow-Engine neben der Job-Engine (OG führt ohne Queue — MAAS braucht persistente Jobs mit Idempotenz/Retry/Dead-Letter selbst).
