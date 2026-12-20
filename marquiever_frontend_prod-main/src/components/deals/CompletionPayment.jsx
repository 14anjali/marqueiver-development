import { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { openCashfreeCheckout } from '../../lib/cashfree';
import { Spinner, useToast, ErrorBlock } from '../../lib/ui-state';
import { Money, Skeleton } from '../feedback';
import { Check, Clock, ShieldCheck, Wallet, X } from '../icons';

/**
 * The final payment, and getting the creator paid.
 *
 * ── What this panel is for ─────────────────────────────────────────────────
 *
 * A Marqueiver collaboration is funded half up front and half on completion.
 * The advance has always been charged for real; the balance was modelled and
 * never collected, so a 50/50 collaboration could be delivered, approved, and
 * then simply not finish. This panel is the other half, and it is the last
 * thing that happens on a deal — so it has to be legible to two people who want
 * different assurances out of it:
 *
 *   the brand    what am I paying, what did I already pay, and did it land
 *   the creator  has the money been collected, and is it on its way to me
 *
 * Both get the same numbers off the same record. Nothing here is computed in the
 * browser: the figures are the ones frozen at acceptance, and a summary that
 * recomputed them would eventually disagree with the payout that actually ran.
 *
 * ── Two ledgers, shown as two ledgers ──────────────────────────────────────
 *
 * The payment (brand → escrow) and the payout (escrow → creator's bank) are
 * separate sequences with separate states, and collapsing them into one
 * progress bar is how a creator ends up believing a verified payment means
 * money in their account. They are drawn as two tracks, in order, and the
 * collaboration is not complete until the second one finishes.
 *
 * ── The failure path is the point ──────────────────────────────────────────
 *
 * Most of this panel is only ever read when something went wrong. A failure
 * therefore does not just turn red: it names the reason the provider gave, and
 * offers the three things that can actually be done — try again, check the
 * details the money was sent to, or talk to a person. A dead end with a red
 * badge is where support tickets come from.
 */

/** The five payment states, exactly as the Transaction record names them. */
const PAYMENT_STATE = {
  pending: { label: 'Pending', cls: 'pill-quiet' },
  initiated: { label: 'Initiated', cls: 'pill-wait' },
  processing: { label: 'Processing', cls: 'pill-wait' },
  verified: { label: 'Verified', cls: 'pill-done' },
  failed: { label: 'Failed', cls: 'pill-warn' },
  // Rows written before the states were named.
  success: { label: 'Verified', cls: 'pill-done' },
};

/**
 * The payout states.
 *
 * `paid` says "Creator paid" and it is the only one that does, because it is
 * the only one the provider has confirmed. `processing` means the transfer was
 * accepted and is with the bank — true, and not the same thing.
 */
const PAYOUT_STATE = {
  pending: { label: 'Payout queued', cls: 'pill-quiet' },
  processing: { label: 'Payout initiated · processing', cls: 'pill-wait' },
  paid: { label: 'Creator paid', cls: 'pill-done' },
  failed: { label: 'Payout failed', cls: 'pill-warn' },
};

const fmt = (d) => (d
  ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
  : null);

export default function CompletionPayment({ dealId, role, state, onUpdated }) {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState('');

  const load = useCallback(async () => {
    try {
      const { data: d } = await api.dealCompletion(dealId);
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
      <div className="card-edge p-5 sm:p-6" aria-busy="true" aria-label="Loading the final payment">
        <Skeleton className="h-5 w-44 rounded" />
        <div className="grid sm:grid-cols-3 gap-3 mt-5">
          {[0, 1, 2].map((i) => <Skeleton key={i} className="h-20 rounded-xl2" />)}
        </div>
      </div>
    );
  }

  // A collaboration funded in one payment has no second half to ask for, and a
  // panel about a balance that does not exist is noise.
  if (!data.split) return null;

  const isBrand = role === 'brand';
  const payout = data.payout;
  const balanceTxn = data.payments.filter((p) => p.tranche === 'balance').at(-1) ?? null;

  /* ── paying ── */
  async function payBalance() {
    setBusy('pay');
    try {
      const { data: session } = await api.startBalancePayment(dealId);
      if (session.gateway === 'mock') {
        toast.push('Mock mode: no real payment was taken', 'info');
      } else {
        const result = await openCashfreeCheckout(session.paymentSessionId);
        if (!result.ok) { toast.push(result.message, 'error'); setBusy(''); await load(); return; }
      }
      /*
        Deliberately not marking anything paid here. The browser coming back from
        checkout is not confirmation — the signature-verified webhook is, and it
        may land a moment later. So this refreshes and shows whatever is true.
      */
      toast.push('Payment submitted — waiting for the gateway to confirm it', 'info');
      await load();
      onUpdated?.();
    } catch (e) {
      toast.push(e.message, 'error');
    } finally {
      setBusy('');
    }
  }

  async function retry() {
    setBusy('retry');
    try {
      const { data: d } = await api.retryPayout(dealId);
      setData(d);
      toast.push('Payout retried', 'info');
      onUpdated?.();
    } catch (e) {
      toast.push(e.message, 'error');
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="card-edge p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display font-extrabold text-lg text-ink">Final payment</h2>
        {payout?.status === 'paid' && (
          <span className="pill-done text-[11px]"><Check className="w-3 h-3" /> Settled</span>
        )}
      </div>

      {/* ── the three figures ── */}
      <div className="grid sm:grid-cols-3 gap-3 mt-5">
        <Figure label="Total" amount={data.total} tone="ink" />
        <Figure
          label={`Advance · ${data.advance.pct}%`}
          amount={data.advance.amount}
          tone={data.advance.paid ? 'done' : 'quiet'}
          note={data.advance.paid ? `Paid ${fmt(data.advance.paidAt) ?? ''}`.trim() : 'Not paid'}
        />
        <Figure
          label={`Remaining · ${data.balance.pct}%`}
          amount={data.balance.amount}
          tone={data.balance.paid ? 'done' : 'money'}
          note={data.balance.paid ? `Paid ${fmt(data.balance.paidAt) ?? ''}`.trim() : 'Due on approval'}
        />
      </div>

      {/* ── what the creator actually receives ── */}
      {data.creator.net > 0 && (
        <p className="text-xs text-muted mt-3 leading-relaxed">
          The creator receives <Money amount={data.creator.net} className="!text-xs" /> after
          {data.creator.commissionPct !== null ? ` the ${data.creator.commissionPct}%` : ''} commission
          of <Money amount={data.creator.commission} className="!text-xs" />. These are the figures
          frozen when the terms were accepted.
        </p>
      )}

      {/* ── track 1: the brand's payment ── */}
      <Track
        title="Payment"
        subtitle="Brand to escrow"
        state={data.balance.paid ? 'verified' : (balanceTxn?.status ?? 'pending')}
        map={PAYMENT_STATE}
        attempt={balanceTxn?.attempt}
      />

      {!data.balance.paid && (
        <div className="mt-3">
          {!data.balance.payable ? (
            /*
              Not payable yet, and the reason is named. The balance is the
              payment for work the brand has seen, so it unlocks on approval —
              a disabled button with no explanation reads as a broken page.
            */
            <p className="text-[13px] text-muted leading-relaxed">
              {data.balance.blockedBy.length
                ? `The remaining amount is due once the work is approved — ${data.balance.blockedBy.join(', ')} `
                  + `${data.balance.blockedBy.length === 1 ? 'is' : 'are'} still to review.`
                : 'The remaining amount is due once the deliverables are approved.'}
            </p>
          ) : isBrand ? (
            /*
              After a decline the retry lives inside the failure block, next to
              the reason. A second identical button above it would just be two
              ways to do the same thing, one of them without the explanation.
            */
            balanceTxn?.status === 'failed' ? (
              <PaymentFailure onRetry={payBalance} busy={busy === 'pay'} amount={data.balance.amount} dealId={dealId} />
            ) : (
              <button type="button" onClick={payBalance} disabled={busy === 'pay'}
                className="btn-money w-full sm:w-auto justify-center">
                {busy === 'pay'
                  ? <><Spinner className="w-4 h-4" /> Opening checkout…</>
                  : <>Pay remaining <Money amount={data.balance.amount} className="!text-inherit" /></>}
              </button>
            )
          ) : (
            <p className="text-[13px] text-ink-soft leading-relaxed">
              You have approved the work, so the brand can now pay the remaining amount.
              Your payout goes out as soon as it clears.
            </p>
          )}
        </div>
      )}

      {/* ── track 2: the creator's payout ── */}
      {(data.balance.paid || payout) && (
        <>
          <Track
            title="Payout"
            subtitle={payout?.destination ? `To ${payout.destination}` : 'To the creator'}
            state={payout?.status ?? 'pending'}
            map={PAYOUT_STATE}
            attempt={payout?.attempt > 1 ? payout.attempt : null}
          />

          {payout?.status === 'paid' && (
            <p className="text-[13px] text-jade-700 mt-2 inline-flex items-center gap-1.5">
              <Check className="w-3.5 h-3.5" />
              <Money amount={payout.net} className="!text-[13px] !text-jade-700" /> reached
              {' '}{payout.destination ?? 'the creator'} on {fmt(payout.completedAt)}.
            </p>
          )}

          {payout?.status === 'processing' && (
            <p className="text-[13px] text-ink-soft mt-2 leading-relaxed">
              The transfer is with the bank. The collaboration is marked complete once it
              confirms — not before, because an accepted transfer can still bounce.
            </p>
          )}

          {payout?.status === 'pending' && payout.failureReason === 'No payout method on file' && (
            <PayoutMethodNeeded isCreator={role === 'creator'} />
          )}

          {payout?.status === 'failed' && (
            <PayoutFailure
              payout={payout}
              onRetry={retry}
              busy={busy === 'retry'}
              dealId={dealId}
              state={state}
            />
          )}
        </>
      )}
    </div>
  );
}

/* ────────────────────────────────── pieces ─────────────────────────────────── */

function Figure({ label, amount, note, tone }) {
  const tones = {
    ink: 'bg-bg border-line',
    done: 'bg-jade-50 border-jade-100',
    money: 'bg-money-50 border-money-100',
    quiet: 'bg-white border-line',
  };
  return (
    <div className={`rounded-xl2 border p-3.5 ${tones[tone] ?? tones.quiet}`}>
      <p className="text-[11px] uppercase tracking-wider text-muted">{label}</p>
      <p className="money text-xl mt-1"><Money amount={amount} /></p>
      {note && <p className="text-[11px] text-muted mt-1">{note}</p>}
    </div>
  );
}

/**
 * One sequence, drawn as a row of states with the current one marked.
 *
 * The states are shown in full rather than as a single badge, because "where is
 * this and what comes next" is the question, and a badge answers only half of
 * it.
 */
function Track({ title, subtitle, state, map, attempt }) {
  const failed = state === 'failed';
  /*
    `failed` is a branch off the sequence, not a step at the end of it. Drawing
    it as an upcoming state after a creator has been paid says the transfer may
    still fail — so it only appears when it is what happened.
  */
  const keys = Object.keys(map).filter((k) => k !== 'success' && (k !== 'failed' || failed));
  const currentIndex = keys.indexOf(state);
  const meta = map[state] ?? map[keys[0]];
  // The last good state is an arrival, not a wait; a clock on it reads as
  // "still pending" over money that has already landed.
  const arrived = meta.cls === 'pill-done';

  return (
    <div className="mt-6 pt-5 border-t border-line">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-ink">{title}</h3>
          <p className="text-xs text-muted mt-0.5">{subtitle}</p>
        </div>
        <span className={`${meta.cls} text-[11px]`}>
          {meta.label}{attempt ? ` · attempt ${attempt}` : ''}
        </span>
      </div>

      {/* No separator characters between the steps: each one already opens with
          its own tick, clock or dot, and a "·" left hanging at the end of a
          wrapped line on a phone is the only thing it adds. */}
      <ol className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 mt-3">
        {keys.map((k, i) => {
          /*
            The steps actually reached stay ticked even on the failure branch —
            the money really was queued and really was sent. What must not tick
            is the good ending, because that is exactly what did not happen.
          */
          const done = i < currentIndex && !(failed && map[k].cls === 'pill-done');
          const now = k === state;
          return (
            <li key={k} className="inline-flex items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 text-[11.5px] ${
                  now ? 'font-semibold text-ink'
                    : done ? 'text-jade-700'
                      : 'text-muted'}`}
              >
                {done || (now && arrived) ? <Check className="w-3 h-3" />
                  : now && failed ? <X className="w-3 h-3 text-rose-600" />
                    : now ? <Clock className="w-3 h-3" />
                      : <span className="w-1 h-1 rounded-full bg-line" aria-hidden="true" />}
                {map[k].label}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/**
 * The brand's payment failed. Real options, no dead end.
 *
 * "Check your payment details" is the obvious third button and it would have to
 * be a lie here: Marqueiver never sees the card. Checkout is hosted by Cashfree
 * and nothing chargeable is stored on this platform, so there is no page on
 * Marqueiver where a brand could fix a declined card — a link to one would
 * bounce them to the dashboard and teach them the page is broken.
 *
 * So the detail check is written as what it actually is: the thing to check is
 * at their bank, not here.
 */
function PaymentFailure({ onRetry, busy, amount, dealId }) {
  return (
    <div className="mt-3 rounded-xl2 border border-rose-100 bg-rose-50/60 p-3.5">
      <p className="text-[13px] font-medium text-ink">That payment did not go through</p>
      <p className="text-[12.5px] text-ink-soft mt-1 leading-relaxed">
        Nothing was charged and the collaboration is unchanged. Marqueiver does not hold your
        card — checkout is handled by Cashfree — so the thing to check is the card limit or
        your bank&rsquo;s online-payment block. A different card usually works.
      </p>
      <div className="flex flex-wrap gap-2 mt-3">
        {/* The only way to pay from here, so it carries the amount. */}
        <button type="button" onClick={onRetry} disabled={busy} className="btn-money !py-1.5 !px-3 !text-xs">
          {busy
            ? <><Spinner className="w-3.5 h-3.5" /> Opening checkout…</>
            : <>Try again <Money amount={amount} className="!text-inherit !text-xs" /></>}
        </button>
        <Link to={`/support/new?category=payment&deal=${dealId}`} className="btn-ghost !py-1.5 !px-3 !text-xs">
          Raise a support ticket
        </Link>
      </div>
    </div>
  );
}

/**
 * The payout is ready and there is nowhere to send it.
 *
 * Not an error — the money is the creator's and is on their balance. What is
 * missing is a form. Failing the payout for that would put a red mark on a
 * creator for not having filled one in.
 */
function PayoutMethodNeeded({ isCreator }) {
  return (
    <div className="mt-3 rounded-xl2 border border-money-100 bg-money-50 p-3.5">
      <p className="text-[13px] font-medium text-ink inline-flex items-center gap-1.5">
        <Wallet className="w-3.5 h-3.5" /> Payout details needed
      </p>
      <p className="text-[12.5px] text-ink-soft mt-1 leading-relaxed">
        {isCreator
          ? 'Your money has been released and is on your Marqueiver balance. Add a bank account or UPI ID and it goes out straight away.'
          : 'The money has been released. It goes to the creator as soon as they add their payout details.'}
      </p>
      {isCreator && (
        <Link to="/earnings" className="btn-brand !py-1.5 !px-3 !text-xs mt-3 inline-flex">
          Add payout details
        </Link>
      )}
    </div>
  );
}

/** The transfer failed. The money is back on the balance, and says so. */
function PayoutFailure({ payout, onRetry, busy, dealId, state }) {
  const toast = useToast();
  const [raising, setRaising] = useState(false);

  async function raiseDispute() {
    setRaising(true);
    try {
      await api.transitionDeal(dealId, {
        to: 'disputed',
        disputeReason: `Payout failed: ${payout.failureReason ?? 'the transfer did not complete'}`,
      });
      toast.push('Raised with Marqueiver — someone will look at it', 'info');
    } catch (e) {
      toast.push(e.message, 'error');
    } finally {
      setRaising(false);
    }
  }

  return (
    <div className="mt-3 rounded-xl2 border border-rose-100 bg-rose-50/60 p-3.5">
      <p className="text-[13px] font-medium text-ink">The transfer did not go through</p>
      {payout.failureReason && (
        <p className="text-[12.5px] text-ink-soft mt-1 leading-relaxed">
          {/* The provider's own words. "Something went wrong" tells a creator
              nothing they can act on, and the reason is usually the fix. */}
          Reason given: {payout.failureReason}
        </p>
      )}
      <p className="text-[12.5px] text-ink-soft mt-1.5 leading-relaxed">
        The money is back on the creator&rsquo;s Marqueiver balance — nothing is lost, and the
        collaboration stays open until it lands.
      </p>

      <div className="flex flex-wrap gap-2 mt-3">
        <button type="button" onClick={onRetry} disabled={busy} className="btn-brand !py-1.5 !px-3 !text-xs">
          {busy ? <Spinner className="w-3.5 h-3.5" /> : null} Try the payout again
        </button>
        <Link to="/earnings" className="btn-ghost !py-1.5 !px-3 !text-xs">
          Check payout details
        </Link>
        {/* Escalation is a real state on the deal, not a mailto that vanishes. */}
        {state !== 'disputed' && (
          <button type="button" onClick={raiseDispute} disabled={raising}
            className="btn-ghost !py-1.5 !px-3 !text-xs">
            {raising ? <Spinner className="w-3.5 h-3.5" /> : <ShieldCheck className="w-3.5 h-3.5" />}
            Raise with Marqueiver
          </button>
        )}
        <a href="mailto:support@marqueiver.com" className="btn-ghost !py-1.5 !px-3 !text-xs">
          Contact support
        </a>
        <Link to={`/support/new?category=payment&deal=${dealId}`} className="btn-ghost !py-1.5 !px-3 !text-xs">
          Raise a support ticket
        </Link>
      </div>
    </div>
  );
}