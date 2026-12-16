# B8 Root Cause Analysis

Stand: 2026-12-16

## Beobachtete Symptome
- `npm install` hing ohne Abschluss (kein lockfile, keine bins, keine vollständigen workspace links).
- `prisma generate` hing nach DMMF/Generator-Init.
- `node_modules` teilweise vorhanden (122M/34M je Zeitpunkt), viele Packages laut `npm ls` fehlend.

## Belegte Ursachen
1. **Unvollständiger/stallender npm install**: letzter npm debug log (`~/.npm/_logs/2026-12-16T19_53_25_016Z-debug-0.log`) endet mitten in Dependency-Fetch/Resolution (`@babel/types` fetch) ohne Abschluss. Ergebnis: partial tree, kein lockfile, keine bins.
2. **Workspace-Verknüpfungen fehlten** nach partial install (`node_modules/@maas` leer/fehlend) → `npm ls` und TS-Resolution brachen.
3. **Prisma generate stall**: lief bis DMMF/Generator-Init, dann kein Fortschritt. Lokale Engines waren im npx-cache vorhanden; nach sauberer npm-Installation + lokal installierter Prisma/Engines in node_modules generierte `prisma generate` erfolgreich (v6.19.3). Wahrscheinliche Mitursache: inkonsistenter partial install / fehlende lokale prisma-bin/engine-Auflösung im vorherigen Zustand.
4. **Ressourcendruck**: nur ~1.5-1.8Gi RAM verfügbar; erhöhte Stall-Wahrscheinlichkeit bei npm/prisma.

## Hypothesen (nicht bewiesen)
- OOM/Memory pressure kann npm/prisma verzögert haben (kein OOM-Kernel-Log in Session geprüft).
- Netzwerk-Latenz möglich, aber Registry/DNS zum Prüfzeitpunkt erreichbar.

## Nicht Ursachen
- DNS/Registry grundsätzlich nicht erreichbar (curl/npm registry 200).
- Prisma-Schema ungültig (validate PASS).
