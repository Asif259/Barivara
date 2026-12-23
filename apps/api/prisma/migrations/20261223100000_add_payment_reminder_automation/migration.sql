ALTER TABLE "users"
  ADD COLUMN "remindersEnabled" BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN "reminderOffsets" INTEGER[] NOT NULL DEFAULT ARRAY[-3,0,3]::INTEGER[],
  ADD COLUMN "reminderHour" INTEGER NOT NULL DEFAULT 9 CHECK ("reminderHour" BETWEEN 0 AND 23),
  ADD COLUMN "reminderDelivery" "ReminderChannel" NOT NULL DEFAULT 'IN_APP',
  ADD COLUMN "reminderLanguage" TEXT NOT NULL DEFAULT 'bn',
  ADD COLUMN "reminderEmailRecipients" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "reminderDraftBn" TEXT,
  ADD COLUMN "reminderDraftEn" TEXT;

ALTER TABLE "reminders"
  ADD COLUMN "automationKey" TEXT,
  ADD COLUMN "automationOwnerId" TEXT,
  ADD COLUMN "deliveryClaimedAt" TIMESTAMP(3),
  ADD COLUMN "deliveryError" TEXT,
  ADD CONSTRAINT "reminders_automationOwnerId_fkey" FOREIGN KEY ("automationOwnerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE UNIQUE INDEX "reminders_automationKey_key" ON "reminders"("automationKey");
CREATE INDEX "reminders_automationOwnerId_scheduledAt_idx" ON "reminders"("automationOwnerId", "scheduledAt");
