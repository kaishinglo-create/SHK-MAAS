# NEXT-ACTION-APPROVAL (Vorlage — NICHT ausführen)

## 1) Git-Sicherung (nur nach manueller Prüfung)
- **Welche Dateien:** siehe `GIT-CANDIDATE-MANIFEST.md`. Ausschließen: `playwright-report/`, `test-results/`, `.env`, lokale Logs/Temp.
- **Branch/Remote:** aktuell `feature/maas-03-automation-engine` auf lokalem Remote `origin=/tmp/opencode/shk-maas-remote`. Vor Push auf GitHub: Remote-URL prüfen/setzen (`git remote -v` / `git remote set-url origin <github-url>`), Ziel-Repo/Branch bestätigen.
- **Aktion (nur nach Freigabe):** gezielt `git add <dateien>` pro Commit-Gruppe → `git commit` → `git push origin feature/maas-03-automation-engine` (oder PR-Branch nach Vorgabe).
- **Nicht ausführen ohne explizite Freigabe.**

## 2) Testinstallation auf Zielsystem (nur nach bekannten Zielangaben)
- **Geprüfter Stand:** HEAD `fc27e65a956d6ea8ce8039a1ecfc93b8ee6d178e` + uncommitted Arbeitsbaum (daher erst Git-Sicherung/Review klären). Bevorzugt: erst gesicherter Commit/Tag.
- **Zielsystem:** UNBEKANNT – benötigt: Server/Hostname, OS, Benutzer, Deploy-Pfad, Prozessmanager, Netzwerkzone (intern), TLS/Reverse-Proxy, Postgres-Instanz.
- **Nötig dort:** Node/npm kompatibel, PostgreSQL, `.env` mit Platzhaltern/echten lokalen Secrets (nicht aus Repo), Migrationen 0001–0011, CORS exakte Origins, Healthcheck.
- **Start:** gemäß `TEST-INSTALLATION-RUNBOOK.md`.
- **Rollback:** vorherigen App-Stand + DB-Dump-Restore in separates Ziel verifizieren; kein destruktives Reset. Rückkehr = vorheriges Release/Commit ausrollen + DB aus verifiziertem Dump wiederherstellen (nur nach Restore-Probe).

## 3) Offene Eingaben (blockierend für externen Schritt)
- GitHub-Remote/Repo/Branch-Freigabe.
- Zielsystem-Parameter (siehe oben).
- Bestätigung, dass Browser-E2E vor Pilot grün sein muss (derzeit nicht grün).

## 4) Was jetzt NICHT zu tun ist
- Kein produktives Deploy.
- Keine Produktionsreife behaupten.
- Keine echten externen Geschäftsvorgänge.
