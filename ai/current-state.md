# Project Current State & Architectural Snapshot

> **Date of Snapshot**: December 2026
> **Repository**: BariVara (বাড়িভাড়া)  
> **Scope**: Full-stack application (`apps/api` + `apps/web`)

---

## 1. Project Purpose

BariVara is a bilingual (Bangla-first and English) property and rental management platform designed specifically for Bangladesh's residential and commercial rental real estate market. It enables landlords and property managers to manage properties, units/flats, tenants, rental agreements, automated monthly rent billing, payment collection with receipt generation, property maintenance expenses, and financial summaries.

---

## 2. Technology Stack

### Backend (`apps/api`)
- **Runtime**: Node.js 24 in CI
- **Framework**: NestJS v10.4.15 (Express platform)
- **Language**: TypeScript v5.7.2
- **Database ORM**: Prisma v5.22.0
- **Database Engine**: PostgreSQL 16 (Hosted on Supabase)
- **Object Storage SDK**: `@supabase/supabase-js` v2.114.0
- **Authentication**: `@nestjs/jwt` v10.2.0, `@nestjs/passport` v10.0.3, `argon2` v0.41.1
- **Validation**: `class-validator` v0.14.1, `class-transformer` v0.5.1
- **Math & Money**: `decimal.js` v10.4.3
- **Email Delivery**: Nodemailer via SMTP
- **API Documentation**: `@nestjs/swagger` v7.4.2 (Swagger UI available at `/api/docs` in non-prod)
- **Security**: `helmet` v7.2.0, `@nestjs/throttler` v5.2.0

### Frontend (`apps/web`)
- **Framework**: Next.js v16 (App Router, Turbopack)
- **Language**: TypeScript v5
- **Styling**: Tailwind CSS v4, Radix UI primitives, Lucide React icons
- **State Management**: Zustand v5 (`auth-store.ts`, `language-store.ts`)
- **Data Fetching & Cache**: TanStack React Query v5
- **HTTP Client**: Axios v1.7.9
- **Form Management**: `react-hook-form` with `@hookform/resolvers/zod` and `zod`
- **UI Notifications**: Sonner (`toast`)

---

## 3. Directory Structure

```text
Barivara/
├── ai/                         # AI context & instructions documentation
├── data/                       # Data schema, relationships, and data-flow documentation
├── apps/api/                   # NestJS Backend API
│   ├── prisma/
│   │   ├── migrations/         # 10 PostgreSQL migrations
│   │   └── schema.prisma       # Prisma schema (12 models)
│   ├── src/
│   │   ├── audit-logs/         # Financial & security event auditing
│   │   ├── auth/               # Login, register, refresh, password recovery
│   │   ├── common/             # Interceptors, filters, guards, decorators, utils
│   │   ├── config/             # Config loader & env validation
│   │   ├── dashboard/          # High-level aggregated statistics
│   │   ├── email/              # SMTP email notification service
│   │   ├── expenses/           # Property expense records
│   │   ├── files/              # Supabase storage signed URL management
│   │   ├── health/             # /api/v1/health check
│   │   ├── monthly-rents/      # Rent billing engine & due date calculation
│   │   ├── payments/           # Rent collection & payment reversal
│   │   ├── properties/         # Property building records
│   │   ├── reminders/          # Due date & custom reminders
│   │   ├── rental-agreements/  # Unit lease contracts & status transitions
│   │   ├── reports/            # Monthly income/expense statements & CSV exports
│   │   ├── tenants/            # Tenant directory & NID management
│   │   ├── units/              # Flat/room entities & statuses
│   │   ├── users/              # User profile & signature management
│   │   ├── app.module.ts       # NestJS root application module
│   │   └── main.ts             # Application bootstrap & global pipes
│   ├── package.json
│   └── tsconfig.json
├── apps/web/                   # Next.js Frontend Application
│   ├── src/
│   │   ├── app/
│   │   │   ├── (auth)/         # Login, register, forgot-password, reset-password
│   │   │   ├── (dashboard)/    # Dashboard, properties, units, tenants, agreements, rents, payments, expenses, reports, settings
│   │   │   ├── globals.css     # Design tokens & base styling
│   │   │   ├── layout.tsx      # Root HTML & body structure
│   │   │   └── providers.tsx   # React Query & store providers
│   │   ├── components/         # Modals, dialogs, form widgets, tables
│   │   ├── lib/
│   │   │   ├── api.ts          # Axios client & token refresh queue
│   │   │   ├── file-upload.ts  # Direct Supabase upload client
│   │   │   ├── translations.ts # Bilingual dictionary (Bangla & English)
│   │   │   └── types.ts        # Shared TypeScript interfaces
│   │   └── stores/             # Zustand persistent stores
│   ├── package.json
│   └── tailwind.config.ts
└── run.md                      # Local startup reference
```

---

## 4. Backend Architecture & Flow

```text
Client Request (HTTPS)
       │
       ▼
[Helmet & CORS Middleware]
       │
       ▼
[ThrottlerGuard (Rate Limiting)]
       │
       ▼
[JwtAuthGuard (Token Validation)]
       │
       ▼
[ValidationPipe (whitelist: true, transform: true, forbidNonWhitelisted: true)]
       │
       ▼
[Controller] ──► [Service] ──► [Prisma Transaction] ──► [Supabase PostgreSQL]
       │
       ▼
[LoggingInterceptor & TransformInterceptor] ──► Serializes Decimal & Wraps Envelope
       │
       ▼
Client Response: { success: true, message: "...", data: {...} }
```

---

## 5. Frontend Architecture & Flow

```text
User Interaction
       │
       ▼
[Next.js App Router Page]
       │
       ▼
[Zustand Stores] (auth-store, language-store)
       │
       ▼
[TanStack React Query Hook] (useQuery / useMutation)
       │
       ▼
[apiClient (Axios)]
   ├── Request Interceptor: Injects Bearer Token & Accept-Language
   └── Response Interceptor: Catches 401 & Executes Token Refresh Queue
       │
       ▼
Backend API (/api/v1/...)
```

---

## 6. External Services & Integrations

1. **Supabase PostgreSQL**:
   - Connection via connection pooler (`DATABASE_URL`).
   - Row-Level Security enabled with public PostgREST disabled.
2. **Supabase Storage**:
   - Four buckets: `property-images` (public), `tenant-documents` (private), `payment-receipts` (private), `owner-signatures` (private).
   - Pre-signed upload and download URLs generated via `SUPABASE_SERVICE_ROLE_KEY`.
3. **Nodemailer SMTP**:
   - Delivers 6-digit password reset OTP emails with Bengali and English templates.
   - Uses a development-only fallback for email logging when SMTP credentials are absent.
4. **WhatsApp Web URL Dispatch**:
   - Frontend utility `apps/web/src/lib/whatsapp-receipt.ts` creates formatted Bangla rent receipts and dispatches them directly via `https://wa.me/{phone}?text={encodedReceipt}`.

---

## 7. Build, Run & Deployment Summary

- **Local Execution**:
  - Root `npm run dev` starts the API (port 4000 with the example environment) and web (port 3000).
- **Production Build**:
  - Backend: `prisma generate && nest build` $\to$ compiled entry point is `dist/src/main.js`.
  - Frontend: `next build` $\to$ compiled static and server routes via Next.js Turbopack.
- **Production Hosting**:
  - Backend: Hostinger Managed Node.js Web App.
  - Frontend: Vercel.
  - Database & Storage: Supabase.

## 8. Development automation

Both apps are npm workspaces. The root knowledge graph is maintained with `npm run graph:refresh`; Graphify, lint, typecheck, unit tests, integration tests and builds run in GitHub Actions. See [the development workflow](../docs/development-workflow.md) for deployment promotion and local test setup.

## 9. Rental operations automation

Phase 2 begins with optional overdue-rent reconciliation at API startup and every 15 minutes. The job uses the same owner-scoped status transition as the dashboard and rent list. Set `RENT_OVERDUE_AUTOMATION_ENABLED=true` to enable it. Monthly billing automation is also implemented with owner opt-in, day 1–28, current/previous month selection, manual and scheduled previews, and transactionally claimed calendar cycles. Enable the API timer using `RENT_MONTHLY_AUTOMATION_ENABLED=true`. Payment reminders are implemented with owner-configurable due-date offsets, Dhaka send hour, bilingual editable AI drafts, invoice previews, in-app history and approved SMTP recipients. Enable the API timer with `RENT_REMINDER_AUTOMATION_ENABLED=true` and optionally configure `GROQ_API_KEY` and `GEMINI_API_KEY` for generic wording generation. AI-assisted landlord summaries are implemented in Reports with a dashboard shortcut, bilingual owner-scoped findings, prior-period comparisons and a standard fallback. Optional AI prioritization sends only generic finding codes through the shared Groq-first, Gemini-fallback provider logic (legacy OpenAI-only installations remain supported). See [scheduled tasks](../workflows/scheduled-tasks.md).

The dashboard sidebar has a manual desktop expand/collapse button. Owners can delete mistaken unpaid rent invoices through cancellation, with payment-history protection, an audit trail and cancelled reminder cleanup. Cancelled invoices remain reserved for their original billing period. See the [manual verification checklist](../docs/phase-1-2-manual-checklist.md).
