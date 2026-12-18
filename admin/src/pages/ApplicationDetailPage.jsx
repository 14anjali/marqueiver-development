import { Link, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useAsync } from '../components/admin/useAsync';
import ManagementShell, { AsyncState, Badge, when } from '../components/admin/ManagementShell';
import { Avatar, Card, Kv, Timeline } from '../components/admin/ui';
import { APP_TONE, DEAL_TONE, label, rupees } from '../components/admin/CollabShared';

/** One application: the campaign, the creator, what they sent and how it moved. Read-only. */
export default function ApplicationDetailPage() {
  const { id } = useParams();
  const { admin } = useAuth();
  const state = useAsync(() => api.getApplication(id), [id]);
  const a = state.data;
  return (
    <ManagementShell title="Application" subtitle={a ? `${a.creator.name ?? 'A creator'} → ${a.campaign.title}` : undefined}
      actions={<Link to="/admin/collaborations/applications" className="admin-btn-quiet">← All applications</Link>}>
      <AsyncState state={state}>
        {a && (
          <>
            <section className="admin-surface p-5 sm:p-6 mb-6 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-4 min-w-0">
                <Avatar src={a.creator.picture} name={a.creator.name} size={56} />
                <div className="min-w-0">
                  <h2 className="font-display font-extrabold text-[1.2rem] text-ink truncate">{a.creator.name ?? 'Unnamed creator'}</h2>
                  <p className="text-[13px] text-muted">applied to <Link to={`/admin/campaigns/${a.campaign.id}`}>{a.campaign.title}</Link> by <Link to={`/admin/users/brands/${a.brand.id}`}>{a.brand.name ?? 'a brand'}</Link></p>
                  <div className="mt-2 flex flex-wrap gap-1.5"><Badge tone={APP_TONE[a.status]}>{label(a.status)}</Badge>{a.appliedAt && <Badge tone="neutral">applied {when(a.appliedAt)}</Badge>}</div>
                </div>
              </div>
              {a.collaboration && <Link to={`/admin/collaborations/${a.collaboration.id}`} className="admin-link-cta">Collaboration: <Badge tone={DEAL_TONE[a.collaboration.state]}>{label(a.collaboration.state)}</Badge> →</Link>}
            </section>
            <div className="grid gap-5 lg:grid-cols-2">
              <Card title="Application" wide>
                <p className="text-[14px] text-ink whitespace-pre-line">{a.submission.pitch ?? <span className="text-muted">No message was written.</span>}</p>
                <dl className="mt-3">
                  {admin?.adminLevel === 'super' && <Kv k="Proposed price">{a.submission.proposedPrice != null ? rupees(a.submission.proposedPrice) : null}</Kv>}
                  <Kv k="Portfolio links">{a.submission.portfolioLinks.length ? a.submission.portfolioLinks.map((l) => <a key={l} className="admin-link-cta block" href={l} target="_blank" rel="noreferrer noopener">{l}</a>) : null}</Kv>
                  <Kv k="Attachments">{a.submission.attachments.length ? a.submission.attachments.map((x) => x.name).join(', ') : null}</Kv>
                </dl>
                {a.submission.answers.length > 0 && (
                  <div className="mt-4"><h3 className="text-[12px] uppercase tracking-wider text-muted font-semibold mb-2">Answers to the campaign&apos;s questions</h3>
                    <ul className="text-[13.5px] space-y-2">{a.submission.answers.map((x, i) => <li key={i}><span className="font-medium text-ink">{x.question}</span><br /><span className="text-muted">{x.value || x.values.join(', ') || '—'}</span></li>)}</ul></div>
                )}
              </Card>
              <Card title="Creator">
                <dl>
                  <Kv k="Email">{a.creator.email}</Kv><Kv k="Location">{a.creator.location}</Kv><Kv k="Categories">{a.creator.categories.join(', ') || null}</Kv>
                  <Kv k="Connected platforms">{a.creator.connectedPlatforms.length ? a.creator.connectedPlatforms.join(', ') : 'None connected'}</Kv>
                  <Kv k="On Marqueiver since">{a.creator.registeredAt ? when(a.creator.registeredAt) : null}</Kv>
                </dl>
                {a.creator.bio && <p className="mt-3 text-[13.5px] text-muted whitespace-pre-line">{a.creator.bio}</p>}
                <Link to={`/admin/users/creators/${a.creator.id}`} className="admin-link-cta mt-3 inline-flex">Open creator profile →</Link>
              </Card>
              <Card title="Campaign">
                <dl>
                  <Kv k="Title"><Link to={`/admin/campaigns/${a.campaign.id}`}>{a.campaign.title}</Link></Kv><Kv k="Category">{a.campaign.category}</Kv>
                  <Kv k="Application deadline">{a.campaign.dates.applicationDeadline ? when(a.campaign.dates.applicationDeadline) : null}</Kv>
                  <Kv k="Selection deadline">{a.campaign.dates.selectionDeadline ? when(a.campaign.dates.selectionDeadline) : null}</Kv>
                  <Kv k="Deliverable deadline">{a.campaign.dates.deliverableDeadline ? when(a.campaign.dates.deliverableDeadline) : null}</Kv>
                  {a.campaign.requirements && <>
                    <Kv k="Wanted categories">{a.campaign.requirements.categories.join(', ') || null}</Kv>
                    <Kv k="Followers">{a.campaign.requirements.followerMin != null || a.campaign.requirements.followerMax != null ? `${a.campaign.requirements.followerMin ?? 0} – ${a.campaign.requirements.followerMax ?? 'any'}` : null}</Kv>
                    <Kv k="Min engagement">{a.campaign.requirements.minEngagement != null ? `${a.campaign.requirements.minEngagement}%` : null}</Kv>
                  </>}
                </dl>
              </Card>
              <Card title="Status history" wide>
                <Timeline empty="No status changes have been recorded."
                  items={a.history.map((h) => ({ label: `${label(h.status)}${h.byRole ? ` (by ${h.byRole})` : ''}`, detail: h.message, at: when(h.at) }))} />
              </Card>
            </div>
          </>
        )}
      </AsyncState>
    </ManagementShell>
  );
}