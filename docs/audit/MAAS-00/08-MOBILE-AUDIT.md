# MAAS-00 / 08 — Mobile & Offline Audit (A06)

**Adjudikation:** Zellenbericht A06/A10/A13 enthielt teils angenommene Exit-Codes und falsche Auth-Zuordnung (SHK „better-auth" — parent-verifiziert falsch, s. 09). Die Mobile-Fakten unten sind parent-grep-verifiziert.

| Aspekt | SHK-Office (Expo) | opengewerk(-haustechnik) (PWA) | MAAS-Scaffold |
|---|---|---|---|
| Form | Expo/React Native, `app/(auth)/login`, `(monteur)/{index,heute,mis… foto-ki,messung,profil}` (5+ Screens), Komponenten: BarcodeScanner, VoiceDiktat, AR, Shell | PWA (Vite + `vite-plugin-pwa`/Workbox, 5 Dateien OG / 3 HT), Baustellen-Route `/m`, Büro `/` | `apps/monteur` Vite-Scaffold (App/main/smoke.test) — **kein Offline-Code** |
| Offline/Sync | `src/store/offlineQueueStore.ts`, `src/services/offlineSyncEngine.ts`, `voiceCommandService.ts`, `captureService.ts` vorhanden | `sync/client.ts` mit offlineRules, IndexedDB (`fake-indexeddb` in Tests), Service-Worker-Precache (`packages/web/vite.config.ts`, `entry/service-worker`) | PLANNED |
| Konfliktauflösung | „für spätere Phasen designed" (kein Code-Nachweis) | Entity-keep/write, kein explizites Konfliktkonzept gefunden | BUILD_NEW |
| Gerätebindung | Auth-Store vorhanden; Geräte-Enrollment nicht nachgewiesen | Session/Device-ID (HT: Browser-/Device-ID im Login-Flow) | JWT-Claims mit `deviceId` im Scaffold (Security-Package) — konzeptionell richtig, unverifiziert im Betrieb |
| Reife-Status | PARTIAL (Struktur da, Sync-Engine vorhanden, Abnahme fehlt) | IMPLEMENTED_UNVERIFIED (PWA-Mechanik vorhanden, kein Build in dieser Umgebung verifizierbar, Node-24-Gate) | SCAFFOLD |

## MAAS-Entscheid

**Genau eine** Mobile-Strategie: Empfehlung PWA nach OG-Muster (EXTRACT der Sync-Architektur, Rewrite wegen AGPL) **oder** Expo nach SHK-Muster (EXTRACT, proprietär-Gate) — Entscheidung ist P0-Architektur-Gate, keine Parallel-App. Pflichtinhalte unabhängig vom Formfaktor: Offline-Queue mit Idempotenz-Keys, Konfliktregeln (Server-Wins je Entitätstyp festlegen), verschlüsselte lokale Ablage, Geräte-Enrollment/-Widerruf, Foto-/Sprach-Anhänge mit späterem Sync. Die Baustellen-Anforderung „ohne Netz" (OG-README) ist fachlich bestätigt und als Akzeptanzkriterium zu übernehmen.
