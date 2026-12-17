import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { useAsync } from '../components/admin/useAsync';
import ManagementShell, { AsyncState, Badge, when } from '../components/admin/ManagementShell';
import { Avatar, Pagination, Tabs } from '../components/admin/ui';
import StatCard from '../components/admin/StatCard';
import { IconArrowRight } from '../components/icons';
import { VERIF_TONE } from './CreatorsPage';

const SEL = 'admin-input !py-2.5';
export const KIND_LABEL = { business: 'Business registration', gst: 'GST', website: 'Website ownership', social: 'Social presence', email: 'Work email' };
// Each tab is a preset of the real filters, not a separate data source.
const VIEWS = {
  'All requests': {}, 'Creator verification': { type: 'creator' }, 'Brand verification': { type: 'brand' },
  'Pending review': { status: 'pending' }, Approved: { status: 'approved' }, Rejected: { status: 'rejected' },
};
const BLANK = { q: '', kind: '', from: '', to: '', sort: 'submitted', order: 'desc' };

/** The review queue: real totals, a view per tab, search, filters and a server-paged table. */
export default function VerificationsPage() {
  const [view, setView] = useState('Pending review');
  const [f, setF] = useState(BLANK);
  const [page, setPage] = useState(1);
  const set = (k) => (e) => { setF((x) => ({ ...x, [k]: e.target.value })); setPage(1); };
  const dateBad = f.from && f.to && f.from > f.to;
  const dirty = Object.entries(f).some(([k, v]) => v && !['sort', 'order'].includes(k));

  const summary = useAsync(() => api.verificationSummary(), []);
  const s = summary.data;
  const list = useAsync(() => (dateBad ? Promise.resolve({ data: [], meta: null })
    : api.listVerifications({ ...VIEWS[view], ...f, q: f.q.trim(), page })), [view, f, page]);
  const rows = list.data?.data ?? [];

  return (
    <ManagementShell title="Verification & Approval" subtitle="Review what creators and brands have submitted, then approve or reject it.">
      <div className="grid gap-3 grid-cols-2 xl:grid-cols-5 mb-6">
        <StatCard loading={summary.loading && !s} stat={{ label: 'Total requests', value: s?.total }} />
        <StatCard loading={summary.loading && !s} stat={{ label: 'Pending review', value: s?.pending, tone: s?.pending ? 'attention' : undefined }} />
        <StatCard loading={summary.loading && !s} stat={{ label: 'Approved', value: s?.approved }} />
        <StatCard loading={summary.loading && !s} stat={{ label: 'Rejected', value: s?.rejected }} />
        <StatCard loading={summary.loading && !s} stat={{ label: 'Submitted, last 7 days', value: s?.submittedLast7Days }} />
      </div>
      {summary.error && <p className="admin-error mb-4" role="alert">Summary unavailable: {summary.error.message}</p>}

      <Tabs tabs={Object.keys(VIEWS)} active={view} onChange={(v) => { setView(v); setPage(1); }} label="Request views" />

      <section className="admin-surface p-4 sm:p-5 mb-5" aria-label="Search and filters">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="sm:col-span-2">
            <label className="admin-label" htmlFor="v-q">Search</label>
            <input id="v-q" className={SEL} placeholder="Name, email, phone or request ID" value={f.q} onChange={set('q')} />
          </div>
          <div>
            <label className="admin-label" htmlFor="v-kind">What is being verified</label>
            <select id="v-kind" className={SEL} value={f.kind} onChange={set('kind')}>
              <option value="">Any</option>{Object.entries(KIND_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </div>
          <div>
            <label className="admin-label" htmlFor="v-sort">Sort by</label>
            <div className="flex gap-2">
              <select id="v-sort" className={SEL} value={f.sort} onChange={set('sort')}>
                <option value="submitted">Submitted</option><option value="updated">Last updated</option><option value="status">Status</option>
              </select>
              <button type="button" className="admin-btn-quiet !px-3" aria-label={`Order: ${f.order === 'asc' ? 'oldest first' : 'newest first'}`}
                onClick={() => setF((x) => ({ ...x, order: x.order === 'asc' ? 'desc' : 'asc' }))}>{f.order === 'asc' ? '↑' : '↓'}</button>
            </div>
          </div>
          <div>
            <label className="admin-label" htmlFor="v-from">Submitted from</label>
            <input id="v-from" type="date" className={SEL} value={f.from} max={f.to || undefined} onChange={set('from')} />
          </div>
          <div>
            <label className="admin-label" htmlFor="v-to">Submitted to</label>
            <input id="v-to" type="date" className={SEL} value={f.to} min={f.from || undefined} onChange={set('to')} />
          </div>
        </div>
        {dirty && <div className="mt-3 text-right"><button type="button" className="admin-link-cta" onClick={() => { setF(BLANK); setPage(1); }}>Clear filters</button></div>}
        {dateBad && <p className="admin-error mt-3" role="alert">The start date must be before the end date.</p>}
      </section>

      <AsyncState state={list} empty={rows.length === 0 && 'No requests here'}
        emptyHint={view === 'Pending review' && !dirty ? 'Nothing is waiting for review.' : 'Try another view or remove a filter.'}>
        <div className="admin-surface overflow-x-auto">
          <table>
            <thead><tr>{['Applicant', 'Type', 'Verifying', 'Status', 'Documents', 'Submitted', 'Last updated', ''].map((h, i) => <th key={i} className="px-4 py-3">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-line">
              {rows.map((v) => (
                <tr key={v.id}>
                  <td className="px-4 py-3.5">
                    <div className="flex items-center gap-3 min-w-[13rem]">
                      <Avatar src={v.picture} name={v.name} square={v.type === 'brand'} size={40} />
                      <div className="min-w-0">
                        <Link to={`/admin/verifications/${v.id}`}>{v.name ?? 'Unnamed'}</Link>
                        <div className="text-[12px] text-muted truncate max-w-[16rem]">{v.email ?? v.phone ?? '—'}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3.5"><Badge tone={v.type === 'brand' ? 'brand' : 'neutral'}>{v.type}</Badge></td>
                  <td className="px-4 py-3.5">{KIND_LABEL[v.kind] ?? v.kind}</td>
                  <td className="px-4 py-3.5"><Badge tone={VERIF_TONE[v.status]}>{v.status}</Badge></td>
                  <td className="px-4 py-3.5 admin-tnum">{v.documentCount || '—'}</td>
                  <td className="px-4 py-3.5 whitespace-nowrap">{when(v.submittedAt)}</td>
                  <td className="px-4 py-3.5 whitespace-nowrap">{when(v.updatedAt)}</td>
                  <td className="px-4 py-3.5 text-right whitespace-nowrap">
                    <Link to={`/admin/verifications/${v.id}`} className="admin-link-cta">{v.status === 'pending' ? 'Review' : 'View'} <IconArrowRight className="w-3.5 h-3.5" /></Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pagination meta={list.data?.meta} page={page} onPage={setPage} noun="requests" />
      </AsyncState>
    </ManagementShell>
  );
}