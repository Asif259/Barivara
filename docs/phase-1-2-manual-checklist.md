# BariVara Phase 1 and 2 manual verification checklist

Phase 1 introduced the AI-assisted development workflow, project knowledge graph, automated checks and production deployment pipeline. Phase 2 introduced automated overdue reconciliation, monthly billing, payment reminders and bilingual landlord insights. The API supports Groq as primary and Gemini as fallback for AI requests. Both providers were verified in production.

Use a dedicated test landlord, property, agreement and email address for actions that create bills, record payments or send messages. Review the selected billing month and property before confirming any action.

## Phase 1 — Development and deployment

- [ ] From the project root, run `npm run graph:status`. The knowledge graph should be current.
- [ ] Open `graphify-out/graph.html` and `graphify-out/GRAPH_REPORT.md`. Explore the billing, payment and reminder modules and their dependencies.
- [ ] Run `npm run graph:query -- "How does rent generation connect to agreements and payments?"` and verify the results against source files when making a change.
- [ ] Review [project AI instructions](../ai/instructions.md), [current state](../ai/current-state.md), [product specification](../PRODUCT.md) and [development workflow](development-workflow.md).
- [ ] Run `npm run check` for lint, type checks and unit tests, then `npm run build:all` for both production builds. Follow the disposable PostgreSQL instructions in the development workflow for `npm run test:e2e`.
- [ ] Open [GitHub Actions](https://github.com/Asif259/Barivara/actions). Confirm application checks, PostgreSQL integration and Graphify jobs are green for the latest release. Download the graph artifact if needed.
- [ ] Confirm the production promotion job succeeded and Hostinger and Vercel deployed the promoted commit. Check the API's `/api/v1/health` endpoint using the backend domain configured in Vercel, then sign in to [the web app](https://barivara-web.vercel.app).

## Phase 2 — Billing automation

- [ ] Open Rents and choose Generate rent. Select a property, year and month and review the preview. Verify expected invoice counts, existing invoices, amounts, fees and due dates. Closing the preview should create no bills.
- [ ] Confirm generation for the test agreement. Repeat the preview and generation for the same month. Existing invoices should be skipped and balances should stay the same.
- [ ] Open Billing schedule. Choose a day from 1–28, select current or previous month, review the preview, and save. Reopen the dialog and check that preferences persist.
- [ ] For a test owner with automation enabled, check Rents after the scheduled day arrives. With the server available, it checks every 15 minutes in Dhaka time. Check that invoices appear once per calendar cycle even after repeated scheduler runs. A missed day can catch up within that calendar month. Older missed cycles can be generated manually.
- [ ] Verify an unpaid invoice with a past due date shows Overdue. Check that a fully paid invoice stays Paid and does not appear in outstanding balances. The overdue scheduler also checks every 15 minutes.

## Phase 2 — Bilingual AI payment reminders

- [ ] Open Rents → Payment reminders. Set offsets such as -3, 0 and +3 days relative to the invoice due date, choose a Dhaka send hour, language and in-app delivery. Enable and save for your test owner.
- [ ] Choose friendly or formal tone and Generate drafts. Check the source indicator and the Bangla and English draft wording. Edit both drafts, save, and reopen the dialog to verify persistence.
- [ ] Select an unpaid test invoice and preview both languages. Confirm the property, unit, billing period, outstanding amount and due date match the real invoice.
- [ ] Review reminder history after the configured date and hour. Confirm a single entry for each offset. Paid and cancelled invoices must be excluded from future reminders.
- [ ] To test email delivery, select Email, explicitly approve the test tenant's saved email, and verify delivery to that inbox and its history entry. SMTP must be configured on the API host. In-app delivery is visible in the landlord's reminder history.

## Phase 2 — Landlord summaries and insights

- [ ] Open Reports (or use the dashboard's summary shortcut). Select a property and billing month and review the financial summary.
- [ ] Compare expected rent, collections, outstanding and overdue balances, expenses, net collection and collection rate to the rent and expense records. Check the comparison with the preceding month.
- [ ] Switch the app between Bangla and English. Verify the descriptions and findings change language while the numerical values remain accurate.
- [ ] For a period with at least two findings, select Prioritize with AI. Verify that the source and ordering update when AI succeeds, and the same financial values and findings remain present. The AI receives generic finding codes only. The standard summary is available even without AI.

## Phase 2 — Groq and Gemini

- [ ] In Hostinger's API environment, confirm `GROQ_API_KEY` and `GEMINI_API_KEY` are configured. The keys belong exclusively to the API.
- [ ] In Rents → Payment reminders, generate new bilingual drafts and check the Hostinger logs for successful Groq draft generation.
- [ ] Check the production verification record for the Gemini fallback, which was exercised by temporarily changing the primary model and then restoring it. For repeatable fallback verification, use the mocked provider tests in `npm run check` or deliberately fail Groq in a staging environment.
- [ ] Confirm the app can still use standard templates and standard financial insights when provider requests fail. Free-tier quota limits are managed by the providers.

The API host enables the three schedulers with `RENT_OVERDUE_AUTOMATION_ENABLED`, `RENT_MONTHLY_AUTOMATION_ENABLED` and `RENT_REMINDER_AUTOMATION_ENABLED` set to `true`. Billing and reminders require each owner's saved opt-in settings as well.

## Latest follow-up — Sidebar and mistaken invoice deletion

These changes require the next application deployment before checking them on the production website.

- [ ] On desktop, click the sidebar toggle in the header to expand and collapse navigation. Hover over the sidebar and verify its width stays fixed. Navigate to another dashboard page and verify the current selection persists.
- [ ] On mobile, open and close the navigation drawer and verify the page remains usable. Try both app languages.
- [ ] Open Rents and select a test invoice generated in error with no payment history. Select the trash icon or Delete invoice in the mobile detail sheet. Verify the confirmation displays the correct tenant, period and amount. Cancel once and check that the bill remains active.
- [ ] Confirm deletion. The invoice should disappear from the active ledger and outstanding payment list. Choose the Cancelled status filter to see its history.
- [ ] Review the dashboard, property, tenant and report totals. The cancelled invoice's amount should be excluded. Its pending reminders should be cancelled.
- [ ] Repeat the preview and generation for the same agreement and month. The cancelled invoice should be skipped, protecting against accidental rebilling.
- [ ] Try the same workflow for a partial payment, a full payment and a reversed payment. Delete should be unavailable for each. The API should return a conflict if cancellation is requested directly.
- [ ] Verify a cancelled invoice cannot be collected or edited and an unrelated owner cannot delete it.

## Release verification

The sidebar and invoice cancellation use existing database fields and require no additional migration. The latest Phase 1 and Phase 2 deployment and the two AI providers were verified before this follow-up. Run automated checks, promote the new release through CI/CD, and repeat the relevant manual checks after both hosts deploy.
