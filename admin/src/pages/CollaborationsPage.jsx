import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useAsync } from '../components/admin/useAsync';
import ManagementShell, { AsyncState, Badge, when } from '../components/admin/ManagementShell';
import { Avatar, Pagination } from '../components/admin/ui';
import StatCard from '../components/admin/StatCard';
import { IconArrowRight } from '../components/icons';
import { DEAL_STATES, DEAL_TONE, ModuleTabs, label, rupees } from '../components/admin/CollabShared';

const SEL = 'admin-input !py-2.5';
const BLANK = { q: '', state: '', brand: '', creator: '', campaign: '', attention: '', from: '', to: '', sort: 'createdAt', order: 'desc' };

/** Collaborations: summary of real counts, filters, and a server-paged table. Read-only. */
export default function CollaborationsPage() {
  const { admin } = useAuth();
  const level = admin?.adminLevel; const money = level !== 'support';
  const [f, setF] = useState(BLANK);
  const [page, setPage] = useState(1);
  const set = (k) => (e) => { setF((x) => ({ ...x, [k]: e.target.value })); setPage(1); };
  const dateBad = f.from && f.to && f.from > f.to;
  const dirty = Object.entries(f).some(([k, v]) => v && !['sort', 'order'].includes(k));
  const summary = useAsync(() => api.collaborationSummary(), []);
  const s = summary.data; const col = s?.collaborations; const app = s?.applications; const load = !s && summary.loading;
  const list = useAsync(() => (dateBad ? Promise.resolve({ data: [], meta: null })
    : api.listCollaborations({ ...f, q: f.q.trim(), brand: f.brand.trim(), creator: f.creator.trim(), campaign: f.campaign.trim(), page })), [f, page]);
  const rows = list.data?.data ?? [];

  return (
    <ManagementShell title="Applications & Collaboration" subtitle="Follow what creators have applied for and how each collaboration is progressing. Decisions stay with brands and creators.">
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4 mb-6">
        {app && <StatCard loading={load} stat={{ label: 'Total applications', value: app.total }} />}
        {app && <StatCard loading={load} stat={{ label: 'Pending applications', value: app.pending }} />}
        {app && <StatCard loading={load} stat={{ label: 'Selected', value: app.selected }} />}
        {app && <StatCard loading={load} stat={{ label: 'Rejected', value: app.rejected }} />}
        <StatCard loading={load} stat={{ label: 'Active collaborations', value: col?.active }} />
        <StatCard loading={load} stat={{ label: 'Completed', value: col?.completed }} />
        <StatCard loading={load} stat={{ label: 'Cancelled', value: col?.cancelled }} />
        <StatCard loading={load} stat={{ label: 'Needs attention', value: col?.attention, tone: col?.attention ? 'attention' : undefined }} />
      </div>
      {summary.error && <p className="admin-error mb-4" role="alert">Summary unavailable: {summary.error.message}</p>}

      <ModuleTabs level={level} />

      <section className="admin-surface p-4 sm:p-5 mb-5" aria-label="Search and filters">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="sm:col-span-2">
            <label className="admin-label" htmlFor="k-q">Search</label>
            <input id="k-q" className={SEL} placeholder="Collaboration ID, creator, brand or campaign" value={f.q} onChange={set('q')} />
          </div>
          <div>
            <label className="admin-label" htmlFor="k-state">Stage</label>
            <select id="k-state" className={SEL} value={f.state} onChange={set('state')}>
              <option value="">Any</option>{DEAL_STATES.map((x) => <option key={x} value={x}>{label(x)}</option>)}
            </select>
          </div>
          <div>
            <label className="admin-label" htmlFor="k-att">Attention</label>
            <select id="k-att" className={SEL} value={f.attention} onChange={set('attention')}>
              <option value="">All</option><option value="1">Needs attention</option>
            </select>
          </div>
          <div><label className="admin-label" htmlFor="k-brand">Brand</label><input id="k-brand" className={SEL} placeholder="Contains…" value={f.brand} onChange={set('brand')} /></div>
          <div><label className="admin-label" htmlFor="k-cr">Creator</label><input id="k-cr" className={SEL} placeholder="Contains…" value={f.creator} onChange={set('creator')} /></div>
          <div><label className="admin-label" htmlFor="k-camp">Campaign</label><input id="k-camp" className={SEL} placeholder="Contains…" value={f.campaign} onChange={set('campaign')} /></div>
          <div>
            <label className="admin-label" htmlFor="k-sort">Sort by</label>
            <div className="flex gap-2">
              <select id="k-sort" className={SEL} value={f.sort} onChange={set('sort')}>
                <option value="createdAt">Created</option><option value="updatedAt">Last updated</option><option value="state">Stage</option><option value="deadline">Deadline</option>
                {money && <option value="amount">Agreed amount</option>}
              </select>
              <button type="button" className="admin-btn-quiet !px-3" aria-label={`Order: ${f.order === 'asc' ? 'ascending' : 'descending'}`}
                onClick={() => setF((x) => ({ ...x, order: x.order === 'asc' ? 'desc' : 'asc' }))}>{f.order === 'asc' ? '↑' : '↓'}</button>
            </div>
          </div>
          <div><label className="admin-label" htmlFor="k-from">Created from</label><input id="k-from" type="date" className={SEL} value={f.from} max={f.to || undefined} onChange={set('from')} /></div>
          <div><label className="admin-label" htmlFor="k-to">Created to</label><input id="k-to" type="date" className={SEL} value={f.to} min={f.from || undefined} onChange={set('to')} /></div>
        </div>
        {dirty && <div className="mt-3 text-right"><button type="button" className="admin-link-cta" onClick={() => { setF(BLANK); setPage(1); }}>Clear filters</button></div>}
        {dateBad && <p className="admin-error mt-3" role="alert">The start date must be before the end date.</p>}
      </section>

      <AsyncState state={list} empty={rows.length === 0 && 'No collaborations match'} emptyHint={dirty ? 'Try removing a filter.' : 'Collaborations appear here once a brand and a creator start working together.'}>
        <div className="admin-surface overflow-x-auto">
          <table>
            <thead><tr>{['Collaboration', 'Campaign', 'Brand', 'Creator', 'Stage', ...(money ? ['Amount'] : []), 'Accepted', 'Deadline', 'Updated', ''].map((h, i) => <th key={i} className="px-4 py-3">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-line">
              {rows.map((d) => (
                <tr key={d.id}>
                  <td className="px-4 py-3.5 min-w-[11rem]">
                    <Link to={`/admin/collaborations/${d.id}`}>{d.title}</Link>
                    <div className="text-[12px] text-muted font-mono">{d.id.slice(-8)}</div>
                  </td>
                  <td className="px-4 py-3.5">{d.campaign ? <Link to={`/admin/campaigns/${d.campaign.id}`}>{d.campaign.title ?? 'Campaign'}</Link> : <span className="text-muted">Direct invite</span>}</td>
                  <td className="px-4 py-3.5"><div className="flex items-center gap-2 min-w-[8rem]"><Avatar src={d.brand.logo} name={d.brand.name} square size={28} /><Link to={`/admin/users/brands/${d.brand.id}`}>{d.brand.name ?? 'Unnamed'}</Link></div></td>
                  <td className="px-4 py-3.5"><div className="flex items-center gap-2 min-w-[8rem]"><Avatar src={d.creator.picture} name={d.creator.name} size={28} /><Link to={`/admin/users/creators/${d.creator.id}`}>{d.creator.name ?? 'Unnamed'}</Link></div></td>
                  <td className="px-4 py-3.5 whitespace-nowrap">
                    <Badge tone={DEAL_TONE[d.state]}>{label(d.state)}</Badge>
                    {d.needsAttention && <Badge tone="bad">attention</Badge>}
                  </td>
                  {money && <td className="px-4 py-3.5 admin-tnum whitespace-nowrap">{rupees(d.amount)}</td>}
                  <td className="px-4 py-3.5 whitespace-nowrap">{d.acceptedAt ? when(d.acceptedAt) : '—'}</td>
                  <td className="px-4 py-3.5 whitespace-nowrap">{d.deadline ? when(d.deadline) : '—'}</td>
                  <td className="px-4 py-3.5 whitespace-nowrap">{when(d.updatedAt)}</td>
                  <td className="px-4 py-3.5 text-right whitespace-nowrap"><Link to={`/admin/collaborations/${d.id}`} className="admin-link-cta">View <IconArrowRight className="w-3.5 h-3.5" /></Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pagination meta={list.data?.meta} page={page} onPage={setPage} noun="collaborations" />
      </AsyncState>
    </ManagementShell>
  );
}