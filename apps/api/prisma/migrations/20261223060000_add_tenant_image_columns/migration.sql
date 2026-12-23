-- Bring databases created from migration history in line with the current tenant model.
ALTER TABLE "tenants"
    ADD COLUMN IF NOT EXISTS "profilePictureId" TEXT,
    ADD COLUMN IF NOT EXISTS "nidFrontImageId" TEXT,
    ADD COLUMN IF NOT EXISTS "nidBackImageId" TEXT;

-- Preserve existing NID references when upgrading databases with the legacy column.
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = 'tenants'
          AND column_name = 'nidImageId'
    ) THEN
        UPDATE "tenants"
        SET "nidFrontImageId" = "nidImageId"
        WHERE "nidFrontImageId" IS NULL AND "nidImageId" IS NOT NULL;
    END IF;
END $$;

-- Existing media must use a category understood by the current Prisma client.
UPDATE "media" SET "category" = 'TENANT_FRONT_NID'
WHERE "category"::text = 'TENANT_NID';
