import { Badge } from './ManagementShell';

/** Wording and tones for the ticket vocabulary. The values come from the backend; nothing here is a rule. */
export const STATUS_LABEL = { new: 'New', open: 'Open', in_progress: 'In progress', pending: 'Pending (customer)', resolved: 'Resolved', closed: 'Closed' };
export const STATUS_TONE = { new: 'brand', open: 'brand', in_progress: 'warn', pending: 'neutral', resolved: 'good', closed: 'neutral' };
export const PRIORITY_TONE = { low: 'neutral', normal: 'brand', high: 'warn', urgent: 'bad' };
export const CATEGORY_LABEL = { general: 'General', payment: 'Payment', collaboration: 'Collaboration', cancellation: 'Cancellation', escrow_funding: 'Escrow funding', dispute: 'Dispute' };
export const ACTION_LABEL = {
  created: 'Ticket raised', customer_reply: 'Customer replied', public_reply: 'Public reply sent', internal_note: 'Internal note added',
  assigned: 'Assigned', unassigned: 'Unassigned', handoff_finance: 'Handed to Finance', returned_to_support: 'Returned to Support',
  status_changed: 'Status changed', priority_changed: 'Priority changed',
};
export const titleCase = (s) => String(s ?? '').replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

export const StatusBadge = ({ status }) => <Badge tone={STATUS_TONE[status] ?? 'neutral'}>{STATUS_LABEL[status] ?? titleCase(status)}</Badge>;
export const PriorityBadge = ({ priority }) => (priority
  ? <Badge tone={PRIORITY_TONE[priority] ?? 'neutral'}>{titleCase(priority)}</Badge>
  : <span className="text-muted text-[13px]">Not set</span>);
export const TeamBadge = ({ team }) => <Badge tone={team === 'finance' ? 'warn' : 'neutral'}>{team === 'finance' ? 'Finance' : 'Support'}</Badge>;