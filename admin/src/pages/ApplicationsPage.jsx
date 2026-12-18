import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useAsync } from '../components/admin/useAsync';
import ManagementShell, { AsyncState, Badge, when } from '../components/admin/ManagementShell';
import { Avatar, Pagination } from '../components/admin/ui';
import { IconArrowRight } from '../components/icons';
import { APP_STATUSES, APP_TONE, ModuleTabs, label } from '../components/admin/CollabShared';

const SEL = 'admin-input !py-2.5';
const BLANK = { q: '', status: '', brand: '', creator: '', campaign: '', from: '', to: '', sort: 'appliedAt', order: 'desc' };

/** Creator applications across all campaigns. Read-only: brands decide, not admins. */
export default function ApplicationsPage() {
  const { admin } = useAuth();
  const [f, setF] = useState(BLANK);
  const [page, setPage] = useState(1);
  const set = (k) => (e) => { setF((x) => ({ ...x, [k]: e.target.value })); setPage(1); };
  const dateBad = f.from && f.to && f.from > f.to;
  const dirty = Object.entries(f).some(([k, v]) => v && !['sort', 'order'].includes(k));
  const list = useAsync(() => (dateBad ? Promise.resolve({ data: [], meta: null })
    : api.listApplications({ ...f, q: f.q.trim(), brand: f.brand.trim(), creator: f.creator.trim(), campaign: f.campaign.trim(), page })), [f, page]);
  const rows = list.data?.data ?? [];

  return (
    <ManagementShell title="Applications" subtitle="Every creator application across all campaigns. Brands accept and reject; this view is for oversight and support.">
      <ModuleTabs level={admin?.adminLevel} />
      <section className="admin-surface p-4 sm:p-5 mb-5" aria-label="Search and filters">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="sm:col-span-2">
            <label className="admin-label" htmlFor="a-q">Search</label>
            <input id="a-q" className={SEL} placeholder="Creator, brand, campaign or application ID" value={f.q} onChange={set('q')} />
          </div>
          <div>
            <label className="admin-label" htmlFor="a-status">Status</label>
            <select id="a-status" className={SEL} value={f.status} onChange={set('status')}><option value="">Any</option>{APP_STATUSES.map((x) => <option key={x} value={x}>{label(x)}</option>)}</select>
          </div>
          <div>
            <label className="admin-label" htmlFor="a-sort">Sort by</label>
            <div className="flex gap-2">
              <select id="a-sort" className={SEL} value={f.sort} onChange={set('sort')}><option value="appliedAt">Applied</option><option value="status">Status</option><option value="campaign">Campaign</option></select>
              <button type="button" className="admin-btn-quiet !px-3" aria-label={`Order: ${f.order === 'asc' ? 'ascending' : 'descending'}`}
                onClick={() => setF((x) => ({ ...x, order: x.order === 'asc' ? 'desc' : 'asc' }))}>{f.order === 'asc' ? '↑' : '↓'}</button>
            </div>
          </div>
          <div><label className="admin-label" htmlFor="a-camp">Campaign</label><input id="a-camp" className={SEL} placeholder="Contains…" value={f.campaign} onChange={set('campaign')} /></div>
          <div><label className="admin-label" htmlFor="a-brand">Brand</label><input id="a-brand" className={SEL} placeholder="Contains…" value={f.brand} onChange={set('brand')} /></div>
          <div><label className="admin-label" htmlFor="a-cr">Creator</label><input id="a-cr" className={SEL} placeholder="Contains…" value={f.creator} onChange={set('creator')} /></div>
          <div className="grid grid-cols-2 gap-2">
            <div><label className="admin-label" htmlFor="a-from">From</label><input id="a-from" type="date" className={SEL} value={f.from} max={f.to || undefined} onChange={set('from')} /></div>
            <div><label className="admin-label" htmlFor="a-to">To</label><input id="a-to" type="date" className={SEL} value={f.to} min={f.from || undefined} onChange={set('to')} /></div>
          </div>
        </div>
        {dirty && <div className="mt-3 text-right"><button type="button" className="admin-link-cta" onClick={() => { setF(BLANK); setPage(1); }}>Clear filters</button></div>}
        {dateBad && <p className="admin-error mt-3" role="alert">The start date must be before the end date.</p>}
      </section>

      <AsyncState state={list} empty={rows.length === 0 && 'No applications match'} emptyHint={dirty ? 'Try removing a filter.' : 'Applications appear here once creators apply to campaigns.'}>
        <div className="admin-surface overflow-x-auto">
          <table>
            <thead><tr>{['Application', 'Creator', 'Campaign', 'Brand', 'Status', 'Applied', 'Updated', ''].map((h, i) => <th key={i} className="px-4 py-3">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-line">
              {rows.map((a) => (
                <tr key={a.id}>
                  <td className="px-4 py-3.5"><Link to={`/admin/collaborations/applications/${a.id}`} className="font-mono text-[12px]">{a.id.slice(-8)}…{a.id.slice(-4)}</Link></td>
                  <td className="px-4 py-3.5"><div className="flex items-center gap-2.5 min-w-[9rem]"><Avatar src={a.creator.picture} name={a.creator.name} size={32} /><Link to={`/admin/users/creators/${a.creator.id}`}>{a.creator.name ?? 'Unnamed'}</Link></div></td>
                  <td className="px-4 py-3.5"><Link to={`/admin/campaigns/${a.campaign.id}`}>{a.campaign.title}</Link></td>
                  <td className="px-4 py-3.5"><div className="flex items-center gap-2 min-w-[8rem]"><Avatar src={a.brand.logo} name={a.brand.name} square size={28} /><Link to={`/admin/users/brands/${a.brand.id}`}>{a.brand.name ?? 'Unnamed'}</Link></div></td>
                  <td className="px-4 py-3.5"><Badge tone={APP_TONE[a.status]}>{label(a.status)}</Badge></td>
                  <td className="px-4 py-3.5 whitespace-nowrap">{a.appliedAt ? when(a.appliedAt) : '—'}</td>
                  <td className="px-4 py-3.5 whitespace-nowrap">{a.updatedAt ? when(a.updatedAt) : '—'}</td>
                  <td className="px-4 py-3.5 text-right whitespace-nowrap"><Link to={`/admin/collaborations/applications/${a.id}`} className="admin-link-cta">View <IconArrowRight className="w-3.5 h-3.5" /></Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pagination meta={list.data?.meta} page={page} onPage={setPage} noun="applications" />
      </AsyncState>
    </ManagementShell>
  );
}