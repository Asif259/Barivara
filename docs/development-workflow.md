# AI-assisted development and CI/CD

## Local setup

Use Node.js 24 and npm 11.19.0 to match CI. Install the repository's locked dependencies from the root.

```sh
npm ci --include=dev
npm run prisma:generate
npm run dev
```

Copy `apps/api/.env.example` and `apps/web/.env.example` into `.env` files in their respective apps and fill them for your development environment. Run `npm run check` before opening a pull request. `npm run build:all` compiles both applications. The root `npm run build` remains the Hostinger backend build and creates `dist/src/main.js`.

## Graphify workflow

Install the same Graphify version used in CI if it is missing (`pipx install graphifyy==0.9.112` or `uv tool install graphifyy==0.9.112`). The canonical graph covers `apps/api` and `apps/web`, excluding dependencies, generated output, environment files, lockfiles and public assets. Graphify's code update runs locally and requires no AI API key.

```sh
npm run graph:refresh
npm run graph:status
npm run graph:query -- "How is rent generation connected to lease creation and payment reconciliation?"
graphify affected "PaymentsService" --graph graphify-out/graph.json
```

Open `graphify-out/graph.html` for the interactive network and `graphify-out/GRAPH_REPORT.md` for hubs and communities. The status command compares a fingerprint of application files against the last successful refresh, including working tree changes. It returns a nonzero exit code when the graph needs an update. If Graphify refuses a legitimate shrinking graph after code removal, inspect the reported change and run `npm run graph:refresh -- --force` only after confirming it is expected.

An AI agent should read `AGENTS.md` and the domain documentation, use a focused graph query to identify files and dependencies, confirm the source, make the change, and run the relevant checks. Update affected docs and refresh the graph. Use the source code to resolve disagreements between the graph and documentation. Semantic document extraction and AI community naming are optional manual operations.

Generated graph files are ignored by Git. CI generates a graph artifact for each run, retained for 14 days. Download the artifact from the workflow's graph job when reviewing a PR. It includes the report, JSON, and interactive HTML.

## Automated tests

| Command | Coverage |
|---|---|
| `npm run lint` | ESLint in both apps |
| `npm run typecheck` | TypeScript in both apps |
| `npm test` | Jest API unit suites and the web WhatsApp receipt assertions |
| `npm run build:all` | NestJS/Prisma and Next.js production builds |
| `npm run test:e2e` | Real PostgreSQL API journeys including agreement, rent, payment, reversal and tenant isolation |

For local integration tests, provision a fresh disposable PostgreSQL 16 container. The RLS migration expects Supabase's `anon` and `authenticated` roles, so create those in the test database.

```sh
docker run --rm -d --name barivara-test-db -p 127.0.0.1:55432:5432 \
  -e POSTGRES_PASSWORD=barivara_test -e POSTGRES_DB=barivara_test postgres:16
docker exec barivara-test-db pg_isready -U postgres -d barivara_test
# After PostgreSQL is ready:
docker exec barivara-test-db psql -U postgres -d barivara_test -v ON_ERROR_STOP=1 \
  -c 'CREATE ROLE anon; CREATE ROLE authenticated;'
export DATABASE_URL=postgresql://postgres:barivara_test@localhost:55432/barivara_test
npm run prisma:deploy
npm run prisma:generate
npm run test:e2e
docker stop barivara-test-db
unset DATABASE_URL
```

The E2E runner requires an explicit localhost URL with database name `barivara_test` and overrides SMTP, storage and JWT settings with test values. CI uses its own empty PostgreSQL service on every run. Use a fresh database when repeating the full journey locally.

## GitHub Actions

The [workflow](../.github/workflows/ci.yml) runs for pull requests, pushes to `main`, and manual dispatch. It executes three jobs in parallel: application checks, database migration and integration tests, and Graphify generation. A failing required job should block a merge.

Recommended repository setup after the workflow is pushed:

1. Require pull requests and the three named checks (`Lint, typecheck, unit tests and builds`, `API integration (PostgreSQL)`, `Graphify knowledge graph`) in a branch protection rule for `main`.
2. Create a `production` GitHub Actions environment and configure reviewers if your plan supports them.
3. Configure Hostinger and Vercel to watch the `production` branch. Create the branch from the currently deployed, verified commit first. Hostinger uses Node.js 24, repository root (`./`), `npm run build`, and `dist/src/main.js` so the published app includes the workspace dependencies. Vercel uses `apps/web` as the project root and its standard Next.js build command. Set `NEXT_PUBLIC_API_URL` for production and preview builds. See [Hostinger's Node.js deployment guide](https://www.hostinger.com/support/how-to-deploy-a-nodejs-website-in-hostinger/) and [Vercel's Git deployment guide](https://vercel.com/docs/deployments).
4. Once both providers are configured, set the repository Actions variable `ENABLE_PRODUCTION_PROMOTION` to `true`. This enables the final job. It fast-forwards the `production` branch to the verified `main` commit using the workflow token, without force-pushing. A newer main commit supersedes an older in-flight promotion. Hosting providers then deploy the branch via their Git integrations.
5. Confirm both provider dashboards report the promoted commit as deployed and verify `/api/v1/health` plus the web sign-in flow. If a provider's branch watcher does not react to the workflow token push, trigger redeploy from that provider dashboard and investigate its integration.

Until the variable and hosting branches are configured, CI runs normally and production promotion is skipped. The workflow verifies migration history against a disposable database. Apply pending production migrations through the existing controlled release procedure before promoting a release that requires them. Phase 1 includes the additive tenant image migration `20261223060000_add_tenant_image_columns`. Roll forward with a tested fix or use the hosting provider's previous deployment recovery mechanism if a release fails.

For the device-session release, apply the additive `20270101000000_auth_sessions` migration through the controlled production migration procedure before promotion. Coordinate the Hostinger API and Vercel web releases because both use the new session contract. Existing users sign in again once after the release. Verify the web origin sets the production refresh cookie and that sign-out on one device leaves another device signed in until account-wide sign-out.


For Phase 2 monthly billing, apply migration `20261223090000_add_monthly_billing_preferences` before deploying the API. Set `RENT_MONTHLY_AUTOMATION_ENABLED=true` in the Hostinger API environment when ready to run scheduled invoices. Each owner then enables billing in Rents → Billing schedule. See [scheduled tasks](../workflows/scheduled-tasks.md) for the timing and retry rules.


### Payment reminder automation

Deploy migration `20261223100000_add_payment_reminder_automation` before the updated API. On Hostinger, set `RENT_REMINDER_AUTOMATION_ENABLED=true` to start the scheduler. Existing SMTP configuration supports email delivery. Owners opt in through Rents → Payment reminders and approve individual tenant email addresses. Configure the API-only AI keys below for optional wording generation. Never include the key in Vercel client variables. With no AI key, templates are available. Integration tests disable timers, SMTP and external AI and exercise delivery with a mocked transport and a disposable PostgreSQL database.

### Landlord summaries and financial insights

The Reports page displays bilingual standard insights automatically. The same provider configuration enables on-demand AI prioritization. Do not expose the key to the web client. AI receives generic finding codes only; amounts and bilingual explanations are rendered by BariVara. There is no additional migration or background timer for summaries. Integration and unit tests cover standard summaries, owner isolation and mocked AI ranking and fallback.


### AI provider configuration

Set these variables only in the Hostinger API environment:

| Variable | Default / purpose |
|---|---|
| `GROQ_API_KEY` | Primary provider key from [Groq](https://console.groq.com/keys) |
| `GROQ_MODEL` | `openai/gpt-oss-120b` |
| `GEMINI_API_KEY` | Fallback key from [Google AI Studio](https://aistudio.google.com/apikey) |
| `GEMINI_MODEL` | `gemini-3.1-flash-lite` |

Groq is attempted first when configured. Gemini is attempted if Groq is absent or its response fails validation, times out, or returns an API error. If both fail, the standard bilingual output is used. An existing OpenAI-only configuration remains supported using `OPENAI_API_KEY`, `OPENAI_REMINDER_MODEL`, and `OPENAI_INSIGHTS_MODEL`; it is used only when neither free-tier provider is configured. Free-tier quotas are provider-controlled. Keep both keys out of Git and the frontend. No database migration is required. Use development-only mock tests for rate limits, invalid responses and outages; production logs include only the operation and provider name/status.
