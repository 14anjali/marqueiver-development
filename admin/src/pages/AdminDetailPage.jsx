import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { LEVEL_LABEL, useAuth } from '../lib/auth';
import { useAsync } from '../components/admin/useAsync';
import ManagementShell, { AsyncState, Badge, statusTone, when } from '../components/admin/ManagementShell';

const Row = ({ k, children }) => (
  <div className="flex justify-between gap-4 py-2 border-b border-line last:border-0 text-[13.5px]">
    <dt className="text-muted">{k}</dt><dd className="text-ink text-right">{children}</dd>
  </div>
);

/** One admin: details, permitted edits, status changes, credentials, and recent activity. */
export default function AdminDetailPage() {
  const { id } = useParams();
  const { admin: me } = useAuth();
  const state = useAsync(() => api.getAdmin(id), [id]);
  const a = state.data;
  const [edit, setEdit] = useState(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const isSelf = a && a.id === me?.id;

  const act = async (fn, okMsg) => {
    setBusy(true); setError(''); setNotice('');
    try { await fn(); setNotice(okMsg); setEdit(null); await state.reload(); }
    catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  const confirmStatus = (status, text) => window.confirm(text) && act(() => api.setAdminStatus(id, status), `Status set to ${status}.`);

  return (
    <ManagementShell title={a?.name ?? 'Admin details'} subtitle={a ? LEVEL_LABEL[a.adminLevel] : undefined}
      actions={<Link to="/admin/admin-management" className="admin-btn-quiet !w-auto px-4">Back to list</Link>}>
      <AsyncState state={state}>
        {a && (
          <div className="grid gap-5 lg:grid-cols-2">
            {notice && <p className="admin-notice lg:col-span-2" role="status">{notice}</p>}
            {error && <p className="admin-error lg:col-span-2" role="alert">{error}</p>}

            <section className="admin-panel">
              <h2 className="font-display font-bold text-[16px] text-ink mb-2">Basic information</h2>
              {edit ? (
                <form onSubmit={(e) => { e.preventDefault(); act(() => api.updateAdmin(id, edit), 'Details updated.'); }}>
                  <label className="admin-label" htmlFor="ed-n">Full name</label>
                  <input id="ed-n" className="admin-input" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
                  <label className="admin-label mt-3" htmlFor="ed-p">Phone</label>
                  <input id="ed-p" className="admin-input" value={edit.phone} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} />
                  <div className="mt-4 flex gap-3">
                    <button type="button" className="admin-btn-quiet flex-1" onClick={() => setEdit(null)}>Cancel</button>
                    <button className="admin-btn flex-1" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
                  </div>
                </form>
              ) : (
                <>
                  <dl>
                    <Row k="Name">{a.name ?? '—'}</Row>
                    <Row k="Email">{a.email ?? '—'}</Row>
                    <Row k="Phone">{a.phone ?? '—'}</Row>
                    <Row k="Admin type">{LEVEL_LABEL[a.adminLevel]}</Row>
                    <Row k="Created">{when(a.createdAt)}</Row>
                    <Row k="Last login">{when(a.lastLoginAt)}</Row>
                  </dl>
                  <button type="button" className="admin-btn-quiet mt-4" onClick={() => setEdit({ name: a.name ?? '', phone: a.phone ?? '' })}>Edit name or phone</button>
                </>
              )}
            </section>

            <section className="admin-panel">
              <h2 className="font-display font-bold text-[16px] text-ink mb-2">Account</h2>
              <dl>
                <Row k="Status"><Badge tone={statusTone(a.status)}>{a.status}</Badge></Row>
                <Row k="Password change required">{a.mustChangePassword ? 'Yes' : 'No'}</Row>
                {a.mustChangePassword && <Row k="Temporary password expires">{when(a.tempPasswordExpiresAt)}</Row>}
              </dl>
              {isSelf ? (
                <p className="mt-4 text-[13px] text-muted">This is your own account. You cannot change its status here.</p>
              ) : (
                <div className="mt-4 grid gap-2">
                  {a.status !== 'active' && (
                    <button type="button" className="admin-btn" disabled={busy}
                      onClick={() => confirmStatus('active', 'Activate this admin account?')}>Activate</button>
                  )}
                  {a.status === 'active' && (
                    <>
                      <button type="button" className="admin-btn-quiet" disabled={busy}
                        onClick={() => confirmStatus('inactive', 'Deactivate this admin? They are signed out and cannot sign in.')}>Deactivate</button>
                      <button type="button" className="admin-btn-quiet" disabled={busy}
                        onClick={() => confirmStatus('suspended', 'Suspend this admin? They are signed out and cannot sign in.')}>Suspend</button>
                    </>
                  )}
                  {a.adminLevel !== 'super' && (
                    <button type="button" className="admin-btn-quiet" disabled={busy}
                      onClick={() => window.confirm('Email this admin a new temporary password? Their current password and sessions stop working.')
                        && act(() => api.resetAdminCredentials(id), 'New credentials were emailed.')}>Send new credentials</button>
                  )}
                </div>
              )}
            </section>

            <section className="admin-panel lg:col-span-2">
              <h2 className="font-display font-bold text-[16px] text-ink mb-2">Role-change requests</h2>
              {a.roleRequests.length === 0 ? <p className="text-[13.5px] text-muted">None.</p> : (
                <ul className="text-[13.5px] divide-y divide-line">
                  {a.roleRequests.map((r) => (
                    <li key={r._id} className="py-2 flex flex-wrap justify-between gap-2">
                      <span>{LEVEL_LABEL[r.currentLevel]} → {LEVEL_LABEL[r.requestedLevel]}</span>
                      <span><Badge tone={statusTone(r.status)}>{r.status}</Badge> <span className="text-muted">{when(r.createdAt)}</span></span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="admin-panel lg:col-span-2">
              <h2 className="font-display font-bold text-[16px] text-ink mb-2">Recent activity</h2>
              {a.activity.length === 0 ? <p className="text-[13.5px] text-muted">No recorded activity yet.</p> : (
                <ul className="text-[13.5px] divide-y divide-line">
                  {a.activity.map((x) => (
                    <li key={x.id} className="py-2 flex flex-wrap justify-between gap-2">
                      <span>{x.action} <span className="text-muted">({x.byThisAdmin ? 'done by them' : 'done to them'})</span></span>
                      <span className="text-muted">{when(x.at)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
      </AsyncState>
    </ManagementShell>
  );
}