import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useAsync } from '../components/admin/useAsync';
import ManagementShell, { AsyncState, Badge, when } from '../components/admin/ManagementShell';
import { Avatar, Pagination } from '../components/admin/ui';
import StatCard from '../components/admin/StatCard';
import { IconArrowRight } from '../components/icons';

const SEL = 'admin-input !py-2.5';
export const CAMPAIGN_TONE = { open: 'good', draft: 'neutral', closed: 'brand', pending_review: 'warn', rejected: 'bad' };
export const CAMPAIGN_LABEL = { open: 'Open', draft: 'Draft', closed: 'Closed', pending_review: 'Awaiting approval', rejected: 'Rejected' };
export const rupees = (v) => (v == null ? '—' : `₹${Number(v).toLocaleString('en-IN')}`);
const BLANK = { q: '', brand: '', status: '', category: '', platform: '', from: '', to: '', sort: 'createdAt', order: 'desc' };

/** All campaigns on the platform: real totals, filters, and a server-paged table. Money columns are Super-only. */
export default function CampaignsPage() {
  const { admin } = useAuth();
  const money = admin?.adminLevel === 'super';
  const [f, setF] = useState(BLANK);
  const [page, setPage] = useState(1);
  const set = (k) => (e) => { setF((x) => ({ ...x, [k]: e.target.value })); setPage(1); };
  const dateBad = f.from && f.to && f.from > f.to;
  const dirty = Object.entries(f).some(([k, v]) => v && !['sort', 'order'].includes(k));

  const summary = useAsync(() => api.campaignSummary(), []);
  const s = summary.data;
  const list = useAsync(() => (dateBad ? Promise.resolve({ data: [], meta: null })
    : api.listCampaigns({ ...f, q: f.q.trim(), brand: f.brand.trim(), category: f.category.trim(), platform: f.platform.trim(), page })), [f, page]);
  const rows = list.data?.data ?? [];
  const load = !s && summary.loading;

  return (
    <ManagementShell title="Campaigns" subtitle="Every campaign brands have created: who runs it, where it stands and how creators are responding.">
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4 mb-6">
        <StatCard loading={load} stat={{ label: 'Total campaigns', value: s?.total }} />
        <StatCard loading={load} stat={{ label: 'Open', value: s?.open }} />
        <StatCard loading={load} stat={{ label: 'Draft', value: s?.draft }} />
        <StatCard loading={load} stat={{ label: 'Closed', value: s?.closed }} />
        <StatCard loading={load} stat={{ label: 'Awaiting approval', value: s?.awaitingApproval, tone: s?.awaitingApproval ? 'attention' : undefined }} />
        <StatCard loading={load} stat={{ label: 'Rejected', value: s?.rejected }} />
        <StatCard loading={load} stat={{ label: 'Created, last 7 days', value: s?.createdLast7Days }} />
      </div>
      {summary.error && <p className="admin-error mb-4" role="alert">Summary unavailable: {summary.error.message}</p>}

      <section className="admin-surface p-4 sm:p-5 mb-5" aria-label="Search and filters">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="sm:col-span-2">
            <label className="admin-label" htmlFor="c-q">Search</label>
            <input id="c-q" className={SEL} placeholder="Campaign title or brand name" value={f.q} onChange={set('q')} />
          </div>
          <div>
            <label className="admin-label" htmlFor="c-status">Status</label>
            <select id="c-status" className={SEL} value={f.status} onChange={set('status')}>
              <option value="">Any</option>{Object.entries(CAMPAIGN_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </div>
          <div>
            <label className="admin-label" htmlFor="c-brand">Brand</label>
            <input id="c-brand" className={SEL} placeholder="Brand name contains…" value={f.brand} onChange={set('brand')} />
          </div>
          <div>
            <label className="admin-label" htmlFor="c-cat">Category</label>
            <input id="c-cat" className={SEL} placeholder="e.g. Fashion" value={f.category} onChange={set('category')} />
          </div>
          <div>
            <label className="admin-label" htmlFor="c-plat">Platform</label>
            <select id="c-plat" className={SEL} value={f.platform} onChange={set('platform')}>
              <option value="">Any</option><option value="instagram">Instagram</option><option value="facebook">Facebook</option><option value="youtube">YouTube</option>
            </select>
          </div>
          <div>
            <label className="admin-label" htmlFor="c-from">Created from</label>
            <input id="c-from" type="date" className={SEL} value={f.from} max={f.to || undefined} onChange={set('from')} />
          </div>
          <div>
            <label className="admin-label" htmlFor="c-to">Created to</label>
            <input id="c-to" type="date" className={SEL} value={f.to} min={f.from || undefined} onChange={set('to')} />
          </div>
          <div>
            <label className="admin-label" htmlFor="c-sort">Sort by</label>
            <div className="flex gap-2">
              <select id="c-sort" className={SEL} value={f.sort} onChange={set('sort')}>
                <option value="createdAt">Created</option><option value="title">Title</option><option value="status">Status</option>
                <option value="deadline">Deadline</option>{money && <option value="budget">Budget</option>}
              </select>
              <button type="button" className="admin-btn-quiet !px-3" aria-label={`Order: ${f.order === 'asc' ? 'ascending' : 'descending'}`}
                onClick={() => setF((x) => ({ ...x, order: x.order === 'asc' ? 'desc' : 'asc' }))}>{f.order === 'asc' ? '↑' : '↓'}</button>
            </div>
          </div>
        </div>
        {dirty && <div className="mt-3 text-right"><button type="button" className="admin-link-cta" onClick={() => { setF(BLANK); setPage(1); }}>Clear filters</button></div>}
        {dateBad && <p className="admin-error mt-3" role="alert">The start date must be before the end date.</p>}
      </section>

      <AsyncState state={list} empty={rows.length === 0 && 'No campaigns match'} emptyHint={dirty ? 'Try removing a filter or searching differently.' : 'Campaigns appear here once brands create them.'}>
        <div className="admin-surface overflow-x-auto">
          <table>
            <thead><tr>{['Campaign', 'Brand', 'Status', ...(money ? ['Budget'] : []), 'Applications', 'Selected', 'Start', 'End', 'Created', ''].map((h, i) => <th key={i} className="px-4 py-3">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-line">
              {rows.map((c) => (
                <tr key={c.id}>
                  <td className="px-4 py-3.5 min-w-[13rem]">
                    <Link to={`/admin/campaigns/${c.id}`}>{c.title}</Link>
                    <div className="text-[12px] text-muted">{[c.category, ...c.platforms].filter(Boolean).join(' · ') || '—'}</div>
                  </td>
                  <td className="px-4 py-3.5">
                    <div className="flex items-center gap-2.5 min-w-[9rem]">
                      <Avatar src={c.brand.logo} name={c.brand.name} square size={32} />
                      <Link to={`/admin/users/brands/${c.brand.id}`}>{c.brand.name ?? 'Unnamed'}</Link>
                    </div>
                  </td>
                  <td className="px-4 py-3.5"><Badge tone={CAMPAIGN_TONE[c.status]}>{CAMPAIGN_LABEL[c.status] ?? c.status}</Badge></td>
                  {money && <td className="px-4 py-3.5 admin-tnum whitespace-nowrap">{rupees(c.budget)}</td>}
                  <td className="px-4 py-3.5 admin-tnum">{c.applications}</td>
                  <td className="px-4 py-3.5 admin-tnum">{c.selected}</td>
                  <td className="px-4 py-3.5 whitespace-nowrap">{c.startDate ? when(c.startDate) : '—'}</td>
                  <td className="px-4 py-3.5 whitespace-nowrap">{c.endDate ? when(c.endDate) : '—'}</td>
                  <td className="px-4 py-3.5 whitespace-nowrap">{when(c.createdAt)}</td>
                  <td className="px-4 py-3.5 text-right whitespace-nowrap"><Link to={`/admin/campaigns/${c.id}`} className="admin-link-cta">View <IconArrowRight className="w-3.5 h-3.5" /></Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pagination meta={list.data?.meta} page={page} onPage={setPage} noun="campaigns" />
      </AsyncState>
    </ManagementShell>
  );
}