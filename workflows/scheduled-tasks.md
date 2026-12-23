# Scheduled Tasks & Periodic Jobs

> Audit and analysis of scheduled tasks, cron jobs, timers, and periodic automation in the BariVara codebase.

---

## Current implementation

### 1. Overdue rent reconciliation

The optional API scheduler reconciles overdue rent at application startup and every 15 minutes while the API runs. Set `RENT_OVERDUE_AUTOMATION_ENABLED=true` in the API environment to enable it. The default is disabled. Dashboard and rent-list requests continue to reconcile overdue statuses on demand.

- The scheduler scans active owners with live properties in batches and updates records within each owner's scope.
- A single conditional database update changes only PENDING and PARTIAL rents with a positive balance and a due date earlier than the reconciliation cutoff. Soft-deleted agreements, units and properties are excluded.
- Due dates already encode the Dhaka billing calendar. The scheduler compares stored timestamps to the current instant.
- Multiple API instances can safely run the same reconciliation because eligible records cease matching after the status update. Runs in a single instance do not overlap.
- Failed owners are retried on subsequent runs. Logs contain aggregate update and failure counts.
- The job does not generate bills, modify amounts, or send notifications.

Implementation is in `apps/api/src/monthly-rents/overdue-rent.scheduler.ts`. Enable the setting on the API host after verification, and monitor reconciliation logs. Restarting the API with the setting disabled stops scheduled runs.

### 2. Monthly rent generation and billing previews

- Owners open **Rents → Billing schedule** to select a day (1–28), current or previous billing month, and enable their own schedule. Defaults are disabled, day 1, previous month.
- Set `RENT_MONTHLY_AUTOMATION_ENABLED=true` on the API host after deploying the additive preferences migration. Both the server flag and owner preference must be enabled. The timer checks at startup and every 15 minutes.
- The schedule uses Asia/Dhaka calendar dates. Once the chosen day has arrived, it generates the selected month for eligible active agreements, including agreements that overlap that month. Missed checks catch up during the same calendar month; older missed cycles require manual generation.
- Each owner is processed once per calendar month. A conditional database update claims the cycle in the same transaction as invoice insertion and audit logging. Failures roll back the claim, allowing retry. Concurrent API instances and manual generation share the unique constraint `(agreementId, year, month)` and conflict-safe inserts. Existing invoices of every status are preserved.
- Manual generation retains historical backfill by default and offers a selected-month-only option. Both manual and scheduled previews use the same Decimal calculation and agreement eligibility as generation, showing invoice counts, existing counts, totals, property/unit labels and due dates. Preview requests make no writes, and generation recalculates using current data.
- Owner-scoped API endpoints under `/api/v1/monthly-rents` include `POST /preview`, `POST /generate`, `GET /billing-schedule`, `PATCH /billing-schedule` and `POST /billing-schedule/preview`. Schedule updates and previews accept `{ enabled, day, previousMonth }`. Manual preview and generation accept `{ year, month, propertyId?, periodOnly? }`.

Implementation: `monthly-billing.scheduler.ts`, `billing-schedule.service.ts`, and `monthly-rents.service.ts` in the API monthly-rents module. Scheduled audit records include `source: scheduled`. The scheduler logs aggregate invoice and failure counts.

### 3. Automated payment reminders and bilingual drafts

- Owners open **Rents → Payment reminders** to enable reminders, select 1–7 unique day offsets from -30 to +30 relative to each invoice's due date, select an hour in Asia/Dhaka, and choose Bangla or English delivery. Defaults are disabled, offsets -3/0/+3, 09:00, Bangla, and in-app delivery.
- The API timer runs at startup and every 15 minutes when `RENT_REMINDER_AUTOMATION_ENABLED=true`. It catches up within the scheduled Dhaka day after the selected hour. Missed calendar days are skipped. Eligible invoices must have a positive outstanding balance, a pending/partial/overdue status, and active, non-deleted tenants, agreements, units and properties.
- In-app reminders appear in the landlord's delivery history. Email uses the existing SMTP transporter and requires the landlord to approve each tenant's currently saved email address. Delivery is limited to the exact approved address. The landlord can preview and copy either language for an unpaid invoice from the selected rent period.
- Draft generation accepts a friendly or formal tone. When an AI key is configured, it requests generic bilingual wording through Groq, with Gemini as fallback. Existing OpenAI-only setups remain supported. It sends no tenant or invoice data. If AI is unavailable, it returns a clearly labeled standard template. Landlords can edit and save both drafts. The API appends accurate property, unit, period, outstanding Decimal amount and Dhaka due date at preview and delivery time.
- A unique automation key derived from invoice ID and day offset prevents duplicate scheduled delivery, including concurrent instances and changes to scheduling preferences. In-app entries are committed as available in history. Email is durably claimed before contacting SMTP, then marked SENT upon SMTP acceptance or FAILED when acceptance cannot be confirmed. The API rechecks invoice eligibility, scheduling preferences and recipient approval before contacting SMTP, marking changed eligibility as CANCELLED. Stale claims become FAILED after ten minutes. Ambiguous SMTP attempts are never automatically replayed, avoiding duplicate email. The landlord can review or copy failed messages from history.
- The authenticated automation routes under `/api/v1/reminders` are `GET /automation`, `PATCH /automation`, `POST /automation/drafts`, `POST /automation/preview`, and `GET /automation/history` (latest 50). Legacy manual reminder CRUD and mark-as-sent endpoints remain available for manual records.

Implementation: `apps/api/src/reminders/reminder.scheduler.ts`, `reminder-automation.service.ts`, and `reminder-draft.service.ts`.

### 4. AI-assisted landlord summaries and financial insights

- **Reports** automatically displays a bilingual landlord summary for the selected billing month and property (or all properties). The dashboard links to Reports. Owners can refresh the summary and switch between Bangla and English using the existing language preference.
- The summary and preceding-month comparison use the same owner-scoped financial calculation as the monthly report, reading both periods in a consistent database snapshot. Invoice totals exclude cancelled invoices and deleted agreements, tenants, units and properties. Expenses exclude deleted records and use Asia/Dhaka calendar month boundaries. Collection rate is unavailable when nothing was billed. Overdue amounts reflect positive outstanding balances past their due dates.
- Collections are payments applied to invoices for the selected billing period as of the request time. Expenses are recorded during that calendar month. Net collection is collections minus recorded expenses. These are billing-period comparisons, not historical cash-flow statements.
- Findings include missing bills, overdue and upcoming balances, cleared balances, collection declines, increased expenses and deficits, with links to the relevant ledger or report. All amounts and bilingual text are calculated locally.
- Selecting **Prioritize with AI** requests the configured AI provider only when multiple findings exist and a provider key is configured. The request contains generic finding codes, and the response may only reorder those codes. Every finding must be returned exactly once; invalid or failed Groq responses are retried through Gemini if configured, otherwise standard ordering is retained. Names, identifiers, dates, amounts, and invoice details stay in BariVara. This read-only feature does not generate invoices, change balances or require a scheduler.
- `GET /api/v1/reports/monthly/insights` accepts `year`, `month` and optional `propertyId`. `POST /api/v1/reports/monthly/insights` accepts the same fields in the body and requests AI prioritization. Standard summaries work without an AI key. Requests are authenticated and restricted to the owner; AI requests are rate limited.

Implementation: `apps/api/src/reports/landlord-insights.service.ts`, `reports.service.ts` and the Reports web page. Optional API-only configuration: `GROQ_API_KEY` and `GEMINI_API_KEY`, with model overrides and legacy OpenAI settings documented in [development workflow](../docs/development-workflow.md).

---

## Phase 2 implementation roadmap

| Order | Capability | Status |
|---|---|---|
| 1 | Overdue rent reconciliation | Implemented, opt-in |
| 2 | Monthly billing automation | Implemented, opt-in |
| 3 | Bilingual reminder drafts and delivery | Implemented, opt-in |
| 4 | AI-assisted landlord summaries | Implemented, on demand |

Payment reminders use owner-approved email recipients, reviewed bilingual wording, the existing SMTP provider and durable delivery records. SMS, push and automated WhatsApp delivery require additional providers.


Future billing schedules must use Asia/Dhaka. Jobs with external side effects need durable concurrency control and idempotency across API instances.
