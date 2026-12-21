import mongoose from 'mongoose';
import { z } from 'zod';
import { catchAsync, ApiError } from '../../utils/apiError.js';
import { ok } from '../../utils/respond.js';
import {
    Dispute, DISPUTE_REASONS, DISPUTE_REASON_LABELS, DISPUTE_STAGES, DISPUTE_STAGE_LABELS, OPEN_STAGES,
    User, CreatorProfile, BrandProfile, Deal, Campaign, Transaction, Payout, Ticket,
} from '../../models/index.js';
import { recordAudit } from '../../middleware/audit.js';
import { notify } from '../notifications/notifications.service.js';
import { advanceDispute } from '../deals/disputes.service.js';

/**
 * Disputes management (Module 12) — admin side.
 *
 * Reuses the one `Dispute` collection the collaboration flow already writes, its
 * existing seven stages and its existing `advanceDispute` service. Nothing here
 * invents a status, a resolution category or a penalty.
 *
 * What this module does NOT do, on purpose: record a determination. That is
 * `POST /api/admin/disputes/:id/decide` (Finance) — it moves escrow through the
 * existing deal state machine, i.e. it is a refund/payout decision, which this
 * module may not make. Here an *investigation outcome* is a private note.
 *
 * Reports: the platform has no user-reporting feature (no model, route or UI), so
 * there is nothing to manage and nothing was invented.
 *
 * ── Who may do what ──
 *   super    everything
 *   support  read, note, assign, advance stage (review / evidence_review), refer to Finance
 *   finance  read disputes currently with Finance (others are a 404), private notes,
 *            return to Support. No stage moves, no assignment.
 * While a dispute is with Finance, Support's write actions are refused (409) until it is
 * returned; Super may always act. Product decision — flagged in the report.
 *
 * ── Money & evidence ──
 * Only amount / date / reference / status are selected from Transaction and Payout;
 * gateway payloads, bank, UPI and PAN are never selected. Exhibit URLs go to Support,
 * Super and Finance-with-the-case only; customers never see anything added here.
 */

const oidRe = /^[a-f0-9]{24}$/i;
const oid = z.string().regex(oidRe, 'Invalid id');
const same = (a, b) => String(a) === String(b);
const toId = (v) => new mongoose.Types.ObjectId(String(v));
const levelOf = (req) => req.auth.adminLevel;
const isSuper = (req) => levelOf(req) === 'super';
const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const scopeOf = (req) => (levelOf(req) === 'finance' ? { assignedTeam: 'finance' } : {});
const refOf = (d) => `DSP-${String(d._id).slice(-8).toUpperCase()}`;

const note = z.string().trim().min(3, 'Add a note').max(4000);
export const listQuerySchema = z.object({
    view: z.enum(['all', 'open', 'mine', 'unassigned', 'finance', 'closed']).default('open'),
    q: z.string().trim().max(100).optional(),
    stage: z.enum(DISPUTE_STAGES).optional(),
    reason: z.enum(DISPUTE_REASONS).optional(),
    raisedByRole: z.enum(['creator', 'brand']).optional(),
    assignedTo: z.union([oid, z.literal('none')]).optional(),
    from: z.string().refine((v) => !Number.isNaN(+new Date(v)), 'Invalid date').optional(),
    to: z.string().refine((v) => !Number.isNaN(+new Date(v)), 'Invalid date').optional(),
    sort: z.enum(['oldest', 'newest', 'updated']).default('oldest'),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
});
export const noteSchema = z.object({ body: note, kind: z.enum(['note', 'outcome']).default('note'), requestId: z.string().trim().min(8).max(64).optional() });
export const assignSchema = z.object({ assignee: oid.nullable() });
export const referSchema = z.object({ note, assignee: oid.optional() });
export const returnSchema = z.object({ note });
export const advanceSchema = z.object({ to: z.enum(['review', 'evidence_review']), note: z.string().trim().max(2000).optional() });

const dateRange = (q) => {
    const r = {}; if (q.from) r.$gte = new Date(q.from);
    if (q.to) { const d = new Date(q.to); d.setUTCHours(23, 59, 59, 999); r.$lte = d; }
    return Object.keys(r).length ? r : null;
};

async function namesFor(ids) {
    const list = [...new Set(ids.filter(Boolean).map(String))];
    if (!list.length) return new Map();
    const [users, creators, brands] = await Promise.all([
        User.find({ _id: { $in: list } }).select('adminName role adminLevel').lean(),
        CreatorProfile.find({ user: { $in: list } }).select('user displayName').lean(),
        BrandProfile.find({ user: { $in: list } }).select('user companyName').lean(),
    ]);
    const m = new Map();
    for (const u of users) m.set(String(u._id), { id: String(u._id), name: u.adminName ?? null, role: u.role, level: u.adminLevel ?? null });
    for (const c of creators) m.get(String(c.user)) && (m.get(String(c.user)).name = c.displayName);
    for (const b of brands) m.get(String(b.user)) && (m.get(String(b.user)).name = b.companyName);
    return m;
}
const person = (m, id) => (id ? (m.get(String(id)) ?? { id: String(id), name: null }) : null);
const profilePath = (p) => (p?.role === 'creator' ? `/admin/users/creators/${p.id}` : p?.role === 'brand' ? `/admin/users/brands/${p.id}` : null);

async function loadScoped(req, { forWrite = false } = {}) {
    if (!oidRe.test(req.params.id)) throw ApiError.notFound('Dispute not found');
    const d = await Dispute.findOne({ _id: req.params.id, ...scopeOf(req) });
    if (!d) throw ApiError.notFound('Dispute not found');
    if (forWrite && d.assignedTeam === 'finance' && levelOf(req) === 'support') {
        throw new ApiError(409, 'WITH_FINANCE', 'This dispute is with Finance. It can be worked on again once Finance returns it to Support.');
    }
    return d;
}
const snap = (d) => ({ stage: d.stage, assignedTeam: d.assignedTeam ?? 'support', assignedTo: d.assignedTo ? String(d.assignedTo) : null });
const audit = (req, action, before, after, d) => recordAudit({ actor: req.auth.sub, action: `dispute.${action}`, entityType: 'Dispute', entityId: d._id, before, after, ip: req.ip });
const safeNotify = async (p) => { try { await notify(p); return 'sent'; } catch { return 'failed'; } };
const adminsOf = (levels) => User.find({ role: 'admin', adminLevel: { $in: levels }, adminApprovalStatus: { $ne: 'pending' }, adminStatus: { $nin: ['inactive', 'suspended'] } }).select('adminName adminLevel').limit(50).lean();
async function requireAdmin(id, levels) {
    const u = await User.findOne({ _id: id, role: 'admin', adminLevel: { $in: levels }, adminApprovalStatus: { $ne: 'pending' }, adminStatus: { $nin: ['inactive', 'suspended'] } }).select('adminName adminLevel').lean();
    if (!u) throw ApiError.badRequest('That admin is not available.');
    return u;
}

const row = (d, m, deals) => ({
    id: String(d._id), ref: refOf(d), reason: d.reason, reasonLabel: DISPUTE_REASON_LABELS[d.reason] ?? d.reason,
    stage: d.stage, stageLabel: DISPUTE_STAGE_LABELS[d.stage] ?? d.stage, open: Boolean(d.open),
    raisedBy: { ...person(m, d.raisedBy), role: d.raisedByRole }, against: person(m, d.against),
    deal: deals.get(String(d.deal)) ?? { id: String(d.deal), title: null },
    assignedTeam: d.assignedTeam ?? 'support', assignedTo: person(m, d.assignedTo),
    createdAt: d.createdAt, updatedAt: d.updatedAt,
});
async function dealsFor(rows) {
    const ids = [...new Set(rows.map((r) => String(r.deal)))];
    const deals = ids.length ? await Deal.find({ _id: { $in: ids } }).select('title state').lean() : [];
    return new Map(deals.map((x) => [String(x._id), { id: String(x._id), title: x.title, state: x.state, path: `/admin/collaborations/${x._id}` }]));
}

/* ── summary ─────────────────────────────────────────────────────────────── */
export const getSummary = catchAsync(async (req, res) => {
    const p = listQuerySchema.pick({ from: true, to: true }).safeParse(req.query);
    if (!p.success) throw ApiError.badRequest('Invalid date range', p.error.flatten());
    const range = dateRange(p.data);
    const base = { ...scopeOf(req), ...(range ? { createdAt: range } : {}) };
    const [total, open, byStage, byReason, byAssignee, withFinance, unassigned, recent] = await Promise.all([
        Dispute.countDocuments(base),
        Dispute.countDocuments({ ...base, open: true }),
        Dispute.aggregate([{ $match: base }, { $group: { _id: '$stage', n: { $sum: 1 } } }]),
        Dispute.aggregate([{ $match: base }, { $group: { _id: '$reason', n: { $sum: 1 } } }]),
        Dispute.aggregate([{ $match: { ...base, open: true } }, { $group: { _id: '$assignedTo', n: { $sum: 1 } } }]),
        Dispute.countDocuments({ ...base, open: true, assignedTeam: 'finance' }),
        Dispute.countDocuments({ ...base, open: true, assignedTo: null }),
        Dispute.find(base).select('reason stage raisedBy raisedByRole deal updatedAt assignedTeam').sort({ updatedAt: -1 }).limit(8).lean(),
    ]);
    const stages = Object.fromEntries(DISPUTE_STAGES.map((s) => [s, 0]));
    for (const r of byStage) if (r._id in stages) stages[r._id] = r.n;
    const m = await namesFor([...byAssignee.map((a) => a._id), ...recent.map((r) => r.raisedBy)]);
    const deals = await dealsFor(recent);
    ok(res, {
        total, open, closed: total - open, byStage: stages, withFinance, unassigned,
        byReason: byReason.map((r) => ({ reason: r._id, label: DISPUTE_REASON_LABELS[r._id] ?? r._id, count: r.n })).sort((a, b) => b.count - a.count),
        assignment: byAssignee.map((a) => ({ admin: person(m, a._id), open: a.n })).sort((a, b) => b.open - a.open),
        recent: recent.map((r) => ({ id: String(r._id), ref: refOf(r), reasonLabel: DISPUTE_REASON_LABELS[r.reason] ?? r.reason, stage: r.stage,
            raisedBy: { ...person(m, r.raisedBy), role: r.raisedByRole }, deal: deals.get(String(r.deal))?.title ?? null, at: r.updatedAt })),
        reports: { available: false, reason: 'The platform has no user-reporting feature, so there are no reports to manage.' },
    });
});

/* ── list ────────────────────────────────────────────────────────────────── */
export const listDisputes = catchAsync(async (req, res) => {
    const parsed = listQuerySchema.safeParse(req.query);
    if (!parsed.success) throw ApiError.badRequest('Invalid filters', parsed.error.flatten());
    const q = parsed.data; const and = [scopeOf(req)];
    if (q.view === 'open') and.push({ open: true });
    if (q.view === 'closed') and.push({ open: false });
    if (q.view === 'mine') and.push({ assignedTo: toId(req.auth.sub) });
    if (q.view === 'unassigned') and.push({ open: true, assignedTo: null, assignedTeam: 'support' });
    if (q.view === 'finance') and.push({ assignedTeam: 'finance' });
    if (q.stage) and.push({ stage: q.stage });
    if (q.reason) and.push({ reason: q.reason });
    if (q.raisedByRole) and.push({ raisedByRole: q.raisedByRole });
    if (q.assignedTo) and.push({ assignedTo: q.assignedTo === 'none' ? null : toId(q.assignedTo) });
    const range = dateRange(q); if (range) and.push({ createdAt: range });
    if (q.q) {
        const rx = new RegExp(esc(q.q), 'i');
        const [c, b, deals] = await Promise.all([
            CreatorProfile.find({ displayName: rx }).select('user').limit(300).lean(),
            BrandProfile.find({ companyName: rx }).select('user').limit(300).lean(),
            Deal.find({ title: rx }).select('_id').limit(300).lean(),
        ]);
        const people = [...c, ...b].map((x) => x.user);
        const or = [{ deal: { $in: deals.map((x) => x._id) } }, { raisedBy: { $in: people } }, { against: { $in: people } }];
        const suffix = q.q.replace(/^dsp-/i, '');
        if (/^[a-f0-9]{4,24}$/i.test(suffix)) or.push({ $expr: { $regexMatch: { input: { $toString: '$_id' }, regex: `${suffix.toLowerCase()}$` } } });
        and.push({ $or: or });
    }
    const filter = { $and: and };
    const sort = q.sort === 'newest' ? { createdAt: -1 } : q.sort === 'updated' ? { updatedAt: -1 } : { createdAt: 1 };
    const [rows, total] = await Promise.all([
        Dispute.find(filter).select('-adminNotes -adminActivity -stages -exhibits -detail -desiredOutcome').sort(sort).skip((q.page - 1) * q.limit).limit(q.limit).lean(),
        Dispute.countDocuments(filter),
    ]);
    const [m, deals] = await Promise.all([namesFor(rows.flatMap((r) => [r.raisedBy, r.against, r.assignedTo])), dealsFor(rows)]);
    ok(res, rows.map((r) => row(r, m, deals)), { page: q.page, limit: q.limit, total, pages: Math.max(1, Math.ceil(total / q.limit)) });
});

/* ── detail ──────────────────────────────────────────────────────────────── */
async function financialContext(d) {
    const [txns, payouts] = await Promise.all([
        Transaction.find({ deal: d.deal }).select('type status amount tranche gatewayRef createdAt').sort({ createdAt: -1 }).limit(20).lean(),
        Payout.find({ deal: d.deal }).select('status completedAt initiatedAt').sort({ initiatedAt: -1 }).limit(10).lean(),
    ]);
    return {
        heldAmount: d.holdSnapshot?.escrowAmount ?? null,
        transactions: txns.map((x) => ({ id: String(x._id), reference: x.gatewayRef ?? null, type: x.type, status: x.status, tranche: x.tranche ?? null, amount: x.amount, date: x.createdAt, isRefund: x.type === 'refund' })),
        payouts: payouts.map((p) => ({ id: String(p._id), status: p.status, date: p.completedAt ?? p.initiatedAt })),
        note: 'Read-only. Bank, UPI, PAN and gateway details are never included.',
    };
}
function capabilities(req, d) {
    const lvl = levelOf(req); const sup = lvl === 'super'; const withFin = (d.assignedTeam ?? 'support') === 'finance';
    const ops = (lvl === 'support' || sup) && (!withFin || sup); const live = Boolean(d.open);
    const idx = DISPUTE_STAGES.indexOf(d.stage);
    return {
        note: live && (lvl !== 'finance' || withFin), assign: ops && live,
        advanceTo: ops && live ? ['review', 'evidence_review'].filter((s) => DISPUTE_STAGES.indexOf(s) > idx) : [],
        referToFinance: (lvl === 'support' || sup) && !withFin && live,
        returnToSupport: (lvl === 'finance' || sup) && withFin && live,
    };
}

export const getDispute = catchAsync(async (req, res) => {
    const d = await loadScoped(req); const o = d.toObject ? d.toObject() : d;
    const [deal, campaign, fin, tickets] = await Promise.all([
        Deal.findById(o.deal).select('title state brand creator').lean(),
        o.campaign ? Campaign.findById(o.campaign).select('title status').lean() : null,
        financialContext(o),
        Ticket.find({ 'links.deal': o.deal, ...(levelOf(req) === 'finance' ? { assignedTeam: 'finance' } : {}) })
            .select('ticketNumber subject status assignedTeam createdAt').sort({ createdAt: -1 }).limit(10).lean(),
    ]);
    const m = await namesFor([o.raisedBy, o.against, o.assignedTo, o.referral?.by, o.resolution?.decidedBy, deal?.brand, deal?.creator,
        ...(o.adminNotes ?? []).map((n) => n.author), ...(o.adminActivity ?? []).map((a) => a.by), ...(o.stages ?? []).map((s) => s.by)]);
    const party = (id, role) => { const p = { ...person(m, id), role }; return { ...p, profilePath: profilePath(p) }; };
    const raisedRole = o.raisedByRole;
    ok(res, {
        ...row(o, m, new Map([[String(o.deal), deal ? { id: String(deal._id), title: deal.title, state: deal.state, path: `/admin/collaborations/${deal._id}` } : { id: String(o.deal), title: null }]])),
        detail: o.detail, desiredOutcome: o.desiredOutcome, dealStateAtRaise: o.dealStateAtRaise ?? null,
        raisedBy: party(o.raisedBy, raisedRole), against: o.against ? party(o.against, raisedRole === 'creator' ? 'brand' : 'creator') : null,
        campaign: campaign ? { id: String(campaign._id), title: campaign.title, status: campaign.status, path: `/admin/campaigns/${campaign._id}` } : null,
        exhibits: (o.exhibits ?? []).map((e) => ({ name: e.name, kind: e.kind, note: e.note, url: e.url, addedByRole: e.addedByRole, at: e.at })),
        stages: (o.stages ?? []).map((s) => ({ stage: s.stage, label: DISPUTE_STAGE_LABELS[s.stage], at: s.at, byRole: s.byRole, by: person(m, s.by), note: s.note || null })),
        resolution: o.resolution?.decidedAt ? { decidedAt: o.resolution.decidedAt, outcome: o.resolution.outcome, summary: o.resolution.summary, decidedBy: person(m, o.resolution.decidedBy), creatorShare: o.resolution.creatorShare ?? null, brandRefund: o.resolution.brandRefund ?? null, internalNote: o.resolution.internalNote || null } : null,
        notes: (o.adminNotes ?? []).map((n) => ({ id: String(n._id), kind: n.kind, body: n.body, at: n.at, author: { ...person(m, n.author), level: n.authorLevel ?? null } })),
        activity: (o.adminActivity ?? []).map((a) => ({ id: String(a._id), action: a.action, from: a.from ?? null, to: a.to ?? null, note: a.note ?? null, at: a.at, by: person(m, a.by) })),
        referral: o.referral?.at ? { at: o.referral.at, by: person(m, o.referral.by) } : null,
        tickets: tickets.map((t) => ({ id: String(t._id), ticketNumber: t.ticketNumber, subject: t.subject, status: t.status, assignedTeam: t.assignedTeam, path: `/admin/support/${t._id}` })),
        financialContext: fin,
        can: capabilities(req, o),
    });
});

/* ── mutations ───────────────────────────────────────────────────────────── */
const ref = (d) => ({ disputeId: String(d._id), ref: refOf(d) });

export const addNote = catchAsync(async (req, res) => {
    const d = await loadScoped(req, { forWrite: true });
    if (!d.open) throw ApiError.unprocessable('This dispute is closed.');
    const { body, kind, requestId } = req.body;
    if (requestId && (d.adminNotes ?? []).some((n) => n.requestId === requestId && same(n.author, req.auth.sub))) return ok(res, { duplicate: true });
    const now = new Date();
    const entry = { _id: new mongoose.Types.ObjectId(), kind, author: toId(req.auth.sub), authorLevel: levelOf(req), body, at: now, ...(requestId ? { requestId } : {}) };
    const updated = await Dispute.findOneAndUpdate(
        { _id: d._id, open: true, ...(requestId ? { 'adminNotes.requestId': { $ne: requestId } } : {}) },
        { $push: { adminNotes: entry, adminActivity: { action: kind === 'outcome' ? 'outcome_note' : 'note', by: req.auth.sub, byLevel: levelOf(req), at: now } } }, { new: true });
    if (!updated) throw new ApiError(409, 'CONFLICT', 'This dispute just changed. Refresh and try again.');
    await audit(req, kind === 'outcome' ? 'outcome_note' : 'note', snap(d), snap(updated), d);
    let notification = 'not_sent';
    if (levelOf(req) === 'finance' && d.referral?.fromAssignee) notification = await safeNotify({ user: d.referral.fromAssignee, type: 'dispute_finance_note', title: `Finance added a note on ${refOf(d)}`, body: 'Open the dispute to read it.', data: ref(d) });
    ok(res, { id: String(entry._id), kind, at: now, notification });
});

export const assign = catchAsync(async (req, res) => {
    const d = await loadScoped(req, { forWrite: true });
    if (!d.open) throw ApiError.unprocessable('This dispute is closed.');
    const target = req.body.assignee;
    if ((d.assignedTeam ?? 'support') === 'finance' && !isSuper(req)) throw ApiError.forbidden('Only a Super Admin can reassign a dispute while it is with Finance.');
    const who = target ? await requireAdmin(target, d.assignedTeam === 'finance' ? ['finance'] : ['support', 'super']) : null;
    if (same(d.assignedTo, target)) throw new ApiError(409, 'CONFLICT', 'The dispute is already assigned to that admin.');
    const now = new Date();
    const updated = await Dispute.findOneAndUpdate({ _id: d._id, open: true, assignedTeam: d.assignedTeam ?? 'support' },
        { $set: { assignedTo: target ? toId(target) : null }, $push: { adminActivity: { action: target ? 'assigned' : 'unassigned', by: req.auth.sub, byLevel: levelOf(req), from: d.assignedTo ? String(d.assignedTo) : null, to: target ?? null, at: now } } }, { new: true });
    if (!updated) throw new ApiError(409, 'CONFLICT', 'This dispute just changed. Refresh and try again.');
    await audit(req, target ? 'assigned' : 'unassigned', snap(d), snap(updated), d);
    let notification = 'not_sent';
    if (target && !same(target, req.auth.sub)) notification = await safeNotify({ user: target, type: 'dispute_assigned', title: `Dispute ${refOf(d)} was assigned to you`, body: 'Open the dispute to review it.', data: ref(d) });
    ok(res, { id: String(d._id), assignedTo: who ? { id: String(target), name: who.adminName ?? null } : null, notification });
});

export const referToFinance = catchAsync(async (req, res) => {
    const d = await loadScoped(req);
    if (levelOf(req) === 'finance') throw ApiError.forbidden();
    if (!d.open) throw ApiError.unprocessable('A closed dispute cannot be referred.');
    const { note: text, assignee } = req.body;
    const who = assignee ? await requireAdmin(assignee, ['finance']) : null;
    const now = new Date();
    const entry = { _id: new mongoose.Types.ObjectId(), kind: 'note', author: toId(req.auth.sub), authorLevel: levelOf(req), body: text, at: now };
    const updated = await Dispute.findOneAndUpdate({ _id: d._id, open: true, assignedTeam: 'support' },
        { $set: { assignedTeam: 'finance', assignedTo: assignee ? toId(assignee) : null, referral: { fromAssignee: d.assignedTo ?? undefined, at: now, by: toId(req.auth.sub) } },
          $push: { adminNotes: entry, adminActivity: { action: 'referred_finance', by: req.auth.sub, byLevel: levelOf(req), from: 'support', to: 'finance', note: text, at: now } } }, { new: true });
    if (!updated) throw new ApiError(409, 'ALREADY_WITH_FINANCE', 'This dispute is already with Finance.');
    await audit(req, 'referred_finance', snap(d), snap(updated), d);
    const targets = who ? [{ _id: assignee }] : await adminsOf(['finance']);
    const r = await Promise.all(targets.map((a) => safeNotify({ user: a._id, type: 'dispute_referred', title: `Dispute ${refOf(d)} was referred to Finance`, body: 'Open the dispute to review it.', data: ref(d) })));
    ok(res, { id: String(d._id), assignedTeam: 'finance', notification: r.every((x) => x === 'sent') ? 'sent' : 'failed' });
});

export const returnToSupport = catchAsync(async (req, res) => {
    const d = await loadScoped(req);
    if (!['finance', 'super'].includes(levelOf(req))) throw ApiError.forbidden();
    const text = req.body.note; const now = new Date(); const back = d.referral?.fromAssignee ?? null;
    const entry = { _id: new mongoose.Types.ObjectId(), kind: 'note', author: toId(req.auth.sub), authorLevel: levelOf(req), body: text, at: now };
    const updated = await Dispute.findOneAndUpdate({ _id: d._id, open: true, assignedTeam: 'finance' },
        { $set: { assignedTeam: 'support', assignedTo: back },
          $push: { adminNotes: entry, adminActivity: { action: 'returned_to_support', by: req.auth.sub, byLevel: levelOf(req), from: 'finance', to: 'support', note: text, at: now } } }, { new: true });
    if (!updated) throw new ApiError(409, 'CONFLICT', 'This dispute is no longer with Finance.');
    await audit(req, 'returned_to_support', snap(d), snap(updated), d);
    const targets = back ? [{ _id: back }] : await adminsOf(['support']);
    const r = await Promise.all(targets.map((a) => safeNotify({ user: a._id, type: 'dispute_returned', title: `Finance returned ${refOf(d)} to Support`, body: 'Open the dispute to continue.', data: ref(d) })));
    ok(res, { id: String(d._id), assignedTeam: 'support', notification: r.every((x) => x === 'sent') ? 'sent' : 'failed' });
});

/** Stage moves use the existing service: forward only, parties notified there, settlement/closure unreachable. */
export const advance = catchAsync(async (req, res) => {
    const d = await loadScoped(req, { forWrite: true });
    if (!d.open) throw ApiError.unprocessable('This dispute is closed.');
    const before = snap(d);
    const updated = await advanceDispute({ disputeId: d._id, to: req.body.to, actorId: req.auth.sub, note: req.body.note });
    await audit(req, 'stage_advanced', before, { ...snap(updated), note: req.body.note }, d);
    ok(res, { id: String(d._id), stage: updated.stage });
});

export const listAssignable = catchAsync(async (_req, res) => {
    const [sup, fin] = await Promise.all([adminsOf(['support', 'super']), adminsOf(['finance'])]);
    const f = (a) => ({ id: String(a._id), name: a.adminName ?? 'Admin', level: a.adminLevel });
    ok(res, { support: sup.map(f), finance: fin.map(f) });
});

export { OPEN_STAGES };