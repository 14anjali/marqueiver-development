import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useAsync } from '../components/admin/useAsync';
import ManagementShell, { AsyncState, Badge, when } from '../components/admin/ManagementShell';
import { Card, Kv, ConfirmDialog, Timeline } from '../components/admin/ui';
import {
  StatusBadge, PriorityBadge, TeamBadge, CATEGORY_LABEL, STATUS_LABEL, ACTION_LABEL, titleCase,
} from '../components/admin/SupportShared';

const inr = (v) => (v == null ? '—' : `₹${Number(v).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`);
const rid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
const KIND = {
  customer: { label: 'Customer', cls: 'border-line bg-white' },
  public_reply: { label: 'Public reply · sent to customer', cls: 'border-brand-300 bg-brand-50' },
  internal_note: { label: 'Internal note · private, never shown to the customer', cls: 'border-dashed border-amber-300 bg-amber-50' },
};

/** The ticket workspace: conversation, public reply vs private note, assignment, Finance handoff and read-only money context. */
export default function SupportTicketPage() {
  const { id } = useParams();
  const state = useAsync(() => api.getSupportTicket(id), [id]);
  const t = state.data; const can = t?.can ?? {};
  const [mode, setMode] = useState('reply');
  const [body, setBody] = useState('');
  const [reqId, setReqId] = useState(rid);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [dialog, setDialog] = useState(null);   // { kind, ... }
  const [dText, setDText] = useState('');
  const [dVal, setDVal] = useState('');
  const [dErr, setDErr] = useState(null);

  const assignable = useAsync(() => (can.assign ? api.supportAssignable() : Promise.resolve(null)), [can.assign]);

  async function post(action, payload, ok) {
    setBusy(true); setMsg(null); setDErr(null);
    try {
      const r = await api.ticketAction(id, action, payload);
      setMsg({ ok: true, text: `${ok}${r?.notification === 'failed' ? ' (the notification could not be delivered)' : ''}` });
      await state.reload();
      return true;
    } catch (e) { setMsg({ ok: false, text: e.message }); setDErr(e.message); return false; } finally { setBusy(false); }
  }
  async function send(e) {
    e.preventDefault();
    if (!body.trim() || busy) return;
    const done = await post(mode === 'reply' ? 'reply' : 'notes', { body: body.trim(), requestId: reqId },
      mode === 'reply' ? 'Reply sent to the customer.' : 'Internal note saved.');
    if (done) { setBody(''); setReqId(rid()); }
  }
  const closeDialog = () => { setDialog(null); setDText(''); setDVal(''); setDErr(null); };
  async function confirm() {
    const d = dialog;
    const ok = d.kind === 'handoff' ? await post('handoff-finance', { note: dText.trim(), ...(dVal ? { assignee: dVal } : {}) }, 'Handed to Finance.')
      : d.kind === 'return' ? await post('return-to-support', { note: dText.trim() }, 'Returned to Support.')
      : d.kind === 'assign' ? await post('assign', { assignee: dVal || null }, dVal ? 'Ticket assigned.' : 'Ticket unassigned.')
      : d.kind === 'status' ? await post('status', { status: dVal, ...(dText.trim() ? { note: dText.trim() } : {}) }, 'Status updated.')
      : await post('priority', { priority: dVal || null }, 'Priority updated.');
    if (ok) closeDialog();
  }
  const noteNeeded = dialog && ['handoff', 'return'].includes(dialog.kind);
  const dialogOk = dialog && (!noteNeeded || dText.trim().length >= 3) && (dialog.kind !== 'status' || dVal);
  const pool = assignable.data ? (t?.assignedTeam === 'finance' ? assignable.data.finance : assignable.data.support) : [];
  const fin = assignable.data?.finance ?? [];

  return (
    <ManagementShell title={t ? t.subject : 'Ticket'} subtitle={t ? `${t.ticketNumber} · ${CATEGORY_LABEL[t.category] ?? titleCase(t.category)}` : undefined}
      actions={<Link to="/admin/support" className="admin-btn-quiet admin-btn-sm">← All tickets</Link>}>
      <AsyncState state={state}>
        {t && (
          <div className="grid gap-5 lg:grid-cols-3">
            <div className="lg:col-span-2 space-y-5 min-w-0">
              <Card title="Conversation">
                <ol className="space-y-3" aria-label="Conversation">
                  {t.messages.map((m) => (
                    <li key={m.id} className={`rounded-xl2 border p-3.5 ${KIND[m.kind]?.cls}`}>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                        <span className="font-semibold text-ink">{m.author?.name ?? (m.kind === 'customer' ? t.requester.name : 'Admin')}{m.author?.level ? ` (${m.author.level})` : ''}</span>
                        <span className="text-muted">{when(m.createdAt)}</span>
                      </div>
                      <p className={`text-[11.5px] mt-0.5 font-semibold ${m.kind === 'internal_note' ? 'text-amber-800' : m.kind === 'public_reply' ? 'text-brand-700' : 'text-muted'}`}>{KIND[m.kind]?.label}</p>
                      <p className="mt-2 text-[14px] text-ink whitespace-pre-wrap break-words">{m.body}</p>
                    </li>
                  ))}
                </ol>
              </Card>

              {(can.reply || can.note) && (
                <Card title="Respond">
                  <div role="tablist" aria-label="Reply or note" className="admin-tabs mb-3">
                    {can.reply && <button role="tab" type="button" aria-selected={mode === 'reply'} className="admin-tab" onClick={() => setMode('reply')}>Public reply</button>}
                    {can.note && <button role="tab" type="button" aria-selected={mode === 'note'} className="admin-tab" onClick={() => setMode('note')}>Internal note</button>}
                  </div>
                  <form onSubmit={send}>
                    {mode === 'reply'
                      ? <p className="text-[13px] text-brand-700 bg-brand-50 rounded-lg px-3 py-2 mb-3">This will be sent to <strong>{t.requester.name ?? 'the customer'}</strong> ({t.requester.role}) and appear on their ticket.</p>
                      : <p className="text-[13px] text-amber-800 bg-amber-50 rounded-lg px-3 py-2 mb-3">Private. Only admins can see this note. The customer is not notified.</p>}
                    <label className="admin-label" htmlFor="tk-body">{mode === 'reply' ? 'Message to customer' : 'Internal note'}</label>
                    <textarea id="tk-body" className="admin-input min-h-[110px]" maxLength={4000} value={body} onChange={(e) => setBody(e.target.value)} />
                    <div className="mt-3 flex justify-end">
                      <button className="admin-btn !w-auto !py-2.5 !px-5" disabled={busy || (mode === 'note' && body.trim().length < 3) || !body.trim()}>
                        {busy ? 'Saving…' : mode === 'reply' ? 'Send reply' : 'Save note'}
                      </button>
                    </div>
                  </form>
                </Card>
              )}
              {!can.reply && !can.note && <p className="text-[13px] text-muted">{t.status === 'closed' ? 'This ticket is closed.' : 'You can view this ticket but not respond to it right now.'}</p>}
              {msg && <p className={msg.ok ? 'admin-success' : 'admin-error'} role="status">{msg.text}</p>}

              <Card title="Activity history">
                <Timeline empty="No activity yet." items={t.history.map((h) => ({
                  id: h.id,
                  label: `${ACTION_LABEL[h.action] ?? titleCase(h.action)}${h.from || h.to ? `: ${h.from ? titleCase(h.from) : '—'} → ${h.to ? titleCase(h.to) : '—'}` : ''}`,
                  detail: [h.by?.name ?? h.byRole, h.note].filter(Boolean).join(' — '), at: when(h.at),
                }))} />
              </Card>
            </div>

            <div className="space-y-5 min-w-0">
              <Card title="Ticket">
                <dl>
                  <Kv k="Status"><StatusBadge status={t.status} /></Kv>
                  <Kv k="Priority"><PriorityBadge priority={t.priority} /></Kv>
                  <Kv k="With"><TeamBadge team={t.assignedTeam} /></Kv>
                  <Kv k="Assigned to">{t.assignedTo?.name}</Kv>
                  <Kv k="Created">{when(t.createdAt)}</Kv>
                  <Kv k="Last updated">{when(t.updatedAt)}</Kv>
                </dl>
                <div className="mt-4 flex flex-wrap gap-2">
                  {can.status && <button type="button" className="admin-btn-quiet admin-btn-sm" onClick={() => setDialog({ kind: 'status' })}>Change status</button>}
                  {can.priority && <button type="button" className="admin-btn-quiet admin-btn-sm" onClick={() => { setDVal(t.priority ?? ''); setDialog({ kind: 'priority' }); }}>Set priority</button>}
                  {can.assign && <button type="button" className="admin-btn-quiet admin-btn-sm" onClick={() => { setDVal(t.assignedTo?.id ?? ''); setDialog({ kind: 'assign' }); }}>Assign</button>}
                  {can.handoffFinance && <button type="button" className="admin-btn admin-btn-sm !w-auto" onClick={() => setDialog({ kind: 'handoff' })}>Hand off to Finance</button>}
                  {can.returnToSupport && <button type="button" className="admin-btn admin-btn-sm !w-auto" onClick={() => setDialog({ kind: 'return' })}>Return to Support</button>}
                </div>
                {t.handoff && <p className="mt-3 text-[12.5px] text-muted">Handed to Finance by {t.handoff.by?.name ?? 'an admin'} on {when(t.handoff.at)}.</p>}
              </Card>

              <Card title="Requester">
                <dl>
                  <Kv k="Name">{t.requester.profilePath ? <Link to={t.requester.profilePath}>{t.requester.name ?? 'Unnamed'}</Link> : t.requester.name}</Kv>
                  <Kv k="Type"><span className="capitalize">{t.requester.role}</span></Kv>
                </dl>
              </Card>

              <Card title="Linked records">
                <dl>
                  <Kv k="Collaboration">{t.links.deal ? <Link to={t.links.deal.path}>{t.links.deal.title ?? 'Collaboration'}</Link> : null}</Kv>
                  <Kv k="Campaign">{t.links.campaign ? <Link to={t.links.campaign.path}>{t.links.campaign.title ?? 'Campaign'}</Link> : null}</Kv>
                </dl>
              </Card>

              <Card title="Financial context" aside={<Badge tone="neutral">read-only</Badge>}>
                {!t.financialContext.available ? <p className="text-[13.5px] text-muted">No payment record is linked to this ticket.</p> : (
                  <>
                    {t.financialContext.transactions.length === 0 && <p className="text-[13.5px] text-muted">No transactions found for the linked record.</p>}
                    <ul className="space-y-3">
                      {t.financialContext.transactions.map((x) => (
                        <li key={x.id} className="text-[13.5px] border-b border-line pb-2 last:border-0">
                          <div className="flex justify-between gap-2"><span className="font-semibold">{titleCase(x.type)}{x.isRefund ? ' (refund)' : ''}</span><span className="admin-tnum">{inr(x.amount)}</span></div>
                          <div className="text-[12px] text-muted">{titleCase(x.status)} · {when(x.date)}</div>
                          <div className="text-[12px] text-muted font-mono break-all">{x.reference ?? 'No reference'}</div>
                        </li>
                      ))}
                    </ul>
                    {t.financialContext.payouts.length > 0 && (
                      <div className="mt-3"><p className="admin-label">Payouts</p>
                        <ul className="space-y-1">{t.financialContext.payouts.map((p) => <li key={p.id} className="text-[13px]">{titleCase(p.status)} · {when(p.date)}</li>)}</ul>
                      </div>
                    )}
                    <p className="mt-3 text-[12px] text-muted">{t.financialContext.note}</p>
                  </>
                )}
              </Card>
            </div>
          </div>
        )}
      </AsyncState>

      <ConfirmDialog open={Boolean(dialog)} busy={busy} error={dErr} onCancel={closeDialog} onConfirm={dialogOk ? confirm : () => setDErr('Complete the required field.')}
        title={{ handoff: 'Hand off to Finance', return: 'Return to Support', assign: 'Assign ticket', status: 'Change status', priority: 'Set priority' }[dialog?.kind] ?? ''}
        body={{ handoff: 'The same ticket moves to the Finance queue. Add an internal note explaining what needs investigating. No second ticket is created and the customer is not told.',
          return: 'The same ticket goes back to Support for customer communication. Record the outcome as an internal note.', assign: 'Choose who should own this ticket.', status: 'Only valid next statuses are listed. The customer is notified of the change.', priority: 'Priority is an internal label.' }[dialog?.kind]}
        confirmLabel={{ handoff: 'Hand off', return: 'Return', assign: 'Save', status: 'Update status', priority: 'Save' }[dialog?.kind] ?? 'Confirm'}>
        {dialog?.kind === 'status' && (
          <div className="mt-4"><label className="admin-label" htmlFor="d-st">New status</label>
            <select id="d-st" className="admin-input" value={dVal} onChange={(e) => setDVal(e.target.value)}><option value="">Select…</option>{can.transitions?.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</select></div>
        )}
        {dialog?.kind === 'priority' && (
          <div className="mt-4"><label className="admin-label" htmlFor="d-pr">Priority</label>
            <select id="d-pr" className="admin-input" value={dVal} onChange={(e) => setDVal(e.target.value)}><option value="">Not set</option>{['low', 'normal', 'high', 'urgent'].map((p) => <option key={p} value={p}>{titleCase(p)}</option>)}</select></div>
        )}
        {dialog?.kind === 'assign' && (
          <div className="mt-4"><label className="admin-label" htmlFor="d-as">Assignee</label>
            <select id="d-as" className="admin-input" value={dVal} onChange={(e) => setDVal(e.target.value)}><option value="">Unassigned</option>{pool.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.level})</option>)}</select></div>
        )}
        {dialog?.kind === 'handoff' && (
          <div className="mt-4"><label className="admin-label" htmlFor="d-fa">Finance admin (optional)</label>
            <select id="d-fa" className="admin-input" value={dVal} onChange={(e) => setDVal(e.target.value)}><option value="">Whole Finance queue</option>{fin.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></div>
        )}
        {(noteNeeded || dialog?.kind === 'status') && (
          <div className="mt-4"><label className="admin-label" htmlFor="d-note">{noteNeeded ? 'Internal note (required)' : 'Note (optional, internal)'}</label>
            <textarea id="d-note" className="admin-input min-h-[90px]" maxLength={noteNeeded ? 4000 : 500} value={dText} onChange={(e) => setDText(e.target.value)} /></div>
        )}
      </ConfirmDialog>
    </ManagementShell>
  );
}