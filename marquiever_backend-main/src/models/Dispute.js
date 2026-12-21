import { Schema, model } from 'mongoose';

/**
 * A dispute, as a record of its own.
 *
 * ── Why this is not just `deal.dispute` ────────────────────────────────────
 *
 * The deal already carries `dispute: { raisedBy, reason, resolution, ... }`,
 * and that is enough to answer "is this deal disputed". It is not enough to run
 * one: a dispute has a category, moves through stages, collects evidence and
 * ends in a settlement that has to be auditable years later. Putting all of
 * that on the deal would mean a second dispute on the same collaboration
 * overwrites the first, which is exactly the record a regulator asks for.
 *
 * `deal.dispute` stays as the live pointer — the state machine writes it and
 * `campaignClosureReadiness` reads it — and this is the case file. One dispute
 * at a time may be open on a deal; closed ones stay.
 *
 * ── The stages are a sequence, not a status field ──────────────────────────
 *
 * Every stage transition is appended to `stages`, so "when did this reach
 * evidence review" is answerable. `stage` is the current one, kept denormalised
 * because every list query filters on it.
 */

/**
 * What a dispute can be about.
 *
 * These are the categories the adjudicator triages on, so they are stored as a
 * key rather than free text: "payment issue" typed three different ways cannot
 * be counted, routed or reported on. The person's own words go in `detail`.
 */
export const DISPUTE_REASONS = [
    'payment_issue',
    'deliverable_disagreement',
    'scope_disagreement',
    'cancellation',
    'major_delay',
    'fraud_abuse',
    'policy_violation',
    'other',
];

export const DISPUTE_REASON_LABELS = {
    payment_issue: 'Payment issue',
    deliverable_disagreement: 'Deliverable disagreement',
    scope_disagreement: 'Scope disagreement',
    cancellation: 'Cancellation',
    major_delay: 'Major delay',
    fraud_abuse: 'Fraud or abuse',
    policy_violation: 'Policy violation',
    other: 'Other collaboration issue',
};

/**
 * The two categories that may be raised at any point in a collaboration's life.
 *
 * Fraud is usually discovered afterwards — a creator finds the brand never held
 * the rights it licensed, a brand finds the engagement was bought. Restricting
 * those to the live states would mean the platform cannot be told about its own
 * worst cases. Every other category is about work in progress and stays inside
 * the ordinary disputable states.
 */
export const ALWAYS_RAISABLE_REASONS = ['fraud_abuse', 'policy_violation'];

/**
 * The seven stages, in order.
 *
 *   raised          somebody reported it
 *   hold            the money is frozen — automatic, immediately after raising
 *   review          Marqueiver has picked it up
 *   evidence_review the record is being read
 *   resolution      a determination has been made and communicated
 *   settlement      the money is moving according to that determination
 *   closed          done
 *
 * `hold` is its own stage rather than a flag because the brief names it as one,
 * and because the moment the money froze is the moment both parties care about
 * and will ask to see.
 */
export const DISPUTE_STAGES = [
    'raised', 'hold', 'review', 'evidence_review', 'resolution', 'settlement', 'closed',
];

export const DISPUTE_STAGE_LABELS = {
    raised: 'Dispute raised',
    hold: 'Collaboration / payment hold',
    review: 'Marqueiver review',
    evidence_review: 'Evidence review',
    resolution: 'Resolution',
    settlement: 'Settlement',
    closed: 'Closed',
};

/** A dispute is live until it closes. */
export const OPEN_STAGES = DISPUTE_STAGES.filter((s) => s !== 'closed');

const stageEntrySchema = new Schema({
    stage: { type: String, enum: DISPUTE_STAGES, required: true },
    at: { type: Date, default: Date.now },
    by: { type: Schema.Types.ObjectId, ref: 'User' },
    byRole: { type: String, enum: ['creator', 'brand', 'admin', 'system'] },
    note: { type: String, default: '', maxlength: 2000 },
}, { _id: false });

/**
 * Something a party attached to make their case.
 *
 * Deliberately thin. The platform's own records — messages, submissions,
 * payments — are NOT copied in here; they are read from where they live when
 * the bundle is assembled. A copy would be a second version of the truth that
 * could disagree with the first, which is the one thing an evidence trail must
 * never do. This is only for what a party adds that the platform does not
 * already hold: a screenshot, an email, a contract they signed elsewhere.
 */
const exhibitSchema = new Schema({
    url: { type: String, required: true },
    name: { type: String, default: '' },
    kind: { type: String, default: '' },
    note: { type: String, default: '', maxlength: 1000 },
    addedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    addedByRole: { type: String, enum: ['creator', 'brand', 'admin'] },
    at: { type: Date, default: Date.now },
}, { _id: false });

const disputeSchema = new Schema({
    deal: { type: Schema.Types.ObjectId, ref: 'Deal', required: true, index: true },
    campaign: { type: Schema.Types.ObjectId, ref: 'Campaign', index: true },

    raisedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    raisedByRole: { type: String, enum: ['creator', 'brand', 'admin'], required: true },
    against: { type: Schema.Types.ObjectId, ref: 'User' },

    reason: { type: String, enum: DISPUTE_REASONS, required: true },
    /** The person's own account of it. */
    detail: { type: String, default: '', maxlength: 5000 },
    /** What they are asking for, in their words. */
    desiredOutcome: { type: String, default: '', maxlength: 2000 },

    stage: { type: String, enum: DISPUTE_STAGES, default: 'raised', index: true },
    stages: { type: [stageEntrySchema], default: [] },

    /**
     * Derived from `stage`, never set by hand.
     *
     * It exists so the "one open dispute per collaboration" rule can be a
     * unique index. Indexing `{deal, stage}` would not do it: two disputes at
     * different open stages on the same deal would not collide, and two
     * adjudicators would be deciding the same money. The hook below keeps this
     * in step with `stage` so the two cannot disagree.
     */
    open: { type: Boolean, default: true, index: true },

    exhibits: { type: [exhibitSchema], default: [] },

    /**
     * The state the deal was in when the dispute was raised.
     *
     * A dispute moves the deal to `disputed`, which erases where it came from,
     * and "was this raised during review or after completion" changes what the
     * evidence means. Recorded once, never recomputed.
     */
    dealStateAtRaise: { type: String },

    /** What the money was doing when it froze. */
    holdSnapshot: {
        at: Date,
        escrowAmount: Number,
        escrowFunded: Boolean,
        escrowReleased: Boolean,
        balanceFunded: Boolean,
        payoutStatus: String,
    },

    /**
     * The determination.
     *
     * `creatorShare` and `brandRefund` are what the settlement runs on, and the
     * existing `dispute_determination` transition is what runs it — this
     * records the decision, it does not re-implement the money.
     */
    resolution: {
        decidedAt: Date,
        decidedBy: { type: Schema.Types.ObjectId, ref: 'User' },
        outcome: { type: String, enum: ['creator_favour', 'brand_favour', 'split', 'no_action', 'withdrawn'] },
        /** Shown to both parties, verbatim. */
        summary: { type: String, default: '', maxlength: 5000 },
        creatorShare: Number,
        brandRefund: Number,
        /** Not shown to the parties — context for the next adjudicator. */
        internalNote: { type: String, default: '', maxlength: 5000 },
    },

    /**
     * Admin-side working state (Module 12). Nothing here is ever shown to the
     * parties: `publicDispute` in disputes.service.js is a whitelist, so these
     * fields stay invisible to customers until someone adds them there.
     */
    assignedTeam: { type: String, enum: ['support', 'finance'], default: 'support', index: true },
    assignedTo: { type: Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    /** Who held it before Finance, so "return to support" lands with the same person. */
    referral: { fromAssignee: { type: Schema.Types.ObjectId, ref: 'User' }, at: Date, by: { type: Schema.Types.ObjectId, ref: 'User' } },
    /** Private notes. `kind: 'outcome'` is an investigation outcome — a note, not a determination. */
    adminNotes: {
        type: [new Schema({
            kind: { type: String, enum: ['note', 'outcome'], default: 'note' },
            author: { type: Schema.Types.ObjectId, ref: 'User', required: true },
            authorLevel: { type: String, enum: ['super', 'support', 'finance'] },
            body: { type: String, required: true, maxlength: 4000 },
            requestId: { type: String, maxlength: 64 },
            at: { type: Date, default: Date.now },
        })],
        default: [],
    },
    /** Admin actions on the case. Stage moves stay in `stages`. */
    adminActivity: {
        type: [new Schema({
            action: { type: String, enum: ['assigned', 'unassigned', 'referred_finance', 'returned_to_support', 'note', 'outcome_note'], required: true },
            by: { type: Schema.Types.ObjectId, ref: 'User' },
            byLevel: { type: String },
            from: { type: String }, to: { type: String }, note: { type: String },
            at: { type: Date, default: Date.now },
        })],
        default: [],
    },

    settledAt: Date,
    closedAt: Date,
}, { timestamps: true });

/** `open` is what `stage` says it is, on every write. */
disputeSchema.pre('validate', function deriveOpen(next) {
    this.open = this.stage !== 'closed';
    next();
});

/**
 * One open dispute per collaboration.
 *
 * A partial unique index rather than a controller check alone: two people
 * hitting "raise a dispute" at the same moment is not rare, and two open
 * disputes on one deal means two adjudicators deciding the same money.
 */
disputeSchema.index(
    // Keyed on `{deal, open}` rather than `{deal}` so it does not collide with
    // the plain `deal` index the field already declares. Inside the partial
    // filter `open` is always true, so this is uniqueness per collaboration.
    { deal: 1, open: 1 },
    { unique: true, partialFilterExpression: { open: true } },
);

disputeSchema.index({ stage: 1, createdAt: 1 });

export const Dispute = model('Dispute', disputeSchema);