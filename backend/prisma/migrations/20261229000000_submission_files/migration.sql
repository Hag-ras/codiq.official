-- Several files per submission: [{ key, name, size }]. fileKey and fileName stay as the first one, for the mobile app.
ALTER TABLE "Submission" ADD COLUMN "files" JSONB NOT NULL DEFAULT '[]';
