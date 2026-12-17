import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useAsync } from '../components/admin/useAsync';
import ManagementShell, { AsyncState, Badge, statusTone, when } from '../components/admin/ManagementShell';
import { Avatar, Pagination } from '../components/admin/ui';
import StatCard from '../components/admin/StatCard';
import { IconArrowRight } from '../components/icons';
import { VERIF_TONE } from './CreatorsPage';

const SEL = 'admin-input !py-2.5';

/** Brands: summary, search, filters, and a server-paged table. Finance sees a reduced list. */
export default function BrandsPage() {
  const { admin } = useAuth();
  const finance = admin?.adminLevel === 'finance';
  const [f, setF] = useState({ q: '', status: '', verification: '', industry: '', from: '', to: '', sort: 'createdAt', order: 'desc' });
  const [page, setPage] = useState(1);
  const set = (k) => (e) => { setF((x) => ({ ...x, [k]: e.target.value })); setPage(1); };
  const dateBad = f.from && f.to && f.from > f.to;
  const dirty = Object.entries(f).some(([k, v]) => v && !['sort', 'order'].includes(k));

  const list = useAsync(() => (dateBad ? Promise.resolve({ data: [], meta: null })
    : api.listBrands({ ...f, q: f.q.trim(), industry: f.industry.trim(), page })), [f, page]);
  const rows = list.data?.data ?? [];
  const meta = list.data?.meta;

  // Real totals from the same endpoint (one row each, only the count is used), independent of the filters below.
  const totals = useAsync(async () => {
    const n = async (p) => (await api.listBrands({ limit: 1, ...p })).meta?.total ?? 0;
    const [all, active, suspended, pending] = await Promise.all([n({}), n({ status: 'active' }), n({ status: 'suspended' }), n({ verification: 'pending' })]);
    return { all, active, suspended, pending };
  }, []);
  const t = totals.data;

  return (
    <ManagementShell title="Brands" subtitle="Every registered brand account: find one, check its status and verification, and open its record.">
      <div className="grid gap-3 grid-cols-2 xl:grid-cols-4 mb-6">
        <StatCard loading={totals.loading && !t} stat={{ label: 'Total brands', value: t?.all }} />
        <StatCard loading={totals.loading && !t} stat={{ label: 'Active', value: t?.active }} />
        <StatCard loading={totals.loading && !t} stat={{ label: 'Suspended', value: t?.suspended, tone: t?.suspended ? 'attention' : undefined }} />
        <StatCard loading={totals.loading && !t} stat={{ label: 'Verification pending', value: t?.pending, tone: t?.pending ? 'attention' : undefined }} />
      </div>

      <section className="admin-surface p-4 sm:p-5 mb-5" aria-label="Search and filters">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="sm:col-span-2">
            <label className="admin-label" htmlFor="b-q">Search</label>
            <input id="b-q" className={SEL} placeholder={finance ? 'Brand name' : 'Brand, contact, email or phone'} value={f.q} onChange={set('q')} />
          </div>
          <div>
            <label className="admin-label" htmlFor="b-status">Account status</label>
            <select id="b-status" className={SEL} value={f.status} onChange={set('status')}>
              <option value="">All (excluding deleted)</option><option value="active">Active</option><option value="restricted">Restricted</option>
              <option value="suspended">Suspended</option><option value="terminated">Terminated</option><option value="deleted">Deleted</option>
            </select>
          </div>
          <div>
            <label className="admin-label" htmlFor="b-verif">Verification</label>
            <select id="b-verif" className={SEL} value={f.verification} onChange={set('verification')}>
              <option value="">Any</option><option value="approved">Approved</option><option value="pending">Pending</option>
              <option value="rejected">Rejected</option><option value="none">No records</option>
            </select>
          </div>
          {!finance && (
            <div>
              <label className="admin-label" htmlFor="b-ind">Industry</label>
              <input id="b-ind" className={SEL} placeholder="Contains…" value={f.industry} onChange={set('industry')} />
            </div>
          )}
          <div>
            <label className="admin-label" htmlFor="b-from">Registered from</label>
            <input id="b-from" type="date" className={SEL} value={f.from} max={f.to || undefined} onChange={set('from')} />
          </div>
          <div>
            <label className="admin-label" htmlFor="b-to">Registered to</label>
            <input id="b-to" type="date" className={SEL} value={f.to} min={f.from || undefined} onChange={set('to')} />
          </div>
          <div>
            <label className="admin-label" htmlFor="b-sort">Sort by</label>
            <div className="flex gap-2">
              <select id="b-sort" className={SEL} value={f.sort} onChange={set('sort')}>
                <option value="createdAt">Registered</option>
                {!finance && <option value="lastLogin">Last login</option>}
                {!finance && <option value="email">Email</option>}
                <option value="status">Status</option>
              </select>
              <button type="button" className="admin-btn-quiet !px-3" aria-label={`Order: ${f.order === 'asc' ? 'ascending' : 'descending'}`}
                onClick={() => setF((x) => ({ ...x, order: x.order === 'asc' ? 'desc' : 'asc' }))}>{f.order === 'asc' ? '↑' : '↓'}</button>
            </div>
          </div>
        </div>
        {dirty && (
          <div className="mt-3 text-right">
            <button type="button" className="admin-link-cta"
              onClick={() => { setF({ q: '', status: '', verification: '', industry: '', from: '', to: '', sort: 'createdAt', order: 'desc' }); setPage(1); }}>Clear filters</button>
          </div>
        )}
        {dateBad && <p className="admin-error mt-3" role="alert">The start date must be before the end date.</p>}
      </section>

      <AsyncState state={list} empty={rows.length === 0 && 'No brands match'} emptyHint={dirty ? 'Try removing a filter or searching by a different name.' : 'Brands appear here once they register.'}>
        <div className="admin-surface overflow-x-auto">
          <table>
            <thead>
              <tr>{['Brand', ...(finance ? [] : ['Contact', 'Industry']), 'Status', 'Verification', ...(finance ? [] : ['Profile']), 'Registered', ...(finance ? [] : ['Last login']), ''].map((h, i) =>
                <th key={`${h}${i}`} className="px-4 py-3">{h}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((b) => (
                <tr key={b.id}>
                  <td className="px-4 py-3.5">
                    <div className="flex items-center gap-3 min-w-[12rem]">
                      <Avatar src={finance ? null : b.logo} name={b.name} square size={40} />
                      <div className="min-w-0">
                        <Link to={`/admin/users/brands/${b.id}`}>{b.name ?? 'Unnamed'}</Link>
                        {!finance && b.website && <div className="text-[12px] text-muted truncate max-w-[14rem]">{b.website}</div>}
                      </div>
                    </div>
                  </td>
                  {!finance && (
                    <td className="px-4 py-3.5">
                      <div className="text-ink">{b.contactPerson ?? '—'}</div>
                      <div className="text-[12px] text-muted">{b.email ?? '—'}{b.phone && ` · ${b.phone}`}</div>
                    </td>
                  )}
                  {!finance && <td className="px-4 py-3.5">{b.industry ?? '—'}</td>}
                  <td className="px-4 py-3.5"><Badge tone={statusTone(b.status)}>{b.status}</Badge></td>
                  <td className="px-4 py-3.5"><Badge tone={VERIF_TONE[b.verification]}>{b.verification === 'none' ? 'no records' : b.verification}</Badge></td>
                  {!finance && (
                    <td className="px-4 py-3.5 w-28">
                      <div className="h-1.5 rounded-full bg-lilac overflow-hidden" role="img" aria-label={`Profile ${b.profileCompletion}% complete`}>
                        <div className="h-full bg-brand-grad" style={{ width: `${b.profileCompletion}%` }} />
                      </div>
                      <div className="mt-1 text-[11.5px] text-muted admin-tnum">{b.profileCompletion}%</div>
                    </td>
                  )}
                  <td className="px-4 py-3.5 whitespace-nowrap">{when(b.createdAt)}</td>
                  {!finance && <td className="px-4 py-3.5 whitespace-nowrap">{when(b.lastLoginAt)}</td>}
                  <td className="px-4 py-3.5 text-right whitespace-nowrap">
                    <Link to={`/admin/users/brands/${b.id}`} className="admin-link-cta">View <IconArrowRight className="w-3.5 h-3.5" /></Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pagination meta={meta} page={page} onPage={setPage} noun="brands" />
      </AsyncState>
    </ManagementShell>
  );
}