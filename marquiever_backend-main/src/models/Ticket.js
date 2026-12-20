import { Schema, model } from 'mongoose';
import { TICKET_STATUSES, TICKET_CATEGORIES, TICKET_PRIORITIES, TICKET_TEAMS } from '../modules/support/ticket.config.js';

/**
 * A support ticket — one document for its whole life.
 *
 * Handing a ticket to Finance changes `assignedTeam`; it never creates a second
 * ticket, so the number, the conversation and the history stay put.
 *
 * `messages` holds three kinds in one chronological list, and `kind` is the
 * privacy boundary: `internal_note` must never reach a customer. Customer-facing
 * code goes through `toCustomerView` (modules/support/ticket.view.js), which is
 * the only serializer it may use.
 *
 * No money lives here. Linked records are references; financial context is read
 * from Transaction / Payout at request time, masked, and never copied onto the
 * ticket.
 */
const messageSchema = new Schema({
    kind: { type: String, enum: ['customer', 'public_reply', 'internal_note'], required: true },
    author: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    authorRole: { type: String, enum: ['creator', 'brand', 'admin'], required: true },
    authorLevel: { type: String, enum: ['super', 'support', 'finance'] },
    body: { type: String, required: true, maxlength: 4000 },
    /** Client-supplied idempotency key: a retried submit does not post twice. */
    requestId: { type: String, maxlength: 64 },
    createdAt: { type: Date, default: Date.now },
});

const historySchema = new Schema({
    action: {
        type: String, required: true,
        enum: ['created', 'customer_reply', 'public_reply', 'internal_note', 'assigned', 'unassigned',
            'handoff_finance', 'returned_to_support', 'status_changed', 'priority_changed'],
    },
    by: { type: Schema.Types.ObjectId, ref: 'User' },
    byRole: { type: String },
    from: { type: String },
    to: { type: String },
    note: { type: String },
    at: { type: Date, default: Date.now },
}, { _id: true });

const ticketSchema = new Schema({
    ticketNumber: { type: String, required: true, unique: true, index: true },
    requester: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    requesterRole: { type: String, enum: ['creator', 'brand'], required: true },

    subject: { type: String, required: true, trim: true, maxlength: 140 },
    description: { type: String, required: true, maxlength: 4000 },
    category: { type: String, enum: TICKET_CATEGORIES, required: true, index: true },
    priority: { type: String, enum: [...TICKET_PRIORITIES, null], default: null, index: true },
    status: { type: String, enum: TICKET_STATUSES, default: 'new', index: true },

    links: {
        deal: { type: Schema.Types.ObjectId, ref: 'Deal', index: true },
        campaign: { type: Schema.Types.ObjectId, ref: 'Campaign', index: true },
        transaction: { type: Schema.Types.ObjectId, ref: 'Transaction' },
    },

    assignedTeam: { type: String, enum: TICKET_TEAMS, default: 'support', index: true },
    assignedTo: { type: Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    /** Who held it before Finance, so "return to support" lands with the same person. */
    handoff: {
        fromAssignee: { type: Schema.Types.ObjectId, ref: 'User' },
        at: Date,
        by: { type: Schema.Types.ObjectId, ref: 'User' },
    },

    messages: { type: [messageSchema], default: [] },
    history: { type: [historySchema], default: [] },

    lastActivityAt: { type: Date, default: Date.now, index: true },
    lastCustomerMessageAt: { type: Date },
    /** Last customer-visible reply by an admin. "Awaiting reply" = customer message newer than this. */
    lastPublicReplyAt: { type: Date },
    resolvedAt: Date,
    closedAt: Date,
}, { timestamps: true });

ticketSchema.index({ createdAt: -1 });
ticketSchema.index({ requester: 1, status: 1 });

export const Ticket = model('Ticket', ticketSchema);