/**
 * Every notification the campaign/collaboration workflow sends, in one list.
 *
 * ── This is a catalogue, not a second notification system ──────────────────
 *
 * Dispatch is still `notify()` in `notifications.service.js`: same Notification
 * record, same channels, same realtime emitter. What did not exist was a list —
 * the types were scattered across fifteen call sites, several of the events the
 * product promises fired for nobody, and there was no way to answer "does the
 * creator get told when X happens" other than by grep.
 *
 * So this file declares each event once: its key, who receives it, and the copy.
 * A test asserts every event here is actually emitted somewhere, which is the
 * part that makes a catalogue worth having — a list nothing checks is a list
 * that drifts.
 *
 * ── Events already emitted at their call site ──────────────────────────────
 *
 * Most of these were already being sent, correctly, from the code that knows
 * the context. Those are catalogued with `emittedBy` naming where, and are NOT
 * re-sent from here: moving a working notification to a central dispatcher
 * would be a refactor of the money path for the sake of tidiness.
 *
 * `notifyEvent` below is for the events that were missing.
 *
 * ── Two events that are one moment ─────────────────────────────────────────
 *
 * "Escrow paid" and "Collaboration started" are the same instant in this
 * product: the verified webhook funds the escrow and that transition is what
 * starts the collaboration. Sending two notifications a second apart would be
 * telling somebody the same thing twice, so they share one emission and both
 * appear here pointing at it.
 */

import { notify } from './notifications.service.js';

/**
 * `to` is the role that receives it — the party the event is *about* for.
 *
 * Where the brief lists an event for the person who caused it (a brand's own
 * shortlist, a creator's own submission), it is sent: that was asked for, and a
 * confirmation in the notification list is also the record that it happened at
 * that time.
 */
export const NOTIFICATION_EVENTS = {
    /* ── application ──────────────────────────────────────────────────────── */

    application_received_creator: {
        to: 'creator',
        type: 'campaign.applied',
        title: (c) => 'Application sent',
        body: (c) => `Your application to "${c.campaignTitle}" has been sent. `
            + 'You will hear when the brand reviews it.',
    },
    application_received_brand: {
        to: 'brand',
        type: 'campaign.application',
        emittedBy: 'campaigns.controller.js — applyToCampaign',
    },
    application_shortlisted: {
        to: 'creator',
        type: 'campaign.shortlisted',
        emittedBy: 'campaigns.controller.js — decideApplicant',
    },
    creator_shortlisted_brand: {
        to: 'brand',
        type: 'campaign.shortlisted_confirm',
        title: () => 'Creator shortlisted',
        body: (c) => `${c.creatorName} is on your shortlist for "${c.campaignTitle}".`,
    },
    creator_selected: {
        to: 'creator',
        type: 'campaign.selected',
        emittedBy: 'campaigns.controller.js — decideApplicant',
    },
    creator_selected_brand: {
        to: 'brand',
        type: 'campaign.selected_confirm',
        title: () => 'Creator selected',
        body: (c) => `${c.creatorName} is selected for "${c.campaignTitle}". `
            + 'Negotiation is open — agree the terms, then fund the advance.',
    },

    /* ── negotiation ──────────────────────────────────────────────────────── */

    proposal_received: {
        to: 'either',
        type: 'offer.received',
        emittedBy: 'negotiation.service.js — postOffer',
    },
    counter_proposal_received: {
        to: 'either',
        type: 'offer.received',
        emittedBy: 'negotiation.service.js — postOffer (seq > 1 reads as a counter)',
    },
    proposal_accepted: {
        to: 'either',
        type: 'offer.accepted',
        emittedBy: 'negotiation.service.js — acceptOffer',
    },
    proposal_rejected: {
        to: 'either',
        type: 'offer.rejected',
        emittedBy: 'negotiation.service.js — rejectOffer',
    },

    /* ── money in ─────────────────────────────────────────────────────────── */

    escrow_pending: {
        to: 'brand',
        type: 'deal.escrow_pending',
        emittedBy: 'deals.service.js — createPaymentSession',
    },
    escrow_paid: {
        to: 'creator',
        type: 'deal.in_progress',
        emittedBy: 'deals.service.js — afterTransition (the funded webhook)',
    },
    collaboration_started: {
        to: 'creator',
        type: 'deal.in_progress',
        emittedBy: 'deals.service.js — afterTransition; the same moment as escrow_paid',
    },

    /* ── the work ─────────────────────────────────────────────────────────── */

    deadline_approaching: {
        to: 'either',
        type: 'deal.deadline_reminder',
        emittedBy: 'jobs/policyJobs.js — runTimelineReminders',
    },
    deliverable_submitted_brand: {
        to: 'brand',
        type: 'deal.submitted',
        emittedBy: 'deals.service.js — afterTransition',
    },
    deliverable_submitted_creator: {
        to: 'creator',
        type: 'deal.submission_sent',
        title: () => 'Work submitted',
        body: (c) => `Your submission for "${c.dealTitle}" is with the brand. `
            + `They have ${c.reviewDays ?? 7} days to review it.`,
    },
    revision_requested: {
        to: 'creator',
        type: 'deal.revision_requested',
        emittedBy: 'deals.controller.js — requestRevision',
    },
    revision_submitted_brand: {
        to: 'brand',
        type: 'deal.revision_submitted',
        title: () => 'Revised work submitted',
        body: (c) => `${c.creatorName} has sent a revised submission for "${c.dealTitle}" `
            + `(round ${c.round}). It is ready to review.`,
    },
    deliverable_approved: {
        to: 'creator',
        type: 'deal.submission_approved',
        emittedBy: 'deals.controller.js — reviewSubmission',
    },

    /* ── money out ────────────────────────────────────────────────────────── */

    payment_required: {
        to: 'brand',
        type: 'deal.payment_required',
        title: () => 'Final payment due',
        body: (c) => `You have approved every deliverable on "${c.dealTitle}". `
            + `The remaining ₹${Number(c.amount ?? 0).toLocaleString('en-IN')} is now due — `
            + 'the creator is paid once it clears.',
    },
    payment_completed: {
        to: 'creator',
        type: 'deal.balance_funded',
        emittedBy: 'completion.service.js — confirmBalanceFunded',
    },
    payout_completed: {
        to: 'creator',
        type: 'deal.payout_paid',
        emittedBy: 'completion.service.js — confirmPayout',
    },

    /* ── the end ──────────────────────────────────────────────────────────── */

    collaboration_completed_creator: {
        to: 'creator',
        type: 'deal.completed',
        emittedBy: 'deals.service.js — afterTransition',
    },
    collaboration_completed_brand: {
        to: 'brand',
        type: 'deal.completed_brand',
        title: () => 'Collaboration complete',
        body: (c) => `"${c.dealTitle}" is finished — the work is approved and ${c.creatorName ?? 'the creator'} `
            + 'has been paid. You can leave a review.',
    },
};

/** Events this module dispatches itself. The rest are sent at their call site. */
export const SELF_DISPATCHED = Object.entries(NOTIFICATION_EVENTS)
    .filter(([, e]) => typeof e.title === 'function')
    .map(([key]) => key);

/**
 * Send one of the catalogued events.
 *
 * Never throws: a notification that fails must not take down the thing it was
 * notifying about. Every existing call site already wraps `notify` in a
 * `.catch()` for exactly this reason, and doing it here rather than at each new
 * call site is one fewer place to forget.
 */
export async function notifyEvent(key, { user, context = {}, data = {}, channels }) {
    const event = NOTIFICATION_EVENTS[key];
    if (!event || typeof event.title !== 'function') return null;
    if (!user) return null;

    try {
        return await notify({
            user: String(user),
            type: event.type,
            title: event.title(context),
            body: event.body(context),
            data,
            ...(channels ? { channels } : {}),
        });
    } catch {
        return null;
    }
}