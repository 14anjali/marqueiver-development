import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useAsync } from '../components/admin/useAsync';
import ManagementShell, { AsyncState, Badge, statusTone, when } from '../components/admin/ManagementShell';

const cell = 'px-4 py-3 align-top';
const TYPE = { creator: 'Creator', brand: 'Brand' };

/** Verification as the platform stores it: email and phone flags. */
export function Verification({ u }) {
  return (
    <span className="whitespace-nowrap">
      <Badge tone={u.emailVerified ? 'good' : 'neutral'}>Email {u.emailVerified ? 'verified' : 'unverified'}</Badge>{' '}
      <Badge tone={u.phoneVerified ? 'good' : 'neutral'}>Phone {u.phoneVerified ? 'verified' : 'unverified'}</Badge>
    </span>
  );
}

/** Creators and brands: search, filter, sort and page, all on the server. */
export default function UsersPage() {
  const { admin } = useAuth();
  const finance = admin?.adminLevel === 'finance';
  const [f, setF] = useState({ q: '', type: '', status: '', verification: '', from: '', to: '', sort: 'createdAt', order: 'desc' });
  const [page, setPage] = useState(1);
  const set = (k) => (e) => { setF((x) => ({ ...x, [k]: e.target.value })); setPage(1); };

  const dateBad = f.from && f.to && f.from > f.to;
  const list = useAsync(() => (dateBad ? Promise.resolve({ data: [], meta: null })
    : api.listUsers({ ...f, q: f.q.trim(), page })), [f, page]);
  const rows = list.data?.data ?? [];
  const meta = list.data?.meta;

  return (
    <ManagementShell title="Users" subtitle="Creators and brands on Marqueiver.">
      <div className="mb-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <input className="admin-input sm:col-span-2" aria-label="Search users"
          placeholder={finance ? 'Search by name' : 'Search name, email or phone'} value={f.q} onChange={set('q')} />
        <select className="admin-input" aria-label="Account type" value={f.type} onChange={set('type')}>
          <option value="">All types</option><option value="creator">Creators</option><option value="brand">Brands</option>
        </select>
        <select className="admin-input" aria-label="Account status" value={f.status} onChange={set('status')}>
          <option value="">All active records</option><option value="active">Active</option><option value="restricted">Restricted</option>
          <option value="suspended">Suspended</option><option value="terminated">Terminated</option><option value="deleted">Deleted</option>
        </select>
        <select className="admin-input" aria-label="Verification" value={f.verification} onChange={set('verification')}>
          <option value="">Any verification</option><option value="both">Email and phone verified</option>
          <option value="email_only">Email only</option><option value="phone_only">Phone only</option><option value="none">Neither verified</option>
        </select>
        <div><label className="admin-label" htmlFor="u-from">Registered from</label>
          <input id="u-from" type="date" className="admin-input" value={f.from} max={f.to || undefined} onChange={set('from')} /></div>
        <div><label className="admin-label" htmlFor="u-to">Registered to</label>
          <input id="u-to" type="date" className="admin-input" value={f.to} min={f.from || undefined} onChange={set('to')} /></div>
        <div className="flex items-end gap-2">
          <select className="admin-input" aria-label="Sort by" value={f.sort} onChange={set('sort')}>
            <option value="createdAt">Registered</option>
            {!finance && <option value="lastLogin">Last login</option>}
            {!finance && <option value="email">Email</option>}
            <option value="type">Type</option><option value="status">Status</option>
          </select>
          <button type="button" className="admin-btn-quiet !w-auto px-3"
            onClick={() => setF((x) => ({ ...x, order: x.order === 'asc' ? 'desc' : 'asc' }))}>{f.order === 'asc' ? 'Asc' : 'Desc'}</button>
        </div>
      </div>
      {dateBad && <p className="admin-error mb-3" role="alert">The start date must be before the end date.</p>}

      <AsyncState state={list} empty={rows.length === 0 && 'No users match these filters.'}>
        <div className="admin-panel !p-0 overflow-x-auto">
          <table className="w-full text-left text-[13.5px]">
            <thead className="text-[12px] text-muted border-b border-line">
              <tr>{['Name', 'Type', ...(finance ? [] : ['Email', 'Phone']), 'Status', 'Verification', 'Registered', ...(finance ? [] : ['Last login'])].map((h) =>
                <th key={h} className={`${cell} font-semibold`}>{h}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((u) => (
                <tr key={u.id} className="border-b border-line last:border-0">
                  <td className={`${cell} font-semibold text-ink`}><Link className="underline" to={`/admin/users/account/${u.id}`}>{u.name ?? 'Unnamed'}</Link></td>
                  <td className={cell}>{TYPE[u.type]}</td>
                  {!finance && <td className={cell}>{u.email ?? '—'}</td>}
                  {!finance && <td className={cell}>{u.phone ?? '—'}</td>}
                  <td className={cell}><Badge tone={statusTone(u.status)}>{u.status}</Badge></td>
                  <td className={cell}><Verification u={u} /></td>
                  <td className={cell}>{when(u.createdAt)}</td>
                  {!finance && <td className={cell}>{when(u.lastLoginAt)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {meta && meta.pages > 1 && (
          <div className="mt-4 flex items-center justify-between text-[13px] text-muted">
            <button type="button" className="admin-btn-quiet !w-auto px-4" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</button>
            <span>Page {meta.page} of {meta.pages} · {meta.total} users</span>
            <button type="button" className="admin-btn-quiet !w-auto px-4" disabled={page >= meta.pages} onClick={() => setPage((p) => p + 1)}>Next</button>
          </div>
        )}
        {meta && meta.pages <= 1 && <p className="mt-3 text-[12.5px] text-muted">{meta.total} users</p>}
      </AsyncState>
    </ManagementShell>
  );
}