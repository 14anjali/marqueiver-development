import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useAsync } from '../components/admin/useAsync';
import ManagementShell, { AsyncState, Badge, statusTone, when } from '../components/admin/ManagementShell';
import { PLATFORM, VERIF_TONE } from './CreatorsPage';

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
const STATE_TONE = { connected: 'good', attention: 'warn', not_connected: 'neutral', expired: 'warn', revoked: 'bad', disconnected: 'neutral', pending_selection: 'warn' };
const STATE_LABEL = { connected: 'Connected', attention: 'Needs attention', not_connected: 'Not connected', expired: 'Expired', revoked: 'Revoked', disconnected: 'Disconnected', pending_selection: 'Page not chosen' };

function Connection({ c }) {
  return (
    <div>
      <Badge tone={STATE_TONE[c.state]}>{STATE_LABEL[c.state] ?? c.state}</Badge>
      {c.note && <p className="mt-2 text-[13px] text-muted">{c.note}</p>}
    </div>
  );
}
const Meta = ({ a }) => (
  <>
    <Row k="Last synced">{a.lastSyncedAt ? when(a.lastSyncedAt) : 'No successful sync recorded'}</Row>
    <Row k="Data source">{a.dataSource}</Row>
    <Row k="Access grant expires">{a.tokenExpiresAt ? when(a.tokenExpiresAt) : '—'}</Row>
  </>
);

const TABS = ['Profile', 'Account', 'Social accounts', 'Activity', 'Related'];

/** One creator, in sections. Status changes go through the same confirmed action as User Management. */
export default function CreatorDetailPage() {
  const { id } = useParams();
  const { admin } = useAuth();
  const canAct = admin?.adminLevel === 'super' || admin?.adminLevel === 'support';
  const state = useAsync(() => api.getCreator(id), [id]);
  const c = state.data;
  const full = c && 'profile' in c;                       // Finance receives the reduced view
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

  return (
    <ManagementShell title={c?.name ?? 'Creator'} subtitle={c ? `Creator · ${c.status}` : undefined}
      actions={<Link to="/admin/users/creators" className="admin-btn-quiet !w-auto px-4">Back to creators</Link>}>
      <AsyncState state={state}>
        {c && (
          <>
            {notice && <p className="admin-notice mb-4" role="status">{notice}</p>}
            {error && !dialog && <p className="admin-error mb-4" role="alert">{error}</p>}
            <div role="tablist" aria-label="Creator sections" className="mb-4 flex flex-wrap gap-1">
              {tabs.map((t) => (
                <button key={t} role="tab" aria-selected={active === t} type="button" onClick={() => setTab(t)}
                  className={`text-[13px] font-semibold px-3 py-1.5 rounded-lg ${active === t ? 'bg-ink text-white' : 'text-muted hover:text-ink'}`}>{t}</button>
              ))}
            </div>

            {active === 'Profile' && full && (
              <div className="grid gap-5 lg:grid-cols-2">
                <Panel title="Basic profile">
                  <div className="flex items-center gap-3 mb-3">
                    {c.profile?.avatarUrl && <img src={c.profile.avatarUrl} alt="" className="h-14 w-14 rounded-full object-cover" />}
                    <div><p className="font-semibold text-ink">{c.name ?? 'Unnamed'}</p><p className="text-[13px] text-muted">{c.profile?.headline}</p></div>
                  </div>
                  {c.profile ? (
                    <dl>
                      <Row k="Bio">{c.profile.bio}</Row>
                      <Row k="Categories">{c.profile.categories.join(', ') || null}</Row>
                      <Row k="Languages">{c.profile.languages.join(', ') || null}</Row>
                      <Row k="Location">{[c.profile.location?.city, c.profile.location?.country].filter(Boolean).join(', ') || null}</Row>
                      <Row k="Public profile">{c.profile.isPublished ? 'Published' : 'Not published'}</Row>
                      <Row k="Registered">{when(c.createdAt)}</Row>
                    </dl>
                  ) : <p className="text-[13.5px] text-muted">This creator has not created a profile yet.</p>}
                </Panel>
                <Panel title="Contact">
                  <dl>
                    <Row k="Account email">{c.email}</Row><Row k="Account phone">{c.phone}</Row>
                    <Row k="Profile contact email">{c.profile?.contactEmail}</Row><Row k="Profile contact phone">{c.profile?.contactPhone}</Row>
                  </dl>
                </Panel>
                <Panel title="Profile completion">
                  <p className="text-[12.5px] text-muted mb-2">{c.completion.percent}% — derived from stored profile fields, not an approved rule.</p>
                  <ul className="text-[13.5px] space-y-1">
                    {c.completion.items.map((i) => <li key={i.label} className="flex justify-between"><span>{i.label}</span><Badge tone={i.done ? 'good' : 'neutral'}>{i.done ? 'Done' : 'Missing'}</Badge></li>)}
                  </ul>
                </Panel>
                {c.profile?.declaredSocials?.length > 0 && (
                  <Panel title="Self-declared social handles">
                    <p className="text-[12.5px] text-muted mb-2">Entered by the creator. These are not verified by a connection.</p>
                    <ul className="text-[13.5px] space-y-1">
                      {c.profile.declaredSocials.map((s) => <li key={`${s.platform}${s.handle}`} className="flex justify-between"><span>{s.platform} · {s.handle}</span><span className="text-muted">{num(s.followers)} · {s.dataSource === 'connected' ? 'connected' : 'self-reported'}</span></li>)}
                    </ul>
                  </Panel>
                )}
              </div>
            )}

            {active === 'Account' && (
              <div className="grid gap-5 lg:grid-cols-2">
                <Panel title="Status">
                  <dl>
                    <Row k="Status"><Badge tone={statusTone(c.status)}>{c.status}</Badge></Row>
                    {full && <Row k="Enforcement level">{c.enforcementLevel}</Row>}
                    {full && <Row k="Email">{c.emailVerified ? 'Verified' : 'Unverified'}</Row>}
                    {full && <Row k="Phone">{c.phoneVerified ? 'Verified' : 'Unverified'}</Row>}
                    {full && <Row k="Sign-in methods">{c.authProviders.join(', ') || null}</Row>}
                    {full && <Row k="Last login">{c.lastLoginAt ? when(c.lastLoginAt) : null}</Row>}
                    <Row k="Registered">{when(c.createdAt)}</Row>
                  </dl>
                  {canAct && (c.status === 'active' || c.status === 'restricted') && <button type="button" className="admin-btn-quiet mt-4" onClick={() => setDialog('suspended')}>Suspend account</button>}
                  {canAct && (c.status === 'suspended' || c.status === 'restricted') && <button type="button" className="admin-btn mt-4" onClick={() => setDialog('active')}>Activate account</button>}
                  {canAct && (c.status === 'terminated' || c.status === 'deleted') && <p className="mt-4 text-[13px] text-muted">A {c.status} account cannot be changed here.</p>}
                  {!canAct && <p className="mt-4 text-[13px] text-muted">Your admin level has read-only access.</p>}
                </Panel>
                <Panel title="Verification">
                  <p className="mb-2"><Badge tone={VERIF_TONE[c.verification.overall]}>{c.verification.overall === 'none' ? 'No verification records' : c.verification.overall}</Badge></p>
                  {full && (c.verification.records.length === 0 ? <p className="text-[13.5px] text-muted">Nothing submitted.</p> : (
                    <ul className="text-[13.5px] space-y-1">
                      {c.verification.records.map((v) => <li key={v.kind} className="flex justify-between"><span>{v.kind}</span><span><Badge tone={VERIF_TONE[v.status]}>{v.status}</Badge> <span className="text-muted">{when(v.at)}</span></span></li>)}
                    </ul>
                  ))}
                  <p className="mt-3 text-[12.5px] text-muted">Decisions are made in Verification &amp; Approval, not here.</p>
                </Panel>
                {full && (
                  <Panel title="Status history" wide>
                    {c.statusHistory.length === 0 ? <p className="text-[13.5px] text-muted">No status changes recorded by an admin.</p> : (
                      <ul className="text-[13.5px] divide-y divide-line">
                        {c.statusHistory.map((h) => (
                          <li key={h.id} className="py-2"><div className="flex flex-wrap justify-between gap-2"><span>{h.from} → <b>{h.to}</b> by {h.by}</span><span className="text-muted">{when(h.at)}</span></div>
                            {h.reason && <p className="text-[13px] text-muted">Reason: {h.reason}</p>}</li>
                        ))}
                      </ul>
                    )}
                  </Panel>
                )}
              </div>
            )}

            {active === 'Social accounts' && full && (
              <div className="grid gap-5 lg:grid-cols-2">
                <Panel title="Instagram">
                  <Connection c={c.social.instagram} />
                  {c.social.instagram.account && (
                    <dl className="mt-3">
                      <Row k="Username">{c.social.instagram.account.username && `@${c.social.instagram.account.username}`}</Row>
                      <Row k="Name">{c.social.instagram.account.displayName}</Row>
                      <Row k="Account ID">{c.social.instagram.account.igUserId}</Row>
                      <Row k="Account type">{c.social.instagram.account.accountType}</Row>
                      <Row k="Followers">{num(c.social.instagram.account.followers)}</Row>
                      <Row k="Following">{num(c.social.instagram.account.following)}</Row>
                      <Row k="Posts">{num(c.social.instagram.account.mediaCount)}</Row>
                      <Row k="Reach">{num(c.social.instagram.account.reach)}</Row>
                      <Meta a={c.social.instagram.account} />
                    </dl>
                  )}
                </Panel>
                <Panel title="YouTube">
                  <Connection c={c.social.youtube} />
                  {c.social.youtube.channels.map((ch) => (
                    <dl key={ch.youtubeChannelId} className="mt-3">
                      <Row k="Channel">{ch.title}</Row><Row k="Channel ID">{ch.youtubeChannelId}</Row><Row k="Custom URL">{ch.customUrl}</Row>
                      <Row k="Subscribers">{num(ch.subscriberCount)}</Row><Row k="Views">{num(ch.viewCount)}</Row><Row k="Videos">{num(ch.videoCount)}</Row>
                      <Row k="Connection"><Badge tone={STATE_TONE[ch.connection.state]}>{STATE_LABEL[ch.connection.state]}</Badge></Row>
                      <Meta a={ch} />
                    </dl>
                  ))}
                </Panel>
                <Panel title="Facebook" wide>
                  <Connection c={c.social.facebook} />
                  {c.social.facebook.pages.length > 0 && <p className="mt-3 text-[12.5px] text-muted">{c.social.facebook.pages.length} page record(s). The primary Page is marked.</p>}
                  <div className="mt-2 grid gap-4 lg:grid-cols-2">
                    {c.social.facebook.pages.map((p) => (
                      <dl key={p.facebookPageId ?? p.name} className="rounded-xl border border-line p-3">
                        <Row k="Page">{p.name} {p.isPrimary && <Badge tone="good">Primary</Badge>}</Row>
                        <Row k="Page ID">{p.facebookPageId}</Row><Row k="Connected as">{p.facebookUserName}</Row><Row k="Category">{p.category}</Row>
                        <Row k="Followers">{num(p.followersCount)}</Row><Row k="Likes">{num(p.likesCount)}</Row>
                        <Row k="Connection"><Badge tone={STATE_TONE[p.connection.state]}>{STATE_LABEL[p.connection.state]}</Badge></Row>
                        <Meta a={p} />
                        {p.recentPosts?.length > 0 && <Row k="Recent posts stored">{p.recentPosts.length}</Row>}
                      </dl>
                    ))}
                  </div>
                </Panel>
                <p className="lg:col-span-2 text-[12.5px] text-muted">
                  Shown as last stored by the platform. No sync error text is recorded, so a failing sync appears only as an expired or revoked connection. No credentials are ever shown here.
                </p>
              </div>
            )}

            {active === 'Activity' && full && (
              <Panel title="Recorded activity">
                {c.activity.length === 0 ? <p className="text-[13.5px] text-muted">Nothing recorded.</p> : (
                  <ul className="text-[13.5px] divide-y divide-line">
                    {c.activity.map((a, i) => <li key={i} className="py-2 flex flex-wrap justify-between gap-2"><span>{a.label}</span><span className="text-muted">{when(a.at)}</span></li>)}
                  </ul>
                )}
                <p className="mt-3 text-[12.5px] text-muted">Built from timestamps the platform stores. Profile edits are not logged individually.</p>
              </Panel>
            )}

            {active === 'Related' && (
              <div className="grid gap-5 lg:grid-cols-2">
                <Panel title="Collaborations"><Counts data={c.context.collaborations} empty="No collaborations." /></Panel>
                {c.context.applications && <Panel title="Applications"><Counts data={c.context.applications} empty="No applications." /></Panel>}
                {c.context.payouts && (
                  <Panel title="Payout status">
                    {Object.keys(c.context.payouts).length === 0 ? <p className="text-[13.5px] text-muted">No payouts.</p> : (
                      <ul className="text-[13.5px] space-y-1">
                        {Object.entries(c.context.payouts).map(([k, v]) => <li key={k} className="flex justify-between"><span>{k}</span><span>{v.count} · ₹{num(v.net)}</span></li>)}
                      </ul>
                    )}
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
            <h2 className="font-display font-bold text-[18px] text-ink">{dialog === 'suspended' ? 'Suspend this creator?' : 'Activate this creator?'}</h2>
            <p className="mt-2 text-[13.5px] text-muted">{dialog === 'suspended' ? 'They lose access to Marqueiver immediately and cannot sign in until reactivated.' : 'They will be able to sign in and use Marqueiver again.'}</p>
            <label className="admin-label mt-4" htmlFor="cd-r">Reason (optional, kept in the record)</label>
            <textarea id="cd-r" className="admin-input" rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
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