import {
    Campaign, Deal, Dispute, Message, NegotiationThread, Offer,
    Payout, Transaction,
} from '../../models/index.js';
import {
    DISPUTE_REASONS, DISPUTE_STAGES, DISPUTE_STAGE_LABELS, DISPUTE_REASON_LABELS,
    ALWAYS_RAISABLE_REASONS, OPEN_STAGES,
} from '../../models/Dispute.js';
import { ApiError } from '../../utils/apiError.js';
import { notify } from '../notifications/notifications.service.js';
import { transitionDeal } from './deals.service.js';
import { deliverableProgress } from './deliverables.service.js';
import { timelineView } from './timeline.service.js';
import { openDisputeFor } from './disputeHold.js';
import { recordAsync } from '../activity/activity.service.js';

/**
 * Disputes, and the hold that comes with one.
 *
 * ── What a dispute is here ─────────────────────────────────────────────────
 *
 * The deal already had a dispute: a `disputed` state, a free-text reason, and an
 * admin determination that splits the escrow. That is the machinery, and it
 * stays — `dispute_determination` in `deals.service.js` is still the only thing
 * that moves disputed money, and this file does not reimplement a rupee of it.
 *
 * What was missing is everything around it: what the dispute is *about*, where
 * it has got to, and what the adjudicator is supposed to read. A support agent
 * opening a `disputed` deal previously saw one sentence of free text and a
 * button that splits money.
 *
 * ── The hold is money only ─────────────────────────────────────────────────
 *
 * Raising a dispute freezes the balance payment, the escrow release and the
 * creator payout. It freezes nothing else. Messages, submissions and revisions
 * carry on, for two reasons:
 *
 *   most disputes are resolved by the parties, and they resolve them by talking
 *   and by the creator finally sending the thing that was missing;
 *
 *   that conversation is the evidence. Locking it would push it to WhatsApp,
 *   where the adjudicator cannot read it and neither party can prove anything.
 *
 * So `assertNoPaymentHold` is called from the three money paths and from
 * nowhere else. A dispute must not make an ordinary collaboration harder to run
 * than it was before somebody complained.
 *
 * ── Evidence is read, never copied ─────────────────────────────────────────
 *
 * `evidenceBundle` assembles the record from where each part already lives:
 * messages from Message, proposals from Offer, terms from the deal, and so on.
 * Nothing is copied into the dispute. A copy taken at raise time is a second
 * version of the truth, and the first thing anyone would ask of it is whether
 * it matches the original — which is a question a system should never make
 * someone ask.
 */

/* ═══════════════════════════════ raising one ══════════════════════════════ */

/**
 * States in which the ordinary six categories may be raised.
 *
 * Mirrors the state machine's own `disputed` transitions rather than inventing
 * a second list: these are the states from which a deal can legally move to
 * `disputed`.
 */
export const DISPUTABLE_STATES = ['in_progress', 'submitted', 'revision', 'resolution'];

/** Nothing can be disputed before there is a collaboration to dispute. */
const NEVER_DISPUTABLE = ['invitation', 'negotiation', 'accepted', 'escrow_pending', 'declined'];

/**
 * Whether this person can raise this kind of dispute on this deal right now.
 *
 * Fraud and policy violations are raisable at any point a collaboration exists,
 * including long after it completed — that is usually when they surface. The
 * other six are about work in flight and follow the state machine.
 */
export function canRaise(deal, reason) {
    if (!DISPUTE_REASONS.includes(reason)) {
        return { allowed: false, reason: 'That is not a dispute category.' };
    }

    if (ALWAYS_RAISABLE_REASONS.includes(reason)) {
        if (NEVER_DISPUTABLE.includes(deal.state)) {
            return {
                allowed: false,
                reason: 'This collaboration has not started, so there is nothing to report on it yet. '
                    + 'Contact support directly.',
            };
        }
        return { allowed: true, movesDealState: deal.state !== 'disputed' && DISPUTABLE_STATES.includes(deal.state) };
    }

    if (!DISPUTABLE_STATES.includes(deal.state)) {
        return {
            allowed: false,
            reason: deal.state === 'disputed'
                ? 'This collaboration is already in dispute.'
                : `A ${DISPUTE_REASON_LABELS[reason].toLowerCase()} can be raised while the collaboration is `
                    + `running. This one is ${deal.state.replace(/_/g, ' ')}.`,
        };
    }

    return { allowed: true, movesDealState: true };
}

/**
 * Raise a dispute.
 *
 * Two things happen, in this order and for this reason: the case file is
 * written first, then the deal is moved. If the transition failed after the
 * deal had moved, a `disputed` deal would exist with no dispute behind it —
 * money frozen and nobody able to say why.
 */
export async function raiseDispute({ dealId, actorId, actorRole, reason, detail, desiredOutcome, exhibits = [] }) {
    const deal = await Deal.findById(dealId);
    if (!deal) throw ApiError.notFound('Collaboration not found');

    const isBrand = String(deal.brand) === String(actorId);
    const isCreator = String(deal.creator) === String(actorId);
    if (!isBrand && !isCreator && actorRole !== 'admin') {
        throw ApiError.forbidden('Not a party to this collaboration');
    }

    const verdict = canRaise(deal, reason);
    if (!verdict.allowed) throw ApiError.unprocessable(verdict.reason);

    const existing = await Dispute.findOne({ deal: deal._id, open: true });
    if (existing) {
        throw ApiError.conflict(
            'A dispute is already open on this collaboration. Add to that one rather than starting a second.',
        );
    }

    const latestPayout = await Payout.findOne({ deal: deal._id }).sort({ attempt: -1, createdAt: -1 }).lean();

    let dispute;
    try {
        dispute = await Dispute.create({
            deal: deal._id,
            campaign: deal.campaign,
            raisedBy: actorId,
            raisedByRole: actorRole,
            against: isBrand ? deal.creator : deal.brand,
            reason,
            detail: detail ?? '',
            desiredOutcome: desiredOutcome ?? '',
            dealStateAtRaise: deal.state,
            stage: 'raised',
            stages: [{ stage: 'raised', at: new Date(), by: actorId, byRole: actorRole, note: detail ?? '' }],
            exhibits: exhibits.map((e) => ({ ...e, addedBy: actorId, addedByRole: actorRole })),
            /*
              What the money was doing at the moment it froze. Recorded because
              the escrow keeps moving afterwards — a determination weeks later
              has to be able to say what it froze, not what it looks like now.
            */
            holdSnapshot: {
                at: new Date(),
                escrowAmount: deal.escrow?.amount ?? 0,
                escrowFunded: Boolean(deal.escrow?.funded),
                escrowReleased: Boolean(deal.escrow?.releasedAt),
                balanceFunded: Boolean(deal.escrow?.schedule?.balance?.funded),
                payoutStatus: latestPayout?.status ?? null,
            },
        });
    } catch (err) {
        if (err?.code === 11000) {
            throw ApiError.conflict('A dispute is already open on this collaboration.');
        }
        throw err;
    }

    /*
      The hold is immediate and automatic — it is not something an agent
      switches on later. A dispute whose money kept moving while it waited in a
      queue would be settled before anyone read it.
    */
    await appendStage(dispute, {
        stage: 'hold',
        byRole: 'system',
        note: 'Payments on this collaboration are held until the dispute is resolved.',
    });

    /*
      Only now the deal state, and only when the state machine allows it. A
      fraud report on a completed collaboration does not un-complete it: the
      money is already with the creator, and reversing that is a determination,
      not a side effect of somebody filing a report.
    */
    if (verdict.movesDealState) {
        await transitionDeal({
            dealId: String(deal._id),
            to: 'disputed',
            actor: actorRole === 'admin' ? 'admin' : actorRole,
            actorId,
            disputeReason: `${DISPUTE_REASON_LABELS[reason]}: ${detail ?? ''}`.trim(),
        });
    }

    for (const user of [deal.brand, deal.creator]) {
        await notify({
            user: String(user),
            type: 'dispute.raised',
            title: `A dispute was raised on "${deal.title}"`,
            body: `${DISPUTE_REASON_LABELS[reason]}. Payments on this collaboration are held while `
                + 'Marqueiver reviews it. You can keep messaging and sending work in the meantime.',
            data: { dealId: String(deal._id), disputeId: String(dispute._id) },
        }).catch(() => void 0);
    }

    return dispute;
}

/* ═════════════════════════════════ the stages ═════════════════════════════ */

/** Append a stage and make it the current one. */
async function appendStage(dispute, { stage, by = null, byRole = 'admin', note = '' }) {
    const previous = dispute.stage;
    dispute.stage = stage;
    dispute.stages.push({ stage, at: new Date(), by, byRole, note });
    if (stage === 'settlement') dispute.settledAt = dispute.settledAt ?? new Date();
    if (stage === 'closed') dispute.closedAt = dispute.closedAt ?? new Date();
    await dispute.save();

    recordAsync({
        dealId: String(dispute.deal),
        campaignId: dispute.campaign ? String(dispute.campaign) : undefined,
        action: stage === 'raised' ? 'dispute.raised'
            : stage === 'closed' ? 'dispute.resolved' : 'dispute.stage',
        actorId: by ?? undefined,
        actorRole: byRole,
        fromState: previous === stage ? null : previous,
        toState: stage,
        entity: { kind: 'dispute', id: dispute._id, label: dispute.reason },
        summary: note || DISPUTE_STAGE_LABELS[stage],
    });

    return dispute;
}

/**
 * Move a dispute forward.
 *
 * Forward only. The stages are a record of what happened, and a case that could
 * be walked backwards would let an adjudicator quietly undo a resolution the
 * parties had already been told about. A determination that turns out to be
 * wrong is corrected by a new decision on the record, not by rewinding.
 *
 * `settlement` and `closed` are not reachable this way: settlement is what the
 * determination does, and closing follows it. Both go through `resolveDispute`.
 */
export async function advanceDispute({ disputeId, to, actorId, note }) {
    const dispute = await Dispute.findById(disputeId);
    if (!dispute) throw ApiError.notFound('Dispute not found');

    if (!DISPUTE_STAGES.includes(to)) throw ApiError.unprocessable('Unknown dispute stage');

    if (['settlement', 'closed'].includes(to)) {
        throw ApiError.unprocessable(
            'Settlement and closure follow the determination — record the resolution instead.',
        );
    }

    const from = DISPUTE_STAGES.indexOf(dispute.stage);
    const next = DISPUTE_STAGES.indexOf(to);
    if (next <= from) {
        throw ApiError.unprocessable(
            `This dispute is already at "${DISPUTE_STAGE_LABELS[dispute.stage]}". Stages only move forward.`,
        );
    }

    await appendStage(dispute, { stage: to, by: actorId, byRole: 'admin', note });

    // The parties are told when a human picks it up, and when the record is
    // being read. Silence between "raised" and a determination is what makes a
    // dispute feel like it went nowhere.
    const deal = await Deal.findById(dispute.deal).select('brand creator title').lean();
    if (deal && ['review', 'evidence_review'].includes(to)) {
        for (const user of [deal.brand, deal.creator]) {
            await notify({
                user: String(user),
                type: 'dispute.stage',
                title: `${DISPUTE_STAGE_LABELS[to]} — "${deal.title}"`,
                body: to === 'review'
                    ? 'Marqueiver has picked up the dispute on this collaboration.'
                    : 'Marqueiver is reading the collaboration record for this dispute.',
                data: { dealId: String(deal._id), disputeId: String(dispute._id) },
            }).catch(() => void 0);
        }
    }

    return dispute;
}

/* ═══════════════════════════ resolution and settlement ════════════════════ */

/**
 * Record the determination, then let the existing money path settle it.
 *
 * The split is not applied here. `transitionDeal` with `dispute_determination`
 * is what moves disputed money, it already validates that the two halves add up
 * to the escrowed amount, and `settleRelease` beneath it is idempotent. A second
 * implementation would be a second answer to "what was each party owed".
 *
 * `no_action` and `withdrawn` settle nothing and say so: the deal goes back to
 * where it was, the hold lifts, and the case closes. That is most disputes.
 */
export async function resolveDispute({
    disputeId, actorId, outcome, summary, internalNote,
    creatorShare, brandRefund, returnTo,
}) {
    const dispute = await Dispute.findById(disputeId);
    if (!dispute) throw ApiError.notFound('Dispute not found');
    if (dispute.stage === 'closed') throw ApiError.unprocessable('This dispute is already closed');

    const deal = await Deal.findById(dispute.deal);
    if (!deal) throw ApiError.notFound('Collaboration not found');

    dispute.resolution = {
        decidedAt: new Date(),
        decidedBy: actorId,
        outcome,
        summary: summary ?? '',
        internalNote: internalNote ?? '',
        ...(outcome === 'no_action' || outcome === 'withdrawn'
            ? {}
            : { creatorShare, brandRefund }),
    };
    await appendStage(dispute, {
        stage: 'resolution', by: actorId, byRole: 'admin', note: summary ?? '',
    });

    /*
      Settlement.

      A money outcome runs the determination through the state machine. Anything
      else returns the collaboration to where it was so the parties can carry on
      — `returnTo` is checked against the transitions the machine actually
      allows out of `disputed`, so this cannot park a deal in a state it could
      never have reached.
    */
    if (['creator_favour', 'brand_favour', 'split'].includes(outcome)) {
        await transitionDeal({
            dealId: String(deal._id),
            to: outcome === 'brand_favour' && Number(creatorShare) === 0 ? 'cancelled' : 'completed',
            actor: 'admin',
            actorId,
            note: summary ?? 'Dispute determination',
            creatorPayout: creatorShare,
            brandRefund,
        });
        await appendStage(dispute, {
            stage: 'settlement', by: actorId, byRole: 'admin',
            note: `Creator ₹${creatorShare ?? 0}, brand refund ₹${brandRefund ?? 0}.`,
        });
    } else if (deal.state === 'disputed' && returnTo) {
        await transitionDeal({
            dealId: String(deal._id),
            to: returnTo,
            actor: 'admin',
            actorId,
            note: summary ?? 'Dispute closed with no change to the collaboration',
        });
        await appendStage(dispute, {
            stage: 'settlement', by: actorId, byRole: 'admin',
            note: 'No money moved. The collaboration continues.',
        });
    } else {
        await appendStage(dispute, {
            stage: 'settlement', by: actorId, byRole: 'admin', note: 'No money moved.',
        });
    }

    await appendStage(dispute, { stage: 'closed', by: actorId, byRole: 'admin', note: summary ?? '' });

    for (const user of [deal.brand, deal.creator]) {
        await notify({
            user: String(user),
            type: 'dispute.resolved',
            title: `Dispute resolved on "${deal.title}"`,
            body: summary || 'Marqueiver has made a determination on this dispute.',
            data: { dealId: String(deal._id), disputeId: String(dispute._id) },
        }).catch(() => void 0);
    }

    return dispute;
}

/* ═════════════════════════════════ the hold ═══════════════════════════════ */

/*
  The hold itself lives in `disputeHold.js` and is re-exported here.

  It is called from `deals.service.js` and `completion.service.js`, both of
  which this file imports — so implementing it here would close the cycle
  deals → disputes → deals around the money path. Callers still have one place
  to look.
*/
export { openDisputeFor, assertNoPaymentHold } from './disputeHold.js';

/* ═══════════════════════════════ the evidence ═════════════════════════════ */

/**
 * Everything the brief names, read from where it lives.
 *
 * The list is the brief's, in the brief's order, and each entry says where it
 * came from. An adjudicator reading this should never have to wonder whether a
 * section is missing because there was nothing, or because the bundle forgot to
 * look — so a section with no rows is present and empty rather than absent.
 */
export async function evidenceBundle(dealId) {
    const deal = await Deal.findById(dealId).lean();
    if (!deal) throw ApiError.notFound('Collaboration not found');

    const [messages, thread, payments, payouts, campaign] = await Promise.all([
        Message.find({ deal: deal._id }).sort({ createdAt: 1 })
            .select('sender senderRole body attachments references flags createdAt').lean(),
        NegotiationThread.findOne({ deal: deal._id }).lean(),
        Transaction.find({ deal: deal._id }).sort({ createdAt: 1 })
            .select('type tranche amount status gateway gatewayRef meta history createdAt').lean(),
        Payout.find({ deal: deal._id }).sort({ attempt: 1, createdAt: 1 })
            .select('status netAmount grossAmount commission attempt supersedes failureReason '
                + 'destinationMasked providerReference initiatedAt completedAt createdAt').lean(),
        deal.campaign ? Campaign.findById(deal.campaign).select('title status commercials').lean() : null,
    ]);

    const offers = thread
        ? await Offer.find({ thread: thread._id }).sort({ seq: 1 }).lean()
        : [];

    const progress = deliverableProgress(deal);

    return {
        collaboration: {
            id: String(deal._id),
            title: deal.title,
            state: deal.state,
            createdAt: deal.createdAt,
            campaign: campaign ? { id: String(campaign._id), title: campaign.title, status: campaign.status } : null,
        },

        /* 1 — messages */
        messages: messages.map((m) => ({
            at: m.createdAt,
            role: m.senderRole,
            body: m.body,
            attachments: m.attachments ?? [],
            references: m.references ?? [],
            /** Flagged for an off-platform payment attempt, if it was. */
            flags: m.flags ?? [],
        })),

        /* 2 — proposal versions */
        proposals: offers.map((o) => ({
            version: o.seq,
            by: o.byRole,
            status: o.status,
            amount: o.amount,
            deliverables: o.deliverables,
            contentItems: o.contentItems ?? [],
            deadline: o.deadline,
            usageRights: o.usageRights,
            at: o.createdAt,
        })),

        /* 3 — accepted terms, and what is binding now */
        terms: {
            agreed: deal.agreedTerms ?? null,
            current: deal.terms ?? null,
            confirmation: deal.termsConfirmation ?? null,
            amendments: deal.termsAmendments ?? [],
        },

        /* 4 — deliverable submissions */
        submissions: (deal.workSubmissions ?? []).map((s) => ({
            at: s.submittedAt,
            deliverable: s.deliverable ?? null,
            urls: s.urls ?? [],
            files: s.files ?? [],
            caption: s.caption ?? '',
            note: s.note ?? '',
            reviewStatus: s.reviewStatus,
            review: s.review ?? null,
            late: Boolean(s.late),
        })),
        deliverables: progress.deliverables.map((d) => ({
            label: d.label, status: d.status, submissions: d.submissions.length,
        })),

        /* 5 — revision requests */
        revisions: (deal.revisions ?? []).map((r) => ({
            round: r.round,
            reason: r.reason,
            requestedAt: r.requestedAt,
            requestedByRole: r.requestedByRole,
            deliverable: r.deliverableLabel ?? null,
            resolvedAt: r.resolvedAt ?? null,
        })),

        /* 6 — payment records */
        payments: {
            escrow: {
                amount: deal.escrow?.amount ?? 0,
                funded: Boolean(deal.escrow?.funded),
                fundedAt: deal.escrow?.fundedAt ?? null,
                releasedAt: deal.escrow?.releasedAt ?? null,
                schedule: deal.escrow?.schedule ?? null,
                settlement: deal.escrow?.settlement ?? null,
            },
            transactions: payments,
            payouts,
        },

        /* 7 — timeline changes */
        timeline: {
            /** Deadlines, extensions and delay claims. */
            schedule: timelineView(deal),
            /** Every state the collaboration has been in. */
            states: deal.timeline ?? [],
        },

        /* 8 — change requests */
        changeRequests: (deal.changeRequests ?? []).map((cr) => ({
            status: cr.status,
            category: cr.category,
            reason: cr.reason,
            changes: cr.changes,
            fee: cr.fee ?? null,
            proposedByRole: cr.proposedByRole,
            proposedAt: cr.proposedAt,
            respondedAt: cr.respondedAt ?? null,
            responseNote: cr.responseNote ?? '',
            appliedAt: cr.appliedAt ?? null,
        })),
    };
}

/** What the brief requires a bundle to contain. Exported so a test can hold it. */
export const EVIDENCE_SECTIONS = [
    'messages', 'proposals', 'terms', 'submissions',
    'revisions', 'payments', 'timeline', 'changeRequests',
];

/* ═════════════════════════════════ read model ═════════════════════════════ */

/** What the two parties see: the stages, their own case, and the hold. */
export async function disputeView(dealId, viewerId) {
    const deal = await Deal.findById(dealId).select('brand creator state escrow').lean();
    if (!deal) throw ApiError.notFound('Collaboration not found');

    const disputes = await Dispute.find({ deal: deal._id }).sort({ createdAt: -1 }).lean();
    const open = disputes.find((d) => d.open) ?? null;

    const isBrand = String(deal.brand) === String(viewerId);
    const isCreator = String(deal.creator) === String(viewerId);

    return {
        /** Can this person start one, and with which categories. */
        reasons: DISPUTE_REASONS.map((key) => ({
            key,
            label: DISPUTE_REASON_LABELS[key],
            allowed: canRaise(deal, key).allowed,
            blockedBy: canRaise(deal, key).allowed ? null : canRaise(deal, key).reason,
        })),
        canRaise: !open && (isBrand || isCreator)
            && DISPUTE_REASONS.some((r) => canRaise(deal, r).allowed),
        paymentsHeld: Boolean(open),
        stages: DISPUTE_STAGES.map((key) => ({ key, label: DISPUTE_STAGE_LABELS[key] })),
        open: open && publicDispute(open),
        history: disputes.filter((d) => !d.open).map(publicDispute),
    };
}

/** A dispute as the parties may see it — the internal note is not theirs. */
function publicDispute(d) {
    return {
        id: String(d._id),
        reason: d.reason,
        reasonLabel: DISPUTE_REASON_LABELS[d.reason],
        detail: d.detail,
        desiredOutcome: d.desiredOutcome,
        raisedByRole: d.raisedByRole,
        stage: d.stage,
        stageLabel: DISPUTE_STAGE_LABELS[d.stage],
        stages: (d.stages ?? []).map((s) => ({
            stage: s.stage, label: DISPUTE_STAGE_LABELS[s.stage], at: s.at, byRole: s.byRole, note: s.note,
        })),
        exhibits: (d.exhibits ?? []).map((e) => ({
            url: e.url, name: e.name, kind: e.kind, note: e.note, addedByRole: e.addedByRole, at: e.at,
        })),
        resolution: d.resolution?.decidedAt
            ? {
                decidedAt: d.resolution.decidedAt,
                outcome: d.resolution.outcome,
                // Deliberately not `internalNote` — that is written for the next
                // adjudicator, and a note written to be candid becomes a note
                // written for an audience the moment the parties can read it.
                summary: d.resolution.summary,
                creatorShare: d.resolution.creatorShare ?? null,
                brandRefund: d.resolution.brandRefund ?? null,
            }
            : null,
        openedAt: d.createdAt,
        closedAt: d.closedAt ?? null,
    };
}

export { OPEN_STAGES };