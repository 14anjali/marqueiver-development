import { z } from 'zod';
import { Types } from 'mongoose';
import { catchAsync, ApiError } from '../../utils/apiError.js';
import {
    isLateAt, deliveryStatus, timelineView, raiseDelayClaim, reviewDelayClaim, DELAY_KINDS,
} from './timeline.service.js';
import {
    completionView, createBalancePaymentSession, retryCreatorPayout,
} from './completion.service.js';
import { ok, created } from '../../utils/respond.js';
import { Deal, User, CreatorProfile, BrandProfile, Campaign, Offer } from '../../models/index.js';
import { INCLUDED_REVISIONS } from '../../models/Deal.js';
import {
    transitionDeal, listDealsForUser, createPaymentSession,
    markPaymentInitiated, paymentRecords,
} from './deals.service.js';
import { canRequestRevision, canCancel, REVIEW_WINDOW_DAYS, RESOLUTION_AUTO_DAYS } from './dealStateMachine.js';
import { brandCancellationOutcome, creatorCancellationOutcome } from '../../services/commission.service.js';
import * as additionalTerms from './additionalTerms.service.js';
import { postOffer, acceptOffer, rejectOffer, rejectDeal, confirmTerms, threadForDeal } from './negotiation.service.js';
import {
    proposeChange as changeRequest_propose,
    respondToChange as changeRequest_respond,
    withdrawChange as changeRequest_withdraw,
    changeHistory as changeRequest_history,
    createChangeRequestPaymentSession,
    CHANGE_CATEGORIES,
} from './changeRequest.service.js';
import {
    agreedDeliverables, deliverableProgress, toSubmissionFile,
    allDeliverablesApproved, outstandingDeliverables,
} from './deliverables.service.js';
import {
    revisionState, revisionHistory, recordRevisionRequest, resolveOpenRevision,
} from './revisions.service.js';
import { notify, dealPayload } from '../notifications/notifications.service.js';
import { DEAL_STATES } from '../../../shared/types.js';
import { raiseDispute, disputeView, evidenceBundle } from './disputes.service.js';
import { DISPUTE_REASONS } from '../../models/Dispute.js';
import { notifyEvent } from '../notifications/notification.catalog.js';
import { recordAsync, activityFor } from '../activity/activity.service.js';
/**
 * Route 2's entry point: a brand found a creator in discovery and is sending
 * them a requirement.
 *
 * ── One collaboration workflow, two ways in ────────────────────────────────
 *
 * This deliberately creates the same Deal, in the same opening state, running
 * the same state machine as an application does. The only differences are the
 * two fields that record how it started:
 *
 *   Route 1  creator applies   →  origin 'application', requestedBy 'creator'
 *   Route 2  brand invites     →  origin 'invite',      requestedBy 'brand'
 *
 * Everything after that — negotiation, escrow, submission, revisions,
 * resolution, release — is shared. `requestedBy` is what makes the handshake
 * symmetric: `openThread` requires the *receiving* party to accept, so a brand
 * cannot invite a creator and then negotiate with itself, exactly as a creator
 * cannot apply and open negotiation without the brand selecting them.
 *
 * ── What a requirement now carries ─────────────────────────────────────────
 *
 * It used to carry almost nothing. The profile page sent a generated title, the
 * creator's cheapest rate-card line as the amount and the literal string "To be
 * agreed during negotiation" as the deliverables, so every direct invitation
 * arrived identical and said nothing about the work. A creator cannot accept or
 * decline a brief they cannot read, which is what the brief fields below are
 * for — and usage rights are part of scope under Policy 8, so they belong in
 * the requirement rather than being discovered after acceptance.
 */
export const createDealSchema = z.object({
    creatorId: z.string(),
    title: z.string().min(3).max(140),
    contentTypes: z.array(z.string().max(40)).max(10).default([]),
    amount: z.number().min(0),
    /**
     * The brief itself. Required and non-trivial: this is the thing the creator
     * is being asked to say yes or no to.
     */
    deliverables: z.string().min(20).max(4000),
    deadline: z.string().optional(),
    revisionsAllowed: z.number().min(0).max(10).default(INCLUDED_REVISIONS),
    /** A note to the creator, alongside the brief. */
    message: z.string().max(1000).optional(),
    /** Optional: the campaign this requirement belongs to, for the brand's own records. */
    campaignId: z.string().optional(),
    /** Policy 8 — scope, agreed up front rather than assumed afterwards. */
    usageRights: z.object({
        licenceType: z.enum(['default', 'extended', 'full_assignment']).optional(),
        durationMonths: z.number().int().min(1).max(120).optional(),
        paidAdvertising: z.boolean().optional(),
        whitelisting: z.boolean().optional(),
        modificationAllowed: z.boolean().optional(),
        notes: z.string().max(1000).optional(),
    }).optional(),
    exclusivity: z.string().max(500).optional(),
}).strict();

/** States in which an invitation is still live, so a second one would be noise. */
const OPEN_DEAL_STATES = DEAL_STATES.filter(
    (s) => !['declined', 'cancelled', 'completed'].includes(s),
);

export const createDeal = catchAsync(async (req, res) => {
    if (req.auth.role !== 'brand')
        throw ApiError.forbidden('Only brands can invite');
    const b = req.body;

    /**
     * The creator was never validated. `creatorId` went straight into the Deal,
     * so an id belonging to a brand, an admin, a deleted account or nothing at
     * all created a real collaboration pointing at it — and the resulting deal
     * could reach escrow with no creator able to act on it.
     */
    const creator = await User.findById(b.creatorId).select('role status').lean()
        .catch(() => null);
    if (!creator || creator.role !== 'creator')
        throw ApiError.notFound('Creator not found');

    /*
      Policy 3.3 — an unpublished creator has withdrawn from discovery. Existing
      collaborations continue, but they are not open to new approaches.
    */
    const profile = await CreatorProfile.findOne({ user: b.creatorId })
        .select('isPublished displayName').lean();
    if (!profile)
        throw ApiError.notFound('Creator not found');
    if (profile.isPublished === false)
        throw ApiError.unprocessable('This creator is not currently accepting new requests');

    /**
     * One live approach at a time. Without this, the confirm button double-firing
     * — or a brand returning to the profile a week later having forgotten —
     * produces two collaborations for one piece of work, and the creator has to
     * guess which one to accept. A finished or declined one does not block a
     * fresh approach: brands and creators do work together again.
     */
    const existing = await Deal.findOne({
        brand: req.auth.sub,
        creator: b.creatorId,
        state: { $in: OPEN_DEAL_STATES },
    }).select('_id state title').lean();
    if (existing) {
        throw ApiError.conflict(
            `You already have a collaboration open with ${profile.displayName || 'this creator'}. `
            + 'Continue it rather than starting a second one.',
            { dealId: String(existing._id), state: existing.state },
        );
    }

    const deal = await Deal.create({
        brand: req.auth.sub,
        creator: b.creatorId,
        origin: 'invite',
        requestedBy: 'brand',
        campaign: b.campaignId || undefined,
        title: b.title,
        contentTypes: b.contentTypes,
        terms: {
            amount: b.amount,
            deliverables: b.deliverables,
            deadline: b.deadline ? new Date(b.deadline) : undefined,
            revisionsAllowed: b.revisionsAllowed,
        },
        ...(b.usageRights ? { usageRights: b.usageRights } : {}),
        ...(b.exclusivity ? { exclusivity: b.exclusivity } : {}),
        state: 'invitation',
        // Cleared rules §3 — an invitation is NOT the first negotiation offer.
        // Offers can only be posted once the receiving party accepts and the
        // deal reaches `negotiating`.
        offers: [],
        timeline: [{
            from: null, to: 'invitation', by: new Types.ObjectId(req.auth.sub),
            byRole: 'brand', at: new Date(),
            ...(b.message ? { note: b.message } : {}),
        }],
    });
    await notify({
        user: b.creatorId, type: 'deal.invited', title: 'New collaboration request',
        body: `You've been asked to work on "${b.title}".`, data: dealPayload(deal),
    }).catch(() => void 0);
    created(res, deal);
});
/**
 * Every collaboration this account is part of, each one saying who it is with.
 *
 * ── Why the counterparty is computed here ──────────────────────────────────
 *
 * A Deal stores `brand` and `creator` as bare ObjectIds, so this list used to
 * return two ids and a title and nothing that named the other side. Every
 * screen rendering it therefore had `deal.title` as the only human string on
 * the row — and a deal is titled by the brand that raised it, usually after
 * the creator ("Annu — Diwali reels"). So a creator opened their own
 * collaborations list and read their own name back as the heading of every
 * row, with the brand nowhere on the screen.
 *
 * That is a mapping problem, not a copy problem, and it is fixed at the
 * source: the server knows who is asking, so it answers with the party that
 * is NOT them. A screen cannot pick the wrong side of a relationship it is
 * never handed both sides of.
 */
export const listMyDeals = catchAsync(async (req, res) => {
    const role = req.auth.role;
    if (role !== 'creator' && role !== 'brand')
        throw ApiError.forbidden();
    const state = req.query.state;
    const deals = await listDealsForUser(req.auth.sub, role, state);
    if (!deals.length) return ok(res, []);

    /*
      Three queries for the whole page, not three per row. The profiles are
      fetched in one `$in` each and the campaigns in one more — a lookup per
      deal is how a list of twenty collaborations becomes sixty round trips.
    */
    const counterpartyIds = deals.map((d) => (role === 'creator' ? d.brand : d.creator)).filter(Boolean);
    const campaignIds = deals.map((d) => d.campaign).filter(Boolean);

    const Model = role === 'creator' ? BrandProfile : CreatorProfile;
    const fields = role === 'creator' ? BRAND_PARTY_FIELDS : CREATOR_PARTY_FIELDS;

    const [profiles, campaigns] = await Promise.all([
        Model.find({ user: { $in: counterpartyIds } }).select(fields).lean(),
        campaignIds.length
            ? Campaign.find({ _id: { $in: campaignIds } }).select('title status category').lean()
            : [],
    ]);

    const byUser = new Map(profiles.map((p) => [String(p.user), p]));
    const byCampaign = new Map(campaigns.map((c) => [String(c._id), c]));

    ok(res, deals.map((d) => ({
        ...d,
        counterparty: counterpartyView(d, role, byUser.get(String(role === 'creator' ? d.brand : d.creator))),
        campaignSummary: d.campaign ? byCampaign.get(String(d.campaign)) ?? null : null,
    })));
});
/**
 * Who the parties are, as the other side may see them.
 *
 * Allow-lists, not subtractions — the same discipline as the applicant review
 * queue. A field added to either profile tomorrow does not reach the counterpart
 * by default, which is the whole reason these are named lists.
 *
 * Deliberately absent from both: contact details (Policy 4.2 keeps the work on
 * the platform), and on the creator side `payoutMethod`, `pan` and `kyc`
 * (Policy 2.4). The parties are already in a collaboration together — that
 * entitles each to know who the other is, not to their bank details.
 */
const BRAND_PARTY_FIELDS = 'user companyName logo tagline industry location website verifications';
const CREATOR_PARTY_FIELDS = 'user displayName avatarUrl headline location categories languages';

/**
 * The other side of one collaboration, from the reader's point of view.
 *
 * `role` is the reader's role, so the counterparty is always the opposite one:
 * a creator is told about the brand, a brand about the creator. The shape is
 * the same either way — `role`, `name`, `avatar`, `subtitle` — so a list row
 * renders one party without branching on who is looking, which is where the
 * original bug lived.
 *
 * `name` is null rather than "Unknown" when the profile is gone. A deleted
 * account is a real state and the UI decides how to say so; inventing a name
 * here would put a made-up party on a real collaboration.
 */
function counterpartyView(deal, role, profile) {
    const other = role === 'creator' ? 'brand' : 'creator';
    const base = {
        role: other,
        user: String(role === 'creator' ? deal.brand : deal.creator),
        profileId: profile?._id ? String(profile._id) : null,
    };

    if (!profile) return { ...base, name: null, avatar: null, subtitle: null, verified: false };

    return other === 'brand'
        ? {
            ...base,
            name: profile.companyName ?? null,
            avatar: profile.logo ?? null,
            subtitle: [profile.industry, profile.location].filter(Boolean).join(' · ') || null,
            // Policy 13.2 — only the business check the platform actually ran.
            verified: Boolean(profile.verifications?.business),
        }
        : {
            ...base,
            name: profile.displayName ?? null,
            avatar: profile.avatarUrl ?? null,
            subtitle: profile.headline
                || [profile.location?.city, profile.location?.country].filter(Boolean).join(', ')
                || null,
            verified: false,
        };
}

export const getDeal = catchAsync(async (req, res) => {
    // Not lean: deals predating offers[] get their opening offer written on
    // first read, so it has a real _id the accept/reject endpoints can address.
    const deal = await Deal.findById(req.params.id);
    if (!deal)
        throw ApiError.notFound();
    const isParty = [deal.brand.toString(), deal.creator.toString()].includes(req.auth.sub);
    if (!isParty && req.auth.role !== 'admin')
        throw ApiError.forbidden();

    /**
     * The workspace has to name the brand and the creator, and this returned
     * neither — `brand` and `creator` were raw ObjectIds, so the collaboration
     * screen could show a title and two ids. Batched, not fetched per field:
     * three queries regardless of how the page is rendered.
     */
    const [brand, creator, campaign] = await Promise.all([
        BrandProfile.findOne({ user: deal.brand }).select(BRAND_PARTY_FIELDS).lean(),
        CreatorProfile.findOne({ user: deal.creator }).select(CREATOR_PARTY_FIELDS).lean(),
        deal.campaign
            ? Campaign.findById(deal.campaign).select('title status category images').lean()
            : null,
    ]);

    /**
     * `parties` says who both sides are; `counterparty` says which of them is
     * the other one, from the point of view of whoever is asking.
     *
     * Both, not one or the other. The workspace legitimately names both sides —
     * a collaboration has two — while every place that says "with …" needs the
     * side that is not the reader, and a screen that derives that itself is a
     * screen that can derive it backwards. It is null for an admin, who is
     * looking at someone else's collaboration and is not a party to it.
     */
    const viewerRole = deal.creator.toString() === req.auth.sub ? 'creator'
        : deal.brand.toString() === req.auth.sub ? 'brand'
            : null;

    ok(res, {
        ...deal.toObject(),
        parties: {
            /*
              `null` rather than an invented placeholder when a profile is
              missing. A deleted account is a real state, and "Unknown creator"
              is information the UI should decide how to show, not something
              this endpoint should make up.
            */
            brand: brand ?? null,
            creator: creator ?? null,
        },
        counterparty: viewerRole
            ? counterpartyView(deal, viewerRole, viewerRole === 'creator' ? brand : creator)
            : null,
        campaignSummary: campaign ?? null,
    });
});
/**
 * Real Cashfree Checkout session (feature: Frontend Cashfree Checkout).
 * Brand-only, deal must be 'accepted'. Returns paymentSessionId for the
 * Cashfree JS SDK; does not itself change the deal state — the frontend
 * calls the normal transition endpoint once Cashfree reports success.
 */
export const startPaymentSession = catchAsync(async (req, res) => {
    const result = await createPaymentSession(req.params.id, req.auth.sub);
    ok(res, result);
});
/** Generic transition endpoint — the state machine enforces legality. */
export const transitionSchema = z.object({
    to: z.enum(DEAL_STATES),
    note: z.string().optional(),
    disputeReason: z.string().optional(),
    payoutAccount: z.string().optional(),
});
export const transition = catchAsync(async (req, res) => {
    const b = req.body;
    const actor = req.auth.role === 'admin' ? 'admin' : req.auth.role;
    const deal = await transitionDeal({
        dealId: req.params.id,
        to: b.to,
        actor,
        actorId: req.auth.sub,
        note: b.note,
        disputeReason: b.disputeReason,
        payoutAccount: b.payoutAccount,
    });
    ok(res, deal);
});
/**
 * Creator submits one deliverable (transitions in_progress/revision → submitted).
 *
 * ── What a submission is now ───────────────────────────────────────────────
 *
 * It was a list of URLs and a note, which is what you send when there is nothing
 * to upload to. A submission now carries the work itself (uploaded files), where
 * it can be seen (links), the caption that will run with it, supporting files,
 * and a message — and it names WHICH agreed deliverable it is for.
 *
 * `.strict()`, and links and files are both optional individually but not
 * together: a submission with neither is an empty review request, and the brand's
 * clock starts on it either way.
 */
const submissionFileInput = z.object({
    url: z.string().url(),
    name: z.string().max(300).optional(),
    contentType: z.string().max(160).optional(),
    size: z.number().nonnegative().optional(),
});

export const submitWorkSchema = z.object({
    /** Which agreed deliverable. Optional — briefs without content items exist. */
    deliverableKey: z.string().max(200).optional(),
    urls: z.array(z.string().url()).max(10).default([]),
    files: z.array(submissionFileInput).max(20).default([]),
    supportingFiles: z.array(submissionFileInput).max(20).default([]),
    caption: z.string().max(4000).optional(),
    note: z.string().max(2000).optional(),
}).strict().refine(
    (b) => b.urls.length > 0 || b.files.length > 0,
    { message: 'Add the finished work — upload a file or add a link to it', path: ['urls'] },
);
export const submitWork = catchAsync(async (req, res) => {
    if (req.auth.role !== 'creator')
        throw ApiError.forbidden();
    const b = req.body;
    const deal = await Deal.findById(req.params.id);
    if (!deal)
        throw ApiError.notFound();
    if (deal.creator.toString() !== req.auth.sub)
        throw ApiError.forbidden();

    /**
     * Policy 15 — required advertising disclosure must be confirmed BEFORE the
     * deliverable can be submitted. Blocking here rather than warning, because
     * 15.5 makes non-disclosure a compliance failure the Platform must prevent,
     * not merely flag.
     */
    if (!deal.disclosure?.confirmedAt)
        throw new ApiError(422, 'DISCLOSURE_REQUIRED',
            'Confirm the advertising disclosure for this collaboration before submitting deliverables (Policy 15).');

    /**
     * Policy 11 — a post-deadline submission is still accepted; it is marked
     * late rather than blocked.
     *
     * Measured against the **effective** deadline, not the agreed one: the
     * agreed date plus any brand-caused delay that the brand accepted or an
     * admin verified. That is what makes "the creator is not penalised for a
     * verified brand-caused delay" true in the record rather than only in a
     * policy document — the marker that follows this submission around for the
     * rest of its life simply does not get set for days the creator did not
     * lose. An unverified claim changes nothing.
     */
    const now = new Date();
    const late = isLateAt(deal, now);

    /*
      Which deliverable this is for. The key is checked against the agreed list
      rather than trusted: a key that matches nothing would produce a submission
      that shows up nowhere, and the creator would believe they had delivered.
    */
    const agreed = agreedDeliverables(deal);
    let deliverable;
    if (b.deliverableKey) {
        const match = agreed.find((d) => d.key === b.deliverableKey);
        if (!match)
            throw ApiError.unprocessable('That deliverable is not part of the agreed brief');
        deliverable = {
            key: match.key, label: match.label,
            contentType: match.contentType, platform: match.platform,
        };
    } else if (agreed.length > 1) {
        // With one line there is nothing to choose. With several, an untagged
        // submission leaves the brand guessing what they are reviewing.
        throw ApiError.unprocessable('Say which deliverable this submission is for');
    } else if (agreed.length === 1) {
        deliverable = {
            key: agreed[0].key, label: agreed[0].label,
            contentType: agreed[0].contentType, platform: agreed[0].platform,
        };
    }

    /**
     * Appended, never merged into the previous submission.
     *
     * A resubmission is a new row with its own files, so the first version and
     * what the brand said about it both survive. Replacing files in place would
     * quietly rewrite the thing a revision request was about.
     */
    deal.workSubmissions.push({
        ...(deliverable ? { deliverable } : {}),
        urls: b.urls,
        files: [
            ...b.files.map((f) => toSubmissionFile(f, 'content')),
            ...b.supportingFiles.map((f) => toSubmissionFile(f, 'support')),
        ],
        caption: b.caption ?? '',
        note: b.note,
        submittedAt: now,
        reviewStatus: 'pending',
        late,
    });

    /**
     * This resubmission answers the open revision round — and does not reset
     * anything. `revisionCount` is written in one place only, the transition
     * into `revision`; uploading a new file is how a creator ANSWERS a round,
     * not a reason to forget it happened. A counter a resubmission could reset
     * would hand the brand unlimited free rounds.
     */
    /*
      The round this submission answers, taken from the revision row itself.

      Deliberately NOT `deal.revisionCount`: a test asserts that identifier never
      appears in this handler, because a submission path that can touch the
      counter is a submission path that can reset it — which would hand a brand
      unlimited free rounds. Reading it here would be harmless and the gate
      would still be right to refuse, so the round comes from the record that
      already carries it.
    */
    let answeredRound = null;
    if (deal.state === 'revision') {
        const added = deal.workSubmissions[deal.workSubmissions.length - 1];
        answeredRound = resolveOpenRevision(deal, added?._id)?.round ?? null;
    }

    // Policy 5.3 — the Brand's 7-day review window opens now. The scheduler
    // reads this deadline; nothing else needs to know the duration.
    deal.reviewDeadline = new Date(now.getTime() + REVIEW_WINDOW_DAYS * 24 * 3600 * 1000);
    deal.reviewRemindersSent = [];

    // Delivery is done from the creator's side, whether or not it was late, so
    // the overdue badge stops nagging someone who has already submitted.
    deal.delivery = deal.delivery ?? {};
    deal.delivery.status = 'delivered';

    await deal.save();

    // Read before the transition, which is what moves it to `submitted`.
    const wasRevision = deal.state === 'revision';

    const updated = await transitionDeal({
        dealId: deal.id, to: 'submitted', actor: 'creator', actorId: req.auth.sub,
        note: late ? 'Deliverables submitted (late)' : 'Deliverables submitted',
    });

    /*
      The creator's own confirmation.

      `afterTransition` tells the brand — that is the party who has to act. This
      is the other half: the creator has just handed over work and the only
      thing they can do next is wait, so the useful fact is that it arrived and
      how long the brand has.
    */
    await notifyEvent('deliverable_submitted_creator', {
        user: deal.creator,
        context: { dealTitle: deal.title, reviewDays: REVIEW_WINDOW_DAYS },
        data: dealPayload(updated),
    });

    /*
      A resubmission is not the same event as a first submission, and the brand
      reads it differently: it is the answer to a revision they asked for, and
      it carries the round number so they can tell which.
    */
    if (wasRevision) {
        await notifyEvent('revision_submitted_brand', {
            user: deal.brand,
            context: {
                dealTitle: deal.title,
                creatorName: 'The creator',
                round: answeredRound ?? 1,
            },
            data: dealPayload(updated),
        });
    }

    recordAsync({
        dealId: String(deal._id),
        campaignId: deal.campaign ? String(deal.campaign) : undefined,
        action: 'submission.sent',
        actorId: req.auth.sub,
        actorRole: 'creator',
        entity: {
            kind: 'submission',
            label: deal.workSubmissions?.at(-1)?.deliverable?.label ?? '',
        },
        summary: wasRevision ? `Revised work submitted (round ${answeredRound ?? 1})` : 'Work submitted',
        meta: { late, round: answeredRound ?? 0 },
    });

    ok(res, updated);
});

/**
 * The agreed deliverables and everything submitted against each.
 *
 * Read by both parties: the creator needs to know what is left to deliver and
 * what came back, and the brand needs the same list to review against. One
 * endpoint, because two derivations of "what is outstanding" is one of them
 * being wrong on somebody's screen.
 */
export const listDeliverables = catchAsync(async (req, res) => {
    const deal = await Deal.findById(req.params.id);
    if (!deal) throw ApiError.notFound('Collaboration not found');

    const isParty = [deal.brand.toString(), deal.creator.toString()].includes(req.auth.sub);
    if (!isParty && req.auth.role !== 'admin') throw ApiError.forbidden();

    const progress = deliverableProgress(deal);
    ok(res, {
        ...progress,
        allApproved: allDeliverablesApproved(deal),
        outstanding: outstandingDeliverables(deal),
        revisions: {
            ...revisionState(deal),
            history: revisionHistory(deal),
        },
        reviewDeadline: deal.reviewDeadline ?? null,
    });
});

/**
 * Move a collaboration into revision, recording who asked and why.
 *
 * Shared by the per-submission review below and the deal-level endpoint, so the
 * Policy 5.4 cap and the Policy 5.5 diversion cannot be enforced on one path and
 * not the other. It was nearly two paths: the obvious way to write the review
 * endpoint is to repeat the cap check, and the two copies then disagree the
 * first time either is changed.
 */
async function moveToRevision(deal, { actorId, note, submission }) {
    const check = canRequestRevision(deal);
    if (!check.allowed) {
        // Move to Resolution rather than refusing outright — the Brand still
        // needs a route forward, and 5.5 defines exactly what it is.
        deal.resolutionDeadline = new Date(Date.now() + RESOLUTION_AUTO_DAYS * 24 * 3600 * 1000);
        await deal.save();
        const moved = await transitionDeal({
            dealId: deal.id, to: 'resolution', actor: 'brand', actorId,
            /*
              The brand's reason is carried through rather than dropped. They
              wrote it to describe work they want done, and it is exactly the
              scope note the additional-terms offer needs — losing it means
              asking them to type it again, in a different box, a screen later.
            */
            note: note
                ? `All ${check.limit} agreed revision rounds used — moved to Resolution (Policy 5.5). Requested: ${note}`
                : `All ${check.limit} agreed revision rounds used — moved to Resolution (Policy 5.5)`,
        });
        return {
            deal: moved,
            revisionsExhausted: true,
            /*
              Not a revision, and not refused either. Further work after the
              included rounds is new scope: the creator can decline it and it has
              its own price (Policy 5.5 option B).
            */
            additionalWork: true,
            requested: note ?? '',
            message: `All ${check.limit} included revisions have been used. Further changes are `
                + 'additional work — offer the creator a fee for the extra rounds, or settle the collaboration.',
        };
    }

    /**
     * The counter is incremented by `transitionDeal`, not here — see the note on
     * the deal-level endpoint below.
     */
    /*
      The round is opened before the transition, so its number matches what
      `revisionCount` becomes — the transition is still the only thing that
      increments the counter.
    */
    recordRevisionRequest(deal, { reason: note, actorId, submission });
    await deal.save();

    const updated = await transitionDeal({
        dealId: deal.id, to: 'revision', actor: 'brand', actorId,
        note: note || `Revision ${check.used + 1} of ${check.limit} requested`,
    });
    return {
        deal: updated,
        round: check.used + 1,
        revisionsUsed: updated.revisionCount,
        revisionsAllowed: check.limit,
        revisionsRemaining: Math.max(0, check.limit - (updated.revisionCount ?? 0)),
    };
}

/**
 * The brand's decision on one submission.
 *
 * ── Nothing here approves content on its own ───────────────────────────────
 *
 * `approved` is written only by this handler, only for a brand, and only with a
 * submission id in the request — a deliberate act on a specific piece of work.
 * The Policy 5.3 sweep completes a collaboration whose review window has run
 * out and releases the money, as the policy requires, but it does NOT mark any
 * submission approved: nobody looked at it, and a record saying otherwise would
 * be a false one. The workspace says which of the two happened.
 *
 * ── Approving is not paying ────────────────────────────────────────────────
 *
 * This records the decision. Releasing the escrow is the separate, explicit
 * `completed` transition, and it is refused until every agreed deliverable has
 * an approval recorded here. Two steps because they are two decisions, and the
 * money one is irreversible.
 *
 * ── Feedback is required on a revision ─────────────────────────────────────
 *
 * A revision request without a reason gives the creator nothing to act on;
 * they resubmit a guess, and it costs one of the agreed rounds.
 */
export const reviewSubmissionSchema = z.object({
    decision: z.enum(['approved', 'revision']),
    feedback: z.string().max(2000).optional(),
}).strict().refine(
    (b) => b.decision !== 'revision' || Boolean(b.feedback?.trim()),
    { message: 'Say what needs to change', path: ['feedback'] },
);

export const reviewSubmission = catchAsync(async (req, res) => {
    const deal = await Deal.findById(req.params.id);
    if (!deal) throw ApiError.notFound('Collaboration not found');
    if (deal.brand.toString() !== req.auth.sub) throw ApiError.forbidden();

    const submission = deal.workSubmissions.id(req.params.submissionId);
    if (!submission) throw ApiError.notFound('Submission not found');

    if (submission.reviewStatus !== 'pending')
        throw ApiError.conflict('This submission has already been reviewed', {
            reviewStatus: submission.reviewStatus,
            decidedAt: submission.review?.at ?? null,
        });

    const { decision, feedback } = req.body;
    const at = new Date();

    /*
      The status and the decision record are written together, here and nowhere
      else. A status with no record cannot answer "when, and on what basis" —
      the question that matters when a release is disputed later.
    */
    submission.review = {
        decision,
        feedback: feedback?.trim() ?? '',
        at,
        by: new Types.ObjectId(req.auth.sub),
    };
    submission.reviewStatus = decision === 'approved' ? 'approved' : 'rejected';
    submission.reviewNote = feedback?.trim() ?? '';

    if (decision === 'revision') {
        await deal.save();
        const result = await moveToRevision(deal, {
            actorId: req.auth.sub, note: feedback?.trim(), submission,
        });
        await notify({
            user: deal.creator.toString(),
            type: 'deal.revision_requested',
            title: 'A revision was requested',
            body: `"${deal.title}" — ${feedback?.trim() || 'the brand asked for changes'}`,
            data: dealPayload(deal),
        }).catch(() => void 0);
        return ok(res, result);
    }

    await deal.save();

    const allApproved = allDeliverablesApproved(deal);
    await notify({
        user: deal.creator.toString(),
        type: 'deal.submission_approved',
        title: 'Your submission was approved',
        body: allApproved
            ? `"${deal.title}" — every deliverable is approved. Payment is released when the brand closes the collaboration.`
            : `"${deal.title}" — ${submission.deliverable?.label ?? 'your submission'} was approved.`,
        data: dealPayload(deal),
    }).catch(() => void 0);

    /*
      Approving the last deliverable is what makes the balance payable, and
      nothing told the brand so. They approved some work and the collaboration
      appeared to stop — the remaining half sat there unasked-for, which is the
      single most common way a 50/50 collaboration stalls.
    */
    if (allApproved) {
        const sched = deal.escrow?.schedule?.balance;
        if (sched?.amount > 0 && !sched.funded) {
            await notifyEvent('payment_required', {
                user: deal.brand,
                context: { dealTitle: deal.title, amount: sched.amount },
                data: dealPayload(deal),
                channels: ['in_app', 'email'],
            });
        }
    }

    recordAsync({
        dealId: String(deal._id),
        campaignId: deal.campaign ? String(deal.campaign) : undefined,
        action: 'submission.approved',
        actorId: req.auth.sub,
        actorRole: 'brand',
        entity: { kind: 'submission', label: submission.deliverable?.label ?? '' },
        summary: allApproved ? 'Every deliverable approved' : 'Submission approved',
    });

    ok(res, {
        deal,
        submission: submission.toObject(),
        allApproved,
        outstanding: outstandingDeliverables(deal),
    });
});

/**
 * Policy 5.4 — a revision request is only valid while agreed rounds remain.
 * Once they are exhausted the Collaboration moves to Resolution (Policy 5.5)
 * instead of silently accepting a third round.
 *
 * Kept as the collaboration-level route. The workspace reviews a specific
 * submission (above), which records the decision against it; this stays for
 * callers that have no submission in hand, and both run the same cap check.
 */
export const requestRevision = catchAsync(async (req, res) => {
    const deal = await Deal.findById(req.params.id);
    if (!deal) throw ApiError.notFound();
    if (deal.brand.toString() !== req.auth.sub) throw ApiError.forbidden();

    /**
     * The revision counter is incremented by `transitionDeal`, not here.
     *
     * Both used to do it: this handler added one and saved, then
     * `applyStateSideEffects` in deals.service.js added another on the
     * `→ revision` transition. Every revision request therefore consumed two
     * rounds, so a deal with three included revisions was pushed into
     * Resolution after the brand's *second* request — and the note told them
     * they had used "revision 2 of 3" while the stored count was 4.
     *
     * The state machine owns state changes; that is the rule this module states
     * everywhere else, and it is the half that has to stay.
     */
    ok(res, await moveToRevision(deal, { actorId: req.auth.sub, note: req.body?.note }));
});

/** Policy 15 — the Creator confirms the disclosure that will appear on the content. */
export const confirmDisclosureSchema = z.object({
    method: z.enum(['#ad', '#advertisement', '#sponsored', '#paidpartnership', '#collab', 'platform_tool']),
    placement: z.string().max(200).optional(),
    language: z.string().max(40).optional(),
});
export const confirmDisclosure = catchAsync(async (req, res) => {
    const deal = await Deal.findById(req.params.id);
    if (!deal) throw ApiError.notFound();
    if (deal.creator.toString() !== req.auth.sub) throw ApiError.forbidden();

    deal.disclosure = {
        method: req.body.method,
        placement: req.body.placement,
        language: req.body.language,
        confirmedAt: new Date(),
        confirmedBy: new Types.ObjectId(req.auth.sub),
    };
    await deal.save();
    ok(res, deal.disclosure);
});


/* ── Structured negotiation (scope §11, §12) ─────────────────────────────
 * Offers and counter-offers are versioned records in their own collection.
 * Both parties may hold a live offer at once; immutability, not turn-taking,
 * is what stops terms being silently revised. */

/**
 * A proposal, as one party sends it.
 *
 * Every field is a term of the work rather than a price with a covering note,
 * because a counter-proposal has to be able to say "the money is fine, the
 * usage rights are not" — and with an amount-only offer it could not. The
 * vocabulary is the campaign brief's, so a proposal that followed an
 * application and one sent to a creator found in discovery read the same.
 *
 * `.strict()`: a misspelled field used to be dropped silently, which on a
 * document that becomes binding is the worst possible failure.
 */
export const offerSchema = z.object({
    amount: z.number().min(0),
    deliverables: z.string().max(4000).default(''),

    /** Content type and quantity as rows, not a sentence. */
    contentItems: z.array(z.object({
        contentType: z.string().min(1).max(60),
        quantity: z.number().int().min(1).max(500).default(1),
        platform: z.string().max(40).optional(),
        notes: z.string().max(500).optional(),
    })).max(20).optional(),

    guidelines: z.object({
        dos: z.array(z.string().max(300)).max(20).optional(),
        donts: z.array(z.string().max(300)).max(20).optional(),
        hashtags: z.array(z.string().max(60)).max(20).optional(),
        mentions: z.array(z.string().max(60)).max(20).optional(),
        notes: z.string().max(2000).optional(),
    }).optional(),

    /** Timeline: when work starts, and when it is due. */
    startDate: z.string().optional(),
    deadline: z.string().optional(),

    /** Policy 8 — scope, and therefore negotiable. */
    usageRights: z.object({
        licenceType: z.enum(['default', 'extended', 'full_assignment']).optional(),
        durationMonths: z.number().int().min(1).max(120).optional(),
        paidAdvertising: z.boolean().optional(),
        whitelisting: z.boolean().optional(),
        modificationAllowed: z.boolean().optional(),
        notes: z.string().max(1000).optional(),
    }).optional(),
    exclusivity: z.string().max(500).optional(),
    otherTerms: z.string().max(2000).optional(),

    revisionsAllowed: z.number().min(0).max(10).optional(),

    // Optional, chosen by the proposer (§4).
    expiresAt: z.string().optional(),
    note: z.string().max(500).optional(),
}).strict();

function party(req) {
    if (req.auth.role !== 'brand' && req.auth.role !== 'creator')
        throw ApiError.forbidden('Only the brand or creator on a deal can negotiate');
    return req.auth.role;
}

export const createOffer = catchAsync(async (req, res) => {
    const offer = await postOffer({
        dealId: req.params.id,
        actorId: req.auth.sub,
        actorRole: party(req),
        terms: req.body,
    });
    created(res, offer);
});

/**
 * The negotiation on a collaboration: the thread and every proposal version.
 *
 * There was no way to read this. The panel read `deal.offers`, a field removed
 * when offers moved to their own collection, so it rendered an empty history
 * for every negotiation and could never find the accepted proposal it needed in
 * order to show the confirm step.
 *
 * A read does not open a thread — `create: false`. Looking at a collaboration
 * must not create state, and a deal that has not reached negotiation yet
 * correctly answers "no proposals".
 */
export const getNegotiation = catchAsync(async (req, res) => {
    const { deal, thread } = await threadForDeal(req.params.id);

    const isParty = [deal.brand.toString(), deal.creator.toString()].includes(req.auth.sub);
    if (!isParty && req.auth.role !== 'admin') throw ApiError.forbidden();

    if (!thread) return ok(res, { thread: null, offers: [] });

    // Newest first — the version a person needs to act on is the latest one.
    const offers = await Offer.find({ thread: thread._id }).sort({ seq: -1 });
    ok(res, { thread: thread.toJSON(), offers: offers.map((o) => o.toJSON()) });
});

export const acceptOfferHandler = catchAsync(async (req, res) => {
    const deal = await acceptOffer({
        dealId: req.params.id,
        offerId: req.params.offerId,
        actorId: req.auth.sub,
        actorRole: party(req),
    });
    ok(res, deal);
});

export const rejectOfferSchema = z.object({ note: z.string().max(500).optional() });
export const rejectOfferHandler = catchAsync(async (req, res) => {
    const deal = await rejectOffer({
        dealId: req.params.id,
        offerId: req.params.offerId,
        actorId: req.auth.sub,
        actorRole: party(req),
        note: req.body?.note,
    });
    ok(res, deal);
});

/**
 * Confirm terms (§5). Both parties confirm separately; the second confirmation
 * moves the deal to `terms_agreed` and locks the terms.
 */
export const confirmTermsHandler = catchAsync(async (req, res) => {
    // confirmTerms returns { deal, agreed } — `agreed` is true only on the
    // second confirmation, which is what moved the deal to terms_agreed. The
    // UI needs it to know whether to show "waiting on them" or "fund escrow".
    const { deal, agreed } = await confirmTerms({
        dealId: req.params.id,
        actorId: req.auth.sub,
        actorRole: party(req),
    });
    ok(res, { deal, agreed });
});

/** Reject the whole deal — only before terms are agreed (§7). */
export const rejectDealSchema = z.object({ note: z.string().max(500).optional() });
export const rejectDealHandler = catchAsync(async (req, res) => {
    const deal = await rejectDeal({
        dealId: req.params.id,
        actorId: req.auth.sub,
        actorRole: party(req),
        note: req.body?.note,
    });
    ok(res, deal);
});


/* ── Cancellation (Policy 7.1, 7.2, 28) ──────────────────────────────────
 * Policy 28: "Never make the user confirm a cancellation without showing the
 * applicable consequence first." So cancellation is two calls: a preview that
 * computes the exact money outcome for the current stage, and an execute that
 * performs it. The preview is a GET and changes nothing.
 */

/** What cancelling right now would cost. Read-only. */
export const previewCancellation = catchAsync(async (req, res) => {
    const deal = await Deal.findById(req.params.id).lean();
    if (!deal) throw ApiError.notFound('Collaboration not found');

    const role = req.auth.role;
    const isParty = [deal.brand.toString(), deal.creator.toString()].includes(req.auth.sub);
    if (!isParty && role !== 'admin') throw ApiError.forbidden();

    const check = canCancel(deal.state, role);
    if (!check.allowed) {
        return ok(res, {
            allowed: false,
            reason: check.reason,
            state: deal.state,
        });
    }

    const agreedValue = deal.escrow?.amount ?? deal.terms?.amount ?? 0;
    const funded = Boolean(deal.escrow?.funded);

    // Nothing is held yet, so there is nothing to settle.
    if (!funded) {
        return ok(res, {
            allowed: true,
            state: deal.state,
            escrowFunded: false,
            agreedValue,
            creatorReceives: 0,
            brandRefund: 0,
            commission: 0,
            summary: 'No payment has been made yet, so nothing will be charged or refunded.',
        });
    }

    const outcome = role === 'creator'
        ? creatorCancellationOutcome({ state: deal.state, agreedValue, commissionPct: deal.commission?.ratePct })
        : brandCancellationOutcome({ state: deal.state, agreedValue, commissionPct: deal.commission?.ratePct });

    // Plain-language summary per stage, so the consequence is understandable
    // rather than a table of numbers (Policy 28).
    const SUMMARY = {
        accepted: 'Work has not started, so the full amount is refunded to the Brand.',
        escrow_pending: 'Work has not started, so the full amount is refunded to the Brand.',
        in_progress: role === 'brand'
            ? 'Work has begun, so the Creator keeps 25% as a cancellation fee and 75% is refunded to you.'
            : 'You are cancelling work you have begun, so the Brand is refunded in full unless they accept partial deliverables.',
        submitted: 'The Creator has already delivered, so they receive the full fee and no refund is due.',
        revision: 'The Creator has already delivered, so they receive the full fee and no refund is due.',
    };

    ok(res, {
        allowed: true,
        state: deal.state,
        escrowFunded: true,
        agreedValue,
        creatorReceives: outcome.creatorNet,
        creatorGross: outcome.creatorGross,
        commission: outcome.commission,
        commissionPct: outcome.commissionPct,
        brandRefund: outcome.brandRefund,
        summary: SUMMARY[deal.state] ?? 'The outcome will follow the cancellation policy for this stage.',
        irreversible: true,
    });
});

export const cancelDealSchema = z.object({ reason: z.string().max(500).optional() });

/**
 * Execute the cancellation. The settlement is computed server-side from the
 * stage — the client cannot propose amounts, because Policy 7.1 fixes them.
 */
export const cancelDeal = catchAsync(async (req, res) => {
    const deal = await Deal.findById(req.params.id).lean();
    if (!deal) throw ApiError.notFound('Collaboration not found');

    const role = req.auth.role;
    const isParty = [deal.brand.toString(), deal.creator.toString()].includes(req.auth.sub);
    if (!isParty && role !== 'admin') throw ApiError.forbidden();

    const check = canCancel(deal.state, role);
    if (!check.allowed) throw ApiError.unprocessable(check.reason);

    const updated = await transitionDeal({
        dealId: req.params.id,
        to: 'cancelled',
        actor: role,
        actorId: req.auth.sub,
        note: req.body?.reason,
    });
    ok(res, updated);
});

/* ───────────────── Policy 5.5 option B — additional paid revisions ─────────── */

export const proposeAdditionalTermsSchema = z.object({
    amount: z.number().positive(),
    revisionsAdded: z.number().int().min(1).max(10),
    scopeNote: z.string().max(2000).optional(),
    deadline: z.string().optional(),
}).strict();

/**
 * The brand offers to pay for further revisions.
 *
 * A fourth revision is new scope, not an entitlement: this creates a proposal
 * the creator can refuse. Nothing about the deal changes until they accept AND
 * the money is in escrow.
 */
export const proposeAdditionalTerms = catchAsync(async (req, res) => {
    const deal = await additionalTerms.proposeAdditionalTerms({
        dealId: req.params.id,
        actorId: req.auth.sub,
        ...req.body,
    });
    ok(res, { deal, preview: additionalTerms.previewAdditionalTerms(deal) });
});

export const respondAdditionalTermsSchema = z.object({
    accept: z.boolean(),
    declineReason: z.string().max(1000).optional(),
}).strict();

/** The creator accepts or declines. Only they can. */
export const respondToAdditionalTerms = catchAsync(async (req, res) => {
    const deal = await additionalTerms.respondToAdditionalTerms({
        dealId: req.params.id,
        actorId: req.auth.sub,
        ...req.body,
    });
    ok(res, { deal, preview: additionalTerms.previewAdditionalTerms(deal) });
});

/** Checkout session for accepted additional terms. */
export const startAdditionalTermsPayment = catchAsync(async (req, res) => {
    ok(res, await additionalTerms.createAdditionalTermsPaymentSession(req.params.id, req.auth.sub));
});

/* ── Change Requests (locked terms) ────────────────────────────────────────
 *
 * The only way agreed terms may change. One party asks, the other answers, and
 * an accepted request appends an amendment rather than rewriting the agreement
 * — see modules/deals/changeRequest.service.js.
 */

/**
 * `.strict()` and a field allow-list. A change request is the one document in
 * this system that edits something already binding, so a misspelled field must
 * be refused loudly rather than dropped into a no-op the other party then
 * "accepts".
 */
export const changeRequestSchema = z.object({
    changes: z.object({
        amount: z.number().min(0).optional(),
        deliverables: z.string().max(4000).optional(),
        contentItems: z.array(z.object({
            contentType: z.string().min(1).max(60),
            quantity: z.number().int().min(1).max(500).default(1),
            platform: z.string().max(40).optional(),
            notes: z.string().max(500).optional(),
        })).max(20).optional(),
        guidelines: z.object({
            dos: z.array(z.string().max(300)).max(20).optional(),
            donts: z.array(z.string().max(300)).max(20).optional(),
            hashtags: z.array(z.string().max(60)).max(20).optional(),
            mentions: z.array(z.string().max(60)).max(20).optional(),
            notes: z.string().max(2000).optional(),
        }).optional(),
        startDate: z.string().optional(),
        deadline: z.string().optional(),
        usageRights: z.object({
            licenceType: z.enum(['default', 'extended', 'full_assignment']).optional(),
            durationMonths: z.number().int().min(1).max(120).optional(),
            paidAdvertising: z.boolean().optional(),
            whitelisting: z.boolean().optional(),
            modificationAllowed: z.boolean().optional(),
            notes: z.string().max(1000).optional(),
        }).optional(),
        exclusivity: z.string().max(500).optional(),
        otherTerms: z.string().max(2000).optional(),
        revisionsAllowed: z.number().int().min(0).max(20).optional(),
    }).strict(),
    /** Required: the other party is being asked to give something up. */
    reason: z.string().min(10).max(1000),

    /**
     * What kind of change this is — a revision is not one of the options.
     *
     * A revision is a change within the agreed scope and runs on the revision
     * rounds; this workflow is for work outside it. Naming the category is what
     * stops "can you also do a story" arriving as a revision request.
     */
    category: z.enum(CHANGE_CATEGORIES).optional(),

    /**
     * An additional fee for the additional work. Brand-only, and collected
     * separately from the original escrow (see the service).
     */
    fee: z.number().min(0).max(10_000_000).optional(),

    /** The request this one answers — a counter-offer, not a second ask. */
    supersedes: z.string().optional(),
}).strict();

export const proposeChangeRequest = catchAsync(async (req, res) => {
    const { changeRequest } = await changeRequest_propose({
        dealId: req.params.id,
        actorId: req.auth.sub,
        actorRole: party(req),
        changes: req.body.changes,
        reason: req.body.reason,
        category: req.body.category,
        fee: req.body.fee,
        supersedes: req.body.supersedes,
    });
    created(res, changeRequest);
});

/**
 * Checkout for an accepted change's additional fee.
 *
 * Separate from the collaboration's own escrow order: its own idempotency key,
 * its own transaction, its own record. Two additional reels agreed a week apart
 * are two payments, and "what did we pay for the second one" stays answerable.
 */
export const startChangeRequestPayment = catchAsync(async (req, res) => {
    ok(res, await createChangeRequestPaymentSession({
        dealId: req.params.id,
        requestId: req.params.requestId,
        actorId: req.auth.sub,
    }));
});

export const respondChangeRequestSchema = z.object({
    accept: z.boolean(),
    note: z.string().max(1000).optional(),
}).strict();

export const respondChangeRequest = catchAsync(async (req, res) => {
    const { deal, changeRequest, amendment } = await changeRequest_respond({
        dealId: req.params.id,
        requestId: req.params.requestId,
        actorId: req.auth.sub,
        actorRole: party(req),
        accept: req.body.accept,
        note: req.body.note,
    });
    ok(res, { deal, changeRequest, amendment });
});

export const withdrawChangeRequest = catchAsync(async (req, res) => {
    const { changeRequest } = await changeRequest_withdraw({
        dealId: req.params.id,
        requestId: req.params.requestId,
        actorId: req.auth.sub,
        actorRole: party(req),
    });
    ok(res, changeRequest);
});

/** The agreement, what applies now, and every change asked for along the way. */
export const getTermsHistory = catchAsync(async (req, res) => {
    const deal = await Deal.findById(req.params.id);
    if (!deal) throw ApiError.notFound('Collaboration not found');

    const isParty = [deal.brand.toString(), deal.creator.toString()].includes(req.auth.sub);
    if (!isParty && req.auth.role !== 'admin') throw ApiError.forbidden();

    ok(res, changeRequest_history(deal));
});

/* ── Payment records and state ─────────────────────────────────────────────
 *
 * The ledger for one collaboration. Both parties may read it: a creator waiting
 * to start needs to see whether the advance is pending, failed or verified, and
 * "ask the brand" is not an answer a platform should give.
 */
export const listDealPayments = catchAsync(async (req, res) => {
    const deal = await Deal.findById(req.params.id).select('brand creator').lean();
    if (!deal) throw ApiError.notFound('Collaboration not found');

    const isParty = [deal.brand.toString(), deal.creator.toString()].includes(req.auth.sub);
    if (!isParty && req.auth.role !== 'admin') throw ApiError.forbidden();

    ok(res, await paymentRecords(req.params.id));
});

/**
 * The brand opened checkout.
 *
 * Client-reported, and therefore trusted for nothing beyond showing both
 * parties that a payment is under way. It cannot verify anything — only the
 * signature-verified webhook writes `verified`.
 */
export const paymentInitiated = catchAsync(async (req, res) => {
    const txn = await markPaymentInitiated(req.params.id, req.auth.sub);
    ok(res, txn);
});
/* ══════════════════════════ the collaboration timeline ══════════════════════ */

/**
 * The seven milestones, the delivery status and every delay claim.
 *
 * One read for the whole panel. Split across three endpoints the workspace
 * would have to stitch a timeline together from three responses that arrived at
 * three different moments, and the first render would show a deadline beside a
 * status computed before the delay was applied.
 */
export const getTimeline = catchAsync(async (req, res) => {
    const deal = await Deal.findById(req.params.id);
    if (!deal) throw ApiError.notFound('Collaboration not found');

    const isParty = [String(deal.brand), String(deal.creator)].includes(req.auth.sub);
    if (!isParty && req.auth.role !== 'admin') throw ApiError.forbidden();

    ok(res, timelineView(deal));
});

export const delayClaimSchema = z.object({
    kind: z.enum(DELAY_KINDS),
    // Ten characters is not a quality bar, it is the difference between a claim
    // an admin can rule on and the word "delay".
    description: z.string().min(10).max(2000),
    from: z.string().min(4),
    to: z.string().min(4).optional(),
    evidence: z.array(z.string().url()).max(10).default([]),
});

/** Creator-only — see the note on `raiseDelayClaim`. */
export const reportDelay = catchAsync(async (req, res) => {
    const deal = await raiseDelayClaim({
        dealId: req.params.id,
        creatorId: req.auth.sub,
        ...req.body,
    });
    ok(res, timelineView(deal));
});

export const reviewDelaySchema = z.object({
    decision: z.enum(['accepted', 'disputed', 'rejected', 'upheld']),
    note: z.string().max(2000).optional(),
    /** Admin only — the claim may be cut down rather than taken whole. */
    days: z.number().int().min(0).max(365).optional(),
});

export const respondToDelay = catchAsync(async (req, res) => {
    const deal = await reviewDelayClaim({
        dealId: req.params.id,
        claimId: req.params.claimId,
        actorId: req.auth.sub,
        actorRole: req.auth.role,
        ...req.body,
    });
    ok(res, timelineView(deal));
});

/* ═════════════════════════ completion payment and payout ═══════════════════ */

/**
 * Total, advance paid, remaining — plus every payment attempt and the payout.
 *
 * One read for the whole panel. The five payment states and the payout states
 * come straight off the Transaction and Payout records; nothing is translated on
 * the way out, so what the brand sees is what the ledger says.
 */
export const getCompletion = catchAsync(async (req, res) => {
    const deal = await Deal.findById(req.params.id);
    if (!deal) throw ApiError.notFound('Collaboration not found');

    const isParty = [String(deal.brand), String(deal.creator)].includes(req.auth.sub);
    if (!isParty && req.auth.role !== 'admin') throw ApiError.forbidden();

    ok(res, await completionView(deal));
});

/**
 * The brand pays the remaining amount.
 *
 * Returns a Cashfree session and nothing else. Like the advance before it, this
 * marks the collaboration as precisely nothing — only the signature-verified
 * webhook moves money's state.
 */
export const startBalancePayment = catchAsync(async (req, res) => {
    ok(res, await createBalancePaymentSession(req.params.id, req.auth.sub));
});

/**
 * Try the payout again after a failure.
 *
 * Open to both parties: it is the creator's money, and a brand watching a
 * collaboration sit unfinished on a failed transfer has a legitimate reason to
 * nudge it. Neither can make it pay twice — a paid or in-flight payout is
 * refused, and a retry is a new attempt row rather than a rewrite of the old.
 */
export const retryPayout = catchAsync(async (req, res) => {
    const result = await retryCreatorPayout({ dealId: req.params.id, actorId: req.auth.sub });
    const deal = await Deal.findById(req.params.id);
    ok(res, await completionView(deal ?? result.deal));
});

/* ── Disputes and platform protection ───────────────────────────────────────
 *
 * The dispute machinery — the `disputed` state and the determination that
 * splits escrow — was already here. These handlers are the case file around it:
 * what the dispute is about, where it has got to, and what an adjudicator reads.
 */

export const raiseDisputeSchema = z.object({
    reason: z.enum(DISPUTE_REASONS),
    detail: z.string().max(5000).optional(),
    desiredOutcome: z.string().max(2000).optional(),
    exhibits: z.array(z.object({
        url: z.string().url(),
        name: z.string().max(200).optional(),
        kind: z.string().max(60).optional(),
        note: z.string().max(1000).optional(),
    })).max(10).optional(),
});

/** What this party can do about a dispute here, and what already exists. */
export const getDisputes = catchAsync(async (req, res) => {
    ok(res, await disputeView(req.params.id, req.auth.sub));
});

export const openDispute = catchAsync(async (req, res) => {
    const b = req.body;
    const dispute = await raiseDispute({
        dealId: req.params.id,
        actorId: req.auth.sub,
        actorRole: req.auth.role,
        reason: b.reason,
        detail: b.detail,
        desiredOutcome: b.desiredOutcome,
        exhibits: b.exhibits ?? [],
    });
    created(res, await disputeView(req.params.id, req.auth.sub));
    return dispute;
});

/**
 * The evidence bundle.
 *
 * Both parties may read it as well as an admin. It contains only what they
 * already have access to — their own thread, their own terms, their own
 * payments — assembled in one place, and a party who cannot see the case being
 * decided about them cannot answer it.
 */
export const getEvidence = catchAsync(async (req, res) => {
    const deal = await Deal.findById(req.params.id).select('brand creator').lean();
    if (!deal) throw ApiError.notFound('Collaboration not found');

    const me = req.auth.sub;
    const isParty = String(deal.brand) === me || String(deal.creator) === me;
    if (!isParty && req.auth.role !== 'admin') throw ApiError.forbidden('Not a party to this collaboration');

    ok(res, await evidenceBundle(req.params.id));
});

/**
 * Everything that has happened to this collaboration.
 *
 * Returns the recorded log plus `complete`, which says whether the log covers
 * the whole collaboration. A deal that started before the log existed has no
 * early rows, and the workspace falls back to merging the original four sources
 * rather than presenting a history that begins halfway through as though it
 * were the whole one.
 */
export const getActivity = catchAsync(async (req, res) => {
    const deal = await Deal.findById(req.params.id).select('brand creator').lean();
    if (!deal) throw ApiError.notFound('Collaboration not found');

    const me = req.auth.sub;
    const isParty = String(deal.brand) === me || String(deal.creator) === me;
    if (!isParty && req.auth.role !== 'admin') throw ApiError.forbidden('Not a party to this collaboration');

    ok(res, await activityFor(req.params.id));
});