# MAAS-00 / 04 — Reuse Matrix (A05/A07/A08/A11, Phase 2)

Klassen: REUSE · ADAPT · EXTRACT (Konzept/Verhalten übernehmen, neu schreiben) · API_CONNECT · REPLACE · BUILD_NEW · DROP · BLOCKED.
Lizenz-Gate (02): Kein AGPL-/proprietär-Code-Copy ohne Legal-Freigabe; „REUSE" unten bedeutet fachlich-strukturelle Übernahme **nach** Gate bzw. Rewrite-Pfad.

| Komponente | Quelle (Pfad/Symbol) | Klasse | Begründung / Risiko / Aufwand |
|---|---|---|---|
| ERP-Datenmodell Kunde→Objekt→Anlage→Auftrag→Beleg→Buchung (ein Datenmodell) | opengewerk `packages/server/drizzle schema` + `packages/domain` | EXTRACT | Designprinzip übernehmen (kein Copy, AGPL); Aufwand M. Größtes Asset des Vergleichs. |
| Beleg-/Dokumentenengine (immutable, Nummernkreise, Storno statt Löschen) | opengewerk `documents/documentLines`, SHK/CarryOS Invoice-Modelle als Referenz | ADAPT | GoBD-taugliches Muster; small–M. |
| Journal/Doppelbuchung + Kanzlei-Föderation | opengewerk `journal*`, api-spec `opengewerk-kanzlei-api.yaml` (11 Pfade) | API_CONNECT (Spec) + EXTRACT (Impl.) | Spec Apache-2.0 direkt nutzbar; Buchhaltungs-Impl. selbst zu bauen/prüfen. |
| SHK-Domänen-UI (Angebote/Aufträge/Rechnungen/Großhandel/Hersteller/Lager/Anrufe) | SHK Next-Seiten + 350 API-Routen | EXTRACT (IA) / REPLACE (Runtime) | IA als Referenz; Runtime NextAuth/SaaS DROP. Proprietär-Risiko → kein Codecopy. |
| Großhändler-/Hersteller-Anbindung | SHK nur Felder/UI (`vertraege/route.ts:18` Herstellerfeld), CarryOS generisches Connector-Framework | API_CONNECT + BUILD_NEW (Adapter) | Keine echten Supplier-APIs auffindbar → Adaptervertrag + Fixtures zuerst (MAAS-Scaffold Fixture-Adapter = MOCK_ONLY). |
| DATEV-Export / XRechnung / ZUGFeRD | SHK `api/datev/export/route.ts`; opengewerk `documents/zugferd.ts`, `e-invoice.ts`, SKR03/04-JSON | ADAPT (Formate) | Formate/Regeln als Referenz; steuerfachliche Abnahme erforderlich (README-OG: Praxistest E-Rechnung ausstehend). |
| Anlagen/Wartung/Prüfungen (Haustechnik) | haustechnik `assets/assetLifecycle/contracts/meterReadings`, pakete/{heizung,trinkwasser,…}; opengewerk `state_inspections` (Migration 0190, Basis-Repo) | EXTRACT | Rechtlich AGPL → Rewrite; fachlich stärkster Wartungsbestand. Inspektionen in HT-Repo **nicht** gefunden (BUILD_NEW-Anteil). |
| Lager/Fleet | SHK `ShkMaterial/StockMovement/WarehouseLocation/ShkVehicle` | EXTRACT | Einziges echtes Fleet-Modell; opengewerk `stock.ts` vehicle-Flag nur Referenz. |
| Monteur-App offline | opengewerk PWA (Workbox/IndexedDB-Sync, `/m`) + SHK Expo (offlineQueueStore/offlineSyncEngine, 5+ Screens) | ADAPT (ein Konzept wählen) | **Genau eine** Offline-Strategie: PWA (OG) **oder** Expo (SHK) — keine Parallel-App. Konfliktauflösung in beiden unvollständig → BUILD_NEW-Anteil. |
| Telefonassistent (lokal) | **Keinerlei** lokale SIP/Asterisk/Whisper/Piper-Impl. in allen Quellen (Parent-Grep: 0–1 Dateien); nur Cloud-Webhooks (Twilio/VAPI-Konzept, sipgate-Erwähnungen) | BUILD_NEW | MAAS-Voice-Docs (SIP→Whisper→Piper) sind Blueprint, kein Code. |
| Agent-Runtime/Tool-Governance | CarryOS `agent-core/tool-fabric` (Capability-Token, Credential-Broker), SHK Mastra (~40 Agents) + Plugin-Permissions | EXTRACT (Governance) / DROP (Mastra+Marketing-Agents) | Muster übernehmen, Runtime minimal selbst bauen; Marketing/Growth-Agents DROP. |
| Workflow/Queue | CarryOS BullMQ/Redis-Worker (IMPLEMENTED), OG: keine Queue-Engine gefunden | ADAPT (CarryOS-Muster) | Persistente MAAS-Jobs mit Idempotenz/Retry/DLQ selbst implementieren (OG fehlt Idempotenz-Key). |
| Auth/RBAC/Device | CarryOS/SHK NextAuth-beta (DROP), OG better-auth+Passkey+Argon2id (51 Dateien, Parent-Grep), MAAS-Scaffold JWT-Claims `{sub,role,deviceId}` | EXTRACT (Device-Bindung) / REPLACE (Framework) | Keine NextAuth-Pflicht, keine öffentliche Registrierung; Geräte-Enrollment + lokale Rollen. |
| Multi-Tenant/SaaS/Stripe/Vercel/Sentry/Ads/Growth | CarryOS/SHK Plattformschichten | DROP | Widerspricht Single-Company/local-first. |
| Deep Learning / Prognosen | **Nirgends**: keine TF/PyTorch/ONNX; SHK nur Cloud-LLM (Anthropic) + MockEmbeddingProvider (Hash) | BUILD_NEW (optional) | DL erst nach Datenbasis + Hardware-Gate; kein Anbieter-Lock-in. |
| Website (opengewerk.de) | Astro-Repo | DROP | Marketing, kein MAAS-Bestandteil. |
| Kanzlei-Konzeptrepo | `opengewerk-kanzlei/docs/konzept` | ADAPT (Konzept) | Föderationsprinzip (§203/§57 StBerG-Gedanke) als Entwurf, keine Impl. |

**Doppelentwicklungs-Warnung:** opengewerk vs. haustechnik duplizieren contracts/defects/tasks; SHK trägt ~5 parallele ERP-Stapel (Shk* EN + Angebot/WartungsVertrag DE + Growth + Platform + Agent). MAAS darf diese Parallelität **nicht** erben (s. 13-TARGET-ARCHITECTURE: ein führender Bestand je Domäne).
