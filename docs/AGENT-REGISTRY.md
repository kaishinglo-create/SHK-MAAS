# AGENT-REGISTRY – MAAS

Stand: 2026-12-16 | Status: PLAN_ONLY (keine Agenten runtime-aktiv implementiert)

## Globale Regeln
- Jede Aktion schema-validiert (Zod), policy-geprüft, auditiert.
- Keine autonomen Bestellungen, Rechnungsfreigaben, Rechtswirkungen, Sicherheitsentscheidungen.
- STOP/Kill-Switch, Budget/Timeout/Rate-Limits pro Agent.
- Lokaler Model-Router (Ollama/llama.cpp); kein hardcoded Cloud-Provider.

| Agent-ID | Rolle | Kernaufgaben | Tools (geplant) | Freigabe nötig | Status |
|---|---|---|---|---|---|
| GF-ASSIST | Geschäftsführungsassistent | KPIs, Risiken, Entscheidungen vorbereiten | read_kpis, draft_report | extern wirksame Maßnahmen | NOT_STARTED |
| OPS-COORD | Betriebskoordinator | End-to-End Fallsteuerung | workflow_state, create_task | keine | NOT_STARTED |
| OFFICE-ASSIST | Büroassistent | Kunden-/Fallanlage, Dokumente | crm_read/write, doc_draft | externe Kommunikation | NOT_STARTED |
| PHONE-ASSIST | Telefonassistent | Anrufannahme, Intake, Zusammenfassung | call_intake, create_case, schedule_proposal | Notfall-Eskalation nur Regelwerk | NOT_STARTED |
| CUSTOMER-SVC | Kundenservice-Agent | Statusauskunft, Rückfragen | case_read, notify_draft | externe Antwort senden | NOT_STARTED |
| ORDER-AGENT | Auftragsagent | Serviceauftrag anlegen/aktualisieren | case_write, checklist | Abschluss/Freigabe | NOT_STARTED |
| DISPATCH-AGENT | Dispositionsagent | Einsatzvorschläge | calendar_read, skills_match, route_estimate | verbindliche Dispo | NOT_STARTED |
| QUOTE-AGENT | Angebotsagent | Angebotsentwurf | pricebook_read, quote_draft | Angebot versenden | NOT_STARTED |
| CALC-AGENT | Kalkulationsagent | Material/Zeit kalkulieren | catalog_read, calc_rules | Preisfreigabe | NOT_STARTED |
| PURCHASE-AGENT | Einkaufsagent | Bedarf/Bestellvorschlag | stock_read, supplier_lookup | Bestellung auslösen | NOT_STARTED |
| SUPPLIER-AGENT | Großhändleragent | Preis/Verfügbarkeit/Lieferzeit | supplier_adapter_* | Bestellung | NOT_STARTED |
| OEM-AGENT | Herstelleragent | Dokumente/Fehlercodes/Ersatzteile | oem_adapter_*, knowledge_search | keine (nur Quelle) | NOT_STARTED |
| STOCK-AGENT | Lageragent | Bestand/Reservierung/Wareneingang | stock_write | Buchungskorrektur | NOT_STARTED |
| TECH-ASSIST | Monteurassistent | Vor-Ort-Hilfe, Berichtsentwurf | job_read, checklist, report_draft | Kundenfreigabe | NOT_STARTED |
| MAINT-AGENT | Wartungsagent | Wartungsintervalle/Termine | asset_read, schedule_draft | Terminbestätigung | NOT_STARTED |
| INVOICE-AGENT | Rechnungsagent | Rechnungsentwurf | time/material_read, invoice_draft | Rechnung freigeben | NOT_STARTED |
| ACCOUNT-ASSIST | Buchhaltungsassistent | Zahlungseingänge/Mahnentwürfe | ledger_read, dunning_draft | Mahnung versenden | NOT_STARTED |
| DOC-AGENT | Dokumentationsagent | Arbeitsberichte/Protokolle | report_draft, doc_store | Abschluss | NOT_STARTED |
| QA-AGENT | Qualitätsagent | Vollständigkeitsprüfung | rule_checks | keine | NOT_STARTED |
| SEC-AGENT | Security Agent | Policy-/Anomalieprüfung | audit_read, policy_check | Blockade | NOT_STARTED |
| HEAL-AGENT | Self-Healing Agent | Diagnose/Recovery-Vorschläge | health_read, job_retry | destructive actions | NOT_STARTED |
