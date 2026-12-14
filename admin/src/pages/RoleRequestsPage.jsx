import { useState } from 'react';
import { api } from '../lib/api';
import { LEVEL_LABEL } from '../lib/auth';
import { useAsync } from '../components/admin/useAsync';
import ManagementShell, { AsyncState, Badge, statusTone, when } from '../components/admin/ManagementShell';

/** Super Admin's review queue for role-change requests. */
export default function RoleRequestsPage() {
  const [filter, setFilter] = useState('PENDING');
  const state = useAsync(() => api.listRoleRequests(filter), [filter]);
  const rows = state.data ?? [];
  const [open, setOpen] = useState(null);     // request being reviewed
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const decide = async (decision) => {
    setBusy(true); setMsg('');
    try {
      await api.decideRoleRequest(open._id, decision, note);
      setOpen(null); setNote(''); setMsg(`Request ${decision}.`); await state.reload();
    } catch (e) { setMsg(e.message); } finally { setBusy(false); }
  };

  return (
    <ManagementShell title="Role-change requests" subtitle="Support and Finance admins ask here; only a Super Admin decides.">
      {msg && <p className="admin-notice mb-4" role="status">{msg}</p>}
      <select className="admin-input !w-auto mb-4" aria-label="Filter by status" value={filter} onChange={(e) => setFilter(e.target.value)}>
        <option value="PENDING">Pending</option><option value="APPROVED">Approved</option>
        <option value="REJECTED">Rejected</option><option value="CANCELLED">Cancelled</option><option value="">All</option>
      </select>
      <AsyncState state={state} empty={rows.length === 0 && 'No requests here.'}>
        <ul className="space-y-3">
          {rows.map((r) => (
            <li key={r._id} className="admin-panel">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-semibold text-ink">{r.requester?.adminName ?? r.requester?.email ?? 'Unknown admin'}</p>
                  <p className="text-[13px] text-muted">{LEVEL_LABEL[r.currentLevel]} → {LEVEL_LABEL[r.requestedLevel]} · {when(r.createdAt)}</p>
                </div>
                <Badge tone={statusTone(r.status)}>{r.status}</Badge>
              </div>
              <p className="mt-2 text-[13.5px] text-ink">{r.reason}</p>
              {r.reviewerNote && <p className="mt-1 text-[13px] text-muted">Decision note: {r.reviewerNote}</p>}
              {r.status === 'PENDING' && (
                <button type="button" className="admin-btn-quiet mt-3 !w-auto px-4" onClick={() => { setOpen(r); setNote(''); }}>Review</button>
              )}
            </li>
          ))}
        </ul>
      </AsyncState>

      {open && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 px-4" role="dialog" aria-modal="true" aria-label="Review request">
          <div className="admin-panel w-full max-w-md">
            <h2 className="font-display font-bold text-[18px] text-ink">Review request</h2>
            <p className="mt-2 text-[13.5px]">{open.requester?.adminName ?? open.requester?.email}: {LEVEL_LABEL[open.currentLevel]} → <b>{LEVEL_LABEL[open.requestedLevel]}</b></p>
            <p className="mt-2 text-[13.5px] text-muted">{open.reason}</p>
            <label className="admin-label mt-4" htmlFor="rr-n">Internal decision note (optional)</label>
            <textarea id="rr-n" className="admin-input" rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
            <div className="mt-5 grid grid-cols-3 gap-2">
              <button type="button" className="admin-btn-quiet" disabled={busy} onClick={() => setOpen(null)}>Close</button>
              <button type="button" className="admin-btn-quiet" disabled={busy} onClick={() => decide('rejected')}>Reject</button>
              <button type="button" className="admin-btn" disabled={busy} onClick={() => window.confirm('Approve and change this admin\'s type now?') && decide('approved')}>Approve</button>
            </div>
          </div>
        </div>
      )}
    </ManagementShell>
  );
}