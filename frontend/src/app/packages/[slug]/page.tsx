import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { SiteFooter, SiteHeader } from '@/components/site';
import { ButtonLink } from '@/components/ui';
import { publicApi } from '@/lib/server-api';
import { getT } from '@/lib/i18n-server';
import { egp } from '@/lib/format';
import { TRACK_LABEL, type Package } from '@/lib/types';

type Detail = Package & { sessions: NonNullable<Package['sessions']> };

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const p = await publicApi<Detail>(`/packages/${slug}`).catch(() => null);
  return p ? { title: `${p.name} | Codiq`, description: p.description, alternates: { canonical: `/packages/${p.slug}` } } : {};
}

const Lock = () => (
  <svg viewBox="0 0 24 24" className="size-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>
);
const Play = () => (
  <svg viewBox="0 0 24 24" className="size-5 shrink-0" fill="currentColor" aria-hidden><path d="M8 5v14l11-7z" /></svg>
);

/** A package's own page: what is inside, the first session free to try, everything else locked until enrolment. */
export default async function PackagePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const t = await getT();
  const p = await publicApi<Detail>(`/packages/${slug}`).catch(() => null);
  if (!p) notFound();
  const trial = p.trialSessionId ?? null;

  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-4xl px-5 pt-12 pb-16">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {p.thumbnail && <img src={p.thumbnail} alt="" className="mb-6 aspect-video w-full rounded-2xl object-cover" />}
        <p className="text-sm font-semibold text-muted">{t(TRACK_LABEL[p.track])}</p>
        <h1 className="mt-1 font-mono text-[clamp(30px,4.5vw,44px)] font-bold tracking-[-0.04em]">{p.name}</h1>
        <p className="mt-3 max-w-2xl text-[17px] text-[#4a4945]">{p.description}</p>

        <div className="mt-6 flex flex-wrap items-center gap-3">
          {trial && <ButtonLink href={`/dashboard/sessions/${trial}`}>{t('Try the first session free')}</ButtonLink>}
          <ButtonLink href={`/checkout/${p.id}`} variant={trial ? 'secondary' : 'primary'}>{t('Enroll')} · {egp(p.priceOneTime)}</ButtonLink>
        </div>
        {trial && <p className="mt-2 text-sm text-muted">{t('Free to watch with a Codiq account. No payment needed.')}</p>}

        <h2 className="mt-10 mb-3 font-mono text-xl font-bold">{t('Sessions')} ({p.sessions.length})</h2>
        {!p.sessions.length ? <p className="text-muted">{t('Sessions are being added.')}</p> : (
          <ol className="overflow-hidden rounded-(--radius-card) border border-line bg-white">
            {p.sessions.map((s, i) => {
              const free = s.id === trial;
              const row = (
                <>
                  <span className="w-7 shrink-0 font-mono text-muted">{s.order}</span>
                  <span className="min-w-0 flex-1 font-semibold">{s.title}</span>
                  {free ? <span className="inline-flex items-center gap-1.5 rounded-full bg-[#e1eee6] px-3 py-1 text-sm font-semibold text-[#2f6449]"><Play />{t('Free trial')}</span>
                    : <span className="inline-flex items-center gap-1.5 text-sm text-muted"><Lock />{t('Locked')}</span>}
                </>
              );
              return (
                <li key={s.id} className="border-b border-line last:border-0">
                  {free
                    ? <a href={`/dashboard/sessions/${s.id}`} className="flex min-h-14 items-center gap-3 px-4 hover:bg-paper">{row}</a>
                    : <div className={`flex min-h-14 items-center gap-3 px-4 ${i ? 'text-[#4a4945]' : ''}`}>{row}</div>}
                </li>
              );
            })}
          </ol>
        )}
      </main>
      <SiteFooter />
    </>
  );
}
