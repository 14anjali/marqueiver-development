import { Schema, model } from 'mongoose';

/**
 * What happened, who did it, and when.
 *
 * ── Why this is a collection and not a merge ───────────────────────────────
 *
 * The workspace already showed a history, assembled in the browser from four
 * sources: the deal's state timeline, each transaction's own status history,
 * accepted amendments, and submissions. That reads well and it is still the
 * fallback for collaborations that predate this log, but it cannot answer three
 * things the brief asks for:
 *
 *   **who.** The sources carry a role — "brand", "creator" — not a person. On a
 *   brand with three people in the account, "the brand requested a revision"
 *   does not say which of them, and that is exactly the question asked when
 *   somebody disputes it later.
 *
 *   **previous state.** Only the deal's own timeline has a `from`. A payment
 *   that went from `initiated` to `failed`, a change request that went from
 *   `pending` to `accepted` — the merge showed the new value and not what it
 *   replaced.
 *
 *   **query.** A merge that happens in one browser tab cannot be filtered,
 *   exported, or read by an adjudicator who is not one of the two parties.
 *
 * ── It is a record, not a source of truth ──────────────────────────────────
 *
 * Nothing reads this log to decide anything. The deal's state is still the
 * deal's state; the escrow is still the escrow. If a row here disagreed with
 * the record it describes, the record wins and the row is the bug. That is
 * deliberate: an append-only log that something depends on stops being
 * append-only the first time it is wrong.
 *
 * Rows are never updated and never deleted.
 */

/**
 * What kind of thing an entry is about.
 *
 * Kept as a small vocabulary rather than free text so the history can be
 * filtered — "show me the payments on this collaboration" is a question people
 * ask, and it cannot be answered against prose.
 */
export const ACTIVITY_ENTITIES = [
    'deal', 'campaign', 'application', 'offer', 'transaction', 'payout',
    'submission', 'revision', 'change_request', 'additional_terms',
    'dispute', 'review', 'message', 'delay',
];

const activitySchema = new Schema({
    /** Which collaboration. Almost everything has one; campaign-level acts may not. */
    deal: { type: Schema.Types.ObjectId, ref: 'Deal', index: true },
    campaign: { type: Schema.Types.ObjectId, ref: 'Campaign', index: true },

    /**
     * What was done, as a stable key — `deal.state_changed`,
     * `payment.failed`, `submission.approved`. A key rather than a sentence so
     * the same act reads the same way every time and can be counted.
     */
    action: { type: String, required: true, index: true },

    /**
     * Who did it.
     *
     * Null for the scheduler and the payment webhooks, which is honest: nobody
     * did those. `actorRole` says `system` in that case rather than leaving the
     * reader to infer it from a missing id.
     */
    actor: { type: Schema.Types.ObjectId, ref: 'User' },
    actorRole: { type: String, enum: ['creator', 'brand', 'admin', 'system'], required: true },
    /** The actor's name, frozen at write time. */
    actorName: { type: String, default: '' },

    at: { type: Date, default: Date.now, index: true },

    /** Where applicable. A message being sent has no before and after. */
    fromState: { type: String, default: null },
    toState: { type: String, default: null },

    /** The thing this is about, beyond the collaboration itself. */
    entity: {
        kind: { type: String, enum: ACTIVITY_ENTITIES },
        id: { type: Schema.Types.ObjectId },
        label: { type: String, default: '' },
    },

    /** One human-readable line, written at the time. */
    summary: { type: String, default: '', maxlength: 500 },

    /** Anything else worth keeping — an amount, a reason, a round number. */
    meta: { type: Schema.Types.Mixed },
}, { timestamps: { createdAt: true, updatedAt: false } });

/** The workspace reads one collaboration's history, oldest first. */
activitySchema.index({ deal: 1, at: 1 });

/** And a campaign's, across every collaboration on it. */
activitySchema.index({ campaign: 1, at: -1 });

export const ActivityLog = model('ActivityLog', activitySchema);