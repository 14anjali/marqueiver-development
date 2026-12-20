import { useState, useEffect, useCallback } from 'react';
import { api } from '../../lib/api';
import { Spinner, useToast, ErrorBlock } from '../../lib/ui-state';
import { Skeleton } from '../feedback';
import { Modal } from '../overlay';
import { Check, Clock, ShieldCheck, X } from '../icons';

/**
 * The collaboration timeline.
 *
 * ── What this panel has to make obvious ─────────────────────────────────────
 *
 * Three questions, and a timeline that answers only the first is decoration:
 *
 *   1. what are the dates
 *   2. are we behind, and by how much
 *   3. whose fault is it, and what can I do about it
 *
 * The third is the one that matters when something has gone wrong, which is the
 * only time anyone opens this panel. So an overdue collaboration does not just
 * turn a badge red: it names the three things that are actually available —
 * submit anyway, agree a new date, or report that the brand caused the delay —
 * and each of those is a real action wired to a real endpoint.
 *
 * ── Agreed date and effective date are both shown ───────────────────────────
 *
 * When a brand-caused delay has been accepted, the deadline moves for the
 * creator but the *agreed* date does not change — that is the server's model and
 * it is deliberate. Showing only the new date would hide the amendment; showing
 * only the old one would nag a creator about a date that no longer binds them.
 * Both are rendered, with the extension named, so neither party has to take the
 * other's word for what happened.
 *
 * There is no control here that sets a deadline. Once the collaboration starts
 * the date is locked and moves only through an accepted change request — the
 * panel says so and points at the change request, rather than offering a field
 * that the API would refuse.
 */

const STATUS = {
  not_started: { label: 'Not started', cls: 'pill-quiet' },
  on_track: { label: 'On track', cls: 'pill-done' },
  due_soon: { label: 'Due soon', cls: 'pill-warn' },
  overdue: { label: 'Overdue', cls: 'pill-warn' },
  delivered: { label: 'Delivered', cls: 'pill-done' },
};

const DELAY_KINDS = [
  ['late_product', 'Product or sample arrived late'],
  ['late_approval', 'Approval was late'],
  ['late_feedback', 'Feedback was late'],
  ['late_clarification', 'A clarification was late'],
  ['delayed_information', 'Information was delayed'],
  ['other', 'Something else on the brand side'],
];

const CLAIM_STATE = {
  pending: { label: 'Awaiting the brand', cls: 'pill-wait' },
  accepted: { label: 'Accepted', cls: 'pill-done' },
  upheld: { label: 'Upheld by Marqueiver', cls: 'pill-done' },
  disputed: { label: 'Disputed — with Marqueiver', cls: 'pill-warn' },
  rejected: { label: 'Not accepted', cls: 'pill-quiet' },
};

const fmt = (d) => (d
  ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
  : null);

export default function TimelinePanel({ dealId, role, state }) {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [reporting, setReporting] = useState(false);

  const load = useCallback(async () => {
    try {
      const { data: d } = await api.dealTimeline(dealId);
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
      <div className="card-edge p-5 sm:p-6" aria-busy="true" aria-label="Loading the timeline">
        <Skeleton className="h-5 w-40 rounded" />
        <div className="mt-6 space-y-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex gap-3">
              <Skeleton className="w-8 h-8" circle />
              <div className="flex-1">
                <Skeleton className="h-3.5 w-36 rounded" />
                <Skeleton className="h-3 w-24 rounded mt-2" />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  const status = STATUS[data.status] ?? STATUS.not_started;
  const overdue = data.status === 'overdue';
  const isCreator = role === 'creator';

  return (
    <div className="card-edge p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display font-extrabold text-lg text-ink">Timeline</h2>
        <div className="flex items-center gap-2">
          <span className={`${status.cls} text-[11px]`}>{status.label}</span>
          {data.locked && (
            <span className="pill-quiet text-[11px]" title={`Dates locked ${fmt(data.lockedAt)}`}>
              <ShieldCheck className="w-3 h-3" /> Dates agreed
            </span>
          )}
        </div>
      </div>

      {/* The one line that says how much time is left, in words rather than a
          date the reader has to subtract today from. */}
      {data.daysRemaining !== null && !['delivered', 'not_started'].includes(data.status) && (
        <p className={`text-sm mt-2 ${overdue ? 'text-rose-600 font-medium' : 'text-ink-soft'}`}>
          {overdue
            ? `${Math.abs(data.daysRemaining)} day${Math.abs(data.daysRemaining) === 1 ? '' : 's'} past the deadline.`
            : `${data.daysRemaining} day${data.daysRemaining === 1 ? '' : 's'} left to deliver.`}
        </p>
      )}

      <ol className="mt-6 relative">
        <span className="absolute left-4 top-3 bottom-3 w-px bg-line" aria-hidden="true" />
        {data.milestones.map((m) => (
          <Milestone key={m.key} m={m} status={data.status} />
        ))}
      </ol>

      {/*
        What to do about it, not just that it happened.

        An overdue banner with no actions is a scolding. These three are the
        real options, and the copy is careful not to promise anything the system
        does not do: nothing is cancelled, and a late submission is accepted.
      */}
      {overdue && (
        <div className="mt-6 rounded-xl2 border border-money-100 bg-money-50 p-4">
          <p className="text-sm font-semibold text-ink">This collaboration is overdue</p>
          <p className="text-[13px] text-ink-soft mt-1.5 leading-relaxed">
            Nothing is cancelled and the money stays in escrow.
            {isCreator
              ? ' You can still submit — it will be marked late. If the delay was caused by the brand, report it below. If you need more time, send a change request with a new date.'
              : ' The creator can still submit. If more time is needed, a change request with a new date applies once both sides accept.'}
          </p>
        </div>
      )}

      {/* ── delays ── */}
      <div className="mt-6 pt-5 border-t border-line">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-ink">Brand-caused delays</h3>
            <p className="text-xs text-muted mt-0.5">
              {data.extensionDays > 0
                ? `${data.extensionDays} day${data.extensionDays === 1 ? '' : 's'} added to the delivery window.`
                : 'Time lost to the brand does not count against the creator — once it is accepted.'}
            </p>
          </div>
          {isCreator && ['in_progress', 'revision'].includes(state) && (
            <button type="button" onClick={() => setReporting(true)} className="btn-outline !py-1.5 !px-3 !text-xs">
              Report a delay
            </button>
          )}
        </div>

        {data.delays.length === 0 ? (
          <p className="text-[13px] text-muted mt-3">Nothing reported.</p>
        ) : (
          <ul className="mt-3 space-y-2.5">
            {data.delays.map((d) => (
              <DelayRow
                key={d.id}
                claim={d}
                dealId={dealId}
                role={role}
                onDone={load}
                toast={toast}
              />
            ))}
          </ul>
        )}
      </div>

      <ReportDelayDialog
        open={reporting}
        onClose={() => setReporting(false)}
        dealId={dealId}
        onDone={() => { setReporting(false); load(); }}
        toast={toast}
      />
    </div>
  );
}

/* ──────────────────────────────── milestones ───────────────────────────────── */

function Milestone({ m, status }) {
  const past = Boolean(m.date) && new Date(m.date) <= new Date();
  const extended = m.key === 'deliverable_deadline' && m.extensionDays > 0;

  /*
    A passed date is not a met deadline.

    This drew a green tick on anything whose date was in the past, which is
    right for a planning milestone — the campaign did start, applications did
    close — and badly wrong for the deliverable deadline, where "the date has
    gone by" and "the work is in" are opposite outcomes. An overdue
    collaboration was showing a tick beside the deadline it had missed, two
    lines above a banner saying it was overdue.

    So the deadline row reads the delivery status instead of the clock, and the
    review window is only "done" once something has actually been submitted
    into it.
  */
  const state = m.key === 'deliverable_deadline'
    ? (status === 'delivered' ? 'met' : status === 'overdue' ? 'missed' : 'ahead')
    : m.key === 'review_window'
      ? (m.openedAt ? 'met' : 'ahead')
      : past ? 'met' : 'ahead';

  const tone = {
    met: 'bg-jade-50 text-jade-600',
    missed: 'bg-rose-50 text-rose-600',
    ahead: 'bg-bg text-muted border border-line',
  }[state];

  return (
    <li className="relative pl-12 pb-5 last:pb-0">
      <span
        className={`absolute left-0 top-0.5 w-8 h-8 rounded-xl2 flex items-center justify-center
                    ring-4 ring-white ${tone}`}
        aria-hidden="true"
      >
        {state === 'met' ? <Check className="w-4 h-4" />
          : state === 'missed' ? <X className="w-4 h-4" />
            : <Clock className="w-3.5 h-3.5" />}
      </span>

      <p className="text-sm font-medium text-ink leading-tight">{m.label}</p>

      {m.pending ? (
        // A relative deadline before the work starts has no date. Saying so
        // beats printing a number the creator has to compute themselves.
        <p className="text-[13px] text-muted mt-1">
          {m.relativeDays} days after the collaboration starts
        </p>
      ) : m.date ? (
        <p className="text-[13px] text-ink-soft mt-1 tnum">
          {fmt(m.date)}
          {m.actual && <span className="text-muted"> · actual</span>}
          {m.windowDays ? <span className="text-muted"> · {m.windowDays}-day window</span> : null}
        </p>
      ) : (
        <p className="text-[13px] text-muted mt-1">Not set</p>
      )}

      {/*
        Both dates, when they differ. The agreed date is what the two sides
        signed and it is not rewritten by a delay; the effective date is what
        the creator is measured against now. Hiding either one lets one party
        believe something the record does not say.
      */}
      {extended && (
        <p className="text-[12px] text-muted mt-1">
          Agreed {fmt(m.agreed)} · extended by {m.extensionDays} day
          {m.extensionDays === 1 ? '' : 's'} of accepted brand delay
        </p>
      )}
    </li>
  );
}

/* ────────────────────────────────── delays ─────────────────────────────────── */

function DelayRow({ claim, dealId, role, onDone, toast }) {
  const [busy, setBusy] = useState(false);
  const meta = CLAIM_STATE[claim.status] ?? CLAIM_STATE.pending;
  const canAnswer = role === 'brand' && claim.status === 'pending';

  async function answer(decision) {
    setBusy(true);
    try {
      await api.respondToDelay(dealId, claim.id, { decision });
      toast.push(
        decision === 'accepted'
          ? 'Delay accepted — the delivery window has moved'
          : 'Delay disputed — Marqueiver will review it',
        decision === 'accepted' ? 'success' : 'info',
      );
      await onDone();
    } catch (err) {
      toast.push(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="rounded-xl2 border border-line bg-white p-3.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[13.5px] font-medium text-ink">{claim.label}</p>
          <p className="text-xs text-muted mt-0.5 tnum">
            {fmt(claim.from)}
            {claim.to ? ` – ${fmt(claim.to)}` : ''} · {claim.days} day
            {claim.days === 1 ? '' : 's'}
            {claim.counted ? ' · counted' : ''}
          </p>
        </div>
        <span className={`${meta.cls} text-[11px] shrink-0`}>{meta.label}</span>
      </div>

      <p className="text-[13px] text-ink-soft mt-2 leading-relaxed">{claim.description}</p>

      {claim.responseNote && (
        <p className="text-xs text-muted mt-2 italic">&ldquo;{claim.responseNote}&rdquo;</p>
      )}

      {canAnswer && (
        <div className="flex flex-wrap gap-2 mt-3">
          <button type="button" disabled={busy} onClick={() => answer('accepted')}
            className="btn-brand !py-1.5 !px-3 !text-xs">
            {busy ? <Spinner className="w-3.5 h-3.5" /> : <Check className="w-3.5 h-3.5" />}
            Accept
          </button>
          <button type="button" disabled={busy} onClick={() => answer('disputed')}
            className="btn-ghost !py-1.5 !px-3 !text-xs">
            <X className="w-3.5 h-3.5" /> Dispute
          </button>
        </div>
      )}
    </li>
  );
}

function ReportDelayDialog({ open, onClose, dealId, onDone, toast }) {
  const [kind, setKind] = useState('late_product');
  const [description, setDescription] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState(false);

  const valid = description.trim().length >= 10 && from;

  async function submit() {
    if (!valid) return;
    setBusy(true);
    try {
      await api.reportDelay(dealId, {
        kind,
        description: description.trim(),
        from,
        ...(to ? { to } : {}),
      });
      toast.push('Delay reported — the brand has been asked to confirm it', 'success');
      setDescription(''); setFrom(''); setTo('');
      await onDone();
    } catch (err) {
      toast.push(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Report a brand-caused delay"
      description="This does not move the deadline on its own. The brand is asked to confirm it, and Marqueiver decides if they dispute it."
      footer={(
        <>
          <button type="button" onClick={onClose} className="btn-ghost">Cancel</button>
          <button type="button" onClick={submit} disabled={!valid || busy} className="btn-brand">
            {busy ? <><Spinner className="w-4 h-4" /> Sending…</> : 'Report delay'}
          </button>
        </>
      )}
    >
      <div className="space-y-4">
        <div>
          <label htmlFor="delay-kind" className="field-label">What was delayed</label>
          <select id="delay-kind" value={kind} onChange={(e) => setKind(e.target.value)} className="field bg-white">
            {DELAY_KINDS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </select>
        </div>

        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor="delay-from" className="field-label">Delay started</label>
            <input id="delay-from" type="date" value={from}
              onChange={(e) => setFrom(e.target.value)} className="field" />
          </div>
          <div>
            <label htmlFor="delay-to" className="field-label">
              Ended <span className="font-normal text-muted">— leave blank if ongoing</span>
            </label>
            <input id="delay-to" type="date" value={to}
              onChange={(e) => setTo(e.target.value)} className="field" />
          </div>
        </div>

        <div>
          <label htmlFor="delay-why" className="field-label">What happened</label>
          <textarea
            id="delay-why"
            rows={4}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="field resize-y"
            placeholder="What you were waiting for, when you asked for it, and what it stopped you doing."
          />
          <p className="mt-1.5 text-xs text-muted">
            Be specific — this is what the brand and, if it comes to it, Marqueiver will read.
          </p>
        </div>
      </div>
    </Modal>
  );
}