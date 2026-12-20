import mongoose from 'mongoose';
import { z } from 'zod';
import { catchAsync, ApiError } from '../../utils/apiError.js';
import { ok } from '../../utils/respond.js';
import { User, BrandProfile, CreatorProfile, Campaign, Deal, Transaction, Payout, CommissionRecord } from '../../models/index.js';
import { currentCommissionPct, gstConfig } from '../../services/commission.service.js';

/**
 * Finance & Payments (Module 10), read side.
 *
 * Reads the records the payment code already writes: `Transaction` (escrow funding, releases,
 * refunds, wallet withdrawals), `Payout` + `CommissionRecord` (what a release paid out and what
 * Marqueiver kept), and the `Deal` that carries each deal's snapshotted commission rate. Nothing
 * is copied, recomputed from a current rate, or written here.
 *
 * ── Why no write action ──────────────────────────────────────────────────
 * There is no admin-initiated refund or payout in the platform: refunds happen inside deal
 * settlement (`refundToBrand`), payouts inside release, withdrawals are the creator's. The one
 * admin money action that exists (`POST /deals/:id/resolve`) is Finance's and lives with Disputes.
 * Inventing a "refund now" or "pay now" button would be a new policy, so none is offered.
 *
 * ── Money vocabulary (never interchangeable) ─────────────────────────────
 *   Volume    brands' money paid into escrow:      Transaction escrow_fund, completed
 *   Released  escrow released toward creators:     Transaction escrow_release, completed
 *   Refunds   money returned to brands:            Transaction refund
 *   Payouts   creators' net after deductions:      Payout.netAmount (status paid)
 *   Revenue   Marqueiver's commission:             CommissionRecord.amount (GST shown apart)
 *
 * Statuses: `success` is the legacy spelling of `verified` (see Transaction.js) and is one state here.
 * Day boundaries are India time (UTC+05:30), the operating timezone.
 *
 * Access: Finance and Super only. Support has no route here. Gateway payloads (`meta`,
 * `providerResponse`) are never returned, and payout destinations are masked to the last four characters.
 */

const OBJECT_ID = /^[a-f0-9]{24}$/i;
const escapeRx = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const round2 = (n) => Math.round((n ?? 0) * 100) / 100;
const oid = (s) => new mongoose.Types.ObjectId(String(s));
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const IST_MS = 330 * 60 * 1000;

export const DONE = ['verified', 'success'];
export const PENDING = ['pending', 'initiated', 'processing'];
export const FAILED = ['failed'];
export const TXN_TYPES = ['escrow_fund', 'escrow_release', 'refund', 'payout', 'fee'];
export const TXN_STATUSES = ['pending', 'initiated', 'processing', 'verified', 'failed', 'success', 'reversed'];
export const PAYOUT_STATUSES = ['pending', 'processing', 'paid', 'failed', 'reversed'];

/** The window for a named range, as [from, to) in UTC, with IST day boundaries. */
export function windowFor({ range = '30d', from, to }, now = new Date()) {
    const istNow = new Date(now.getTime() + IST_MS);
    const startOfDay = (d) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - IST_MS);
    const today = startOfDay(istNow);
    const day = 24 * 3600 * 1000;
    if (range === 'today') return { from: today, to: new Date(today.getTime() + day) };
    if (range === '7d') return { from: new Date(today.getTime() - 6 * day), to: new Date(today.getTime() + day) };
    if (range === '30d') return { from: new Date(today.getTime() - 29 * day), to: new Date(today.getTime() + day) };
    if (range === 'month') {
        const first = new Date(Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), 1) - IST_MS);
        return { from: first, to: new Date(today.getTime() + day) };
    }
    const f = new Date(new Date(`${from}T00:00:00.000Z`).getTime() - IST_MS);
    const t = new Date(new Date(`${to}T00:00:00.000Z`).getTime() - IST_MS + day);
    return { from: f, to: t };
}

const overviewSchema = z.object({
    range: z.enum(['today', '7d', '30d', 'month', 'custom']).default('30d'),
    from: z.string().regex(DAY).optional(), to: z.string().regex(DAY).optional(),
}).strip().superRefine((v, ctx) => {
    if (v.range === 'custom') {
        if (!v.from || !v.to) ctx.addIssue({ code: 'custom', message: 'A custom range needs both dates.' });
        else if (v.from > v.to) ctx.addIssue({ code: 'custom', message: 'The start date is after the end date.' });
    }
});

/** One reading of fee configuration, with the warnings an admin must see before trusting a total. */
export function feeConfiguration(env = process.env) {
    const warnings = [];
    let commissionPct = null;
    try { commissionPct = currentCommissionPct(); } catch (e) { warnings.push({ code: 'commission_invalid', message: e.message }); }
    const commissionSource = env.PLATFORM_COMMISSION_PCT === undefined || env.PLATFORM_COMMISSION_PCT === '' ? 'policy_default' : 'environment';
    if (commissionSource === 'policy_default') {
        warnings.push({ code: 'commission_default', level: 'info', message: `PLATFORM_COMMISSION_PCT is not set; new deals use the Policy 14.1 default of ${commissionPct}%. Existing deals keep the rate snapshotted at acceptance.` });
    }
    let gst = null;
    try { gst = gstConfig(); } catch (e) { warnings.push({ code: 'gst_invalid', message: e.message }); }
    if (gst?.registered && !gst.gstin) warnings.push({ code: 'gstin_missing', message: 'GST_REGISTERED is true but GSTIN is not set.' });
    const legacy = { brand: env.PLATFORM_FEE_BRAND_PCT ?? null, creator: env.PLATFORM_FEE_CREATOR_PCT ?? null };
    const brandFee = legacy.brand === null || legacy.brand === '' ? null : legacy.brand;
    const creatorFee = legacy.creator === null || legacy.creator === '' ? null : legacy.creator;
    warnings.push({ code: 'platform_fee_unused', message: `PLATFORM_FEE_BRAND_PCT (${brandFee ?? 'not set'}) and PLATFORM_FEE_CREATOR_PCT (${creatorFee ?? 'not set'}) are not read by any payment calculation in this version. Brands pay the agreed value; the only deduction from creators is the commission. No brand or creator platform fee is included in any total here, and 0% does not mean a zero-fee policy was approved.` });
    return { commission: { pct: commissionPct, source: commissionSource }, gst: gst ? { registered: gst.registered, ratePct: gst.ratePct, gstinConfigured: Boolean(gst.gstin) } : null,
        platformFee: { brandPct: brandFee, creatorPct: creatorFee, applied: false }, warnings };
}

const sumBy = (rows, pred, field = 'total') => round2(rows.filter(pred).reduce((n, r) => n + (r[field] ?? 0), 0));
const cntBy = (rows, pred) => rows.filter(pred).reduce((n, r) => n + (r.count ?? 0), 0);

/* ───────────────────────────── overview ───────────────────────────── */

export const getOverview = catchAsync(async (req, res) => {
    const p = overviewSchema.safeParse(req.query);
    if (!p.success) throw ApiError.badRequest(p.error.issues[0]?.message ?? 'Check the date range.', p.error.flatten());
    const w = windowFor(p.data);
    const inWin = (f) => ({ [f]: { $gte: w.from, $lt: w.to } });
    const [txn, payouts, commission, rates] = await Promise.all([
        Transaction.aggregate([{ $match: inWin('createdAt') }, { $group: { _id: { type: '$type', status: '$status' }, total: { $sum: '$amount' }, count: { $sum: 1 } } }]),
        Payout.aggregate([{ $match: inWin('initiatedAt') }, { $group: { _id: '$status', total: { $sum: '$netAmount' }, gross: { $sum: '$grossAmount' }, commission: { $sum: '$commission' }, tds: { $sum: '$tdsAmount' }, count: { $sum: 1 } } }]),
        CommissionRecord.aggregate([{ $match: inWin('recordedAt') }, { $group: { _id: null, amount: { $sum: '$amount' }, gst: { $sum: '$gstAmount' }, chargedOn: { $sum: '$chargedOn' }, count: { $sum: 1 } } }]),
        CommissionRecord.aggregate([{ $match: inWin('recordedAt') }, { $group: { _id: '$ratePct', count: { $sum: 1 }, amount: { $sum: '$amount' } } }]),
    ]);
    const t = txn.map((r) => ({ type: r._id.type, status: r._id.status, total: r.total, count: r.count }));
    const of = (type, states) => ({ total: sumBy(t, (r) => r.type === type && states.includes(r.status)), count: cntBy(t, (r) => r.type === type && states.includes(r.status)) });
    const pay = (states, field = 'total') => round2(payouts.filter((r) => states.includes(r._id)).reduce((n, r) => n + (r[field] ?? 0), 0));
    const payCount = (states) => payouts.filter((r) => states.includes(r._id)).reduce((n, r) => n + r.count, 0);
    const c = commission[0] ?? {};
    ok(res, {
        window: { from: w.from, to: w.to, range: p.data.range, timezone: 'Asia/Kolkata' },
        payments: { // brands paying into escrow
            volume: of('escrow_fund', DONE), pending: of('escrow_fund', PENDING), failed: of('escrow_fund', FAILED),
            all: { count: cntBy(t, (r) => r.type === 'escrow_fund'), total: sumBy(t, (r) => r.type === 'escrow_fund') },
        },
        released: of('escrow_release', DONE),
        refunds: { completed: of('refund', DONE), pending: of('refund', PENDING), failed: of('refund', FAILED) },
        withdrawals: { completed: of('payout', DONE), pending: of('payout', PENDING), failed: of('payout', FAILED) },
        payouts: {
            paid: { total: pay(['paid']), count: payCount(['paid']) }, pending: { total: pay(['pending', 'processing']), count: payCount(['pending', 'processing']) },
            failed: { total: pay(['failed']), count: payCount(['failed']) }, reversed: { total: pay(['reversed']), count: payCount(['reversed']) },
            deductions: { commission: pay(PAYOUT_STATUSES, 'commission'), tds: pay(PAYOUT_STATUSES, 'tds') },
        },
        revenue: { commission: round2(c.amount), gstOnCommission: round2(c.gst), chargedOn: round2(c.chargedOn), records: c.count ?? 0,
            rates: rates.map((r) => ({ ratePct: r._id, records: r.count, commission: round2(r.amount) })).sort((a, b) => a.ratePct - b.ratePct) },
        config: feeConfiguration(),
    });
});

/* ───────────────────────────── shared lookups ───────────────────────────── */

async function people(ids) {
    const list = [...new Set(ids.filter(Boolean).map(String))];
    const m = new Map(list.map((i) => [i, { id: i, name: null, picture: null }]));
    if (!list.length) return m;
    const o = list.map(oid);
    const [cs, bs] = await Promise.all([
        CreatorProfile.find({ user: { $in: o } }).select('user displayName avatarUrl').lean(),
        BrandProfile.find({ user: { $in: o } }).select('user companyName logo').lean(),
    ]);
    cs.forEach((x) => m.set(String(x.user), { id: String(x.user), name: x.displayName ?? null, picture: x.avatarUrl || null }));
    bs.forEach((x) => m.set(String(x.user), { id: String(x.user), name: x.companyName ?? null, picture: x.logo || null }));
    return m;
}
const who = (m, id) => (id ? (m.get(String(id)) ?? { id: String(id), name: null, picture: null }) : null);
const idsByName = async (text) => {
    const rx = new RegExp(escapeRx(text), 'i');
    const [cs, bs] = await Promise.all([CreatorProfile.find({ displayName: rx }).select('user').lean(), BrandProfile.find({ companyName: rx }).select('user').lean()]);
    return [...cs.map((x) => x.user), ...bs.map((x) => x.user)];
};
const range = (from, to) => { const r = {}; if (from) r.$gte = new Date(`${from}T00:00:00.000Z`); if (to) r.$lte = new Date(`${to}T23:59:59.999Z`); return r; };
const meta = (f, total) => ({ page: f.page, limit: f.limit, total, pages: Math.max(1, Math.ceil(total / f.limit)) });
const maskTail = (s) => { const v = String(s ?? '').replace(/[^A-Za-z0-9]/g, ''); return v ? `••••${v.slice(-4)}` : null; };

/* ───────────────────────────── transactions ───────────────────────────── */

export const txnListSchema = z.object({
    q: z.string().trim().max(100).optional(),
    type: z.enum(TXN_TYPES).optional(), status: z.enum(TXN_STATUSES).optional(),
    gateway: z.enum(['cashfree', 'mock']).optional(),
    from: z.string().regex(DAY).optional(), to: z.string().regex(DAY).optional(),
    sort: z.enum(['createdAt', 'amount', 'status']).default('createdAt'), order: z.enum(['asc', 'desc']).default('desc'),
    page: z.coerce.number().int().min(1).max(100000).default(1), limit: z.coerce.number().int().min(1).max(50).default(20),
}).strip();
// A filter on a state means both of its stored spellings.
const statusIn = (s) => (s === 'verified' || s === 'success' ? DONE : [s]);

export const listTransactions = catchAsync(async (req, res) => {
    const p = txnListSchema.safeParse(req.query);
    if (!p.success) throw ApiError.badRequest('Check the search and filter values.', p.error.flatten());
    const f = p.data;
    if (f.from && f.to && f.from > f.to) throw ApiError.badRequest('The start date is after the end date.');
    const and = [];
    if (f.type) and.push({ type: f.type });
    if (f.status) and.push({ status: { $in: statusIn(f.status) } });
    if (f.gateway) and.push({ gateway: f.gateway });
    if (f.from || f.to) and.push({ createdAt: range(f.from, f.to) });
    if (f.q) {
        const rx = new RegExp(escapeRx(f.q), 'i');
        const users = await idsByName(f.q);
        const deals = users.length ? (await Deal.find({ $or: [{ brand: { $in: users } }, { creator: { $in: users } }] }).select('_id').limit(2000).lean()).map((d) => d._id) : [];
        const or = [{ gatewayRef: rx }, { deal: { $in: deals } }, { fromUser: { $in: users } }, { toUser: { $in: users } }];
        if (OBJECT_ID.test(f.q)) or.push({ _id: oid(f.q) }, { deal: oid(f.q) });
        and.push({ $or: or });
    }
    const filter = and.length ? { $and: and } : {};
    const dir = f.order === 'asc' ? 1 : -1;
    const [rows, total] = await Promise.all([
        Transaction.find(filter).select('deal fromUser toUser type status tranche amount fee gateway gatewayRef createdAt updatedAt')
            .sort({ [f.sort]: dir, _id: dir }).skip((f.page - 1) * f.limit).limit(f.limit).lean(),
        Transaction.countDocuments(filter),
    ]);
    const dealIds = [...new Set(rows.map((r) => r.deal).filter(Boolean).map(String))];
    const deals = dealIds.length ? await Deal.find({ _id: { $in: dealIds.map(oid) } }).select('title brand creator campaign').lean() : [];
    const dm = new Map(deals.map((d) => [String(d._id), d]));
    const ppl = await people(deals.flatMap((d) => [d.brand, d.creator]));
    ok(res, rows.map((t) => {
        const d = dm.get(String(t.deal));
        return {
            id: String(t._id), type: t.type, status: t.status === 'success' ? 'verified' : t.status, tranche: t.tranche ?? null, amount: t.amount, currency: 'INR',
            gateway: t.gateway ?? null, reference: t.gatewayRef ?? null, createdAt: t.createdAt, updatedAt: t.updatedAt,
            deal: d ? { id: String(d._id), title: d.title ?? null, campaignId: d.campaign ? String(d.campaign) : null } : null,
            brand: d ? who(ppl, d.brand) : null, creator: d ? who(ppl, d.creator) : null,
        };
    }), meta(f, total));
});

export const getTransaction = catchAsync(async (req, res) => {
    if (!OBJECT_ID.test(req.params.id)) throw ApiError.badRequest('That is not a valid transaction id.');
    const t = await Transaction.findById(oid(req.params.id)).lean();
    if (!t) throw ApiError.notFound('Transaction not found');
    const d = t.deal ? await Deal.findById(t.deal).select('title state brand creator campaign terms.amount commission escrow.schedule escrow.settlement escrow.funded').lean() : null;
    const [ppl, camp, records, related] = await Promise.all([
        people(d ? [d.brand, d.creator] : [t.fromUser, t.toUser]),
        d?.campaign ? Campaign.findById(d.campaign).select('title').lean() : null,
        d ? CommissionRecord.find({ deal: d._id }).select('agreedValue ratePct amount chargedOn releaseReason gstAmount gstRatePct recordedAt').lean() : [],
        d ? Transaction.find({ deal: d._id, _id: { $ne: t._id } }).select('type status tranche amount createdAt').sort({ createdAt: 1 }).limit(50).lean() : [],
    ]);
    const sch = d?.escrow?.schedule;
    ok(res, {
        id: String(t._id), type: t.type, status: t.status === 'success' ? 'verified' : t.status, tranche: t.tranche ?? null,
        amount: t.amount, fee: t.fee ?? 0, currency: 'INR', gateway: t.gateway ?? null, reference: t.gatewayRef ?? null,
        createdAt: t.createdAt, updatedAt: t.updatedAt,
        history: (t.history ?? []).map((h) => ({ status: h.status === 'success' ? 'verified' : h.status, at: h.at ?? null, by: h.by ?? null, note: h.note ?? null })),
        deal: d ? { id: String(d._id), title: d.title ?? null, state: d.state ?? null, agreedAmount: d.terms?.amount ?? null } : null,
        campaign: camp ? { id: String(camp._id), title: camp.title } : null,
        brand: d ? who(ppl, d.brand) : who(ppl, t.fromUser), creator: d ? who(ppl, d.creator) : null,
        // The rate is the one snapshotted on the deal and on each commission record, never today's rate.
        breakdown: d ? {
            commissionRatePct: d.commission?.ratePct ?? sch?.commissionPct ?? null, rateSnapshotAt: d.commission?.snapshotAt ?? null,
            commissionAmount: d.commission?.amount ?? sch?.commission ?? null, creatorNet: d.commission?.creatorNet ?? sch?.creatorNet ?? null,
            advance: sch?.advance ? { amount: sch.advance.amount ?? 0, funded: Boolean(sch.advance.funded), releasedAt: sch.advance.releasedAt ?? null } : null,
            balance: sch?.balance ? { amount: sch.balance.amount ?? 0, funded: Boolean(sch.balance.funded), releasedAt: sch.balance.releasedAt ?? null } : null,
            settlement: d.escrow?.settlement ? { creatorPayout: d.escrow.settlement.creatorPayout ?? null, brandRefund: d.escrow.settlement.brandRefund ?? null, at: d.escrow.settlement.at ?? null } : null,
            records: records.map((r) => ({ agreedValue: r.agreedValue, ratePct: r.ratePct, amount: r.amount, chargedOn: r.chargedOn, reason: r.releaseReason, gstAmount: r.gstAmount ?? 0, gstRatePct: r.gstRatePct ?? 0, at: r.recordedAt })),
        } : null,
        refund: t.type === 'refund' ? { status: t.status === 'success' ? 'verified' : t.status, amount: t.amount, at: t.createdAt } : null,
        related: related.map((r) => ({ id: String(r._id), type: r.type, status: r.status === 'success' ? 'verified' : r.status, tranche: r.tranche ?? null, amount: r.amount, at: r.createdAt })),
        // The gateway's raw payload (`meta`) is deliberately never returned.
    });
});

/* ───────────────────────────── payouts ───────────────────────────── */

export const payoutListSchema = z.object({
    q: z.string().trim().max(100).optional(), status: z.enum(PAYOUT_STATUSES).optional(), method: z.enum(['upi', 'bank']).optional(),
    from: z.string().regex(DAY).optional(), to: z.string().regex(DAY).optional(),
    sort: z.enum(['initiatedAt', 'netAmount', 'status']).default('initiatedAt'), order: z.enum(['asc', 'desc']).default('desc'),
    page: z.coerce.number().int().min(1).max(100000).default(1), limit: z.coerce.number().int().min(1).max(50).default(20),
}).strip();

export const listPayouts = catchAsync(async (req, res) => {
    const p = payoutListSchema.safeParse(req.query);
    if (!p.success) throw ApiError.badRequest('Check the search and filter values.', p.error.flatten());
    const f = p.data;
    if (f.from && f.to && f.from > f.to) throw ApiError.badRequest('The start date is after the end date.');
    const and = [];
    if (f.status) and.push({ status: f.status });
    if (f.method) and.push({ payoutMethod: f.method });
    if (f.from || f.to) and.push({ initiatedAt: range(f.from, f.to) });
    if (f.q) {
        const rx = new RegExp(escapeRx(f.q), 'i');
        const or = [{ providerReference: rx }, { creator: { $in: await idsByName(f.q) } }];
        if (OBJECT_ID.test(f.q)) or.push({ _id: oid(f.q) }, { deal: oid(f.q) });
        and.push({ $or: or });
    }
    const filter = and.length ? { $and: and } : {};
    const dir = f.order === 'asc' ? 1 : -1;
    const [rows, total] = await Promise.all([
        Payout.find(filter).select('deal creator grossAmount commission tdsAmount otherDeductions netAmount status payoutMethod destinationMasked providerReference failureReason attempt initiatedAt completedAt')
            .sort({ [f.sort]: dir, _id: dir }).skip((f.page - 1) * f.limit).limit(f.limit).lean(),
        Payout.countDocuments(filter),
    ]);
    const dealIds = [...new Set(rows.map((r) => String(r.deal)))];
    const [ppl, deals] = await Promise.all([people(rows.map((r) => r.creator)), dealIds.length ? Deal.find({ _id: { $in: dealIds.map(oid) } }).select('title').lean() : []]);
    const dt = new Map(deals.map((d) => [String(d._id), d.title]));
    ok(res, rows.map((r) => ({
        id: String(r._id), creator: who(ppl, r.creator), deal: { id: String(r.deal), title: dt.get(String(r.deal)) ?? null },
        gross: r.grossAmount, commission: r.commission, tds: r.tdsAmount ?? 0, otherDeductions: r.otherDeductions ?? 0, net: r.netAmount,
        status: r.status, method: r.payoutMethod, destination: maskTail(r.destinationMasked), reference: r.providerReference ?? null,
        failureReason: r.failureReason ?? null, attempt: r.attempt ?? 1, requestedAt: r.initiatedAt ?? null, completedAt: r.completedAt ?? null,
    })), meta(f, total));
});

export const getPayout = catchAsync(async (req, res) => {
    if (!OBJECT_ID.test(req.params.id)) throw ApiError.badRequest('That is not a valid payout id.');
    const r = await Payout.findById(oid(req.params.id)).lean();
    if (!r) throw ApiError.notFound('Payout not found');
    const [d, rec, prior] = await Promise.all([
        Deal.findById(r.deal).select('title state brand campaign commission').lean(),
        r.commissionRecord ? CommissionRecord.findById(r.commissionRecord).select('agreedValue ratePct amount chargedOn releaseReason gstAmount gstRatePct recordedAt').lean() : null,
        r.supersedes ? Payout.findById(r.supersedes).select('status attempt failureReason initiatedAt').lean() : null,
    ]);
    const ppl = await people([r.creator, d?.brand]);
    ok(res, {
        id: String(r._id), status: r.status, method: r.payoutMethod, destination: maskTail(r.destinationMasked), accountNameVerified: Boolean(r.accountNameVerified),
        reference: r.providerReference ?? null, failureReason: r.failureReason ?? null, attempt: r.attempt ?? 1,
        requestedAt: r.initiatedAt ?? null, completedAt: r.completedAt ?? null,
        creator: who(ppl, r.creator), brand: d ? who(ppl, d.brand) : null,
        deal: d ? { id: String(d._id), title: d.title ?? null, state: d.state ?? null } : { id: String(r.deal), title: null, state: null },
        breakdown: { gross: r.grossAmount, commission: r.commission, tds: r.tdsAmount ?? 0, tdsRatePct: r.tdsRatePct ?? null, tdsSection: r.tdsSection ?? null,
            panOnRecord: Boolean(r.panOnRecord), otherDeductions: r.otherDeductions ?? 0, net: r.netAmount,
            commissionRecord: rec ? { ratePct: rec.ratePct, amount: rec.amount, chargedOn: rec.chargedOn, reason: rec.releaseReason, gstAmount: rec.gstAmount ?? 0, gstRatePct: rec.gstRatePct ?? 0, at: rec.recordedAt } : null },
        previousAttempt: prior ? { id: String(prior._id), status: prior.status, attempt: prior.attempt ?? 1, failureReason: prior.failureReason ?? null, at: prior.initiatedAt ?? null } : null,
        // `providerResponse` is the gateway's raw payload and is never returned.
    });
});

/* ───────────────────────────── revenue ───────────────────────────── */

export const getRevenue = catchAsync(async (req, res) => {
    const p = overviewSchema.safeParse({ range: 'custom', ...req.query });
    if (!p.success) throw ApiError.badRequest(p.error.issues[0]?.message ?? 'Check the date range.', p.error.flatten());
    const w = windowFor(p.data);
    const match = { recordedAt: { $gte: w.from, $lt: w.to } };
    const [byMonth, byReason] = await Promise.all([
        CommissionRecord.aggregate([{ $match: match }, { $group: { _id: { y: { $year: '$recordedAt' }, m: { $month: '$recordedAt' } }, amount: { $sum: '$amount' }, gst: { $sum: '$gstAmount' }, chargedOn: { $sum: '$chargedOn' }, count: { $sum: 1 } } }]),
        CommissionRecord.aggregate([{ $match: match }, { $group: { _id: '$releaseReason', amount: { $sum: '$amount' }, count: { $sum: 1 } } }]),
    ]);
    const months = byMonth.map((r) => ({ year: r._id.y, month: r._id.m, commission: round2(r.amount), gst: round2(r.gst), chargedOn: round2(r.chargedOn), records: r.count }))
        .sort((a, b) => a.year - b.year || a.month - b.month);
    ok(res, {
        window: { from: w.from, to: w.to, timezone: 'Asia/Kolkata' }, months,
        totals: { commission: round2(months.reduce((n, m) => n + m.commission, 0)), gst: round2(months.reduce((n, m) => n + m.gst, 0)), records: months.reduce((n, m) => n + m.records, 0) },
        byReason: byReason.map((r) => ({ reason: r._id, commission: round2(r.amount), records: r.count })),
        config: feeConfiguration(),
    });
});