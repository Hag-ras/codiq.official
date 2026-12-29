import type { Assignment } from '@prisma/client';

export type AssignmentFile = { key: string; name: string; size?: number };

export function assignmentFiles(a: Pick<Assignment, 'files'>): AssignmentFile[] {
  return Array.isArray(a.files) ? (a.files as unknown as AssignmentFile[]) : [];
}
