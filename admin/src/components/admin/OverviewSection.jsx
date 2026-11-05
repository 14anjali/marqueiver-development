import { Link } from 'react-router-dom';
import { count } from '../../lib/format';
import StatusBadge from './StatusBadge';
import { IconArrowRight } from '../icons';

/**
 * A card that breaks one population down into a few figures, and links to it.
 *
 * ── Why Creators, Brands and Blog share this ────────────────────────────────
 *
 * They are the same shape of statement — "here is a group, here is how it splits,
 * here is where to go and work on it" — and the specification asks for the
 * Creator and Brand cards to carry *equal visual importance*. Two components
 * would drift, and the first thing to drift is exactly the thing that was
 * specified: one would end up with a heavier heading, or an extra row, and the
 * pair would stop reading as a pair.
 *
 * ── Rows, not tiles ─────────────────────────────────────────────────────────
 *
 * A divided list rather than a nested grid of small cards. These four numbers are
 * a breakdown of one population, and stacking them on a shared left edge makes
 * them scannable in one vertical pass and comparable to the card beside it. Four
 * mini-cards inside a card is a box inside a box, and the counts stop lining up.
 *
 * The first row is deliberately the total, set larger: it is the headline the
 * other rows qualify.
 */
export default function OverviewSection({
  title,
  subtitle,
  icon: Icon,
  rows = [],
  cta,
  loading = false,
  error = null,
}) {
  return (
    <section className="admin-surface p-5 flex flex-col min-w-0">
      <div className="flex items-start gap-3">
        {Icon && (
          <span className="grid place-items-center w-9 h-9 shrink-0 rounded-xl2 bg-brand-50 text-brand-700">
            <Icon className="w-[18px] h-[18px]" />
          </span>
        )}
        <div className="min-w-0">
          <h2 className="admin-section-title">{title}</h2>
          {subtitle && <p className="admin-section-sub">{subtitle}</p>}
        </div>
      </div>

      {error && (
        <p role="alert" className="admin-error mt-4">{error}</p>
      )}

      {!error && (
        <dl className="mt-4 divide-y divide-line">
          {loading
            ? Array.from({ length: rows.length || 4 }).map((_, i) => (
              // eslint-disable-next-line react/no-array-index-key
              <div key={i} className="flex items-center justify-between gap-3 py-2.5" aria-hidden="true">
                <div className="admin-skeleton h-3 w-28" />
                <div className="admin-skeleton h-3.5 w-12" />
              </div>
            ))
            : rows.map((row, i) => (
              <div key={row.label} className="flex items-center justify-between gap-3 py-2.5">
                <dt className="flex items-center gap-2 min-w-0">
                  <span className={`truncate ${i === 0
                    ? 'text-[13.5px] font-semibold text-ink'
                    : 'text-[13px] text-muted'}`}
                  >
                    {row.label}
                  </span>
                  {row.status && <StatusBadge status={row.status} />}
                </dt>
                <dd className="flex items-baseline gap-2 shrink-0">
                  {row.hint && (
                    <span className="text-[11px] text-muted">{row.hint}</span>
                  )}
                  <span className={`admin-tnum font-display font-extrabold text-ink ${
                    i === 0 ? 'text-[1.15rem]' : 'text-[15px]'}`}
                  >
                    {count(row.value)}
                  </span>
                </dd>
              </div>
            ))}
        </dl>
      )}

      {cta && (
        /* `mt-auto` so a pair of these keeps their CTAs on one line even when one
           card has an extra row. */
        <div className="mt-auto pt-4">
          <Link to={cta.to} className="admin-link-cta">
            {cta.label}
            <IconArrowRight className="w-4 h-4" />
          </Link>
        </div>
      )}
    </section>
  );
}
