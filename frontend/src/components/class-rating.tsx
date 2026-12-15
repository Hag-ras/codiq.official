'use client';
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Button, Card, Textarea, cx } from '@/components/ui';
import { useT } from '@/components/i18n-provider';

/** One to five stars and an optional comment, so teachers learn what worked and what did not. */
export function ClassRating({ sessionId }: { sessionId: string }) {
  const t = useT();
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ['rating', sessionId], queryFn: () => api<{ stars: number; comment: string | null } | null>(`/sessions/${sessionId}/rating`) });
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { if (data) { setStars(data.stars); setComment(data.comment ?? ''); } }, [data]);
  if (isLoading) return null;

  const save = async () => {
    if (!stars) return;
    setBusy(true); setError(''); setSaved(false);
    try { await api(`/sessions/${sessionId}/rating`, { method: 'PUT', json: { stars, comment } }); setSaved(true); await qc.invalidateQueries({ queryKey: ['rating', sessionId] }); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };
  const labels = [t('Not helpful'), t('Could be better'), t('Okay'), t('Good'), t('Great')];

  return (
    <Card className="mt-5 flex flex-col gap-3">
      <h2 className="font-semibold">{data ? t('Your rating for this class') : t('How was this class?')}</h2>
      <div role="radiogroup" aria-label={t('Rating')} className="flex items-center gap-1">
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" role="radio" aria-checked={stars === n} aria-label={`${n} / 5 · ${labels[n - 1]}`} onClick={() => { setStars(n); setSaved(false); }}
            className={cx('flex size-11 items-center justify-center text-[28px] leading-none transition-colors', n <= stars ? 'text-[#f5b301]' : 'text-line hover:text-[#f5b301]/60')}>★</button>
        ))}
        {stars > 0 && <span className="ms-2 text-sm text-muted">{labels[stars - 1]}</span>}
      </div>
      {stars > 0 && (
        <>
          <Textarea rows={3} maxLength={1000} value={comment} onChange={(e) => { setComment(e.target.value); setSaved(false); }} placeholder={t('What worked, and what was confusing? (optional)')} />
          {error && <p className="text-sm text-danger">{error}</p>}
          <div className="flex items-center gap-3">
            <Button onClick={save} disabled={busy}>{busy ? t('Saving…') : data ? t('Update rating') : t('Send rating')}</Button>
            {saved && <span className="text-sm text-muted">{t('Thank you!')}</span>}
          </div>
        </>
      )}
    </Card>
  );
}
