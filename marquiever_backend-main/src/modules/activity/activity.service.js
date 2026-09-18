import { ActivityLog, User } from '../../models/index.js';

/**
 * Recording what happened.
 *
 * ── The one rule ───────────────────────────────────────────────────────────
 *
 * `record()` never throws and never blocks. It is called from the middle of the
 * money path, and a history row that failed to write must not roll back an
 * escrow release or fail a payment webhook. A missing row is a gap in a record;
 * a thrown error there is a payment that did not happen.
 *
 * That is also why it is fire-and-forget at every call site: the caller does not
 * await a log line before doing the thing the log line is about.
 *
 * ── The actor's name is frozen ─────────────────────────────────────────────
 *
 * Looked up once and stored. A join at read time would rename every historical
 * entry when somebody changes their display name — and "who approved this"
 * asked six months later wants the name that was on the account then.
 */

/**
 * Write one entry.
 *
 * @param {object} e
 * @param {string} e.action     stable key, e.g. 'deal.state_changed'
 * @param {string} [e.actorId]  omit for the scheduler and webhooks
 * @param {string} e.actorRole  'creator' | 'brand' | 'admin' | 'system'
 */
export async function record(e) {
    try {
        let actorName = e.actorName ?? '';
        if (!actorName && e.actorId) {
            const u = await User.findById(e.actorId).select('name email phone').lean();
            actorName = u?.name || u?.email || u?.phone || '';
        }

        return await ActivityLog.create({
            deal: e.dealId ?? undefined,
            campaign: e.campaignId ?? undefined,
            action: e.action,
            actor: e.actorId ?? undefined,
            actorRole: e.actorRole ?? 'system',
            actorName,
            at: e.at ?? new Date(),
            fromState: e.fromState ?? null,
            toState: e.toState ?? null,
            entity: e.entity ?? undefined,
            summary: e.summary ?? '',
            meta: e.meta ?? undefined,
        });
    } catch {
        // See the note above: a history row must never be the reason something
        // else failed.
        return null;
    }
}

/** Fire-and-forget. The caller does not wait on a log line. */
export function recordAsync(e) {
    record(e).catch(() => void 0);
}

/**
 * One collaboration's history, oldest first.
 *
 * Returns `{ entries, complete }`. `complete` is false when the collaboration
 * started before this log existed — the workspace then falls back to merging
 * the four original sources, and says so rather than presenting a partial
 * history as though it were the whole one.
 */
export async function activityFor(dealId, { limit = 300 } = {}) {
    const entries = await ActivityLog.find({ deal: dealId })
        .sort({ at: 1 })
        .limit(limit)
        .lean();

    return {
        entries: entries.map(publicEntry),
        /*
          A collaboration with no rows at all predates the log. One with rows
          may still be missing its early ones, which is why the first row's
          `action` matters: a history that does not begin at creation is not the
          whole history, and the workspace shows the derived merge alongside it.
        */
        complete: entries.length > 0 && entries[0].action === 'deal.created',
        count: entries.length,
    };
}

/** A campaign's history across all of its collaborations, newest first. */
export async function activityForCampaign(campaignId, { limit = 200 } = {}) {
    const entries = await ActivityLog.find({ campaign: campaignId })
        .sort({ at: -1 })
        .limit(limit)
        .lean();
    return { entries: entries.map(publicEntry), count: entries.length };
}

function publicEntry(e) {
    return {
        id: String(e._id),
        action: e.action,
        at: e.at,
        actorRole: e.actorRole,
        actorName: e.actorName || null,
        fromState: e.fromState ?? null,
        toState: e.toState ?? null,
        entity: e.entity?.kind ? { kind: e.entity.kind, label: e.entity.label ?? '' } : null,
        summary: e.summary ?? '',
        meta: e.meta ?? null,
    };
}

/**
 * The actions this layer writes.
 *
 * Exported so a test can assert the six things the brief asks for are all
 * recordable, and so the workspace has one place to read labels from.
 */
export const ACTIVITY_ACTIONS = {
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