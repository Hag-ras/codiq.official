'use client';
import type { ReactNode } from 'react';
import { cx } from './ui';
import { useT } from './i18n-provider';
import type { ReviewQuestion } from '@/lib/exams';

/** Each answer in green (full marks), red (zero) or amber (part marks), with a note giving the correct answer and the mark. */
export function ExamReview({ questions, action }: { questions: ReviewQuestion[]; action?: (q: ReviewQuestion) => ReactNode }) {
  const t = useT();
  return (
    <ol className="flex flex-col gap-3">
      {questions.map((q, i) => {
        const tone = q.score === q.marks ? 'border-[#3d7a5a] bg-[#e1eee6]' : q.score === 0 ? 'border-[#b3403a] bg-[#f7e1df]' : 'border-[#b8860b] bg-[#f6ecd6]';
        return (
          <li key={q.id} className="rounded-(--radius-card) border border-line bg-white p-4">
            <p dir="auto" className="font-semibold">{i + 1}. {q.text}</p>
            <div dir="auto" data-mark={q.score === q.marks ? 'right' : q.score === 0 ? 'wrong' : 'part'} className={cx('mt-2 rounded-[10px] border-s-4 px-3 py-2 text-[15px] whitespace-pre-wrap text-ink', tone)}>
              {q.answer ?? t('Not answered')}
            </div>
            <div className="mt-2 text-sm text-muted">
              <p><b className="font-mono text-ink">{q.score} / {q.marks}</b> · {q.manual ? t('Marked by your teacher') : t(q.kind === 'MCQ' ? (q.score ? 'Correct' : q.answer ? 'Wrong' : 'Not answered') : 'Marked automatically')}{q.kind === 'WRITTEN' && !q.manual ? ` (${q.note})` : ''}</p>
              {(q.kind === 'WRITTEN' || q.score !== q.marks) && <p dir="auto">{t(q.kind === 'MCQ' ? 'Correct answer' : 'Model answer')}: <span className="text-ink">{q.correct}</span></p>}
            </div>
            {action?.(q)}
          </li>
        );
      })}
    </ol>
  );
}
