import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { useAsync } from '../components/admin/useAsync';
import ManagementShell, { AsyncState, Badge, when } from '../components/admin/ManagementShell';
import { Avatar, Pagination } from '../components/admin/ui';
import { IconArrowRight } from '../components/icons';
import { FinanceTabs, StatusBadge, inr } from '../components/admin/FinanceShared';

const SEL = 'admin-input !py-2.5';
const BLANK = { q: '', status: '', method: '', from: '', to: '', sort: 'initiatedAt', order: 'desc' };

/** Creator payouts as the release code recorded them: gross, deductions, net, and the status the provider confirmed. Destinations are masked. */
export default function PayoutsPage() {
  const [f, setF] = useState(BLANK);
  const [page, setPage] = useState(1);
  const set = (k) => (e) => { setF((x) => ({ ...x, [k]: e.target.value })); setPage(1); };
  const dateBad = f.from && f.to && f.from > f.to;
  const dirty = Object.entries(f).some(([k, v]) => v && !['sort', 'order'].includes(k));
  const list = useAsync(() => (dateBad ? Promise.resolve({ data: [], meta: null }) : api.listPayouts({ ...f, q: f.q.trim(), page })), [f, page]);
  const rows = list.data?.data ?? [];
  return (
    <ManagementShell title="Creator payouts" subtitle="What each creator is owed or was paid for a release, after commission and statutory deductions.">
      <FinanceTabs />
      <section className="admin-surface p-4 sm:p-5 mb-5" aria-label="Search and filters">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="sm:col-span-2"><label className="admin-label" htmlFor="p-q">Search</label><input id="p-q" className={SEL} placeholder="Payout ID, collaboration ID, creator or provider reference" value={f.q} onChange={set('q')} /></div>
          <div><label className="admin-label" htmlFor="p-st">Status</label><select id="p-st" className={SEL} value={f.status} onChange={set('status')}><option value="">Any</option>{['pending', 'processing', 'paid', 'failed', 'reversed'].map((s) => <option key={s} value={s}>{s}</option>)}</select></div>
          <div><label className="admin-label" htmlFor="p-m">Method</label><select id="p-m" className={SEL} value={f.method} onChange={set('method')}><option value="">Any</option><option value="upi">UPI</option><option value="bank">Bank</option></select></div>
          <div><label className="admin-label" htmlFor="p-f">Requested from</label><input id="p-f" type="date" className={SEL} value={f.from} max={f.to || undefined} onChange={set('from')} /></div>
          <div><label className="admin-label" htmlFor="p-t">Requested to</label><input id="p-t" type="date" className={SEL} value={f.to} min={f.from || undefined} onChange={set('to')} /></div>
          <div><label className="admin-label" htmlFor="p-s">Sort by</label>
            <div className="flex gap-2"><select id="p-s" className={SEL} value={f.sort} onChange={set('sort')}><option value="initiatedAt">Requested</option><option value="netAmount">Net amount</option><option value="status">Status</option></select>
              <button type="button" className="admin-btn-quiet !px-3" aria-label={`Order: ${f.order === 'asc' ? 'ascending' : 'descending'}`} onClick={() => setF((x) => ({ ...x, order: x.order === 'asc' ? 'desc' : 'asc' }))}>{f.order === 'asc' ? '↑' : '↓'}</button></div></div>
        </div>
        {dirty && <div className="mt-3 text-right"><button type="button" className="admin-link-cta" onClick={() => { setF(BLANK); setPage(1); }}>Clear filters</button></div>}
        {dateBad && <p className="admin-error mt-3" role="alert">The start date must be before the end date.</p>}
      </section>
      <AsyncState state={list} empty={rows.length === 0 && 'No payouts match'} emptyHint={dirty ? 'Try removing a filter.' : 'Payouts appear here when escrow is released to creators.'}>
        <div className="admin-surface overflow-x-auto">
          <table>
            <thead><tr>{['Creator', 'Collaboration', 'Gross', 'Commission', 'TDS', 'Net payout', 'Status', 'Destination', 'Requested', 'Completed', ''].map((h, i) => <th key={i} className="px-4 py-3">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-line">
              {rows.map((p) => (
                <tr key={p.id}>
                  <td className="px-4 py-3.5"><div className="flex items-center gap-2 min-w-[8rem]"><Avatar src={p.creator.picture} name={p.creator.name} size={28} /><Link to={`/admin/users/creators/${p.creator.id}`}>{p.creator.name ?? 'Unnamed'}</Link></div></td>
                  <td className="px-4 py-3.5"><Link to={`/admin/collaborations/${p.deal.id}`}>{p.deal.title ?? 'Collaboration'}</Link></td>
                  <td className="px-4 py-3.5 admin-tnum whitespace-nowrap">{inr(p.gross)}</td>
                  <td className="px-4 py-3.5 admin-tnum whitespace-nowrap">{inr(p.commission)}</td>
                  <td className="px-4 py-3.5 admin-tnum whitespace-nowrap">{inr(p.tds)}</td>
                  <td className="px-4 py-3.5 admin-tnum whitespace-nowrap font-semibold text-money-700">{inr(p.net)}</td>
                  <td className="px-4 py-3.5"><StatusBadge status={p.status} />{p.attempt > 1 && <div className="text-[11.5px] text-muted">attempt {p.attempt}</div>}</td>
                  <td className="px-4 py-3.5 whitespace-nowrap"><Badge tone="neutral">{p.method ?? '—'}</Badge> <span className="font-mono text-[12px] text-muted">{p.destination ?? ''}</span></td>
                  <td className="px-4 py-3.5 whitespace-nowrap">{p.requestedAt ? when(p.requestedAt) : '—'}</td>
                  <td className="px-4 py-3.5 whitespace-nowrap">{p.completedAt ? when(p.completedAt) : '—'}</td>
                  <td className="px-4 py-3.5 text-right whitespace-nowrap"><Link to={`/admin/finance/payouts/${p.id}`} className="admin-link-cta">View <IconArrowRight className="w-3.5 h-3.5" /></Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pagination meta={list.data?.meta} page={page} onPage={setPage} noun="payouts" />
      </AsyncState>
    </ManagementShell>
  );
}