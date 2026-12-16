import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useAsync } from '../components/admin/useAsync';
import ManagementShell, { AsyncState, Badge, statusTone, when } from '../components/admin/ManagementShell';
import { VERIF_TONE } from './CreatorsPage';

const Row = ({ k, children }) => (
  <div className="flex justify-between gap-4 py-2 border-b border-line last:border-0 text-[13.5px]">
    <dt className="text-muted">{k}</dt><dd className="text-ink text-right break-words">{children ?? '—'}</dd>
  </div>
);
const Panel = ({ title, children, wide }) => (
  <section className={`admin-panel ${wide ? 'lg:col-span-2' : ''}`}>
    <h2 className="font-display font-bold text-[16px] text-ink mb-2">{title}</h2>{children}
  </section>
);
const num = (v) => (v == null ? '—' : Number(v).toLocaleString('en-IN'));
const TABS = ['Profile', 'Account', 'Activity', 'Related'];

/** One brand, in sections. Status changes go through the same confirmed action as User Management. */
export default function BrandDetailPage() {
  const { id } = useParams();
  const { admin } = useAuth();
  const canAct = admin?.adminLevel === 'super' || admin?.adminLevel === 'support';
  const state = useAsync(() => api.getBrand(id), [id]);
  const b = state.data;
  const full = b && 'profile' in b;                         // Finance receives the reduced view
  const tabs = full ? TABS : ['Account', 'Related'];
  const [tab, setTab] = useState(null);
  const active = tabs.includes(tab) ? tab : tabs[0];
  const [dialog, setDialog] = useState(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const apply = async () => {
    setBusy(true); setError(''); setNotice('');
    try {
      const r = await api.setUserStatus(id, dialog, reason.trim());
      setNotice(`Account is now ${r.status}.`); setDialog(null); setReason(''); await state.reload();
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  const p = b?.profile;

  return (
    <ManagementShell title={b?.name ?? 'Brand'} subtitle={b ? `Brand · ${b.status}` : undefined}
      actions={<Link to="/admin/users/brands" className="admin-btn-quiet !w-auto px-4">Back to brands</Link>}>
      <AsyncState state={state}>
        {b && (
          <>
            {notice && <p className="admin-notice mb-4" role="status">{notice}</p>}
            {error && !dialog && <p className="admin-error mb-4" role="alert">{error}</p>}
            <div role="tablist" aria-label="Brand sections" className="mb-4 flex flex-wrap gap-1">
              {tabs.map((t) => (
                <button key={t} role="tab" aria-selected={active === t} type="button" onClick={() => setTab(t)}
                  className={`text-[13px] font-semibold px-3 py-1.5 rounded-lg ${active === t ? 'bg-ink text-white' : 'text-muted hover:text-ink'}`}>{t}</button>
              ))}
            </div>

            {active === 'Profile' && full && (
              <div className="grid gap-5 lg:grid-cols-2">
                <Panel title="Brand profile">
                  <div className="flex items-center gap-3 mb-3">
                    {p?.logo && <img src={p.logo} alt="" className="h-14 w-14 rounded-xl object-cover" />}
                    <div><p className="font-semibold text-ink">{b.name ?? 'Unnamed'}</p><p className="text-[13px] text-muted">{p?.tagline}</p></div>
                  </div>
                  {p ? (
                    <dl>
                      <Row k="About">{p.about}</Row><Row k="Industry">{p.industry}</Row>
                      <Row k="Categories">{p.categories.join(', ') || null}</Row><Row k="Business type">{p.businessType}</Row>
                      <Row k="Company size">{p.companySize}</Row><Row k="Founded">{p.foundedYear}</Row>
                      <Row k="Website">{p.website}</Row>
                      <Row k="Location">{[p.location?.city, p.location?.country].filter(Boolean).join(', ') || null}</Row>
                      <Row k="Business address">{p.address}</Row><Row k="Registered">{when(b.createdAt)}</Row>
                    </dl>
                  ) : <p className="text-[13.5px] text-muted">This brand has not created a profile yet.</p>}
                </Panel>
                <Panel title="Contact">
                  <dl>
                    <Row k="Contact person">{p?.contactPerson}</Row>
                    <Row k="Account email">{b.email}</Row><Row k="Account phone">{b.phone}</Row>
                    <Row k="Profile contact email">{p?.contactEmail}</Row><Row k="Profile contact phone">{p?.contactPhone}</Row>
                  </dl>
                </Panel>
                <Panel title="Profile completion">
                  <p className="text-[12.5px] text-muted mb-2">{b.completion.percent}% — derived from stored profile fields, not an approved rule.</p>
                  <ul className="text-[13.5px] space-y-1">
                    {b.completion.items.map((i) => <li key={i.label} className="flex justify-between"><span>{i.label}</span><Badge tone={i.done ? 'good' : 'neutral'}>{i.done ? 'Done' : 'Missing'}</Badge></li>)}
                  </ul>
                </Panel>
                {p?.socialLinks?.length > 0 && (
                  <Panel title="Social links">
                    <p className="text-[12.5px] text-muted mb-2">Entered by the brand and not checked by a connection.</p>
                    <ul className="text-[13.5px] space-y-1">{p.socialLinks.map((s) => <li key={`${s.platform}${s.handle}`}>{s.platform} · {s.handle}</li>)}</ul>
                  </Panel>
                )}
              </div>
            )}

            {active === 'Account' && (
              <div className="grid gap-5 lg:grid-cols-2">
                <Panel title="Status">
                  <dl>
                    <Row k="Status"><Badge tone={statusTone(b.status)}>{b.status}</Badge></Row>
                    {full && <Row k="Enforcement level">{b.enforcementLevel}</Row>}
                    {full && <Row k="Email">{b.emailVerified ? 'Verified' : 'Unverified'}</Row>}
                    {full && <Row k="Phone">{b.phoneVerified ? 'Verified' : 'Unverified'}</Row>}
                    {full && <Row k="Sign-in methods">{b.authProviders.join(', ') || null}</Row>}
                    {full && <Row k="Last login">{b.lastLoginAt ? when(b.lastLoginAt) : null}</Row>}
                    <Row k="Registered">{when(b.createdAt)}</Row>
                  </dl>
                  {canAct && (b.status === 'active' || b.status === 'restricted') && <button type="button" className="admin-btn-quiet mt-4" onClick={() => setDialog('suspended')}>Suspend account</button>}
                  {canAct && (b.status === 'suspended' || b.status === 'restricted') && <button type="button" className="admin-btn mt-4" onClick={() => setDialog('active')}>Activate account</button>}
                  {canAct && (b.status === 'terminated' || b.status === 'deleted') && <p className="mt-4 text-[13px] text-muted">A {b.status} account cannot be changed here.</p>}
                  {!canAct && <p className="mt-4 text-[13px] text-muted">Your admin level has read-only access.</p>}
                </Panel>
                <Panel title="Verification">
                  <p className="mb-2"><Badge tone={VERIF_TONE[b.verification.overall]}>{b.verification.overall === 'none' ? 'No verification records' : b.verification.overall}</Badge></p>
                  {full && (b.verification.records.length === 0 ? <p className="text-[13.5px] text-muted">Nothing submitted.</p> : (
                    <ul className="text-[13.5px] space-y-1">
                      {b.verification.records.map((v) => <li key={v.kind} className="flex justify-between"><span>{v.kind}</span><span><Badge tone={VERIF_TONE[v.status]}>{v.status}</Badge> <span className="text-muted">{when(v.at)}</span></span></li>)}
                    </ul>
                  ))}
                  <p className="mt-3 text-[12.5px] text-muted">Decisions are made in Verification &amp; Approval, not here.</p>
                </Panel>
                {full && (
                  <Panel title="Status history" wide>
                    {b.statusHistory.length === 0 ? <p className="text-[13.5px] text-muted">No status changes recorded by an admin.</p> : (
                      <ul className="text-[13.5px] divide-y divide-line">
                        {b.statusHistory.map((h) => (
                          <li key={h.id} className="py-2"><div className="flex flex-wrap justify-between gap-2"><span>{h.from} → <b>{h.to}</b> by {h.by}</span><span className="text-muted">{when(h.at)}</span></div>
                            {h.reason && <p className="text-[13px] text-muted">Reason: {h.reason}</p>}</li>
                        ))}
                      </ul>
                    )}
                  </Panel>
                )}
              </div>
            )}

            {active === 'Activity' && full && (
              <Panel title="Recorded activity">
                {b.activity.length === 0 ? <p className="text-[13.5px] text-muted">Nothing recorded.</p> : (
                  <ul className="text-[13.5px] divide-y divide-line">
                    {b.activity.map((a, i) => <li key={i} className="py-2 flex flex-wrap justify-between gap-2"><span>{a.label}</span><span className="text-muted">{when(a.at)}</span></li>)}
                  </ul>
                )}
                <p className="mt-3 text-[12.5px] text-muted">Built from timestamps the platform stores. Profile edits are not logged individually.</p>
              </Panel>
            )}

            {active === 'Related' && (
              <div className="grid gap-5 lg:grid-cols-2">
                {b.context.campaigns && <Panel title="Campaigns by status"><Counts data={b.context.campaigns} empty="No campaigns." /></Panel>}
                <Panel title="Collaborations"><Counts data={b.context.collaborations} empty="No collaborations." /></Panel>
                {b.context.applicationsReceived && <Panel title="Applications received"><Counts data={b.context.applicationsReceived} empty="No applications." /></Panel>}
                {b.context.escrowPayments && (
                  <Panel title="Escrow payments">
                    {Object.keys(b.context.escrowPayments).length === 0 ? <p className="text-[13.5px] text-muted">No escrow payments.</p> : (
                      <ul className="text-[13.5px] space-y-1">
                        {Object.entries(b.context.escrowPayments).map(([k, v]) => <li key={k} className="flex justify-between"><span>{k}</span><span>{v.count} · ₹{num(v.total)}</span></li>)}
                      </ul>
                    )}
                  </Panel>
                )}
                {b.context.recentCampaigns?.length > 0 && (
                  <Panel title="Recent campaigns" wide>
                    <ul className="text-[13.5px] divide-y divide-line">
                      {b.context.recentCampaigns.map((c) => (
                        <li key={c.id} className="py-2 flex flex-wrap justify-between gap-2"><span>{c.title}</span>
                          <span><Badge tone={c.status === 'open' ? 'good' : 'neutral'}>{c.status.replace(/_/g, ' ')}</Badge>{c.budget != null && <span className="ml-2 text-muted">₹{num(c.budget)}</span>} <span className="text-muted">{when(c.createdAt)}</span></span></li>
                      ))}
                    </ul>
                  </Panel>
                )}
                <Panel title="Support tickets"><p className="text-[13.5px] text-muted">Not available yet: there is no ticket system on the platform.</p></Panel>
                <p className="lg:col-span-2 text-[12.5px] text-muted">Read-only counts. Campaign, collaboration and finance detail belong to their own modules.</p>
              </div>
            )}
          </>
        )}
      </AsyncState>

      {dialog && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 px-4" role="dialog" aria-modal="true" aria-label="Confirm status change">
          <div className="admin-panel w-full max-w-md">
            <h2 className="font-display font-bold text-[18px] text-ink">{dialog === 'suspended' ? 'Suspend this brand?' : 'Activate this brand?'}</h2>
            <p className="mt-2 text-[13.5px] text-muted">{dialog === 'suspended' ? 'They lose access to Marqueiver immediately and cannot sign in until reactivated.' : 'They will be able to sign in and use Marqueiver again.'}</p>
            <label className="admin-label mt-4" htmlFor="bd-r">Reason (optional, kept in the record)</label>
            <textarea id="bd-r" className="admin-input" rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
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

function Counts({ data, empty }) {
  const rows = Object.entries(data ?? {});
  if (!rows.length) return <p className="text-[13.5px] text-muted">{empty}</p>;
  return <ul className="text-[13.5px] space-y-1">{rows.map(([k, v]) => <li key={k} className="flex justify-between"><span>{k.replace(/_/g, ' ')}</span><span>{v}</span></li>)}</ul>;
}