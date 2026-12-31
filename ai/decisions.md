# Architecture & Technical Decisions

> Chronological record of architectural, technical, and implementation decisions discovered in the BariVara codebase.

---

## Decision 1: Custom NestJS JWT Authentication Instead of Supabase Auth

- **Decision**: Authenticate users via custom NestJS JWT (Access & Refresh tokens) backed by the application's `users` table, rather than Supabase Auth (`auth.users`).
- **Why it appears to have been made**: Provides full control over credentials, phone/email login identifiers, token expiration policies, audit logging, and eliminates vendor lock-in to Supabase auth client SDKs.
- **Current implementation**: 
  - Password hashing with `argon2`.
  - JWT Access Token (default 15m) + Refresh Token (default 7d).
  - Validated by `JwtAuthGuard` and `JwtStrategy` in `apps/api/src/common/guards/`.
  - Frontend auto-refreshes tokens via Axios response interceptors in `apps/web/src/lib/api.ts`.
- **Files/components affected**:
  - `apps/api/src/auth/*`
  - `apps/api/src/common/guards/jwt-auth.guard.ts`
  - `apps/api/src/common/decorators/current-user.decorator.ts`
  - `apps/web/src/lib/api.ts`
  - `apps/web/src/stores/auth-store.ts`
- **Known trade-offs**: 
  - Requires maintaining custom password reset, device session revocation, and rate-limiting logic on the backend.
  - Supabase client cannot rely on `auth.uid()` for Row Level Security policies.
- **Evidence/source in project**: 
  - `apps/api/src/auth/auth.service.ts`
  - `prisma/migrations/20260908220000_enable_rls_public_lockdown/migration.sql` (Line 10: `Does NOT create auth.uid() policies (BariVara uses custom NestJS JWTs)`).
- **Reasoning status**: Verified from code and migration comments.

---

## Decision 2: Complete PostgREST Lockdown via Database RLS Default-Deny

- **Decision**: Enable Row-Level Security on all database tables with default-deny on `anon` and `authenticated` roles, revoking all PostgREST access.
- **Why it appears to have been made**: Because custom JWTs are used rather than Supabase Auth, allowing anonymous or authenticated PostgREST access could expose tenant records. Locking down PostgREST forces all database traffic through the NestJS backend via the privileged `postgres` user connection.
- **Current implementation**: 
  - SQL migration `20260908220000_enable_rls_public_lockdown` enables RLS on all 11 tables and `_prisma_migrations`.
  - Revokes table, sequence, and routine privileges from `anon` and `authenticated`.
  - Application-level multi-tenant security is enforced in NestJS services via `userId` scoping.
- **Files/components affected**:
  - `apps/api/prisma/migrations/20260908220000_enable_rls_public_lockdown/migration.sql`
  - `apps/api/src/prisma/prisma.service.ts`
- **Known trade-offs**: 
  - Prevents the frontend from using Supabase Realtime or direct Supabase client queries.
  - Multi-tenancy must be strictly validated in every NestJS service method.
- **Evidence/source in project**: 
  - `prisma/migrations/20260908220000_enable_rls_public_lockdown/migration.sql`.
- **Reasoning status**: Verified from migration source and architecture comments.

---

## Decision 3: Direct Client-to-Supabase Storage with Pre-Signed URLs

- **Decision**: Handle all file and document uploads via 3-step signed URLs directly against Supabase Storage rather than streaming binaries through the NestJS backend.
- **Why it appears to have been made**: Keeps the NestJS backend lightweight and completely stateless, prevents server memory exhaustion from large file uploads, and eliminates local filesystem storage dependencies.
- **Current implementation**: 
  1. Client sends file metadata to `POST /api/v1/files/upload-url`.
  2. Backend validates MIME type, size limit, assigns bucket, and creates signed URL via Supabase Storage JS SDK.
  3. Client uploads binary directly to Supabase via HTTP `PUT`.
  4. Client calls `POST /api/v1/files/:id/complete` to verify object existence and activate record.
- **Files/components affected**:
  - `apps/api/src/files/*`
  - `apps/api/src/files/storage/supabase-storage.service.ts`
  - `apps/web/src/lib/file-upload.ts`
- **Known trade-offs**: 
  - Requires a 3-step client-server orchestration.
  - Uncompleted uploads must be cleaned up if the client abandons the upload step.
- **Evidence/source in project**: 
  - `apps/api/src/files/files.service.ts`
  - `apps/web/src/lib/file-upload.ts`.
- **Reasoning status**: Verified from implementation.

---

## Decision 4: PostgreSQL `Decimal(12, 2)` & `Decimal.js` for Financial Calculations

- **Decision**: Enforce exact decimal arithmetic across database schemas and application services.
- **Why it appears to have been made**: Standard IEEE-754 floating-point arithmetic introduces rounding inaccuracies (e.g., `0.1 + 0.2 = 0.30000000000000004`), which is unacceptable for rent, late fees, partial payments, and ledger balances.
- **Current implementation**: 
  - Prisma schema defines `Decimal @db.Decimal(12, 2)`.
  - Utility class `DecimalUtil` (`apps/api/src/common/utils/decimal.util.ts`) wraps `decimal.js`.
  - `TransformInterceptor` converts Prisma `Decimal` instances to standard JSON numbers on the response wire.
- **Files/components affected**:
  - `apps/api/prisma/schema.prisma`
  - `apps/api/src/common/utils/decimal.util.ts`
  - `apps/api/src/common/interceptors/transform.interceptor.ts`
  - `apps/api/src/payments/payments.service.ts`
  - `apps/api/src/monthly-rents/monthly-rents.service.ts`
- **Known trade-offs**: 
  - Requires explicit serialization/deserialization when converting Prisma query results to JSON.
- **Evidence/source in project**: 
  - `prisma/schema.prisma`
  - `src/common/utils/decimal.util.ts`.
- **Reasoning status**: Verified from code comments and README.

---

## Decision 5: Append-Only Payment Ledger with Reversal Flow

- **Decision**: Prohibit updating or hard-deleting payment records. Payments can only be marked `COMPLETED` or `REVERSED`.
- **Why it appears to have been made**: Guarantees financial auditability. Landlords and tenants must have an unalterable history of receipts and transaction dates.
- **Current implementation**: 
  - `Payment` model status enum: `COMPLETED | REVERSED`.
  - `payments.service.ts` implements `reversePayment(userId, paymentId, reason)`.
  - Inside a Prisma transaction, reversing a payment re-adds the amount to `monthlyRent.remainingAmount`, decreases `monthlyRent.paidAmount`, recalculates rent status (`PENDING | PARTIAL | OVERDUE`), and records an `AuditLog`.
- **Files/components affected**:
  - `apps/api/prisma/schema.prisma`
  - `apps/api/src/payments/payments.service.ts`
  - `apps/api/src/payments/payments.controller.ts`
- **Known trade-offs**: 
  - Slightly more complex reporting queries that must always filter for `status: COMPLETED`.
- **Evidence/source in project**: 
  - `src/payments/payments.service.ts`.
- **Reasoning status**: Verified from implementation.

---

## Decision 6: On-demand and optional scheduled overdue reconciliation

- **Decision**: Preserve owner-scoped, on-demand rent status reconciliation and add an opt-in timer in the API process.
- **Reasoning**: The conditional status update is idempotent across instances. Startup reconciliation catches up after service restarts, and existing read paths continue to refresh balances while the timer is disabled or the service is sleeping.
- **Current implementation**: Both the dashboard and monthly rent service use the same eligibility filter. The scheduler processes active owners in batches at startup and every 15 minutes when `RENT_OVERDUE_AUTOMATION_ENABLED=true`.
- **Trade-offs**: Scheduled execution requires an active API process. Failures are retried during a subsequent run. Billing generation and external reminder delivery require their own concurrency and delivery controls.
- **Files/components affected**:
  - `apps/api/src/monthly-rents/overdue-rent.scheduler.ts`
  - `apps/api/src/monthly-rents/monthly-rents.service.ts`
  - `apps/api/src/common/utils/overdue-rents.util.ts`
- **Reasoning status**: Verified by unit and disposable PostgreSQL integration tests.

---

## Decision 7: DNS IPv4 Resolution Priority

- **Decision**: Explicitly execute `dns.setDefaultResultOrder('ipv4first')` in `main.ts`.
- **Why it appears to have been made**: Cloud container platforms and hosting providers (Render, Hostinger) frequently lack outbound IPv6 routing or encounter `ENETUNREACH` errors when connecting to dual-stack database hostnames like Supabase.
- **Current implementation**: 
  - Set at the very top of `apps/api/src/main.ts` inside a try-catch block.
- **Files/components affected**:
  - `apps/api/src/main.ts`
- **Known trade-offs**: 
  - Outbound connections ignore IPv6 even on networks where IPv6 is faster.
- **Evidence/source in project**: 
  - `src/main.ts` lines 13-19 and commit `ccbb88e` ("ix(email): force IPv4 to prevent ENETUNREACH timeouts on Render").
- **Reasoning status**: Verified from code and commit log.

---

## Decision 8: Persist Password Reset Tokens in PostgreSQL

- **Decision**: Replace the original in-memory maps with the `PasswordResetToken` Prisma model. Persist hashes, expiry, attempts and completion state in `password_reset_tokens`.
- **Implementation**: `apps/api/src/auth/auth.service.ts`, `apps/api/prisma/schema.prisma`, and migration `20261024170000_add_password_reset_tokens_and_token_version`.
- Password reset, password change, and logout update `User.tokenVersion` to invalidate existing sessions. OTPs and temporary reset tokens have five-minute expiry; incorrect OTP attempts are limited to five.
- **Trade-off**: Persistent reset records support independent API instances and require periodic expiry cleanup.

## Decision 7: Owner-controlled monthly billing

- Manual and scheduled billing share the invoice calculation and eligibility plan. Preview reads the plan without mutations.
- Manual generation defaults to historical backfill. Scheduled billing selects one billing month, using the owner's current/previous month preference and the Dhaka calendar.
- Keep the per-owner cycle marker on the user record. The scheduler claims the cycle, inserts missing invoices using the existing unique constraint, and logs the result in a single transaction.
- Both the API environment flag and the owner setting default to disabled. The timer retries failed cycles on its next check within the same calendar month.


### Payment reminder automation

- Store owner schedule preferences and reviewed bilingual wording on the owner record. A tenant email approval binds the tenant ID to the exact saved email.
- Use the existing Reminder model with an automation owner and a unique invoice/offset key, claimed transactionally before SMTP submission. SMTP acceptance is recorded as SENT; ambiguous attempts become FAILED and require review because SMTP cannot guarantee idempotent replay.
- Keep AI generation on demand. Only generic tone instructions leave the API, and deterministic invoice data is appended locally. Standard text is available without a model connection.

### Landlord financial insights

- Share the Decimal monthly report calculation and read current and prior billing periods in one repeatable-read snapshot. Exclude cancelled and soft-deleted records and use Dhaka calendar boundaries for expenses. Display collection rates only when invoices have a positive billed total.
- Render bilingual summaries and findings using verified application data. Optional OpenAI prioritization receives only generic condition codes and returns a validated permutation of those codes. Provider failures fall back to the standard order.
- Keep insights read-only and on demand with explicit AI initiation. The billing-period collection view includes payments applied as of the request time, while expenses are selected by calendar month.

- Use Groq first and Gemini as fallback for generic reminder wording and condition-code ranking. Validate each provider response before acceptance. If both configured providers fail, use standard output. Existing OpenAI-only installations retain their previous provider.
