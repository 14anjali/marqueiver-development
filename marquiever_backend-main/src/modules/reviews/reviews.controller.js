import { z } from 'zod';
import { catchAsync, ApiError } from '../../utils/apiError.js';
import { ok, created } from '../../utils/respond.js';
import {
    Deal, Review, BrandProfile, CreatorProfile,
} from '../../models/index.js';
import {
    REVIEW_CRITERIA, REVIEW_CRITERION_LABELS, LEGACY_BRAND_CRITERIA,
} from '../../models/Review.js';
import { notify } from '../notifications/notifications.service.js';
import { templates } from '../notifications/notification.templates.js';

/**
 * Two-way reviews, written once the collaboration has actually finished.
 *
 * ── When a review can be written ───────────────────────────────────────────
 *
 * Only on a `completed` deal, which since the completion work means: the brand
 * approved the deliverables, paid the balance, and the creator's payout was
 * confirmed by the provider. That is deliberately late. A review written while
 * the money is still in flight is a review of half the experience, and
 * "payment experience" in particular cannot be answered honestly before the
 * payment has happened.
 *
 * ── Why each side is asked different questions ─────────────────────────────
 *
 * The brand is rating work; the creator is rating a client. `REVIEW_CRITERIA`
 * on the model holds both sets, and the criteria belonging to the other
 * direction are refused rather than ignored — silently dropping a field is how
 * a form ends up submitting ratings nobody ever sees.
 *
 * ── The aggregates are derived, always ─────────────────────────────────────
 *
 * `CreatorProfile.rating` and `BrandProfile.trust` are recomputed from the
 * reviews on every write rather than incremented. An incremental average cannot
 * survive a review being hidden by a moderator, and this one can: hiding a
 * review and recomputing removes it from the score, which is the entire point
 * of moderation.
 */

/* ── validation ────────────────────────────────────────────────────────────── */

const score = z.number().min(1).max(5);

/**
 * One schema per direction.
 *
 * `.strict()` is what makes the refusal real: a brand sending
 * `paymentExperience` gets told the field does not belong on this review,
 * rather than having it quietly stripped.
 */
const breakdownFor = (direction) => z.object(
    Object.fromEntries(REVIEW_CRITERIA[direction].map((k) => [k, score.optional()])),
).strict();

export const createReviewSchema = z.object({
    rating: score,
    text: z.string().max(4000).optional(),
    /**
     * Validated loosely here and strictly in the handler, because which keys
     * are legal depends on who is asking — and the middleware runs before the
     * deal has been loaded, so the direction is not known yet.
     */
    breakdown: z.record(z.string(), score).optional(),
});

/* ── writing one ───────────────────────────────────────────────────────────── */

export const createReview = catchAsync(async (req, res) => {
    const deal = await Deal.findById(req.params.dealId);
    if (!deal) throw ApiError.notFound('Collaboration not found');

    const me = req.auth.sub;
    const isBrand = deal.brand.toString() === me;
    const isCreator = deal.creator.toString() === me;
    if (!isBrand && !isCreator) throw ApiError.forbidden('Not a party to this collaboration');

    if (deal.state !== 'completed') {
        throw ApiError.unprocessable(
            'A collaboration can be reviewed once it is complete — that is, once the work is '
            + 'approved, the final payment has been made and the creator has been paid.',
        );
    }

    const direction = isBrand ? 'brand_to_creator' : 'creator_to_brand';
    const target = isBrand ? deal.creator : deal.brand;

    const parsed = breakdownFor(direction).safeParse(req.body.breakdown ?? {});
    if (!parsed.success) {
        const allowed = REVIEW_CRITERIA[direction].map((k) => REVIEW_CRITERION_LABELS[k]).join(', ');
        throw ApiError.unprocessable(
            `Those ratings do not belong on this review. ${isBrand ? 'A brand' : 'A creator'} rates: ${allowed}.`,
        );
    }

    /*
      One review per author per deal, enforced by a unique index as well as by
      this check. The check is what produces a sentence the person can read; the
      index is what holds when two tabs submit at once.
    */
    const existing = await Review.findOne({ deal: deal._id, author: me }).lean();
    if (existing) throw ApiError.conflict('You have already reviewed this collaboration');

    let review;
    try {
        review = await Review.create({
            deal: deal._id,
            author: me,
            target,
            direction,
            rating: req.body.rating,
            text: req.body.text,
            breakdown: parsed.data,
        });
    } catch (err) {
        if (err?.code === 11000) throw ApiError.conflict('You have already reviewed this collaboration');
        throw err;
    }

    await recomputeFor(direction, target.toString());

    await notify({
        user: String(target),
        type: 'review.created',
        ...templates.newReview(review.rating),
        data: { dealId: String(deal._id), reviewId: String(review._id) },
    }).catch(() => void 0);

    created(res, review);
});

/* ── reading ───────────────────────────────────────────────────────────────── */

export const listForUser = catchAsync(async (req, res) => {
    const reviews = await Review.find({ target: req.params.userId, hidden: false })
        .sort({ createdAt: -1 }).limit(100).lean();
    ok(res, reviews);
});

/**
 * What this person can do about reviewing this collaboration.
 *
 * The panel needs three things before it can render: may I write one, which
 * questions am I asked, and has the other side written theirs. Working that out
 * in the browser would mean re-deriving "completed" and the direction rules
 * there, so it is answered once, here.
 *
 * The other party's review is returned in full. Reviews are public on a
 * profile, so there is nothing to hide — and a creator who can see their rating
 * on a stranger's profile but not on the deal it came from would reasonably
 * think something was being kept from them.
 */
export const getDealReviews = catchAsync(async (req, res) => {
    const deal = await Deal.findById(req.params.dealId).lean();
    if (!deal) throw ApiError.notFound('Collaboration not found');

    const me = req.auth.sub;
    const isBrand = String(deal.brand) === me;
    const isCreator = String(deal.creator) === me;
    if (!isBrand && !isCreator) throw ApiError.forbidden('Not a party to this collaboration');

    const direction = isBrand ? 'brand_to_creator' : 'creator_to_brand';
    const reviews = await Review.find({ deal: deal._id }).lean();

    const mine = reviews.find((r) => String(r.author) === me) ?? null;
    const theirs = reviews.find((r) => String(r.author) !== me && !r.hidden) ?? null;

    ok(res, {
        direction,
        /** The collaboration has to be finished before either side rates it. */
        eligible: deal.state === 'completed',
        state: deal.state,
        canWrite: deal.state === 'completed' && !mine,
        criteria: REVIEW_CRITERIA[direction].map((key) => ({
            key, label: REVIEW_CRITERION_LABELS[key],
        })),
        mine,
        theirs,
    });
});

/* ── aggregates ────────────────────────────────────────────────────────────── */

/** Mean of one criterion across the reviews that answered it. */
function mean(reviews, key) {
    const vals = reviews
        .map((r) => (key === 'rating' ? r.rating : r.breakdown?.[key]))
        .filter((v) => typeof v === 'number');
    return vals.length ? Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(1)) : 0;
}

function recomputeFor(direction, targetUserId) {
    return direction === 'creator_to_brand'
        ? recomputeBrandTrust(targetUserId)
        : recomputeCreatorRating(targetUserId);
}

/**
 * A brand's trust score, from the reviews creators left it.
 *
 * Both vocabularies are averaged in the same pass: the current criteria from
 * the reviews that carry them, the legacy three from the older reviews that
 * still do. A brand with only old reviews keeps the score it earned; a brand
 * with only new ones simply has zeroes where the retired criteria were, and
 * `reviewCount` is what tells the two apart.
 */
export async function recomputeBrandTrust(brandUserId) {
    const reviews = await Review.find({
        target: brandUserId, direction: 'creator_to_brand', hidden: false,
    }).lean();

    const keys = [...REVIEW_CRITERIA.creator_to_brand, ...LEGACY_BRAND_CRITERIA];
    const trust = Object.fromEntries(keys.map((k) => [`trust.${k}`, mean(reviews, k)]));

    await BrandProfile.updateOne({ user: brandUserId }, {
        ...trust,
        'trust.overall': mean(reviews, 'rating'),
        'trust.reviewCount': reviews.length,
    });
}

/** A creator's rating, from the reviews brands left them. */
export async function recomputeCreatorRating(creatorUserId) {
    const reviews = await Review.find({
        target: creatorUserId, direction: 'brand_to_creator', hidden: false,
    }).lean();

    const rating = Object.fromEntries(
        REVIEW_CRITERIA.brand_to_creator.map((k) => [`rating.${k}`, mean(reviews, k)]),
    );

    await CreatorProfile.updateOne({ user: creatorUserId }, {
        ...rating,
        'rating.overall': mean(reviews, 'rating'),
        'rating.reviewCount': reviews.length,
    });
}