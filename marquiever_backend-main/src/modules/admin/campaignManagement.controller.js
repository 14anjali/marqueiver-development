import mongoose from 'mongoose';
import { z } from 'zod';
import { catchAsync, ApiError } from '../../utils/apiError.js';
import { ok } from '../../utils/respond.js';
import { User, BrandProfile, CreatorProfile, Campaign, Deal, AdminAuditLog } from '../../models/index.js';
import { normaliseApplicationStatus } from '../../models/Campaign.js';

/**
 * Campaign Management (Module 08), read side.
 *
 * Reads the one `Campaign` collection and its embedded applicants, plus the `Deal`s a
 * campaign produced. Nothing is copied and nothing is written here: the only admin
 * action the platform supports on a campaign is the legacy approve/reject of a
 * `pending_review` campaign, and that keeps using `POST /api/admin/campaigns/:id/decide`.
 * There is no pause, resume or cancel in the platform's lifecycle and none is invented;
 * closing early is the brand's own act.
 *
 * ── Who sees what ────────────────────────────────────────────────────────
 * Super sees everything. Support sees the campaign without money: no budget, no
 * product value, travel cap or proposed prices. Finance has no campaign access under the
 * approved permission matrix; the route layer refuses it.
 *
 * Statuses are the platform's: draft, open, closed, and the legacy pending_review and
 * rejected. "Completed" is `closed` (closing is also what finishing the last
 * collaboration does), so it is shown as closed rather than renamed.
 */

const OBJECT_ID = /^[a-f0-9]{24}$/i;
const escapeRx = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const canSeeMoney = (req) => req.auth.adminLevel === 'super';
export const STATUSES = ['draft', 'pending_review', 'open', 'rejected', 'closed'];
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export const listQuerySchema = z.object({
    q: z.string().trim().max(100).optional(),
    brand: z.string().trim().max(100).optional(),
    brandId: z.string().regex(OBJECT_ID).optional(),
    status: z.enum(STATUSES).optional(),
    category: z.string().trim().max(80).optional(),
    platform: z.string().trim().max(40).optional(),
    from: z.string().regex(DAY).optional(),
    to: z.string().regex(DAY).optional(),
    sort: z.enum(['createdAt', 'title', 'status', 'budget', 'deadline']).default('createdAt'),
    order: z.enum(['asc', 'desc']).default('desc'),
    page: z.coerce.number().int().min(1).max(100000).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
}).strip();

const countApplicants = (list = []) => {
    const by = {};
    for (const a of list) { const s = normaliseApplicationStatus(a.status); by[s] = (by[s] ?? 0) + 1; }
    return by;
};

async function brandsFor(ids) {
    if (!ids.length) return new Map();
    const oids = ids.map((i) => new mongoose.Types.ObjectId(String(i)));
    const [profiles, users] = await Promise.all([
        BrandProfile.find({ user: { $in: oids } }).select('user companyName logo').lean(),
        User.find({ _id: { $in: oids } }).select('email').lean(),
    ]);
    const m = new Map(users.map((u) => [String(u._id), { id: String(u._id), name: null, logo: null, email: u.email ?? null }]));
    profiles.forEach((p) => { const b = m.get(String(p.user)) ?? { id: String(p.user), email: null }; m.set(String(p.user), { ...b, name: p.companyName ?? null, logo: p.logo || null }); });
    return m;
}

/* ─────────────────────────────── summary ─────────────────────────────── */

export const getSummary = catchAsync(async (_req, res) => {
    const since = new Date(Date.now() - 7 * 24 * 3600 * 1000);
    const [rows, recent] = await Promise.all([
        Campaign.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
        Campaign.countDocuments({ createdAt: { $gte: since } }),
    ]);
    const s = Object.fromEntries(rows.map((r) => [r._id, r.count]));
    ok(res, {
        total: STATUSES.reduce((n, k) => n + (s[k] ?? 0), 0),
        open: s.open ?? 0, draft: s.draft ?? 0, closed: s.closed ?? 0,
        awaitingApproval: s.pending_review ?? 0, rejected: s.rejected ?? 0, createdLast7Days: recent,
    });
});

/* ─────────────────────────────── list ─────────────────────────────── */

export const listCampaigns = catchAsync(async (req, res) => {
    const parsed = listQuerySchema.safeParse(req.query);
    if (!parsed.success) throw ApiError.badRequest('Check the search and filter values.', parsed.error.flatten());
    const f = parsed.data;
    if (f.from && f.to && f.from > f.to) throw ApiError.badRequest('The start date is after the end date.');
    const money = canSeeMoney(req);
    if (f.sort === 'budget' && !money) throw ApiError.badRequest('Check the search and filter values.');

    const and = [];
    if (f.status) and.push({ status: f.status });
    if (f.category) and.push({ category: new RegExp(`^${escapeRx(f.category)}$`, 'i') });
    if (f.platform) and.push({ platforms: new RegExp(`^${escapeRx(f.platform)}$`, 'i') });
    if (f.brandId) and.push({ brand: new mongoose.Types.ObjectId(f.brandId) });
    if (f.from || f.to) {
        const r = {};
        if (f.from) r.$gte = new Date(`${f.from}T00:00:00.000Z`);
        if (f.to) r.$lte = new Date(`${f.to}T23:59:59.999Z`);
        and.push({ createdAt: r });
    }
    // Brand names live on BrandProfile; resolve them to ids once, then filter on the indexed `brand` field.
    const brandIds = async (text) => (await BrandProfile.find({ companyName: new RegExp(escapeRx(text), 'i') }).select('user').lean()).map((p) => p.user);
    if (f.brand) and.push({ brand: { $in: await brandIds(f.brand) } });
    if (f.q) {
        const rx = new RegExp(escapeRx(f.q), 'i');
        and.push({ $or: [{ title: rx }, { brand: { $in: await brandIds(f.q) } }] });
    }
    const filter = and.length ? { $and: and } : {};
    const field = f.sort;
    const dir = f.order === 'asc' ? 1 : -1;
    const [rows, total] = await Promise.all([
        Campaign.find(filter).select(`title brand status category platforms deadline schedule createdAt applicants.status${money ? ' budget' : ''}`)
            .sort({ [field]: dir, _id: dir }).skip((f.page - 1) * f.limit).limit(f.limit).lean(),
        Campaign.countDocuments(filter),
    ]);
    const brands = await brandsFor([...new Set(rows.map((c) => String(c.brand)))]);
    ok(res, rows.map((c) => {
        const by = countApplicants(c.applicants);
        const b = brands.get(String(c.brand));
        return {
            id: String(c._id), title: c.title, status: c.status, category: c.category || null, platforms: c.platforms ?? [],
            brand: { id: String(c.brand), name: b?.name ?? null, logo: b?.logo ?? null },
            applications: (c.applicants ?? []).length, selected: by.selected ?? 0,
            startDate: c.schedule?.campaignStart ?? null, endDate: c.schedule?.campaignEnd ?? null, deadline: c.deadline ?? null,
            createdAt: c.createdAt,
            ...(money ? { budget: c.budget ?? 0 } : {}),
        };
    }), { page: f.page, limit: f.limit, total, pages: Math.max(1, Math.ceil(total / f.limit)) });
});

/* ─────────────────────────────── detail ─────────────────────────────── */

export const getCampaign = catchAsync(async (req, res) => {
    const { id } = req.params;
    if (!OBJECT_ID.test(id)) throw ApiError.badRequest('That is not a valid campaign id.');
    const oid = new mongoose.Types.ObjectId(id);
    const money = canSeeMoney(req);
    const c = await Campaign.findById(oid).lean();
    if (!c) throw ApiError.notFound('Campaign not found');

    const applicants = c.applicants ?? [];
    const creatorIds = [...new Set(applicants.map((a) => String(a.creator)))].slice(0, 200);
    const [brands, profiles, deals, audit, decider] = await Promise.all([
        brandsFor([String(c.brand)]),
        creatorIds.length ? CreatorProfile.find({ user: { $in: creatorIds.map((x) => new mongoose.Types.ObjectId(x)) } }).select('user displayName avatarUrl').lean() : [],
        Deal.find({ campaign: oid }).select('creator state createdAt').lean(),
        AdminAuditLog.find({ entityType: 'Campaign', entityId: oid }).sort({ createdAt: -1 }).limit(30).populate('actor', 'adminName email').lean(),
        c.review?.decidedBy ? User.findById(c.review.decidedBy).select('adminName email').lean() : null,
    ]);
    const name = new Map(profiles.map((p) => [String(p.user), { name: p.displayName ?? null, picture: p.avatarUrl || null }]));
    const dealBy = new Map(deals.map((d) => [String(d.creator), d]));
    const byApp = countApplicants(applicants);
    const dealStates = {};
    deals.forEach((d) => { dealStates[d.state] = (dealStates[d.state] ?? 0) + 1; });

    // Participation events the platform actually recorded: each application's own status history.
    const participation = applicants.flatMap((a) => (a.history ?? []).map((h) => ({
        at: h.at, creatorId: String(a.creator), creator: name.get(String(a.creator))?.name ?? null,
        status: normaliseApplicationStatus(h.status), byRole: h.byRole ?? null,
    }))).filter((e) => e.at).sort((x, y) => new Date(y.at) - new Date(x.at)).slice(0, 30);

    const events = [
        { at: c.createdAt, label: 'Campaign created' },
        ...(c.review?.submittedAt ? [{ at: c.review.submittedAt, label: 'Submitted for review (legacy approval)' }] : []),
        ...(c.review?.decidedAt ? [{ at: c.review.decidedAt, label: `${c.status === 'rejected' ? 'Rejected' : 'Approved'} by ${decider?.adminName ?? decider?.email ?? 'an admin'}`, detail: c.review.reason ?? null }] : []),
        ...(c.publishedAt ? [{ at: c.publishedAt, label: 'Published to creators' }] : []),
        ...(c.closedAt ? [{ at: c.closedAt, label: 'Closed' }] : []),
    ].sort((a, b) => new Date(a.at) - new Date(b.at));

    const com = c.commercials ?? {};
    ok(res, {
        id: String(c._id), title: c.title, status: c.status, createdAt: c.createdAt, updatedAt: c.updatedAt,
        publishedAt: c.publishedAt ?? null, closedAt: c.closedAt ?? null,
        brand: brands.get(String(c.brand)) ?? { id: String(c.brand), name: null, logo: null, email: null },
        overview: {
            description: c.brief || null, objective: c.objective || null, category: c.category || null, location: c.location || null,
            tags: c.tags ?? [], images: c.images ?? [], platforms: c.platforms ?? [], contentTypes: c.contentTypes ?? [],
            deliverables: c.deliverables ?? [], guidelines: c.guidelines ?? null,
            creatorRequirements: c.creatorRequirements ?? null, usageRights: c.usageRights ?? null,
            specialInstructions: c.extras?.specialInstructions || null,
            questions: (c.extras?.questions ?? []).map((q) => ({ prompt: q.prompt, type: q.type, required: q.required })),
        },
        commercials: {
            creatorCount: com.creatorCount ?? 1, paymentModel: com.paymentModel ?? null, allowProposedPrice: com.allowProposedPrice ?? null,
            productOffered: Boolean(com.product?.offered), travelOffered: Boolean(com.travel?.offered), performanceBonusOffered: Boolean(com.performanceBonus?.offered),
            ...(money ? { budget: c.budget ?? 0, productValue: com.product?.value ?? null, travelCap: com.travel?.cap ?? null } : {}),
        },
        timeline: {
            campaignStart: c.schedule?.campaignStart ?? null, applicationDeadline: c.schedule?.applicationDeadline ?? null,
            selectionDeadline: c.schedule?.selectionDeadline ?? null, collaborationStart: c.schedule?.collaborationStart ?? null,
            deadline: c.deadline ?? null, campaignEnd: c.schedule?.campaignEnd ?? null,
            events,
            review: c.review?.decidedAt ? { by: decider?.adminName ?? decider?.email ?? null, at: c.review.decidedAt, reason: c.review.reason ?? null, internalNote: c.review.internalNote ?? null } : null,
        },
        participation: {
            total: applicants.length,
            byStatus: byApp, selected: byApp.selected ?? 0,
            collaborations: { total: deals.length, byState: dealStates },
            applicants: applicants.slice(0, 50).map((a) => {
                const p = name.get(String(a.creator)); const d = dealBy.get(String(a.creator));
                return { creatorId: String(a.creator), name: p?.name ?? null, picture: p?.picture ?? null, status: normaliseApplicationStatus(a.status),
                    appliedAt: a.appliedAt ?? null, dealId: d ? String(d._id) : null, dealState: d?.state ?? null,
                    ...(money ? { proposedPrice: a.submission?.proposedPrice ?? null } : {}) };
            }),
            truncated: applicants.length > 50,
        },
        activity: {
            admin: audit.map((h) => ({ id: String(h._id), at: h.createdAt, action: h.action, by: h.actor?.adminName ?? h.actor?.email ?? 'Admin' })),
            participation,
        },
        // The platform's lifecycle has no pause or cancel; the only admin action is the legacy decision.
        actions: { canDecide: c.status === 'pending_review' },
        supportTickets: null,
    });
});