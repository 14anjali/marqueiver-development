import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useAsync } from '../components/admin/useAsync';
import ManagementShell, { AsyncState, Badge, when } from '../components/admin/ManagementShell';
import { Avatar, Card, Kv, Tabs, Timeline } from '../components/admin/ui';
import { DEAL_TONE, label, rupees } from '../components/admin/CollabShared';

const TABS = ['Overview', 'Terms', 'Stages & work', 'Activity'];
const REVIEW_TONE = { pending: 'warn', approved: 'good', rejected: 'bad' };
const yes = (v) => (v ? 'Yes' : 'No');

/** The stage path as a progress strip. Reached stages are filled, the current one is ringed, the rest are quiet. */
function StageStrip({ stages }) {
  return (
    <ol className="flex gap-2 overflow-x-auto admin-scroll pb-2" aria-label="Collaboration stages">
      {stages.map((s, i) => (
        <li key={s.state} className="flex items-center gap-2 shrink-0" aria-current={s.current ? 'step' : undefined}>
          <div className={`rounded-xl border px-3 py-2 min-w-[7.5rem] ${s.current ? 'border-brand-400 bg-brand-50 shadow-raised' : s.reached ? 'border-line bg-white' : 'border-dashed border-line bg-lilac/40'}`}>
            <div className="flex items-center gap-1.5">
              <span className={`inline-block h-2 w-2 rounded-full ${s.current ? 'bg-pink-500' : s.reached ? 'bg-jade-500' : 'bg-line'}`} aria-hidden="true" />
              <span className={`text-[12.5px] font-semibold capitalize ${s.reached || s.current ? 'text-ink' : 'text-muted'}`}>{label(s.state)}</span>
            </div>
            <div className="mt-0.5 text-[11.5px] text-muted">{s.at ? when(s.at) : s.current ? 'Now' : s.reached ? 'Reached' : 'Not reached'}</div>
          </div>
          {i < stages.length - 1 && <span className="text-muted" aria-hidden="true">→</span>}
        </li>
      ))}
    </ol>
  );
}

/** One collaboration: participants, terms, stage progress, submitted work, outcome and recorded activity. Read-only. */
export default function CollaborationDetailPage() {
  const { id } = useParams();
  const state = useAsync(() => api.getCollaboration(id), [id]);
  const d = state.data;
  const [tab, setTab] = useState('Overview');
  const m = d?.money; const full = m && 'agreedAmount' in m;

  return (
    <ManagementShell title={d?.title ?? 'Collaboration'} subtitle={d ? `${d.participants.creator.name ?? 'A creator'} with ${d.participants.brand.name ?? 'a brand'}` : undefined}
      actions={<Link to="/admin/collaborations" className="admin-btn-quiet">← All collaborations</Link>}>
      <AsyncState state={state}>
        {d && (
          <>
            <section className="admin-surface p-5 sm:p-6 mb-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3 min-w-0">
                  <Avatar src={d.participants.brand.logo} name={d.participants.brand.name} square size={48} />
                  <span className="text-muted" aria-hidden="true">×</span>
                  <Avatar src={d.participants.creator.picture} name={d.participants.creator.name} size={48} />
                  <div className="ml-1 min-w-0">
                    <div className="flex flex-wrap gap-1.5"><Badge tone={DEAL_TONE[d.state]}>{label(d.state)}</Badge>{d.origin && <Badge tone="neutral">{d.origin}</Badge>}</div>
                    <p className="mt-1 text-[12px] text-muted font-mono">ID {d.id}</p>
                  </div>
                </div>
                {d.attention.length > 0 && (
                  <ul className="text-[13px] text-rose-700 space-y-0.5" aria-label="Needs attention">{d.attention.map((x) => <li key={x}>⚠ {x}</li>)}</ul>
                )}
              </div>
              <div className="mt-5"><StageStrip stages={d.stages} /></div>
            </section>

            <Tabs tabs={TABS} active={tab} onChange={setTab} label="Collaboration sections" />

            {tab === 'Overview' && (
              <div className="grid gap-5 lg:grid-cols-2">
                <Card title="Participants">
                  <dl>
                    <Kv k="Brand"><Link to={`/admin/users/brands/${d.participants.brand.id}`}>{d.participants.brand.name ?? 'Unnamed'}</Link></Kv>
                    <Kv k="Creator"><Link to={`/admin/users/creators/${d.participants.creator.id}`}>{d.participants.creator.name ?? 'Unnamed'}</Link></Kv>
                    <Kv k="Campaign">{d.participants.campaign ? <Link to={`/admin/campaigns/${d.participants.campaign.id}`}>{d.participants.campaign.title ?? 'Campaign'}</Link> : 'Direct invitation (no campaign)'}</Kv>
                    <Kv k="Started by">{d.requestedBy}</Kv>
                  </dl>
                </Card>
                <Card title="Key dates">
                  <dl>
                    <Kv k="Created">{when(d.createdAt)}</Kv><Kv k="Accepted">{d.acceptedAt ? when(d.acceptedAt) : null}</Kv>
                    <Kv k="Work started">{d.terms.collaborationStartedAt ? when(d.terms.collaborationStartedAt) : null}</Kv>
                    <Kv k="Deliverable deadline">{d.delivery.deadline ? when(d.delivery.deadline) : null}</Kv>
                    <Kv k="Delivery">{d.delivery.status ? label(d.delivery.status) : null}</Kv>
                    <Kv k="Brand review due">{d.delivery.reviewDeadline ? when(d.delivery.reviewDeadline) : null}</Kv>
                    <Kv k="Completed">{d.completedAt ? when(d.completedAt) : null}</Kv><Kv k="Last updated">{when(d.updatedAt)}</Kv>
                  </dl>
                </Card>
                {(d.outcome.cancellation || d.outcome.closure || d.outcome.dispute) && (
                  <Card title="Recorded outcome" wide>
                    <dl>
                      {d.outcome.cancellation && <>
                        <Kv k="Cancelled at stage">{label(d.outcome.cancellation.stage)}</Kv><Kv k="Cancelled by">{d.outcome.cancellation.byRole}</Kv>
                        <Kv k="Cancellation reason">{d.outcome.cancellation.reason}</Kv><Kv k="Cancelled on">{d.outcome.cancellation.at ? when(d.outcome.cancellation.at) : null}</Kv>
                      </>}
                      {d.outcome.closure && <><Kv k="Closure reason">{d.outcome.closure.reason}</Kv><Kv k="Closed by">{d.outcome.closure.byRole}</Kv></>}
                      {d.outcome.dispute && <><Kv k="Dispute reason">{d.outcome.dispute.reason}</Kv><Kv k="Dispute resolution">{d.outcome.dispute.resolution}</Kv></>}
                      {full && m.escrow.settlement && <><Kv k="Settlement: creator payout">{rupees(m.escrow.settlement.creatorPayout)}</Kv><Kv k="Settlement: brand refund">{rupees(m.escrow.settlement.brandRefund)}</Kv></>}
                    </dl>
                    <p className="mt-3 text-[12px] text-muted">Shown exactly as the platform recorded it. Nothing here can be changed from the admin panel.</p>
                  </Card>
                )}
              </div>
            )}

            {tab === 'Terms' && (
              <div className="grid gap-5 lg:grid-cols-2">
                <Card title="Agreed terms">
                  <dl>
                    <Kv k="Deliverables">{d.terms.deliverables}</Kv><Kv k="Starts">{d.terms.startDate ? when(d.terms.startDate) : null}</Kv>
                    <Kv k="Deadline">{d.terms.deadline ? when(d.terms.deadline) : null}</Kv><Kv k="Revisions included">{d.terms.revisionsAllowed}</Kv>
                    <Kv k="Other terms">{d.terms.otherTerms}</Kv><Kv k="Exclusivity">{d.terms.exclusivity}</Kv>
                    <Kv k="Terms locked">{d.terms.termsLockedAt ? when(d.terms.termsLockedAt) : 'Not yet'}</Kv><Kv k="Policy version at acceptance">{d.terms.policyVersionAtAcceptance}</Kv>
                  </dl>
                  {d.terms.contentItems.length > 0 && (
                    <ul className="mt-3 text-[13.5px] divide-y divide-line">{d.terms.contentItems.map((c, i) => <li key={i} className="py-2 flex justify-between gap-3 capitalize"><span>{c.quantity} × {label(c.contentType)}</span><span className="text-muted">{c.platform}</span></li>)}</ul>
                  )}
                </Card>
                <Card title="Usage rights">
                  {d.terms.usageRights ? <pre className="text-[12.5px] text-ink whitespace-pre-wrap break-words">{JSON.stringify(d.terms.usageRights, null, 2)}</pre> : <p className="text-[13.5px] text-muted">None recorded.</p>}
                </Card>
                <Card title="Compensation" wide>
                  {full ? (
                    <dl>
                      <Kv k="Agreed amount">{rupees(m.agreedAmount)}</Kv><Kv k="Commission rate at acceptance">{m.commissionRatePct != null ? `${m.commissionRatePct}%` : null}</Kv>
                      <Kv k="Commission">{m.commissionAmount ? rupees(m.commissionAmount) : null}</Kv><Kv k="Creator net">{m.creatorNet ? rupees(m.creatorNet) : null}</Kv>
                      <Kv k="Escrow funded">{yes(m.escrow.funded)}</Kv><Kv k="Escrow amount">{rupees(m.escrow.amount)}</Kv>
                      <Kv k="Advance">{m.escrow.advance ? `${rupees(m.escrow.advance.amount)} · ${m.escrow.advance.funded ? 'funded' : 'not funded'}` : null}</Kv>
                      <Kv k="Balance">{m.escrow.balance ? `${rupees(m.escrow.balance.amount)} · ${m.escrow.balance.funded ? 'funded' : 'not funded'}` : null}</Kv>
                      <Kv k="Escrow released">{m.escrow.releasedAt ? when(m.escrow.releasedAt) : null}</Kv>
                    </dl>
                  ) : (
                    <dl><Kv k="Escrow funded">{yes(m?.escrowFunded)}</Kv></dl>
                  )}
                  <p className="mt-3 text-[12px] text-muted">{full ? 'Figures are the ones the platform froze at acceptance. Payments, refunds and commission are managed in Finance & Payments.' : 'Amounts and commission are visible to Finance and Super Admins only.'}</p>
                </Card>
              </div>
            )}

            {tab === 'Stages & work' && (
              <div className="grid gap-5">
                <Card title="Submitted work" aside={<Badge tone="neutral">{d.submissions.length} submission{d.submissions.length === 1 ? '' : 's'}</Badge>}>
                  {d.submissions.length === 0 ? <p className="text-[13.5px] text-muted">Nothing has been submitted yet.</p> : (
                    <ul className="divide-y divide-line">
                      {d.submissions.map((s) => (
                        <li key={s.id} className="py-3 text-[13.5px]">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-medium text-ink">{s.deliverable ?? 'Whole collaboration'}{s.platform && <span className="text-muted capitalize"> · {s.platform}</span>}</span>
                            <span className="flex items-center gap-1.5"><Badge tone={REVIEW_TONE[s.reviewStatus]}>{s.reviewStatus}</Badge>{s.late && <Badge tone="warn">late</Badge>}</span>
                          </div>
                          <p className="text-[12px] text-muted mt-0.5">Submitted {s.submittedAt ? when(s.submittedAt) : '—'}{s.decidedAt && ` · decided ${when(s.decidedAt)}`}</p>
                          {s.note && <p className="mt-1 text-muted">Creator note: {s.note}</p>}
                          {s.caption && <p className="mt-1 text-muted">Caption: {s.caption}</p>}
                          {(s.feedback || s.reviewNote) && <p className="mt-1 text-muted">Brand feedback: {s.feedback ?? s.reviewNote}</p>}
                          {s.urls.length > 0 && <p className="mt-1">{s.urls.map((u) => <a key={u} className="admin-link-cta block" href={u} target="_blank" rel="noreferrer noopener">{u}</a>)}</p>}
                          {s.files.length > 0 && <p className="mt-1 text-muted">Files: {s.files.map((x) => x.name).join(', ')}</p>}
                        </li>
                      ))}
                    </ul>
                  )}
                  <p className="mt-3 text-[12px] text-muted">Only the brand can approve or request changes to a submission.</p>
                </Card>
                <div className="grid gap-5 lg:grid-cols-2">
                  <Card title="Revisions" aside={<Badge tone="neutral">{d.revisions.used}{d.revisions.allowed != null ? ` of ${d.revisions.allowed}` : ''} used</Badge>}>
                    <Timeline empty="No revision has been requested."
                      items={d.revisions.rounds.map((r) => ({ label: `Round ${r.round}${r.deliverable ? ` · ${r.deliverable}` : ''}: ${r.reason}`, detail: r.resolvedAt ? `Answered ${when(r.resolvedAt)}` : 'Awaiting the creator', at: when(r.requestedAt) }))} />
                  </Card>
                  <Card title="Delay claims">
                    <Timeline empty="No delay has been claimed."
                      items={d.delays.map((x) => ({ label: `${label(x.kind)} · ${x.days} day${x.days === 1 ? '' : 's'} · ${x.status}`, detail: x.description, at: when(x.raisedAt) }))} />
                  </Card>
                </div>
              </div>
            )}

            {tab === 'Activity' && (
              <Card title="Recorded activity">
                <Timeline empty="No transitions have been recorded."
                  items={d.activity.map((x) => ({ label: `${x.from ? `${label(x.from)} → ` : ''}${label(x.to)}${x.byRole ? ` (by ${x.byRole})` : ''}`, detail: x.note, at: when(x.at) }))} />
                <p className="mt-3 text-[12px] text-muted">Each row is a state change the platform stored. Messages and edits to a draft are not part of this record.</p>
              </Card>
            )}
          </>
        )}
      </AsyncState>
    </ManagementShell>
  );
}