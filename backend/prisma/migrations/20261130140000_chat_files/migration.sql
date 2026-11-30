-- Files (images and documents) in chat messages, and their automatic check
CREATE TYPE "FileCheck" AS ENUM ('PENDING', 'SAFE', 'FLAGGED', 'REVIEW', 'REMOVED');
ALTER TABLE "SupportChatMessage" ADD COLUMN "fileKey" TEXT, ADD COLUMN "fileName" TEXT, ADD COLUMN "fileType" TEXT, ADD COLUMN "fileSize" INTEGER,
  ADD COLUMN "fileCheck" "FileCheck", ADD COLUMN "fileCheckNote" TEXT, ADD COLUMN "fileCheckedAt" TIMESTAMP(3), ADD COLUMN "fileCheckedBy" TEXT;
CREATE INDEX "SupportChatMessage_fileCheck_idx" ON "SupportChatMessage"("fileCheck");
