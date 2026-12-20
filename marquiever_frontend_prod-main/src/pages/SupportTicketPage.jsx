import { useEffect, useState, useCallback } from 'react';
import { Link, useParams } from 'react-router-dom';
import AppPage from '../components/AppPage';
import { api } from '../lib/api';
import { useToast, Spinner } from '../lib/ui-state';
import {
  TICKET_STATUS_LABEL, TICKET_STATUS_TONE, TICKET_CATEGORY_LABEL,
} from '../lib/support-view';

/** One ticket and its conversation. Internal notes never reach this API. */
export default function SupportTicketPage() {
  const { id } = useParams();
  const toast = useToast();
  const [t, setT] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try { setT((await api.myTicket(id)).data); } catch (e) { setError(e); } finally { setLoading(false); }
  }, [id]);
  useEffect(() => { load(); }, [load]);

  async function send(e) {
    e.preventDefault();
    if (!body.trim() || sending) return;
    setSending(true);
    try {
      const { data } = await api.replyTicket(id, body.trim());
      setT(data); setBody('');
    } catch (err) { toast.push(err.message, 'error'); } finally { setSending(false); }
  }

  const closed = t?.status === 'closed';
  return (
    <AppPage
      title={t?.subject ?? 'Ticket'}
      description={t ? `${t.ticketNumber} · ${TICKET_CATEGORY_LABEL[t.category] ?? t.category}` : undefined}
      width="max-w-[760px]" loading={loading} error={error} onRetry={load} isEmpty={!t}
      actions={t && <span className={TICKET_STATUS_TONE[t.status] ?? 'pill-quiet'}>{TICKET_STATUS_LABEL[t.status] ?? t.status}</span>}
    >
      {t && (
        <div className="space-y-4">
          <ol className="space-y-3" aria-label="Conversation">
            {t.messages.map((m) => (
              <li key={m.id} className={`flex ${m.from === 'you' ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                  m.from === 'you' ? 'bg-brand-600 text-white' : 'card'}`}>
                  <p className={`text-[11px] font-semibold mb-1 ${m.from === 'you' ? 'text-white/80' : 'text-brand-600'}`}>{m.authorLabel}</p>
                  <p className="whitespace-pre-wrap break-words">{m.body}</p>
                  <p className={`text-[10.5px] mt-1.5 tnum ${m.from === 'you' ? 'text-white/70' : 'text-muted'}`}>
                    {new Date(m.createdAt).toLocaleString()}
                  </p>
                </div>
              </li>
            ))}
          </ol>
          {t.status === 'pending' && (
            <p className="text-xs text-money-700 bg-money-50 rounded-lg px-3 py-2">Support is waiting for your reply.</p>
          )}
          {closed ? (
            <p className="text-sm text-muted">This ticket is closed. <Link to="/support/new" className="text-brand-600 underline">Raise a new ticket</Link> if you still need help.</p>
          ) : (
            <form onSubmit={send} className="card p-4 space-y-3">
              <label className="field-label" htmlFor="reply">Reply</label>
              <textarea id="reply" className="field min-h-[100px]" maxLength={4000} value={body} onChange={(e) => setBody(e.target.value)} />
              <div className="flex justify-end">
                <button className="btn-cta" disabled={!body.trim() || sending}>
                  {sending ? <><Spinner className="w-4 h-4" /> Sending…</> : 'Send reply'}
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </AppPage>
  );
}