ALTER TABLE "User" ADD COLUMN "emailVerifiedAt" TIMESTAMP(3), ADD COLUMN "emailVerifyHash" TEXT, ADD COLUMN "emailVerifyExpires" TIMESTAMP(3);
-- Google already confirmed these addresses, and staff accounts are created by an admin
UPDATE "User" SET "emailVerifiedAt" = "createdAt" WHERE "googleId" IS NOT NULL OR "role" IN ('ADMIN', 'INSTRUCTOR', 'ASSISTANT');
