import { Schema, model } from 'mongoose';

/**
 * Two-way reviews, written once a collaboration has actually finished.
 *
 * ── Why the two directions have different criteria ─────────────────────────
 *
 * A brand and a creator are not judging the same thing. The brand is judging
 * work: was the content good, did it arrive on time. The creator is judging a
 * client: was the brief clear, did the money turn up. Asking both parties the
 * same four questions produces an average that means nothing on either side —
 * "communication" is the only criterion they genuinely share.
 *
 * So `breakdown` holds the union of both sets and the controller validates per
 * direction. A brand cannot rate "payment experience" on a creator, because the
 * creator did not pay anyone.
 *
 * ── Why the old keys are still here ────────────────────────────────────────
 *
 * `paymentReliability`, `campaignExperience` and `repeatCollaboration` are the
 * original brand-facing criteria. Reviews written against them exist, and
 * `BrandProfile.trust` still carries their averages, so deleting them would
 * silently drop the ratings brands have already earned. They are readable and
 * aggregated as before; nothing new writes them.
 */

const reviewSchema = new Schema({
    deal: { type: Schema.Types.ObjectId, ref: 'Deal', required: true, index: true },
    author: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    target: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    direction: { type: String, enum: ['brand_to_creator', 'creator_to_brand'], required: true },

    /** Overall rating. The one figure both directions always carry. */
    rating: { type: Number, required: true, min: 1, max: 5 },

    /** The written review. */
    text: String,

    breakdown: {
        /* Shared by both directions. */
        communication: Number,
        professionalism: Number,

        /* Brand reviewing a creator — the work. */
        contentQuality: Number,
        timeliness: Number,

        /* Creator reviewing a brand — the client. */
        requirementClarity: Number,
        paymentExperience: Number,

        /* Legacy brand-facing criteria. Readable, never written by new reviews. */
        paymentReliability: Number,
        campaignExperience: Number,
        repeatCollaboration: Number,
    },

    hidden: { type: Boolean, default: false },
}, { timestamps: { createdAt: true, updatedAt: false } });

/** The criteria each side is asked for, in the order they are shown. */
export const REVIEW_CRITERIA = {
    brand_to_creator: ['contentQuality', 'communication', 'timeliness', 'professionalism'],
    creator_to_brand: ['communication', 'requirementClarity', 'paymentExperience', 'professionalism'],
};

/** Aggregated on a brand's profile but no longer collected. */
export const LEGACY_BRAND_CRITERIA = ['paymentReliability', 'campaignExperience', 'repeatCollaboration'];

export const REVIEW_CRITERION_LABELS = {
    contentQuality: 'Content quality',
    communication: 'Communication',
    timeliness: 'Timeliness',
    professionalism: 'Professionalism',
    requirementClarity: 'Requirement clarity',
    paymentExperience: 'Payment experience',
    paymentReliability: 'Payment reliability',
    campaignExperience: 'Campaign experience',
    repeatCollaboration: 'Repeat collaboration',
};

// one review per author per deal
reviewSchema.index({ deal: 1, author: 1 }, { unique: true });

export const Review = model('Review', reviewSchema);