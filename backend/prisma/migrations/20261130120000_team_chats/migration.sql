-- Team group chats live in the support thread table
ALTER TABLE "SupportThread" ADD COLUMN "isTeam" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "SupportThread" ADD COLUMN "title" TEXT;
