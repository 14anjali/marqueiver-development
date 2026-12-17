import { useEffect } from 'react';

/**
 * The shared pieces every admin module is built from. Kept small and CSS-driven:
 * the look lives in `styles/index.css`, so a module that only uses these cannot
 * drift from the others.
 */

/** A person or brand's picture, or their initial in the brand wash when there is none. */
export function Avatar({ src, name, square = false, size = 36 }) {
  const shape = square ? 'rounded-xl' : 'rounded-full';
  const box = { width: size, height: size };
  return src
    ? <img src={src} alt="" style={box} className={`${shape} object-cover shrink-0 border border-line`} loading="lazy" />
    : (
      <span style={box} aria-hidden="true"
        className={`${shape} shrink-0 grid place-items-center bg-brand-50 text-brand-700 font-display font-bold text-[13px]`}>
        {(name ?? '?').trim().slice(0, 1).toUpperCase() || '?'}
      </span>
    );
}

/** A titled white card. */
export function Card({ title, aside, children, wide, className = '' }) {
  return (
    <section className={`admin-surface p-5 sm:p-6 min-w-0 ${wide ? 'lg:col-span-2' : ''} ${className}`}>
      {(title || aside) && (
        <div className="mb-3 flex items-center justify-between gap-3">
          {title && <h2 className="admin-card-title !mb-0">{title}</h2>}{aside}
        </div>
      )}
      {children}
    </section>
  );
}

/** One label/value line in a card's `<dl>`. Empty values read as a dash, never as blank. */
export const Kv = ({ k, children }) => (
  <div className="admin-kv"><dt>{k}</dt><dd>{children === null || children === undefined || children === '' ? '—' : children}</dd></div>
);

/** Section tabs. `tabs` are labels; the parent owns which one is active. */
export function Tabs({ tabs, active, onChange, label = 'Sections' }) {
  return (
    <div role="tablist" aria-label={label} className="admin-tabs">
      {tabs.map((t) => (
        <button key={t} role="tab" type="button" aria-selected={active === t} onClick={() => onChange(t)} className="admin-tab">{t}</button>
      ))}
    </div>
  );
}

/** Previous / next with a count, for server-paged tables. */
export function Pagination({ meta, page, onPage, noun }) {
  if (!meta) return null;
  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-[13px] text-muted">
      <span>{meta.total === 0 ? `No ${noun}` : `${meta.total.toLocaleString('en-IN')} ${noun}`}{meta.pages > 1 && ` · page ${meta.page} of ${meta.pages}`}</span>
      {meta.pages > 1 && (
        <span className="flex gap-2">
          <button type="button" className="admin-btn-quiet admin-btn-sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
          <button type="button" className="admin-btn-quiet admin-btn-sm" disabled={page >= meta.pages} onClick={() => onPage(page + 1)}>Next</button>
        </span>
      )}
    </div>
  );
}

/**
 * A confirmation dialog. Escape and the Cancel button close it; it does not close
 * while a request is in flight, so a slow response is never answered twice.
 */
export function ConfirmDialog({ open, title, body, confirmLabel, tone = 'brand', busy, error, onConfirm, onCancel, children }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape' && !busy) onCancel(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, busy, onCancel]);
  if (!open) return null;
  return (
    <div className="admin-overlay" role="dialog" aria-modal="true" aria-label={title}>
      <div className="admin-dialog">
        <h2 className="font-display font-bold text-[18px] text-ink">{title}</h2>
        {body && <p className="mt-2 text-[13.5px] text-muted leading-relaxed">{body}</p>}
        {children}
        {error && <p className="admin-error mt-4" role="alert">{error}</p>}
        <div className="mt-6 flex gap-3">
          <button type="button" className="admin-btn-quiet flex-1" disabled={busy} onClick={onCancel}>Cancel</button>
          <button type="button" className={`flex-1 ${tone === 'danger' ? 'admin-btn-danger' : 'admin-btn'} !py-2.5`} disabled={busy} onClick={onConfirm}>
            {busy ? 'Saving…' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

/** A dated list of things that happened. */
export function Timeline({ items, empty = 'Nothing recorded.' }) {
  if (!items?.length) return <p className="text-[13.5px] text-muted">{empty}</p>;
  return (
    <ol className="admin-timeline">
      {items.map((i, n) => (
        <li key={i.id ?? n}>
          <p className="text-[13.5px] text-ink">{i.label}</p>
          {i.detail && <p className="text-[12.5px] text-muted mt-0.5">{i.detail}</p>}
          {i.at && <p className="text-[12px] text-muted mt-0.5">{i.at}</p>}
        </li>
      ))}
    </ol>
  );
}