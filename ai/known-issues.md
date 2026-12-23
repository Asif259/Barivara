# Known Issues, Risks & Technical Debt

> Comprehensive audit of discovered bugs, performance risks, architectural limitations, and technical debt in the BariVara project.

---

## Issue 1: Unit Test Failure in Monthly Rent Generation Spec

- **Severity**: High (Code Quality / CI/CD)
- **Evidence**: Running `npm run test` in `apps/api` reports:
  ```text
  FAIL src/monthly-rents/monthly-rents.service-generate.spec.ts
  ● MonthlyRentsService — generate › generates rents for all active agreements
    Expected: 2, Received: 0
  ● MonthlyRentsService — generate › calculates totalAmount correctly
    TypeError: Cannot read properties of undefined (reading 'totalAmount')
  ```
- **Affected area**: `apps/api/src/monthly-rents/monthly-rents.service-generate.spec.ts`
- **Current behavior**: The mocked Prisma transaction and test fixtures in `monthly-rents.service-generate.spec.ts` do not match the updated query conditions in `monthly-rents.service.ts` (which now checks active agreements with non-null properties and date filters), resulting in 0 captured records and 6 failed assertions.
- **Expected behavior**: All unit test suites should pass cleanly (`100% pass`).
- **Possible impact**: Blocks automated CI/CD deployment pipelines if test failure gating is enabled.
- **Status**: Resolved (Mock fixtures updated with valid agreement start dates; 24 API unit suites now pass).

---

## Issue 2: Password Reset Reliability (Resolved)

- The migration `20261024170000_add_password_reset_tokens_and_token_version` introduced persistent hashed OTP and reset-token records with expiry and attempt tracking. It also introduced user token versioning for session invalidation.
- Consider a scheduled cleanup policy for expired records as future maintenance.

---

## Issue 3: Incomplete Cleanup for Abandoned File Uploads

- **Severity**: Low (Storage Efficiency)
- **Evidence**: `apps/api/src/files/files.service.ts` (`requestUploadUrl` creates records with `status: FileStatus.PENDING`).
- **Affected area**: `apps/api/src/files/` & Supabase Storage
- **Current behavior**: When a user initiates a file upload, a `Media` record is inserted with `PENDING` status. If the client closes the browser, loses internet connection, or encounters an upload error before calling `completeUpload`, the record remains in `PENDING` indefinitely.
- **Expected behavior**: A periodic background cleanup routine (or database query) should prune `PENDING` media records older than 24 hours.
- **Possible impact**: Slow accumulation of orphaned `PENDING` rows in the `media` table over time.
- **Status**: Discovered Technical Debt.
- **Recommended next investigation/fix**: Create a scheduled pruning script or database maintenance query that deletes `PENDING` media records older than 24 hours.

---

## Issue 4: Documentation Drift (Addressed in Phase 1)

- The monorepo paths, developer commands, password recovery, signed file uploads, profile endpoints and automation workflow have been updated. Consult the live controllers and schema for detailed contracts.

---

## Issue 5: Lack of SMS Gateway for Reminders

- **Severity**: Low (Feature Incompleteness)
- **Evidence**: `prisma/schema.prisma` declares `enum ReminderChannel { IN_APP, PUSH, EMAIL, SMS, WHATSAPP }`. `apps/web/src/lib/whatsapp-receipt.ts` exists for client-side WhatsApp link generation. However, backend services have no integrated SMS gateway (e.g., SSL Wireless, Twilio, or Greenweb).
- **Affected area**: `apps/api/src/reminders/`
- **Current behavior**: Reminders created with channel `SMS` or `PUSH` are stored in the database but have no delivery provider dispatch logic. Reminders are stored and managed on demand, with no scheduled provider dispatch.
- **Expected behavior**: Either restrict channels to supported options (`IN_APP`) or integrate a local SMS aggregator.
- **Possible impact**: Landlords expecting automated SMS reminders to tenants will not receive automated text messages.
- **Status**: Feature limitation (known from schema vs service implementation).
- **Recommended next investigation/fix**: Implement a pluggable SMS provider in `apps/api/src/reminders/` or explicitly disable non-functional channels in the UI dropdown.


## Issue 6: Tenant Image Migration Drift (Addressed in Phase 1)

Fresh databases were missing the three tenant image columns despite the current Prisma model. Migration `20261223060000_add_tenant_image_columns` adds these fields, copies existing legacy NID image references into the front-image field where empty, and converts legacy media categories. The older NID columns and enum value are retained for data preservation.
