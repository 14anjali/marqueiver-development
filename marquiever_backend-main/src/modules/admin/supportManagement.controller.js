import mongoose from 'mongoose';
import { z } from 'zod';
import { catchAsync, ApiError } from '../../utils/apiError.js';
import { ok } from '../../utils/respond.js';
import { Ticket, User, CreatorProfile, BrandProfile, Deal, Campaign, Transaction, Payout } from '../../models/index.js';
import { recordAudit } from '../../middleware/audit.js';
import { notify } from '../notifications/notifications.service.js';
import {
    TICKET_STATUSES, TICKET_TRANSITIONS, TICKET_CATEGORIES, TICKET_PRIORITIES, MAX_MESSAGES, BODY_MAX,
} from '../support/ticket.config.js';

/**
 * Support & Ticket Management (Module 11) — admin side.
 *
 * Reuses the one `Ticket` collection the customer API writes. Nothing here creates
 * a second ticket: a Finance handoff flips `assignedTeam` on the same document.
 *
 * ── Who may do what (enforced here and on the routes; the menu only reflects it) ─
 *   super    everything
 *   support  read, reply publicly, note, assign, status, priority, hand off to Finance
 *   finance  read tickets *currently with Finance* (anything else is a 404), add internal
 *            notes, return to Support. No public reply, no status/priority/assign.
 *
 * While a ticket is with Finance, Support's own write actions (reply / assign / status /
 * priority) are refused with 409 WITH_FINANCE until it is returned — Super may always act.
 * That follows the brief's "returned to Support for customer communication"; it is flagged
 * as a product decision in the report.
 *
 * ── Money ──────────────────────────────────────────────────────────────────
 * The ticket shows a small read-only slice of Transaction/Payout: amount, date,
 * reference, status. Bank/UPI/PAN, gateway payloads and payout destinations are never
 * selected, so there is nothing to mask — they cannot leak. No call here reaches a
 * gateway, creates a refund or starts a payout.
 */

const OPEN_STATUSES = ['new', 'open', 'in_progress', 'pending'];
const oidRe = /^[a-f0-9]{24}$/i;
const oid = z.string().regex(oidRe, 'Invalid id');
const same = (a, b) => String(a) === String(b);
const toId = (v) => new mongoose.Types.ObjectId(String(v));
const levelOf = (req) => req.auth.adminLevel;
const isSuper = (req) => levelOf(req) === 'super';
const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** What this admin may see: Finance sees only what is currently with Finance. */
const scopeOf = (req) => (levelOf(req) === 'finance' ? { assignedTeam: 'finance' } : {});

/** Customer is waiting on us. Defined once so the card and the list agree. */
export const AWAITING_REPLY = { $expr: { $gt: ['$lastCustomerMessageAt', { $ifNull: ['$lastPublicReplyAt', new Date(0)] }] } };

/* ── schemas ─────────────────────────────────────────────────────────────── */
const note = z.string().trim().min(3, 'Add a note').max(BODY_MAX);
const requestId = z.string().trim().min(8).max(64).optional();
export const listQuerySchema = z.object({
    view: z.enum(['all', 'mine', 'unassigned', 'pending', 'closed', 'finance']).default('all'),
    q: z.string().trim().max(100).optional(),
    status: z.enum(TICKET_STATUSES).optional(),
    priority: z.enum([...TICKET_PRIORITIES, 'unset']).optional(),
    category: z.enum(TICKET_CATEGORIES).optional(),
    assignedTo: z.union([oid, z.literal('none')]).optional(),
    requesterRole: z.enum(['creator', 'brand']).optional(),
    from: z.string().refine((v) => !Number.isNaN(+new Date(v)), 'Invalid date').optional(),
    to: z.string().refine((v) => !Number.isNaN(+new Date(v)), 'Invalid date').optional(),
    sort: z.enum(['recent', 'oldest', 'created']).default('recent'),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
});
export const replySchema = z.object({ body: z.string().trim().min(1).max(BODY_MAX), requestId });
export const noteSchema = z.object({ body: note, requestId });
export const assignSchema = z.object({ assignee: oid.nullable() });
export const handoffSchema = z.object({ note, assignee: oid.optional() });
export const returnSchema = z.object({ note });
export const statusSchema = z.object({ status: z.enum(TICKET_STATUSES), note: z.string().trim().max(500).optional() });
export const prioritySchema = z.object({ priority: z.enum(TICKET_PRIORITIES).nullable() });

/* ── helpers ─────────────────────────────────────────────────────────────── */
const day = (s, end) => { const d = new Date(s); if (Number.isNaN(+d)) return null; if (end) d.setUTCHours(23, 59, 59, 999); return d; };
function dateRange(q) {
    const r = {}; const f = q.from && day(q.from); const t = q.to && day(q.to, true);
    if (f) r.$gte = f; if (t) r.$lte = t;
    return Object.keys(r).length ? r : null;
}

async function loadScoped(req, { forWrite = false } = {}) {
    if (!oidRe.test(req.params.id)) throw ApiError.notFound('Ticket not found');
    const t = await Ticket.findOne({ _id: req.params.id, ...scopeOf(req) });
    if (!t) throw ApiError.notFound('Ticket not found');
    if (forWrite && t.assignedTeam === 'finance' && !isSuper(req) && levelOf(req) !== 'finance') {
        throw new ApiError(409, 'WITH_FINANCE', 'This ticket is with Finance. It can be worked on again once Finance returns it to Support.');
    }
    return t;
}
const snap = (t) => ({ status: t.status, priority: t.priority ?? null, assignedTeam: t.assignedTeam, assignedTo: t.assignedTo ? String(t.assignedTo) : null });

async function audit(req, action, before, after, t) {
    await recordAudit({ actor: req.auth.sub, action: `ticket.${action}`, entityType: 'Ticket', entityId: t._id, before, after, ip: req.ip });
}
const safeNotify = async (p) => { try { await notify(p); return 'sent'; } catch { return 'failed'; } };

async function adminsOf(levels) {
    return User.find({
        role: 'admin', adminLevel: { $in: levels },
        adminApprovalStatus: { $ne: 'pending' }, adminStatus: { $nin: ['inactive', 'suspended'] },
    }).select('adminName email adminLevel').limit(50).lean();
}
async function requireAdmin(id, levels, label) {
    const u = await User.findOne({
        _id: id, role: 'admin', adminLevel: { $in: levels },
        adminApprovalStatus: { $ne: 'pending' }, adminStatus: { $nin: ['inactive', 'suspended'] },
    }).select('adminName adminLevel').lean();
    if (!u) throw ApiError.badRequest(`That ${label} admin is not available.`);
    return u;
}

async function namesFor(userIds) {
    const ids = [...new Set(userIds.filter(Boolean).map(String))];
    if (!ids.length) return new Map();
    const [users, creators, brands] = await Promise.all([
        User.find({ _id: { $in: ids } }).select('adminName email role adminLevel').lean(),
        CreatorProfile.find({ user: { $in: ids } }).select('user displayName').lean(),
        BrandProfile.find({ user: { $in: ids } }).select('user companyName').lean(),
    ]);
    const m = new Map();
    for (const u of users) m.set(String(u._id), { id: String(u._id), name: u.adminName ?? null, email: u.email ?? null, role: u.role, level: u.adminLevel ?? null });
    for (const c of creators) m.get(String(c.user)) && (m.get(String(c.user)).name = c.displayName);
    for (const b of brands) m.get(String(b.user)) && (m.get(String(b.user)).name = b.companyName);
    return m;
}
const person = (m, id) => (id ? (m.get(String(id)) ?? { id: String(id), name: null }) : null);
const profilePath = (p) => (p?.role === 'creator' ? `/admin/users/creators/${p.id}` : p?.role === 'brand' ? `/admin/users/brands/${p.id}` : null);

const row = (t, m) => ({
    id: String(t._id), ticketNumber: t.ticketNumber, subject: t.subject, category: t.category,
    priority: t.priority ?? null, status: t.status,
    requester: { ...person(m, t.requester), role: t.requesterRole },
    assignedTeam: t.assignedTeam, assignedTo: person(m, t.assignedTo),
    awaitingReply: Boolean(t.lastCustomerMessageAt && (!t.lastPublicReplyAt || t.lastCustomerMessageAt > t.lastPublicReplyAt) && OPEN_STATUSES.includes(t.status)),
    createdAt: t.createdAt, updatedAt: t.updatedAt, lastActivityAt: t.lastActivityAt,
});

/* ── summary ─────────────────────────────────────────────────────────────── */
export const getSummary = catchAsync(async (req, res) => {
    const parsed = listQuerySchema.pick({ from: true, to: true }).safeParse(req.query);
    if (!parsed.success) throw ApiError.badRequest('Invalid date range', parsed.error.flatten());
    const q = parsed.data;
    const range = dateRange(q);
    const base = { ...scopeOf(req), ...(range ? { createdAt: range } : {}) };
    const [total, byStatus, byCategory, byAssignee, awaitingFinance, attention, recent] = await Promise.all([
        Ticket.countDocuments(base),
        Ticket.aggregate([{ $match: base }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
        Ticket.aggregate([{ $match: base }, { $group: { _id: '$category', n: { $sum: 1 } } }]),
        Ticket.aggregate([{ $match: { ...base, status: { $in: OPEN_STATUSES } } }, { $group: { _id: '$assignedTo', n: { $sum: 1 } } }]),
        Ticket.countDocuments({ ...base, assignedTeam: 'finance', status: { $in: OPEN_STATUSES } }),
        Ticket.countDocuments({ ...base, status: { $in: OPEN_STATUSES }, ...AWAITING_REPLY }),
        Ticket.find(base).select('ticketNumber subject status lastActivityAt requester requesterRole assignedTeam')
            .sort({ lastActivityAt: -1 }).limit(8).lean(),
    ]);
    const statusCounts = Object.fromEntries(TICKET_STATUSES.map((s) => [s, 0]));
    for (const r of byStatus) if (r._id in statusCounts) statusCounts[r._id] = r.n;
    const m = await namesFor([...byAssignee.map((a) => a._id), ...recent.map((r) => r.requester)]);
    ok(res, {
        total, byStatus: statusCounts,
        byCategory: byCategory.map((r) => ({ category: r._id, count: r.n })).sort((a, b) => b.count - a.count),
        assignment: byAssignee.map((a) => ({ admin: person(m, a._id), open: a.n })).sort((a, b) => b.open - a.open),
        awaitingFinance, requiringAttention: attention,
        recent: recent.map((r) => ({ id: String(r._id), ticketNumber: r.ticketNumber, subject: r.subject, status: r.status,
            requester: { ...person(m, r.requester), role: r.requesterRole }, assignedTeam: r.assignedTeam, at: r.lastActivityAt })),
        definitions: { requiringAttention: 'Open tickets whose latest customer message has no public reply after it.' },
    });
});

/* ── list ────────────────────────────────────────────────────────────────── */
export const listTickets = catchAsync(async (req, res) => {
    const parsed = listQuerySchema.safeParse(req.query);
    if (!parsed.success) throw ApiError.badRequest('Invalid filters', parsed.error.flatten());
    const q = parsed.data;
    const and = [scopeOf(req)];
    const me = toId(req.auth.sub);
    if (q.view === 'mine') and.push({ assignedTo: me });
    if (q.view === 'unassigned') and.push({ assignedTo: null, assignedTeam: 'support', status: { $in: OPEN_STATUSES } });
    if (q.view === 'pending') and.push({ status: 'pending' });
    if (q.view === 'closed') and.push({ status: { $in: ['resolved', 'closed'] } });
    if (q.view === 'finance') and.push({ assignedTeam: 'finance' });
    if (q.status) and.push({ status: q.status });
    if (q.priority) and.push({ priority: q.priority === 'unset' ? null : q.priority });
    if (q.category) and.push({ category: q.category });
    if (q.requesterRole) and.push({ requesterRole: q.requesterRole });
    if (q.assignedTo) and.push({ assignedTo: q.assignedTo === 'none' ? null : toId(q.assignedTo) });
    const range = dateRange(q); if (range) and.push({ createdAt: range });
    if (q.q) {
        const rx = new RegExp(esc(q.q), 'i');
        const [c, b] = await Promise.all([
            CreatorProfile.find({ displayName: rx }).select('user').limit(300).lean(),
            BrandProfile.find({ companyName: rx }).select('user').limit(300).lean(),
        ]);
        and.push({ $or: [{ ticketNumber: rx }, { subject: rx }, { requester: { $in: [...c, ...b].map((x) => x.user) } }] });
    }
    const filter = { $and: and };
    const sort = q.sort === 'oldest' ? { lastActivityAt: 1 } : q.sort === 'created' ? { createdAt: -1 } : { lastActivityAt: -1 };
    const [rows, total] = await Promise.all([
        Ticket.find(filter).select('-messages -history').sort(sort).skip((q.page - 1) * q.limit).limit(q.limit).lean(),
        Ticket.countDocuments(filter),
    ]);
    const m = await namesFor(rows.flatMap((r) => [r.requester, r.assignedTo]));
    ok(res, rows.map((r) => row(r, m)), { page: q.page, limit: q.limit, total, pages: Math.max(1, Math.ceil(total / q.limit)) });
});

/* ── detail ──────────────────────────────────────────────────────────────── */
async function financialContext(t) {
    const or = [];
    if (t.links?.transaction) or.push({ _id: t.links.transaction });
    if (t.links?.deal) or.push({ deal: t.links.deal });
    if (!or.length) return { available: false, transactions: [], payouts: [] };
    const [txns, payouts] = await Promise.all([
        Transaction.find({ $or: or }).select('type status amount tranche gatewayRef createdAt').sort({ createdAt: -1 }).limit(20).lean(),
        t.links?.deal ? Payout.find({ deal: t.links.deal }).select('status completedAt initiatedAt').sort({ initiatedAt: -1 }).limit(10).lean() : [],
    ]);
    return {
        available: true,
        transactions: txns.map((x) => ({
            id: String(x._id), reference: x.gatewayRef ?? null, type: x.type, status: x.status, tranche: x.tranche ?? null,
            amountPaise: Math.round(Number(x.amount) * 100), amount: x.amount, date: x.createdAt,
            isRefund: x.type === 'refund',
        })),
        payouts: payouts.map((p) => ({ id: String(p._id), status: p.status, date: p.completedAt ?? p.initiatedAt })),
        note: 'Read-only. Bank, UPI, PAN and gateway details are never included.',
    };
}

function capabilities(req, t) {
    const lvl = levelOf(req); const sup = lvl === 'super';
    const withFin = t.assignedTeam === 'finance';
    const ops = (lvl === 'support' || sup) && (!withFin || sup);
    const open = t.status !== 'closed';
    return {
        reply: ops && open,
        note: open && (lvl !== 'finance' || withFin),
        assign: ops && open,
        status: ops && TICKET_TRANSITIONS[t.status].length > 0,
        priority: ops && open,
        handoffFinance: (lvl === 'support' || sup) && !withFin && open,
        returnToSupport: (lvl === 'finance' || sup) && withFin,
        transitions: ops ? TICKET_TRANSITIONS[t.status] : [],
    };
}

export const getTicket = catchAsync(async (req, res) => {
    const t = await loadScoped(req);
    const lean = t.toObject();
    const linkIds = lean.links ?? {};
    const [deal, campaign, fin] = await Promise.all([
        linkIds.deal ? Deal.findById(linkIds.deal).select('title state').lean() : null,
        linkIds.campaign ? Campaign.findById(linkIds.campaign).select('title status').lean() : null,
        financialContext(lean),
    ]);
    const m = await namesFor([lean.requester, lean.assignedTo, lean.handoff?.fromAssignee,
        ...lean.messages.map((x) => x.author), ...lean.history.map((x) => x.by)]);
    const requester = { ...person(m, lean.requester), role: lean.requesterRole };
    ok(res, {
        ...row(lean, m), description: lean.description,
        requester: { ...requester, profilePath: profilePath(requester) },
        links: {
            deal: deal ? { id: String(deal._id), title: deal.title, state: deal.state, path: `/admin/collaborations/${deal._id}` } : null,
            campaign: campaign ? { id: String(campaign._id), title: campaign.title, status: campaign.status, path: `/admin/campaigns/${campaign._id}` } : null,
            transaction: linkIds.transaction ? { id: String(linkIds.transaction) } : null,
        },
        handoff: lean.handoff?.at ? { at: lean.handoff.at, by: person(m, lean.handoff.by), fromAssignee: person(m, lean.handoff.fromAssignee) } : null,
        messages: lean.messages.map((x) => ({
            id: String(x._id), kind: x.kind, body: x.body, createdAt: x.createdAt,
            author: { ...person(m, x.author), role: x.authorRole, level: x.authorLevel ?? null },
        })),
        history: lean.history.map((h) => ({ id: String(h._id), action: h.action, from: h.from ?? null, to: h.to ?? null,
            note: h.note ?? null, at: h.at, by: person(m, h.by), byRole: h.byRole ?? null })),
        financialContext: fin,
        can: capabilities(req, lean),
    });
});

/* ── mutations ───────────────────────────────────────────────────────────── */
const noticeId = (t) => ({ ticketId: String(t._id), ticketNumber: t.ticketNumber });

async function postMessage(req, res, kind) {
    const t = await loadScoped(req, { forWrite: kind === 'public_reply' });
    if (t.status === 'closed') throw ApiError.unprocessable('This ticket is closed.');
    if (t.messages.length >= MAX_MESSAGES) throw ApiError.unprocessable('This ticket has reached its message limit.');
    const { body, requestId: rid } = req.body;
    if (rid && t.messages.some((x) => x.requestId === rid && same(x.author, req.auth.sub))) {
        return ok(res, { duplicate: true, id: String(t.messages.find((x) => x.requestId === rid)._id) });
    }
    const now = new Date();
    const msg = { _id: new mongoose.Types.ObjectId(), kind, author: toId(req.auth.sub), authorRole: 'admin', authorLevel: levelOf(req), body, createdAt: now, ...(rid ? { requestId: rid } : {}) };
    const set = { lastActivityAt: now, ...(kind === 'public_reply' ? { lastPublicReplyAt: now } : {}) };
    const updated = await Ticket.findOneAndUpdate(
        { _id: t._id, status: { $ne: 'closed' }, ...(rid ? { 'messages.requestId': { $ne: rid } } : {}) },
        { $set: set, $push: { messages: msg, history: { action: kind, by: req.auth.sub, byRole: levelOf(req), at: now } } }, { new: true });
    if (!updated) throw new ApiError(409, 'CONFLICT', 'This ticket just changed. Refresh and try again.');
    await audit(req, kind === 'public_reply' ? 'public_reply' : 'internal_note', snap(t), snap(updated), t);

    let notification = 'not_sent';
    if (kind === 'public_reply') {
        // The thread is the delivery; the notification is a pointer to it. Its failure is
        // reported, not hidden, and never undoes a reply that is already saved.
        notification = await safeNotify({ user: t.requester, type: 'ticket_reply', title: `Marqueiver Support replied to ${t.ticketNumber}`,
            body: 'Open the ticket to read the reply.', data: noticeId(t) });
    } else if (levelOf(req) === 'finance' && t.handoff?.fromAssignee) {
        notification = await safeNotify({ user: t.handoff.fromAssignee, type: 'ticket_finance_note', title: `Finance added a note on ${t.ticketNumber}`,
            body: t.subject, data: noticeId(t) });
    }
    ok(res, { id: String(msg._id), kind, createdAt: now, notification });
}
export const reply = catchAsync(async (req, res) => postMessage(req, res, 'public_reply'));
export const addNote = catchAsync(async (req, res) => postMessage(req, res, 'internal_note'));

export const assign = catchAsync(async (req, res) => {
    const t = await loadScoped(req, { forWrite: true });
    if (t.status === 'closed') throw ApiError.unprocessable('This ticket is closed.');
    const target = req.body.assignee;
    if (t.assignedTeam === 'finance' && !isSuper(req)) throw ApiError.forbidden('Only a Super Admin can reassign a ticket while it is with Finance.');
    const who = target ? await requireAdmin(target, t.assignedTeam === 'finance' ? ['finance'] : ['support', 'super'], t.assignedTeam) : null;
    if (same(t.assignedTo, target)) throw new ApiError(409, 'CONFLICT', 'The ticket is already assigned to that admin.');
    const now = new Date();
    const updated = await Ticket.findOneAndUpdate(
        { _id: t._id, assignedTeam: t.assignedTeam, status: { $ne: 'closed' } },
        { $set: { assignedTo: target ? toId(target) : null, lastActivityAt: now },
          $push: { history: { action: target ? 'assigned' : 'unassigned', by: req.auth.sub, byRole: levelOf(req),
            from: t.assignedTo ? String(t.assignedTo) : null, to: target ?? null, at: now } } }, { new: true });
    if (!updated) throw new ApiError(409, 'CONFLICT', 'This ticket just changed. Refresh and try again.');
    await audit(req, target ? 'assigned' : 'unassigned', snap(t), snap(updated), t);
    let notification = 'not_sent';
    if (target && !same(target, req.auth.sub)) {
        notification = await safeNotify({ user: target, type: 'ticket_assigned', title: `Ticket ${t.ticketNumber} was assigned to you`, body: t.subject, data: noticeId(t) });
    }
    ok(res, { id: String(t._id), assignedTo: who ? { id: String(target), name: who.adminName ?? null } : null, notification });
});

export const handoffFinance = catchAsync(async (req, res) => {
    const t = await loadScoped(req);
    if (levelOf(req) === 'finance') throw ApiError.forbidden();
    if (t.status === 'closed') throw ApiError.unprocessable('A closed ticket cannot be handed off.');
    const { note: text, assignee } = req.body;
    const who = assignee ? await requireAdmin(assignee, ['finance'], 'finance') : null;
    const now = new Date();
    const msg = { _id: new mongoose.Types.ObjectId(), kind: 'internal_note', author: toId(req.auth.sub), authorRole: 'admin', authorLevel: levelOf(req), body: text, createdAt: now };
    // One writer: only a ticket still with Support can be handed off, so a double click or
    // two admins at once produce exactly one handoff and the loser gets a 409.
    const updated = await Ticket.findOneAndUpdate(
        { _id: t._id, assignedTeam: 'support', status: { $ne: 'closed' } },
        { $set: { assignedTeam: 'finance', assignedTo: assignee ? toId(assignee) : null, lastActivityAt: now,
                handoff: { fromAssignee: t.assignedTo ?? undefined, at: now, by: toId(req.auth.sub) } },
          $push: { messages: msg, history: { action: 'handoff_finance', by: req.auth.sub, byRole: levelOf(req), from: 'support', to: 'finance', note: text, at: now } } },
        { new: true });
    if (!updated) throw new ApiError(409, 'ALREADY_WITH_FINANCE', 'This ticket is already with Finance.');
    await audit(req, 'handoff_finance', snap(t), snap(updated), t);
    const targets = who ? [{ _id: assignee }] : await adminsOf(['finance']);
    const results = await Promise.all(targets.map((a) => safeNotify({ user: a._id, type: 'ticket_handoff', title: `Ticket ${t.ticketNumber} was handed to Finance`, body: t.subject, data: noticeId(t) })));
    ok(res, { id: String(t._id), ticketNumber: t.ticketNumber, assignedTeam: 'finance', notification: results.every((r) => r === 'sent') ? 'sent' : 'failed' });
});

export const returnToSupport = catchAsync(async (req, res) => {
    const t = await loadScoped(req);
    if (!['finance', 'super'].includes(levelOf(req))) throw ApiError.forbidden();
    const text = req.body.note;
    const now = new Date();
    const back = t.handoff?.fromAssignee ?? null;
    const msg = { _id: new mongoose.Types.ObjectId(), kind: 'internal_note', author: toId(req.auth.sub), authorRole: 'admin', authorLevel: levelOf(req), body: text, createdAt: now };
    const updated = await Ticket.findOneAndUpdate(
        { _id: t._id, assignedTeam: 'finance' },
        { $set: { assignedTeam: 'support', assignedTo: back, lastActivityAt: now },
          $push: { messages: msg, history: { action: 'returned_to_support', by: req.auth.sub, byRole: levelOf(req), from: 'finance', to: 'support', note: text, at: now } } },
        { new: true });
    if (!updated) throw new ApiError(409, 'CONFLICT', 'This ticket is no longer with Finance.');
    await audit(req, 'returned_to_support', snap(t), snap(updated), t);
    const targets = back ? [{ _id: back }] : await adminsOf(['support']);
    const results = await Promise.all(targets.map((a) => safeNotify({ user: a._id, type: 'ticket_returned', title: `Finance returned ${t.ticketNumber} to Support`, body: t.subject, data: noticeId(t) })));
    ok(res, { id: String(t._id), assignedTeam: 'support', assignedTo: back ? String(back) : null, notification: results.every((r) => r === 'sent') ? 'sent' : 'failed' });
});

export const changeStatus = catchAsync(async (req, res) => {
    const t = await loadScoped(req, { forWrite: true });
    const to = req.body.status;
    if (to === t.status) throw new ApiError(409, 'CONFLICT', `The ticket is already ${to}.`);
    if (!TICKET_TRANSITIONS[t.status].includes(to)) {
        throw ApiError.unprocessable(`A ${t.status.replace('_', ' ')} ticket cannot move to ${to.replace('_', ' ')}.`);
    }
    const now = new Date();
    const updated = await Ticket.findOneAndUpdate(
        { _id: t._id, status: t.status },
        { $set: { status: to, lastActivityAt: now, ...(to === 'resolved' ? { resolvedAt: now } : {}), ...(to === 'closed' ? { closedAt: now } : {}) },
          $push: { history: { action: 'status_changed', by: req.auth.sub, byRole: levelOf(req), from: t.status, to, note: req.body.note, at: now } } },
        { new: true });
    if (!updated) throw new ApiError(409, 'CONFLICT', 'The ticket status changed meanwhile. Refresh and try again.');
    await audit(req, 'status_changed', snap(t), { ...snap(updated), note: req.body.note }, t);
    const notification = await safeNotify({ user: t.requester, type: 'ticket_status', title: `Ticket ${t.ticketNumber} is now ${to.replace('_', ' ')}`,
        body: 'Open the ticket to see the details.', data: noticeId(t) });
    ok(res, { id: String(t._id), status: to, notification });
});

export const changePriority = catchAsync(async (req, res) => {
    const t = await loadScoped(req, { forWrite: true });
    if (t.status === 'closed') throw ApiError.unprocessable('This ticket is closed.');
    const to = req.body.priority;
    if ((t.priority ?? null) === to) throw new ApiError(409, 'CONFLICT', 'That priority is already set.');
    const now = new Date();
    const updated = await Ticket.findOneAndUpdate(
        { _id: t._id, status: { $ne: 'closed' } },
        { $set: { priority: to, lastActivityAt: now },
          $push: { history: { action: 'priority_changed', by: req.auth.sub, byRole: levelOf(req), from: t.priority ?? 'unset', to: to ?? 'unset', at: now } } }, { new: true });
    if (!updated) throw new ApiError(409, 'CONFLICT', 'This ticket just changed. Refresh and try again.');
    await audit(req, 'priority_changed', snap(t), snap(updated), t);
    ok(res, { id: String(t._id), priority: to });
});

/** Admins a ticket can be assigned to. Support/Super only; Finance has no assignment actions. */
export const listAssignable = catchAsync(async (_req, res) => {
    const [sup, fin] = await Promise.all([adminsOf(['support', 'super']), adminsOf(['finance'])]);
    const f = (a) => ({ id: String(a._id), name: a.adminName ?? a.email ?? 'Admin', level: a.adminLevel });
    ok(res, { support: sup.map(f), finance: fin.map(f) });
});