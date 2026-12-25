'use client';
import { use, useEffect, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { Button } from '@/components/ui';

const TEXT = {
  en: {
    title: 'Stop these emails?', ask: (e: string) => `${e} will no longer get news and messages from Codiq.`, keep: 'Class reminders, receipts and other account emails are not affected.', button: 'Unsubscribe', busy: 'One moment…',
    done: 'You are unsubscribed', doneSub: (e: string) => `We will not send news and messages to ${e} any more.`, badTitle: 'This link did not work', bad: 'Open the link from the bottom of the email again.', preview: 'This is only a preview. In a real email, this link lets the person unsubscribe.', retry: 'Something went wrong. Please try again.',
  },
  ar: {
    title: 'توقف الإيميلات دي؟', ask: (e: string) => `مش هنبعت أخبار ورسايل من كوديك لـ ${e} تاني.`, keep: 'تذكير الحصص والإيصالات وباقي إيميلات الحساب هتفضل توصلك عادي.', button: 'إلغاء الاشتراك', busy: 'لحظة…',
    done: 'تم إلغاء الاشتراك', doneSub: (e: string) => `مش هنبعت أخبار ورسايل لـ ${e} تاني.`, badTitle: 'الرابط ده مش شغّال', bad: 'افتح الرابط اللي في آخر الإيميل مرة تانية.', preview: 'دي معاينة بس.', retry: 'حصلت مشكلة. جرّب تاني.',
  },
};

/** Opened from the bottom of a bulk email. It asks first, because some mail apps open every link to scan it. */
export default function UnsubscribePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const [who, setWho] = useState<{ email: string; lang: 'en' | 'ar'; done: boolean } | null>(null);
  const [problem, setProblem] = useState<'' | 'bad' | 'preview' | 'retry'>(token === 'preview' ? 'preview' : '');
  const [busy, setBusy] = useState(false);
  const failed = (e: unknown) => setProblem(e instanceof ApiError && e.status === 404 ? 'bad' : 'retry');

  useEffect(() => {
    if (token !== 'preview') api<{ email: string; lang: 'en' | 'ar'; done: boolean }>(`/unsubscribe/${encodeURIComponent(token)}`).then(setWho).catch(failed);
  }, [token]);
  const stop = async () => {
    setBusy(true); setProblem('');
    try { await api(`/unsubscribe/${encodeURIComponent(token)}`, { method: 'POST' }); setWho((w) => w && { ...w, done: true }); } catch (e) { failed(e); }
    setBusy(false);
  };

  const lang = who?.lang ?? 'en';
  const t = TEXT[lang];
  const h1 = 'font-mono text-2xl font-bold tracking-[-0.03em]';
  const p = 'mt-2 text-[15px] text-[#4a4945]';
  return (
    <div lang={lang} dir={lang === 'ar' ? 'rtl' : 'ltr'}>
      {!who ? (problem ? <><h1 className={h1}>{problem === 'preview' ? t.button : t.badTitle}</h1><p className={p}>{t[problem]}</p></> : <p className="py-10 text-center text-muted">{t.busy}</p>)
        : who.done ? <div role="status"><h1 className={h1}>{t.done}</h1><p className={p}>{t.doneSub(who.email)}</p><p className={p}>{t.keep}</p></div>
        : <><h1 className={h1}>{t.title}</h1><p className={p}>{t.ask(who.email)}</p><p className={p}>{t.keep}</p>{problem && <p role="alert" className="mt-3 text-sm text-danger">{t[problem]}</p>}<Button className="mt-6" disabled={busy} onClick={() => void stop()}>{busy ? t.busy : t.button}</Button></>}
    </div>
  );
}
