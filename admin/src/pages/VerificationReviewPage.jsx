import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useAsync } from '../components/admin/useAsync';
import ManagementShell, { AsyncState, Badge, statusTone, when } from '../components/admin/ManagementShell';
import { Avatar, Card, ConfirmDialog, Kv, Timeline } from '../components/admin/ui';
import { VERIF_TONE } from './CreatorsPage';
import { KIND_LABEL } from './VerificationsPage';

/** One request: who applied, what they submitted, its history, and the decision. */
export default function VerificationReviewPage() {
  const { id } = useParams();
  const state = useAsync(() => api.getVerification(id), [id]);
  const v = state.data;
  const [dialog, setDialog] = useState(null);       // 'approved' | 'rejected'
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(null);
  const [preview, setPreview] = useState(null);     // { index, name, url, type } | { index, error }
  const [opening, setOpening] = useState(null);

  // Object URLs are local to this browser tab; release them when replaced or on leave.
  useEffect(() => () => { if (preview?.url) URL.revokeObjectURL(preview.url); }, [preview]);

  const open = async (d) => {
    setOpening(d.index);
    try {
      const { blob, type } = await api.fetchVerificationDocument(id, d.index);
      setPreview({ index: d.index, name: d.name, url: URL.createObjectURL(blob), type: type.split(';')[0] });
    } catch (e) { setPreview({ index: d.index, name: d.name, error: e.message }); } finally { setOpening(null); }
  };

  const decide = async () => {
    setBusy(true); setError('');
    try {
      const r = await api.decideVerification(id, dialog, reason.trim());
      setNotice({ decision: r.status, notification: r.notification });
      setDialog(null); setReason(''); await state.reload();
    } catch (e) {
      setError(e.message);
      if (e.status === 409) await state.reload();          // someone else decided: show the truth
    } finally { setBusy(false); }
  };

  const a = v?.applicant;
  const pending = v?.status === 'pending';
  const rejecting = dialog === 'rejected';
  const inlineOk = (t) => t === 'application/pdf' || t.startsWith('image/');

  return (
    <ManagementShell title={v ? `${KIND_LABEL[v.kind] ?? v.kind} request` : 'Verification request'}
      subtitle={a?.name ? `Submitted by ${a.name}` : undefined}
      actions={<Link to="/admin/verifications" className="admin-btn-quiet">← All requests</Link>}>
      <AsyncState state={state}>
        {v && (
          <>
            {notice && (
              <p className="admin-notice !border-jade-100 !bg-jade-50 !text-jade-700 mb-4" role="status">
                Request {notice.decision}. {notice.notification === 'sent' ? 'The applicant has been notified.' : 'The applicant could not be notified; the decision is saved.'}
              </p>
            )}

            <section className="admin-surface p-5 sm:p-6 mb-6 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-4 min-w-0">
                <Avatar src={a.picture} name={a.name} square={v.type === 'brand'} size={56} />
                <div className="min-w-0">
                  <h2 className="font-display font-extrabold text-[1.2rem] text-ink truncate">{a.name ?? 'Unnamed'}</h2>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    <Badge tone={v.type === 'brand' ? 'brand' : 'neutral'}>{v.type}</Badge>
                    <Badge tone={VERIF_TONE[v.status]}>{v.status}</Badge>
                    <Badge tone={statusTone(a.accountStatus)}>account {a.accountStatus}</Badge>
                  </div>
                </div>
              </div>
              {pending ? (
                <div className="flex gap-2">
                  <button type="button" className="admin-btn-danger" onClick={() => { setError(''); setDialog('rejected'); }}>Reject</button>
                  <button type="button" className="admin-btn !w-auto px-5 !py-2.5" onClick={() => { setError(''); setDialog('approved'); }}>Approve</button>
                </div>
              ) : <p className="text-[13px] text-muted">Decided {when(v.decision?.at)}{v.decision?.by && ` by ${v.decision.by}`}.</p>}
            </section>

            <div className="grid gap-5 lg:grid-cols-2">
              <Card title="Applicant">
                <dl>
                  <Kv k="Account type">{v.type}</Kv>
                  <Kv k="Email">{a.email && <>{a.email} <Badge tone={a.emailVerified ? 'good' : 'neutral'}>{a.emailVerified ? 'verified' : 'unverified'}</Badge></>}</Kv>
                  <Kv k="Phone">{a.phone && <>{a.phone} <Badge tone={a.phoneVerified ? 'good' : 'neutral'}>{a.phoneVerified ? 'verified' : 'unverified'}</Badge></>}</Kv>
                  <Kv k="Registered">{when(a.registeredAt)}</Kv>
                  <Kv k="Last login">{a.lastLoginAt ? when(a.lastLoginAt) : null}</Kv>
                  {a.profile && <>
                    <Kv k="Industry">{a.profile.industry}</Kv>
                    <Kv k="Website">{a.profile.website && <a className="admin-link-cta" href={a.profile.website} target="_blank" rel="noreferrer noopener">{a.profile.website}</a>}</Kv>
                    <Kv k="Contact person">{a.profile.contactPerson}</Kv><Kv k="Location">{a.profile.location}</Kv>
                  </>}
                </dl>
                <Link to={v.type === 'brand' ? `/admin/users/brands/${a.id}` : `/admin/users/creators/${a.id}`} className="admin-link-cta mt-3 inline-flex">Open full profile →</Link>
              </Card>

              <Card title="This request">
                <dl>
                  <Kv k="Verifying">{KIND_LABEL[v.kind] ?? v.kind}</Kv>
                  <Kv k="Status"><Badge tone={VERIF_TONE[v.status]}>{v.status}</Badge></Kv>
                  <Kv k="First submitted">{when(v.submittedAt)}</Kv>
                  <Kv k="Last updated">{when(v.updatedAt)}</Kv>
                  {v.decision && <Kv k="Decided by">{v.decision.by}</Kv>}
                  {v.decision?.reason && <Kv k="Reason given">{v.decision.reason}</Kv>}
                </dl>
                {v.otherRequests.length > 0 && (
                  <div className="mt-4">
                    <h3 className="text-[12px] uppercase tracking-wider text-muted font-semibold mb-2">Applicant&apos;s other requests</h3>
                    <ul className="text-[13.5px] space-y-1.5">
                      {v.otherRequests.map((o) => (
                        <li key={o.id} className="flex items-center justify-between gap-2">
                          <Link to={`/admin/verifications/${o.id}`}>{KIND_LABEL[o.kind] ?? o.kind}</Link><Badge tone={VERIF_TONE[o.status]}>{o.status}</Badge>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </Card>

              <Card title="Submitted documents" wide aside={<span className="text-[12px] text-muted">Private · every view is logged</span>}>
                {v.documents.length === 0 ? (
                  <p className="text-[13.5px] text-muted">No documents were attached. {v.kind === 'email' ? 'A work-email request carries no files.' : 'The applicant submitted this request without files.'}</p>
                ) : (
                  <div className="grid gap-4 md:grid-cols-[16rem_1fr]">
                    <ul className="space-y-2">
                      {v.documents.map((d) => (
                        <li key={d.index}>
                          <button type="button" onClick={() => open(d)} disabled={opening === d.index} aria-pressed={preview?.index === d.index}
                            className={`w-full text-left rounded-xl border px-3 py-2.5 text-[13.5px] transition ${preview?.index === d.index ? 'border-brand-300 bg-brand-50' : 'border-line bg-white hover:bg-lilac'}`}>
                            <span className="block font-medium text-ink truncate">{d.name}</span>
                            <span className="text-[12px] text-muted">{opening === d.index ? 'Opening…' : d.type === 'file' ? 'File · download' : d.type.toUpperCase()}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                    <div className="rounded-xl border border-line bg-lilac/50 min-h-[16rem] grid place-items-center overflow-hidden" aria-live="polite">
                      {!preview && <p className="text-[13.5px] text-muted px-6 text-center">Choose a document to preview it here.</p>}
                      {preview?.error && <p className="admin-error m-4" role="alert">{preview.error}</p>}
                      {preview?.url && inlineOk(preview.type) && (preview.type === 'application/pdf'
                        ? <iframe title={preview.name} src={preview.url} className="w-full h-[32rem] bg-white" />
                        : <img src={preview.url} alt={preview.name} className="max-h-[32rem] object-contain" />)}
                      {preview?.url && !inlineOk(preview.type) && (
                        <div className="p-6 text-center text-[13.5px] text-muted">This file type cannot be previewed.<br />
                          <a className="admin-link-cta" href={preview.url} download={preview.name}>Download {preview.name}</a></div>
                      )}
                    </div>
                  </div>
                )}
              </Card>

              <Card title="Review history" wide>
                <Timeline empty="No decision has been recorded for this request yet."
                  items={v.history.map((h) => ({ id: h.id, label: `${h.decision === 'approved' ? 'Approved' : 'Rejected'} by ${h.by}`, detail: h.reason ? `Reason: ${h.reason}` : null, at: when(h.at) }))} />
                {!v.resubmissionTracked && <p className="mt-3 text-[12px] text-muted">A resubmission puts the same request back to pending; the platform does not log resubmissions separately.</p>}
              </Card>
            </div>
          </>
        )}
      </AsyncState>

      <ConfirmDialog open={Boolean(dialog)} busy={busy} error={error} tone={rejecting ? 'danger' : 'brand'}
        title={rejecting ? 'Reject this request?' : 'Approve this request?'}
        body={rejecting ? 'The applicant is notified and is shown your reason. This cannot be undone here.' : 'The applicant is notified and the verification is recorded as approved. This cannot be undone here.'}
        confirmLabel={rejecting ? 'Reject request' : 'Approve request'}
        onConfirm={() => { if (rejecting && !reason.trim()) { setError('Give the applicant a reason for the rejection.'); return; } decide(); }}
        onCancel={() => { setDialog(null); setError(''); }}>
        <label className="admin-label mt-4" htmlFor="vr-reason">{rejecting ? 'Reason (required, shown to the applicant)' : 'Note (optional)'}</label>
        <textarea id="vr-reason" className="admin-input" rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
      </ConfirmDialog>
    </ManagementShell>
  );
}