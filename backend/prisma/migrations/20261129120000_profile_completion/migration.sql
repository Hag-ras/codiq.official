-- People who signed up before this step existed already gave their details: treat them as complete.
ALTER TABLE "User" ADD COLUMN "profileCompletedAt" TIMESTAMP(3);
UPDATE "User" SET "profileCompletedAt" = "createdAt";
