# Frontend API status and remaining gaps

The API controllers and DTOs in `apps/api/src` are the current contract. Consult `apps/web/src/lib/api.ts` for frontend service mappings.

| Feature | Status | API |
|---|---|---|
| Password recovery | Implemented | `POST /api/v1/auth/forgot-password`, `verify-password-reset-otp`, `reset-password`, `reset-password-direct` |
| File and image uploads | Implemented | `POST /api/v1/files/upload-url`, direct upload to private Supabase Storage, `POST /api/v1/files/:id/complete` |
| User profile and signature updates | Implemented | `PATCH /api/v1/users/profile`, `PATCH /api/v1/users/profile/signature` |
| Global search | Proposed | A future owner-scoped `GET /api/v1/search` endpoint could search tenants, properties and units in one request. |
| Automated reminder delivery | Proposed | The reminder service stores and updates records; scheduled delivery through SMS, WhatsApp, email or push providers needs separate implementation. |

The proposed features are future work. Preserve the existing signed-upload lifecycle and validate ownership and request DTOs for new endpoints.
