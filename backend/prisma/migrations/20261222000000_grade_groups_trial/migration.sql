-- CreateEnum
CREATE TYPE "Grade" AS ENUM ('SEC_1', 'SEC_2');

-- AlterTable
ALTER TABLE "User" ADD COLUMN "grade" "Grade";

-- CreateTable
CREATE TABLE "PackageGroup" (
    "id" TEXT NOT NULL,
    "packageId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PackageGroup_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PackageGroup_packageId_name_key" ON "PackageGroup"("packageId", "name");
ALTER TABLE "PackageGroup" ADD CONSTRAINT "PackageGroup_packageId_fkey" FOREIGN KEY ("packageId") REFERENCES "Package"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterTable
ALTER TABLE "Session" ADD COLUMN "groupId" TEXT;
ALTER TABLE "Enrollment" ADD COLUMN "groupId" TEXT;
ALTER TABLE "Session" ADD CONSTRAINT "Session_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "PackageGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Enrollment" ADD CONSTRAINT "Enrollment_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "PackageGroup"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Order is now unique per package AND group
DROP INDEX "Session_packageId_order_key";
CREATE UNIQUE INDEX "Session_packageId_groupId_order_key" ON "Session"("packageId", "groupId", "order");
CREATE INDEX "Session_packageId_groupId_idx" ON "Session"("packageId", "groupId");
