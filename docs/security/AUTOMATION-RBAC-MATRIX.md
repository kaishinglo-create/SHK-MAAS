# AUTOMATION RBAC MATRIX

| Endpoint | Method | Permission | Notes |
|---|---|---|---|
| /automation/overview | GET | workorders:read | read-only overview |
| /workflows/instances | GET | workorders:read | |
| /workflows/instances/:id | GET | workorders:read | |
| /workflows/service-case/:serviceCaseId/start | POST | workorders:write | starts workflow |
| /approvals/:id/decide | POST | workorders:write | human decision |
| /jobs | GET | workorders:read | |
| /jobs/dead-letter | GET | workorders:read | |
| /jobs/enqueue | POST | workorders:write | internal/admin use |
| /jobs/:id/cancel | POST | workorders:write | |
| /jobs/reclaim-expired | POST | workorders:write | maintenance action |
| /jobs/sweep-timeouts | POST | workorders:write | maintenance action |
| /system/kill-switch (GET) | GET | workorders:read | |
| /system/kill-switch (POST) | POST | devices:manage | critical control |

Alle Endpunkte: Device+Session Auth erforderlich; 401 ohne Auth, 403 bei fehlender Permission.
