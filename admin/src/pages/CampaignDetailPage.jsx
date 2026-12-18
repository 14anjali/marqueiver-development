import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useAsync } from '../components/admin/useAsync';
import ManagementShell, { AsyncState, Badge, when } from '../components/admin/ManagementShell';
import { Avatar, Card, ConfirmDialog, Kv, Tabs, Timeline } from '../components/admin/ui';
import { CAMPAIGN_LABEL, CAMPAIGN_TONE, rupees } from './CampaignsPage';

const TABS = ['Overview', 'Timeline & status', 'Creators', 'Activity'];
const APP_TONE = { selected: 'good', shortlisted: 'brand', under_review: 'warn', applied: 'neutral', rejected: 'bad', withdrawn: 'neutral' };
const label = (s) => String(s).replace(/_/g, ' ');
const List = ({ items }) => (items?.length ? <p className="text-[13.5px] text-ink">{items.join(', ')}</p> : <p className="text-[13.5px] text-muted">—</p>);

/** One campaign: overview, lifecycle, creator participation and recorded activity. Read-only except the platform's own legacy decision. */
export default function CampaignDetailPage() {
  const { id } = useParams();
  const { admin } = useAuth();
  const money = admin?.adminLevel === 'super';
  const state = useAsync(() => api.getCampaign(id), [id]);
  const c = state.data;
  const [tab, setTab] = useState('Overview');
  const [dialog, setDialog] = useState(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const decide = async () => {
    if (dialog === 'rejected' && !reason.trim()) { setError('Tell the brand what to change; it is shown to them.'); return; }
    setBusy(true); setError('');
    try {
      await api.decideCampaign(id, dialog, reason.trim());
      setNotice(dialog === 'approved' ? 'Campaign approved and now live. The brand has been notified.' : 'Campaign rejected. The brand has been notified.');
      setDialog(null); setReason(''); await state.reload();
    } catch (e) { setError(e.message); if (e.status === 422) await state.reload(); } finally { setBusy(false); }
  };
  const o = c?.overview; const p = c?.participation; const t = c?.timeline;

  return (
    <ManagementShell title={c?.title ?? 'Campaign'} subtitle={c ? `by ${c.brand.name ?? 'an unnamed brand'}` : undefined}
      actions={<Link to="/admin/campaigns" className="admin-btn-quiet">← All campaigns</Link>}>
      <AsyncState state={state}>
        {c && (
          <>
            {notice && <p className="admin-notice !border-jade-100 !bg-jade-50 !text-jade-700 mb-4" role="status">{notice}</p>}

            <section className="admin-surface overflow-hidden mb-6">
              <div className="h-16 bg-brand-grad opacity-90" aria-hidden="true" />
              <div className="relative px-5 sm:px-6 pb-5 flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-start gap-4 min-w-0">
                  <div className="-mt-7 rounded-2xl bg-white p-1 shadow-raised shrink-0"><Avatar src={c.brand.logo} name={c.brand.name} square size={60} /></div>
                  <div className="pt-2 min-w-0">
                    <h2 className="font-display font-extrabold text-[1.25rem] tracking-tight text-ink">{c.title}</h2>
                    <Link to={`/admin/users/brands/${c.brand.id}`} className="text-[13px]">{c.brand.name ?? 'Unnamed brand'}</Link>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <Badge tone={CAMPAIGN_TONE[c.status]}>{CAMPAIGN_LABEL[c.status] ?? c.status}</Badge>
                      {o.category && <Badge tone="brand">{o.category}</Badge>}
                      {o.platforms.map((x) => <Badge key={x} tone="neutral">{x}</Badge>)}
                    </div>
                  </div>
                </div>
                {c.actions.canDecide && (
                  <div className="flex gap-2 pt-2">
                    <button type="button" className="admin-btn-danger" onClick={() => { setError(''); setDialog('rejected'); }}>Reject</button>
                    <button type="button" className="admin-btn !w-auto px-5 !py-2.5" onClick={() => { setError(''); setDialog('approved'); }}>Approve</button>
                  </div>
                )}
              </div>
              <dl className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-line border-t border-line">
                {[['Applications', p.total], ['Selected creators', p.selected], ['Collaborations', p.collaborations.total],
                  [money ? 'Budget per creator' : 'Creators wanted', money ? rupees(c.commercials.budget) : c.commercials.creatorCount]].map(([k, v]) => (
                  <div key={k} className="bg-white px-5 py-3"><dt className="text-[11.5px] uppercase tracking-wider text-muted font-semibold">{k}</dt><dd className="mt-0.5 text-[15px] font-semibold text-ink admin-tnum">{v}</dd></div>
                ))}
              </dl>
            </section>

            <Tabs tabs={TABS} active={tab} onChange={setTab} label="Campaign sections" />

            {tab === 'Overview' && (
              <div className="grid gap-5 lg:grid-cols-2">
                <Card title="About this campaign" wide>
                  <p className="text-[14px] text-ink whitespace-pre-line">{o.description ?? <span className="text-muted">No description.</span>}</p>
                  {o.objective && <><h3 className="mt-4 text-[12px] uppercase tracking-wider text-muted font-semibold">Objective</h3><p className="text-[14px] text-ink whitespace-pre-line">{o.objective}</p></>}
                  {o.images.length > 0 && (
                    <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
                      {o.images.slice(0, 8).map((src) => <img key={src} src={src} alt="" loading="lazy" className="aspect-square w-full rounded-xl object-cover border border-line" />)}
                    </div>
                  )}
                </Card>
                <Card title="Deliverables">
                  {o.deliverables.length === 0 ? <p className="text-[13.5px] text-muted">None listed.</p> : (
                    <ul className="text-[13.5px] divide-y divide-line">
                      {o.deliverables.map((d, i) => <li key={i} className="py-2 flex justify-between gap-3"><span className="capitalize">{d.quantity} × {label(d.contentType)}</span><span className="text-muted capitalize">{d.platform}{d.durationSeconds ? ` · ${d.durationSeconds}s` : ''}</span></li>)}
                    </ul>
                  )}
                </Card>
                <Card title="Creator requirements">
                  {o.creatorRequirements ? (
                    <dl>
                      <Kv k="Categories">{o.creatorRequirements.categories?.join(', ')}</Kv><Kv k="Locations">{o.creatorRequirements.locations?.join(', ')}</Kv>
                      <Kv k="Followers">{[o.creatorRequirements.followerMin, o.creatorRequirements.followerMax].some((x) => x != null) ? `${o.creatorRequirements.followerMin ?? 0} – ${o.creatorRequirements.followerMax ?? 'any'}` : null}</Kv>
                      <Kv k="Min engagement">{o.creatorRequirements.minEngagement != null ? `${o.creatorRequirements.minEngagement}%` : null}</Kv>
                      <Kv k="Languages">{o.creatorRequirements.languages?.join(', ')}</Kv>
                      <Kv k="Verified identity required">{o.creatorRequirements.requireVerifiedIdentity ? 'Yes' : 'No'}</Kv>
                      <Kv k="Verified social required">{o.creatorRequirements.requireVerifiedSocial ? 'Yes' : 'No'}</Kv>
                    </dl>
                  ) : <p className="text-[13.5px] text-muted">None set.</p>}
                </Card>
                <Card title="Commercial terms">
                  <dl>
                    <Kv k="Creators wanted">{c.commercials.creatorCount}</Kv><Kv k="Payment model">{c.commercials.paymentModel}</Kv>
                    <Kv k="Creators may propose a price">{c.commercials.allowProposedPrice == null ? null : c.commercials.allowProposedPrice ? 'Yes' : 'No'}</Kv>
                    <Kv k="Product offered">{c.commercials.productOffered ? 'Yes' : 'No'}</Kv><Kv k="Travel offered">{c.commercials.travelOffered ? 'Yes' : 'No'}</Kv>
                    <Kv k="Performance bonus">{c.commercials.performanceBonusOffered ? 'Yes' : 'No'}</Kv>
                    {money && <><Kv k="Fee per creator">{rupees(c.commercials.budget)}</Kv><Kv k="Product value">{c.commercials.productValue != null ? rupees(c.commercials.productValue) : null}</Kv><Kv k="Travel cap">{c.commercials.travelCap != null ? rupees(c.commercials.travelCap) : null}</Kv></>}
                  </dl>
                  {!money && <p className="mt-3 text-[12px] text-muted">Amounts are visible to Super Admins only.</p>}
                </Card>
                <Card title="Guidelines & usage">
                  <dl>
                    <Kv k="Do">{o.guidelines?.dos?.join('; ')}</Kv><Kv k="Don't">{o.guidelines?.donts?.join('; ')}</Kv>
                    <Kv k="Hashtags">{o.guidelines?.hashtags?.join(' ')}</Kv><Kv k="Call to action">{o.guidelines?.cta}</Kv>
                    <Kv k="Usage">{o.usageRights ? (o.usageRights.perpetual ? 'Perpetual' : o.usageRights.durationMonths ? `${o.usageRights.durationMonths} months` : null) : null}</Kv>
                    <Kv k="Paid ads allowed">{o.usageRights ? (o.usageRights.paidAds?.allowed ? 'Yes' : 'No') : null}</Kv>
                    <Kv k="Exclusivity">{o.usageRights?.exclusivity?.required ? (o.usageRights.exclusivity.category || 'Required') : 'Not required'}</Kv>
                  </dl>
                </Card>
                <Card title="Application questions">
                  {o.questions.length === 0 ? <p className="text-[13.5px] text-muted">The brand asks no extra questions.</p> : (
                    <ul className="text-[13.5px] space-y-1.5">{o.questions.map((q, i) => <li key={i}>{q.prompt} {q.required && <Badge tone="neutral">required</Badge>}</li>)}</ul>
                  )}
                  {o.specialInstructions && <p className="mt-3 text-[13px] text-muted whitespace-pre-line">{o.specialInstructions}</p>}
                </Card>
              </div>
            )}

            {tab === 'Timeline & status' && (
              <div className="grid gap-5 lg:grid-cols-2">
                <Card title="Status">
                  <dl>
                    <Kv k="Current status"><Badge tone={CAMPAIGN_TONE[c.status]}>{CAMPAIGN_LABEL[c.status] ?? c.status}</Badge></Kv>
                    <Kv k="Created">{when(c.createdAt)}</Kv><Kv k="Last updated">{when(c.updatedAt)}</Kv>
                    <Kv k="Published">{c.publishedAt ? when(c.publishedAt) : null}</Kv><Kv k="Closed">{c.closedAt ? when(c.closedAt) : null}</Kv>
                  </dl>
                  {t.review && (
                    <div className="mt-3 rounded-xl bg-lilac p-3 text-[13px]">
                      <p className="font-semibold text-ink">Reviewed by {t.review.by ?? 'an admin'} · {when(t.review.at)}</p>
                      {t.review.reason && <p className="text-muted mt-1">Reason shown to the brand: {t.review.reason}</p>}
                      {t.review.internalNote && <p className="text-muted mt-1">Internal note: {t.review.internalNote}</p>}
                    </div>
                  )}
                  <p className="mt-3 text-[12px] text-muted">Campaigns are published and closed by their brand. The platform has no pause or cancel state.</p>
                </Card>
                <Card title="Schedule">
                  <dl>
                    {[['Campaign start', t.campaignStart], ['Application deadline', t.applicationDeadline], ['Selection deadline', t.selectionDeadline],
                      ['Collaboration start', t.collaborationStart], ['Deliverable deadline', t.deadline], ['Campaign end', t.campaignEnd]].map(([k, v]) => <Kv key={k} k={k}>{v ? when(v) : null}</Kv>)}
                  </dl>
                </Card>
                <Card title="Lifecycle milestones" wide>
                  <Timeline items={t.events.map((e) => ({ label: e.label, detail: e.detail ? `Reason: ${e.detail}` : null, at: when(e.at) }))} />
                  <p className="mt-3 text-[12px] text-muted">Built from the dates the platform stores; edits to a draft are not logged individually.</p>
                </Card>
              </div>
            )}

            {tab === 'Creators' && (
              <div className="grid gap-5">
                <div className="grid gap-5 lg:grid-cols-2">
                  <Card title="Applications by status">
                    {p.total === 0 ? <p className="text-[13.5px] text-muted">No creator has applied.</p> : (
                      <ul className="text-[13.5px] space-y-1.5">{Object.entries(p.byStatus).map(([k, v]) => <li key={k} className="flex justify-between"><Badge tone={APP_TONE[k]}>{label(k)}</Badge><span className="font-semibold admin-tnum">{v}</span></li>)}</ul>
                    )}
                  </Card>
                  <Card title="Collaborations from this campaign">
                    {p.collaborations.total === 0 ? <p className="text-[13.5px] text-muted">No collaboration has started.</p> : (
                      <ul className="text-[13.5px] space-y-1.5">{Object.entries(p.collaborations.byState).map(([k, v]) => <li key={k} className="flex justify-between capitalize"><span>{label(k)}</span><span className="font-semibold admin-tnum">{v}</span></li>)}</ul>
                    )}
                    <p className="mt-3 text-[12px] text-muted">Full collaboration records belong to Applications &amp; Collaboration.</p>
                  </Card>
                </div>
                <Card title="Applicants">
                  {p.applicants.length === 0 ? <p className="text-[13.5px] text-muted">Nothing to show yet.</p> : (
                    <div className="overflow-x-auto"><table>
                      <thead><tr>{['Creator', 'Application', 'Applied', 'Collaboration', ...(money ? ['Proposed price'] : [])].map((h) => <th key={h} className="px-4 py-3">{h}</th>)}</tr></thead>
                      <tbody className="divide-y divide-line">
                        {p.applicants.map((a) => (
                          <tr key={a.creatorId}>
                            <td className="px-4 py-3"><div className="flex items-center gap-2.5"><Avatar src={a.picture} name={a.name} size={32} /><Link to={`/admin/users/creators/${a.creatorId}`}>{a.name ?? 'Unnamed'}</Link></div></td>
                            <td className="px-4 py-3"><Badge tone={APP_TONE[a.status]}>{label(a.status)}</Badge></td>
                            <td className="px-4 py-3 whitespace-nowrap">{a.appliedAt ? when(a.appliedAt) : '—'}</td>
                            <td className="px-4 py-3 capitalize">{a.dealState ? label(a.dealState) : '—'}</td>
                            {money && <td className="px-4 py-3 admin-tnum">{a.proposedPrice != null ? rupees(a.proposedPrice) : '—'}</td>}
                          </tr>
                        ))}
                      </tbody>
                    </table></div>
                  )}
                  {p.truncated && <p className="mt-3 text-[12px] text-muted">Showing the first 50 applicants.</p>}
                </Card>
                <Card title="Support tickets"><p className="text-[13.5px] text-muted">Not available yet: there is no ticket system on the platform.</p></Card>
              </div>
            )}

            {tab === 'Activity' && (
              <div className="grid gap-5 lg:grid-cols-2">
                <Card title="Admin actions">
                  <Timeline empty="No admin has acted on this campaign."
                    items={c.activity.admin.map((h) => ({ id: h.id, label: `${label(h.action.replace('campaign.', 'Campaign '))} by ${h.by}`, at: when(h.at) }))} />
                </Card>
                <Card title="Creator participation">
                  <Timeline empty="No participation has been recorded."
                    items={c.activity.participation.map((e, i) => ({ id: i, label: `${e.creator ?? 'A creator'}: ${label(e.status)}${e.byRole ? ` (by ${e.byRole})` : ''}`, at: when(e.at) }))} />
                </Card>
              </div>
            )}
          </>
        )}
      </AsyncState>

      <ConfirmDialog open={Boolean(dialog)} busy={busy} error={error} tone={dialog === 'rejected' ? 'danger' : 'brand'}
        title={dialog === 'rejected' ? 'Reject this campaign?' : 'Approve this campaign?'}
        body={dialog === 'rejected' ? 'The brand is told what to change and can edit and publish it again.' : 'The campaign goes live and creators can apply. The brand is notified.'}
        confirmLabel={dialog === 'rejected' ? 'Reject campaign' : 'Approve campaign'} onConfirm={decide}
        onCancel={() => { setDialog(null); setError(''); }}>
        <label className="admin-label mt-4" htmlFor="cd-r">{dialog === 'rejected' ? 'Reason (required, shown to the brand)' : 'Note (optional)'}</label>
        <textarea id="cd-r" className="admin-input" rows={3} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
      </ConfirmDialog>
    </ManagementShell>
  );
}