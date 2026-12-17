import mongoose from 'mongoose';
import { Readable } from 'node:stream';
import { z } from 'zod';
import { catchAsync, ApiError } from '../../utils/apiError.js';
import { ok } from '../../utils/respond.js';
import { User, CreatorProfile, BrandProfile, Verification, AdminAuditLog } from '../../models/index.js';
import { recordAudit } from '../../middleware/audit.js';
import { notify } from '../notifications/notifications.service.js';
import { templates } from '../notifications/notification.templates.js';
import { effectiveStatus } from './userManagement.controller.js';

/**
 * Verification & Approval (Module 07).
 *
 * Reuses the one existing collection, `Verification`: one record per applicant per
 * kind (unique `{ subject, kind }`), `pending → approved | rejected`, with `decidedBy`
 * and `decisionNote`. No collection or field is added. Resubmission is the existing
 * behaviour (`POST /api/verifications` puts the same record back to `pending`), so
 * "submitted" is `createdAt` and "last updated" is `updatedAt`.
 *
 * ── Decisions ────────────────────────────────────────────────────────────
 * A decision is ONE conditional update (`status: 'pending'` in the filter). Two admins
 * deciding together cannot both win: the loser matches nothing and gets a 409 that
 * names the decision that was made. Approval or rejection of a brand request is
 * reflected on `BrandProfile.verifications.<kind>` exactly as the legacy
 * `admin.decideVerification` already did for approval; rejection now clears it, so
 * the flag never claims something that was refused. Creator profiles carry no such
 * flag, so a creator decision is reflected through the Verification status itself,
 * which is what Module 05/06 summaries read.
 *
 * ── Documents ────────────────────────────────────────────────────────────
 * Stored as plain URL strings, uploaded straight to the storage provider. They are
 * never returned to the browser as URLs. The admin app asks this API for document N
 * of a request; the server checks the caller, fetches the file from the allow-listed
 * storage host and streams it back with no-store headers. Every view is audited.
 *
 * Nothing is invented: the reason is stored in the existing `decisionNote`, and the
 * notification uses the existing `verificationDecided` template.
 */

const OBJECT_ID = /^[a-f0-9]{24}$/i;
const escapeRx = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Product decision, configurable: a rejection must say why, because the applicant is shown the reason. */
export const REJECTION_REASON_REQUIRED = true;
const STORAGE_HOSTS = [/(^|\.)cloudinary\.com$/i];
const INLINE_TYPES = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/gif']);
const MAX_DOC_BYTES = 15 * 1024 * 1024;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
export const listQuerySchema = z.object({
    q: z.string().trim().max(100).optional(),
    type: z.enum(['creator', 'brand']).optional(),
    status: z.enum(['pending', 'approved', 'rejected']).optional(),
    kind: z.enum(['business', 'gst', 'website', 'social', 'email']).optional(),
    from: z.string().regex(DAY).optional(),
    to: z.string().regex(DAY).optional(),
    sort: z.enum(['submitted', 'updated', 'status']).default('submitted'),
    order: z.enum(['asc', 'desc']).default('desc'),
    page: z.coerce.number().int().min(1).max(100000).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
}).strip();
const SORT_FIELD = { submitted: 'createdAt', updated: 'updatedAt', status: 'status' };

export const decisionSchema = z.object({
    decision: z.enum(['approved', 'rejected']),
    reason: z.string().trim().max(500).optional(),
}).strip();

const docName = (url, i) => {
    try {
        const last = decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).pop() ?? '');
        return last.slice(0, 80) || `Document ${i + 1}`;
    } catch { return `Document ${i + 1}`; }
};
const docKind = (name) => {
    const ext = name.includes('.') ? name.split('.').pop().toLowerCase() : '';
    if (ext === 'pdf') return 'pdf';
    if (['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext)) return 'image';
    return 'file';
};

/** Names for a page of requests: two batched lookups, never one per row. */
async function applicants(rows) {
    const ids = [...new Set(rows.map((r) => String(r.subject)))].map((s) => new mongoose.Types.ObjectId(s));
    if (!ids.length) return { users: new Map(), names: new Map() };
    const [users, creators, brands] = await Promise.all([
        User.find({ _id: { $in: ids } }).select('email phone role').lean(),
        CreatorProfile.find({ user: { $in: ids } }).select('user displayName avatarUrl').lean(),
        BrandProfile.find({ user: { $in: ids } }).select('user companyName logo').lean(),
    ]);
    const names = new Map();
    creators.forEach((p) => names.set(String(p.user), { name: p.displayName ?? null, picture: p.avatarUrl || null }));
    brands.forEach((p) => names.set(String(p.user), { name: p.companyName ?? null, picture: p.logo || null }));
    return { users: new Map(users.map((u) => [String(u._id), u])), names };
}

const shapeRow = (v, A) => {
    const u = A.users.get(String(v.subject)); const n = A.names.get(String(v.subject));
    return {
        id: String(v._id), applicantId: String(v.subject), type: v.subjectRole, kind: v.kind, status: v.status,
        name: n?.name ?? null, picture: n?.picture ?? null, email: u?.email ?? null, phone: u?.phone ?? null,
        documentCount: (v.documents ?? []).length,
        submittedAt: v.createdAt, updatedAt: v.updatedAt,
        reviewedBy: v.status === 'pending' ? null : (v.decidedBy ? String(v.decidedBy) : null),
    };
};

/* ─────────────────────────────── summary ─────────────────────────────── */

export const getSummary = catchAsync(async (_req, res) => {
    const since = new Date(Date.now() - 7 * 24 * 3600 * 1000);
    const [byStatus, byType, recent] = await Promise.all([
        Verification.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
        Verification.aggregate([{ $group: { _id: { type: '$subjectRole', status: '$status' }, count: { $sum: 1 } } }]),
        Verification.countDocuments({ createdAt: { $gte: since } }),
    ]);
    const s = Object.fromEntries(byStatus.map((r) => [r._id, r.count]));
    const t = { creator: { total: 0, pending: 0 }, brand: { total: 0, pending: 0 } };
    for (const r of byType) {
        if (!t[r._id.type]) continue;
        t[r._id.type].total += r.count;
        if (r._id.status === 'pending') t[r._id.type].pending += r.count;
    }
    ok(res, {
        total: (s.pending ?? 0) + (s.approved ?? 0) + (s.rejected ?? 0),
        pending: s.pending ?? 0, approved: s.approved ?? 0, rejected: s.rejected ?? 0,
        submittedLast7Days: recent, byType: t,
    });
});

/* ─────────────────────────────── list ─────────────────────────────── */

export const listVerifications = catchAsync(async (req, res) => {
    const parsed = listQuerySchema.safeParse(req.query);
    if (!parsed.success) throw ApiError.badRequest('Check the search and filter values.', parsed.error.flatten());
    const f = parsed.data;
    if (f.from && f.to && f.from > f.to) throw ApiError.badRequest('The start date is after the end date.');
    const and = [];
    if (f.type) and.push({ subjectRole: f.type });
    if (f.status) and.push({ status: f.status });
    if (f.kind) and.push({ kind: f.kind });
    if (f.from || f.to) {
        const r = {};
        if (f.from) r.$gte = new Date(`${f.from}T00:00:00.000Z`);
        if (f.to) r.$lte = new Date(`${f.to}T23:59:59.999Z`);
        and.push({ createdAt: r });
    }
    if (f.q) {
        const rx = new RegExp(escapeRx(f.q), 'i');
        const [byUser, byCreator, byBrand] = await Promise.all([
            User.find({ $or: [{ email: rx }, { phone: rx }] }).select('_id').lean(),
            CreatorProfile.find({ displayName: rx }).select('user').lean(),
            BrandProfile.find({ companyName: rx }).select('user').lean(),
        ]);
        const ids = [...byUser.map((x) => x._id), ...byCreator.map((x) => x.user), ...byBrand.map((x) => x.user)];
        // A pasted request id is a valid identifier too.
        const or = [{ subject: { $in: ids } }];
        if (OBJECT_ID.test(f.q)) or.push({ _id: new mongoose.Types.ObjectId(f.q) });
        and.push({ $or: or });
    }
    const filter = and.length ? { $and: and } : {};
    const dir = f.order === 'asc' ? 1 : -1;
    const [rows, total] = await Promise.all([
        Verification.find(filter).select('subject subjectRole kind status documents decidedBy createdAt updatedAt')
            .sort({ [SORT_FIELD[f.sort]]: dir, _id: dir }).skip((f.page - 1) * f.limit).limit(f.limit).lean(),
        Verification.countDocuments(filter),
    ]);
    const A = await applicants(rows);
    ok(res, rows.map((v) => shapeRow(v, A)), { page: f.page, limit: f.limit, total, pages: Math.max(1, Math.ceil(total / f.limit)) });
});

/* ─────────────────────────────── detail ─────────────────────────────── */

async function loadRequest(id) {
    if (!OBJECT_ID.test(id)) throw ApiError.badRequest('That is not a valid verification request id.');
    const v = await Verification.findById(id).lean();
    if (!v) throw ApiError.notFound('Verification request not found');
    return v;
}

export const getVerification = catchAsync(async (req, res) => {
    const v = await loadRequest(req.params.id);
    const [user, creator, brand, siblings, audit, decider] = await Promise.all([
        User.findById(v.subject).select('email phone emailVerified phoneVerified accountStatus status createdAt lastLoginAt deletedAt').lean(),
        v.subjectRole === 'creator' ? CreatorProfile.findOne({ user: v.subject }).select('displayName avatarUrl').lean() : null,
        v.subjectRole === 'brand' ? BrandProfile.findOne({ user: v.subject })
            .select('companyName logo website industry contactPerson contactEmail contactPhone location verifications').lean() : null,
        Verification.find({ subject: v.subject, _id: { $ne: v._id } }).select('kind status updatedAt').lean(),
        AdminAuditLog.find({ entityType: 'Verification', entityId: v._id }).sort({ createdAt: -1 }).limit(50).populate('actor', 'adminName email').lean(),
        v.decidedBy ? User.findById(v.decidedBy).select('adminName email').lean() : null,
    ]);
    const docs = (v.documents ?? []).map((u, i) => {
        const name = docName(u, i);
        return { index: i, name, type: docKind(name) };
    });
    const history = audit.filter((h) => /^verification\.(approved|rejected)$/.test(h.action)).map((h) => ({
        id: String(h._id), at: h.createdAt, decision: h.action.split('.')[1], by: h.actor?.adminName ?? h.actor?.email ?? 'Admin',
        from: h.before?.status ?? null, reason: h.after?.decisionNote ?? null,
    }));
    ok(res, {
        id: String(v._id), type: v.subjectRole, kind: v.kind, status: v.status,
        submittedAt: v.createdAt, updatedAt: v.updatedAt,
        decision: v.status === 'pending' ? null : {
            by: decider?.adminName ?? decider?.email ?? null, at: v.updatedAt, reason: v.decisionNote ?? null,
        },
        applicant: {
            id: String(v.subject),
            name: creator?.displayName ?? brand?.companyName ?? null,
            picture: creator?.avatarUrl || brand?.logo || null,
            email: user?.email ?? null, phone: user?.phone ?? null,
            emailVerified: Boolean(user?.emailVerified), phoneVerified: Boolean(user?.phoneVerified),
            accountStatus: user ? effectiveStatus(user) : 'deleted',
            registeredAt: user?.createdAt ?? null, lastLoginAt: user?.lastLoginAt ?? null,
            profile: brand ? {
                industry: brand.industry || null, website: brand.website || null, contactPerson: brand.contactPerson || null,
                contactEmail: brand.contactEmail || null, contactPhone: brand.contactPhone || null,
                location: [brand.location?.city, brand.location?.country].filter(Boolean).join(', ') || null,
                verifiedKinds: Object.entries(brand.verifications ?? {}).filter(([, on]) => on === true).map(([k]) => k),
            } : null,
        },
        documents: docs,
        otherRequests: siblings.map((s) => ({ id: String(s._id), kind: s.kind, status: s.status, updatedAt: s.updatedAt })),
        history,
        // Resubmission is a reset to pending on the same record and is not logged separately.
        resubmissionTracked: false,
    });
});

/* ─────────────────────────────── documents ─────────────────────────────── */

export const getDocument = catchAsync(async (req, res) => {
    const v = await loadRequest(req.params.id);
    const i = Number(req.params.index);
    if (!Number.isInteger(i) || i < 0 || i >= (v.documents ?? []).length) throw ApiError.notFound('Document not found');

    let url;
    try { url = new URL(v.documents[i]); } catch { throw ApiError.badRequest('This document reference is not a valid address.'); }
    if (url.protocol !== 'https:' || !STORAGE_HOSTS.some((rx) => rx.test(url.hostname))) {
        throw ApiError.notFound('This document is not stored in a location the review console can open.');
    }
    let upstream;
    try {
        upstream = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(15_000) });
    } catch { throw new ApiError(502, 'BAD_GATEWAY', 'The document could not be retrieved from storage.'); }
    if (!upstream.ok || !upstream.body) throw new ApiError(502, 'BAD_GATEWAY', 'The document could not be retrieved from storage.');
    const len = Number(upstream.headers.get('content-length') ?? 0);
    if (len > MAX_DOC_BYTES) throw new ApiError(413, 'TOO_LARGE', 'This document is too large to open here.');

    const type = (upstream.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    const inline = INLINE_TYPES.has(type);
    const name = docName(v.documents[i], i).replace(/[^\w.\- ]/g, '_');
    await recordAudit({ actor: req.auth.sub, action: 'verification.document_viewed', entityType: 'Verification', entityId: v._id,
        after: { index: i, name }, ip: req.ip });
    res.set({
        'Content-Type': inline ? type : 'application/octet-stream',
        'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${name}"`,
        'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
    });
    Readable.fromWeb(upstream.body).on('error', () => res.destroy()).pipe(res);
});

/* ─────────────────────────────── decision ─────────────────────────────── */

export const decideVerification = catchAsync(async (req, res) => {
    const b = req.body;   // validated by decisionSchema in the route
    const reason = b.reason || undefined;
    if (b.decision === 'rejected' && REJECTION_REASON_REQUIRED && !reason) throw ApiError.badRequest('Give the applicant a reason for the rejection.');
    const before = await loadRequest(req.params.id);
    if (before.status !== 'pending') {
        throw new ApiError(409, 'CONFLICT', `This request was already ${before.status}. Refresh to see the decision.`);
    }
    // The only writer: succeeds for exactly one caller while the record is still pending.
    const v = await Verification.findOneAndUpdate(
        { _id: before._id, status: 'pending' },
        { $set: { status: b.decision, decidedBy: new mongoose.Types.ObjectId(req.auth.sub), ...(reason ? { decisionNote: reason } : {}) },
          ...(reason ? {} : { $unset: { decisionNote: 1 } }) },
        { new: true },
    ).lean();
    if (!v) {
        const now = await Verification.findById(before._id).select('status').lean();
        throw new ApiError(409, 'CONFLICT', `This request was already ${now?.status ?? 'decided'}. Refresh to see the decision.`);
    }
    if (v.subjectRole === 'brand') {
        await BrandProfile.updateOne({ user: v.subject }, { [`verifications.${v.kind}`]: b.decision === 'approved' });
    }
    await recordAudit({
        actor: req.auth.sub, action: `verification.${b.decision}`, entityType: 'Verification', entityId: v._id,
        before, after: v, ip: req.ip,
    });
    let notification = 'sent';
    try {
        const t = templates.verificationDecided(v.kind, b.decision === 'approved');
        await notify({ user: v.subject, type: 'verification_decided', title: t.title,
            body: b.decision === 'rejected' && reason ? `${t.body} Reason: ${reason}` : t.body,
            data: { verificationId: String(v._id), kind: v.kind, status: v.status } });
    } catch { notification = 'failed'; }
    ok(res, { id: String(v._id), status: v.status, kind: v.kind, decidedAt: v.updatedAt, reason: v.decisionNote ?? null, notification });
});