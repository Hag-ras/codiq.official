'use client';
import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, openSignedUrl } from '@/lib/api';
import { egp, fmtDate } from '@/lib/format';
import { Badge, Button, Card, Empty, Input, PageTitle, Select, cx } from '@/components/ui';
import type { Payment, PayStatus } from '@/lib/types';

const TABS: [PayStatus | '', string][] = [['', 'All'], ['AWAITING_REVIEW', 'InstaPay to review'], ['PAID', 'Paid'], ['PENDING', 'Pending'], ['FAILED', 'Failed'], ['REFUNDED', 'Refunded']];
const METHOD: Record<string, string> = { CARD: 'Card', WALLET: 'Mobile wallet', INSTALLMENTS: 'Installments', FAWRY: 'Fawry', INSTAPAY: 'InstaPay' };
const methodOf = (p: Payment) => (p.provider === 'coupon' ? 'Free (coupon)' : METHOD[p.method] ?? p.method);
const EMPTY = { status: '', q: '', coupon: '', method: '', packageId: '', billing: '', from: '', to: '' };
type Summary = { count: number; paidCount: number; paidAmount: number; discount: number; withCoupon: number; awaitingReview: number; packages: { id: string; name: string }[]; coupons: { id: string; code: string }[] };

/** The shown payments as a spreadsheet. Cells that a spreadsheet would read as a formula are quoted as text. */
function download(list: Payment[]) {
  const cell = (v: unknown) => { const s = String(v ?? ''); return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`; };
  const rows = [['Date', 'Payer', 'Email', 'Mobile', 'Student', 'Package', 'Billing', 'Method', 'Coupon', 'Discount EGP', 'Amount EGP', 'Status', 'Reference'],
    ...list.map((p) => [fmtDate(p.createdAt, true), p.payer?.name, p.payer?.email, p.payer?.phone, p.student?.name, p.package.name, p.billing === 'MONTHLY' ? 'Monthly' : 'One time', methodOf(p), p.coupon?.code, (p.discountAmount ?? 0) / 100, p.amount / 100, p.status, p.providerRef])];
  const url = URL.createObjectURL(new Blob([`﻿${rows.map((r) => r.map(cell).join(',')).join('\r\n')}`], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a'); a.href = url; a.download = `codiq-payments-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
  URL.revokeObjectURL(url);
}

export default function AdminPaymentsPage() {
  const qc = useQueryClient();
  const [f, setF] = useState(EMPTY);
  const [search, setSearch] = useState('');
  // A link can open one tab directly (?status=AWAITING_REVIEW)
  useEffect(() => { const s = new URLSearchParams(window.location.search).get('status'); if (s) setF((c) => ({ ...c, status: s })); }, []);
  useEffect(() => { const t = setTimeout(() => setF((c) => (c.q === search ? c : { ...c, q: search })), 350); return () => clearTimeout(t); }, [search]);
  const set = (k: keyof typeof EMPTY, v: string) => setF((c) => ({ ...c, [k]: v }));
  const query = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  const { data, error } = useQuery({ queryKey: ['admin-payments', query], queryFn: () => api<Payment[]>(`/payments${query ? `?${query}` : ''}`), placeholderData: keepPreviousData });
  const { data: sum } = useQuery({ queryKey: ['admin-payments', 'summary', query], queryFn: () => api<Summary>(`/payments/summary${query ? `?${query}` : ''}`), placeholderData: keepPreviousData });
  const filtered = Object.values(f).some(Boolean);
  const act = async (id: string, a: 'approve' | 'reject' | 'confirm') => {
    if (a === 'confirm' && !window.confirm('Mark this payment as paid and give the student access? Only do this after you see the money in Paymob or Fawry.')) return;
    await api(`/payments/${id}/${a}`, { method: 'PATCH' });
    qc.invalidateQueries({ queryKey: ['admin-payments'] });
  };
  const stat = (label: string, value: string, sub?: string) => (
    <Card className="p-4"><div className="text-sm text-muted">{label}</div><div className="font-mono text-2xl font-bold">{value}</div>{sub && <div className="text-xs text-muted">{sub}</div>}</Card>
  );
  const field = 'flex flex-col gap-1 text-xs font-semibold text-muted';

  return (
    <>
      <PageTitle title="Payments" sub="Card, wallet, installment and Fawry payments confirm automatically. InstaPay needs a manual check. You can also confirm a pending payment by hand once you see the money in Paymob or Fawry." />
      <div className="mb-4 flex flex-wrap gap-2">
        {TABS.map(([s, label]) => (
          <button key={label} aria-pressed={f.status === s} onClick={() => set('status', s)} className={cx('min-h-10 rounded-full border px-4 text-sm font-semibold', f.status === s ? 'border-ink bg-ink text-paper' : 'border-line bg-white')}>
            {label}{s === 'AWAITING_REVIEW' && sum?.awaitingReview ? ` (${sum.awaitingReview})` : ''}
          </button>
        ))}
      </div>

      <Card className="mb-4 grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <label className={cx(field, 'sm:col-span-2')}>Search<Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name, email, mobile, reference or coupon code" /></label>
        <label className={field}>Coupon
          <Select value={f.coupon} onChange={(e) => set('coupon', e.target.value)}>
            <option value="">With or without</option><option value="any">Used a coupon</option><option value="none">No coupon</option>
            {sum?.coupons.map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}
          </Select>
        </label>
        <label className={field}>Course
          <Select value={f.packageId} onChange={(e) => set('packageId', e.target.value)}>
            <option value="">All courses</option>{sum?.packages.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        </label>
        <label className={field}>Method
          <Select value={f.method} onChange={(e) => set('method', e.target.value)}>
            <option value="">All methods</option>{Object.entries(METHOD).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        </label>
        <label className={field}>Billing
          <Select value={f.billing} onChange={(e) => set('billing', e.target.value)}>
            <option value="">One time and monthly</option><option value="ONE_TIME">One time</option><option value="MONTHLY">Monthly</option>
          </Select>
        </label>
        <label className={field}>From<Input type="date" value={f.from} max={f.to || undefined} onChange={(e) => set('from', e.target.value)} /></label>
        <label className={field}>To<Input type="date" value={f.to} min={f.from || undefined} onChange={(e) => set('to', e.target.value)} /></label>
      </Card>

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stat('Payments found', String(sum?.count ?? '-'))}
        {stat('Money received', sum ? egp(sum.paidAmount) : '-', sum ? `${sum.paidCount} paid` : undefined)}
        {stat('Discounts given', sum ? egp(sum.discount) : '-', 'on paid payments')}
        {stat('Used a coupon', String(sum?.withCoupon ?? '-'))}
      </div>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted">{data && data.length === 500 ? 'Showing the newest 500. Narrow the filters to see older ones.' : ''}</p>
        <div className="flex gap-2">
          {filtered && <Button variant="ghost" onClick={() => { setF(EMPTY); setSearch(''); }}>Clear filters</Button>}
          <Button variant="secondary" disabled={!data?.length} onClick={() => download(data!)}>Download CSV</Button>
        </div>
      </div>

      {error ? <Empty>{(error as Error).message}</Empty> : !data ? <Empty>Loading…</Empty> : !data.length ? <Empty>{filtered ? 'No payments match these filters.' : 'No payments yet.'}</Empty> : (
        <div className="overflow-x-auto rounded-xl border border-line bg-white">
          <table className="w-full min-w-[920px] text-left text-[15px]">
            <thead className="border-b border-line text-sm text-muted"><tr>{['Date', 'Payer', 'Course', 'Method', 'Coupon', 'Amount', 'Status', ''].map((h) => <th key={h} className="px-4 py-3 font-semibold">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-line">
              {data.map((p) => (
                <tr key={p.id}>
                  <td className="px-4 py-3">{fmtDate(p.createdAt, true)}</td>
                  <td className="px-4 py-3">{p.payer?.name}<div className="text-sm text-muted">{p.payer?.email}</div>{p.payer?.phone && <div dir="ltr" className="text-sm text-muted">{p.payer.phone}</div>}</td>
                  <td className="px-4 py-3">{p.package.name}<div className="text-sm text-muted">{p.billing === 'MONTHLY' ? 'Monthly' : 'One time'}{p.student && p.student.name !== p.payer?.name ? ` · for ${p.student.name}` : ''}</div></td>
                  <td className="px-4 py-3">{methodOf(p)}{p.providerRef ? <div className="font-mono text-xs text-muted">{p.providerRef}</div> : null}</td>
                  <td className="px-4 py-3">
                    {p.coupon ? <><button title="Show only this coupon" onClick={() => set('coupon', sum?.coupons.find((c) => c.code === p.coupon!.code)?.id ?? 'any')} className="rounded-md bg-[#e1eee6] px-2 py-0.5 font-mono text-sm font-bold text-[#2f6449]">{p.coupon.code}</button><div className="mt-1 text-xs text-muted">−{egp(p.discountAmount ?? 0)}</div></>
                      : <span className="text-sm text-muted">No coupon</span>}
                  </td>
                  <td className="px-4 py-3 font-mono">{egp(p.amount)}{p.discountAmount ? <div className="text-xs text-muted line-through">{egp(p.amount + p.discountAmount)}</div> : null}</td>
                  <td className="px-4 py-3"><Badge tone={p.status === 'PAID' ? 'good' : p.status === 'FAILED' ? 'bad' : 'warn'}>{p.status.replace('_', ' ').toLowerCase()}</Badge></td>
                  <td className="px-4 py-3">
                    {p.status === 'AWAITING_REVIEW' && (
                      <div className="flex justify-end gap-2">
                        <Button variant="ghost" onClick={() => openSignedUrl(`/payments/${p.id}/receipt`)}>Receipt</Button>
                        <Button variant="danger" onClick={() => act(p.id, 'reject')}>Reject</Button>
                        <Button onClick={() => act(p.id, 'approve')}>Approve</Button>
                      </div>
                    )}
                    {p.status === 'PENDING' && (
                      <div className="flex justify-end">
                        <Button variant="ghost" onClick={() => act(p.id, 'confirm')}>Confirm paid</Button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
