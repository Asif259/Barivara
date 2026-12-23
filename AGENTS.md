# BariVara development instructions

BariVara is a Bangla-first rental management monorepo with a NestJS/Prisma API in `apps/api` and a Next.js web application in `apps/web`.

## Start every code task with context

1. Read `ai/instructions.md` for domain invariants. Read `ai/current-state.md`, `PRODUCT.md`, and the relevant `data/` or `workflows/` document for the feature. For web changes, also read `apps/web/AGENTS.md` and `DESIGN.md`.
2. Check the app knowledge graph with `npm run graph:status`. If stale or absent and Graphify is installed, run `npm run graph:refresh`. Use the root `graphify-out/GRAPH_REPORT.md` to orient yourself and query focused relationships with `npm run graph:query -- "<question>"` or `graphify affected "<symbol>" --graph graphify-out/graph.json`.
3. Verify relevant graph results against actual source, including callers, DTOs, Prisma schema, and tests. If Graphify is unavailable or misses a relationship, use `rg` and direct file inspection. The graph is an aid to navigation; source and tests determine current behavior.
4. Keep changes narrow. When impacting rent, payments, tenant isolation, auth, or files, inspect callers and downstream dependencies before editing. Preserve Decimal arithmetic, transactions, ownership checks, and bilingual behavior.

## Verify changes

- Run `npm ci --include=dev` and `npm run prisma:generate` after a fresh checkout.
- Run `npm run check` for lint, type checking, and unit tests in both workspaces. Run `npm run build:all` for production compilation.
- Use `npm run test:e2e` with the disposable PostgreSQL database described in `docs/development-workflow.md` for backend integration changes.
- Update the affected domain documents or API reference when behavior changes, and refresh the graph after application source changes. Report verification results and any skipped checks in your handoff.
- Keep secrets, actual tenant data, generated graph artifacts, and local `.env` files out of commits and AI prompts. Do not run integration tests or migrations against the production database.

## Release workflow

GitHub Actions runs checks on PRs and `main`. The optional production promotion job advances the `production` branch only after successful checks. Use the deployment setup in `docs/development-workflow.md` to connect the existing hosting providers. The root `npm run build` and `npm run start:prod` are the Hostinger API entry points.
