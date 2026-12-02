ALTER TABLE "SessionProgress" ADD COLUMN "views" INTEGER NOT NULL DEFAULT 0, ADD COLUMN "firstViewedAt" TIMESTAMP(3), ADD COLUMN "lastViewedAt" TIMESTAMP(3);
-- Anyone who already has watch time watched at least once. How many times was not recorded before.
UPDATE "SessionProgress" SET "views" = 1, "firstViewedAt" = "updatedAt", "lastViewedAt" = "updatedAt" WHERE "watchedSeconds" > 0;
