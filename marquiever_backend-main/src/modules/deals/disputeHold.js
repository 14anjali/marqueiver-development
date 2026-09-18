import { Dispute } from '../../models/index.js';
import { DISPUTE_REASON_LABELS, DISPUTE_STAGE_LABELS } from '../../models/Dispute.js';
import { ApiError } from '../../utils/apiError.js';

/**
 * The payment hold, on its own.
 *
 * ── Why this is not in `disputes.service.js` ───────────────────────────────
 *
 * The hold is called from `deals.service.js` (escrow release) and
 * `completion.service.js` (balance payment, creator payout). Both of those are
 * imported *by* `disputes.service.js`, which needs `transitionDeal` to move a
 * deal into and out of `disputed`. Putting the hold there would make the cycle
 * deals → disputes → deals, and a module cycle around the money path is a thing
 * that works until someone reorders an import.
 *
 * So the two functions the money path needs live here, and depend on nothing
 * but the model. `disputes.service.js` re-exports them, so callers still have
 * one place to look.
 *
 * ── What the hold covers, and what it deliberately does not ────────────────
 *
 * It covers the three places money moves after a dispute could exist: the
 * balance payment, the escrow release, and the creator payout. It covers
 * nothing else — not messaging, not submissions, not revisions, not change
 * requests. A dispute is usually settled by the parties talking and by the
 * creator finally sending the thing that was missing, and that conversation is
 * also the evidence. Freezing it would push it somewhere the adjudicator cannot
 * read.
 *
 * The admin determination is not held either, because it is the only thing that
 * can lift the hold.
 */

/** The open dispute on this collaboration, if there is one. */
export function openDisputeFor(dealId) {
    return Dispute.findOne({ deal: dealId, open: true }).lean();
}

/**
 * Refuse a money movement while a dispute is open.
 *
 * The refusal names the category and the stage, and says the money is safe —
 * the first thing either party assumes when a payment is refused is that
 * something has gone wrong with their money.
 */
export async function assertNoPaymentHold(dealId, { what = 'This payment' } = {}) {
    const dispute = await openDisputeFor(dealId);
    if (!dispute) return null;

    throw ApiError.unprocessable(
        `${what} is on hold while the dispute on this collaboration is reviewed `
        + `(${DISPUTE_REASON_LABELS[dispute.reason] ?? 'dispute'} — `
        + `${DISPUTE_STAGE_LABELS[dispute.stage] ?? dispute.stage}). `
        + 'The money is safe and nothing has been lost.',
    );
}