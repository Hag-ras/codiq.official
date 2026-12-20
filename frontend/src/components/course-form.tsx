'use client';
import { useRef, useState } from 'react';
import { uploadFile } from '@/lib/api';
import { Button, Field, Input, Select, Textarea } from '@/components/ui';
import { TRACK_LABEL, type Package, type Track } from '@/lib/types';

export const blank = { name: '', track: 'KIDS' as Track, description: '', priceOneTime: '', priceMonthly: '', installmentsAllowed: true, thumbnail: null as string | null, thumbnailKey: undefined as string | null | undefined };
export type Values = typeof blank;
export const fromPackage = (p: Package): Values => ({
  name: p.name, track: p.track, description: p.description, priceOneTime: String(p.priceOneTime / 100),
  priceMonthly: p.priceMonthly ? String(p.priceMonthly / 100) : '', installmentsAllowed: p.installmentsAllowed,
  thumbnail: p.thumbnail ?? null, thumbnailKey: undefined,
});

/** Crops the picture to 16:9 and shrinks it, so every card looks alike and loads fast */
async function toCover(file: File): Promise<File> {
  const bmp = await createImageBitmap(file);
  const W = 1280, H = 720;
  const k = Math.max(W / bmp.width, H / bmp.height), sw = W / k, sh = H / k;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  c.getContext('2d')!.drawImage(bmp, (bmp.width - sw) / 2, (bmp.height - sh) / 2, sw, sh, 0, 0, W, H);
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.85));
  if (!blob) throw new Error('Could not read that image');
  return new File([blob], 'cover.jpg', { type: 'image/jpeg' });
}

export function CourseForm({ initial, submitLabel, onSubmit, onCancel }: { initial: Values; submitLabel: string; onSubmit: (v: Values) => Promise<void>; onCancel?: () => void }) {
  const [v, setV] = useState(initial);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const pick = useRef<HTMLInputElement>(null);
  const choose = async (f?: File) => {
    if (!f) return;
    setError('');
    if (!f.type.startsWith('image/')) return setError('Please choose an image file');
    setUploading(true);
    try {
      const cover = await toCover(f);
      const { key } = await uploadFile(cover, 'thumbnail');
      setV((cur) => ({ ...cur, thumbnailKey: key, thumbnail: URL.createObjectURL(cover) }));
    } catch (e) { setError((e as Error).message); } finally { setUploading(false); if (pick.current) pick.current.value = ''; }
  };
  const set = (k: keyof Values) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setV({ ...v, [k]: e.target.type === 'checkbox' ? (e.target as HTMLInputElement).checked : e.target.value });
  return (
    <form className="grid gap-4 sm:grid-cols-2" onSubmit={async (e) => {
      e.preventDefault(); setError(''); setBusy(true);
      try { await onSubmit(v); } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
    }}>
      <Field label="Name"><Input value={v.name} onChange={set('name')} minLength={2} required /></Field>
      <Field label="Track"><Select value={v.track} onChange={set('track')}>{(['KIDS', 'SCHOOL', 'COLLEGE'] as const).map((t) => <option key={t} value={t}>{TRACK_LABEL[t]}</option>)}</Select></Field>
      <div className="flex flex-wrap items-center gap-4 sm:col-span-2">
        <div className="grid aspect-video w-48 place-items-center overflow-hidden rounded-xl border border-line bg-paper text-sm text-muted">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {v.thumbnail ? <img src={v.thumbnail} alt="" className="size-full object-cover" /> : 'No thumbnail'}
        </div>
        <div className="flex flex-col gap-2">
          <input ref={pick} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => void choose(e.target.files?.[0])} />
          <div className="flex gap-2">
            <Button type="button" variant="secondary" disabled={uploading} onClick={() => pick.current?.click()}>{uploading ? 'Uploading…' : v.thumbnail ? 'Change picture' : 'Add thumbnail'}</Button>
            {v.thumbnail && <Button type="button" variant="ghost" disabled={uploading} onClick={() => setV({ ...v, thumbnail: null, thumbnailKey: null })}>Remove</Button>}
          </div>
          <p className="text-sm text-muted">JPEG, PNG or WebP. It is cropped to 16:9 automatically.</p>
        </div>
      </div>
      <div className="sm:col-span-2"><Field label="Description"><Textarea rows={2} value={v.description} onChange={set('description')} required /></Field></div>
      <Field label="One-time price (EGP)"><Input type="number" min={0} step="any" value={v.priceOneTime} onChange={set('priceOneTime')} required /></Field>
      <Field label="Monthly price (EGP)" hint="Leave empty for one-time only"><Input type="number" min={0} step="any" value={v.priceMonthly} onChange={set('priceMonthly')} /></Field>
      <label className="flex min-h-11 items-center gap-2 text-[15px] sm:col-span-2">
        <input type="checkbox" checked={v.installmentsAllowed} onChange={set('installmentsAllowed')} className="size-4 accent-ink" /> Allow installments (valU, Souhoola, banks)
      </label>
      {error && <p className="rounded-lg bg-[#f7e1df] px-3 py-2 text-sm text-danger sm:col-span-2">{error}</p>}
      <div className="flex gap-2 sm:col-span-2"><Button type="submit" disabled={busy || uploading}>{busy ? 'Saving…' : submitLabel}</Button>{onCancel && <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>}</div>
    </form>
  );
}

export const courseBody = (v: Values) => ({
  name: v.name, track: v.track, description: v.description, priceOneTime: Math.round(Number(v.priceOneTime) * 100),
  priceMonthly: v.priceMonthly ? Math.round(Number(v.priceMonthly) * 100) : undefined, installmentsAllowed: v.installmentsAllowed,
  ...(v.thumbnailKey !== undefined ? { thumbnailKey: v.thumbnailKey } : {}),
});

