import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import AppPage from '../components/AppPage';
import { api } from '../lib/api';
import { useToast, Spinner } from '../lib/ui-state';
import { TICKET_CATEGORIES, TICKET_CATEGORY_LABEL } from '../lib/support-view';

const ID = /^[a-f0-9]{24}$/i;

/**
 * Raise a ticket. `?category=&deal=&campaign=&transaction=` come from the screen
 * the person was on; the server re-checks that every linked record is theirs.
 * Submitting asks support for help — it never cancels, refunds or changes a deal.
 */
export default function SupportNewPage() {
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const toast = useToast();
  const linked = Object.fromEntries(
    ['deal', 'campaign', 'transaction'].filter((k) => ID.test(sp.get(k) || '')).map((k) => [k, sp.get(k)]),
  );
  const initialCat = TICKET_CATEGORIES.includes(sp.get('category')) ? sp.get('category') : 'general';
  const [category, setCategory] = useState(initialCat);
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [duplicate, setDuplicate] = useState(null);

  const valid = subject.trim().length >= 5 && description.trim().length >= 10;

  async function submit(e) {
    e.preventDefault();
    if (busy || !valid) return;
    setBusy(true); setError(null); setDuplicate(null);
    try {
      const { data } = await api.createTicket({ subject: subject.trim(), description: description.trim(), category, ...linked });
      toast.push(`Ticket ${data.ticketNumber} raised`, 'success');
      nav(`/support/${data.id}`, { replace: true });
    } catch (err) {
      if (err.status === 409 && err.detail?.details?.ticketId) setDuplicate(err.detail.details);
      else if (err.status === 409 && err.detail?.ticketId) setDuplicate(err.detail);
      setError(err.message);
    } finally { setBusy(false); }
  }

  return (
    <AppPage title="Raise a ticket" description="Tell us what happened. Replies will appear on this site." width="max-w-[640px]">
      <form onSubmit={submit} className="card p-5 space-y-4">
        {Object.keys(linked).length > 0 && (
          <p className="text-xs text-muted bg-brand-50 text-brand-700 rounded-lg px-3 py-2">
            This ticket will be attached to the {Object.keys(linked).join(' and ')} you came from.
          </p>
        )}
        <div>
          <label className="field-label" htmlFor="t-cat">Topic</label>
          <select id="t-cat" className="field" value={category} onChange={(e) => setCategory(e.target.value)}>
            {TICKET_CATEGORIES.map((c) => <option key={c} value={c}>{TICKET_CATEGORY_LABEL[c]}</option>)}
          </select>
        </div>
        <div>
          <label className="field-label" htmlFor="t-sub">Subject</label>
          <input id="t-sub" className="field" maxLength={140} value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="A short summary" />
        </div>
        <div>
          <label className="field-label" htmlFor="t-desc">What happened?</label>
          <textarea id="t-desc" className="field min-h-[140px]" maxLength={4000} value={description} onChange={(e) => setDescription(e.target.value)} />
          <p className="text-[11px] text-muted mt-1 tnum">{description.length}/4000</p>
        </div>
        {category === 'cancellation' && (
          <p className="text-xs text-muted leading-relaxed">
            Raising a ticket does not cancel anything. Support will review your request against the cancellation rules and reply here.
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-rose-600">
            {error}{duplicate && <> <Link className="underline" to={`/support/${duplicate.ticketId}`}>Open it</Link></>}
          </p>
        )}
        <div className="flex gap-2 justify-end">
          <Link to="/support" className="btn-ghost">Cancel</Link>
          <button type="submit" className="btn-cta" disabled={!valid || busy}>
            {busy ? <><Spinner className="w-4 h-4" /> Sending…</> : 'Submit ticket'}
          </button>
        </div>
      </form>
    </AppPage>
  );
}