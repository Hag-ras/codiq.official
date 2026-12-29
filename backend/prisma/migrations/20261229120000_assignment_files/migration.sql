-- Files the teacher attaches to an assignment: [{ key, name, size }]
ALTER TABLE "Assignment" ADD COLUMN "files" JSONB NOT NULL DEFAULT '[]';
