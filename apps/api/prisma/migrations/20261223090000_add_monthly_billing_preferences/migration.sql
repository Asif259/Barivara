ALTER TABLE "users"
    ADD COLUMN "autoBillingEnabled" BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN "autoBillingDay" INTEGER NOT NULL DEFAULT 1,
    ADD COLUMN "autoBillingPreviousMonth" BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN "autoBillingLastRunMonth" INTEGER,
    ADD CONSTRAINT "users_autoBillingDay_check" CHECK ("autoBillingDay" BETWEEN 1 AND 28);
