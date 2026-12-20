import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useAsync } from '../components/admin/useAsync';
import ManagementShell, { AsyncState, Badge, when } from '../components/admin/ManagementShell';
import { Avatar, Pagination } from '../components/admin/ui';
import { IconArrowRight } from '../components/icons';
import { FinanceTabs, StatusBadge, TXN_TYPE_LABEL, inr } from '../components/admin/FinanceShared';

const SEL = 'admin-input !py-2.5';
const STATUSES = ['pending', 'initiated', 'processing', 'verified', 'failed', 'reversed'];
const BLANK = { q: '', status: '', gateway: '', from: '', to: '', sort: 'createdAt', order: 'desc' };
const Person = ({ p, to }) => (p?.name ? <div className="flex items-center gap-2"><Avatar src={p.picture} name={p.name} size={26} />{to ? <Link to={to}>{p.name}</Link> : p.name}</div> : <span className="text-muted">—</span>);

/** Every transaction the payment code recorded. `?view=refunds` is the Refunds section: the same records, filtered to refund transactions. */
export default function TransactionsPage() {
  const [sp] = useSearchParams();
  const refunds = sp.get('view') === 'refunds';
  const [f, setF] = useState(BLANK);
  const [type, setType] = useState('');
  const [page, setPage] = useState(1);
  const set = (k) => (e) => { setF((x) => ({ ...x, [k]: e.target.value })); setPage(1); };
  const dateBad = f.from && f.to && f.from > f.to;
  const dirty = Object.entries(f).some(([k, v]) => v && !['sort', 'order'].includes(k)) || (!refunds && type);
  const activeType = refunds ? 'refund' : type;
  const list = useAsync(() => (dateBad ? Promise.resolve({ data: [], meta: null })
    : api.listTransactions({ ...f, q: f.q.trim(), type: activeType, page })), [f, activeType, page]);
  const rows = list.data?.data ?? [];

  return (
    <ManagementShell title={refunds ? 'Refunds' : 'Transactions'}
      subtitle={refunds ? 'Money returned to brands, with the original payment and the status the gateway confirmed.' : 'Every payment, release, refund and withdrawal, with its gateway reference and status.'}>
      <FinanceTabs />
      <section className="admin-surface p-4 sm:p-5 mb-5" aria-label="Search and filters">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="sm:col-span-2"><label className="admin-label" htmlFor="t-q">Search</label>
            <input id="t-q" className={SEL} placeholder="Transaction ID, gateway reference, brand or creator" value={f.q} onChange={set('q')} /></div>
          {!refunds && <div><label className="admin-label" htmlFor="t-type">Type</label>
            <select id="t-type" className={SEL} value={type} onChange={(e) => { setType(e.target.value); setPage(1); }}>
              <option value="">All types</option>{Object.entries(TXN_TYPE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>}
          <div><label className="admin-label" htmlFor="t-status">Status</label>
            <select id="t-status" className={SEL} value={f.status} onChange={set('status')}><option value="">Any</option>{STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}</select></div>
          <div><label className="admin-label" htmlFor="t-gw">Payment gateway</label>
            <select id="t-gw" className={SEL} value={f.gateway} onChange={set('gateway')}><option value="">Any</option><option value="cashfree">Cashfree</option><option value="mock">Mock (test)</option></select></div>
          <div><label className="admin-label" htmlFor="t-from">From</label><input id="t-from" type="date" className={SEL} value={f.from} max={f.to || undefined} onChange={set('from')} /></div>
          <div><label className="admin-label" htmlFor="t-to">To</label><input id="t-to" type="date" className={SEL} value={f.to} min={f.from || undefined} onChange={set('to')} /></div>
          <div><label className="admin-label" htmlFor="t-sort">Sort by</label>
            <div className="flex gap-2">
              <select id="t-sort" className={SEL} value={f.sort} onChange={set('sort')}><option value="createdAt">Date</option><option value="amount">Amount</option><option value="status">Status</option></select>
              <button type="button" className="admin-btn-quiet !px-3" aria-label={`Order: ${f.order === 'asc' ? 'ascending' : 'descending'}`} onClick={() => setF((x) => ({ ...x, order: x.order === 'asc' ? 'desc' : 'asc' }))}>{f.order === 'asc' ? '↑' : '↓'}</button>
            </div></div>
        </div>
        {dirty && <div className="mt-3 text-right"><button type="button" className="admin-link-cta" onClick={() => { setF(BLANK); setType(''); setPage(1); }}>Clear filters</button></div>}
        {dateBad && <p className="admin-error mt-3" role="alert">The start date must be before the end date.</p>}
      </section>

      <AsyncState state={list} empty={rows.length === 0 && (refunds ? 'No refunds found' : 'No transactions match')} emptyHint={dirty ? 'Try removing a filter.' : 'Transactions appear here as payments are made.'}>
        <div className="admin-surface overflow-x-auto">
          <table>
            <thead><tr>{['Reference', 'Type', 'Brand', 'Creator', 'Collaboration', 'Amount', 'Status', 'Gateway', 'Date', ''].map((h, i) => <th key={i} className="px-4 py-3">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-line">
              {rows.map((t) => (
                <tr key={t.id}>
                  <td className="px-4 py-3.5 min-w-[10rem]"><Link to={`/admin/finance/transactions/${t.id}`} className="font-mono text-[12.5px]">{t.reference ?? `…${t.id.slice(-8)}`}</Link></td>
                  <td className="px-4 py-3.5 whitespace-nowrap">{TXN_TYPE_LABEL[t.type] ?? t.type}{t.tranche && <span className="text-muted"> · {t.tranche}</span>}</td>
                  <td className="px-4 py-3.5"><Person p={t.brand} to={t.brand && `/admin/users/brands/${t.brand.id}`} /></td>
                  <td className="px-4 py-3.5"><Person p={t.creator} to={t.creator && `/admin/users/creators/${t.creator.id}`} /></td>
                  <td className="px-4 py-3.5">{t.deal ? <Link to={`/admin/collaborations/${t.deal.id}`}>{t.deal.title ?? 'Collaboration'}</Link> : <span className="text-muted">—</span>}</td>
                  <td className="px-4 py-3.5 admin-tnum font-semibold text-money-700 whitespace-nowrap">{inr(t.amount)}</td>
                  <td className="px-4 py-3.5"><StatusBadge status={t.status} /></td>
                  <td className="px-4 py-3.5"><Badge tone="neutral">{t.gateway ?? '—'}</Badge></td>
                  <td className="px-4 py-3.5 whitespace-nowrap">{when(t.createdAt)}</td>
                  <td className="px-4 py-3.5 text-right whitespace-nowrap"><Link to={`/admin/finance/transactions/${t.id}`} className="admin-link-cta">View <IconArrowRight className="w-3.5 h-3.5" /></Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pagination meta={list.data?.meta} page={page} onPage={setPage} noun={refunds ? 'refunds' : 'transactions'} />
      </AsyncState>
    </ManagementShell>
  );
}