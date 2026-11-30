-- Members of a team group chat
ALTER TABLE "SupportThread" ADD COLUMN "memberIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
-- Existing groups keep everyone who could see them before: all admins and assistants
UPDATE "SupportThread" SET "memberIds" = ARRAY(SELECT id FROM "User" WHERE role IN ('ADMIN', 'ASSISTANT')) WHERE "isTeam";
-- Picture of a team group
ALTER TABLE "SupportThread" ADD COLUMN "imageKey" TEXT;
