# MAAS-00 / 10 — Dependency Graph (A03)

## Toolchain je Quelle

| Quelle | Runtime/Manager | Engines | Monorepo | DB-ORM |
|---|---|---|---|---|
| CarryOS | Node 22.x, pnpm@9.15.9 | `apps/web` node 22.x | pnpm/turbo | Prisma ^6.6 |
| SHK-Office | Node 24 (CI `NODE_VERSION:"24"`), pnpm@9.15.9 | kein engines-Feld (Root) | pnpm/turbo | Prisma ^6.6 |
| opengewerk | Node **>=24**, pnpm@12.4.2 | `>=24.0.0` | pnpm/turbo (workspaces: domain/gewerke/platform/server/web) | Drizzle 0.45.2 + pg |
| opengewerk-haustechnik | Node >=24, pnpm@12.4.2 | `>=24.0.0` | pnpm/turbo (catalogue/domain/server/web + pakete/) | Drizzle 0.45.2 + pg |
| opengewerk-api-spec | Node >=24 (CI), npm | — | single package | — (Spec) |
| opengewerk-website | Node >=24, pnpm | `>=24.0.0` | Astro | — |
| MAAS-Scaffold | Node >=22 (lokal v22.23.5 ✓), npm workspaces | `>=22` | npm (`apps/*`,`packages/*`) | Prisma (Client vorhanden `.prisma`) |

**Lokale Umgebung dieses Audits:** Node v22.23.5, **kein pnpm**, keine `node_modules` in den Quell-Clones → Builds der OG-Familie und von CarryOS/SHK in dieser Umgebung **EXTERNAL_BLOCKED_TOOLCHAIN** (s. 12). Node-24-Host oder Container ist P0-Clarification für jede Build-Verifikation.

## Abhängigkeits-Bündel (Auswahl, aus package.json-Inventar)

- **CarryOS:** next 15, next-auth(beta), @carryos/* intern, bullmq/ioredis, @aws-sdk/client-s3, zod, jose, bcryptjs, winston, recharts.
- **SHK:** zusätzlich @mastra/core, @anthropic-ai/sdk, expo/*, @sentry/nextjs, @vercel/analytics+speed-insights, twilio (Web), stripe, socket.io, pdfkit, node-cron.
- **opengewerk:** @nestjs/*, drizzle-orm/pg, better-auth+@better-auth/passkey+simplewebauthn, @node-rs/argon2, @tanstack/react-router+query, workbox-*, zod-artiges Domain-Validation, nodemailer, libxml2-wasm, uuidv7.
- **haustechnik:** wie OG + sharp, @cantoo/pdf-lib, catalogue-Package.
- **api-spec:** keine Runtime-Deps (Spec + Conformance in .mjs).
- **MAAS-Scaffold:** fastify 5, @fastify/cors, jose, zod, react/vite (Web/Monteur), @prisma/client.

## MAAS-Ziel-Dependency-Policy

Behalten (nach Gate): PostgreSQL-Treiber, validierte Schemas (zod-Muster), PDF/E-Invoice-Libs (OG-Muster), Passkey/Argon2 (EXTRACT). **Droppen:** Stripe, Vercel-Analytics/Speed-Insights, Sentry-Cloud, Twilio/VAPI als Pflicht, Anthropic/OpenAI-Hartverdrahtung, NextAuth-beta, Marketing-Datenbanken. Keine neuen Installs in dieser Audit-Phase; jede Dependency-FFreigabe folgt der Free-only-/Local-first-Policy des MAAS-Projekts (Lizenz je Paket im Integrations-Gate prüfen).
