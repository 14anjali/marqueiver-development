/**
 * Support ticket vocabulary — ONE place.
 *
 * ── Provenance (read this before changing anything) ─────────────────────────
 * No document or code in the repository defines ticket statuses, categories or
 * priorities. What is defined:
 *   • statuses  — the six names the Module 11 brief itself lists
 *                 (New, Open, In-progress, Pending, Resolved, Closed).
 *   • categories — the situations the existing code already says "raise a ticket"
 *                 for: escrow-funding block (A50), ending a collaboration after
 *                 terms (Policy §7 / cancellation), disputes (§13), plus the
 *                 "payment-related queries" the brief names, and `general`.
 *   • priorities — NOT defined anywhere. A ticket has none until an admin sets
 *                 one; the four values below are a selectable scale, not a rule.
 *   • transitions / auto-reopen on customer reply — NOT defined anywhere; the
 *                 minimum needed for the lifecycle to work. PRODUCT DECISION
 *                 REQUIRED to confirm. Change them here, nowhere else.
 */
export const TICKET_STATUSES = ['new', 'open', 'in_progress', 'pending', 'resolved', 'closed'];

export const TICKET_TRANSITIONS = {
    new: ['open', 'in_progress', 'pending', 'resolved', 'closed'],
    open: ['in_progress', 'pending', 'resolved', 'closed'],
    in_progress: ['open', 'pending', 'resolved', 'closed'],
    pending: ['open', 'in_progress', 'resolved', 'closed'],
    resolved: ['open', 'closed'],
    closed: [],
};

export const TICKET_CATEGORIES = ['general', 'payment', 'collaboration', 'cancellation', 'escrow_funding', 'dispute'];
export const TICKET_PRIORITIES = ['low', 'normal', 'high', 'urgent'];
export const TICKET_TEAMS = ['support', 'finance'];

/** Customer reply on these statuses puts the ticket back in front of support. */
export const REOPEN_ON_CUSTOMER_REPLY = ['pending', 'resolved'];

export const MAX_MESSAGES = 500;
export const BODY_MAX = 4000;