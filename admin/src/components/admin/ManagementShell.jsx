/**
 * The frame every module page sits in, inside the shared AdminLayout (sidebar and
 * header). This only renders the page heading and a gap before the content, so
 * every module opens the same way.
 */

const TONES = {
  good: 'admin-badge-good', warn: 'admin-badge-warn', bad: 'admin-badge-bad',
  brand: 'admin-badge-brand', neutral: 'admin-badge-neutral',
};

/** A state as a word first and a colour second. */
export function Badge({ tone = 'neutral', children }) {
  return <span className={`admin-badge ${TONES[tone] ?? TONES.neutral}`}>{children}</span>;
}

export const statusTone = (s) => (s === 'active' || s === 'APPROVED' ? 'good'
  : s === 'PENDING' || s === 'restricted' ? 'warn' : s === 'inactive' || s === 'suspended' || s === 'terminated' || s === 'REJECTED' ? 'bad' : 'neutral');

export const when = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');

export default function ManagementShell({ title, subtitle, actions, children }) {
  return (
    <div className="space-y-6 min-w-0">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="admin-page-title">{title}</h1>
          {subtitle && <p className="admin-page-sub">{subtitle}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </header>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** Loading / error / empty, so every screen handles all three the same way. */
export function AsyncState({ state, empty, emptyHint, children }) {
  if (state.loading && !state.data) {
    return (
      <div className="admin-surface p-5 space-y-3" aria-busy="true" aria-label="Loading">
        {[0, 1, 2, 3].map((i) => <div key={i} className="admin-skeleton h-10" />)}
      </div>
    );
  }
  if (state.error) {
    return (
      <div className="admin-surface p-8 text-center">
        <p className="admin-error inline-block text-left">{state.error.message}</p>
        <div className="mt-4"><button type="button" className="admin-btn-quiet" onClick={state.reload}>Try again</button></div>
      </div>
    );
  }
  if (empty) {
    return (
      <div className="admin-surface px-6 py-12 text-center">
        <p className="font-display font-bold text-[15px] text-ink">{empty}</p>
        {emptyHint && <p className="mt-1 text-[13px] text-muted">{emptyHint}</p>}
      </div>
    );
  }
  return children;
}