import { Schema, model } from 'mongoose';
/**
 * One file attached to a submission.
 *
 * `kind` is derived from the content type the uploader's own file reported, by
 * the same `deliverableFileKind` used for message attachments — never from the
 * URL, which is signed and usually ends in a query string. `role` separates the
 * work itself from the things that support it: a brand reviewing a reel should
 * not have to guess which of five files is the reel.
 */
const submissionFileSchema = new Schema({
    url: { type: String, required: true },
    name: { type: String, default: '' },
    contentType: { type: String, default: '' },
    kind: { type: String, enum: ['image', 'video', 'file'], default: 'file' },
    size: { type: Number },
    role: { type: String, enum: ['content', 'support'], default: 'content' },
}, { _id: false });

const submissionSchema = new Schema({
    /**
     * Which agreed deliverable this is.
     *
     * `key` indexes into the agreed `contentItems`; `label` is frozen at
     * submission time, because the terms can be amended afterwards and a
     * submission must keep saying what it was submitted against. Optional:
     * collaborations agreed before this existed, and briefs with no structured
     * items, submit against the collaboration as a whole.
     */
    deliverable: {
        key: String,
        label: String,
        contentType: String,
        platform: String,
    },

    /** Where the finished work can be seen — a post, a Drive file, a preview. */
    urls: { type: [String], default: [] },

    /** Uploaded files: the work itself, and anything supporting it. */
    files: { type: [submissionFileSchema], default: [] },

    /** The copy that goes with the post, for the brand to approve or correct. */
    caption: { type: String, default: '' },

    /** The creator's message with this submission. */
    note: String,
    submittedAt: { type: Date, default: Date.now },
    reviewStatus: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending' },
    reviewNote: String,

    /**
     * The brand's decision on THIS submission, recorded as an event.
     *
     * `reviewStatus` says where the submission stands; this says who decided
     * it, when, and what they said. Both are written together in one place
     * (`reviewSubmission`), because a status without a decision record cannot
     * answer "when did they approve it, and on what basis" — which is the
     * question that matters when a payment is disputed weeks later.
     *
     * Nothing ever writes `approved` except a brand acting deliberately. The
     * Policy 5.3 deadline sweep completes the collaboration; it does not mark
     * anybody's content approved, because no one looked at it.
     */
    review: {
        decision: { type: String, enum: ['approved', 'revision'] },
        feedback: { type: String, default: '' },
        at: Date,
        by: { type: Schema.Types.ObjectId, ref: 'User' },
    },
    /**
     * §11 — a creator may still submit after the deadline; the submission is
     * marked late rather than blocked. Nothing auto-cancels at the deadline.
     */
    late: { type: Boolean, default: false },
    /** Set when the brand first opens the submission — drives the 3-day review clock (§12 trigger 3). */
    reviewedAt: Date,
}, { _id: true });
/**
 * Revisions included in the agreed price.
 *
 * A fourth request is not free work: it has to go through an additional-terms
 * proposal that the creator accepts, with its own price. Defined here because
 * the schema default and the enforcement in deals.service.js must be the same
 * number — when they were separate, the schema said 1 and the requirement said
 * 3, and neither was enforced anywhere.
 */
export const INCLUDED_REVISIONS = 3;

const dealSchema = new Schema({
    brand: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    creator: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    origin: { type: String, enum: ['invite', 'application', 'campaign'], default: 'invite' },
    campaign: { type: Schema.Types.ObjectId, ref: 'Campaign' },
    title: { type: String, required: true },
    contentTypes: { type: [String], default: [] },
    terms: {
        amount: { type: Number, required: true, min: 0 },
        deliverables: { type: String, default: '' },
        deadline: Date,
        /**
         * The structured half of the brief, carried over from whichever proposal
         * version was accepted. Added alongside `deliverables` rather than
         * replacing it: the free-text line is what a summary renders, and the
         * rows are what a deliverable count can be checked against.
         *
         * Usage rights and exclusivity are NOT here — they live at the top level
         * of this schema, which Policy 5.2 already designates as the agreed
         * scope. One home each, so nothing has to decide which copy is true.
         */
        contentItems: {
            type: [{
                contentType: String, quantity: Number, platform: String, notes: String, _id: false,
            }],
            default: [],
        },
        guidelines: {
            dos: { type: [String], default: [] },
            donts: { type: [String], default: [] },
            hashtags: { type: [String], default: [] },
            mentions: { type: [String], default: [] },
            notes: { type: String, default: '' },
        },
        /** When work begins. `deadline` is when it is due. */
        startDate: Date,
        otherTerms: { type: String, default: '' },
        revisionsAllowed: { type: Number, default: INCLUDED_REVISIONS },
        // Which offer version these binding terms came from (§11 — terms are
        // never edited in place; they are adopted from an accepted offer).
        acceptedOffer: { type: Schema.Types.ObjectId },
    },
    /**
     * B2 — offers moved to their own collection (models/Negotiation.js). A deal
     * now points back at the single offer that produced it via `sourceOffer`.
     * The inline array is gone; nothing should write to it.
     */

    /** Who initiated: 'brand' invited, or 'creator' applied to a campaign (§2). */
    requestedBy: { type: String, enum: ['brand', 'creator'], default: 'brand' },

    /**
     * Policy 14.7/14.8 — the applicable commission rate is the one shown at the
     * point of acceptance, and later rate changes do not affect Collaborations
     * already accepted. The rate is therefore snapshotted here at acceptance
     * and read back at release; it is never recomputed from the live rate.
     */
    commission: {
        ratePct: { type: Number },          // snapshotted at acceptance
        snapshotAt: Date,
        amount: { type: Number, default: 0 },  // computed at release
        creatorNet: { type: Number, default: 0 },
        statutoryDeduction: { type: Number, default: 0 }, // PENDING CA (6.8)
    },

    /**
     * Policy 5.2 — the agreed scope recorded at acceptance. Usage rights and
     * exclusivity are part of scope under Policy 8 and must be captured before
     * agreement, not assumed afterwards.
     */
    usageRights: {
        // Policy 8.2 default licence: non-exclusive, worldwide, organic social,
        // website and owned marketing, 12 months from publication.
        licenceType: { type: String, enum: ['default', 'extended', 'full_assignment'], default: 'default' },
        durationMonths: { type: Number, default: 12 },
        paidAdvertising: { type: Boolean, default: false },   // excluded by default (8.3)
        whitelisting: { type: Boolean, default: false },
        broadcastOrOutdoor: { type: Boolean, default: false },
        modificationAllowed: { type: Boolean, default: false },
        notes: String,
    },
    exclusivity: { type: String, default: '' },

    /**
     * ── The collaboration timeline ───────────────────────────────────────────
     *
     * Named `schedule`, not `timeline`: `timeline` further down this schema is
     * already the state-transition log, and two things called the same thing in
     * one document is how a query ends up reading the wrong one.
     *
     * The seven milestones a collaboration is measured against. The first four
     * are copied from the campaign when the deal is created, because they are
     * the campaign's promises and a deal that outlives its campaign must still
     * be able to answer "what was agreed". `collaborationStartedAt` is the only
     * one the platform observes rather than plans — it is stamped when escrow
     * funds and the deal goes `in_progress`, which is the moment work may begin.
     *
     * ── The deliverable deadline has two shapes ──────────────────────────────
     *
     *   fixed     an absolute date, agreed up front
     *   relative  N days after the collaboration actually starts
     *
     * `relative` exists because "14 days to deliver" is the deal most creators
     * actually agree to, and a fixed date signed three weeks before escrow
     * clears quietly turns into "you have four days". But nothing downstream
     * should have to know which shape was used: reminders, the late marker and
     * the change-request flow all read `terms.deadline`. So a relative deadline
     * is **resolved into `terms.deadline` at the moment the collaboration
     * starts**, once, and from then on the deal has an ordinary absolute
     * deadline like any other. Before that moment `terms.deadline` is genuinely
     * empty, which is the truth — the date is not knowable yet.
     */
    schedule: {
        campaignStart: Date,
        applicationDeadline: Date,
        selectionDeadline: Date,
        /** The planned start. `collaborationStartedAt` is when it really began. */
        collaborationStart: Date,
        collaborationStartedAt: Date,

        deadlineMode: { type: String, enum: ['fixed', 'relative'], default: 'fixed' },
        /** Only meaningful when `deadlineMode` is 'relative'. */
        deadlineDaysAfterStart: { type: Number, default: null },
        /** Set when a relative deadline is turned into a date, so it happens once. */
        deadlineResolvedAt: Date,

        /** Days the brand gets to approve or request revisions (Policy 5.3). */
        reviewWindowDays: { type: Number, default: null },
        completedAt: Date,

        /**
         * When the agreed dates stopped being editable by one side.
         *
         * Set at collaboration start. After this, `terms.deadline` may only move
         * through an accepted change request — see `timeline.service.js`, which
         * holds the guard, and `changeRequest.service.js`, which is the only
         * mechanism. A deadline one party can move after work has begun is not
         * an agreement, it is an instruction.
         */
        lockedAt: Date,

        /**
         * Which reminders have already gone out, as stable keys.
         *
         * The same shape as `reviewRemindersSent` and for the same reason: the
         * scheduler is idempotent and database-driven, so a restart mid-window
         * cannot send "3 days left" twice.
         */
        remindersSent: { type: [String], default: [] },
    },

    /**
     * Where delivery stands against the deadline.
     *
     * `overdue` is deliberately **not** a deal state. The state machine tracks
     * what has happened to the agreement — invited, accepted, funded, submitted,
     * completed — and being late is not one of those; it is a property of
     * `in_progress`. Adding a thirteenth state would mean every transition
     * table, guard and gate in the system had to learn about lateness in order
     * to keep working, and a creator who submits two days late would have to
     * pass through a state nobody designed a way out of.
     *
     * Policy 11 already settles what lateness does: a late submission is
     * accepted and marked, not blocked. This records the marker.
     */
    delivery: {
        status: {
            type: String,
            enum: ['not_started', 'on_track', 'due_soon', 'overdue', 'delivered'],
            default: 'not_started',
        },
        /** First time the sweep saw this deal past its effective deadline. */
        overdueAt: Date,
        /**
         * Days of verified brand-caused delay, totalled.
         *
         * Added to the agreed deadline to produce the *effective* deadline, which
         * is what overdue and the late marker are measured against. The agreed
         * `terms.deadline` is NOT rewritten — the same discipline as
         * `terms.amount` against `escrow.amount`: what the two sides signed stays
         * readable, and the allowance sits beside it where it can be explained.
         * Moving the agreed date needs both parties, and that is a change
         * request.
         */
        extensionDays: { type: Number, default: 0 },
    },

    /**
     * Brand-caused delay claims.
     *
     * A creator cannot deliver on time if the product arrives late, the brief is
     * never clarified, or feedback sits unanswered for a week. Policy 11's late
     * marker would otherwise land on the creator for time they did not lose.
     *
     * **Only a verified claim counts.** A self-declared delay that moved the
     * deadline on the creator's word alone would be an unlimited extension
     * button, so `days` is applied to `delivery.extensionDays` at verification
     * and nowhere else. Two things verify a claim, and both are somebody
     * accepting responsibility rather than a timer expiring:
     *
     *   accepted  the brand agrees it happened — they are admitting it
     *   upheld    an admin decided for the creator, after the brand disputed
     *
     * "Verified" in the requirement means either of those two. It is not a
     * status of its own here, and the word is deliberately not used as one:
     * `'verified'` is a payment state elsewhere in this system, and a
     * payment-integrity gate asserts that string never appears in the deals
     * controller. A delay claim borrowing the word would have made that gate
     * fire on something harmless, and a gate that cries wolf gets relaxed.
     *
     * `disputed` is a real outcome, not a dead end: it is what sends the claim
     * to an admin. Nothing here auto-accepts on silence, because silence from
     * the brand is exactly the failure mode several of these claims describe.
     */
    delays: {
        type: [{
            kind: {
                type: String,
                enum: ['late_product', 'late_approval', 'late_feedback',
                    'late_clarification', 'delayed_information', 'other'],
                required: true,
            },
            /** Mandatory — a claim nobody can evaluate cannot be verified. */
            description: { type: String, required: true },
            /** The window the creator says they lost. */
            from: { type: Date, required: true },
            to: Date,
            /** Whole days, computed from the window and capped at review time. */
            days: { type: Number, default: 0 },
            evidence: { type: [String], default: [] },

            raisedBy: { type: Schema.Types.ObjectId, ref: 'User' },
            raisedAt: { type: Date, default: Date.now },

            status: {
                type: String,
                enum: ['pending', 'accepted', 'disputed', 'upheld', 'rejected'],
                default: 'pending',
            },
            respondedBy: { type: Schema.Types.ObjectId, ref: 'User' },
            respondedAt: Date,
            responseNote: String,
            /** Set when the days were added, so they cannot be added twice. */
            appliedAt: Date,
        }],
        default: [],
    },

    /** Policy 5.3 — the 7-day review window, set on submission. */
    reviewDeadline: Date,
    /** Which review reminders have gone out, so a restart cannot resend. */
    reviewRemindersSent: { type: [Number], default: [] },
    /** Policy 5.5 — the 7-day window before option C applies automatically. */
    resolutionDeadline: Date,
    resolutionOption: { type: String, enum: ['A', 'B', 'C', 'D'] },

    /**
     * Policy 5.5 option B — a further revision, paid for.
     *
     * This is what stops a fourth revision becoming free work. The included
     * rounds are exhausted; the brand wants more; that is new scope, and new
     * scope is a proposal the creator can refuse, not an instruction.
     *
     * The sequence is deliberately three separate states rather than one flag:
     *
     *   proposed  — the brand has offered a fee for N further rounds
     *   accepted  — the creator has agreed; nothing has been paid yet
     *   funded    — the money is in escrow, and only now do the rounds exist
     *
     * `accepted` and `funded` are distinct because agreement and payment are
     * distinct events, and work must not restart on a promise. `revisionsAdded`
     * is applied to `terms.revisionsAllowed` at funding and nowhere else, which
     * is what makes "the brand cannot simply raise the revision limit" true in
     * the data rather than only in the handler.
     */
    additionalTerms: {
        status: {
            type: String,
            enum: ['none', 'proposed', 'accepted', 'declined', 'funded'],
            default: 'none',
        },
        /** Fee for the further rounds, in the same units as terms.amount. */
        amount: { type: Number, min: 0 },
        /** How many further revision rounds this buys. */
        revisionsAdded: { type: Number, min: 1 },
        /** Any change to what is being delivered — Policy 5.2, scope is explicit. */
        scopeNote: String,
        /** New deadline, if the further work needs one. */
        deadline: Date,
        proposedAt: Date,
        proposedBy: { type: Schema.Types.ObjectId, ref: 'User' },
        respondedAt: Date,
        /** Why the creator declined — shown to the brand. */
        declineReason: String,
        fundedAt: Date,
        /**
         * The commission rate for THIS addition.
         *
         * Snapshotted at acceptance like the original (Policy 14.7): the
         * addition is agreed at a later date and may fall under a different
         * published rate than the collaboration it extends.
         */
        commissionPct: Number,
    },

    /**
     * Policy 15 — advertising disclosure. Confirmed by the Creator before
     * deliverables may be submitted; the record is part of the audit trail.
     */
    disclosure: {
        method: { type: String, enum: ['#ad', '#advertisement', '#sponsored', '#paidpartnership', '#collab', 'platform_tool'] },
        placement: String,
        language: String,
        confirmedAt: Date,
        confirmedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    },

    /** Policy 5.8 — published content must stay live for at least 30 days. */
    publishedAt: Date,
    liveUntil: Date,

    /** Policy 24 — which policy version governed this Collaboration. */
    policyVersionAtAcceptance: String,

    /**
     * Dual terms confirmation (§5). Accepting an offer is NOT confirmation —
     * both parties must separately confirm, and only when both are present
     * does the deal move `negotiating → terms_agreed`. Once that happens the
     * terms above are immutable; changing them requires a new offer/deal.
     */
    termsConfirmation: {
        brand: { at: Date, by: { type: Schema.Types.ObjectId, ref: 'User' } },
        creator: { at: Date, by: { type: Schema.Types.ObjectId, ref: 'User' } },
        // Set when the second confirmation lands.
        agreedAt: Date,
    },

    /** Which proposal version the deal's current terms came from. */
    sourceOffer: { type: Schema.Types.ObjectId, index: true },

    /**
     * ── The final agreed terms ─────────────────────────────────────────────
     *
     * Written once, when the second party confirms, and never again. `terms`
     * above is the working copy — it changes each time a proposal is accepted
     * during negotiation. This is the frozen record of what was actually agreed,
     * stamped with the proposal version it came from and the moment it locked.
     *
     * The two are separate on purpose. A single mutable `terms` object can only
     * answer "what are the terms now", and the question that matters in a
     * dispute is "what did both parties agree to, and when" — which a field
     * that anything may still write cannot answer honestly.
     *
     * Nothing writes here outside `terms.service.js`, and `assertTermsEditable`
     * refuses any edit to a deal whose state is in TERMS_LOCKED_STATES.
     */
    agreedTerms: {
        amount: Number,
        deliverables: String,
        contentItems: {
            type: [{
                contentType: String, quantity: Number, platform: String, notes: String, _id: false,
            }],
            default: undefined,
        },
        guidelines: {
            dos: { type: [String], default: undefined },
            donts: { type: [String], default: undefined },
            hashtags: { type: [String], default: undefined },
            mentions: { type: [String], default: undefined },
            notes: String,
        },
        startDate: Date,
        deadline: Date,
        usageRights: {
            licenceType: String,
            durationMonths: Number,
            paidAdvertising: Boolean,
            whitelisting: Boolean,
            modificationAllowed: Boolean,
            notes: String,
        },
        exclusivity: String,
        otherTerms: String,
        revisionsAllowed: Number,

        /** Provenance: which proposal, and when it became binding. */
        fromOffer: { type: Schema.Types.ObjectId },
        fromOfferSeq: Number,
        lockedAt: Date,
    },

    /**
     * ── Accepted changes to the locked terms ───────────────────────────────
     *
     * `agreedTerms` above is written once and never touched again — not even by
     * a change both parties agreed to. Every later change lands here instead,
     * append-only, carrying the before and after of each field it moved.
     *
     * Two reasons it works this way rather than by editing `agreedTerms`:
     *
     *  1. "Neither party can silently change locked terms" is then a property
     *     of the data, not a rule someone has to keep remembering. There is no
     *     code path that rewrites the agreement, so there is nothing to audit.
     *  2. A dispute asks what was agreed *and when it changed*. An `agreedTerms`
     *     edited in place can answer the first question only, and answers it
     *     with the latest version while presenting it as the original.
     *
     * `bindingTerms(deal)` in `terms.service.js` is what everything reads when
     * it wants the terms in force now: the agreement with its amendments
     * applied. Nothing should reconstruct that by hand.
     *
     * Policy 5.5 option B (paid extra revisions) writes an amendment here too —
     * it was already changing `terms.revisionsAllowed`, `terms.deadline` and
     * `terms.deliverables` on a locked deal without recording anything, so the
     * frozen summary kept showing three revisions on a deal that had five.
     */
    /**
     * Asks to change the locked terms, answered or awaiting an answer.
     *
     * Kept apart from `termsAmendments` because a request and a change are
     * different facts: most requests are declined, and a declined one is still
     * part of the record — "they asked for three more weeks and I said no" is
     * exactly what a party needs to be able to show later. Only an accepted
     * request produces an amendment.
     */
    changeRequests: {
        type: [{
            /** The fields it wants to move: `{ field: newValue }`. */
            changes: { type: Schema.Types.Mixed, required: true },
            reason: { type: String, default: '' },

            /**
             * What kind of change this is.
             *
             * A revision is a change WITHIN the agreed scope — the work was
             * delivered and something about it is wrong. A new requirement is
             * work OUTSIDE it: another reel, another platform, a different
             * creative direction, wider usage rights. The two are handled by
             * different machinery (revision rounds vs this workflow), and the
             * category is what lets a party say which one they mean before
             * either machine starts running.
             *
             * `timeline` is here because a date change is a scope change in the
             * only sense that matters — the creator agreed to deliver by a date
             * and is being asked to agree to a different one.
             */
            category: {
                type: String,
                enum: ['additional_deliverable', 'new_platform', 'creative_direction',
                    'usage_rights', 'timeline', 'other'],
                default: 'other',
            },

            /**
             * The extra fee, where the change is worth paying for.
             *
             * Tracked on the request rather than folded into `terms.amount`,
             * because it is a separate payment with its own escrow top-up and
             * its own transaction: "what did we pay for the extra reel" has to
             * stay answerable after three of them.
             *
             * `none` means the change carries no fee (a deadline extension, a
             * correction). `awaiting_payment` means the creator accepted and the
             * money has not arrived — and until it does, the change is NOT in
             * force. That is the same rule as the original escrow: work does not
             * start on a promise.
             */
            fee: {
                amount: { type: Number, min: 0, default: 0 },
                status: {
                    type: String,
                    enum: ['none', 'awaiting_payment', 'paid'],
                    default: 'none',
                },
                transaction: { type: Schema.Types.ObjectId, ref: 'Transaction' },
                paidAt: Date,
            },

            /**
             * Negotiation, as versions.
             *
             * A counter-offer is a NEW request that supersedes the one it
             * answers — the same discipline as proposal versions before the
             * lock. Nothing is edited in place, so "what did they originally
             * ask for, and what did we settle on" survives.
             */
            version: { type: Number, default: 1 },
            supersedes: { type: Schema.Types.ObjectId },

            status: {
                type: String,
                enum: ['pending', 'accepted', 'awaiting_payment', 'rejected',
                    'withdrawn', 'countered'],
                default: 'pending',
            },
            proposedBy: { type: Schema.Types.ObjectId, ref: 'User' },
            proposedByRole: { type: String, enum: ['brand', 'creator'] },
            proposedAt: { type: Date, default: Date.now },
            respondedBy: { type: Schema.Types.ObjectId, ref: 'User' },
            respondedAt: Date,
            responseNote: { type: String, default: '' },
            /** When the change actually came into force (after payment, if any). */
            appliedAt: Date,
        }],
        default: [],
    },

    termsAmendments: {
        type: [{
            /** What moved: `{ field: { from, to } }`. */
            changes: { type: Schema.Types.Mixed, required: true },
            reason: { type: String, default: '' },
            /** Which workflow produced it, so the record says how it happened. */
            source: {
                type: String,
                enum: ['change_request', 'additional_terms', 'admin'],
                required: true,
            },
            changeRequest: { type: Schema.Types.ObjectId },
            proposedBy: { type: Schema.Types.ObjectId, ref: 'User' },
            proposedByRole: { type: String, enum: ['brand', 'creator', 'admin'] },
            acceptedBy: { type: Schema.Types.ObjectId, ref: 'User' },
            acceptedAt: { type: Date, default: Date.now },
        }],
        default: [],
    },

    /**
     * 48-hour escrow funding window (§6, A49). Set when the brand clicks
     * "Proceed to payment" and the deal enters `escrow_pending`. Once passed,
     * A50 says funding is BLOCKED until an Admin acts — `fundingOverdue` is the
     * flag the payment endpoint checks.
     */
    escrowFundingDeadline: Date,
    fundingOverdue: { type: Boolean, default: false },

    /**
     * Policy 7 — the cancellation record: which stage it happened at, who did
     * it and why. Stored because the financial outcome depends on the stage and
     * must remain auditable after the fact (Policy 24).
     */
    cancellation: {
        stage: String,
        byRole: String,
        by: { type: Schema.Types.ObjectId, ref: 'User' },
        reason: String,
        at: Date,
    },

    /** Why a deal was declined or cancelled — visible to both parties. */
    closure: {
        reason: String,
        by: { type: Schema.Types.ObjectId, ref: 'User' },
        byRole: String,
        at: Date,
        ticket: { type: Schema.Types.ObjectId, ref: 'Ticket' },
    },
    state: {
        type: String,
        // Cleared business rules §1. `rejected` (refused before terms) and
        // `cancelled` (ended after terms, via ticket/Admin) stay distinct.
        // Policy 5.1 vocabulary. `declined` is distinct from `cancelled`
        // because Policy 7.2 says declining a brief is not a cancellation.
        enum: ['invitation', 'negotiation', 'accepted', 'escrow_pending', 'in_progress',
            'submitted', 'revision', 'resolution', 'disputed', 'completed',
            'declined', 'cancelled'],
        default: 'invitation',
        index: true,
    },
    escrow: {
        funded: { type: Boolean, default: false },
        amount: { type: Number, default: 0 },
        fundedAt: Date,
        releasedAt: Date,

        /**
         * ── The two tranches ───────────────────────────────────────────────
         *
         * The confirmed requirement is a 50% advance and a 50% balance
         * (`modules/messaging/messaging.policy.js` quotes it, and the chat gate
         * is built on it). The money code, however, charged the whole agreed
         * value in one order — `createPaymentSession` used `deal.terms.amount`
         * and `computeCollaborationMoney` returned `brandPays: agreedValue`. So
         * the policy documents and the payment path disagreed, and the payment
         * path was what actually ran.
         *
         * These fields are the schedule, recorded per tranche. **Charging is
         * deliberately not wired to them yet** — `createPaymentSession` still
         * raises a single order, and changing that is a separate piece of work
         * on the Cashfree path and the funding window. What is true today is
         * that the agreed schedule is stored and shown; what is not yet true is
         * that two orders are raised. `paymentSchedule()` in
         * commission.service.js computes the figures, and nothing here is
         * derived a second time.
         *
         * Both sides of every figure are stored, not just the brand's. The Final
         * Terms summary shows a creator what they will receive, and a summary
         * that recomputes that from the gross will eventually disagree with the
         * payout that actually runs — the same class of drift the commission
         * snapshot exists to prevent. Nothing downstream does money arithmetic
         * on these; it reads them.
         */
        schedule: {
            advancePct: { type: Number, default: 50 },
            /** Frozen at acceptance, with the rate they were computed from. */
            commissionPct: Number,
            commission: Number,
            creatorNet: Number,
            creatorAdvance: Number,
            creatorBalance: Number,
            advance: {
                /** What the brand pays on this tranche. */
                amount: { type: Number, default: 0 },
                funded: { type: Boolean, default: false },
                fundedAt: Date,
                releasedAt: Date,
                transactionRef: { type: Schema.Types.ObjectId, ref: 'Transaction' },
            },
            balance: {
                amount: { type: Number, default: 0 },
                funded: { type: Boolean, default: false },
                fundedAt: Date,
                releasedAt: Date,
                transactionRef: { type: Schema.Types.ObjectId, ref: 'Transaction' },
            },
        },
        transactionRef: { type: Schema.Types.ObjectId, ref: 'Transaction' },
        /** Admin's escrow decision (§8) — full refund, full payout, or split. */
        settlement: {
            creatorPayout: Number,
            brandRefund: Number,
            at: Date,
        },
        /** §6/A11 — payment failed; goes to Admin, never auto-retried or auto-cancelled. */
        lastFailure: { reason: String, at: Date },
        needsAdminReview: { type: Boolean, default: false },
    },
    workSubmissions: { type: [submissionSchema], default: [] },

    /**
     * How many included revision rounds have been used.
     *
     * Incremented in exactly one place — `applyStateFields`, on the transition
     * into `revision` — and never written anywhere else. In particular nothing
     * in the submission path touches it: uploading a new file is how a creator
     * ANSWERS a revision, not a reason to forget one happened. A counter that a
     * resubmission could reset would give a brand unlimited free rounds and
     * leave the creator with no way to show it.
     */
    revisionCount: { type: Number, default: 0 },

    /**
     * The revision rounds themselves, one row each.
     *
     * `revisionCount` says how many; this says what each one was about. They are
     * different questions and the second is the one a creator asks three weeks
     * later ("what did they actually want changed in round 2?"). Derivable from
     * the timeline and the submission reviews only by stitching two records
     * together and hoping they line up — so it is recorded once, here.
     *
     * Append-only. A round closes when the creator resubmits: `resolvedAt` and
     * the id of the submission that answered it are filled in, and the row is
     * never otherwise touched.
     */
    revisions: {
        type: [{
            /** 1-based, and it matches `revisionCount` at the time it was opened. */
            round: { type: Number, required: true },
            /** Mandatory — Policy 5.4. A round with no reason cannot be answered. */
            reason: { type: String, required: true },
            requestedAt: { type: Date, default: Date.now },
            requestedBy: { type: Schema.Types.ObjectId, ref: 'User' },
            requestedByRole: { type: String, enum: ['brand', 'admin'], default: 'brand' },
            /** Which submission the brand was looking at. */
            submission: { type: Schema.Types.ObjectId },
            /** Which agreed deliverable, when the submission named one. */
            deliverableKey: String,
            deliverableLabel: String,
            /** Filled when the creator answers it. */
            resolvedAt: Date,
            resolvedBySubmission: { type: Schema.Types.ObjectId },
        }],
        default: [],
    },
    dispute: {
        raisedBy: { type: Schema.Types.ObjectId, ref: 'User' },
        reason: String,
        resolution: String,
        resolvedBy: { type: Schema.Types.ObjectId, ref: 'User' },
        raisedAt: Date,
        resolvedAt: Date,
    },
    timeline: {
        type: [{
                from: String, to: String,
                by: { type: Schema.Types.ObjectId, ref: 'User' },
                byRole: String, note: String,
                at: { type: Date, default: Date.now },
                _id: false,
            }],
        default: [],
    },
}, { timestamps: true });
dealSchema.index({ brand: 1, state: 1 });
dealSchema.index({ creator: 1, state: 1 });
export const Deal = model('Deal', dealSchema);