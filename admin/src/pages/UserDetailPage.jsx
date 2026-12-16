import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useAsync } from '../components/admin/useAsync';
import ManagementShell, { AsyncState, Badge, statusTone, when } from '../components/admin/ManagementShell';
import { Verification } from './UsersPage';

const Row = ({ k, children }) => (
  <div className="flex justify-between gap-4 py-2 border-b border-line last:border-0 text-[13.5px]">
    <dt className="text-muted">{k}</dt><dd className="text-ink text-right break-words">{children}</dd>
  </div>
);
const Panel = ({ title, children, wide }) => (
  <section className={`admin-panel ${wide ? 'lg:col-span-2' : ''}`}>
    <h2 className="font-display font-bold text-[16px] text-ink mb-2">{title}</h2>{children}
  </section>
);

/**
 * One creator or brand account: general account information only. Creator- and
 * brand-specific management belongs to those modules, which this page only points to.
 */
export default function UserDetailPage() {
  const { id } = useParams();
  const { admin } = useAuth();
  const canAct = admin?.adminLevel === 'super' || admin?.adminLevel === 'support';
  const state = useAsync(() => api.getUser(id), [id]);
  const u = state.data;
  const full = u && 'email' in u;                 // Finance receives the reduced view
  const [dialog, setDialog] = useState(null);      // 'suspended' | 'active'
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const apply = async () => {
    setBusy(true); setError(''); setNotice('');
    try {
      const r = await api.setUserStatus(id, dialog, reason.trim());
      setNotice(`Account is now ${r.status}.`);
      setDialog(null); setReason(''); await state.reload();
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  };

  return (
    <ManagementShell title={u?.name ?? 'User details'} subtitle={u ? `${u.type === 'creator' ? 'Creator' : 'Brand'} account` : undefined}
      actions={<Link to="/admin/users" className="admin-btn-quiet !w-auto px-4">Back to users</Link>}>
      <AsyncState state={state}>
        {u && (
          <div className="grid gap-5 lg:grid-cols-2">
            {notice && <p className="admin-notice lg:col-span-2" role="status">{notice}</p>}
            {error && <p className="admin-error lg:col-span-2" role="alert">{error}</p>}

            <Panel title="Account">
              <dl>
                <Row k="Type">{u.type === 'creator' ? 'Creator' : 'Brand'}</Row>
                <Row k="Status"><Badge tone={statusTone(u.status)}>{u.status}</Badge></Row>
                {full && <Row k="Enforcement level">{u.enforcementLevel}</Row>}
                <Row k="Verification"><Verification u={u} /></Row>
                <Row k="Registered">{when(u.createdAt)}</Row>
                {full && <Row k="Last login">{when(u.lastLoginAt)}</Row>}
              </dl>
              {canAct && (u.status === 'active' || u.status === 'restricted') && (
                <button type="button" className="admin-btn-quiet mt-4" onClick={() => setDialog('suspended')}>Suspend account</button>
              )}
              {canAct && (u.status === 'suspended' || u.status === 'restricted') && (
                <button type="button" className="admin-btn mt-4" onClick={() => setDialog('active')}>Activate account</button>
              )}
              {canAct && (u.status === 'terminated' || u.status === 'deleted') && (
                <p className="mt-4 text-[13px] text-muted">A {u.status} account cannot be changed here.</p>
              )}
              {!canAct && <p className="mt-4 text-[13px] text-muted">Your admin level has read-only access to users.</p>}
            </Panel>

            {full ? (
              <Panel title="Contact">
                <dl>
                  <Row k="Email">{u.email ?? '—'}</Row>
                  <Row k="Phone">{u.phone ?? '—'}</Row>
                  <Row k="Sign-in methods">{u.authProviders.length ? u.authProviders.join(', ') : '—'}</Row>
                </dl>
              </Panel>
            ) : <Panel title="Limited view"><p className="text-[13.5px] text-muted">Contact details are not available to your admin level.</p></Panel>}

            {full && (
              <>
                <Panel title="Profile completion">
                  <p className="text-[12.5px] text-muted mb-2">Onboarding stage: {u.onboardingStage?.replace(/_/g, ' ') ?? '—'}{u.onboardingComplete ? ' (complete)' : ''}. Checklist is derived from stored profile fields.</p>
                  <ul className="text-[13.5px] space-y-1">
                    {u.profileCompletion.map((c) => (
                      <li key={c.label} className="flex justify-between"><span>{c.label}</span><Badge tone={c.done ? 'good' : 'neutral'}>{c.done ? 'Done' : 'Missing'}</Badge></li>
                    ))}
                  </ul>
                  <p className="mt-3 text-[13px] text-muted">Connected social accounts: {u.connectedAccounts.length ? u.connectedAccounts.join(', ') : 'none'}.</p>
                </Panel>
                <Panel title={u.type === 'creator' ? 'Creator record' : 'Brand record'}>
                  <p className="text-[13.5px] text-muted">
                    {u.profileRecord
                      ? `Full ${u.type} details will be managed in ${u.type === 'creator' ? 'Creator' : 'Brand'} Management, which is not available yet.`
                      : 'No profile has been created for this account yet.'}
                  </p>
                </Panel>
                <Panel title="Status history" wide>
                  {u.statusHistory.length === 0 ? <p className="text-[13.5px] text-muted">No status changes recorded by an admin.</p> : (
                    <ul className="text-[13.5px] divide-y divide-line">
                      {u.statusHistory.map((h) => (
                        <li key={h.id} className="py-2">
                          <div className="flex flex-wrap justify-between gap-2">
                            <span>{h.from} → <b>{h.to}</b> by {h.by}</span><span className="text-muted">{when(h.at)}</span>
                          </div>
                          {h.reason && <p className="text-[13px] text-muted">Reason: {h.reason}</p>}
                        </li>
                      ))}
                    </ul>
                  )}
                </Panel>
              </>
            )}
          </div>
        )}
      </AsyncState>

      {dialog && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 px-4" role="dialog" aria-modal="true" aria-label="Confirm status change">
          <div className="admin-panel w-full max-w-md">
            <h2 className="font-display font-bold text-[18px] text-ink">{dialog === 'suspended' ? 'Suspend this account?' : 'Activate this account?'}</h2>
            <p className="mt-2 text-[13.5px] text-muted">
              {dialog === 'suspended' ? 'They lose access to Marqueiver immediately and cannot sign in until reactivated.' : 'They will be able to sign in and use Marqueiver again.'}
            </p>
            <label className="admin-label mt-4" htmlFor="us-r">Reason (optional, kept in the record)</label>
            <textarea id="us-r" className="admin-input" rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
            {error && <p className="admin-error mt-3" role="alert">{error}</p>}
            <div className="mt-5 flex gap-3">
              <button type="button" className="admin-btn-quiet flex-1" disabled={busy} onClick={() => { setDialog(null); setError(''); }}>Cancel</button>
              <button type="button" className="admin-btn flex-1" disabled={busy} onClick={apply}>{busy ? 'Saving…' : dialog === 'suspended' ? 'Suspend' : 'Activate'}</button>
            </div>
          </div>
        </div>
      )}
    </ManagementShell>
  );
}