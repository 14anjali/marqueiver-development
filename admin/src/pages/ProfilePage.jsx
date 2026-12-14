import { useState } from 'react';
import { api } from '../lib/api';
import { LEVEL_LABEL, useAuth } from '../lib/auth';
import { useAsync } from '../components/admin/useAsync';
import ManagementShell, { AsyncState, Badge, statusTone, when } from '../components/admin/ManagementShell';

/**
 * The signed-in admin's own account. Support and Finance can request a role
 * change here and follow its status; nothing on this page changes a role.
 */
export default function ProfilePage() {
  const { admin } = useAuth();
  const canRequest = admin?.adminLevel !== 'super';
  const state = useAsync(() => (canRequest ? api.myRoleRequests() : Promise.resolve([])), [canRequest]);
  const rows = state.data ?? [];
  const pending = rows.find((r) => r.status === 'PENDING');
  const other = admin?.adminLevel === 'support' ? 'finance' : 'support';
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setMsg('');
    try {
      await api.submitRoleRequest(other, reason);
      setReason(''); setMsg('Request submitted. Your access is unchanged until a Super Admin decides.'); await state.reload();
    } catch (err) { setMsg(err.message); } finally { setBusy(false); }
  };
  const cancel = async (id) => {
    setBusy(true); setMsg('');
    try { await api.cancelRoleRequest(id); setMsg('Request cancelled.'); await state.reload(); }
    catch (err) { setMsg(err.message); } finally { setBusy(false); }
  };

  return (
    <ManagementShell title="My account" subtitle={admin ? `${admin.email} · ${LEVEL_LABEL[admin.adminLevel]}` : undefined}>
      {msg && <p className="admin-notice mb-4" role="status">{msg}</p>}
      {!canRequest ? (
        <p className="admin-panel text-[13.5px] text-muted">Super Admins do not request role changes.</p>
      ) : (
        <div className="grid gap-5 lg:grid-cols-2">
          <section className="admin-panel">
            <h2 className="font-display font-bold text-[16px] text-ink">Request a role change</h2>
            {pending ? (
              <p className="mt-2 text-[13.5px] text-muted">You already have a pending request. You can cancel it below.</p>
            ) : (
              <form onSubmit={submit} className="mt-2">
                <p className="text-[13.5px] text-muted">Current: {LEVEL_LABEL[admin.adminLevel]}. Requested: <b className="text-ink">{LEVEL_LABEL[other]}</b>.</p>
                <label className="admin-label mt-3" htmlFor="rq-r">Reason</label>
                <textarea id="rq-r" className="admin-input" rows={4} minLength={10} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
                <button className="admin-btn mt-4" disabled={busy || reason.trim().length < 10}>{busy ? 'Submitting…' : 'Submit request'}</button>
              </form>
            )}
          </section>
          <section>
            <h2 className="font-display font-bold text-[16px] text-ink mb-2">My requests</h2>
            <AsyncState state={state} empty={rows.length === 0 && 'You have not made any requests.'}>
              <ul className="space-y-3">
                {rows.map((r) => (
                  <li key={r._id} className="admin-panel">
                    <div className="flex flex-wrap justify-between gap-2">
                      <span className="text-[13.5px]">{LEVEL_LABEL[r.currentLevel]} → {LEVEL_LABEL[r.requestedLevel]}</span>
                      <Badge tone={statusTone(r.status)}>{r.status}</Badge>
                    </div>
                    <p className="mt-1 text-[13px] text-muted">{when(r.createdAt)} · {r.reason}</p>
                    {r.reviewerNote && <p className="mt-1 text-[13px] text-muted">Note from reviewer: {r.reviewerNote}</p>}
                    {r.status === 'PENDING' && <button type="button" className="admin-btn-quiet mt-2 !w-auto px-4" disabled={busy} onClick={() => cancel(r._id)}>Cancel request</button>}
                  </li>
                ))}
              </ul>
            </AsyncState>
          </section>
        </div>
      )}
    </ManagementShell>
  );
}