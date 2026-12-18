import { NavLink } from 'react-router-dom';

/** Shared by the Applications & Collaboration pages: tab switcher, status tones and labels. */
export const DEAL_TONE = { invitation: 'neutral', negotiation: 'neutral', accepted: 'brand', escrow_pending: 'warn', in_progress: 'brand', submitted: 'warn', revision: 'warn',
  resolution: 'warn', disputed: 'bad', completed: 'good', declined: 'neutral', cancelled: 'bad' };
export const APP_TONE = { applied: 'neutral', under_review: 'warn', shortlisted: 'brand', selected: 'good', rejected: 'bad', withdrawn: 'neutral' };
export const DEAL_STATES = Object.keys(DEAL_TONE);
export const APP_STATUSES = Object.keys(APP_TONE);
export const label = (s) => String(s ?? '').replace(/_/g, ' ');
export const rupees = (v) => (v == null ? '—' : `₹${Number(v).toLocaleString('en-IN')}`);

/** Collaborations and Applications are two pages of one module; Finance has no application access. */
export function ModuleTabs({ level }) {
  const tabs = [['/admin/collaborations', 'Collaborations', true], ['/admin/collaborations/applications', 'Applications', level !== 'finance']].filter((t) => t[2]);
  return (
    <nav className="admin-tabs" aria-label="Applications and collaboration">
      {tabs.map(([to, text]) => (
        <NavLink key={to} to={to} end className="admin-tab">{text}</NavLink>
      ))}
    </nav>
  );
}