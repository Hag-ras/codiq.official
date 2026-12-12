export type AttemptSummary = {
  startedAt: string; deadlineAt: string; submittedAt: string | null; submitReason: 'STUDENT' | 'TIME' | 'VIOLATIONS' | null; violationCount: number;
  mcqScore: number | null; writtenScore: number | null; totalScore: number | null; maxScore: number | null;
};
export type StudentExam = {
  id: string; title: string; subject: string; durationMin: number; maxViolations: number; opensAt: string | null; closesAt: string | null;
  answersReleased: boolean; questions: number; marks: number; attempt: AttemptSummary | null;
};
export type ExamHistory = { id: string; title: string; subject: string; published: boolean; assignedAt: string; attempt: AttemptSummary | null };
export type ReviewQuestion = { id: string; kind: 'MCQ' | 'WRITTEN'; text: string; marks: number; answer: string | null; correct: string; score: number; note: string; manual: boolean };

export const EVENT_LABEL: Record<string, string> = {
  TAB_HIDDEN: 'Left the tab or app', FOCUS_LOST: 'Window lost focus', FULLSCREEN_EXIT: 'Left full screen', SCREENSHOT_KEY: 'Screenshot shortcut',
  COPY: 'Tried to copy', CUT: 'Tried to cut', PASTE: 'Tried to paste', RIGHT_CLICK: 'Right click or long press', PRINT: 'Tried to print',
  REOPENED: 'Opened in another tab or device', RELOADED: 'Page reloaded', NO_FULLSCREEN: 'Device has no full screen', CONNECTION_GAP: 'No contact for over 90 seconds',
};
export const END_LABEL = { STUDENT: 'Submitted by the student', TIME: 'Time ran out', VIOLATIONS: 'Auto-submitted: too many violations' } as const;
