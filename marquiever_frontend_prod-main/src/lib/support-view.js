/**
 * Customer-facing wording for ticket statuses and categories.
 *
 * The values are the backend's (modules/support/ticket.config.js); only the
 * words are chosen here. Nothing in this file is a rule.
 */
export const TICKET_STATUS_LABEL = {
  new: 'Received', open: 'Open', in_progress: 'In progress',
  pending: 'Waiting for you', resolved: 'Resolved', closed: 'Closed',
};
export const TICKET_STATUS_TONE = {
  new: 'pill-live', open: 'pill-live', in_progress: 'pill-live',
  pending: 'pill-money', resolved: 'pill-done', closed: 'pill-quiet',
};
export const TICKET_CATEGORY_LABEL = {
  general: 'General question', payment: 'Payment', collaboration: 'Collaboration',
  cancellation: 'Cancellation', escrow_funding: 'Escrow funding', dispute: 'Dispute',
};
export const TICKET_CATEGORIES = Object.keys(TICKET_CATEGORY_LABEL);