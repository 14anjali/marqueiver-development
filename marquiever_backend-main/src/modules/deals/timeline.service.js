import { Types } from 'mongoose';
import { Deal } from '../../models/index.js';
import { ApiError } from '../../utils/apiError.js';
import { notify } from '../notifications/notifications.service.js';

/**
 * The collaboration timeline: milestones, deadlines and who caused a delay.
 *
 * ── What this file owns, and what it deliberately does not ──────────────────
 *
 * It owns three things:
 *
 *   1. turning a relative deadline ("14 days after we start") into a date, once,
 *      at the moment the collaboration actually starts;
 *   2. the *effective* deadline — the agreed date plus any verified
 *      brand-caused delay — and the delivery status derived from it;
 *   3. the brand-caused delay claim lifecycle.
 *
 * It does **not** own changing an agreed deadline. That already exists:
 * `changeRequest.service.js` gives propose → review → counter → accept → apply,
 * with a `timeline` category for exactly this, and it is the mechanism the
 * brief describes — "Change Approved → New Deadline Proposed → Other Party
 * Accepts → Updated Deadline Locked". Building a second agreement flow here
 * would mean two records of what the deadline is, and the one nobody looks at
 * would be the one that was true.
 *
 * So this file contributes the *guard* instead: `assertDeadlineChangeAllowed`,
 * which is what makes the change-request path the only way the date can move
 * once work has begun.
 *
 * ── Agreed date vs effective date ───────────────────────────────────────────
 *
 * `terms.deadline` is what the two sides signed. It is not rewritten by a delay
 * claim, ever. Verified brand-caused days accumulate in
 * `delivery.extensionDays` beside it, and the effective deadline is the sum.
 *
 * That split is the same one the money already uses — `terms.amount` is never
 * rewritten when extra scope tops up `escrow.amount` — and it is worth the
 * extra field for the same reason. Three weeks later the question is not "what
 * is the deadline" but "what did we agree, and what happened to it", and a
 * single mutated date cannot answer the second half.
 */

const DAY_MS = 24 * 3600 * 1000;

/** How late is late. Policy 11's existing grace, kept in one place. */
export const LATE_GRACE_HOURS = 24;

/** How far ahead "your deadline is approaching" fires. */
export const DEADLINE_WARNING_DAYS = [3, 1];

export const DELAY_KINDS = [
    'late_product', 'late_approval', 'late_feedback',
    'late_clarification', 'delayed_information', 'other',
];

/** Human wording for each kind, used in notifications and the timeline note. */
const DELAY_LABEL = {
    late_product: 'product or sample arrived late',
    late_approval: 'approval was late',
    late_feedback: 'feedback was late',
    late_clarification: 'a clarification was late',
    delayed_information: 'information was delayed',
    other: 'a brand-side delay',
};

/**
 * A claim only counts once somebody has taken responsibility for it.
 *
 * Two ways in, and both are a person accepting something rather than a timer
 * expiring: the brand `accepted` it, or an admin `upheld` it after a dispute.
 * This set is what "verified" means everywhere in this file.
 */
const VERIFIED = new Set(['accepted', 'upheld']);

const startOfDay = (d) => {
    const c = new Date(d);
    c.setHours(0, 0, 0, 0);
    return c;
};

/** Whole days between two instants, never negative. */
export function daysBetween(from, to) {
    if (!from || !to) return 0;
    const ms = startOfDay(to).getTime() - startOfDay(from).getTime();
    return Math.max(0, Math.round(ms / DAY_MS));
}

/* ───────────────────────── resolving a relative deadline ──────────────────── */

/**
 * Turn "N days after the collaboration starts" into a date.
 *
 * Called from the one place a collaboration can begin — the transition into
 * `in_progress`, which only the payment webhook reaches. Doing it here rather
 * than computing it on every read is what keeps the rest of the system simple:
 * after this runs, `terms.deadline` is an ordinary absolute date and reminders,
 * the late marker and change requests need to know nothing about modes.
 *
 * Idempotent on `deadlineResolvedAt`. The webhook retries.
 */
export function resolveDeadlineOnStart(deal, startedAt = new Date()) {
    deal.schedule = deal.schedule ?? {};

    if (!deal.schedule.collaborationStartedAt) deal.schedule.collaborationStartedAt = startedAt;
    if (!deal.schedule.lockedAt) deal.schedule.lockedAt = startedAt;

    const mode = deal.schedule.deadlineMode ?? 'fixed';
    const days = Number(deal.schedule.deadlineDaysAfterStart);

    if (mode === 'relative' && !deal.schedule.deadlineResolvedAt && Number.isFinite(days) && days > 0) {
        // End of that day, not the same clock time: a deadline of "14 days" that
        // expires at 09:14 because that is when the webhook happened to land is
        // a deadline nobody agreed to.
        const due = startOfDay(new Date(startedAt.getTime() + days * DAY_MS));
        due.setHours(23, 59, 59, 999);

        deal.terms.deadline = due;
        deal.schedule.deadlineResolvedAt = startedAt;
    }

    if (deal.delivery?.status === 'not_started' || !deal.delivery?.status) {
        deal.delivery = { ...(deal.delivery?.toObject?.() ?? deal.delivery ?? {}), status: 'on_track' };
    }

    return deal;
}

/* ──────────────────────────── the effective deadline ──────────────────────── */

/** Verified brand-caused days on this deal. Unverified claims count for nothing. */
export function verifiedDelayDays(deal) {
    return (deal.delays ?? [])
        .filter((d) => VERIFIED.has(d.status))
        .reduce((sum, d) => sum + (Number(d.days) || 0), 0);
}

/**
 * The date the creator is actually measured against.
 *
 * `null` when there is no deadline yet — a relative deadline before the
 * collaboration starts genuinely has no date, and returning "now" or the agreed
 * date would invent one.
 */
export function effectiveDeadline(deal) {
    const agreed = deal.terms?.deadline;
    if (!agreed) return null;
    const extra = Number(deal.delivery?.extensionDays) || 0;
    return extra > 0 ? new Date(new Date(agreed).getTime() + extra * DAY_MS) : new Date(agreed);
}

/**
 * Is this submission late?
 *
 * The one definition, used by the submission handler and by the overdue sweep,
 * so the marker on a submission and the badge on the workspace can never
 * disagree. Measured against the *effective* deadline, which is what makes
 * "the creator is not penalised for verified brand-caused delay" true in the
 * data rather than only in a policy document.
 */
export function isLateAt(deal, at = new Date()) {
    const due = effectiveDeadline(deal);
    if (!due) return false;
    return at.getTime() > due.getTime() + LATE_GRACE_HOURS * 3600 * 1000;
}

/**
 * Where delivery stands right now.
 *
 * Derived, never stored as the source of truth — `delivery.status` is a cache
 * the sweep writes so a list query can filter on it without recomputing.
 */
export function deliveryStatus(deal, at = new Date()) {
    if (['completed', 'cancelled', 'declined'].includes(deal.state)) return 'delivered';
    if ((deal.workSubmissions ?? []).length > 0 && deal.state !== 'in_progress') return 'delivered';
    if (deal.state !== 'in_progress') return 'not_started';

    const due = effectiveDeadline(deal);
    if (!due) return 'on_track';

    const ms = due.getTime() - at.getTime();
    if (ms < 0) return 'overdue';
    if (ms <= DEADLINE_WARNING_DAYS[0] * DAY_MS) return 'due_soon';
    return 'on_track';
}

/* ─────────────────────── the lock on the agreed deadline ──────────────────── */

/**
 * Refuse a one-sided deadline change once work has begun.
 *
 * This is the whole of "agreed deadlines cannot be changed unilaterally". It is
 * a guard rather than a permission check because the answer is the same for both
 * parties: after `schedule.lockedAt` neither side may move the date alone, and
 * the brand is not more entitled to than the creator.
 *
 * The escape hatch is named in the error, because a refusal that does not say
 * what to do instead is how a user concludes the feature is broken.
 */
export function assertDeadlineChangeAllowed(deal, { viaChangeRequest = false } = {}) {
    if (!deal.schedule?.lockedAt) return;
    if (viaChangeRequest) return;

    throw new ApiError(
        422,
        'DEADLINE_LOCKED',
        'The deadline was agreed when this collaboration started and cannot be changed by one side. '
        + 'Send a change request with a new date — it applies once the other party accepts.',
    );
}

/* ──────────────────────────── brand-caused delays ─────────────────────────── */

/**
 * The creator reports time lost to the brand.
 *
 * Raised by the creator only. A brand reporting its own delay is welcome to
 * accept a claim, but a "delay" a brand could file against a creator is just a
 * penalty with a friendlier name, and nothing in the brief asks for one.
 *
 * The claim is `pending` and worth zero days until somebody takes
 * responsibility for it. Nothing here touches the deadline.
 */
export async function raiseDelayClaim({ dealId, creatorId, kind, description, from, to, evidence = [] }) {
    const deal = await Deal.findById(dealId);
    if (!deal) throw ApiError.notFound('Collaboration not found');
    if (String(deal.creator) !== String(creatorId))
        throw ApiError.forbidden('Only the creator on this collaboration can report a delay');

    if (!DELAY_KINDS.includes(kind)) throw ApiError.unprocessable('Unknown delay type');
    if (!description || description.trim().length < 10)
        throw ApiError.unprocessable('Describe what was delayed — a claim nobody can evaluate cannot be verified');

    const start = new Date(from);
    if (Number.isNaN(start.getTime())) throw ApiError.unprocessable('Give the date the delay started');

    const end = to ? new Date(to) : new Date();
    if (end < start) throw ApiError.unprocessable('The delay cannot end before it started');

    // An open claim of the same kind is an update, not a second claim: two open
    // "feedback was late" rows would be counted twice the day both are accepted.
    if ((deal.delays ?? []).some((d) => d.kind === kind && d.status === 'pending'))
        throw ApiError.unprocessable('You already have an open report of that kind on this collaboration');

    deal.delays.push({
        kind,
        description: description.trim(),
        from: start,
        to: end,
        days: daysBetween(start, end),
        evidence,
        raisedBy: new Types.ObjectId(creatorId),
        raisedAt: new Date(),
        status: 'pending',
    });

    deal.timeline.push({
        from: deal.state, to: deal.state,
        by: new Types.ObjectId(creatorId), byRole: 'creator',
        note: `Delay reported — ${DELAY_LABEL[kind]}`,
        at: new Date(),
    });

    await deal.save();

    await notify({
        user: String(deal.brand),
        type: 'deal.delay_reported',
        title: `Delay reported on "${deal.title}"`,
        body: `The creator says ${DELAY_LABEL[kind]}. Confirm it or respond — until someone does, `
            + 'it does not affect the deadline.',
        data: { dealId: String(deal._id) },
    }).catch(() => void 0);

    return deal;
}

/**
 * The brand answers a claim, or an admin decides one.
 *
 * `accepted` by the brand and `verified` by an admin both add the days. They
 * are kept as separate statuses rather than collapsed into one because who
 * agreed matters later — a brand that accepted its own delay has a different
 * conversation in a dispute than one that was overruled.
 *
 * Days are applied exactly once, guarded by `appliedAt`. Without it, a brand
 * toggling accept → dispute → accept would extend the deadline every time.
 */
export async function reviewDelayClaim({ dealId, claimId, actorId, actorRole, decision, note, days }) {
    const deal = await Deal.findById(dealId);
    if (!deal) throw ApiError.notFound('Collaboration not found');

    const claim = deal.delays.id(claimId);
    if (!claim) throw ApiError.notFound('Delay report not found');

    const isBrand = String(deal.brand) === String(actorId);
    const isAdmin = actorRole === 'admin';
    if (!isBrand && !isAdmin)
        throw ApiError.forbidden('Only the brand on this collaboration, or an admin, can answer a delay report');

    // The brand answers a pending claim; an admin is the escalation and can
    // decide one the brand disputed.
    const allowed = isAdmin
        ? { accepted: 'upheld', upheld: 'upheld', rejected: 'rejected' }
        : { accepted: 'accepted', disputed: 'disputed' };
    const next = allowed[decision];
    if (!next)
        throw ApiError.unprocessable(
            isAdmin ? 'An admin can uphold or reject a delay report'
                : 'Accept the delay or dispute it — an admin decides a disputed report',
        );

    if (VERIFIED.has(claim.status) && claim.appliedAt)
        throw ApiError.unprocessable('That delay has already been applied to the deadline');

    claim.status = next;
    claim.respondedBy = new Types.ObjectId(actorId);
    claim.respondedAt = new Date();
    if (note) claim.responseNote = note;

    // An admin may cut the claim down rather than take it whole.
    if (isAdmin && Number.isFinite(Number(days))) claim.days = Math.max(0, Math.floor(Number(days)));

    if (VERIFIED.has(next) && !claim.appliedAt) {
        deal.delivery = deal.delivery ?? {};
        deal.delivery.extensionDays = (Number(deal.delivery.extensionDays) || 0) + (Number(claim.days) || 0);
        claim.appliedAt = new Date();

        // The deal may have gone overdue on time that was not the creator's.
        // Recompute rather than leave the badge where the sweep last put it.
        deal.delivery.status = deliveryStatus(deal);
        if (deal.delivery.status !== 'overdue') deal.delivery.overdueAt = undefined;
    }

    deal.timeline.push({
        from: deal.state, to: deal.state,
        by: new Types.ObjectId(actorId), byRole: isAdmin ? 'admin' : 'brand',
        note: VERIFIED.has(next)
            ? `Delay ${next} — ${claim.days} day${claim.days === 1 ? '' : 's'} added to the delivery window`
            : `Delay ${next}`,
        at: new Date(),
    });

    await deal.save();

    const due = effectiveDeadline(deal);
    await notify({
        user: String(deal.creator),
        type: 'deal.delay_reviewed',
        title: VERIFIED.has(next) ? 'Your delay report was accepted' : `Your delay report was ${next}`,
        body: VERIFIED.has(next)
            ? `${claim.days} day${claim.days === 1 ? '' : 's'} added to your delivery window on "${deal.title}"`
              + `${due ? `, now ${due.toDateString()}` : ''}.`
            : `The brand ${next} your delay report on "${deal.title}".`
              + (next === 'disputed' ? ' An admin will review it.' : ''),
        data: { dealId: String(deal._id), claimId: String(claim._id) },
    }).catch(() => void 0);

    return deal;
}

/* ─────────────────────────────── the read model ───────────────────────────── */

/**
 * The seven milestones, as the workspace shows them.
 *
 * Built here rather than in the component so the brand's view and the creator's
 * view are the same list in the same order, derived from the same record.
 * `date: null` is meaningful and is passed through — "not set yet" and "today"
 * are different answers and the UI renders them differently.
 */
export function timelineView(deal, at = new Date()) {
    const sch = deal.schedule ?? {};
    const due = effectiveDeadline(deal);
    const agreed = deal.terms?.deadline ? new Date(deal.terms.deadline) : null;
    const extension = Number(deal.delivery?.extensionDays) || 0;

    const reviewDays = sch.reviewWindowDays ?? null;
    const submittedAt = (deal.workSubmissions ?? []).at(-1)?.submittedAt ?? null;

    const milestones = [
        { key: 'campaign_start', label: 'Campaign start', date: sch.campaignStart ?? null },
        { key: 'application_deadline', label: 'Application deadline', date: sch.applicationDeadline ?? null },
        { key: 'selection_deadline', label: 'Selection deadline', date: sch.selectionDeadline ?? null },
        {
            key: 'collaboration_start',
            label: 'Collaboration start',
            date: sch.collaborationStartedAt ?? sch.collaborationStart ?? null,
            actual: Boolean(sch.collaborationStartedAt),
        },
        {
            key: 'deliverable_deadline',
            label: 'Deliverable deadline',
            date: due,
            agreed,
            extensionDays: extension,
            // Before the collaboration starts a relative deadline has no date.
            // Saying so is better than showing a number the creator would have
            // to work out for themselves.
            pending: !due && sch.deadlineMode === 'relative',
            relativeDays: sch.deadlineMode === 'relative' ? sch.deadlineDaysAfterStart ?? null : null,
        },
        {
            key: 'review_window',
            label: 'Brand review window',
            date: deal.reviewDeadline ?? null,
            windowDays: reviewDays,
            openedAt: submittedAt,
        },
        { key: 'final_completion', label: 'Final completion', date: sch.completedAt ?? null },
    ];

    return {
        milestones,
        deadlineMode: sch.deadlineMode ?? 'fixed',
        locked: Boolean(sch.lockedAt),
        lockedAt: sch.lockedAt ?? null,
        status: deliveryStatus(deal, at),
        overdueAt: deal.delivery?.overdueAt ?? null,
        extensionDays: extension,
        daysRemaining: due ? Math.ceil((due.getTime() - at.getTime()) / DAY_MS) : null,
        delays: (deal.delays ?? []).map((d) => ({
            id: String(d._id),
            kind: d.kind,
            label: DELAY_LABEL[d.kind],
            description: d.description,
            from: d.from,
            to: d.to,
            days: d.days,
            status: d.status,
            counted: VERIFIED.has(d.status),
            raisedAt: d.raisedAt,
            respondedAt: d.respondedAt ?? null,
            responseNote: d.responseNote ?? null,
        })),
    };
}