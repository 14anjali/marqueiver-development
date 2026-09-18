import { Clock, Wallet, FileText, Lock, Handshake } from '../icons';
import { Money } from '../feedback';
import { FIELD_LABEL } from './ChangeRequestPanel';

/**
 * Everything that has happened to this collaboration, in one order.
 *
 * ── Why the timeline alone was not a history ───────────────────────────────
 *
 * `deal.timeline` records state transitions and nothing else. So a brand whose
 * card was declined saw a timeline that said "escrow pending" and stopped, with
 * the failure, the retry and the eventual verification recorded in a different
 * collection that nothing on the page read in sequence. Accepted amendments
 * were invisible here too, which is the worst of the three: the terms changed
 * and the record of the collaboration did not mention it.
 *
 * Four sources, merged and sorted by time:
 *
 *   transitions    `deal.timeline`
 *   payments       each transaction's own `history[]`, so a payment that went
 *                  pending → initiated → failed → verified reads as four events,
 *                  because that is four things that happened
 *   terms          accepted amendments, and change requests with their answers
 *   deliverables   submissions
 *
 * Merging is done here rather than on the server because each source is already
 * exposed for its own reasons and each has its own access rules; one combined
 * endpoint would be a second place for "who may see what" to be decided.
 */

const STAMP = {
  day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit',
};
const when = (d) => (d ? new Date(d).toLocaleString('en-IN', STAMP) : '');

const PAYMENT_WORD = {
  pending: 'Payment order created',
  initiated: 'Payment started',
  processing: 'Payment processing',
  verified: 'Payment verified',
  success: 'Payment verified',
  failed: 'Payment failed',
  reversed: 'Payment reversed',
};

const TONE = {
  state: 'wash text-brand-600',
  money: 'bg-money-50 text-money-700 border border-money-100',
  terms: 'bg-jade-50 text-jade-700',
  work: 'bg-bg text-muted border border-line',
  bad: 'bg-rose-50 text-rose-600',
};

const ICON = {
  state: Clock, money: Wallet, terms: Lock, work: FileText, deal: Handshake,
};

/**
 * First letter up, the rest left alone.
 *
 * Not the `capitalize` CSS class, which title-cases every word: the state names
 * need it (`escrow_pending` → "Escrow pending") and the payment lines do not, and
 * with one class over both the history read "Payment Order Created · By Brand"
 * like a press release.
 */
const sentence = (s = '') => s.charAt(0).toUpperCase() + s.slice(1);

/** `{ field: { from, to } }` → "Deadline, Included revisions". */
const fieldNames = (changes = {}) => Object.keys(changes)
  .map((k) => FIELD_LABEL[k] ?? k)
  .join(', ');

export function activityEvents({ deal, payments = [] }) {
  const out = [];

  for (const t of deal?.timeline ?? []) {
    out.push({
      kind: 'state',
      at: t.at,
      title: sentence((t.to ?? '').replace(/_/g, ' ')),
      note: t.note,
      by: t.byRole,
    });
  }

  /*
    Each state a payment passed through, not just where it ended up. A payment
    that failed and then succeeded is two facts, and the first one is the reason
    the collaboration started a day late.
  */
  for (const p of payments) {
    const steps = p.history?.length
      ? p.history
      : [{ status: p.status, at: p.createdAt }];
    for (const h of steps) {
      out.push({
        kind: h.status === 'failed' ? 'bad' : 'money',
        at: h.at ?? p.createdAt,
        title: PAYMENT_WORD[h.status] ?? `Payment ${h.status}`,
        note: [p.tranche ? `${p.tranche} tranche` : null, h.note].filter(Boolean).join(' · '),
        by: h.by,
        amount: p.amount,
      });
    }
  }

  for (const a of deal?.termsAmendments ?? []) {
    out.push({
      kind: 'terms',
      at: a.acceptedAt,
      title: `Terms amended — ${fieldNames(a.changes)}`,
      note: a.reason,
      by: a.proposedByRole,
    });
  }

  for (const c of deal?.changeRequests ?? []) {
    const fee = c.fee?.amount ?? 0;
    out.push({
      kind: 'terms',
      at: c.proposedAt,
      title: `Change requested — ${fieldNames(c.changes)}`,
      note: c.reason,
      by: c.proposedByRole,
      // The fee belongs on the line, not only in the panel: a reader scanning
      // the history is asking what this collaboration has cost.
      ...(fee > 0 ? { amount: fee } : {}),
    });

    // Paying for it is its own event — agreement and payment are two dates, and
    // the second one is when the extra work actually became due.
    if (c.fee?.paidAt) {
      out.push({
        kind: 'money',
        at: c.fee.paidAt,
        title: 'Additional fee paid',
        note: c.reason,
        amount: c.fee.amount,
      });
    }
    // An answered request is a second event: the answer is what the other party
    // needs to be able to point at later.
    if (c.respondedAt && c.status !== 'pending') {
      out.push({
        kind: c.status === 'accepted' ? 'terms' : 'state',
        at: c.respondedAt,
        // Not the raw status: the history read "Change request awaiting_payment".
        title: `Change request ${(c.status ?? '').replace(/_/g, ' ')}`,
        note: c.responseNote,
      });
    }
  }

  (deal?.workSubmissions ?? []).forEach((s, i) => {
    out.push({
      kind: 'work',
      at: s.submittedAt,
      title: `Deliverable submitted${deal.workSubmissions.length > 1 ? ` (${i + 1})` : ''}${s.late ? ' · late' : ''}`,
      note: s.note,
      by: 'creator',
    });
  });

  return out
    .filter((e) => e.at)
    .sort((a, b) => new Date(b.at) - new Date(a.at));
}

/** Labels for the recorded actions. The server's keys, spelled for a reader. */
const ACTION_LABEL = {
  'deal.created': 'Collaboration created',
  'deal.state_changed': 'Status changed',
  'offer.posted': 'Proposal sent',
  'offer.accepted': 'Proposal accepted',
  'offer.rejected': 'Proposal rejected',
  'terms.confirmed': 'Terms confirmed',
  'payment.created': 'Payment started',
  'payment.verified': 'Payment verified',
  'payment.failed': 'Payment failed',
  'escrow.released': 'Escrow released',
  'payout.initiated': 'Payout initiated',
  'payout.paid': 'Creator paid',
  'payout.failed': 'Payout failed',
  'submission.sent': 'Work submitted',
  'submission.approved': 'Work approved',
  'revision.requested': 'Revision requested',
  'change_request.proposed': 'Change requested',
  'change_request.answered': 'Change request answered',
  'dispute.raised': 'Dispute raised',
  'dispute.stage': 'Dispute stage changed',
  'dispute.resolved': 'Dispute resolved',
  'review.posted': 'Review posted',
  'application.decided': 'Application decided',
};

const KIND_FOR = {
  payment: 'money', payout: 'money', escrow: 'money',
  submission: 'work', revision: 'work',
  offer: 'terms', terms: 'terms', change_request: 'terms',
  dispute: 'bad',
};

const readable = (s) => String(s ?? '').replace(/_/g, ' ');

/**
 * A recorded entry, in the same shape the derived events use.
 *
 * Two things the merge could never carry: the person's name, and what the state
 * was before. Both are rendered where they exist and simply absent where they
 * do not — an entry that says "by the brand" because nobody was recorded is
 * worse than one that says nothing.
 */
function fromRecord(e) {
  const family = String(e.action).split('.')[0];
  const title = ACTION_LABEL[e.action] ?? readable(e.action);

  /*
    A summary that just restates the title is noise. The recorder writes one for
    every entry because most of them say something the label cannot — "Revised
    work submitted (round 1)", "Every deliverable approved" — but for a plain
    act the two are the same sentence twice.
  */
  const detail = e.summary && e.summary !== title ? e.summary : '';
  const move = e.fromState && e.toState
    ? `${readable(e.fromState)} → ${readable(e.toState)}`
    : '';
  const moveIsSummary = move && detail === `${e.fromState} → ${e.toState}`;

  return {
    kind: KIND_FOR[family] ?? 'state',
    title,
    /*
      Nobody at Marqueiver verified a payment — the gateway did, on a webhook,
      at three in the morning. "by Marqueiver" reads as a person and invites the
      question of which one, so a system act says what it was: automatic.
    */
    by: e.actorName || (e.actorRole === 'system' ? null : readable(e.actorRole)),
    automatic: e.actorRole === 'system' && !e.actorName,
    at: e.at,
    amount: typeof e.meta?.amount === 'number' ? e.meta.amount : undefined,
    note: move
      ? (moveIsSummary || !detail ? move : `${move} · ${detail}`)
      : detail,
    entity: e.entity?.label || null,
  };
}

export default function ActivityHistory({ deal, payments = [], recorded = null }) {
  /*
    The recorded log where it covers the whole collaboration, the derived merge
    otherwise.

    Not both: showing a recorded entry and a derived one for the same act would
    make the history look like the thing happened twice, which on a payment is
    the worst possible misreading. `complete` is the server's answer to "does
    this log start at the beginning", and only then is it the whole story.
  */
  const useRecord = recorded?.complete && recorded.entries?.length > 0;

  const events = useRecord
    ? [...recorded.entries].map(fromRecord).sort((a, b) => new Date(b.at) - new Date(a.at))
    : activityEvents({ deal, payments });

  return (
    <section className="card p-5">
      <h2 className="font-display font-bold text-ink text-sm mb-3">Activity history</h2>

      {!events.length ? (
        <p className="text-sm text-muted">Nothing has happened yet.</p>
      ) : (
        <ol className="space-y-3">
          {events.map((e, i) => {
            const Icon = ICON[e.kind] ?? Clock;
            return (
              <li key={i} className="flex items-start gap-3">
                <span
                  aria-hidden="true"
                  className={`w-7 h-7 rounded-full grid place-items-center shrink-0 ${TONE[e.kind] ?? TONE.state}`}
                >
                  <Icon className="w-3.5 h-3.5" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-sm text-ink">
                      <span className="font-medium">{e.title}</span>
                      {e.by && <span className="text-muted"> · by {e.by}</span>}
                      {e.automatic && <span className="text-muted"> · automatic</span>}
                      {e.entity && <span className="text-muted"> · {e.entity}</span>}
                    </span>
                    {/*
                      Every event that moved money says how much. The field was
                      already being set on payment events and never rendered, so
                      the history read "payment verified" with no figure — on the
                      page people go to precisely to find the figure.
                    */}
                    {e.amount != null && (
                      <Money amount={e.amount} className="text-xs shrink-0" />
                    )}
                  </div>
                  {e.note && <div className="text-xs text-muted mt-0.5 leading-relaxed break-words">{e.note}</div>}
                  <div className="text-xs text-muted tnum mt-0.5">{when(e.at)}</div>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}