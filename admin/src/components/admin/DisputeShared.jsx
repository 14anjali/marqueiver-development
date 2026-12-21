import { Badge } from './ManagementShell';

/** Values are the backend's (models/Dispute.js); only wording and tone are chosen here. */
export const STAGES = ['raised', 'hold', 'review', 'evidence_review', 'resolution', 'settlement', 'closed'];
export const STAGE_LABEL = { raised: 'Raised', hold: 'On hold', review: 'Marqueiver review', evidence_review: 'Evidence review', resolution: 'Resolution', settlement: 'Settlement', closed: 'Closed' };
export const STAGE_TONE = { raised: 'brand', hold: 'warn', review: 'brand', evidence_review: 'warn', resolution: 'warn', settlement: 'good', closed: 'neutral' };
export const REASONS = ['payment_issue', 'deliverable_disagreement', 'scope_disagreement', 'cancellation', 'major_delay', 'fraud_abuse', 'policy_violation', 'other'];
export const titleCase = (s) => String(s ?? '').replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
export const ACTION_LABEL = { assigned: 'Assigned', unassigned: 'Unassigned', referred_finance: 'Referred to Finance', returned_to_support: 'Returned to Support', note: 'Private note added', outcome_note: 'Investigation outcome recorded' };

export const StageBadge = ({ stage }) => <Badge tone={STAGE_TONE[stage] ?? 'neutral'}>{STAGE_LABEL[stage] ?? titleCase(stage)}</Badge>;
export const TeamBadge = ({ team }) => <Badge tone={team === 'finance' ? 'warn' : 'neutral'}>{team === 'finance' ? 'Finance' : 'Support'}</Badge>;