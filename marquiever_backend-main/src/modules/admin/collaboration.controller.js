import mongoose from 'mongoose';
import { z } from 'zod';
import { catchAsync, ApiError } from '../../utils/apiError.js';
import { ok } from '../../utils/respond.js';
import { User, BrandProfile, CreatorProfile, Campaign, Deal } from '../../models/index.js';
import { normaliseApplicationStatus } from '../../models/Campaign.js';

/**
 * Applications & Collaboration (Module 09), read side only.
 *
 * ── What the words mean in this codebase ─────────────────────────────────
 * An application is an embedded `Campaign.applicants[]` row; it has no id of its own, so
 * the admin id is `<campaignId>-<creatorId>`, which is unique by the partial index on the
 * campaign. A collaboration is a `Deal`; its stages are the platform's deal states, and
 * its recorded activity is `Deal.timeline`. Nothing is copied, no model is added, and
 * nothing here writes.
 *
 * ── Why there is no admin action ─────────────────────────────────────────
 * Accepting or rejecting is the brand's decision; submissions are approved by the brand;
 * terms change only through change requests; and the one existing admin action on a deal
 * (`POST /deals/:id/resolve`, which cancels or completes a disputed deal and moves
 * escrow) is Finance's, and belongs to Disputes / Finance & Payments. So this module
 * monitors. Cancellation is shown as recorded, never performed.
 *
 * ── Who sees what ────────────────────────────────────────────────────────
 * Super: everything. Finance: collaborations (read-only) with money. Support: applications
 * and collaborations with no money at all: no amounts, commission, escrow figures or
 * proposed prices. Applications are Support/Super only; the route layer enforces it.
 */

const OBJECT_ID = /^[a-f0-9]{24}$/i;
const APP_ID = /^([a-f0-9]{24})-([a-f0-9]{24})$/i;
const escapeRx = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const oid = (s) => new mongoose.Types.ObjectId(String(s));
const canSeeMoney = (req) => req.auth.adminLevel !== 'support';
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export const DEAL_STATES = ['invitation', 'negotiation', 'accepted', 'escrow_pending', 'in_progress', 'submitted', 'revision', 'resolution', 'disputed', 'completed', 'declined', 'cancelled'];
const ACTIVE_STATES = ['escrow_pending', 'in_progress', 'submitted', 'revision', 'resolution'];
/** The platform's application statuses; `pending`/`accepted` are the legacy spellings the model still reads. */
export const APP_STATUSES = ['applied', 'under_review', 'shortlisted', 'selected', 'rejected', 'withdrawn'];
const APP_FILTER = { applied: ['applied', 'pending'], selected: ['selected', 'accepted'] };
const PENDING_APPS = ['applied', 'under_review', 'shortlisted'];
/** A collaboration needs attention when something the platform itself flags is outstanding. */
const ATTENTION = { $or: [{ 'delivery.status': 'overdue' }, { 'escrow.needsAdminReview': true }, { fundingOverdue: true }, { state: 'disputed' }] };

const base = {
    q: z.string().trim().max(100).optional(),
    brand: z.string().trim().max(100).optional(), brandId: z.string().regex(OBJECT_ID).optional(),
    creator: z.string().trim().max(100).optional(), creatorId: z.string().regex(OBJECT_ID).optional(),
    campaign: z.string().trim().max(100).optional(), campaignId: z.string().regex(OBJECT_ID).optional(),
    from: z.string().regex(DAY).optional(), to: z.string().regex(DAY).optional(),
    order: z.enum(['asc', 'desc']).default('desc'),
    page: z.coerce.number().int().min(1).max(100000).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
};
export const applicationQuerySchema = z.object({ ...base, status: z.enum(APP_STATUSES).optional(), sort: z.enum(['appliedAt', 'status', 'campaign']).default('appliedAt') }).strip();
export const collaborationQuerySchema = z.object({
    ...base, state: z.enum(DEAL_STATES).optional(), attention: z.enum(['1']).optional(),
    sort: z.enum(['createdAt', 'updatedAt', 'state', 'deadline', 'amount']).default('createdAt'),
}).strip();

function parse(schema, query, req) {
    const r = schema.safeParse(query);
    if (!r.success) throw ApiError.badRequest('Check the search and filter values.', r.error.flatten());
    const f = r.data;
    if (f.from && f.to && f.from > f.to) throw ApiError.badRequest('The start date is after the end date.');
    if (f.sort === 'amount' && !canSeeMoney(req)) throw ApiError.badRequest('Check the search and filter values.');
    return f;
}
const dateRange = (f) => {
    const r = {};
    if (f.from) r.$gte = new Date(`${f.from}T00:00:00.000Z`);
    if (f.to) r.$lte = new Date(`${f.to}T23:59:59.999Z`);
    return r;
};
const rx = (s) => new RegExp(escapeRx(s), 'i');
const profileIds = async (Model, field, text) => (await Model.find({ [field]: rx(text) }).select('user').lean()).map((p) => p.user);

/** Names and pictures for a page of rows: batched, never one lookup per row. */
async function people(brandIds, creatorIds, campaignIds = []) {
    const b = [...new Set(brandIds.map(String))].map(oid); const c = [...new Set(creatorIds.map(String))].map(oid);
    const k = [...new Set(campaignIds.map(String))].map(oid);
    const [bp, cp, camps] = await Promise.all([
        b.length ? BrandProfile.find({ user: { $in: b } }).select('user companyName logo').lean() : [],
        c.length ? CreatorProfile.find({ user: { $in: c } }).select('user displayName avatarUrl').lean() : [],
        k.length ? Campaign.find({ _id: { $in: k } }).select('title').lean() : [],
    ]);
    return {
        brand: new Map(bp.map((p) => [String(p.user), { id: String(p.user), name: p.companyName ?? null, logo: p.logo || null }])),
        creator: new Map(cp.map((p) => [String(p.user), { id: String(p.user), name: p.displayName ?? null, picture: p.avatarUrl || null }])),
        campaign: new Map(camps.map((p) => [String(p._id), p.title])),
    };
}
const who = (m, id, kind) => m[kind].get(String(id)) ?? { id: String(id), name: null, ...(kind === 'brand' ? { logo: null } : { picture: null }) };
const meta = (f, total) => ({ page: f.page, limit: f.limit, total, pages: Math.max(1, Math.ceil(total / f.limit)) });
const latest = (...d) => d.filter(Boolean).map((x) => new Date(x)).sort((a, b) => b - a)[0] ?? null;

/* ─────────────────────────────── summary ─────────────────────────────── */

export const getSummary = catchAsync(async (req, res) => {
    const [apps, deals, attention] = await Promise.all([
        Campaign.aggregate([{ $unwind: '$applicants' }, { $group: { _id: '$applicants.status', n: { $sum: 1 } } }]),
        Deal.aggregate([{ $group: { _id: '$state', n: { $sum: 1 } } }]),
        Deal.countDocuments(ATTENTION),
    ]);
    const a = {}; apps.forEach((r) => { const s = normaliseApplicationStatus(r._id); a[s] = (a[s] ?? 0) + r.n; });
    const d = Object.fromEntries(deals.map((r) => [r._id, r.n]));
    const sum = (o, keys) => keys.reduce((n, k) => n + (o[k] ?? 0), 0);
    const support = req.auth.adminLevel === 'support';
    ok(res, {
        // Finance has no application access; it receives the collaboration half only.
        ...(req.auth.adminLevel === 'finance' ? {} : { applications: {
            total: sum(a, APP_STATUSES), pending: sum(a, PENDING_APPS), selected: a.selected ?? 0, rejected: a.rejected ?? 0, withdrawn: a.withdrawn ?? 0,
        } }),
        collaborations: {
            total: sum(d, DEAL_STATES), active: sum(d, ACTIVE_STATES), completed: d.completed ?? 0, cancelled: d.cancelled ?? 0,
            disputed: d.disputed ?? 0, byState: d, attention,
        },
        scope: support ? 'support' : req.auth.adminLevel,
    });
});

/* ─────────────────────────────── applications ─────────────────────────────── */

export const listApplications = catchAsync(async (req, res) => {
    const f = parse(applicationQuerySchema, req.query, req);
    const camp = {};
    if (f.campaignId) camp._id = oid(f.campaignId);
    if (f.campaign) camp.title = rx(f.campaign);
    if (f.brandId) camp.brand = oid(f.brandId);
    if (f.brand) camp.brand = { $in: await profileIds(BrandProfile, 'companyName', f.brand) };

    const app = [];
    if (f.status) app.push({ 'applicants.status': { $in: APP_FILTER[f.status] ?? [f.status] } });
    if (f.creatorId) app.push({ 'applicants.creator': oid(f.creatorId) });
    if (f.creator) app.push({ 'applicants.creator': { $in: await profileIds(CreatorProfile, 'displayName', f.creator) } });
    if (f.from || f.to) app.push({ 'applicants.appliedAt': dateRange(f) });
    if (f.q) {
        const m = APP_ID.exec(f.q);
        if (m) app.push({ _id: oid(m[1]), 'applicants.creator': oid(m[2]) });
        else {
            const [bi, ci] = await Promise.all([profileIds(BrandProfile, 'companyName', f.q), profileIds(CreatorProfile, 'displayName', f.q)]);
            app.push({ $or: [{ title: rx(f.q) }, { brand: { $in: bi } }, { 'applicants.creator': { $in: ci } }] });
        }
    }
    const dir = f.order === 'asc' ? 1 : -1;
    const sortKey = { appliedAt: 'applicants.appliedAt', status: 'applicants.status', campaign: 'title' }[f.sort];
    const out = await Campaign.aggregate([
        ...(Object.keys(camp).length ? [{ $match: camp }] : []),
        { $unwind: '$applicants' },
        ...(app.length ? [{ $match: { $and: app } }] : []),
        { $project: { title: 1, brand: 1, status: 1, 'applicants.creator': 1, 'applicants.status': 1, 'applicants.appliedAt': 1, 'applicants.decidedAt': 1, 'applicants.withdrawnAt': 1, 'applicants.deal': 1 } },
        { $sort: { [sortKey]: dir, _id: dir } },
        { $facet: { rows: [{ $skip: (f.page - 1) * f.limit }, { $limit: f.limit }], total: [{ $count: 'n' }] } },
    ]);
    const rows = out[0]?.rows ?? []; const total = out[0]?.total?.[0]?.n ?? 0;
    const P = await people(rows.map((r) => r.brand), rows.map((r) => r.applicants.creator));
    ok(res, rows.map((r) => {
        const a = r.applicants;
        return {
            id: `${r._id}-${a.creator}`, status: normaliseApplicationStatus(a.status),
            campaign: { id: String(r._id), title: r.title, status: r.status },
            brand: who(P, r.brand, 'brand'), creator: who(P, a.creator, 'creator'),
            appliedAt: a.appliedAt ?? null, updatedAt: latest(a.appliedAt, a.decidedAt, a.withdrawnAt), collaborationId: a.deal ? String(a.deal) : null,
        };
    }), meta(f, total));
});

export const getApplication = catchAsync(async (req, res) => {
    const m = APP_ID.exec(req.params.id);
    if (!m) throw ApiError.badRequest('That is not a valid application id.');
    const money = canSeeMoney(req);
    const c = await Campaign.findOne({ _id: oid(m[1]), 'applicants.creator': oid(m[2]) })
        .select('title brand status brief objective category schedule deadline creatorRequirements extras.questions applicants').lean();
    const a = c?.applicants?.find((x) => String(x.creator) === m[2]);
    if (!a) throw ApiError.notFound('Application not found');
    const [P, user, creator, deal] = await Promise.all([
        people([c.brand], [a.creator]),
        User.findById(a.creator).select('email connectedAccounts createdAt').lean(),
        CreatorProfile.findOne({ user: a.creator }).select('bio categories location').lean(),
        a.deal ? Deal.findById(a.deal).select('state').lean() : null,
    ]);
    const s = a.submission ?? {};
    const q = new Map((c.extras?.questions ?? []).map((x) => [x.key, x.prompt]));
    ok(res, {
        id: req.params.id, status: normaliseApplicationStatus(a.status), appliedAt: a.appliedAt ?? null, decidedAt: a.decidedAt ?? null, withdrawnAt: a.withdrawnAt ?? null,
        campaign: {
            id: String(c._id), title: c.title, status: c.status, category: c.category || null, description: c.brief || null, objective: c.objective || null,
            requirements: c.creatorRequirements ? {
                categories: c.creatorRequirements.categories ?? [], locations: c.creatorRequirements.locations ?? [], followerMin: c.creatorRequirements.followerMin ?? null,
                followerMax: c.creatorRequirements.followerMax ?? null, minEngagement: c.creatorRequirements.minEngagement ?? null, languages: c.creatorRequirements.languages ?? [],
            } : null,
            dates: { campaignStart: c.schedule?.campaignStart ?? null, applicationDeadline: c.schedule?.applicationDeadline ?? null, selectionDeadline: c.schedule?.selectionDeadline ?? null,
                deliverableDeadline: c.deadline ?? null, campaignEnd: c.schedule?.campaignEnd ?? null },
        },
        brand: who(P, c.brand, 'brand'),
        creator: { ...who(P, a.creator, 'creator'), email: user?.email ?? null, bio: creator?.bio || null, categories: creator?.categories ?? [],
            location: [creator?.location?.city, creator?.location?.country].filter(Boolean).join(', ') || null,
            // The rollup of connected platforms only: no handles, tokens or metrics are read here.
            connectedPlatforms: user?.connectedAccounts ?? [], registeredAt: user?.createdAt ?? null },
        submission: {
            pitch: s.pitch || null, portfolioLinks: s.portfolioLinks ?? [],
            attachments: (s.attachments ?? []).map((x) => ({ name: x.name || 'Attachment', kind: x.kind || null })),
            answers: (s.answers ?? []).map((x) => ({ question: q.get(x.key) ?? x.key, value: x.value || null, values: x.values ?? [] })),
            ...(money ? { proposedPrice: s.proposedPrice ?? null } : {}),
        },
        history: (a.history ?? []).map((h) => ({ status: normaliseApplicationStatus(h.status), at: h.at, byRole: h.byRole ?? null, message: h.message || null })),
        collaboration: deal ? { id: String(deal._id), state: deal.state } : null,
    });
});

/* ─────────────────────────────── collaborations ─────────────────────────────── */

const acceptedAt = (timeline = []) => timeline.find((t) => t.to === 'accepted')?.at ?? null;

export const listCollaborations = catchAsync(async (req, res) => {
    const f = parse(collaborationQuerySchema, req.query, req);
    const money = canSeeMoney(req);
    const and = [];
    if (f.state) and.push({ state: f.state });
    if (f.attention) and.push(ATTENTION);
    if (f.brandId) and.push({ brand: oid(f.brandId) });
    if (f.creatorId) and.push({ creator: oid(f.creatorId) });
    if (f.campaignId) and.push({ campaign: oid(f.campaignId) });
    if (f.brand) and.push({ brand: { $in: await profileIds(BrandProfile, 'companyName', f.brand) } });
    if (f.creator) and.push({ creator: { $in: await profileIds(CreatorProfile, 'displayName', f.creator) } });
    if (f.campaign) and.push({ campaign: { $in: (await Campaign.find({ title: rx(f.campaign) }).select('_id').lean()).map((x) => x._id) } });
    if (f.from || f.to) and.push({ createdAt: dateRange(f) });
    if (f.q) {
        if (OBJECT_ID.test(f.q)) and.push({ _id: oid(f.q) });
        else {
            const [bi, ci, ki] = await Promise.all([profileIds(BrandProfile, 'companyName', f.q), profileIds(CreatorProfile, 'displayName', f.q),
                Campaign.find({ title: rx(f.q) }).select('_id').lean()]);
            and.push({ $or: [{ title: rx(f.q) }, { brand: { $in: bi } }, { creator: { $in: ci } }, { campaign: { $in: ki.map((x) => x._id) } }] });
        }
    }
    const filter = and.length ? { $and: and } : {};
    const field = { createdAt: 'createdAt', updatedAt: 'updatedAt', state: 'state', deadline: 'terms.deadline', amount: 'terms.amount' }[f.sort];
    const dir = f.order === 'asc' ? 1 : -1;
    const [rows, total] = await Promise.all([
        Deal.find(filter).select(`title brand creator campaign state origin terms.deadline delivery.status fundingOverdue escrow.needsAdminReview timeline.to timeline.at createdAt updatedAt${money ? ' terms.amount' : ''}`)
            .sort({ [field]: dir, _id: dir }).skip((f.page - 1) * f.limit).limit(f.limit).lean(),
        Deal.countDocuments(filter),
    ]);
    const P = await people(rows.map((d) => d.brand), rows.map((d) => d.creator), rows.map((d) => d.campaign).filter(Boolean));
    ok(res, rows.map((d) => ({
        id: String(d._id), title: d.title, state: d.state, origin: d.origin,
        campaign: d.campaign ? { id: String(d.campaign), title: P.campaign.get(String(d.campaign)) ?? null } : null,
        brand: who(P, d.brand, 'brand'), creator: who(P, d.creator, 'creator'),
        acceptedAt: acceptedAt(d.timeline), deadline: d.terms?.deadline ?? null, createdAt: d.createdAt, updatedAt: d.updatedAt,
        deliveryStatus: d.delivery?.status ?? null,
        needsAttention: d.delivery?.status === 'overdue' || d.state === 'disputed' || Boolean(d.fundingOverdue) || Boolean(d.escrow?.needsAdminReview),
        ...(money ? { amount: d.terms?.amount ?? 0 } : {}),
    })), meta(f, total));
});

/** The platform's stage path, in order. The rest are branches a collaboration may take and are shown only if reached. */
const MAIN_PATH = ['invitation', 'negotiation', 'accepted', 'escrow_pending', 'in_progress', 'submitted', 'completed'];

export const getCollaboration = catchAsync(async (req, res) => {
    const { id } = req.params;
    if (!OBJECT_ID.test(id)) throw ApiError.badRequest('That is not a valid collaboration id.');
    const money = canSeeMoney(req);
    const d = await Deal.findById(oid(id)).lean();
    if (!d) throw ApiError.notFound('Collaboration not found');
    const P = await people([d.brand], [d.creator], d.campaign ? [d.campaign] : []);
    const tl = d.timeline ?? [];
    const firstAt = (state) => tl.find((t) => t.to === state)?.at ?? null;
    const reached = new Set(tl.map((t) => t.to).filter(Boolean)); reached.add(d.state);
    const stateList = [...MAIN_PATH, ...['revision', 'resolution', 'disputed', 'declined', 'cancelled'].filter((s) => reached.has(s))];
    const t = d.terms ?? {};
    const e = d.escrow ?? {};

    ok(res, {
        id: String(d._id), title: d.title, state: d.state, origin: d.origin, requestedBy: d.requestedBy ?? null,
        createdAt: d.createdAt, updatedAt: d.updatedAt, acceptedAt: acceptedAt(tl), completedAt: d.schedule?.completedAt ?? null,
        participants: {
            brand: who(P, d.brand, 'brand'), creator: who(P, d.creator, 'creator'),
            campaign: d.campaign ? { id: String(d.campaign), title: P.campaign.get(String(d.campaign)) ?? null } : null,
        },
        terms: {
            deliverables: t.deliverables || null, contentItems: t.contentItems ?? [], deadline: t.deadline ?? null, startDate: t.startDate ?? null,
            revisionsAllowed: t.revisionsAllowed ?? null, otherTerms: t.otherTerms || null, guidelines: t.guidelines ?? null,
            usageRights: d.usageRights ?? null, exclusivity: d.exclusivity || null, policyVersionAtAcceptance: d.policyVersionAtAcceptance ?? null,
            collaborationStartedAt: d.schedule?.collaborationStartedAt ?? null, termsLockedAt: d.schedule?.lockedAt ?? null,
        },
        // Money is read from what the platform already froze; nothing is computed here.
        money: money ? {
            agreedAmount: t.amount ?? 0, commissionRatePct: d.commission?.ratePct ?? null, commissionAmount: d.commission?.amount ?? null, creatorNet: d.commission?.creatorNet ?? null,
            escrow: { funded: Boolean(e.funded), amount: e.amount ?? 0, fundedAt: e.fundedAt ?? null, releasedAt: e.releasedAt ?? null, needsAdminReview: Boolean(e.needsAdminReview),
                advance: e.schedule?.advance ? { amount: e.schedule.advance.amount, funded: Boolean(e.schedule.advance.funded) } : null,
                balance: e.schedule?.balance ? { amount: e.schedule.balance.amount, funded: Boolean(e.schedule.balance.funded) } : null,
                settlement: e.settlement ?? null },
        } : { escrowFunded: Boolean(e.funded) },
        stages: stateList.map((s) => ({ state: s, current: d.state === s, reached: reached.has(s), at: firstAt(s) })),
        delivery: { status: d.delivery?.status ?? null, deadline: t.deadline ?? null, reviewDeadline: d.reviewDeadline ?? null, resolutionDeadline: d.resolutionDeadline ?? null,
            fundingDeadline: d.escrowFundingDeadline ?? null, fundingOverdue: Boolean(d.fundingOverdue) },
        attention: [
            ...(d.delivery?.status === 'overdue' ? ['Delivery is overdue'] : []), ...(d.state === 'disputed' ? ['In dispute'] : []),
            ...(d.fundingOverdue ? ['Escrow funding window has passed'] : []),
            ...(money && e.needsAdminReview ? ['Escrow needs an admin decision'] : []),
        ],
        submissions: (d.workSubmissions ?? []).map((s) => ({
            id: String(s._id), deliverable: s.deliverable?.label ?? null, platform: s.deliverable?.platform ?? null, submittedAt: s.submittedAt ?? null, late: Boolean(s.late),
            reviewStatus: s.reviewStatus, reviewNote: s.reviewNote ?? null, decision: s.review?.decision ?? null, feedback: s.review?.feedback || null, decidedAt: s.review?.at ?? null,
            caption: s.caption || null, note: s.note ?? null, urls: s.urls ?? [], files: (s.files ?? []).map((x) => ({ name: x.name || 'File', kind: x.kind, role: x.role })),
        })),
        revisions: { used: d.revisionCount ?? 0, allowed: t.revisionsAllowed ?? null,
            rounds: (d.revisions ?? []).map((r) => ({ round: r.round, reason: r.reason, requestedAt: r.requestedAt, requestedByRole: r.requestedByRole, deliverable: r.deliverableLabel ?? null, resolvedAt: r.resolvedAt ?? null })) },
        delays: (d.delays ?? []).map((x) => ({ kind: x.kind, description: x.description, days: x.days, status: x.status, raisedAt: x.raisedAt, respondedAt: x.respondedAt ?? null })),
        outcome: {
            cancellation: d.cancellation?.at || d.cancellation?.reason ? { stage: d.cancellation.stage ?? null, byRole: d.cancellation.byRole ?? null, reason: d.cancellation.reason ?? null, at: d.cancellation.at ?? null } : null,
            closure: d.closure?.reason ? { reason: d.closure.reason, byRole: d.closure.byRole ?? null, at: d.closure.at ?? null } : null,
            dispute: d.dispute?.raisedAt ? { reason: d.dispute.reason ?? null, raisedAt: d.dispute.raisedAt, resolution: d.dispute.resolution ?? null, resolvedAt: d.dispute.resolvedAt ?? null } : null,
        },
        activity: tl.map((x) => ({ from: x.from ?? null, to: x.to ?? null, byRole: x.byRole ?? null, note: x.note || null, at: x.at })).sort((a, b) => new Date(b.at) - new Date(a.at)),
    });
});