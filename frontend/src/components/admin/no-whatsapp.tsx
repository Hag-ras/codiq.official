'use client';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { waNumber } from '@/lib/whatsapp';
import { Badge } from '@/components/ui';

type Marked = { ids: string[]; numbers: string[] };

/** Who asked us not to message them on WhatsApp. It follows the person and their number, so a lead who also has an account is covered in both lists. */
export function useNoWhatsApp() {
  const qc = useQueryClient();
  const { data, error } = useQuery({ queryKey: ['no-whatsapp'], queryFn: () => api<Marked>('/admin/leads/no-whatsapp'), staleTime: 0 });
  return {
    loaded: !!data,
    error,
    has: (id: string, phone: string | null) => !!data && (data.ids.includes(id) || (!!phone && data.numbers.includes(waNumber(phone)))),
    set: async (id: string, on: boolean) => {
      await api('/admin/leads/no-whatsapp', { method: 'POST', json: { id, on } });
      await Promise.all([qc.invalidateQueries({ queryKey: ['no-whatsapp'] }), qc.invalidateQueries({ queryKey: ['wa-contacts'] })]);
    },
  };
}

/** The last cell of a row: the WhatsApp button and the mark, or only the mark when they asked us to stop. */
export function WhatsAppCell({ id, name, phone, href, marks }: { id: string; name: string; phone: string | null; href: string | null; marks: ReturnType<typeof useNoWhatsApp> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Until we know who asked us to stop, no button: better none than one that should not be there
  if (!marks.loaded) return null;
  const off = marks.has(id, phone);
  if (!off && !href) return null;
  const change = async () => {
    if (off && !confirm(`Allow WhatsApp messages to ${name} again? This also applies to anyone else with the same number. Do it only if they said it's fine.`)) return;
    setBusy(true); setError('');
    try { await marks.set(id, !off); } catch (e) { setError((e as Error).message); }
    setBusy(false);
  };
  return (
    <div className="flex flex-col items-start gap-1">
      {off ? <Badge>No WhatsApp</Badge> : <a href={href!} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center rounded-lg bg-ink px-3 text-sm font-semibold text-paper">WhatsApp</a>}
      <button type="button" disabled={busy} onClick={() => void change()} aria-label={off ? `Allow WhatsApp messages to ${name} again` : `Don't message ${name} on WhatsApp`} className="min-h-8 whitespace-nowrap text-sm text-muted underline hover:text-ink disabled:opacity-50">{busy ? 'Saving…' : off ? 'Allow again' : "Don't message"}</button>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </div>
  );
}
