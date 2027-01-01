# User Journeys

> End-to-end user workflows reverse-engineered from the BariVara codebase (`apps/api` & `apps/web`).
> Primary Actor: **Landlord / Property Owner** (`Role.OWNER`).

---

## Journey 1: Landlord Registration & First-Time Onboarding

### Actor
New Landlord / Property Owner

### Entry Point
Frontend URL: `/register`

### Preconditions
- User has a valid mobile phone number and/or email address.
- User does not already have an account with the specified phone or email.

### Flow
1. User navigates to `/register` and fills in **Name**, **Email**, **Phone number**, and **Password**.
2. Frontend validates inputs using Zod schema in `apps/web/src/app/(auth)/register/page.tsx`.
3. Client dispatches `POST /api/v1/auth/register` with request payload.
4. Backend applies `ThrottlerGuard` (rate limit: 10 req/min) and validates payload via `RegisterDto`.
5. Backend verifies uniqueness of email and phone in database table `users`.
6. Backend hashes password using `argon2.hash()`.
7. Backend inserts new record into `users` table with default `role: Role.OWNER` and logs an `AuditLog` entry (`action: AuditAction.CREATE`).
8. The API creates a device session and signs an access and refresh token. The default lifetimes are 15 minutes and seven days.
9. The response contains the access token and user. The refresh token is set in an HttpOnly cookie on the web app’s origin.
10. The browser keeps the access token in memory and restores the session from the cookie on reload.
11. UI displays success toast and redirects user to `/dashboard`.

### APIs
- `POST /api/v1/auth/register`

### Data Involved
- Tables: `users`, `auth_sessions`, `audit_logs`
- DTOs: `RegisterDto`

### Success State
The account is created and the user can access `/dashboard`.

### Failure States
- **HTTP 400**: Missing both email and phone, or invalid password format.
- **HTTP 409**: Duplicate resource (`ErrorCode.DUPLICATE_RESOURCE` if email/phone already taken).
- **HTTP 429**: Too many registration attempts within 60 seconds.

### Evidence
- Frontend: `apps/web/src/app/(auth)/register/page.tsx`
- Backend: `apps/api/src/auth/auth.controller.ts` (lines 35-47)
- Service: `apps/api/src/auth/auth.service.ts` (`register`)

---

## Journey 2: User Login & Automated Session Refresh

### Actor
Registered Landlord

### Entry Point
Frontend URL: `/login`. The landing page offers **Sign In** and registration links to guests and **Dashboard** to users with a saved session. After the browser restores the session, authenticated visits to `/login` or `/register` are redirected to `/dashboard`.

### Preconditions
- User account exists and `isActive === true`.

### Flow
1. User inputs phone number or email and password at `/login`.
2. Frontend validates form and submits `POST /api/v1/auth/login`.
3. Backend checks rate limiting (10 req/min) and finds user by email or phone.
4. Backend verifies password hash using `argon2.verify(user.passwordHash, password)`.
5. The API creates a device session, signs both tokens, and logs `AuditAction.LOGIN`.
6. The web origin receives the refresh cookie and the client keeps the access token in memory.
7. **Subsequent API Requests**: `apiClient` Axios request interceptor injects `Authorization: Bearer <accessToken>`.
8. **Automated Refresh on Expiration**:
   - When access token expires, backend returns HTTP 401.
   - Axios shares one refresh request across pending requests through the same-origin `POST /session/auth/refresh` proxy.
   - The API verifies the refresh cookie and live device session, then returns a fresh access token. The refresh cookie keeps its original expiry.
   - Axios retries the requests once if the account session is still current.

### APIs
- `POST /api/v1/auth/login`
- `POST /api/v1/auth/refresh`
- `GET /api/v1/auth/me`

### Data Involved
- Tables: `users`, `auth_sessions`, `audit_logs`

### Success State
Valid session established; client seamlessly refreshed on token expiration. The web app clears its in-memory data cache when the account changes or the session ends. A pending refresh cannot restore a session after sign-out.

### Failure States
- **HTTP 401**: Invalid credentials (`ErrorCode.AUTH_UNAUTHORIZED`).
- **HTTP 401 on Refresh**: If the session expires or is revoked, the client clears its in-memory session and redirects protected pages to `/login`.

### Sign-out options

- **Sign out on this device** revokes the current browser session, including its outstanding access tokens. Tabs that share the browser cookie share the session.
- **Sign out everywhere** appears in the account menu and asks for confirmation. It revokes all sessions for the account, including the current one. Other devices return to the sign-in screen on their next authenticated request or reload.
- Password changes and resets continue to invalidate previously issued sessions through the account token version.

### Evidence
- Frontend: `apps/web/src/lib/api.ts` (lines 47-165)
- Backend: `apps/api/src/auth/auth.controller.ts` (lines 49-74)

---

## Journey 3: Password Recovery via Email OTP

### Actor
Landlord unable to access account

### Entry Point
Frontend URL: `/forgot-password` $\to$ `/reset-password`

### Preconditions
- User has registered with a valid email address.

### Flow
1. User submits email address on `/forgot-password`.
2. Client calls `POST /api/v1/auth/forgot-password { email }`.
3. Backend generates a 6-digit cryptographically secure numeric OTP using `crypto.randomInt()`.
4. Backend stores a hashed OTP in `PasswordResetToken` with a five-minute expiry.
5. Backend invokes `EmailService.sendPasswordResetOtp()` via Nodemailer SMTP.
6. User receives email with 6-digit OTP code.
7. User enters code on `/reset-password` $\to$ client calls `POST /api/v1/auth/verify-password-reset-otp { identifier, otp }`.
8. Backend verifies the OTP, tracks attempts, and generates a temporary reset token with a hashed value and five-minute expiry in the database.
9. User enters new password $\to$ client calls `POST /api/v1/auth/reset-password { resetToken, newPassword }`.
10. Backend verifies `resetToken`, hashes new password via `argon2`, updates `users.passwordHash`, and increments `users.tokenVersion` within a transaction.

### APIs
- `POST /api/v1/auth/forgot-password`
- `POST /api/v1/auth/verify-password-reset-otp`
- `POST /api/v1/auth/reset-password`

### Data Involved
- Tables: `users`
- In-memory: `pendingOtps`, `resetSessions`
- External Service: Nodemailer SMTP

### Success State
Password hash updated in database; user can log in with new password.

### Failure States
- **HTTP 400**: Invalid or expired OTP code (max 5 incorrect attempts allowed).
- **HTTP 429**: Rate limit exceeded (5 requests/min on forgot-password).

### Evidence
- Frontend: `apps/web/src/app/(auth)/forgot-password/page.tsx`
- Backend: `apps/api/src/auth/auth.service.ts` (lines 280-495)
- Email: `apps/api/src/email/email.service.ts`

---

## Journey 4: Property Creation & Unit Setup

### Actor
Authenticated Landlord

### Entry Point
Frontend URL: `/properties` $\to$ "Add Property" Dialog

### Preconditions
- User is authenticated with valid JWT.

### Flow
1. User clicks "নতুন সম্পত্তি যোগ করুন" (Add Property) and enters Name, Address, City, District, Total Floors.
2. Client submits `POST /api/v1/properties`.
3. Backend validates payload with `CreatePropertyDto` and inserts into `properties` with `ownerId: user.id`.
4. User opens property details page `/properties/[id]`.
5. User adds rental units (flats/rooms) individually or in bulk:
   - **Single Unit**: `POST /api/v1/properties/:propertyId/units` with Unit Number (e.g. "Flat 3A"), Floor, Type, Bedrooms, Bathrooms, Monthly Base Rent, Default Service Fee.
   - **Bulk Units**: `POST /api/v1/properties/:propertyId/units/bulk` generates multiple flats across specified floor ranges.
6. Backend inserts units in `units` table with default `status: UnitStatus.VACANT`.

### APIs
- `GET /api/v1/properties`
- `POST /api/v1/properties`
- `GET /api/v1/properties/:propertyId/units`
- `POST /api/v1/properties/:propertyId/units`
- `POST /api/v1/properties/:propertyId/units/bulk`

### Data Involved
- Tables: `properties`, `units`

### Success State
Property and its associated units exist in database with `VACANT` status ready for tenant assignment.

### Failure States
- **HTTP 403**: Attempting to add units to a property owned by another user (`ErrorCode.PROPERTY_ACCESS_DENIED`).
- **HTTP 409**: Duplicate unit number in the same property.

### Evidence
- Frontend: `apps/web/src/app/(dashboard)/properties/page.tsx`
- Backend: `apps/api/src/properties/properties.service.ts`
- Backend: `apps/api/src/units/units.service.ts`

---

## Journey 5: Tenant Onboarding & Document Upload

### Actor
Authenticated Landlord

### Entry Point
Frontend URL: `/tenants` $\to$ "Add Tenant" Dialog

### Preconditions
- User is authenticated.

### Flow
1. Landlord inputs Tenant Name, Phone, Email, Address, Emergency Contact, and Occupation.
2. Landlord optionally attaches Tenant Profile Picture, Front NID, or Back NID:
   - Frontend invokes `uploadFileDirectly()` (`apps/web/src/lib/file-upload.ts`):
     1. Client calls `POST /api/v1/files/upload-url` with `{ category: TENANT_FRONT_NID, originalName, mimeType, size }`.
     2. Backend validates MIME/size, generates Supabase signed upload URL for bucket `tenant-documents`, and creates `Media` record in `PENDING` status.
     3. Client performs direct HTTP `PUT` of the file binary to the Supabase Storage URL.
     4. Client calls `POST /api/v1/files/:fileId/complete` to verify object existence and mark `Media` status as `COMPLETED`.
3. Client submits `POST /api/v1/tenants` including `nidFrontImageId`, `nidBackImageId`, and `profilePictureId`.
4. Backend creates record in `tenants` table.

### APIs
- `POST /api/v1/files/upload-url`
- `POST /api/v1/files/:id/complete`
- `POST /api/v1/tenants`

### Data Involved
- Tables: `tenants`, `media`
- Storage: Supabase Storage bucket `tenant-documents` (private)

### Success State
Tenant profile saved with verified private media attachments.

### Evidence
- Frontend: `apps/web/src/lib/file-upload.ts`
- Backend: `apps/api/src/tenants/tenants.service.ts`
- Storage: `apps/api/src/files/storage/supabase-storage.service.ts`

---

## Journey 6: Rental Agreement Execution & Immediate Invoice Generation

### Actor
Authenticated Landlord

### Entry Point
Frontend URL: `/agreements` $\to$ `AgreementFormDialog`

### Preconditions
- Target Unit is in `VACANT` status.
- Selected Tenant does not already have an `ACTIVE` agreement on the same unit.

### Flow
1. Landlord selects Tenant and vacant Unit.
2. Landlord specifies Monthly Rent, Service Fee, Parking Fee, Extra Charge, Due Day (1-31), Security Deposit, Start Date, and End Date.
3. Landlord checks "তাত্ক্ষণিকভাবে চলতি মাসের ভাড়ার বিল তৈরি করুন" (`generateCurrentMonthRent: true`).
4. Client sends `POST /api/v1/rental-agreements`.
5. Backend validates payload with `CreateRentalAgreementDto`.
6. Inside `prisma.$transaction`:
   - Verifies unit exists, is owned by landlord, and is currently `VACANT`.
   - Inserts new `RentalAgreement` record with `status: ACTIVE`.
   - Updates `Unit.status` to `OCCUPIED`.
   - If `generateCurrentMonthRent` is `true`, immediately calls `MonthlyRentsService.createForAgreement()` to generate initial invoice.
7. Transaction commits.

### APIs
- `POST /api/v1/rental-agreements`

### Data Involved
- Tables: `rental_agreements`, `units`, `monthly_rents`

### Success State
Agreement is `ACTIVE`, unit is `OCCUPIED`, and first month's invoice is generated.

### Failure States
- **HTTP 409**: Unit is already occupied (`ErrorCode.UNIT_ALREADY_OCCUPIED`).
- **HTTP 409**: Tenant already has an active lease (`ErrorCode.TENANT_ACTIVE_AGREEMENT_EXISTS`).

### Evidence
- Frontend: `apps/web/src/components/agreements/agreement-form-dialog.tsx`
- Backend: `apps/api/src/rental-agreements/rental-agreements.service.ts` (lines 40-140)

---

## Journey 7: Bulk Monthly Rent Billing Generation

### Actor
Authenticated Landlord

### Entry Point
Frontend URL: `/rents` $\to$ `GenerateRentDialog`

### Preconditions
- One or more `ACTIVE` rental agreements exist under the landlord's properties.

### Flow
1. Landlord opens "ভাড়া তৈরি করুন" (Generate Rent) modal and picks Target Year (e.g. 2026) and Month (e.g. October).
2. Client submits `POST /api/v1/monthly-rents/generate { year: 2026, month: 10, propertyId?: ... }`.
3. Backend finds all `ACTIVE` rental agreements belonging to the landlord.
4. For each agreement:
   - Checks if `monthly_rents` record already exists for `[agreementId, year, month]`.
   - If already exists, increments `skippedCount`.
   - If not, calculates due date clamped to valid days for Dhaka timezone via `DateUtil.calculateDueDate()`.
   - Calculates total via `DecimalUtil.calculateRentTotal(rent, serviceFee, parkingFee, extraCharge)`.
   - Inserts `MonthlyRent` with `status: PENDING`, `paidAmount: 0`, and `remainingAmount: totalAmount`.
5. Backend records an `AuditLog` entry (`action: RENT_GENERATED`).
6. UI displays report modal: "Generated: X bills, Skipped: Y bills".

### APIs
- `POST /api/v1/monthly-rents/generate`

### Data Involved
- Tables: `monthly_rents`, `rental_agreements`, `audit_logs`

### Success State
New invoice records generated idempotently without duplicate billing.

### Correcting a mistaken invoice
1. Open Rents and select the invoice's month and year.
2. Choose Delete on an unpaid invoice with no payment history, then confirm the tenant, period and amount.
3. The invoice disappears from the active ledger and its outstanding balance and pending reminders are removed from active workflows. The Cancelled status filter displays the audit history.
4. Any recorded payment, including a partial or reversed payment, prevents deletion. Billing generation skips cancelled invoices for the same agreement and month.

### Evidence
- Frontend: `apps/web/src/components/rents/generate-rent-dialog.tsx`
- Backend: `apps/api/src/monthly-rents/monthly-rents.service.ts` (lines 24-180)

---

## Journey 8: Payment Collection & WhatsApp Receipt Dispatch

### Actor
Authenticated Landlord

### Entry Point
Frontend URL: `/rents` or `/payments` $\to$ "ভাড়া সংগ্রহ করুন" (Collect Rent) Modal

### Preconditions
- Monthly Rent record exists with `remainingAmount > 0` and `status !== CANCELLED`.

### Flow
1. Landlord opens Collect Rent dialog for a tenant's invoice.
2. Landlord enters Payment Amount, Method (`CASH`, `BKASH`, `BANK`, etc.), Transaction ID, and Note.
3. Client submits `POST /api/v1/payments`.
4. Backend executes `payments.service.ts` inside `prisma.$transaction`:
   - Validates payment amount does not exceed `monthlyRent.remainingAmount`.
   - Inserts `Payment` record with `status: COMPLETED`.
   - Deducts amount from `remainingAmount` and adds to `paidAmount`.
   - If `remainingAmount == 0`, updates rent status to `PAID` and sets `paidDate: now()`. Otherwise sets status to `PARTIAL`.
   - If landlord has an active signature (`users.signatureFileId`), snapshots it to `Payment.ownerSignatureSnapshotId`.
   - Inserts `AuditLog` (`action: PAYMENT_CREATED`).
5. Backend returns completed Payment record.
6. Frontend displays success modal with a **"WhatsApp-এ রশিদ পাঠান"** (Send Receipt on WhatsApp) button.
7. Clicking the button invokes `generateWhatsAppReceiptMessage()` (`apps/web/src/lib/whatsapp-receipt.ts`), opening `https://wa.me/{phone}?text={encodedReceipt}` with a formatted Bengali receipt.

### APIs
- `POST /api/v1/payments`
- `GET /api/v1/payments/:id`

### Data Involved
- Tables: `payments`, `monthly_rents`, `audit_logs`

### Success State
Payment ledger updated, invoice balance reduced, and WhatsApp receipt message ready for dispatch.

### Failure States
- **HTTP 400**: Amount exceeds remaining balance (`ErrorCode.PAYMENT_AMOUNT_EXCEEDS_REMAINING`).
- **HTTP 400**: Rent invoice is already fully paid.

### Evidence
- Frontend: `apps/web/src/lib/whatsapp-receipt.ts`
- Backend: `apps/api/src/payments/payments.service.ts` (lines 35-130)

---

## Journey 9: Payment Reversal (Audit Recovery)

### Actor
Authenticated Landlord

### Entry Point
Frontend URL: `/payments` $\to$ Payment Row Actions $\to$ "বাতিল / রিভার্স করুন" (Reverse)

### Preconditions
- Payment record exists with `status === COMPLETED`.

### Flow
1. Landlord selects a payment record entered by mistake and inputs a reversal reason.
2. Client sends `POST /api/v1/payments/:id/reverse { reason }`.
3. Backend runs `payments.service.ts` in `prisma.$transaction`:
   - Verifies payment ownership and checks `payment.status !== REVERSED`.
   - Updates `payment.status` to `REVERSED`.
   - Re-adds payment amount to `monthlyRent.remainingAmount` and subtracts from `paidAmount`.
   - Recalculates rent status (`PARTIAL` or `PENDING` / `OVERDUE`).
   - Inserts `AuditLog` entry (`action: PAYMENT_REVERSED`).
4. Transaction commits.

### APIs
- `POST /api/v1/payments/:id/reverse`

### Data Involved
- Tables: `payments`, `monthly_rents`, `audit_logs`

### Success State
Payment marked `REVERSED`, invoice balance restored, audit trail preserved.

### Evidence
- Backend: `apps/api/src/payments/payments.service.ts` (lines 140-230)

---

## Journey 10: Financial Reporting & CSV Statement Export

### Actor
Authenticated Landlord

### Entry Point
Frontend URL: `/reports`

### Preconditions
- User is authenticated.

### Flow
1. Landlord navigates to `/reports` and selects Year and Month.
2. Client calls `GET /api/v1/reports/monthly?year=2026&month=10`.
3. Backend calculates:
   - Total expected rent revenue.
   - Total rent collected (`Payment` records in date range with `status: COMPLETED`).
   - Total outstanding arrears.
   - Total expenses grouped by category (`expenses` table).
   - Net profit / cash flow (`Collected - Expenses`).
4. Landlord clicks "Download CSV" $\to$ browser issues `GET /api/v1/reports/monthly/export?format=csv`.
5. Backend streams formatted CSV using `csv-stringify` with `Content-Type: text/csv`.

### APIs
- `GET /api/v1/reports/monthly`
- `GET /api/v1/reports/monthly/export`
- `GET /api/v1/reports/properties/:propertyId/financial`

### Data Involved
- Tables: `monthly_rents`, `payments`, `expenses`, `properties`

### Success State
Aggregated financial statement displayed on dashboard and downloaded as CSV.

### Evidence
- Frontend: `apps/web/src/app/(dashboard)/reports/page.tsx`
- Backend: `apps/api/src/reports/reports.service.ts`

## Ready to Share on WhatsApp

Open **Ready to Share** in the sidebar and choose **Monthly Rents** or **Payment receipts**. The queue reads the saved ledger, so manually generated and scheduled invoices, as well as recorded payments, appear when the queue loads. Previously saved items are also available. Cancelled invoices and reversed payments are excluded.

Select a draft, review the recipient and amounts, and choose Bangla or English. In **WhatsApp Text**, **Open WhatsApp chat** opens the tenant’s chat with the prepared text when a valid phone number is available. In **Template**, **Share image via WhatsApp** shares the rendered PNG through the device’s share menu. If file sharing is unavailable, BariVara downloads the PNG and shows a link to the tenant’s chat so you can attach it there. Send from WhatsApp, then optionally mark the item as shared in BariVara. That mark is stored per account in the current browser and is a manual record of sharing.

For a **General notice**, choose a property to see its current tenants’ saved numbers, ordered by flat. Each number appears once, with its associated flats listed together. All recipients start selected. Click any flat to toggle it, or use **Select all recipients** to clear or restore the whole list. In **WhatsApp Text**, choose **Open all chats in WhatsApp Web** to open the selected chats with the draft filled in. If the browser blocks more tabs, choose **Open next chat** to continue from the first unopened chat. Review and send each message in WhatsApp Web. In **Notice Template**, choose **Download notice image**, then open all selected chats or open them one at a time. Attach and send the PNG in each chat. **Share image via WhatsApp** also opens the device share menu when file sharing is available.

### Bilingual documents and caretaker contacts

In Settings → Edit profile, save an optional caretaker name and Bangladesh mobile number. Clear both fields and save to remove the contact. The owner profile endpoint accepts optional caretakerName and caretakerPhone. Omitted fields stay unchanged and null clears a field. Documents use current contact details, including when reprinting a past receipt.

In Ready to Share, choose a monthly rent, payment receipt or general notice. The document and WhatsApp draft follow the app language. Use the preview language selector to choose another language for both. Changing the app language resets that choice. Preview, print, PDF, and image exports use the same language. General notice preset fields follow the selected language until edited. Review custom text in the chosen language. Receipts show the individual payment and current balance. Rent notices highlight the outstanding amount. No tenant signature is required.

On desktop, the preview stays beside the composer or draft list as you scroll. On smaller screens, the preview follows the form or list. Use Print or PDF for a single A4 page. PDFs embed the rendered image to preserve Bangla shaping. Long notices scale down, so review readability before sending. Confirm the recipient and send from WhatsApp.
