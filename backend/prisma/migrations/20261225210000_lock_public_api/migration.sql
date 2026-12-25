-- Supabase opens every table in this schema to its public API unless row level security is on. These tables were created by
-- later migrations and missed it. No policies are needed: the API server owns the tables, so it is not affected.
-- Every new table needs the same line in its own migration.
ALTER TABLE "Certificate" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Exam" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ExamAssignment" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ExamAttempt" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ExamQuestion" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ExamViolation" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Lead" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "LiveAttendance" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "NotificationLog" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PackageGroup" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SessionRating" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SessionRecording" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SiteEvent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "WebhookEvent" ENABLE ROW LEVEL SECURITY;
-- Prisma's own table: missing in the temporary database that "migrate dev" uses
ALTER TABLE IF EXISTS "_prisma_migrations" ENABLE ROW LEVEL SECURITY;
