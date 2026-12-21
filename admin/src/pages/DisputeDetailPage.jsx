import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useAsync } from '../components/admin/useAsync';
import ManagementShell, { AsyncState, Badge, when } from '../components/admin/ManagementShell';
import { Card, Kv, ConfirmDialog, Timeline } from '../components/admin/ui';
import { StageBadge, TeamBadge, STAGE_LABEL, ACTION_LABEL, titleCase } from '../components/admin/DisputeShared';

const inr = (v) => (v == null ? '—' : `₹${Number(v).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`);
const rid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

/** One dispute case: parties, linked records, evidence, stage history, private notes, and the actions this admin may take. */
export default function DisputeDetailPage() {
  const { id } = useParams();
  const state = useAsync(() => api.getDisputeCase(id), [id]);
  const d = state.data; const can = d?.can ?? {};
  const [body, setBody] = useState(''); const [kind, setKind] = useState('note'); const [reqId, setReqId] = useState(rid);
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState(null);
  const [dialog, setDialog] = useState(null); const [dText, setDText] = useState(''); const [dVal, setDVal] = useState(''); const [dErr, setDErr] = useState(null);
  const assignable = useAsync(() => (can.assign || can.referToFinance ? api.disputeAssignable() : Promise.resolve(null)), [can.assign, can.referToFinance]);

  async function post(action, payload, ok) {
    setBusy(true); setMsg(null); setDErr(null);
    try {
      const r = await api.disputeAction(id, action, payload);
      setMsg({ ok: true, text: `${ok}${r?.notification === 'failed' ? ' (the notification could not be delivered)' : ''}` });
      await state.reload(); return true;
    } catch (e) { setMsg({ ok: false, text: e.message }); setDErr(e.message); return false; } finally { setBusy(false); }
  }
  async function addNote(e) {
    e.preventDefault(); if (body.trim().length < 3 || busy) return;
    if (await post('notes', { body: body.trim(), kind, requestId: reqId }, kind === 'outcome' ? 'Investigation outcome recorded.' : 'Private note saved.')) { setBody(''); setReqId(rid()); }
  }
  const close = () => { setDialog(null); setDText(''); setDVal(''); setDErr(null); };
  async function confirm() {
    const k = dialog;
    const ok = k === 'refer' ? await post('refer-finance', { note: dText.trim(), ...(dVal ? { assignee: dVal } : {}) }, 'Referred to Finance.')
      : k === 'return' ? await post('return-to-support', { note: dText.trim() }, 'Returned to Support.')
      : k === 'assign' ? await post('assign', { assignee: dVal || null }, dVal ? 'Dispute assigned.' : 'Dispute unassigned.')
      : await post('advance', { to: dVal, ...(dText.trim() ? { note: dText.trim() } : {}) }, 'Stage updated.');
    if (ok) close();
  }
  const noteNeeded = ['refer', 'return'].includes(dialog);
  const valid = dialog && (!noteNeeded || dText.trim().length >= 3) && (dialog !== 'advance' || dVal);
  const pool = assignable.data ? (d?.assignedTeam === 'finance' ? assignable.data.finance : assignable.data.support) : [];

  return (
    <ManagementShell title={d ? `${d.ref} · ${d.reasonLabel}` : 'Dispute'} subtitle={d ? `Raised ${when(d.createdAt)}` : undefined}
      actions={<Link to="/admin/disputes" className="admin-btn-quiet admin-btn-sm">← All disputes</Link>}>
      <AsyncState state={state}>
        {d && (
          <div className="grid gap-5 lg:grid-cols-3">
            <div className="lg:col-span-2 space-y-5 min-w-0">
              <Card title="Reported issue">
                <dl>
                  <Kv k="Reason">{d.reasonLabel}</Kv>
                  <Kv k="Collaboration state when raised">{d.dealStateAtRaise ? titleCase(d.dealStateAtRaise) : null}</Kv>
                </dl>
                <p className="admin-label mt-4">What the party reported</p>
                <p className="text-[14px] text-ink whitespace-pre-wrap break-words">{d.detail}</p>
                {d.desiredOutcome && <><p className="admin-label mt-4">Outcome they asked for</p><p className="text-[14px] text-ink whitespace-pre-wrap break-words">{d.desiredOutcome}</p></>}
              </Card>

              <Card title="Evidence" aside={<Badge tone="neutral">private</Badge>}>
                {d.exhibits.length === 0 ? <p className="text-[13.5px] text-muted">No evidence has been added.</p> : (
                  <ul className="space-y-2.5">{d.exhibits.map((e, i) => (
                    <li key={i} className="text-[13.5px] flex flex-wrap justify-between gap-2">
                      <span><a href={e.url} target="_blank" rel="noopener noreferrer">{e.name || 'Attachment'}</a> <span className="text-muted">({e.kind}, added by {e.addedByRole})</span>{e.note && <span className="block text-[12.5px] text-muted">{e.note}</span>}</span>
                      <span className="text-[12px] text-muted">{when(e.at)}</span>
                    </li>
                  ))}</ul>
                )}
              </Card>

              <Card title="Stages">
                <Timeline empty="No stage history." items={d.stages.map((s, i) => ({ id: i, label: s.label ?? STAGE_LABEL[s.stage], detail: [s.by?.name ?? s.byRole, s.note].filter(Boolean).join(' — '), at: when(s.at) }))} />
              </Card>

              {d.resolution && (
                <Card title="Recorded resolution">
                  <dl>
                    <Kv k="Outcome">{titleCase(d.resolution.outcome)}</Kv>
                    <Kv k="Summary">{d.resolution.summary}</Kv>
                    <Kv k="Decided by">{d.resolution.decidedBy?.name}</Kv>
                    <Kv k="Decided">{when(d.resolution.decidedAt)}</Kv>
                  </dl>
                </Card>
              )}

              <Card title="Private notes" aside={<Badge tone="warn">admins only</Badge>}>
                {d.notes.length === 0 ? <p className="text-[13.5px] text-muted mb-3">No notes yet.</p> : (
                  <ol className="space-y-3 mb-4">{d.notes.map((n) => (
                    <li key={n.id} className="rounded-xl2 border border-dashed border-amber-300 bg-amber-50 p-3.5">
                      <div className="flex flex-wrap justify-between gap-2 text-[12px]"><span className="font-semibold text-ink">{n.author?.name ?? 'Admin'}{n.author?.level ? ` (${n.author.level})` : ''}</span><span className="text-muted">{when(n.at)}</span></div>
                      <p className="text-[11.5px] font-semibold text-amber-800 mt-0.5">{n.kind === 'outcome' ? 'Investigation outcome · private' : 'Private note · never shown to the parties'}</p>
                      <p className="mt-2 text-[14px] text-ink whitespace-pre-wrap break-words">{n.body}</p>
                    </li>
                  ))}</ol>
                )}
                {can.note ? (
                  <form onSubmit={addNote}>
                    <label className="admin-label" htmlFor="dn-body">Add a private note</label>
                    <textarea id="dn-body" className="admin-input min-h-[90px]" maxLength={4000} value={body} onChange={(e) => setBody(e.target.value)} />
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                      <label className="text-[13px] text-ink-soft inline-flex items-center gap-2"><input type="checkbox" checked={kind === 'outcome'} onChange={(e) => setKind(e.target.checked ? 'outcome' : 'note')} /> Record as investigation outcome (still private; not a determination)</label>
                      <button className="admin-btn !w-auto !py-2.5 !px-5" disabled={busy || body.trim().length < 3}>{busy ? 'Saving…' : 'Save note'}</button>
                    </div>
                  </form>
                ) : <p className="text-[13px] text-muted">{d.open ? 'You cannot add notes to this dispute right now.' : 'This dispute is closed.'}</p>}
              </Card>
              {msg && <p className={msg.ok ? 'admin-success' : 'admin-error'} role="status">{msg.text}</p>}

              <Card title="Admin activity">
                <Timeline empty="No admin activity yet." items={d.activity.map((a) => ({ id: a.id, label: `${ACTION_LABEL[a.action] ?? titleCase(a.action)}${a.from || a.to ? `: ${a.from ? titleCase(a.from) : '—'} → ${a.to ? titleCase(a.to) : '—'}` : ''}`, detail: [a.by?.name, a.note].filter(Boolean).join(' — '), at: when(a.at) }))} />
              </Card>
            </div>

            <div className="space-y-5 min-w-0">
              <Card title="Case">
                <dl>
                  <Kv k="Stage"><StageBadge stage={d.stage} /></Kv>
                  <Kv k="With"><TeamBadge team={d.assignedTeam} /></Kv>
                  <Kv k="Assigned to">{d.assignedTo?.name}</Kv>
                  <Kv k="Last updated">{when(d.updatedAt)}</Kv>
                </dl>
                <div className="mt-4 flex flex-wrap gap-2">
                  {can.assign && <button type="button" className="admin-btn-quiet admin-btn-sm" onClick={() => { setDVal(d.assignedTo?.id ?? ''); setDialog('assign'); }}>Assign</button>}
                  {can.advanceTo?.length > 0 && <button type="button" className="admin-btn-quiet admin-btn-sm" onClick={() => setDialog('advance')}>Move stage</button>}
                  {can.referToFinance && <button type="button" className="admin-btn admin-btn-sm !w-auto" onClick={() => setDialog('refer')}>Refer to Finance</button>}
                  {can.returnToSupport && <button type="button" className="admin-btn admin-btn-sm !w-auto" onClick={() => setDialog('return')}>Return to Support</button>}
                </div>
                <p className="mt-3 text-[12px] text-muted leading-relaxed">Refunds, payouts, settlements and collaboration changes are not available here. They follow their own Finance and collaboration workflows.</p>
              </Card>

              <Card title="Parties">
                {[['Raised by', d.raisedBy], ['Against', d.against]].map(([k, p]) => (
                  <dl key={k}><Kv k={k}>{p ? (p.profilePath ? <Link to={p.profilePath}>{p.name ?? 'Unnamed'}</Link> : p.name) : null}</Kv><Kv k="Type"><span className="capitalize">{p?.role}</span></Kv></dl>
                ))}
              </Card>

              <Card title="Linked records">
                <dl>
                  <Kv k="Collaboration">{d.deal?.path ? <Link to={d.deal.path}>{d.deal.title ?? 'Collaboration'}</Link> : d.deal?.title}</Kv>
                  <Kv k="Campaign">{d.campaign ? <Link to={d.campaign.path}>{d.campaign.title ?? 'Campaign'}</Link> : null}</Kv>
                </dl>
                <p className="admin-label mt-3">Support tickets</p>
                {d.tickets.length === 0 ? <p className="text-[13px] text-muted">No ticket is linked to this collaboration.</p> : (
                  <ul className="space-y-1.5">{d.tickets.map((t) => <li key={t.id} className="text-[13.5px]"><Link to={t.path}>{t.ticketNumber}</Link> <span className="text-muted">· {t.subject} · {titleCase(t.status)}</span></li>)}</ul>
                )}
              </Card>

              <Card title="Financial context" aside={<Badge tone="neutral">read-only</Badge>}>
                {d.financialContext.heldAmount != null && <p className="text-[13.5px] mb-2">Held in escrow: <strong className="admin-tnum">{inr(d.financialContext.heldAmount)}</strong></p>}
                {d.financialContext.transactions.length === 0 ? <p className="text-[13.5px] text-muted">No transactions on this collaboration.</p> : (
                  <ul className="space-y-3">{d.financialContext.transactions.map((x) => (
                    <li key={x.id} className="text-[13.5px] border-b border-line pb-2 last:border-0">
                      <div className="flex justify-between gap-2"><span className="font-semibold">{titleCase(x.type)}</span><span className="admin-tnum">{inr(x.amount)}</span></div>
                      <div className="text-[12px] text-muted">{titleCase(x.status)} · {when(x.date)}</div>
                      <div className="text-[12px] text-muted font-mono break-all">{x.reference ?? 'No reference'}</div>
                    </li>
                  ))}</ul>
                )}
                {d.financialContext.payouts.length > 0 && <ul className="mt-3 space-y-1">{d.financialContext.payouts.map((p) => <li key={p.id} className="text-[13px]">Payout: {titleCase(p.status)} · {when(p.date)}</li>)}</ul>}
                <p className="mt-3 text-[12px] text-muted">{d.financialContext.note}</p>
              </Card>
            </div>
          </div>
        )}
      </AsyncState>

      <ConfirmDialog open={Boolean(dialog)} busy={busy} error={dErr} onCancel={close} onConfirm={valid ? confirm : () => setDErr('Complete the required field.')}
        title={{ refer: 'Refer to Finance', return: 'Return to Support', assign: 'Assign dispute', advance: 'Move to the next review stage' }[dialog] ?? ''}
        body={{ refer: 'The same dispute moves to the Finance queue. Add a private note explaining what needs investigating.', return: 'The same dispute goes back to Support. Record the investigation outcome as a private note.',
          assign: 'Choose who should own this dispute.', advance: 'Only review stages can be set here. Settlement and closure happen through the existing Finance decision.' }[dialog]}
        confirmLabel={{ refer: 'Refer', return: 'Return', assign: 'Save', advance: 'Move stage' }[dialog] ?? 'Confirm'}>
        {dialog === 'assign' && <div className="mt-4"><label className="admin-label" htmlFor="dd-as">Assignee</label><select id="dd-as" className="admin-input" value={dVal} onChange={(e) => setDVal(e.target.value)}><option value="">Unassigned</option>{pool.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.level})</option>)}</select></div>}
        {dialog === 'advance' && <div className="mt-4"><label className="admin-label" htmlFor="dd-st">Next stage</label><select id="dd-st" className="admin-input" value={dVal} onChange={(e) => setDVal(e.target.value)}><option value="">Select…</option>{can.advanceTo?.map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}</select></div>}
        {dialog === 'refer' && <div className="mt-4"><label className="admin-label" htmlFor="dd-fa">Finance admin (optional)</label><select id="dd-fa" className="admin-input" value={dVal} onChange={(e) => setDVal(e.target.value)}><option value="">Whole Finance queue</option>{(assignable.data?.finance ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></div>}
        {(noteNeeded || dialog === 'advance') && <div className="mt-4"><label className="admin-label" htmlFor="dd-note">{noteNeeded ? 'Private note (required)' : 'Note (optional — shown to both parties in the stage history)'}</label><textarea id="dd-note" className="admin-input min-h-[90px]" maxLength={noteNeeded ? 4000 : 2000} value={dText} onChange={(e) => setDText(e.target.value)} /></div>}
      </ConfirmDialog>
    </ManagementShell>
  );
}