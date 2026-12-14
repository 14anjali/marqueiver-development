import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { LEVEL_LABEL } from '../lib/auth';
import { useAsync } from '../components/admin/useAsync';
import ManagementShell, { AsyncState, Badge, statusTone, when } from '../components/admin/ManagementShell';

const cell = 'px-4 py-3 align-top';

/**
 * Admin accounts: search, filter, sort, page, and the Add Admin flow.
 * Super Admin only. The route is gated here and, independently, on the server.
 */
export default function AdminManagementPage() {
  const [q, setQ] = useState('');
  const [level, setLevel] = useState('');
  const [status, setStatus] = useState('');
  const [sort, setSort] = useState('createdAt');
  const [order, setOrder] = useState('desc');
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState('');

  const list = useAsync(() => api.listAdmins({ q: q.trim(), level, status, sort, order, page }),
    [q, level, status, sort, order, page]);
  const rows = list.data?.data ?? [];
  const meta = list.data?.meta;
  const reset = (fn) => (e) => { fn(e.target.value); setPage(1); };

  return (
    <ManagementShell title="Admin accounts" subtitle="Create and manage Support and Finance admins."
      actions={<button type="button" className="admin-btn !w-auto px-5" onClick={() => setAdding(true)}>Add admin</button>}>
      {notice && <p className="admin-notice mb-4" role="status">{notice}</p>}

      <div className="mb-4 grid gap-3 sm:grid-cols-4">
        <input className="admin-input sm:col-span-2" placeholder="Search name or email" aria-label="Search admins"
          value={q} onChange={reset(setQ)} />
        <select className="admin-input" aria-label="Filter by type" value={level} onChange={reset(setLevel)}>
          <option value="">All types</option><option value="super">Super Admin</option>
          <option value="support">Support Admin</option><option value="finance">Finance Admin</option>
        </select>
        <select className="admin-input" aria-label="Filter by status" value={status} onChange={reset(setStatus)}>
          <option value="">All statuses</option><option value="active">Active</option>
          <option value="inactive">Inactive</option><option value="suspended">Suspended</option>
        </select>
      </div>
      <div className="mb-3 flex items-center gap-2 text-[12.5px] text-muted">
        Sort by
        <select className="admin-input !w-auto !py-1" aria-label="Sort by" value={sort} onChange={reset(setSort)}>
          <option value="createdAt">Created</option><option value="name">Name</option>
          <option value="email">Email</option><option value="level">Type</option><option value="lastLogin">Last login</option>
        </select>
        <button type="button" className="admin-btn-quiet !w-auto !py-1 px-3" onClick={() => setOrder((o) => (o === 'asc' ? 'desc' : 'asc'))}>
          {order === 'asc' ? 'Ascending' : 'Descending'}
        </button>
      </div>

      <AsyncState state={list} empty={rows.length === 0 && 'No admins match these filters.'}>
        <div className="admin-panel !p-0 overflow-x-auto">
          <table className="w-full text-left text-[13.5px]">
            <thead className="text-[12px] text-muted border-b border-line">
              <tr>{['Name', 'Email', 'Phone', 'Type', 'Status', 'Created', 'Last login', 'Latest activity'].map((h) =>
                <th key={h} className={`${cell} font-semibold`}>{h}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.id} className="border-b border-line last:border-0">
                  <td className={`${cell} font-semibold text-ink`}>
                    <Link to={`/admin/admin-management/${a.id}`} className="underline">{a.name ?? '—'}</Link>
                  </td>
                  <td className={cell}>{a.email ?? '—'}</td>
                  <td className={cell}>{a.phone ?? '—'}</td>
                  <td className={cell}>{LEVEL_LABEL[a.adminLevel]}</td>
                  <td className={cell}>
                    <Badge tone={statusTone(a.status)}>{a.status}</Badge>
                    {a.mustChangePassword && <div className="mt-1"><Badge tone="warn">Awaiting first sign-in</Badge></div>}
                  </td>
                  <td className={cell}>{when(a.createdAt)}</td>
                  <td className={cell}>{when(a.lastLoginAt)}</td>
                  <td className={cell}>{a.lastActivity ? `${a.lastActivity.action} · ${when(a.lastActivity.at)}` : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {meta && meta.pages > 1 && (
          <div className="mt-4 flex items-center justify-between text-[13px] text-muted">
            <button type="button" className="admin-btn-quiet !w-auto px-4" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</button>
            <span>Page {meta.page} of {meta.pages} · {meta.total} admins</span>
            <button type="button" className="admin-btn-quiet !w-auto px-4" disabled={page >= meta.pages} onClick={() => setPage((p) => p + 1)}>Next</button>
          </div>
        )}
      </AsyncState>

      {adding && <AddAdminDialog onClose={() => setAdding(false)}
        onDone={(m) => { setAdding(false); setNotice(m); list.reload(); }} />}
    </ManagementShell>
  );
}

const fieldMsg = (err) => {
  const first = err.details?.fieldErrors && Object.values(err.details.fieldErrors).flat()[0];
  return first ? `${err.message}: ${first}` : err.message;
};

function AddAdminDialog({ onClose, onDone }) {
  const [step, setStep] = useState(1);
  const [form, setForm] = useState({ name: '', email: '', phone: '', adminLevel: 'support' });
  const [challenge, setChallenge] = useState(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const start = async (e) => {
    e.preventDefault(); setError(''); setBusy(true);
    try { setChallenge(await api.startCreateAdmin(form)); setStep(2); setCode(''); }
    catch (err) { setError(fieldMsg(err)); } finally { setBusy(false); }
  };
  const confirm = async (e) => {
    e.preventDefault(); setError(''); setBusy(true);
    try {
      await api.confirmCreateAdmin(challenge.challengeId, code);
      onDone(`Admin created. Sign-in details were emailed to ${form.email}.`);
    } catch (err) {
      if (err.code === 'ADMIN_CREATED_EMAIL_FAILED') { onDone(err.message); return; }
      setError(err.message);
    } finally { setBusy(false); }
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 px-4" role="dialog" aria-modal="true" aria-label="Add admin">
      <div className="admin-panel w-full max-w-md max-h-[90dvh] overflow-y-auto">
        <h2 className="font-display font-bold text-[18px] text-ink">{step === 1 ? 'Add admin' : 'Confirm with your email code'}</h2>
        {step === 1 ? (
          <form onSubmit={start} noValidate>
            <label className="admin-label mt-4" htmlFor="aa-n">Full name</label>
            <input id="aa-n" className="admin-input" value={form.name} onChange={set('name')} />
            <label className="admin-label mt-3" htmlFor="aa-e">Email</label>
            <input id="aa-e" type="email" className="admin-input" value={form.email} onChange={set('email')} />
            <label className="admin-label mt-3" htmlFor="aa-p">Phone (with country code)</label>
            <input id="aa-p" className="admin-input" placeholder="+919876543210" value={form.phone} onChange={set('phone')} />
            <label className="admin-label mt-3" htmlFor="aa-t">Admin type</label>
            <select id="aa-t" className="admin-input" value={form.adminLevel} onChange={set('adminLevel')}>
              <option value="support">Support Admin</option><option value="finance">Finance Admin</option>
            </select>
            {error && <p className="admin-error mt-4" role="alert">{error}</p>}
            <div className="mt-5 flex gap-3">
              <button type="button" className="admin-btn-quiet flex-1" onClick={onClose}>Cancel</button>
              <button className="admin-btn flex-1" disabled={busy || !form.name || !form.email || !form.phone}>
                {busy ? 'Sending code…' : 'Send code to my email'}</button>
            </div>
          </form>
        ) : (
          <form onSubmit={confirm} noValidate>
            <p className="mt-2 text-[13.5px] text-muted leading-relaxed">
              A 6-digit code was emailed to your own address. It expires in 5 minutes.
            </p>
            <label className="admin-label mt-4" htmlFor="aa-c">Verification code</label>
            <input id="aa-c" inputMode="numeric" maxLength={6} autoComplete="one-time-code" className="admin-input tracking-[0.4em]"
              value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
            {error && <p className="admin-error mt-4" role="alert">{error}</p>}
            <div className="mt-5 flex gap-3">
              <button type="button" className="admin-btn-quiet flex-1" onClick={() => { setStep(1); setError(''); }}>Back</button>
              <button className="admin-btn flex-1" disabled={busy || code.length !== 6}>{busy ? 'Creating…' : 'Create admin'}</button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}