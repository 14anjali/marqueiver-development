import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useAsync } from '../components/admin/useAsync';
import ManagementShell, { AsyncState, Badge, statusTone, when } from '../components/admin/ManagementShell';
import { Avatar, Card, ConfirmDialog, Kv, Tabs, Timeline } from '../components/admin/ui';
import { VERIF_TONE } from './CreatorsPage';

const num = (v) => (v == null ? '—' : Number(v).toLocaleString('en-IN'));
const TABS = ['Profile', 'Account', 'Activity', 'Related'];

/** One brand: a profile header, then organised sections. Status changes use the same confirmed action as User Management. */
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
  const canSuspend = canAct && b && (b.status === 'active' || b.status === 'restricted');
  const canActivate = canAct && b && (b.status === 'suspended' || b.status === 'restricted');

  return (
    <ManagementShell title={b?.name ?? 'Brand'} subtitle={b ? 'Brand account' : undefined}
      actions={<Link to="/admin/users/brands" className="admin-btn-quiet">← All brands</Link>}>
      <AsyncState state={state}>
        {b && (
          <>
            {notice && <p className="admin-notice !border-jade-100 !bg-jade-50 !text-jade-700 mb-4" role="status">{notice}</p>}
            {error && !dialog && <p className="admin-error mb-4" role="alert">{error}</p>}

            <section className="admin-surface overflow-hidden mb-6">
              <div className="h-20 sm:h-24 bg-brand-grad opacity-90" aria-hidden="true" />
              <div className="relative px-5 sm:px-6 pb-5 flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-start gap-4 min-w-0">
                  <div className="-mt-9 rounded-2xl bg-white p-1 shadow-raised shrink-0"><Avatar src={p?.logo} name={b.name} square size={72} /></div>
                  <div className="pt-3 min-w-0">
                    <h2 className="font-display font-extrabold text-[1.35rem] tracking-tight text-ink truncate">{b.name ?? 'Unnamed brand'}</h2>
                    {p?.tagline && <p className="text-[13px] text-muted">{p.tagline}</p>}
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <Badge tone={statusTone(b.status)}>{b.status}</Badge>
                      <Badge tone={VERIF_TONE[b.verification.overall]}>{b.verification.overall === 'none' ? 'no verification records' : `verification ${b.verification.overall}`}</Badge>
                      {p?.industry && <Badge tone="brand">{p.industry}</Badge>}
                    </div>
                  </div>
                </div>
                {(canSuspend || canActivate) && (
                  <div className="flex gap-2 pt-3">
                    {canSuspend && <button type="button" className="admin-btn-danger" onClick={() => setDialog('suspended')}>Suspend account</button>}
                    {canActivate && <button type="button" className="admin-btn !w-auto px-5 !py-2.5" onClick={() => setDialog('active')}>Activate account</button>}
                  </div>
                )}
              </div>
              {full && (
                <dl className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-line border-t border-line">
                  {[['Registered', when(b.createdAt)], ['Last login', b.lastLoginAt ? when(b.lastLoginAt) : '—'], ['Profile completion', `${b.completion.percent}%`],
                    ['Location', [p?.location?.city, p?.location?.country].filter(Boolean).join(', ') || '—']].map(([k, v]) => (
                    <div key={k} className="bg-white px-5 py-3"><dt className="text-[11.5px] uppercase tracking-wider text-muted font-semibold">{k}</dt><dd className="mt-0.5 text-[13.5px] text-ink">{v}</dd></div>
                  ))}
                </dl>
              )}
            </section>

            <Tabs tabs={tabs} active={active} onChange={setTab} label="Brand sections" />

            {active === 'Profile' && full && (
              <div className="grid gap-5 lg:grid-cols-2">
                <Card title="Brand profile">
                  {p ? (
                    <dl>
                      <Kv k="About">{p.about}</Kv><Kv k="Industry">{p.industry}</Kv>
                      <Kv k="Categories">{p.categories.join(', ') || null}</Kv><Kv k="Business type">{p.businessType}</Kv>
                      <Kv k="Company size">{p.companySize}</Kv><Kv k="Founded">{p.foundedYear}</Kv>
                      <Kv k="Website">{p.website && <a className="admin-link-cta" href={p.website} target="_blank" rel="noreferrer noopener">{p.website}</a>}</Kv>
                      <Kv k="Business address">{p.address}</Kv>
                    </dl>
                  ) : <p className="text-[13.5px] text-muted">This brand has not created a profile yet.</p>}
                </Card>
                <Card title="Contact">
                  <dl>
                    <Kv k="Contact person">{p?.contactPerson}</Kv>
                    <Kv k="Account email">{b.email}</Kv><Kv k="Account phone">{b.phone}</Kv>
                    <Kv k="Profile contact email">{p?.contactEmail}</Kv><Kv k="Profile contact phone">{p?.contactPhone}</Kv>
                  </dl>
                </Card>
                <Card title="Profile completion" aside={<Badge tone="brand">{b.completion.percent}%</Badge>}>
                  <div className="h-2 rounded-full bg-lilac overflow-hidden mb-3"><div className="h-full bg-brand-grad" style={{ width: `${b.completion.percent}%` }} /></div>
                  <ul className="text-[13.5px] space-y-1.5">
                    {b.completion.items.map((i) => <li key={i.label} className="flex justify-between"><span>{i.label}</span><Badge tone={i.done ? 'good' : 'neutral'}>{i.done ? 'Done' : 'Missing'}</Badge></li>)}
                  </ul>
                  <p className="mt-3 text-[12px] text-muted">Derived from stored profile fields; not an approved completion rule.</p>
                </Card>
                {p?.socialLinks?.length > 0 && (
                  <Card title="Social links">
                    <p className="text-[12.5px] text-muted mb-2">Entered by the brand; not checked by a connection.</p>
                    <ul className="text-[13.5px] space-y-1.5">{p.socialLinks.map((s) => <li key={`${s.platform}${s.handle}`} className="flex justify-between"><span>{s.platform}</span><span className="text-muted">{s.handle}</span></li>)}</ul>
                  </Card>
                )}
              </div>
            )}

            {active === 'Account' && (
              <div className="grid gap-5 lg:grid-cols-2">
                <Card title="Account status">
                  <dl>
                    <Kv k="Status"><Badge tone={statusTone(b.status)}>{b.status}</Badge></Kv>
                    {full && <Kv k="Enforcement level">{b.enforcementLevel}</Kv>}
                    {full && <Kv k="Email">{b.emailVerified ? 'Verified' : 'Unverified'}</Kv>}
                    {full && <Kv k="Phone">{b.phoneVerified ? 'Verified' : 'Unverified'}</Kv>}
                    {full && <Kv k="Sign-in methods">{b.authProviders.join(', ') || null}</Kv>}
                    <Kv k="Registered">{when(b.createdAt)}</Kv>
                  </dl>
                  {(b.status === 'terminated' || b.status === 'deleted') && <p className="mt-3 text-[13px] text-muted">A {b.status} account cannot be changed here.</p>}
                  {!canAct && <p className="mt-3 text-[13px] text-muted">Your admin level has read-only access.</p>}
                </Card>
                <Card title="Verification">
                  <p className="mb-3"><Badge tone={VERIF_TONE[b.verification.overall]}>{b.verification.overall === 'none' ? 'No verification records' : b.verification.overall}</Badge></p>
                  {full && (b.verification.records.length === 0 ? <p className="text-[13.5px] text-muted">Nothing submitted.</p> : (
                    <ul className="text-[13.5px] space-y-2">
                      {b.verification.records.map((v) => <li key={v.kind} className="flex justify-between gap-3"><span className="capitalize">{v.kind}</span><span className="text-right"><Badge tone={VERIF_TONE[v.status]}>{v.status}</Badge> <span className="block text-[12px] text-muted">{when(v.at)}</span></span></li>)}
                    </ul>
                  ))}
                  <p className="mt-3 text-[12px] text-muted">Decisions are made in Verification &amp; Approval, not here.</p>
                </Card>
                {full && (
                  <Card title="Status history" wide>
                    <Timeline empty="No status changes recorded by an admin."
                      items={b.statusHistory.map((h) => ({ id: h.id, label: `${h.from} → ${h.to} by ${h.by}`, detail: h.reason ? `Reason: ${h.reason}` : null, at: when(h.at) }))} />
                  </Card>
                )}
              </div>
            )}

            {active === 'Activity' && full && (
              <Card title="Recorded activity">
                <Timeline empty="Nothing recorded." items={b.activity.map((a) => ({ label: a.label, at: when(a.at) }))} />
                <p className="mt-4 text-[12px] text-muted">Built from timestamps the platform stores. Profile edits are not logged individually.</p>
              </Card>
            )}

            {active === 'Related' && (
              <div className="grid gap-5 lg:grid-cols-2">
                {b.context.campaigns && <Card title="Campaigns by status"><Counts data={b.context.campaigns} empty="No campaigns." /></Card>}
                <Card title="Collaborations"><Counts data={b.context.collaborations} empty="No collaborations." /></Card>
                {b.context.applicationsReceived && <Card title="Applications received"><Counts data={b.context.applicationsReceived} empty="No applications." /></Card>}
                {b.context.escrowPayments && (
                  <Card title="Escrow payments">
                    {Object.keys(b.context.escrowPayments).length === 0 ? <p className="text-[13.5px] text-muted">No escrow payments.</p> : (
                      <ul className="text-[13.5px] space-y-1.5">
                        {Object.entries(b.context.escrowPayments).map(([k, v]) => <li key={k} className="flex justify-between"><span>{k.replace(/_/g, ' ')}</span><span className="text-money-700 font-semibold admin-tnum">{v.count} · ₹{num(v.total)}</span></li>)}
                      </ul>
                    )}
                  </Card>
                )}
                {b.context.recentCampaigns?.length > 0 && (
                  <Card title="Recent campaigns" wide>
                    <ul className="text-[13.5px] divide-y divide-line">
                      {b.context.recentCampaigns.map((c) => (
                        <li key={c.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2"><span className="font-medium text-ink">{c.title}</span>
                          <span className="flex items-center gap-2"><Badge tone={c.status === 'open' ? 'good' : 'neutral'}>{c.status.replace(/_/g, ' ')}</Badge>{c.budget != null && <span className="text-money-700 font-semibold admin-tnum">₹{num(c.budget)}</span>}<span className="text-muted text-[12px]">{when(c.createdAt)}</span></span></li>
                      ))}
                    </ul>
                  </Card>
                )}
                <Card title="Support tickets"><p className="text-[13.5px] text-muted">Not available yet: there is no ticket system on the platform.</p></Card>
                <p className="lg:col-span-2 text-[12px] text-muted">Read-only counts. Campaign, collaboration and finance detail belong to their own modules.</p>
              </div>
            )}
          </>
        )}
      </AsyncState>

      <ConfirmDialog open={Boolean(dialog)} busy={busy} error={error} tone={dialog === 'suspended' ? 'danger' : 'brand'}
        title={dialog === 'suspended' ? 'Suspend this brand?' : 'Activate this brand?'}
        body={dialog === 'suspended' ? 'They lose access to Marqueiver immediately and cannot sign in until reactivated.' : 'They will be able to sign in and use Marqueiver again.'}
        confirmLabel={dialog === 'suspended' ? 'Suspend' : 'Activate'} onConfirm={apply}
        onCancel={() => { setDialog(null); setError(''); }}>
        <label className="admin-label mt-4" htmlFor="bd-r">Reason (optional, kept in the record)</label>
        <textarea id="bd-r" className="admin-input" rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
      </ConfirmDialog>
    </ManagementShell>
  );
}

function Counts({ data, empty }) {
  const rows = Object.entries(data ?? {});
  if (!rows.length) return <p className="text-[13.5px] text-muted">{empty}</p>;
  return <ul className="text-[13.5px] space-y-1.5">{rows.map(([k, v]) => <li key={k} className="flex justify-between"><span className="capitalize">{k.replace(/_/g, ' ')}</span><span className="font-semibold text-ink admin-tnum">{v}</span></li>)}</ul>;
}