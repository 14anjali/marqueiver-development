import mongoose from 'mongoose';
import { z } from 'zod';
import { catchAsync, ApiError } from '../../utils/apiError.js';
import { ok } from '../../utils/respond.js';
import {
    User, BrandProfile, Verification, AdminAuditLog, Campaign, Deal, Transaction,
} from '../../models/index.js';
import { effectiveStatus, statusClause } from './userManagement.controller.js';
import { verificationSummary } from './creatorManagement.controller.js';

/**
 * Brand Management (Module 06), read side.
 *
 * Everything is read from the collections that already own it: `User`,
 * `BrandProfile`, `Verification`, `Campaign`, `Deal` and `Transaction`. Nothing
 * is copied or stored, and there is no write here: status changes reuse
 * Module 04's `POST /management/users/:id/status`, so the main platform sees the
 * same fields change that login already enforces.
 *
 * ── Who sees what ────────────────────────────────────────────────────────
 * Super and Support: the full brand view; Support receives no money (no budgets,
 * no transactions). Finance: a reduced view (name, status, verification summary,
 * registration date) plus escrow payment context, and no contact details, profile
 * content, campaigns or ability to search by contact. The reduction is made here.
 *
 * Deliberately never selected: GSTIN, payment methods, billing/tax identifiers.
 * No approved rule says an admin screen should show them.
 */

const OBJECT_ID = /^[a-f0-9]{24}$/i;
const escapeRx = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const isFinance = (req) => req.auth.adminLevel === 'finance';
const canSeeMoney = (req) => req.auth.adminLevel !== 'support';
const has = (v) => Boolean(v && String(v).trim());

export const listQuerySchema = z.object({
    q: z.string().trim().max(100).optional(),
    status: z.enum(['active', 'restricted', 'suspended', 'terminated', 'deleted']).optional(),
    verification: z.enum(['approved', 'pending', 'rejected', 'none']).optional(),
    industry: z.string().trim().max(80).optional(),
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    sort: z.enum(['createdAt', 'lastLogin', 'email', 'status']).default('createdAt'),
    order: z.enum(['asc', 'desc']).default('desc'),
    page: z.coerce.number().int().min(1).max(100000).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
}).strip();
const SORT_FIELD = { createdAt: 'createdAt', lastLogin: 'lastLoginAt', email: 'email', status: 'accountStatus' };

/** Completion from stored fields only; there is no approved completion rule, so this is informational. */
function completion(p) {
    const items = [
        ['Logo', has(p?.logo)], ['Tagline', has(p?.tagline)], ['About', has(p?.about)], ['Industry', has(p?.industry)],
        ['Website', has(p?.website)], ['Contact person', has(p?.contactPerson)],
        ['Contact details', has(p?.contactEmail) || has(p?.contactPhone)], ['Location', has(p?.location?.city)],
    ];
    const done = items.filter(([, d]) => d).length;
    return { percent: Math.round((done / items.length) * 100), items: items.map(([label, d]) => ({ label, done: d })) };
}

/* ─────────────────────────────── list ─────────────────────────────── */

export const listBrands = catchAsync(async (req, res) => {
    const parsed = listQuerySchema.safeParse(req.query);
    if (!parsed.success) throw ApiError.badRequest('Check the search and filter values.', parsed.error.flatten());
    const f = parsed.data;
    const finance = isFinance(req);

    const and = [{ role: 'brand' }, f.status ? statusClause(f.status) : { deletedAt: { $exists: false } }];
    if (f.from || f.to) {
        const r = {};
        if (f.from) r.$gte = new Date(`${f.from}T00:00:00.000Z`);
        if (f.to) r.$lte = new Date(`${f.to}T23:59:59.999Z`);
        if (f.from && f.to && r.$gte > r.$lte) throw ApiError.badRequest('The start date must be before the end date.');
        and.push({ createdAt: r });
    }
    if (f.verification) {
        const subjects = await Verification.distinct('subject', { subjectRole: 'brand', ...(f.verification === 'none' ? {} : { status: f.verification }) });
        and.push({ _id: f.verification === 'none' ? { $nin: subjects } : { $in: subjects } });
    }
    if (f.industry) {
        const ids = (await BrandProfile.find({ industry: new RegExp(escapeRx(f.industry), 'i') }).select('user').limit(2000).lean()).map((p) => p.user);
        and.push({ _id: { $in: ids } });
    }
    if (f.q) {
        const rx = new RegExp(escapeRx(f.q), 'i');
        const byName = (await BrandProfile.find({ $or: [{ companyName: rx }, ...(finance ? [] : [{ contactPerson: rx }])] }).select('user').limit(500).lean()).map((p) => p.user);
        // Finance finds brands by name only: searching contact fields would let it probe data it is not shown.
        and.push({ $or: [{ _id: { $in: byName } }, ...(finance ? [] : [{ email: rx }, { phone: rx }])] });
    }
    const filter = { $and: and };
    const sortKey = finance && f.sort === 'email' ? 'createdAt' : f.sort;

    const [rows, total] = await Promise.all([
        User.find(filter).sort({ [SORT_FIELD[sortKey]]: f.order === 'asc' ? 1 : -1, _id: 1 })
            .skip((f.page - 1) * f.limit).limit(f.limit)
            .select('email phone accountStatus status emailVerified phoneVerified createdAt lastLoginAt deletedAt').lean(),
        User.countDocuments(filter),
    ]);

    // Two batched lookups for the whole page, never one per row.
    const ids = rows.map((r) => r._id);
    const [profiles, verifs] = ids.length ? await Promise.all([
        BrandProfile.find({ user: { $in: ids } }).select('user companyName logo contactPerson industry website socialAccounts about tagline location contactEmail contactPhone').lean(),
        Verification.find({ subject: { $in: ids }, subjectRole: 'brand' }).select('subject status').lean(),
    ]) : [[], []];
    const profile = new Map(profiles.map((p) => [String(p.user), p]));
    const vBy = new Map();
    for (const v of verifs) { const k = String(v.subject); vBy.set(k, [...(vBy.get(k) ?? []), v]); }

    ok(res, rows.map((u) => {
        const id = String(u._id); const p = profile.get(id);
        const base = { id, name: p?.companyName ?? null, status: effectiveStatus(u), verification: verificationSummary(vBy.get(id) ?? []).overall, createdAt: u.createdAt };
        if (finance) return base;
        return {
            ...base, logo: p?.logo || null, contactPerson: p?.contactPerson || null, email: u.email ?? null, phone: u.phone ?? null,
            emailVerified: Boolean(u.emailVerified), phoneVerified: Boolean(u.phoneVerified),
            industry: p?.industry || null, website: p?.website || null,
            socialLinks: (p?.socialAccounts ?? []).map((s) => ({ platform: s.platform, handle: s.handle })),
            profileCompletion: completion(p).percent, lastLoginAt: u.lastLoginAt ?? null,
        };
    }), { page: f.page, limit: f.limit, total, pages: Math.max(1, Math.ceil(total / f.limit)) });
});

/* ─────────────────────────────── detail ─────────────────────────────── */

export const getBrand = catchAsync(async (req, res) => {
    const { id } = req.params;
    if (!OBJECT_ID.test(id)) throw ApiError.badRequest('That is not a valid brand id.');
    const oid = new mongoose.Types.ObjectId(id);
    const u = await User.findOne({ _id: oid, role: 'brand' })
        .select('email phone accountStatus status enforcementLevel emailVerified phoneVerified authProviders createdAt lastLoginAt deletedAt').lean();
    if (!u) throw ApiError.notFound('Brand not found');
    const finance = isFinance(req);

    const [profile, verifs] = await Promise.all([
        BrandProfile.findOne({ user: oid }).select('companyName logo coverUrl tagline about industry categories companySize foundedYear businessType website contactPerson contactEmail contactPhone location billing socialAccounts verifications updatedAt').lean(),
        Verification.find({ subject: oid, subjectRole: 'brand' }).select('kind status createdAt updatedAt').lean(),
    ]);
    const vs = verificationSummary(verifs);
    const base = {
        id, name: profile?.companyName ?? null, status: effectiveStatus(u), createdAt: u.createdAt,
        verification: { overall: vs.overall, approved: vs.approved, pending: vs.pending, rejected: vs.rejected },
    };
    const context = await brandContext(oid, req);
    if (finance) return ok(res, { ...base, context });

    const audit = await AdminAuditLog.find({ entityType: 'User', entityId: oid, action: { $in: ['user.suspend', 'user.reactivate'] } })
        .sort({ createdAt: -1 }).limit(20).populate('actor', 'adminName email').lean();
    const statusHistory = audit.map((h) => ({
        id: String(h._id), at: h.createdAt, action: h.action, by: h.actor?.adminName ?? h.actor?.email ?? 'Admin',
        from: h.before?.status ?? null, to: h.after?.status ?? null, reason: h.after?.reason ?? null,
    }));
    const recentCampaigns = context.recentCampaigns ?? [];

    // Only events the system really recorded. There is no profile-edit log, so the profile contributes its last-updated time.
    const activity = [
        { at: u.createdAt, label: 'Account registered' },
        ...(profile?.updatedAt ? [{ at: profile.updatedAt, label: 'Profile last updated' }] : []),
        ...verifs.filter((v) => v.status !== 'pending').map((v) => ({ at: v.updatedAt, label: `Verification (${v.kind}) ${v.status}` })),
        ...recentCampaigns.map((c) => ({ at: c.createdAt, label: `Campaign created: ${c.title}` })),
        ...statusHistory.map((h) => ({ at: h.at, label: `Account ${h.to ?? h.action.replace('user.', '')} by ${h.by}${h.reason ? ` — ${h.reason}` : ''}` })),
    ].filter((a) => a.at).sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, 30);

    ok(res, {
        ...base,
        email: u.email ?? null, phone: u.phone ?? null, emailVerified: Boolean(u.emailVerified), phoneVerified: Boolean(u.phoneVerified),
        authProviders: u.authProviders ?? [], enforcementLevel: u.enforcementLevel ?? 'none', lastLoginAt: u.lastLoginAt ?? null,
        profile: profile ? {
            logo: profile.logo || null, coverUrl: profile.coverUrl || null, tagline: profile.tagline || null, about: profile.about || null,
            industry: profile.industry || null, categories: profile.categories ?? [], companySize: profile.companySize || null,
            foundedYear: profile.foundedYear ?? null, businessType: profile.businessType || null, website: profile.website || null,
            contactPerson: profile.contactPerson || null, contactEmail: profile.contactEmail || null, contactPhone: profile.contactPhone || null,
            location: profile.location ?? null,
            address: profile.billing && [profile.billing.addressLine1, profile.billing.addressLine2, profile.billing.city, profile.billing.state, profile.billing.postalCode, profile.billing.country].filter(has).join(', ') || null,
            // Self-declared by the brand. A `verified` flag here is the brand's record, not an admin check.
            socialLinks: (profile.socialAccounts ?? []).map((s) => ({ platform: s.platform, handle: s.handle, dataSource: s.dataSource })),
            verificationFlags: profile.verifications ?? {},
        } : null,
        completion: completion(profile),
        verification: { ...vs, records: verifs.map((v) => ({ kind: v.kind, status: v.status, at: v.updatedAt ?? v.createdAt })) },
        statusHistory, activity, context,
    });
});

/** Read-only counts from the collections that own them. Money is only queried for levels allowed to see it. */
async function brandContext(oid, req) {
    const finance = isFinance(req);
    const [campaignsByStatus, recent, deals, applications, escrow] = await Promise.all([
        finance ? null : Campaign.aggregate([{ $match: { brand: oid } }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
        finance ? null : Campaign.find({ brand: oid }).sort({ createdAt: -1 }).limit(5)
            .select(`title status createdAt${canSeeMoney(req) ? ' budget' : ''}`).lean(),
        Deal.aggregate([{ $match: { brand: oid } }, { $group: { _id: '$state', count: { $sum: 1 } } }]),
        finance ? null : Campaign.aggregate([{ $match: { brand: oid } }, { $unwind: '$applicants' }, { $group: { _id: '$applicants.status', count: { $sum: 1 } } }]),
        canSeeMoney(req) ? Transaction.aggregate([
            { $match: { fromUser: oid, type: 'escrow_fund' } },
            { $group: { _id: '$status', count: { $sum: 1 }, total: { $sum: '$amount' } } },
        ]) : null,
    ]);
    const kv = (rows) => Object.fromEntries(rows.map((r) => [String(r._id ?? 'unknown'), r.count]));
    return {
        ...(campaignsByStatus ? { campaigns: kv(campaignsByStatus) } : {}),
        ...(recent ? { recentCampaigns: recent.map((c) => ({ id: String(c._id), title: c.title, status: c.status, createdAt: c.createdAt, ...(canSeeMoney(req) ? { budget: c.budget ?? 0 } : {}) })) } : {}),
        collaborations: kv(deals),
        ...(applications ? { applicationsReceived: kv(applications) } : {}),
        ...(escrow ? { escrowPayments: Object.fromEntries(escrow.map((e) => [String(e._id), { count: e.count, total: e.total }])) } : {}),
        supportTickets: null,   // no ticket model exists yet
    };
}