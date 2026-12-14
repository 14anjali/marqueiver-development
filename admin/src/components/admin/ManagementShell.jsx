import { Link, NavLink } from 'react-router-dom';
import { LEVEL_LABEL, useAuth } from '../../lib/auth';

const TONES = {
  good: 'bg-emerald-50 text-emerald-800', warn: 'bg-amber-50 text-amber-800',
  bad: 'bg-rose-50 text-rose-800', neutral: 'bg-slate-100 text-slate-700',
};

/** A state as a word first and a colour second. */
export function Badge({ tone = 'neutral', children }) {
  return (
    <span className={`inline-block rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold ${TONES[tone]}`}>
      {children}
    </span>
  );
}

export const statusTone = (s) => (s === 'active' || s === 'APPROVED' ? 'good'
  : s === 'PENDING' ? 'warn' : s === 'inactive' || s === 'suspended' || s === 'REJECTED' ? 'bad' : 'neutral');

export const when = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');

/**
 * Page frame for the Admin Management screens. Intentionally small: the global
 * admin layout belongs to a later module, so this only provides a title bar and
 * the links between these screens, and does not touch that layout.
 */
export default function ManagementShell({ title, subtitle, actions, children }) {
  const { admin, signOut } = useAuth();
  const isSuper = admin?.adminLevel === 'super';
  const tab = ({ isActive }) => `text-[13px] font-semibold px-3 py-1.5 rounded-lg ${isActive ? 'bg-ink text-white' : 'text-muted hover:text-ink'}`;
  return (
    <div className="min-h-dvh bg-bg">
      <nav className="border-b border-line bg-white" aria-label="Admin">
        <div className="mx-auto max-w-5xl px-4 py-3 flex flex-wrap items-center gap-2">
          <Link to="/admin/dashboard" className="text-[13px] font-semibold text-muted hover:text-ink mr-2">← Dashboard</Link>
          {isSuper && <NavLink end to="/admin/admin-management" className={tab}>Admins</NavLink>}
          {isSuper && <NavLink to="/admin/admin-management/role-requests" className={tab}>Role requests</NavLink>}
          <NavLink to="/admin/profile" className={tab}>My account</NavLink>
          <span className="ml-auto text-[12.5px] text-muted">{LEVEL_LABEL[admin?.adminLevel]}</span>
          <button type="button" className="text-[12.5px] font-semibold text-ink underline" onClick={signOut}>Sign out</button>
        </div>
      </nav>
      <main className="mx-auto max-w-5xl px-4 py-8">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-display font-extrabold text-3xl tracking-tight text-ink">{title}</h1>
            {subtitle && <p className="mt-1.5 text-[14px] text-muted">{subtitle}</p>}
          </div>
          {actions}
        </header>
        <div className="mt-6">{children}</div>
      </main>
    </div>
  );
}

/** Loading / error / empty, so every screen handles all three the same way. */
export function AsyncState({ state, empty, children }) {
  if (state.loading) return <div className="admin-panel text-sm text-muted" aria-busy="true">Loading…</div>;
  if (state.error) {
    return (
      <div className="admin-panel text-center">
        <p className="admin-error">{state.error.message}</p>
        <button type="button" className="admin-btn-quiet mt-3" onClick={state.reload}>Try again</button>
      </div>
    );
  }
  if (empty) return <div className="admin-panel text-center text-sm text-muted">{empty}</div>;
  return children;
}