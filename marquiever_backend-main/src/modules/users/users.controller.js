import { z } from 'zod';
import { catchAsync, ApiError } from '../../utils/apiError.js';
import { ok } from '../../utils/respond.js';
import { User, CreatorProfile, BrandProfile, InstagramAccount, Deal, Transaction, Review } from '../../models/index.js';
import { fetchSocialStats } from '../../services/meta.service.js';
import { getUploadUrl } from '../../services/storage.service.js';
import { renderMediaKitPdf } from '../../services/mediakit.service.js';
import { connectedPlatforms, disconnectAllSocials } from '../../services/socialConnect.service.js';
import { readHistory, RANGES, DEFAULT_RANGE } from '../../services/socialHistory.service.js';
import { SNAPSHOT_PLATFORMS } from '../../models/SocialSnapshot.js';
import { brandVerificationLevel } from '../../services/verificationLevel.service.js';
import { isMetaReviewEmail } from '../../utils/metaReview.js';
import { PLATFORMS } from '../../../shared/types.js';
/** GET own profile (creator or brand). */
export const getMyProfile = catchAsync(async (req, res) => {
    const { sub, role } = req.auth;
    const profile = role === 'brand'
        ? await BrandProfile.findOne({ user: sub }).lean()
        : await CreatorProfile.findOne({ user: sub }).lean();
    if (!profile)
        throw ApiError.notFound('Profile not found');

    /*
      A brand's Policy 13.1 verification level, derived server-side.

      Computed here rather than in the browser because the Basic tier depends on
      `User.phoneVerified` / `emailVerified`, which are not on the profile — and
      because the public profile reports the same level, and two derivations of
      one policy rule would eventually disagree.
    */
    if (role === 'brand') {
        const user = await User.findById(sub).select('phoneVerified emailVerified').lean();
        return ok(res, { ...profile, verificationLevel: brandVerificationLevel(profile, user) });
    }

    ok(res, profile);
});
/** Creator onboarding (7 steps, proposal §5.1) — partial updates, resumable. */
export const updateCreatorSchema = z.object({
    displayName: z.string().optional(),
    avatarUrl: z.string().max(500).optional(),
    /**
     * Cover/banner image.
     *
     * `coverUrl` has been on the CreatorProfile model since it was written and
     * was missing from this schema, so `PATCH /me/creator` stripped it and
     * Mongoose's strict mode would have dropped it anyway. The only code that
     * ever touched the field was account deletion, clearing it. It was a field
     * nothing could write — added here so the banner in the profile editor can
     * actually save.
     */
    coverUrl: z.string().max(500).optional(),
    /** External portfolio / reel / media-kit URL. */
    portfolioLink: z.string().url().or(z.literal('')).optional(),
    headline: z.string().optional(),
    bio: z.string().optional(),
    categories: z.array(z.string().max(40)).max(15).optional(),
    contactEmail: z.string().email().or(z.literal('')).optional(),
    contactPhone: z.string().max(20).optional(),
    languages: z.array(z.string()).optional(),
    gender: z.enum(['male', 'female', 'other']).optional(),
    dob: z.string().optional(),
    location: z.object({ city: z.string().optional(), country: z.string().optional() }).optional(),
    rateCard: z.array(z.object({ contentType: z.string(), price: z.number() })).optional(),
    collaborationTypes: z.array(z.enum(['paid', 'barter'])).optional(),
    contentTypes: z.array(z.string()).optional(),
    availability: z.boolean().optional(),
    /**
     * Creator-declared audience (see CreatorProfile.audience). Same vocabulary
     * as `Campaign.creatorRequirements.audience`, so brands filter by the words
     * they brief in. `declaredAt` is not accepted from the client — the server
     * stamps it, because "when was this last stated" is a fact about the write,
     * not a value the writer gets to choose.
     */
    audience: z.object({
        locations: z.array(z.string().max(80)).max(20).optional(),
        ageRanges: z.array(z.string().max(20)).max(10).optional(),
        genders: z.array(z.string().max(20)).max(5).optional(),
        interests: z.array(z.string().max(60)).max(20).optional(),
    }).optional(),
});
export const updateCreatorProfile = catchAsync(async (req, res) => {
    if (req.auth.role !== 'creator')
        throw ApiError.forbidden();
    const body = req.body;
    const profile = await CreatorProfile.findOne({ user: req.auth.sub });
    if (!profile)
        throw ApiError.notFound();
    Object.assign(
        profile,
        body,
        body.dob ? { dob: new Date(body.dob) } : {},
        // Server-stamped, and only when the creator actually sent an audience —
        // otherwise every unrelated profile save would restate the declaration.
        body.audience ? { audience: { ...body.audience, declaredAt: new Date() } } : {},
    );
    await profile.save(); // pre-save recomputes rollups

    /**
     * Advance the onboarding stage as soon as the profile step is genuinely
     * satisfied, so a refresh resumes at "connect a social account" rather than
     * sending the user back through a form they have already filled in.
     * Never moves backwards, and never past a completed onboarding.
     */
    if ((profile.categories?.length ?? 0) >= MIN_CATEGORIES && profile.bio) {
        await User.updateOne(
            { _id: req.auth.sub, onboardingComplete: { $ne: true } },
            { onboardingStage: 'profile_completed' },
        );
    }

    ok(res, profile);
});
/** Brand onboarding (4 steps, proposal §5.2). */
export const updateBrandSchema = z.object({
    companyName: z.string().optional(),
    industry: z.string().optional(),
    companySize: z.string().optional(),
    foundedYear: z.number().optional(),
    about: z.string().optional(),
    website: z.string().optional(),
    logo: z.string().optional(),
    contactPerson: z.string().optional(),
    // `.or(z.literal(''))` so a brand can clear the field. Without it the only
    // way to remove a contact email is to leave a wrong one in place — the same
    // defect the creator schema had.
    contactEmail: z.string().email().or(z.literal('')).optional(),
    contactPhone: z.string().optional(),
    location: z.object({ city: z.string().optional(), country: z.string().optional() }).optional(),
    teamMembers: z.array(z.object({ name: z.string(), role: z.string() })).optional(),

    /* ── Brand Identity ──────────────────────────────────────────────────── */
    coverUrl: z.string().max(500).optional(),
    tagline: z.string().max(160).optional(),

    /* ── Business Information ────────────────────────────────────────────── */
    categories: z.array(z.string().max(40)).max(15).optional(),
    businessType: z.string().max(80).optional(),
    // Checksum-free format check: 2 digits (state), 10-char PAN, 1 entity
    // digit, 'Z', 1 checksum char. Rejects obvious nonsense without pretending
    // to validate the checksum, which is the GST portal's job.
    gstin: z.string().regex(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]Z[0-9A-Z]$/, 'That is not a valid GSTIN')
        .or(z.literal('')).optional(),
    billing: z.object({
        legalName: z.string().max(160).optional(),
        addressLine1: z.string().max(200).optional(),
        addressLine2: z.string().max(200).optional(),
        city: z.string().max(80).optional(),
        state: z.string().max(80).optional(),
        postalCode: z.string().max(16).optional(),
        country: z.string().max(80).optional(),
    }).optional(),

    /* ── Campaign Preferences (descriptive only) ─────────────────────────── */
    campaignPreferences: z.object({
        creatorCategories: z.array(z.string().max(40)).max(20).optional(),
        contentTypes: z.array(z.string().max(40)).max(20).optional(),
        collaborationTypes: z.array(z.enum(['paid', 'barter'])).optional(),
        targetAudience: z.string().max(500).optional(),
    }).optional(),
});
export const updateBrandProfile = catchAsync(async (req, res) => {
    if (req.auth.role !== 'brand')
        throw ApiError.forbidden();
    const profile = await BrandProfile.findOneAndUpdate({ user: req.auth.sub }, req.body, { new: true });
    if (!profile)
        throw ApiError.notFound();
    ok(res, profile);
});
/** Connect a social handle → fetches stats (mock/Meta) and embeds it. */
export const connectSocialSchema = z.object({
    platform: z.enum(PLATFORMS),
    handle: z.string().min(1),
});
export const connectSocial = catchAsync(async (req, res) => {
    const { platform, handle } = req.body;
    const stats = await fetchSocialStats(platform, handle);
    const model = req.auth.role === 'brand' ? BrandProfile : CreatorProfile;
    const profile = await model.findOne({ user: req.auth.sub });
    if (!profile)
        throw ApiError.notFound();
    const idx = profile.socialAccounts.findIndex((s) => s.platform === platform);
    if (idx >= 0)
        profile.socialAccounts[idx] = stats;
    else
        profile.socialAccounts.push(stats);
    await profile.save();
    ok(res, profile);
});
// AI profile analysis removed — scope §1/§20 take AI integration out of scope.
/** Mark onboarding complete. */
/**
 * Finish onboarding.
 *
 * A creator must have connected **at least one** social account — Instagram,
 * Facebook or YouTube. This previously demanded Instagram specifically, which
 * made the other two integrations decorative: a creator with a large YouTube
 * channel and no Instagram could not finish at all.
 *
 * The profile must also be complete (3+ categories), because the completion
 * button is not the only way to reach this endpoint and the rule has to hold
 * wherever it is called from.
 */
export const completeOnboarding = catchAsync(async (req, res) => {
    if (req.auth.role === 'creator') {
        const profile = await CreatorProfile.findOne({ user: req.auth.sub })
            .select('categories').lean();

        if ((profile?.categories?.length ?? 0) < MIN_CATEGORIES) {
            throw new ApiError(422, 'PROFILE_INCOMPLETE',
                `Select at least ${MIN_CATEGORIES} categories to finish setting up your profile.`,
                { minCategories: MIN_CATEGORIES, selected: profile?.categories?.length ?? 0 });
        }

        const connected = await connectedPlatforms(req.auth.sub);
        if (!connected.length) {
            throw new ApiError(422, 'SOCIAL_CONNECTION_REQUIRED',
                'Connect at least one social account — Instagram, Facebook or YouTube — to finish onboarding.',
                { platforms: ['instagram', 'facebook', 'youtube'] });
        }
    }

    await User.updateOne(
        { _id: req.auth.sub },
        { onboardingComplete: true, onboardingStage: 'onboarding_completed' },
    );
    ok(res, { onboardingComplete: true, onboardingStage: 'onboarding_completed' });
});

/** Policy-independent product rule: a creator picks at least three niches. */
export const MIN_CATEGORIES = 3;

/**
 * Everything the onboarding screens need, in one call.
 *
 * The frontend used to reconstruct this from three separate requests and its own
 * assumptions, which is how a user who had already given their name at signup
 * got asked for it again. The server owns the answer to "what is still missing",
 * so a refresh or a re-login resumes at the right step.
 */
export const getOnboardingState = catchAsync(async (req, res) => {
    const user = await User.findById(req.auth.sub)
        .select('role email phone emailVerified phoneVerified authProviders '
              + 'onboardingComplete onboardingStage onboardingStep')
        .lean();
    if (!user) throw ApiError.unauthorized();

    const profile = user.role === 'brand'
        ? await BrandProfile.findOne({ user: req.auth.sub }).lean()
        : await CreatorProfile.findOne({ user: req.auth.sub }).lean();

    const connected = user.role === 'creator' ? await connectedPlatforms(req.auth.sub) : [];

    const categories = profile?.categories ?? [];
    const profileDone = user.role === 'brand'
        ? Boolean(profile?.companyName)
        : Boolean(profile?.bio) && categories.length >= MIN_CATEGORIES;

    /**
     * An account that finished onboarding under the old rules is finished. The
     * new stage field did not exist when they signed up, and re-deriving their
     * status from today's requirements would drag completed users back through
     * a flow they have no reason to see.
     */
    const stage = user.onboardingComplete
        ? 'onboarding_completed'
        : profileDone ? 'profile_completed' : 'basic_details_completed';

    ok(res, {
        role: user.role,
        stage,
        onboardingComplete: Boolean(user.onboardingComplete),

        // What signup already captured — the screens read these instead of
        // asking for them a second time.
        known: {
            displayName: profile?.displayName ?? profile?.companyName ?? '',
            city: profile?.location?.city ?? '',
            email: user.email ?? null,
            phone: user.phone ?? null,
            emailVerified: Boolean(user.emailVerified),
            phoneVerified: Boolean(user.phoneVerified),
            signedUpWith: user.authProviders ?? [],
            avatarUrl: profile?.avatarUrl ?? '',
            bio: profile?.bio ?? '',
            website: profile?.website ?? '',
            categories,
        },

        // Which contact detail is still worth asking for. Whichever channel
        // signup verified is already on the account and is never re-requested.
        needs: {
            email: !user.email,
            /**
             * ── Meta App Review skips the mobile number ────────────────────
             *
             * Creator onboarding asks for whichever channel signup did not
             * verify, and asks for it *verified* — so an email signup must add a
             * mobile and confirm a WhatsApp OTP before step 1 will pass. A Meta
             * reviewer has no number we can send that to, so the account cannot
             * be finished and the integrations cannot be tested. That is the
             * whole reason this exemption exists.
             *
             * It is decided here, server-side, from `user.email` as stored in the
             * database — not from anything the client sends. The frontend needs
             * no change at all: `asking` is computed from this `needs`, so a
             * false here makes the contact step pass without a second code path
             * that could drift from the real rule.
             *
             * What this does NOT do:
             *
             *  - It does not mark the phone verified. `known.phoneVerified` stays
             *    false, because it is false, and the identity badge and the
             *    "verified" discovery filter both read the real fields. Faking a
             *    verification would be the one thing worse than skipping it.
             *  - It does not touch `needs.social`. A connected Instagram or
             *    Facebook account is precisely what Meta is reviewing, so the
             *    reviewer is expected to connect one.
             */
            phone: !user.phone && !isMetaReviewEmail(user.email),
            categories: Math.max(0, MIN_CATEGORIES - categories.length),
            social: user.role === 'creator' && connected.length === 0,
        },

        minCategories: MIN_CATEGORIES,
        connected,
    });
});

/** FR-3.3 — presigned URL for brand logo upload (reuses storage service). */
export const getUploadUrlSchema = z.object({
    fileName: z.string().min(1),
    contentType: z.string().default('image/png'),
    // Which feature this upload is for — determines the storage folder.
    // Previously this endpoint was hard-restricted to brands only (for the
    // logo use case), which silently broke it for creator Portfolio uploads
    // (PortfolioPage.jsx calls this same endpoint) — fixed to be role-agnostic.
    purpose: z.enum(['brand-logo', 'portfolio', 'verification', 'avatar', 'banner', 'campaign', 'application', 'message', 'deliverable']).default('portfolio'),
});

export const getLogoUploadUrl = catchAsync(async (req, res) => {
    const { fileName, contentType, purpose } = req.body;

    if (!fileName || !contentType) {
        throw ApiError.badRequest('File name and content type are required');
    }

    if (purpose === 'brand-logo' && req.auth.role !== 'brand') {
        throw ApiError.forbidden('Only brands upload a company logo');
    }

    const allowedPurposes = [
        'brand-logo',
        'verification',
        'avatar',
        'banner',
        'campaign',
        'application',
        'deliverable',
        'message',
        'portfolio',
    ];

    if (purpose && !allowedPurposes.includes(purpose)) {
        throw ApiError.badRequest('Invalid upload purpose');
    }

    // Validate file type before creating upload details.
    const allowedTypes = [
        'image/jpeg',
        'image/png',
        'image/webp',
        'image/gif',
        'application/pdf',
        'video/mp4',
        'video/webm',
    ];

    if (!allowedTypes.includes(contentType)) {
        throw ApiError.badRequest('This file type is not supported');
    }

    const folder = purpose === 'brand-logo' ? 'brand-logos'
        : purpose === 'verification' ? 'verification-docs'
        : purpose === 'avatar' ? 'avatars'
        : purpose === 'banner' ? 'banners'
        : purpose === 'campaign' ? 'campaign-assets'
        : purpose === 'application' ? 'applications'
        : purpose === 'deliverable' ? 'deliverables'
        : purpose === 'message' ? 'messages'
        : 'portfolio';

    // Avoid using an unsanitized filename in the storage key.
    const safeFileName = fileName
        .split(/[\\/]/)
        .pop()
        .replace(/[^a-zA-Z0-9._-]/g, '_')
        .slice(0, 150);

    const key = `${folder}/${req.auth.sub}/${Date.now()}-${safeFileName}`;

    const urls = await getUploadUrl(key, contentType);

    ok(res, urls);
});


/**
 * Save/resume onboarding (feature #4). The frontend calls this after each
 * onboarding step with a free-form step key; on next load it reads this back
 * (via GET /auth/me, which already returns the user) to resume instead of
 * restarting from step 1. Additive — does not touch onboardingComplete.
 */
export const saveOnboardingStepSchema = z.object({ step: z.string().min(1).max(64) });
export const saveOnboardingStep = catchAsync(async (req, res) => {
    await User.updateOne({ _id: req.auth.sub }, { onboardingStep: req.body.step });
    ok(res, { onboardingStep: req.body.step });
});

/* ── Portfolio (feature #10) ──────────────────────────────────────────────
 * Creator-uploaded work samples. Real data only — items are added by the
 * creator (via a storage upload, reusing getUploadUrl) and stored on their
 * own CreatorProfile document. No fabricated view/like counts: metrics are
 * optional and only shown if the creator supplies them. */
export const addPortfolioItemSchema = z.object({
    title: z.string().max(120).optional(),
    mediaUrl: z.string().min(1),
    thumbnailUrl: z.string().optional(),
    mediaType: z.enum(['image', 'video']).default('image'),
    platform: z.string().optional(),
    metrics: z.object({
        views: z.number().optional(),
        likes: z.number().optional(),
        comments: z.number().optional(),
    }).optional(),
});
export const addPortfolioItem = catchAsync(async (req, res) => {
    if (req.auth.role !== 'creator') throw ApiError.forbidden('Only creators have a portfolio');
    const profile = await CreatorProfile.findOne({ user: req.auth.sub });
    if (!profile) throw ApiError.notFound();
    profile.portfolio.unshift(req.body);
    await profile.save();
    ok(res, profile.portfolio);
});

export const deletePortfolioItem = catchAsync(async (req, res) => {
    if (req.auth.role !== 'creator') throw ApiError.forbidden();
    const profile = await CreatorProfile.findOne({ user: req.auth.sub });
    if (!profile) throw ApiError.notFound();
    profile.portfolio = profile.portfolio.filter((p) => p._id.toString() !== req.params.itemId);
    await profile.save();
    ok(res, profile.portfolio);
});

/**
 * Analytics (feature #9). Built entirely from data already stored on the
 * creator's own documents — current social snapshot, deal history, earnings.
 * This endpoint stays current-state plus real deal/earnings history, grouped by
 * calendar month from actual document timestamps.
 *
 * The limitation this comment used to describe — no daily social snapshot, so
 * no follower-growth chart without fabricating one — is now addressed, but not
 * here: `SocialSnapshot` records one reading per platform per day from the
 * sync, and `getSocialHistory` below serves it. The distinction is kept on
 * purpose. This payload is the creator's *current* standing; growth is a
 * separate read with its own coverage information, because a growth series
 * that began three weeks ago has to be able to say so.
 */
export const getAnalytics = catchAsync(async (req, res) => {
    if (req.auth.role !== 'creator') throw ApiError.forbidden('Analytics is currently creator-facing');
    const userId = req.auth.sub;
    const profile = await CreatorProfile.findOne({ user: userId }).lean();
    if (!profile) throw ApiError.notFound();

    const [dealsByMonth, earningsByMonth, reviewAgg] = await Promise.all([
        Deal.aggregate([
            { $match: { creator: profile.user } },
            { $group: { _id: { y: { $year: '$createdAt' }, m: { $month: '$createdAt' } }, count: { $sum: 1 } } },
            { $sort: { '_id.y': 1, '_id.m': 1 } },
        ]),
        Transaction.aggregate([
            { $match: { toUser: profile.user, type: 'escrow_release', status: 'success' } },
            { $group: { _id: { y: { $year: '$createdAt' }, m: { $month: '$createdAt' } }, total: { $sum: '$amount' } } },
            { $sort: { '_id.y': 1, '_id.m': 1 } },
        ]),
        Review.aggregate([
            { $match: { target: profile.user, hidden: false } },
            { $group: { _id: null, avg: { $avg: '$rating' }, count: { $sum: 1 } } },
        ]),
    ]);

    ok(res, {
        // Current-state snapshot (real, from the profile's own synced social data).
        platformBreakdown: (profile.socialAccounts || []).map((s) => ({
            platform: s.platform, followers: s.followers, engagementRate: s.engagementRate, dataSource: s.dataSource,
        })),
        totalAudience: profile.totalAudience,
        avgEngagement: profile.avgEngagement,
        creatorScore: profile.creatorScore,
        // Real historical series, grouped by calendar month from actual records.
        dealsByMonth: dealsByMonth.map((d) => ({ year: d._id.y, month: d._id.m, count: d.count })),
        earningsByMonth: earningsByMonth.map((d) => ({ year: d._id.y, month: d._id.m, total: d.total })),
        reviews: { average: reviewAgg[0]?.avg ?? 0, count: reviewAgg[0]?.count ?? 0 },
    });
});

/**
 * GET /api/users/me/social-history?platform=&range=
 *
 * The recorded day-by-day history of one connected platform — the series the
 * Analytics page charts, and the basis of every comparison badge on it.
 *
 * This is deliberately a read of `SocialSnapshot` and nothing else. It does not
 * fall back to the current follower count when there is no history, and it does
 * not fill gaps: an account connected yesterday has one point, and the page is
 * expected to say so rather than draw a line. `coverage.firstEver` is what lets
 * it say when the history starts.
 *
 * Not role-restricted, unlike `getAnalytics`. Brands connect social accounts
 * too — `BrandProfile` carries the same `socialAccounts` shape — and the query
 * is scoped to the caller's own id, so there is nothing here a creator may see
 * that a brand may not see about themselves.
 */
export const getSocialHistory = catchAsync(async (req, res) => {
    const platform = String(req.query.platform ?? 'instagram').toLowerCase();
    if (!SNAPSHOT_PLATFORMS.includes(platform)) {
        throw ApiError.badRequest('Unknown platform', { platform, allowed: SNAPSHOT_PLATFORMS });
    }

    const range = String(req.query.range ?? DEFAULT_RANGE).toUpperCase();
    if (!Object.hasOwn(RANGES, range)) {
        throw ApiError.badRequest('Unknown range', { range, allowed: Object.keys(RANGES) });
    }

    ok(res, await readHistory(req.auth.sub, platform, range));
});

/**
 * Media Kit PDF (feature #13). Streams a PDF generated on-demand from the
 * creator's real profile data (name, categories, socials, rate card,
 * portfolio). No external headless-browser dependency — pdfkit renders
 * directly to the response stream.
 */
export const getMediaKit = catchAsync(async (req, res) => {
    const profile = await CreatorProfile.findOne({ user: req.auth.sub }).lean();
    if (!profile) throw ApiError.notFound();
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${(profile.displayName || 'creator').replace(/\s+/g, '-')}-media-kit.pdf"`);
    await renderMediaKitPdf(profile, res);
});


/* ── Policy 1.3 — age declaration ────────────────────────────────────── */

export const declareAgeSchema = z.object({ dob: z.string().min(8) });

/**
 * Records the date of birth and the 18+ declaration. Verified server-side —
 * the client's own arithmetic is feedback, not the control — and refused
 * outright for anyone under 18, so an under-age account can never be created
 * by editing the request.
 */
export const declareAge = catchAsync(async (req, res) => {
    const dob = new Date(req.body.dob);
    if (Number.isNaN(dob.getTime())) throw ApiError.badRequest('Enter a valid date of birth');

    const cutoff = new Date();
    cutoff.setFullYear(cutoff.getFullYear() - 18);
    if (dob > cutoff)
        throw new ApiError(403, 'UNDER_18', 'Marqueiver is only available to people aged 18 or over.');

    await User.updateOne({ _id: req.auth.sub }, {
        dob, ageDeclared18Plus: true, ageVerifiedAt: new Date(),
    });
    ok(res, { ageDeclared18Plus: true });
});

/* ── Policy 3.3 — profile visibility ─────────────────────────────────── */

export const setVisibilitySchema = z.object({ isPublished: z.boolean() });

/**
 * Publish or unpublish the Creator profile. Unpublishing removes it from
 * discovery only — the profile, its history and any live Collaborations are
 * untouched, which is what makes this safe to toggle freely.
 */
export const setProfileVisibility = catchAsync(async (req, res) => {
    if (req.auth.role !== 'creator') throw ApiError.forbidden('Creators only');

    const profile = await CreatorProfile.findOneAndUpdate(
        { user: req.auth.sub },
        {
            isPublished: req.body.isPublished,
            ...(req.body.isPublished ? { $unset: { unpublishedAt: 1 } } : { unpublishedAt: new Date() }),
        },
        { new: true },
    );
    if (!profile) throw ApiError.notFound('Profile not found');
    ok(res, { isPublished: profile.isPublished, unpublishedAt: profile.unpublishedAt });
});

/* ── Policy 3.2 / 13.2 — self-reported metrics ───────────────────────── */

export const selfReportedSchema = z.object({
    followers: z.number().min(0).optional(),
    avgViews: z.number().min(0).optional(),
    engagementRate: z.number().min(0).max(100).optional(),
    note: z.string().max(300).optional(),
});

/**
 * Declared figures. Stored under `selfReportedMetrics` and never merged into
 * `socialAccounts`, so nothing downstream can render them as verified.
 */
export const setSelfReportedMetrics = catchAsync(async (req, res) => {
    if (req.auth.role !== 'creator') throw ApiError.forbidden('Creators only');
    const profile = await CreatorProfile.findOneAndUpdate(
        { user: req.auth.sub },
        { selfReportedMetrics: { ...req.body, declaredAt: new Date() } },
        { new: true },
    );
    if (!profile) throw ApiError.notFound('Profile not found');
    ok(res, profile.selfReportedMetrics);
});

/* ── Account deletion ────────────────────────────────────────────────── */

export const deleteAccountSchema = z.object({
    confirm: z.literal('DELETE'),
    reason: z.string().max(500).optional(),
});

/**
 * Delete the account.
 *
 * Implemented as **deactivation with anonymisation**, not a hard delete,
 * because Policy 24 requires immutable audit records for money movement,
 * escrow, payouts and disputes — a hard delete would destroy records the
 * platform is required to retain. Personal data is cleared, the account is
 * terminated and can no longer authenticate, and the financial trail survives
 * attached to an anonymised user.
 *
 * Refused while money is at stake: a Collaboration with funded escrow has to
 * reach an outcome first, otherwise the counterparty is left with a deal
 * against a deleted account.
 */
export const deleteAccount = catchAsync(async (req, res) => {
    const userId = req.auth.sub;

    const blocking = await Deal.find({
        $or: [{ brand: userId }, { creator: userId }],
        state: { $in: ['escrow_pending', 'in_progress', 'submitted', 'revision', 'resolution', 'disputed'] },
    }).select('_id title state').lean();

    if (blocking.length)
        throw new ApiError(409, 'ACTIVE_COLLABORATIONS',
            'You have collaborations in progress. They must be completed, cancelled or resolved before your account can be deleted.',
            { collaborations: blocking.map((d) => ({ id: d._id, title: d.title, state: d.state })) });

    const user = await User.findById(userId);
    if (!user) throw ApiError.notFound();

    // Anonymise the identifiers so the account cannot be used or re-matched,
    // while leaving the row in place for the audit trail.
    const stamp = Date.now();
    user.phone = `deleted_${stamp}_${String(user._id).slice(-6)}`;
    user.email = undefined;
    user.googleId = undefined;
    user.passwordHash = undefined;
    user.accountStatus = 'terminated';
    user.status = 'suspended';
    user.deletedAt = new Date();
    user.deletionReason = req.body.reason;
    await user.save();

    /**
     * Release every social account this person had connected.
     *
     * Before this, the `InstagramAccount` / `FacebookPage` / `YouTubeChannel`
     * rows survived deletion with the deleted user's id still on them. Those
     * are the rows `assertNotLinkedElsewhere` checks, so the provider account
     * stayed claimed by an account that no longer exists: the next person to
     * connect it — often the same human with a new Marqueiver account — was
     * told it belonged to somebody else, and no endpoint could release it
     * because releasing requires signing in as the deleted user.
     *
     * Deliberately after `user.save()`. The anonymisation is the deletion; if
     * this were to fail, the account is still deleted and the social rows can
     * be swept up by `utils/cleanup-orphaned-socials.js`. The reverse order
     * would risk disconnecting somebody whose deletion then did not happen.
     */
    await disconnectAllSocials(userId);

    if (user.role === 'creator') {
        await CreatorProfile.findOneAndUpdate({ user: userId }, {
            isPublished: false,
            unpublishedAt: new Date(),
            displayName: 'Deleted account',
            bio: '',
            avatarUrl: '',
            coverUrl: '',
            $unset: { payoutMethod: 1, socialAccounts: 1, selfReportedMetrics: 1 },
        });
    } else {
        /*
          `logo`, not `logoUrl`.

          The field on BrandProfile is `logo`; `logoUrl` is not a path on the
          schema, so Mongoose's strict mode dropped it silently and a deleted
          brand's logo stayed live on every campaign it had ever run. The
          banner and the private business fields are cleared here too — they
          were never cleared at all, so a deleted account kept its GSTIN and
          invoicing address.
        */
        await BrandProfile.findOneAndUpdate({ user: userId }, {
            companyName: 'Deleted account',
            about: '',
            tagline: '',
            logo: '',
            coverUrl: '',
            website: '',
            contactPerson: '',
            contactEmail: '',
            contactPhone: '',
            gstin: '',
            $unset: { billing: 1, socialAccounts: 1 },
        });
    }

    ok(res, { deleted: true });
});