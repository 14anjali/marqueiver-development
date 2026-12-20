import mongoose from 'mongoose';
import { z } from 'zod';
import { catchAsync, ApiError } from '../../utils/apiError.js';
import { ok, created } from '../../utils/respond.js';
import { Ticket, Deal, Campaign, Transaction, User } from '../../models/index.js';
import { notify } from '../notifications/notifications.service.js';
import {
    TICKET_CATEGORIES, REOPEN_ON_CUSTOMER_REPLY, MAX_MESSAGES, BODY_MAX,
} from './ticket.config.js';
import { toCustomerView } from './ticket.view.js';

/**
 * Customer-side tickets (creator and brand).
 *
 * A customer can only ever touch tickets where `requester` is themselves, the
 * requester is taken from the token and never from the body, and every response
 * goes through `toCustomerView`, which cannot emit an internal note.
 *
 * Raising a ticket changes nothing else: no deal, campaign, escrow, refund or
 * payout is touched, and `Deal.closure.ticket` is deliberately not written —
 * that would be a write to a collaboration from a support request.
 */

const oid = z.string().regex(/^[a-f0-9]{24}$/i, 'Invalid id');

export const createSchema = z.object({
    subject: z.string().trim().min(5, 'Add a short subject').max(140),
    description: z.string().trim().min(10, 'Please add a little more detail').max(BODY_MAX),
    category: z.enum(TICKET_CATEGORIES),
    deal: oid.optional(),
    campaign: oid.optional(),
    transaction: oid.optional(),
});
export const replySchema = z.object({ body: z.string().trim().min(1, 'Write a message').max(BODY_MAX) });

const same = (a, b) => String(a) === String(b);
const ticketNo = (id) => `TKT-${String(id).slice(-8).toUpperCase()}`;

/** Each link must belong to the caller — a ticket must not become a way to probe other people's records. */
async function resolveLinks(user, role, b) {
    const links = {};
    if (b.deal) {
        const deal = await Deal.findById(b.deal).select('brand creator campaign').lean();
        if (!deal || !(same(deal.brand, user) || same(deal.creator, user))) throw ApiError.notFound('That collaboration was not found');
        links.deal = deal._id;
        if (deal.campaign) links.campaign = deal.campaign;
    }
    if (b.campaign) {
        const c = await Campaign.findById(b.campaign).select('brand applicants.creator').lean();
        const mine = c && (role === 'brand'
            ? same(c.brand, user)
            : (c.applicants ?? []).some((a) => same(a.creator, user)));
        if (!mine) throw ApiError.notFound('That campaign was not found');
        links.campaign = c._id;
    }
    if (b.transaction) {
        const t = await Transaction.findById(b.transaction).select('fromUser toUser').lean();
        if (!t || !(same(t.fromUser, user) || same(t.toUser, user))) throw ApiError.notFound('That transaction was not found');
        links.transaction = t._id;
    }
    return links;
}

export const createTicket = catchAsync(async (req, res) => {
    const userId = req.auth.sub;
    const role = req.auth.role;
    const b = req.body;
    const links = await resolveLinks(userId, role, b);

    // One live ticket per (requester, category, linked record). A second click, a
    // retry or a double-submit returns the first instead of duplicating it.
    const key = links.deal ? { 'links.deal': links.deal }
        : links.transaction ? { 'links.transaction': links.transaction }
        : links.campaign ? { 'links.campaign': links.campaign }
        : { subject: b.subject };
    const existing = await Ticket.findOne({
        requester: userId, category: b.category, status: { $ne: 'closed' }, ...key,
    }).select('_id ticketNumber').lean();
    if (existing) {
        throw new ApiError(409, 'DUPLICATE_TICKET',
            `You already have an open ticket for this (${existing.ticketNumber}). Reply there instead.`,
            { ticketId: String(existing._id), ticketNumber: existing.ticketNumber });
    }

    const _id = new mongoose.Types.ObjectId();
    const now = new Date();
    const t = await Ticket.create({
        _id, ticketNumber: ticketNo(_id),
        requester: userId, requesterRole: role,
        subject: b.subject, description: b.description, category: b.category, status: 'new',
        links,
        messages: [{ kind: 'customer', author: userId, authorRole: role, body: b.description, createdAt: now }],
        history: [{ action: 'created', by: userId, byRole: role, to: 'new', at: now }],
        lastActivityAt: now, lastCustomerMessageAt: now,
    });
    created(res, toCustomerView(t));
});

export const listMine = catchAsync(async (req, res) => {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
    const filter = { requester: req.auth.sub };
    const [rows, total] = await Promise.all([
        Ticket.find(filter).select('-messages -history').sort({ lastActivityAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
        Ticket.countDocuments(filter),
    ]);
    ok(res, rows.map((r) => toCustomerView(r, { withMessages: false })), { page, limit, total });
});

async function loadMine(req) {
    if (!/^[a-f0-9]{24}$/i.test(req.params.id)) throw ApiError.notFound('Ticket not found');
    const t = await Ticket.findOne({ _id: req.params.id, requester: req.auth.sub });
    if (!t) throw ApiError.notFound('Ticket not found');
    return t;
}

export const getMine = catchAsync(async (req, res) => ok(res, toCustomerView(await loadMine(req))));

export const replyMine = catchAsync(async (req, res) => {
    const t = await loadMine(req);
    if (t.status === 'closed') throw ApiError.unprocessable('This ticket is closed. Please raise a new one if you still need help.');
    if (t.messages.length >= MAX_MESSAGES) throw ApiError.unprocessable('This ticket has reached its message limit. Please raise a new ticket.');
    const now = new Date();
    const reopen = REOPEN_ON_CUSTOMER_REPLY.includes(t.status);
    const set = { lastActivityAt: now, lastCustomerMessageAt: now, ...(reopen ? { status: 'open' } : {}) };
    const push = {
        messages: { kind: 'customer', author: req.auth.sub, authorRole: req.auth.role, body: req.body.body, createdAt: now },
        history: reopen
            ? { $each: [{ action: 'customer_reply', by: req.auth.sub, byRole: req.auth.role, at: now },
                { action: 'status_changed', by: req.auth.sub, byRole: req.auth.role, from: t.status, to: 'open', note: 'Reopened by customer reply', at: now }] }
            : { action: 'customer_reply', by: req.auth.sub, byRole: req.auth.role, at: now },
    };
    // Conditional on the status read above: a ticket closed in the meantime stays closed.
    const updated = await Ticket.findOneAndUpdate({ _id: t._id, status: t.status }, { $set: set, $push: push }, { new: true });
    if (!updated) throw new ApiError(409, 'CONFLICT', 'This ticket just changed. Refresh and try again.');
    if (updated.assignedTo) {
        notify({ user: updated.assignedTo, type: 'ticket_customer_reply', title: `Customer replied on ${updated.ticketNumber}`,
            body: updated.subject, data: { ticketId: String(updated._id) } }).catch(() => void 0);
    }
    ok(res, toCustomerView(updated));
});