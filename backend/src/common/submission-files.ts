import type { Submission } from '@prisma/client';

export type SubmissionFile = { key: string; name: string; size?: number };

/** The files of a submission. Work handed in before several files were possible has only fileKey and fileName. */
export function submissionFiles(s: Pick<Submission, 'files' | 'fileKey' | 'fileName'>): SubmissionFile[] {
  const list = Array.isArray(s.files) ? (s.files as unknown as SubmissionFile[]) : [];
  return list.length ? list : s.fileKey ? [{ key: s.fileKey, name: s.fileName ?? 'file' }] : [];
}
