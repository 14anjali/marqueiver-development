import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useAsync } from '../components/admin/useAsync';
import ManagementShell, { AsyncState, Badge, statusTone, when } from '../components/admin/ManagementShell';
import { VERIF_TONE } from './CreatorsPage';

const cell = 'px-4 py-3 align-top';

/** Brands: search, filter, sort and page, all on the server. Finance sees a reduced list. */
export default function BrandsPage() {
  const { admin } = useAuth();
  const finance = admin?.adminLevel === 'finance';
  const [f, setF] = useState({ q: '', status: '', verification: '', industry: '', from: '', to: '', sort: 'createdAt', order: 'desc' });
  const [page, setPage] = useState(1);
  const set = (k) => (e) => { setF((x) => ({ ...x, [k]: e.target.value })); setPage(1); };
  const dateBad = f.from && f.to && f.from > f.to;
  const list = useAsync(() => (dateBad ? Promise.resolve({ data: [], meta: null })
    : api.listBrands({ ...f, q: f.q.trim(), industry: f.industry.trim(), page })), [f, page]);
  const rows = list.data?.data ?? [];
  const meta = list.data?.meta;

  return (
    <ManagementShell title="Brands" subtitle="Registered brand accounts on Marqueiver.">
      <div className="mb-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <input className="admin-input sm:col-span-2" aria-label="Search brands"
          placeholder={finance ? 'Search by brand name' : 'Search brand, contact, email or phone'} value={f.q} onChange={set('q')} />
        <select className="admin-input" aria-label="Account status" value={f.status} onChange={set('status')}>
          <option value="">All active records</option><option value="active">Active</option><option value="restricted">Restricted</option>
          <option value="suspended">Suspended</option><option value="terminated">Terminated</option><option value="deleted">Deleted</option>
        </select>
        <select className="admin-input" aria-label="Verification" value={f.verification} onChange={set('verification')}>
          <option value="">Any verification</option><option value="approved">Approved</option><option value="pending">Pending</option>
          <option value="rejected">Rejected</option><option value="none">No verification records</option>
        </select>
        {!finance && <input className="admin-input" aria-label="Industry" placeholder="Industry contains…" value={f.industry} onChange={set('industry')} />}
        <div><label className="admin-label" htmlFor="b-from">Registered from</label>
          <input id="b-from" type="date" className="admin-input" value={f.from} max={f.to || undefined} onChange={set('from')} /></div>
        <div><label className="admin-label" htmlFor="b-to">Registered to</label>
          <input id="b-to" type="date" className="admin-input" value={f.to} min={f.from || undefined} onChange={set('to')} /></div>
        <div className="flex items-end gap-2">
          <select className="admin-input" aria-label="Sort by" value={f.sort} onChange={set('sort')}>
            <option value="createdAt">Registered</option>
            {!finance && <option value="lastLogin">Last login</option>}
            {!finance && <option value="email">Email</option>}
            <option value="status">Status</option>
          </select>
          <button type="button" className="admin-btn-quiet !w-auto px-3"
            onClick={() => setF((x) => ({ ...x, order: x.order === 'asc' ? 'desc' : 'asc' }))}>{f.order === 'asc' ? 'Asc' : 'Desc'}</button>
        </div>
      </div>
      {dateBad && <p className="admin-error mb-3" role="alert">The start date must be before the end date.</p>}

      <AsyncState state={list} empty={rows.length === 0 && 'No brands match these filters.'}>
        <div className="admin-panel !p-0 overflow-x-auto">
          <table className="w-full text-left text-[13.5px]">
            <thead className="text-[12px] text-muted border-b border-line">
              <tr>{['Brand', ...(finance ? [] : ['Contact', 'Email', 'Phone', 'Industry']), 'Status', 'Verification', ...(finance ? [] : ['Profile']), 'Registered', ...(finance ? [] : ['Last login'])].map((h) =>
                <th key={h} className={`${cell} font-semibold`}>{h}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((b) => (
                <tr key={b.id} className="border-b border-line last:border-0">
                  <td className={cell}>
                    <div className="flex items-center gap-3">
                      {!finance && (b.logo
                        ? <img src={b.logo} alt="" className="h-9 w-9 rounded-lg object-cover" loading="lazy" />
                        : <span className="h-9 w-9 rounded-lg bg-slate-100 grid place-items-center text-[12px] text-muted" aria-hidden="true">{(b.name ?? '?')[0]}</span>)}
                      <div>
                        <Link className="font-semibold text-ink underline" to={`/admin/users/brands/${b.id}`}>{b.name ?? 'Unnamed'}</Link>
                        {b.website && <div className="text-[12px] text-muted break-all">{b.website}</div>}
                      </div>
                    </div>
                  </td>
                  {!finance && <td className={cell}>{b.contactPerson ?? '—'}</td>}
                  {!finance && <td className={cell}>{b.email ?? '—'}{b.email && <div className="text-[12px] text-muted">{b.emailVerified ? 'verified' : 'unverified'}</div>}</td>}
                  {!finance && <td className={cell}>{b.phone ?? '—'}{b.phone && <div className="text-[12px] text-muted">{b.phoneVerified ? 'verified' : 'unverified'}</div>}</td>}
                  {!finance && <td className={cell}>{b.industry ?? '—'}</td>}
                  <td className={cell}><Badge tone={statusTone(b.status)}>{b.status}</Badge></td>
                  <td className={cell}><Badge tone={VERIF_TONE[b.verification]}>{b.verification === 'none' ? 'no records' : b.verification}</Badge></td>
                  {!finance && <td className={cell}>{b.profileCompletion}%</td>}
                  <td className={cell}>{when(b.createdAt)}</td>
                  {!finance && <td className={cell}>{when(b.lastLoginAt)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {meta && meta.pages > 1 && (
          <div className="mt-4 flex items-center justify-between text-[13px] text-muted">
            <button type="button" className="admin-btn-quiet !w-auto px-4" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</button>
            <span>Page {meta.page} of {meta.pages} · {meta.total} brands</span>
            <button type="button" className="admin-btn-quiet !w-auto px-4" disabled={page >= meta.pages} onClick={() => setPage((p) => p + 1)}>Next</button>
          </div>
        )}
        {meta && meta.pages <= 1 && <p className="mt-3 text-[12.5px] text-muted">{meta.total} brands</p>}
      </AsyncState>
    </ManagementShell>
  );
}