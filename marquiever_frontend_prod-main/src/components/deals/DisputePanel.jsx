import { useState, useEffect, useCallback } from 'react';
import { api } from '../../lib/api';
import { Spinner, useToast, ErrorBlock } from '../../lib/ui-state';
import { Money, Skeleton } from '../feedback';
import { Check, Clock, ShieldCheck, X } from '../icons';

/**
 * Disputes, from both sides of one.
 *
 * ── What this has to do ────────────────────────────────────────────────────
 *
 * Three quite different jobs, and they are the same panel because they are the
 * same question asked at three moments:
 *
 *   nothing wrong yet   a way to report something, without shouting about it
 *   dispute open        where has it got to, and what is frozen
 *   decided             what was determined, and what happened to the money
 *
 * The middle one is the one that matters. A person who has raised a dispute and
 * hears nothing assumes it went nowhere, and the stage list is the cheapest
 * possible answer to "is anybody looking at this".
 *
 * ── Raising one is deliberately quiet ──────────────────────────────────────
 *
 * The entry point is a plain link, not a red button sitting on every
 * collaboration. Most collaborations are fine, and a prominent "Raise a
 * dispute" control on a healthy one invites the nuclear option for something a
 * message would have fixed. It is there, it is findable, and it does not
 * suggest itself.
 *
 * ── The hold is stated as a fact about money ───────────────────────────────
 *
 * "Payments are held" with no explanation reads, to whoever is owed, as the
 * platform keeping their money. So the copy says what is held, what is not, and
 * that the collaboration itself carries on — which is true, and is the part
 * people do not expect.
 */

const STAGE_ICON = {
  done: <Check className="w-3.5 h-3.5 text-jade-700" />,
  now: <Clock className="w-3.5 h-3.5 text-ink" />,
  todo: <span className="w-1.5 h-1.5 rounded-full bg-line inline-block" aria-hidden="true" />,
};

const OUTCOME_LABEL = {
  creator_favour: 'Decided for the creator',
  brand_favour: 'Decided for the brand',
  split: 'Split between both parties',
  no_action: 'No change — the collaboration continues',
  withdrawn: 'Withdrawn',
};

const fmt = (d) => (d
  ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
  : null);

export default function DisputePanel({ dealId, role, onUpdated }) {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [formOpen, setFormOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const [reason, setReason] = useState('');
  const [detail, setDetail] = useState('');
  const [desiredOutcome, setDesiredOutcome] = useState('');

  const load = useCallback(async () => {
    try {
      const { data: d } = await api.dealDisputes(dealId);
      setData(d);
    } catch (err) {
      setError(err);
    }
  }, [dealId]);

  useEffect(() => { load(); }, [load]);

  if (error) {
    return (
      <div className="card-edge p-5 sm:p-6">
        <ErrorBlock error={error} onRetry={() => { setError(null); load(); }} />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="card-edge p-5 sm:p-6" aria-busy="true" aria-label="Loading disputes">
        <Skeleton className="h-5 w-28 rounded" />
        <Skeleton className="h-12 rounded-xl2 mt-4" />
      </div>
    );
  }

  // Nothing open, nothing past, and nothing raisable: this collaboration has
  // not reached a point where a dispute means anything.
  if (!data.open && !data.history.length && !data.canRaise) return null;

  const raisable = data.reasons.filter((r) => r.allowed);

  async function submit(e) {
    e.preventDefault();
    if (!reason) { toast.push('Pick what the dispute is about', 'error'); return; }
    if (detail.trim().length < 20) {
      toast.push('Please describe what happened — a few sentences is enough', 'error');
      return;
    }

    setBusy(true);
    try {
      const { data: d } = await api.raiseDispute(dealId, {
        reason,
        detail: detail.trim(),
        desiredOutcome: desiredOutcome.trim() || undefined,
      });
      setData(d);
      setFormOpen(false);
      setReason(''); setDetail(''); setDesiredOutcome('');
      toast.push('Dispute raised — payments on this collaboration are held', 'info');
      onUpdated?.();
    } catch (err) {
      toast.push(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card-edge p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display font-extrabold text-lg text-ink">Dispute</h2>
        {data.open
          ? <span className="pill-warn text-[11px]"><ShieldCheck className="w-3 h-3" /> {data.open.stageLabel}</span>
          : data.history.length
            ? <span className="pill-quiet text-[11px]">Resolved</span>
            : null}
      </div>

      {/* ── the open one ── */}
      {data.open && (
        <>
          <p className="text-[13px] text-ink mt-3">
            <span className="font-semibold">{data.open.reasonLabel}</span>
            <span className="text-muted">
              {' · raised by the '}{data.open.raisedByRole}{' on '}{fmt(data.open.openedAt)}
            </span>
          </p>
          {data.open.detail && (
            <p className="text-[13px] text-ink-soft mt-2 leading-relaxed whitespace-pre-line">
              {data.open.detail}
            </p>
          )}
          {data.open.desiredOutcome && (
            <p className="text-[12.5px] text-muted mt-2 leading-relaxed">
              Asked for: {data.open.desiredOutcome}
            </p>
          )}

          <Stages stages={data.stages} reached={data.open.stages} current={data.open.stage} />

          {/*
            Only while it is genuinely held. Once a determination exists the
            money is being settled according to it, and "payments are held"
            would be telling somebody their money is frozen at the moment it is
            actually on its way to them.
          */}
          {!data.open.resolution && <HoldNotice />}

          {data.open.resolution && <Determination resolution={data.open.resolution} />}
        </>
      )}

      {/* ── raising one ── */}
      {!data.open && data.canRaise && !formOpen && (
        <div className="mt-3">
          <p className="text-[13px] text-muted leading-relaxed">
            Something gone wrong that you and the other party cannot settle between you? Raising a
            dispute holds the payments on this collaboration and puts it in front of Marqueiver.
          </p>
          <button type="button" onClick={() => setFormOpen(true)}
            className="btn-ghost !py-1.5 !px-3 !text-xs mt-3">
            <ShieldCheck className="w-3.5 h-3.5" /> Raise a dispute
          </button>
        </div>
      )}

      {!data.open && formOpen && (
        <form onSubmit={submit} className="mt-4">
          <fieldset disabled={busy} className="space-y-4">
            <div>
              <label className="field-label" htmlFor="dispute-reason">What is this about?</label>
              <select id="dispute-reason" className="field" value={reason}
                onChange={(e) => setReason(e.target.value)}>
                <option value="">Choose one…</option>
                {/*
                  Only the categories the server says are raisable on this
                  collaboration right now. A greyed-out option nobody can pick
                  is a question about why.
                */}
                {raisable.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
              </select>
            </div>

            <div>
              <label className="field-label" htmlFor="dispute-detail">What happened?</label>
              <textarea id="dispute-detail" className="field min-h-[110px]" maxLength={5000}
                value={detail} onChange={(e) => setDetail(e.target.value)}
                placeholder="Dates, amounts, what was agreed and what happened instead." />
              <p className="text-[11px] text-muted mt-1">
                Your messages, the agreed terms, every submission and every payment on this
                collaboration are already on the record — you do not need to repeat them here.
              </p>
            </div>

            <div>
              <label className="field-label" htmlFor="dispute-outcome">
                What would resolve it? <span className="text-muted font-normal">(optional)</span>
              </label>
              <input id="dispute-outcome" className="field" maxLength={2000}
                value={desiredOutcome} onChange={(e) => setDesiredOutcome(e.target.value)}
                placeholder="A refund, the remaining deliverable, more time…" />
            </div>

            <div className="rounded-xl2 border border-money-100 bg-money-50 p-3.5">
              <p className="text-[12.5px] text-ink-soft leading-relaxed">
                Raising this holds the payments on this collaboration until Marqueiver has looked at
                it. You can keep messaging and sending work in the meantime — most disputes are
                settled that way.
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <button type="submit" className="btn-brand">
                {busy ? <><Spinner className="w-4 h-4" /> Raising…</> : 'Raise the dispute'}
              </button>
              <button type="button" className="btn-ghost" onClick={() => setFormOpen(false)}>
                Cancel
              </button>
            </div>
          </fieldset>
        </form>
      )}

      {/* ── what has been decided before ── */}
      {data.history.length > 0 && (
        <div className={data.open || formOpen ? 'mt-6 pt-5 border-t border-line' : 'mt-4'}>
          <h3 className="text-sm font-semibold text-ink">Previous disputes</h3>
          <div className="space-y-3 mt-3">
            {data.history.map((d) => (
              <div key={d.id} className="rounded-xl2 border border-line bg-bg p-3.5">
                <p className="text-[13px] font-medium text-ink">{d.reasonLabel}</p>
                <p className="text-[11px] text-muted mt-0.5">
                  Raised by the {d.raisedByRole} on {fmt(d.openedAt)} · closed {fmt(d.closedAt)}
                </p>
                {d.resolution && <Determination resolution={d.resolution} compact />}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/* ────────────────────────────────── pieces ─────────────────────────────────── */

/**
 * The seven stages, with the ones already reached marked.
 *
 * Drawn from the dispute's own stage history rather than from the index of the
 * current stage: a case that was withdrawn at review never passed through
 * evidence review, and ticking it because it comes earlier in the list would be
 * inventing a step that did not happen.
 */
function Stages({ stages, reached, current }) {
  const seen = new Set((reached ?? []).map((s) => s.stage));
  const at = (reached ?? []).reduce((acc, s) => ({ ...acc, [s.stage]: s.at }), {});

  return (
    <ol className="mt-5 space-y-2.5">
      {stages.map(({ key, label }) => {
        const state = key === current ? 'now' : seen.has(key) ? 'done' : 'todo';
        return (
          <li key={key} className="flex items-start gap-2.5">
            {/*
              A fixed box that centres its own content. Without it the 6px dot
              for an unreached stage sits on the text baseline — which puts it
              below the label it belongs to, and the three upcoming stages read
              as a different list from the ticked ones.
            */}
            <span className="w-3.5 h-[1.15rem] shrink-0 inline-flex items-center justify-center">
              {STAGE_ICON[state]}
            </span>
            <div className="min-w-0">
              <p className={`text-[13px] ${
                state === 'now' ? 'font-semibold text-ink'
                  : state === 'done' ? 'text-jade-700' : 'text-muted'}`}
              >
                {label}
              </p>
              {at[key] && <p className="text-[11px] text-muted mt-0.5">{fmt(at[key])}</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** What is frozen, and — the part people do not expect — what is not. */
function HoldNotice() {
  return (
    <div className="mt-5 rounded-xl2 border border-money-100 bg-money-50 p-3.5">
      <p className="text-[13px] font-medium text-ink">Payments are held</p>
      <p className="text-[12.5px] text-ink-soft mt-1 leading-relaxed">
        The remaining payment, the escrow release and the creator payout are all paused until this
        is resolved. Nothing has been lost — whatever was paid is still held by Marqueiver.
      </p>
      <p className="text-[12.5px] text-ink-soft mt-2 leading-relaxed">
        Everything else carries on. You can still message, send work and request revisions, and most
        disputes end because one of those settles it.
      </p>
    </div>
  );
}

function Determination({ resolution, compact = false }) {
  const moved = resolution.creatorShare !== null || resolution.brandRefund !== null;

  return (
    <div className={compact ? 'mt-2' : 'mt-5 pt-5 border-t border-line'}>
      {!compact && <h3 className="text-sm font-semibold text-ink">Determination</h3>}
      <p className={`text-[13px] ${compact ? 'text-ink-soft' : 'text-ink mt-1'}`}>
        {OUTCOME_LABEL[resolution.outcome] ?? resolution.outcome}
        <span className="text-muted"> · {fmt(resolution.decidedAt)}</span>
      </p>
      {resolution.summary && (
        <p className="text-[12.5px] text-ink-soft mt-1.5 leading-relaxed whitespace-pre-line">
          {resolution.summary}
        </p>
      )}
      {moved && (
        <p className="text-[12.5px] text-ink-soft mt-2">
          Creator <Money amount={resolution.creatorShare ?? 0} className="!text-[12.5px]" />
          {' · brand refund '}
          <Money amount={resolution.brandRefund ?? 0} className="!text-[12.5px]" />
        </p>
      )}
    </div>
  );
}

/** Exported for the chat bubble — the same vocabulary, in one place. */
export const PROTECTION_FLAG_LABELS = {
  off_platform_payment: 'Payment outside Marqueiver',
  escrow_bypass: 'Skipping escrow',
  off_platform_settlement: 'Settling off Marqueiver',
  upi_id: 'UPI ID shared',
  bank_account: 'Bank details shared',
  payment_link: 'External payment link',
};

/**
 * The marker on a flagged message.
 *
 * Attached to the message rather than shown as a banner, because the useful
 * fact is *which* message, and a banner at the top of a thread makes everybody
 * look guilty. It does not hide or blur anything: the message was delivered,
 * and pretending otherwise would be the platform editing a conversation it
 * later asks an adjudicator to read.
 */
export function ProtectionFlag({ flags = [] }) {
  if (!flags.length) return null;

  return (
    <div className="mt-1.5 inline-flex items-start gap-1.5 rounded-lg border border-rose-100 bg-rose-50/60 px-2 py-1">
      <X className="w-3 h-3 text-rose-600 shrink-0 mt-0.5" />
      <span className="text-[11px] text-ink-soft leading-snug">
        {flags.map((f) => PROTECTION_FLAG_LABELS[f.key] ?? f.key).join(' · ')}
        {' — '}
        Marqueiver can only protect payments made through it.
      </span>
    </div>
  );
}