import { z } from 'zod';
import { catchAsync, ApiError } from '../../utils/apiError.js';
import { ok } from '../../utils/respond.js';
import {
    User, Campaign, Deal, Verification, Transaction, Message, ActivityLog, AdminAuditLog, Payout,
} from '../../models/index.js';
import { Dispute, OPEN_STAGES } from '../../models/Dispute.js';
import { AdminRoleRequest } from '../../models/AdminRoleRequest.js';

/**
 * Dashboard & Overview (Module 03).
 *
 * One endpoint, `GET /api/admin/dashboard`, whose response is built for the
 * caller's level. The level comes from `req.auth.adminLevel`, which `adminActive`
 * has already replaced with the database's value, so a forged token claim or a
 * query parameter cannot widen what is returned. Money is only ever queried in
 * the branches that are allowed to show it — Support's branch has no code path
 * that touches `Transaction` or `Payout` at all, so there is nothing to leak.
 *
 * Nothing here is stored or cached: every figure is aggregated from the
 * collection that owns it. Amounts are in rupees, as the database holds them.
 *
 * What is deliberately absent: support tickets. The codebase has no ticket model
 * (`/support/contact` only sends an email), so those cards are reported as
 * unavailable rather than computed from something else.
 */

export const dashboardQuerySchema = z.object({
    range: z.enum(['today', '7d', '30d', 'month', 'custom']).default('30d'),
    from: z.string().optional(),
    to: z.string().optional(),
}).strip();

const DAY = 24 * 60 * 60 * 1000;
const MAX_RANGE_DAYS = 366;

/** Resolve the filter into a concrete window. Invalid custom ranges are a 400. */
export function resolveRange({ range, from, to }, now = new Date()) {
    const startOfToday = new Date(now); startOfToday.setHours(0, 0, 0, 0);
    let start; let end = now;
    if (range === 'today') start = startOfToday;
    else if (range === '7d') start = new Date(now.getTime() - 7 * DAY);
    else if (range === 'month') start = new Date(now.getFullYear(), now.getMonth(), 1);
    else if (range === 'custom') {
        const f = new Date(from); const t = new Date(to);
        if (!from || !to || Number.isNaN(f.getTime()) || Number.isNaN(t.getTime())) {
            throw ApiError.badRequest('Choose a valid start and end date.');
        }
        if (f > t) throw ApiError.badRequest('The start date must be before the end date.');
        if ((t - f) / DAY > MAX_RANGE_DAYS) throw ApiError.badRequest('Choose a range of a year or less.');
        start = f; end = new Date(t); end.setHours(23, 59, 59, 999);
        if (end > now) end = now;
    } else start = new Date(now.getTime() - 30 * DAY);   // 30d
    return { range, from: start, to: end };
}

const within = (field, { from, to }) => ({ [field]: { $gte: from, $lte: to } });
const kv = (rows, key = '_id', val = 'count') => Object.fromEntries(rows.map((r) => [String(r[key] ?? 'unknown'), r[val]]));
const OPEN_DEAL_STATES = ['escrow_pending', 'in_progress', 'submitted', 'revision', 'resolution'];

/** The last six calendar months, oldest first, with zero-filled gaps. */
function monthSeries(rowsByKey, months = 6, now = new Date()) {
    const out = [];
    for (let i = months - 1; i >= 0; i -= 1) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const key = `${d.getFullYear()}-${d.getMonth() + 1}`;
        out.push({ month: d.toLocaleString('en-IN', { month: 'short' }), year: d.getFullYear(), ...(rowsByKey(key)) });
    }
    return out;
}
const byMonth = (Model, match, extra = {}) => Model.aggregate([
    { $match: match },
    { $group: { _id: { y: { $year: '$createdAt' }, m: { $month: '$createdAt' }, ...extra }, n: { $sum: 1 } } },
]);
const sixMonthsAgo = () => { const d = new Date(); d.setMonth(d.getMonth() - 5, 1); d.setHours(0, 0, 0, 0); return d; };

/* ───────────────────────────── shared blocks ───────────────────────────── */

const verificationsPending = () => Verification.aggregate([
    { $match: { status: 'pending' } },
    { $lookup: { from: 'users', localField: 'subject', foreignField: '_id', as: 'u', pipeline: [{ $project: { role: 1 } }] } },
    { $group: { _id: { $arrayElemAt: ['$u.role', 0] }, count: { $sum: 1 } } },
]);

const disputesByStage = () => Dispute.aggregate([
    { $match: { stage: { $in: OPEN_STAGES } } },
    { $group: { _id: '$stage', count: { $sum: 1 } } },
]);

const activityItem = (a) => ({
    id: String(a._id), action: a.action, at: a.createdAt ?? a.at,
    by: a.actorName || a.actorRole || 'Admin', detail: a.summary ?? null,
});

/* ───────────────────────────── role branches ───────────────────────────── */

async function superView(range) {
    const [
        usersByRole, newByRole, usersByAccount, campaignsByStatus, newCampaigns, applications,
        dealsByState, verif, openDisputes, escrowReview, flagged, pendingRoleRequests,
        userGrowth, campaignGrowth, money, recent, audit, failedPayments, failedPayouts,
    ] = await Promise.all([
        User.aggregate([{ $match: { role: { $in: ['creator', 'brand'] }, deletedAt: { $exists: false } } },
            { $group: { _id: '$role', count: { $sum: 1 } } }]),
        User.aggregate([{ $match: { role: { $in: ['creator', 'brand'] }, ...within('createdAt', range) } },
            { $group: { _id: '$role', count: { $sum: 1 } } }]),
        User.aggregate([{ $match: { role: { $in: ['creator', 'brand'] }, deletedAt: { $exists: false } } },
            { $group: { _id: '$accountStatus', count: { $sum: 1 } } }]),
        Campaign.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
        Campaign.countDocuments(within('createdAt', range)),
        Campaign.aggregate([{ $unwind: '$applicants' }, { $group: { _id: '$applicants.status', count: { $sum: 1 } } }]),
        Deal.aggregate([{ $group: { _id: '$state', count: { $sum: 1 } } }]),
        verificationsPending(),
        disputesByStage(),
        Deal.countDocuments({ 'escrow.needsAdminReview': true }),
        Message.countDocuments({ 'flags.0': { $exists: true } }),
        AdminRoleRequest.countDocuments({ status: 'PENDING' }),
        byMonth(User, { role: { $in: ['creator', 'brand'] }, createdAt: { $gte: sixMonthsAgo() } }, { role: '$role' }),
        byMonth(Campaign, { createdAt: { $gte: sixMonthsAgo() } }),
        moneyBlock(range),
        ActivityLog.find({}).sort({ at: -1 }).limit(8).select('action actorRole actorName at summary').lean(),
        AdminAuditLog.find({}).sort({ createdAt: -1 }).limit(5).select('action actor createdAt').lean(),
        Transaction.countDocuments({ status: 'failed', ...within('createdAt', range) }),
        Payout.countDocuments({ status: 'failed' }),
    ]);

    const total = kv(usersByRole);
    const verifBy = kv(verif);
    const dealState = kv(dealsByState);
    const active = kv(usersByAccount);
    const growthKey = (role) => (key) => {
        const [y, m] = key.split('-').map(Number);
        const hit = userGrowth.find((r) => r._id.y === y && r._id.m === m && r._id.role === role);
        return { n: hit?.n ?? 0 };
    };
    const creators = monthSeries(growthKey('creator'));
    const brands = monthSeries(growthKey('brand'));
    const camps = monthSeries((key) => {
        const [y, m] = key.split('-').map(Number);
        return { n: campaignGrowth.find((r) => r._id.y === y && r._id.m === m)?.n ?? 0 };
    });

    return {
        users: {
            total: (total.creator ?? 0) + (total.brand ?? 0), creators: total.creator ?? 0, brands: total.brand ?? 0,
            newInRange: { creators: kv(newByRole).creator ?? 0, brands: kv(newByRole).brand ?? 0 },
            // `accountStatus` is the policy-enforcement state; "inactive" is anything but active.
            active: active.active ?? 0,
            inactive: Object.entries(active).filter(([k]) => k !== 'active').reduce((s, [, n]) => s + n, 0),
        },
        campaigns: { total: Object.values(kv(campaignsByStatus)).reduce((a, b) => a + b, 0),
            byStatus: kv(campaignsByStatus), createdInRange: newCampaigns },
        applications: { total: Object.values(kv(applications)).reduce((a, b) => a + b, 0), byStatus: kv(applications) },
        collaborations: { ongoing: OPEN_DEAL_STATES.reduce((s, k) => s + (dealState[k] ?? 0), 0),
            completed: dealState.completed ?? 0, disputed: dealState.disputed ?? 0, byState: dealState },
        verifications: { pending: Object.values(verifBy).reduce((a, b) => a + b, 0), creators: verifBy.creator ?? 0, brands: verifBy.brand ?? 0 },
        disputes: { open: Object.values(kv(openDisputes)).reduce((a, b) => a + b, 0), byStage: kv(openDisputes) },
        payments: money,
        growth: { creators: creators.map((x) => ({ month: x.month, value: x.n })), brands: brands.map((x) => ({ month: x.month, value: x.n })),
            campaigns: camps.map((x) => ({ month: x.month, value: x.n })) },
        alerts: [
            { key: 'verifications', label: 'Verifications awaiting review', count: Object.values(verifBy).reduce((a, b) => a + b, 0), to: '/admin/verifications' },
            { key: 'disputes', label: 'Open disputes', count: Object.values(kv(openDisputes)).reduce((a, b) => a + b, 0), to: '/admin/disputes' },
            { key: 'escrow', label: 'Collaborations whose escrow needs an admin decision', count: escrowReview, to: '/admin/finance' },
            { key: 'flagged', label: 'Flagged messages', count: flagged, to: '/admin/messages' },
            { key: 'roles', label: 'Role-change requests pending', count: pendingRoleRequests, to: '/admin/admin-management/role-requests' },
            { key: 'failedPayments', label: 'Failed payments in this period', count: failedPayments, to: '/admin/finance' },
            { key: 'failedPayouts', label: 'Failed payouts', count: failedPayouts, to: '/admin/finance' },
        ].filter((a) => a.count > 0),
        recentActivity: recent.map(activityItem),
        adminActivity: audit.map((a) => ({ id: String(a._id), action: a.action, at: a.createdAt })),
    };
}

async function moneyBlock(range) {
    const [txInRange, txAll, payoutByStatus, commissionInRange, commissionAll, revenueByMonth] = await Promise.all([
        Transaction.aggregate([{ $match: within('createdAt', range) },
            { $group: { _id: { type: '$type', status: '$status' }, count: { $sum: 1 }, total: { $sum: '$amount' } } }]),
        Transaction.aggregate([{ $match: { type: 'escrow_release', status: { $in: ['success', 'verified'] } } },
            { $group: { _id: null, gmv: { $sum: '$amount' } } }]),
        Payout.aggregate([{ $group: { _id: '$status', count: { $sum: 1 }, net: { $sum: '$netAmount' } } }]),
        Payout.aggregate([{ $match: { status: 'paid', ...within('initiatedAt', range) } }, { $group: { _id: null, commission: { $sum: '$commission' } } }]),
        Payout.aggregate([{ $match: { status: 'paid' } }, { $group: { _id: null, commission: { $sum: '$commission' } } }]),
        Payout.aggregate([{ $match: { status: 'paid', initiatedAt: { $gte: sixMonthsAgo() } } },
            { $group: { _id: { y: { $year: '$initiatedAt' }, m: { $month: '$initiatedAt' } }, commission: { $sum: '$commission' } } }]),
    ]);
    const tx = {};
    for (const r of txInRange) {
        const t = (tx[r._id.type] ??= { count: 0, total: 0, byStatus: {} });
        t.count += r.count; t.total += r.total; t.byStatus[r._id.status] = r.count;
    }
    const payouts = Object.fromEntries(payoutByStatus.map((p) => [p._id, { count: p.count, net: p.net }]));
    return {
        gmvAllTime: txAll[0]?.gmv ?? 0,
        commissionAllTime: commissionAll[0]?.commission ?? 0,
        commissionInRange: commissionInRange[0]?.commission ?? 0,
        transactionsInRange: tx,
        payouts,
        pendingPayouts: { count: (payouts.pending?.count ?? 0) + (payouts.processing?.count ?? 0),
            net: (payouts.pending?.net ?? 0) + (payouts.processing?.net ?? 0) },
        revenueByMonth: monthSeries((key) => {
            const [y, m] = key.split('-').map(Number);
            return { value: revenueByMonth.find((r) => r._id.y === y && r._id.m === m)?.commission ?? 0 };
        }),
    };
}

/** Support: operations only. This function never reads money collections. */
async function supportView(range) {
    const [usersByRole, newByRole, verif, openDisputes, flagged, reviewQueue, audit] = await Promise.all([
        User.aggregate([{ $match: { role: { $in: ['creator', 'brand'] }, deletedAt: { $exists: false } } }, { $group: { _id: '$role', count: { $sum: 1 } } }]),
        User.aggregate([{ $match: { role: { $in: ['creator', 'brand'] }, ...within('createdAt', range) } }, { $group: { _id: '$role', count: { $sum: 1 } } }]),
        verificationsPending(),
        disputesByStage(),
        Message.countDocuments({ 'flags.0': { $exists: true } }),
        Campaign.countDocuments({ status: { $in: ['pending_review'] } }),
        // Support sees its own and the operational trail, never finance or admin-management actions.
        AdminAuditLog.find({ action: { $not: /^(admin\.|dispute\.decide|deal\.resolve|payment\.|payout\.|export\.|refund\.)/ } })
            .sort({ createdAt: -1 }).limit(10).select('action createdAt').lean(),
    ]);
    const total = kv(usersByRole); const verifBy = kv(verif);
    const pendingVerif = Object.values(verifBy).reduce((a, b) => a + b, 0);
    const openCount = Object.values(kv(openDisputes)).reduce((a, b) => a + b, 0);
    return {
        users: { creators: total.creator ?? 0, brands: total.brand ?? 0,
            newInRange: { creators: kv(newByRole).creator ?? 0, brands: kv(newByRole).brand ?? 0 } },
        verifications: { pending: pendingVerif, creators: verifBy.creator ?? 0, brands: verifBy.brand ?? 0 },
        disputes: { open: openCount, byStage: kv(openDisputes) },
        queues: { flaggedMessages: flagged, campaignsAwaitingReview: reviewQueue },
        alerts: [
            { key: 'verifications', label: 'Verifications awaiting review', count: pendingVerif, to: '/admin/verifications' },
            { key: 'disputes', label: 'Open disputes', count: openCount, to: '/admin/disputes' },
            { key: 'flagged', label: 'Flagged messages', count: flagged, to: '/admin/messages' },
            { key: 'review', label: 'Campaigns awaiting review', count: reviewQueue, to: '/admin/campaigns' },
        ].filter((a) => a.count > 0),
        recentActivity: audit.map((a) => ({ id: String(a._id), action: a.action, at: a.createdAt, by: 'Admin', detail: null })),
    };
}

/** Finance: money, payouts, and the cases that wait on a finance decision. */
async function financeView(range) {
    const [money, escrowReview, moneyDisputes, audit, failedPayments] = await Promise.all([
        moneyBlock(range),
        Deal.countDocuments({ 'escrow.needsAdminReview': true }),
        Dispute.countDocuments({ stage: { $in: ['resolution', 'settlement'] } }),
        AdminAuditLog.find({ action: /^(dispute\.|deal\.resolve|payment\.|payout\.|export\.|refund\.)/ })
            .sort({ createdAt: -1 }).limit(10).select('action createdAt').lean(),
        Transaction.countDocuments({ status: 'failed', ...within('createdAt', range) }),
    ]);
    return {
        payments: money,
        cases: { escrowNeedsReview: escrowReview, disputesAwaitingDecision: moneyDisputes },
        alerts: [
            { key: 'escrow', label: 'Collaborations whose escrow needs an admin decision', count: escrowReview, to: '/admin/finance' },
            { key: 'disputes', label: 'Disputes at resolution or settlement', count: moneyDisputes, to: '/admin/disputes' },
            { key: 'failedPayments', label: 'Failed payments in this period', count: failedPayments, to: '/admin/finance' },
            { key: 'failedPayouts', label: 'Failed payouts', count: money.payouts.failed?.count ?? 0, to: '/admin/finance' },
            { key: 'pendingPayouts', label: 'Payouts pending or processing', count: money.pendingPayouts.count, to: '/admin/finance' },
        ].filter((a) => a.count > 0),
        recentActivity: audit.map((a) => ({ id: String(a._id), action: a.action, at: a.createdAt, by: 'Admin', detail: null })),
    };
}

const VIEWS = { super: superView, support: supportView, finance: financeView };

export const getDashboard = catchAsync(async (req, res) => {
    const level = req.auth.adminLevel;
    const view = VIEWS[level];
    if (!view) throw ApiError.forbidden();
    const q = dashboardQuerySchema.safeParse(req.query);
    if (!q.success) throw ApiError.badRequest('Choose a valid date filter.');
    const parsed = q.data;
    const range = resolveRange(parsed);
    const data = await view(range);
    ok(res, {
        level,
        range: { key: range.range, from: range.from, to: range.to },
        // Be explicit about what the filter does and does not move, so a card is never misread.
        unavailable: ['supportTickets'],
        ...data,
    });
});