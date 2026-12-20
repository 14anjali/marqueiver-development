import { Link, useLocation } from 'react-router-dom';
import { Badge } from './ManagementShell';

export const inr = (v) => (v == null ? '—' : `₹${Number(v).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`);
export const pct = (v) => (v == null ? '—' : `${v}%`);
export const label = (s) => String(s ?? '').replace(/_/g, ' ');
export const TXN_TYPE_LABEL = { escrow_fund: 'Escrow payment', escrow_release: 'Escrow release', refund: 'Refund', payout: 'Wallet withdrawal', fee: 'Fee' };
export const STATUS_TONE = { verified: 'good', success: 'good', paid: 'good', pending: 'warn', initiated: 'warn', processing: 'warn', failed: 'bad', reversed: 'neutral' };
export const StatusBadge = ({ status }) => <Badge tone={STATUS_TONE[status] ?? 'neutral'}>{label(status)}</Badge>;

const LINKS = [
  ['Overview', '/admin/finance'], ['Transactions', '/admin/finance/transactions'], ['Refunds', '/admin/finance/transactions?view=refunds'],
  ['Payouts', '/admin/finance/payouts'], ['Revenue', '/admin/finance/revenue'],
];
/** Module navigation between the finance sections; the active one follows the URL. */
export function FinanceTabs() {
  const { pathname, search } = useLocation();
  const on = (path) => (path.includes('?') ? pathname === path.split('?')[0] && search.includes('refunds')
    : path === '/admin/finance' ? pathname === path : pathname.startsWith(path) && !search.includes('refunds'));
  return (
    <div role="navigation" aria-label="Finance sections" className="admin-tabs">
      {LINKS.map(([t, to]) => <Link key={t} to={to} aria-current={on(to) ? 'page' : undefined} aria-selected={on(to)} role="tab" className="admin-tab">{t}</Link>)}
    </div>
  );
}

/** Fee-configuration warnings, shown before any total so a total is never read without them. */
export function ConfigWarnings({ config }) {
  const w = config?.warnings ?? [];
  if (!w.length) return null;
  return (
    <section className="mb-6 space-y-2" aria-label="Fee configuration">
      {w.map((x) => (
        <p key={x.code} role="note" className={x.level === 'info' ? 'admin-notice' : 'admin-error'}>
          <strong className="font-semibold">{x.level === 'info' ? 'Configuration note: ' : 'Configuration warning: '}</strong>{x.message}
        </p>
      ))}
    </section>
  );
}

/** A money figure with its own label; the ochre colour is the design system's "this is rupees". */
export const Figure = ({ title, value, sub, tone }) => (
  <div className="admin-surface p-4 sm:p-5 min-w-0">
    <p className="text-[12.5px] font-medium text-muted">{title}</p>
    <p className={`admin-stat mt-2 text-money-700 ${tone === 'bad' ? '!text-red-600' : ''}`}>{inr(value)}</p>
    {sub && <p className="mt-1.5 text-[12px] text-muted">{sub}</p>}
  </div>
);