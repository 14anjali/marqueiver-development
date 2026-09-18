import { Schema, model } from 'mongoose';
const socialSchema = new Schema({
    platform: { type: String, required: true },
    handle: { type: String, required: true },
    followers: { type: Number, default: 0 },
    engagementRate: { type: Number, default: 0 },
    verified: { type: Boolean, default: false },
    dataSource: { type: String, enum: ['self_reported', 'connected'], default: 'self_reported' },
}, { _id: false });
const portfolioItemSchema = new Schema({
    title: { type: String, default: '' },
    mediaUrl: { type: String, required: true },
    thumbnailUrl: { type: String },
    mediaType: { type: String, enum: ['image', 'video'], default: 'image' },
    platform: { type: String, default: '' },   // optional: which platform this piece is from
    metrics: {
        views: { type: Number },
        likes: { type: Number },
        comments: { type: Number },
    },
    addedAt: { type: Date, default: Date.now },
}, { _id: true });
const creatorSchema = new Schema({
    /**
     * Policy 3.3 — Creators may unpublish their profile from discovery.
     * Unpublished profiles are excluded from search but stay intact, and
     * existing Collaborations are unaffected.
     */
    isPublished: { type: Boolean, default: true, index: true },
    unpublishedAt: Date,

    /**
     * Profile picture. The cover comment below has referred to "the existing
     * avatar" since this model was written, but the field was never actually
     * added — creator avatars were rendered from initials everywhere. Onboarding
     * now collects one, so it needs somewhere to live.
     */
    avatarUrl: { type: String, default: '' },

    /** Cover/banner image, alongside the avatar. */
    coverUrl: { type: String, default: '' },

    /**
     * Policy 3.2 / 13.2 — self-reported figures must never be presented as
     * verified. Kept apart from `socialAccounts`, which are API-sourced and
     * therefore verified, so the two can never be conflated downstream.
     */
    selfReportedMetrics: {
        followers: Number,
        avgViews: Number,
        engagementRate: Number,
        note: String,
        declaredAt: Date,
    },
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true, index: true },
    displayName: { type: String, required: true, index: 'text' },
    headline: { type: String, default: '' },
    bio: { type: String, default: '' },
    categories: { type: [String], default: [], index: true },
    languages: { type: [String], default: [] },

    /**
     * The contact channel the user did *not* sign up with, collected during
     * onboarding.
     *
     * Deliberately stored here and not on `User.email` / `User.phone`. Those two
     * are identity fields with unique indexes and they are what login resolves an
     * account by — writing an unverified value into them would let someone
     * occupy a phone number or address they do not control, and block its real
     * owner from ever signing up with it.
     *
     * These are profile data. To turn one into a real sign-in method the user
     * verifies it through the existing OTP flow (`POST /auth/link`), which is
     * what promotes it onto the User record.
     */
    contactEmail: { type: String, default: '' },
    contactPhone: { type: String, default: '' },

    /**
     * Who the creator's audience is — declared by the creator, never measured.
     *
     * ── Why this is stored rather than derived ─────────────────────────────
     *
     * Brands filter discovery by audience, and nothing on the platform can
     * answer that question today: the Instagram integration's account insights
     * are reach and engagement metrics (`ACCOUNT_METRICS` in
     * instagram.service.js), not demographic breakdowns, and no other
     * integration returns them either. So the choice was to leave the audience
     * filter unimplemented or to let creators state it. This is the second, and
     * the vocabulary is copied from `Campaign.creatorRequirements.audience`
     * rather than invented, so a brand filtering discovery and a brand writing
     * a brief are choosing from the same words.
     *
     * Policy 3.2 / 13.2 governs how it is shown: a declared figure must never
     * be presented as verified. It sits apart from `socialAccounts` for exactly
     * the reason `selfReportedMetrics` does, and every surface that renders it
     * says who said it.
     */
    audience: {
        locations: { type: [String], default: [] },
        ageRanges: { type: [String], default: [] },
        genders: { type: [String], default: [] },
        interests: { type: [String], default: [] },
        /** Null until the creator fills it in — which is what "where available" means. */
        declaredAt: { type: Date, default: null },
    },
    gender: { type: String, enum: ['male', 'female', 'other'] },
    dob: Date,
    location: { city: String, country: { type: String, default: 'India' } },
    socialAccounts: { type: [socialSchema], default: [] },
    rateCard: {
        type: [{ contentType: String, price: Number, _id: false }],
        default: [],
    },
    collaborationTypes: { type: [String], default: ['paid'] },
    contentTypes: { type: [String], default: [] },
    availability: { type: Boolean, default: true, index: true },
    // Portfolio (feature #10) — creator-uploaded work samples, real data only.
    portfolio: { type: [portfolioItemSchema], default: [] },

    /**
     * An external portfolio, reel or media-kit URL.
     *
     * Separate from `portfolio` above, which holds work samples hosted by us.
     * Plenty of creators keep their real book on Behance, a Drive folder or
     * their own site, and before this there was nowhere to put that — so the
     * link ended up in the bio, where it is not clickable and not structured.
     */
    portfolioLink: { type: String, default: '' },
    // Withdrawal destination for wallet payouts (feature: Wallet + Cashfree
    // Payouts). Stored once, reused on every withdrawal request.
    payoutMethod: {
        type: { type: String, enum: ['bank', 'upi'] },
        accountHolderName: String,
        bankAccount: String,
        ifsc: String,
        vpa: String,
    },
    /**
     * What brands say about working with this creator.
     *
     * The mirror of `BrandProfile.trust`, and kept on the profile rather than
     * computed on read for the same reason: discovery sorts and filters on it,
     * and a query that had to aggregate every review to rank a page of creators
     * would be a collection scan per search.
     *
     * Recomputed from the reviews themselves whenever one is written, so it can
     * be rebuilt from scratch and can never drift into being its own source of
     * truth. `overall` is 0 until the first review — the scale starts at 1, so
     * zero reads as "unrated", and `reviewCount` is what says which it is.
     */
    rating: {
        overall: { type: Number, default: 0, index: true },
        contentQuality: { type: Number, default: 0 },
        communication: { type: Number, default: 0 },
        timeliness: { type: Number, default: 0 },
        professionalism: { type: Number, default: 0 },
        reviewCount: { type: Number, default: 0 },
    },

    creatorScore: { type: Number, default: 0 },
    responseTimeHrs: { type: Number, default: 24 },
    totalAudience: { type: Number, default: 0, index: true },
    avgEngagement: { type: Number, default: 0, index: true },
    minRate: { type: Number, default: 0, index: true },
}, { timestamps: true });
/** Recompute discovery rollups from embedded socials before every save. */
creatorSchema.pre('save', function (next) {
    const socials = this.socialAccounts ?? [];
    this.totalAudience = socials.reduce((s, a) => s + (a.followers || 0), 0);
    this.avgEngagement = socials.length
        ? Number((socials.reduce((s, a) => s + (a.engagementRate || 0), 0) / socials.length).toFixed(2))
        : 0;
    this.minRate = this.rateCard.length ? Math.min(...this.rateCard.map((r) => r.price)) : 0;
    next();
});
creatorSchema.index({ categories: 1, availability: 1, totalAudience: -1 });

/**
 * Discovery filters that are not covered by the rollup index above. Multikey
 * indexes on the array fields brands actually narrow by — without these,
 * filtering by language or audience location is a collection scan on every
 * search, and discovery is the one endpoint a brand hits repeatedly.
 */
creatorSchema.index({ languages: 1 });
creatorSchema.index({ 'audience.locations': 1 });
creatorSchema.index({ 'audience.interests': 1 });
export const CreatorProfile = model('CreatorProfile', creatorSchema);