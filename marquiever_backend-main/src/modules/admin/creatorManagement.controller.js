import mongoose from 'mongoose';
import { z } from 'zod';
import { catchAsync, ApiError } from '../../utils/apiError.js';
import { ok } from '../../utils/respond.js';
import {
    User, CreatorProfile, Verification, AdminAuditLog, InstagramAccount, FacebookPage, YouTubeChannel,
    Deal, Campaign, Payout,
} from '../../models/index.js';
import { effectiveStatus, statusClause } from './userManagement.controller.js';

/**
 * Creator Management (Module 05), read side.
 *
 * Everything here is read from the collections that already own it: `User`,
 * `CreatorProfile`, `Verification`, and the three social collections. Nothing is
 * copied or stored. Status changes reuse Module 04's
 * `POST /management/users/:id/status`; there is deliberately no second endpoint
 * that could write the same fields differently.
 *
 * ── Credentials ──────────────────────────────────────────────────────────
 * The social models keep tokens behind `select: false`, and this file names the
 * fields it wants besides. `scrub()` then removes any key that looks like a
 * credential from the free-form parts (`insights`, `recentPosts`), so a token
 * that ever landed inside an API payload still cannot leave through here.
 *
 * ── Who sees what ────────────────────────────────────────────────────────
 * Super and Support: the full creator view, with no money. Finance: a reduced
 * view (name, status, verification summary, platform names, registration date)
 * plus payout status context, and no contact details, profile content, social
 * metrics, or the ability to search by contact. The reduction is made here.
 */

const OBJECT_ID = /^[a-f0-9]{24}$/i;
const escapeRx = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const PLATFORMS = ['instagram', 'facebook', 'youtube'];
const isFinance = (req) => req.auth.adminLevel === 'finance';
const canSeeMoney = (req) => req.auth.adminLevel !== 'support';

const SECRET_KEY = /token|secret|password|authorization|cookie/i;
/** Remove credential-looking keys, at any depth, from data that came from a provider. */
export function scrub(v) {
    if (Array.isArray(v)) return v.map(scrub);
    if (v && typeof v === 'object' && !(v instanceof Date) && !(v instanceof mongoose.Types.ObjectId)) {
        return Object.fromEntries(Object.entries(v).filter(([k]) => !SECRET_KEY.test(k)).map(([k, x]) => [k, scrub(x)]));
    }
    return v;
}

export const listQuerySchema = z.object({
    q: z.string().trim().max(100).optional(),
    status: z.enum(['active', 'restricted', 'suspended', 'terminated', 'deleted']).optional(),
    verification: z.enum(['approved', 'pending', 'rejected', 'none']).optional(),
    platform: z.enum(PLATFORMS).optional(),
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    sort: z.enum(['createdAt', 'lastLogin', 'email', 'status']).default('createdAt'),
    order: z.enum(['asc', 'desc']).default('desc'),
    page: z.coerce.number().int().min(1).max(100000).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
}).strip();
const SORT_FIELD = { createdAt: 'createdAt', lastLogin: 'lastLoginAt', email: 'email', status: 'accountStatus' };

/** A creator's verification, summarised from their Verification records. */
export function verificationSummary(records) {
    const by = (s) => records.filter((r) => r.status === s).length;
    const overall = by('pending') ? 'pending' : by('rejected') && !by('approved') ? 'rejected' : by('approved') ? 'approved' : 'none';
    return { overall, approved: by('approved'), pending: by('pending'), rejected: by('rejected') };
}

/** What each platform connection looks like on this page, from the stored status. */
function connectionState(doc, now = Date.now()) {
    if (!doc) return { connected: false, state: 'not_connected', note: null };
    const expired = doc.tokenExpiresAt && new Date(doc.tokenExpiresAt).getTime() <= now;
    if (doc.status === 'connected' && !expired) return { connected: true, state: 'connected', note: null };
    if (doc.status === 'connected' && expired) {
        return { connected: true, state: 'attention', note: 'The access grant has passed its expiry date and has not been refreshed.' };
    }
    const notes = {
        expired: 'The access grant expired. The creator needs to reconnect.',
        revoked: 'Access was revoked. The creator needs to reconnect.',
        disconnected: 'The creator disconnected this account.',
        pending_selection: 'Connected to Facebook, but no Page has been chosen yet.',
    };
    return { connected: false, state: doc.status, note: notes[doc.status] ?? null };
}

/* ─────────────────────────────── list ─────────────────────────────── */

export const listCreators = catchAsync(async (req, res) => {
    const parsed = listQuerySchema.safeParse(req.query);
    if (!parsed.success) throw ApiError.badRequest('Check the search and filter values.', parsed.error.flatten());
    const f = parsed.data;
    const finance = isFinance(req);

    const and = [{ role: 'creator' }, f.status ? statusClause(f.status) : { deletedAt: { $exists: false } }];
    if (f.platform) and.push({ connectedAccounts: f.platform });
    if (f.from || f.to) {
        const r = {};
        if (f.from) r.$gte = new Date(`${f.from}T00:00:00.000Z`);
        if (f.to) r.$lte = new Date(`${f.to}T23:59:59.999Z`);
        if (f.from && f.to && r.$gte > r.$lte) throw ApiError.badRequest('The start date must be before the end date.');
        and.push({ createdAt: r });
    }
    if (f.verification) {
        if (f.verification === 'none') {
            and.push({ _id: { $nin: await Verification.distinct('subject', { subjectRole: 'creator' }) } });
        } else {
            and.push({ _id: { $in: await Verification.distinct('subject', { subjectRole: 'creator', status: f.verification }) } });
        }
    }
    if (f.q) {
        const rx = new RegExp(escapeRx(f.q), 'i');
        const byName = (await CreatorProfile.find({ displayName: rx }).select('user').limit(500).lean()).map((p) => p.user);
        // Finance finds people by name only: searching contact fields would let it probe data it is not shown.
        and.push({ $or: [{ _id: { $in: byName } }, ...(finance ? [] : [{ email: rx }, { phone: rx }])] });
    }
    const filter = { $and: and };
    const sortKey = finance && f.sort === 'email' ? 'createdAt' : f.sort;

    const [rows, total] = await Promise.all([
        User.find(filter).sort({ [SORT_FIELD[sortKey]]: f.order === 'asc' ? 1 : -1, _id: 1 })
            .skip((f.page - 1) * f.limit).limit(f.limit)
            .select('email phone accountStatus status emailVerified phoneVerified connectedAccounts createdAt lastLoginAt deletedAt').lean(),
        User.countDocuments(filter),
    ]);

    // Four batched lookups for the whole page, never one per row.
    const ids = rows.map((r) => r._id);
    const [profiles, verifs, ig] = ids.length ? await Promise.all([
        CreatorProfile.find({ user: { $in: ids } })
            .select('user displayName avatarUrl bio categories contactEmail contactPhone headline location').lean(),
        Verification.find({ subject: { $in: ids }, subjectRole: 'creator' }).select('subject status').lean(),
        finance ? [] : InstagramAccount.find({ user: { $in: ids } }).select('user username').lean(),
    ]) : [[], [], []];
    const profile = new Map(profiles.map((p) => [String(p.user), p]));
    const vBy = new Map();
    for (const v of verifs) { const k = String(v.subject); vBy.set(k, [...(vBy.get(k) ?? []), v]); }
    const handle = new Map(ig.map((a) => [String(a.user), a.username]));

    ok(res, rows.map((u) => {
        const id = String(u._id); const p = profile.get(id);
        const base = {
            id, name: p?.displayName ?? null, status: effectiveStatus(u),
            verification: verificationSummary(vBy.get(id) ?? []).overall,
            platforms: u.connectedAccounts ?? [], createdAt: u.createdAt,
        };
        if (finance) return base;
        return {
            ...base, avatarUrl: p?.avatarUrl || null, email: u.email ?? null, phone: u.phone ?? null,
            username: handle.get(id) ?? null,
            emailVerified: Boolean(u.emailVerified), phoneVerified: Boolean(u.phoneVerified),
            profileCompletion: completion(u, p, null).percent, lastLoginAt: u.lastLoginAt ?? null,
        };
    }), { page: f.page, limit: f.limit, total, pages: Math.max(1, Math.ceil(total / f.limit)) });
});

const has = (v) => Boolean(v && String(v).trim());

/** Completion from stored fields only. There is no approved completion rule, so this is informational. */
function completion(user, p, socialCount) {
    const connected = socialCount ?? (user.connectedAccounts?.length ?? 0);
    const items = [
        ['Profile photo', has(p?.avatarUrl)], ['Headline', has(p?.headline)], ['Bio', has(p?.bio)],
        ['At least 3 categories', (p?.categories?.length ?? 0) >= 3],
        ['Location', has(p?.location?.city)], ['Contact details', has(p?.contactEmail) || has(p?.contactPhone)],
        ['A connected social account', connected > 0],
    ];
    const done = items.filter(([, d]) => d).length;
    return { percent: Math.round((done / items.length) * 100), items: items.map(([label, d]) => ({ label, done: d })) };
}

/* ─────────────────────────────── detail ─────────────────────────────── */

const IG_FIELDS = 'igUserId username displayName profilePicture bio followers following mediaCount reach insights accountType dataSource status scopes tokenExpiresAt lastSyncedAt createdAt';
const FB_FIELDS = 'facebookPageId facebookUserId facebookUserName isPrimary name username about category profilePicture website link followersCount likesCount insights recentPosts dataSource status scopes tasks tokenExpiresAt lastSyncedAt createdAt';
const YT_FIELDS = 'youtubeChannelId title description customUrl publishedAt thumbnails viewCount subscriberCount videoCount dataSource status scopes tokenExpiresAt lastSyncedAt createdAt';

export const getCreator = catchAsync(async (req, res) => {
    const { id } = req.params;
    if (!OBJECT_ID.test(id)) throw ApiError.badRequest('That is not a valid creator id.');
    const oid = new mongoose.Types.ObjectId(id);
    const u = await User.findOne({ _id: oid, role: 'creator' })
        .select('email phone accountStatus status enforcementLevel emailVerified phoneVerified authProviders connectedAccounts createdAt lastLoginAt deletedAt onboardingComplete').lean();
    if (!u) throw ApiError.notFound('Creator not found');
    const finance = isFinance(req);

    const [profile, verifs] = await Promise.all([
        CreatorProfile.findOne({ user: oid }).select('displayName avatarUrl coverUrl headline bio categories languages location contactEmail contactPhone isPublished rating creatorScore socialAccounts updatedAt rateCard portfolio').lean(),
        Verification.find({ subject: oid, subjectRole: 'creator' }).select('kind status decisionNote createdAt updatedAt').lean(),
    ]);
    const verification = { ...verificationSummary(verifs), records: verifs.map((v) => ({ kind: v.kind, status: v.status, at: v.updatedAt ?? v.createdAt })) };
    const base = {
        id, name: profile?.displayName ?? null, status: effectiveStatus(u),
        platforms: u.connectedAccounts ?? [], createdAt: u.createdAt,
        verification: { overall: verification.overall, approved: verification.approved, pending: verification.pending, rejected: verification.rejected },
    };

    const context = await creatorContext(oid, req);
    if (finance) return ok(res, { ...base, context });

    // Social accounts: tokens are never selected.
    const [ig, fb, yt] = await Promise.all([
        InstagramAccount.findOne({ user: oid }).select(IG_FIELDS).lean(),
        FacebookPage.find({ user: oid }).select(FB_FIELDS).sort({ isPrimary: -1, createdAt: 1 }).limit(25).lean(),
        YouTubeChannel.find({ user: oid }).select(YT_FIELDS).sort({ createdAt: 1 }).limit(10).lean(),
    ]);
    const social = {
        instagram: { ...connectionState(ig), account: ig ? scrub(ig) : null },
        facebook: {
            ...connectionState(fb.find((p) => p.isPrimary) ?? fb.find((p) => p.status === 'connected') ?? fb[0]),
            pages: fb.map((p) => ({ ...scrub({ ...p, recentPosts: (p.recentPosts ?? []).slice(0, 5) }), connection: connectionState(p) })),
        },
        youtube: { ...connectionState(yt.find((c) => c.status === 'connected') ?? yt[0]), channels: yt.map((c) => ({ ...scrub(c), connection: connectionState(c) })) },
    };
    const socialCount = [ig?.status === 'connected', fb.some((p) => p.status === 'connected'), yt.some((c) => c.status === 'connected')].filter(Boolean).length;

    const audit = await AdminAuditLog.find({ entityType: 'User', entityId: oid, action: { $in: ['user.suspend', 'user.reactivate'] } })
        .sort({ createdAt: -1 }).limit(20).populate('actor', 'adminName email').lean();
    const statusHistory = audit.map((h) => ({
        id: String(h._id), at: h.createdAt, action: h.action, by: h.actor?.adminName ?? h.actor?.email ?? 'Admin',
        from: h.before?.status ?? null, to: h.after?.status ?? null, reason: h.after?.reason ?? null,
    }));

    // Only events the system really recorded. There is no profile-edit log, so the profile contributes its last-updated time.
    const activity = [
        { at: u.createdAt, label: 'Account registered' },
        ...(ig ? [{ at: ig.createdAt, label: 'Instagram connected' }] : []),
        ...fb.map((p) => ({ at: p.createdAt, label: `Facebook Page linked${p.name ? `: ${p.name}` : ''}` })),
        ...yt.map((c) => ({ at: c.createdAt, label: `YouTube channel linked${c.title ? `: ${c.title}` : ''}` })),
        ...verifs.filter((v) => v.status !== 'pending').map((v) => ({ at: v.updatedAt, label: `Verification (${v.kind}) ${v.status}` })),
        ...(profile?.updatedAt ? [{ at: profile.updatedAt, label: 'Profile last updated' }] : []),
        ...statusHistory.map((h) => ({ at: h.at, label: `Account ${h.to ?? h.action.replace('user.', '')} by ${h.by}${h.reason ? ` — ${h.reason}` : ''}` })),
    ].filter((a) => a.at).sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, 30);

    ok(res, {
        ...base,
        email: u.email ?? null, phone: u.phone ?? null, emailVerified: Boolean(u.emailVerified), phoneVerified: Boolean(u.phoneVerified),
        authProviders: u.authProviders ?? [], enforcementLevel: u.enforcementLevel ?? 'none', lastLoginAt: u.lastLoginAt ?? null,
        profile: profile ? {
            avatarUrl: profile.avatarUrl || null, coverUrl: profile.coverUrl || null, headline: profile.headline || null,
            bio: profile.bio || null, categories: profile.categories ?? [], languages: profile.languages ?? [],
            location: profile.location ?? null, contactEmail: profile.contactEmail || null, contactPhone: profile.contactPhone || null,
            isPublished: Boolean(profile.isPublished), rating: profile.rating ?? null, creatorScore: profile.creatorScore ?? null,
            // Self-declared handles, labelled by where the numbers came from.
            declaredSocials: (profile.socialAccounts ?? []).map((s) => ({ platform: s.platform, handle: s.handle, followers: s.followers, dataSource: s.dataSource })),
        } : null,
        completion: completion(u, profile, socialCount),
        verification, social, statusHistory, activity, context,
    });
});

/** Read-only counts from the collections that own them. Money is only queried for levels allowed to see it. */
async function creatorContext(oid, req) {
    const [deals, applications, payouts] = await Promise.all([
        Deal.aggregate([{ $match: { creator: oid } }, { $group: { _id: '$state', count: { $sum: 1 } } }]),
        isFinance(req) ? null : Campaign.aggregate([
            { $match: { 'applicants.creator': oid } }, { $unwind: '$applicants' },
            { $match: { 'applicants.creator': oid } }, { $group: { _id: '$applicants.status', count: { $sum: 1 } } },
        ]),
        canSeeMoney(req) ? Payout.aggregate([{ $match: { creator: oid } }, { $group: { _id: '$status', count: { $sum: 1 }, net: { $sum: '$netAmount' } } }]) : null,
    ]);
    const kv = (rows) => Object.fromEntries(rows.map((r) => [String(r._id ?? 'unknown'), r.count]));
    return {
        collaborations: kv(deals),
        ...(applications ? { applications: kv(applications) } : {}),
        ...(payouts ? { payouts: Object.fromEntries(payouts.map((p) => [String(p._id), { count: p.count, net: p.net }])) } : {}),
        supportTickets: null,   // no ticket model exists yet
    };
}