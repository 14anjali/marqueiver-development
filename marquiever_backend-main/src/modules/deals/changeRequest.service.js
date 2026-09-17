import { Types } from 'mongoose';
import { Deal, Transaction } from '../../models/index.js';
import { ApiError } from '../../utils/apiError.js';
import { assertDeadlineChangeAllowed } from './timeline.service.js';
import { notify, dealPayload } from '../notifications/notifications.service.js';
import { bindingTerms, recordAmendment } from './terms.service.js';
import { TERMS_LOCKED_STATES } from './dealStateMachine.js';
import * as cashfree from '../../services/cashfree.service.js';
import { transitionDeal } from './deals.service.js';

/**
 * The Change Request workflow — the only way locked terms may change.
 *
 * ── Why this exists separately from negotiation ────────────────────────────
 *
 * Before the terms lock, a disagreement is settled by sending another proposal
 * version: nothing is binding yet, so a new version simply replaces the
 * position on the table. After the lock, the terms *are* binding, and a change
 * is a different kind of event — one party asking to be released from something
 * both of them agreed to. It needs the other party's consent, and it needs to
 * leave a record that survives the change.
 *
 * So a change request is not an offer. It names only the fields it wants to
 * move, it is answered rather than superseded, and accepting it appends an
 * amendment instead of rewriting the agreement.
 *
 * ── What it deliberately does not do ───────────────────────────────────────
 *
 * It does not move money. A change to `amount` changes what is owed; making the
 * escrow match is the payment path's job and is not wired here. A request that
 * would change the amount on a deal whose escrow is already funded is refused
 * for that reason, rather than accepted and quietly left inconsistent with the
 * money actually held.
 *
 * ── Relationship to Policy 5.5 option B ────────────────────────────────────
 *
 * Paid extra revisions are their own workflow (`additionalTerms.service.js`),
 * because they involve a fee and a payment. That path now records an amendment
 * through the same function this one uses, so both kinds of change appear in
 * one history and neither can change locked terms without leaving a trace.
 */

/** Fields a change request may move. A subset of the agreed terms, on purpose. */
export const CHANGEABLE_FIELDS = [
    'amount', 'deliverables', 'contentItems', 'guidelines',
    'startDate', 'deadline', 'usageRights', 'exclusivity',
    'otherTerms', 'revisionsAllowed',
];

/**
 * Where a bilateral change is the right instrument.
 *
 * `submitted` and `revision` are included: a new requirement most often arrives
 * exactly when the brand is looking at the work — "this is good, can we also
 * have a story cut". Refusing there would push that conversation off the
 * platform, which is where unpaid scope creep happens.
 *
 * `resolution`, `disputed`, and the terminal states are not: Policy 10 (dispute)
 * and Policy 7 (cancellation) own those, and letting a party renegotiate scope
 * while an adjudication over that same scope is running would undercut both.
 */
const REQUESTABLE_STATES = new Set([
    'accepted', 'escrow_pending', 'in_progress', 'submitted', 'revision',
]);

/** The categories a change request may declare. Revision is deliberately absent. */
export const CHANGE_CATEGORIES = [
    'additional_deliverable', 'new_platform', 'creative_direction',
    'usage_rights', 'timeline', 'other',
];

/** Only the brand pays. A creator asking for more money is a re-negotiation. */
const feeAllowedFrom = 'brand';

function assertParty(deal, actorId, actorRole) {
    const expected = actorRole === 'creator' ? deal.creator : deal.brand;
    if (!expected || expected.toString() !== actorId)
        throw ApiError.forbidden('Not a party to this collaboration');
}

const otherParty = (deal, role) => (role === 'creator' ? deal.brand : deal.creator).toString();

/**
 * The request currently in play.
 *
 * `awaiting_payment` counts: the parties have agreed something that has not yet
 * taken effect, and starting a second negotiation on top of terms that are
 * about to move is how two changes end up diffed against the same stale base.
 */
const livePending = (deal) => (deal.changeRequests ?? [])
    .find((c) => c.status === 'pending' || c.status === 'awaiting_payment');

const byId = (deal, requestId) => (deal.changeRequests ?? [])
    .find((c) => String(c._id) === String(requestId));

/**
 * The working copy follows the amendment.
 *
 * So the rest of the app — revision counting, deadline reminders, the
 * submission window, the deliverables list — keeps reading one set of current
 * terms rather than having to know about amendments. `usageRights` and
 * `exclusivity` live at the top level of the deal (Policy 5.2), not under
 * `terms`, which is why they are named here.
 *
 * A new deadline arriving this way is how a timeline change caused by approved
 * additional work actually takes effect: the date the reminders and the review
 * window read is this one.
 */
function applyAmendmentToWorkingTerms(deal, amendment) {
    for (const [field, change] of Object.entries(amendment?.changes ?? {})) {
        if (field === 'usageRights') deal.usageRights = change.to;
        else if (field === 'exclusivity') deal.exclusivity = change.to;
        else deal.terms[field] = change.to;
    }

    /*
      This is the sanctioned way an agreed deadline moves after work has begun.

      `schedule.lockedAt` makes every other path refuse — see
      `assertDeadlineChangeAllowed` in timeline.service.js — and the exemption
      is granted here, at the one point where both parties have accepted. That
      is the whole of "deadline changes require mutual agreement": not a rule
      written in a comment, but a lock with exactly one key.

      The guard is called rather than skipped so that a future caller who
      reaches this function without an accepted amendment still trips it.
    */
    if ('deadline' in (amendment?.changes ?? {})) {
        assertDeadlineChangeAllowed(deal, { viaChangeRequest: true });
        deal.schedule = deal.schedule ?? {};
        deal.schedule.deadlineMode = 'fixed';
        // A re-agreed date is the new baseline, so verified delay allowance is
        // not counted twice: the extension is already inside the date the two
        // sides just accepted.
        if (deal.delivery) deal.delivery.extensionDays = 0;
    }
}

/**
 * Propose a change to the locked terms.
 *
 * Only one may be open at a time. Two live requests would mean each party
 * answering a question whose premise the other was simultaneously changing, and
 * whichever landed second would be diffed against terms that had just moved.
 */
export async function proposeChange({
    dealId, actorId, actorRole, changes, reason, category, fee, supersedes,
}) {
    const deal = await Deal.findById(dealId);
    if (!deal) throw ApiError.notFound('Collaboration not found');
    assertParty(deal, actorId, actorRole);

    if (!deal.agreedTerms?.lockedAt) {
        throw ApiError.unprocessable(
            'These terms are not locked yet — send a proposal instead. '
            + 'Change requests apply only after both parties have confirmed.',
        );
    }
    if (!REQUESTABLE_STATES.has(deal.state)) {
        throw ApiError.unprocessable(
            `Terms cannot be changed while a collaboration is ${deal.state}. `
            + 'Raise a dispute or a cancellation instead.',
        );
    }
    // A counter supersedes the request it answers, so that one is no longer live.
    if (!supersedes && livePending(deal))
        throw ApiError.unprocessable('There is already a change request awaiting a response');

    const current = bindingTerms(deal) ?? {};
    const requested = {};
    for (const [field, to] of Object.entries(changes ?? {})) {
        if (!CHANGEABLE_FIELDS.includes(field)) continue;
        // Only fields that actually move. A request that changes nothing is one
        // the other party has to read and answer for no reason.
        if (JSON.stringify(current[field] ?? null) === JSON.stringify(to ?? null)) continue;
        requested[field] = to;
    }
    if (!Object.keys(requested).length)
        throw ApiError.unprocessable('Nothing in this request differs from the terms in force');

    /*
      The agreed value is not edited in place once escrow holds it — that would
      leave the money and the agreement disagreeing. Extra scope is paid for
      through this request's own fee, which tops the escrow up and is recorded
      as its own transaction.
    */
    if ('amount' in requested && deal.escrow?.funded) {
        throw ApiError.unprocessable(
            'The agreed fee cannot be rewritten once escrow is funded. '
            + 'Attach an additional fee to this change instead — it is collected and tracked separately.',
        );
    }

    const feeAmount = Number(fee ?? 0);
    if (feeAmount < 0) throw ApiError.unprocessable('A fee cannot be negative');
    if (feeAmount > 0 && actorRole !== feeAllowedFrom) {
        /*
          A creator attaching a fee to their own request would be invoicing. If a
          creator wants more money for more work, the brand raises the change —
          this keeps "who owes what" in one direction.
        */
        throw ApiError.unprocessable(
            'Only the brand can attach a fee. Ask them to raise the change with the fee you agreed.',
        );
    }

    const prior = supersedes ? byId(deal, supersedes) : null;
    if (supersedes && !prior)
        throw ApiError.notFound('The change request being answered was not found');

    deal.changeRequests = [...(deal.changeRequests ?? []), {
        changes: requested,
        reason: reason ?? '',
        category: CHANGE_CATEGORIES.includes(category) ? category : 'other',
        fee: feeAmount > 0
            ? { amount: feeAmount, status: 'none' }
            : { amount: 0, status: 'none' },
        version: prior ? (prior.version ?? 1) + 1 : 1,
        ...(prior ? { supersedes: prior._id } : {}),
        status: 'pending',
        proposedBy: new Types.ObjectId(actorId),
        proposedByRole: actorRole,
        proposedAt: new Date(),
    }];

    if (prior) {
        prior.status = 'countered';
        prior.respondedAt = new Date();
        prior.respondedBy = new Types.ObjectId(actorId);
    }

    await deal.save();

    const created = deal.changeRequests[deal.changeRequests.length - 1];

    await notify({
        user: otherParty(deal, actorRole),
        type: 'deal.change_requested',
        title: 'Change requested',
        body: `The ${actorRole} has asked to change the agreed terms on "${deal.title}". `
            + 'Nothing changes unless you accept.',
        data: dealPayload(deal),
    }).catch(() => void 0);

    return { deal, changeRequest: created };
}

/**
 * Answer a change request.
 *
 * Only the party who did *not* raise it may answer — otherwise "both parties
 * agreed" would be one party clicking twice. Accepting appends an amendment;
 * the agreement itself is never rewritten.
 */
export async function respondToChange({ dealId, requestId, actorId, actorRole, accept, note }) {
    const deal = await Deal.findById(dealId);
    if (!deal) throw ApiError.notFound('Collaboration not found');
    assertParty(deal, actorId, actorRole);

    const request = (deal.changeRequests ?? []).id?.(requestId)
        ?? (deal.changeRequests ?? []).find((c) => String(c._id) === String(requestId));
    if (!request) throw ApiError.notFound('Change request not found');

    if (request.status !== 'pending')
        throw ApiError.unprocessable(`That change request is already ${request.status}`);
    if (request.proposedByRole === actorRole)
        throw ApiError.forbidden('The other party has to answer a change request');

    request.respondedAt = new Date();
    request.respondedBy = new Types.ObjectId(actorId);
    request.responseNote = note ?? '';

    if (!accept) {
        request.status = 'rejected';
        await deal.save();

        await notify({
            user: otherParty(deal, actorRole),
            type: 'deal.change_rejected',
            title: 'Change request declined',
            body: note
                ? `Your change request on "${deal.title}" was declined: ${note}`
                : `Your change request on "${deal.title}" was declined. The agreed terms stand.`,
            data: dealPayload(deal),
        }).catch(() => void 0);

        return { deal, changeRequest: request, amendment: null };
    }

    /**
     * Accepted — but a change with a fee is not in force until it is paid.
     *
     * The original terms stay binding in the meantime and the request says so.
     * Applying the amendment on acceptance would mean the creator is bound to
     * deliver extra work against a payment that may never arrive, which is the
     * exact failure the escrow exists to prevent on the original agreement.
     */
    if ((request.fee?.amount ?? 0) > 0) {
        request.status = 'awaiting_payment';
        request.fee.status = 'awaiting_payment';
        await deal.save();

        await notify({
            user: otherParty(deal, actorRole),
            type: 'deal.change_accepted',
            title: 'Change accepted — payment needed',
            body: `The change on "${deal.title}" was accepted. It takes effect once the `
                + `additional fee of ₹${request.fee.amount} is in escrow.`,
            data: dealPayload(deal),
        }).catch(() => void 0);

        return { deal, changeRequest: request, amendment: null, awaitingPayment: true };
    }

    request.status = 'accepted';
    request.appliedAt = new Date();

    const amendment = recordAmendment(deal, {
        changes: request.changes,
        reason: request.reason,
        source: 'change_request',
        changeRequest: request._id,
        proposedBy: request.proposedBy,
        proposedByRole: request.proposedByRole,
        acceptedBy: new Types.ObjectId(actorId),
    });

    applyAmendmentToWorkingTerms(deal, amendment);

    deal.timeline.push({
        from: deal.state, to: deal.state,
        by: new Types.ObjectId(actorId), byRole: actorRole,
        note: `Change request accepted — ${Object.keys(amendment?.changes ?? {}).join(', ')}`,
        at: new Date(),
    });

    await deal.save();

    await notify({
        user: otherParty(deal, actorRole),
        type: 'deal.change_accepted',
        title: 'Change accepted',
        body: `Your change request on "${deal.title}" was accepted. `
            + 'The agreed terms have been amended.',
        data: dealPayload(deal),
    }).catch(() => void 0);

    return { deal, changeRequest: request, amendment };
}

/**
 * Apply an accepted change once its fee has been paid.
 *
 * Called from the payment confirmation path, never from a user request — the
 * same rule as every other money-gated transition in this codebase: work begins
 * when the payment partner confirms, not when somebody says it has.
 *
 * This is where "additional work begins": the amendment lands, the escrow grows
 * by exactly what was collected, and a collaboration that was sitting in review
 * goes back to being in progress, because there is now more work to do.
 */
export async function fundChangeRequest({ dealId, requestId, transactionId }) {
    const deal = await Deal.findById(dealId);
    if (!deal) throw ApiError.notFound('Collaboration not found');

    const request = byId(deal, requestId);
    if (!request) throw ApiError.notFound('Change request not found');
    if (request.status !== 'awaiting_payment')
        throw ApiError.unprocessable(`That change request is ${request.status}, not awaiting payment`);

    const amendment = recordAmendment(deal, {
        changes: request.changes,
        reason: request.reason,
        source: 'change_request',
        changeRequest: request._id,
        proposedBy: request.proposedBy,
        proposedByRole: request.proposedByRole,
        acceptedBy: request.respondedBy,
    });

    applyAmendmentToWorkingTerms(deal, amendment);

    request.status = 'accepted';
    request.appliedAt = new Date();
    request.fee.status = 'paid';
    request.fee.paidAt = new Date();
    if (transactionId) request.fee.transaction = new Types.ObjectId(transactionId);

    /*
      The extra fee joins the escrow total, because it is money now held against
      this collaboration and released with it. It is NOT added to
      `terms.amount`: the agreed value of the original scope is what the
      commission snapshot and the Final Terms summary were computed from, and
      this fee is tracked as its own line on the request.
    */
    deal.escrow.amount = (deal.escrow.amount ?? 0) + (request.fee.amount ?? 0);

    deal.timeline.push({
        from: deal.state, to: deal.state,
        byRole: 'system',
        note: `Additional work paid for — ${Object.keys(amendment?.changes ?? {}).join(', ')}`,
        at: new Date(),
    });

    await deal.save();

    /**
     * Work restarts.
     *
     * A change accepted while the brand was reviewing means there is new work to
     * do, so the collaboration goes back to `in_progress` — otherwise the
     * creator is asked to deliver something in a state where the submit button
     * does not exist. From `in_progress` it is already there and nothing moves.
     */
    let moved = deal;
    if (['submitted', 'revision'].includes(deal.state)) {
        moved = await transitionDeal({
            dealId: deal.id,
            to: 'in_progress',
            actor: 'system',
            actorId: null,
            note: 'Additional work agreed and paid — back in progress',
        });
    }

    for (const [user, body] of [
        [deal.creator, `The additional work on "${deal.title}" is paid for and agreed. You can start it.`],
        [deal.brand, `Your additional fee on "${deal.title}" is in escrow and the change is now in force.`],
    ]) {
        await notify({
            user: String(user),
            type: 'deal.change_funded',
            title: 'Additional work agreed',
            body,
            data: dealPayload(deal),
        }).catch(() => void 0);
    }

    return { deal: moved, changeRequest: request, amendment };
}

/**
 * The checkout session for a change request's fee.
 *
 * Its own order and its own idempotency key, keyed by the request — so two
 * additional reels agreed a week apart are two payments with two records, and
 * "what did we pay for the second one" stays answerable.
 */
export async function createChangeRequestPaymentSession({ dealId, requestId, actorId }) {
    const deal = await Deal.findById(dealId);
    if (!deal) throw ApiError.notFound('Collaboration not found');
    if (deal.brand.toString() !== actorId)
        throw ApiError.forbidden('Only the brand pays for additional work');

    const request = byId(deal, requestId);
    if (!request) throw ApiError.notFound('Change request not found');
    if (request.status !== 'awaiting_payment')
        throw ApiError.unprocessable(
            request.status === 'accepted'
                ? 'This change is already in force'
                : 'The other party has not accepted this change yet',
        );

    const amount = request.fee?.amount ?? 0;
    if (amount <= 0) throw ApiError.unprocessable('This change has no fee to pay');

    const idempotencyKey = `changereq_${deal.id}_${request._id}`;

    /*
      A live session is reused rather than re-raised — Cashfree refuses a
      duplicate order id, and a brand who closes checkout and comes back would
      otherwise be unable to pay at all.
    */
    const existing = await Transaction.findOne({ idempotencyKey, status: { $in: ['pending', 'initiated'] } });
    if (existing?.meta?.paymentSessionId
        && Date.now() - existing.createdAt.getTime() < 15 * 60 * 1000) {
        return {
            paymentSessionId: existing.meta.paymentSessionId,
            orderRef: existing.gatewayRef,
            gateway: existing.gateway,
        };
    }
    if (existing) await Transaction.deleteOne({ _id: existing._id });

    const order = await cashfree.createEscrowOrder(`${deal.id}_cr${String(request._id).slice(-6)}`, amount);
    await Transaction.create({
        deal: deal._id,
        fromUser: deal.brand,
        type: 'escrow_fund',
        status: 'pending',
        amount,
        gateway: order.gateway,
        gatewayRef: order.orderRef,
        idempotencyKey,
        meta: { paymentSessionId: order.paymentSessionId, changeRequest: String(request._id) },
    });

    return { paymentSessionId: order.paymentSessionId, orderRef: order.orderRef, gateway: order.gateway };
}

/**
 * Withdraw your own pending request.
 *
 * Unlike a proposal — which cannot be withdrawn, because the other party may be
 * relying on it while they decide — a change request asks for a concession, so
 * taking the ask back costs the other party nothing. Only the proposer, and
 * only while it is unanswered.
 */
export async function withdrawChange({ dealId, requestId, actorId, actorRole }) {
    const deal = await Deal.findById(dealId);
    if (!deal) throw ApiError.notFound('Collaboration not found');
    assertParty(deal, actorId, actorRole);

    const request = (deal.changeRequests ?? []).find((c) => String(c._id) === String(requestId));
    if (!request) throw ApiError.notFound('Change request not found');
    if (request.status !== 'pending')
        throw ApiError.unprocessable(`That change request is already ${request.status}`);
    if (request.proposedByRole !== actorRole)
        throw ApiError.forbidden('Only the party who raised a change request can withdraw it');

    request.status = 'withdrawn';
    request.respondedAt = new Date();
    await deal.save();

    return { deal, changeRequest: request };
}

/** Everything a party needs to see: the agreement, what applies now, and why. */
export function changeHistory(deal) {
    const requests = (deal.changeRequests ?? []).map((c) => c.toObject?.() ?? c);
    const live = requests.find((c) => c.status === 'pending' || c.status === 'awaiting_payment') ?? null;

    return {
        agreedTerms: deal.agreedTerms?.toObject?.() ?? deal.agreedTerms ?? null,
        bindingTerms: bindingTerms(deal),
        amendments: (deal.termsAmendments ?? []).map((a) => a.toObject?.() ?? a),
        changeRequests: requests,
        /*
          The one in play, named rather than left to be re-derived. Two readers
          deciding independently which request is "the live one" is how a page
          ends up offering to answer a request that has already been countered.
        */
        live,
        /** Every fee ever attached to a change, paid or not — the separate money trail. */
        additionalFees: requests
            .filter((c) => (c.fee?.amount ?? 0) > 0)
            .map((c) => ({
                requestId: c._id,
                amount: c.fee.amount,
                status: c.fee.status,
                paidAt: c.fee.paidAt ?? null,
                category: c.category,
                reason: c.reason,
                requestStatus: c.status,
            })),
        locked: Boolean(deal.agreedTerms?.lockedAt),
        canRequest: Boolean(deal.agreedTerms?.lockedAt)
            && REQUESTABLE_STATES.has(deal.state) && !live,
        categories: CHANGE_CATEGORIES,
    };
}

export { REQUESTABLE_STATES, TERMS_LOCKED_STATES };