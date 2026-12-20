import { useId } from 'react';
import { ChevDown } from '../icons';
import { AnimatedNumber } from '../feedback';
import { usePrefersReducedMotion } from '../../lib/motion';
import { compact, fullNumber, metricLabel, signedPct } from './social-metrics';

/**
 * The KPI row.
 *
 * ── Hierarchy is the point ──────────────────────────────────────────────────
 *
 * Nine identical tiles is a wall, and a wall has no answer to "what should I
 * look at". So there are three sizes: the follower count is the hero and gets
 * its own wide card with the sparkline; the two or three metrics that describe
 * audience size come next at full card weight; the interaction breakdown sits
 * under them as a compact strip. The order comes from `PRIORITY`, not from
 * whatever order Meta happened to return.
 *
 * ── The comparison badge is allowed to be absent ────────────────────────────
 *
 * A percentage needs two readings. Where the history has one — a freshly
 * connected account, which is every account on the day this ships — there is no
 * badge at all, rather than "+0%". Printing zero would claim the number was
 * measured twice and did not move, which is a different and false statement.
 */

/* ────────────────────────────── sparkline ──────────────────────────────── */

/**
 * A single series, drawn small.
 *
 * Hand-rolled SVG rather than a second Recharts instance per card: eight
 * `ResponsiveContainer`s on one screen each attach a resize observer, and the
 * result is a page that stutters when the window moves. This is one `<path>`.
 *
 * Unrecorded days are dropped rather than drawn as breaks. At 120px wide a gap
 * is a couple of pixels and reads as a rendering fault, so the sparkline is
 * shape-only — the chart below it is where gaps are shown honestly, and that
 * is the one with the axis and the dates.
 */
function Sparkline({ values, className = '' }) {
  const reduced = usePrefersReducedMotion();
  const gid = useId();

  const points = (values ?? []).filter((v) => typeof v === 'number' && Number.isFinite(v));
  if (points.length < 2) return null;

  const W = 120;
  const H = 28;
  const min = Math.min(...points);
  const max = Math.max(...points);
  // A flat series would divide by zero; draw it down the middle instead.
  const span = max - min || 1;
  const step = W / (points.length - 1);

  const d = points
    .map((v, i) => `${i === 0 ? 'M' : 'L'}${(i * step).toFixed(1)},${(H - ((v - min) / span) * (H - 4) - 2).toFixed(1)}`)
    .join(' ');

  const rising = points[points.length - 1] >= points[0];
  const stroke = rising ? '#0F8A6A' : '#E11D48';

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className={`w-full h-[28px] overflow-visible ${className}`}
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={`spark-${gid}`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor={stroke} stopOpacity="0.25" />
          <stop offset="100%" stopColor={stroke} stopOpacity="1" />
        </linearGradient>
      </defs>
      <path
        d={d}
        fill="none"
        stroke={`url(#spark-${gid})`}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        /*
          The draw. `pathLength="1"` normalises the dash maths so one rule
          works for any shape; under reduced motion the dash is simply not
          applied and the line is there from the first frame.
        */
        {...(reduced ? {} : {
          pathLength: 1,
          strokeDasharray: 1,
          strokeDashoffset: 1,
          style: { animation: 'mq-spark-draw 900ms ease-out forwards' },
        })}
      />
    </svg>
  );
}

/* ──────────────────────────────── badge ─────────────────────────────────── */

function TrendBadge({ summary }) {
  const pct = signedPct(summary?.changePct);
  const change = summary?.change;

  // Two readings or nothing. See the file header.
  if (pct === null || typeof change !== 'number') return null;

  const up = change > 0;
  const flat = change === 0;
  const tone = flat
    ? 'bg-bg text-muted border-line'
    : up
      ? 'bg-jade-50 text-jade-700 border-jade-100'
      : 'bg-rose-50 text-rose-600 border-rose-100';

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]
                  font-semibold tnum ${tone}`}
      title={`${change > 0 ? '+' : ''}${fullNumber(change)} since the start of this period`}
    >
      {!flat && (
        <ChevDown
          className={`w-3 h-3 ${up ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      )}
      {pct}
    </span>
  );
}

/* ──────────────────────────────── cards ─────────────────────────────────── */

/** The one number the page is about. */
export function HeroMetric({ label, value, summary, series, sub, loading }) {
  if (loading) {
    return <div className="skeleton rounded-xl2 h-[148px] col-span-2" aria-label={`Loading ${label}`} />;
  }

  /*
    Two columns at every width, not `sm:col-span-2`. On a phone the grid is two
    columns, so a one-column hero put the follower count beside a secondary
    metric at the same weight and pushed the third card onto a line by itself.
    Full width is both the correct hierarchy and the tidier grid.
  */
  return (
    <article className="card-edge p-5 col-span-2 group transition-shadow duration-300 hover:shadow-lifted">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs text-muted">{label}</p>
          <p className="stat-num text-[2.25rem] leading-tight mt-1">
            {typeof value === 'number'
              ? <AnimatedNumber value={value} format={fullNumber} />
              : '—'}
          </p>
          {sub && <p className="text-[11px] text-muted mt-1">{sub}</p>}
        </div>
        <TrendBadge summary={summary} />
      </div>

      {series?.length >= 2 && (
        <div className="mt-3">
          <Sparkline values={series} />
        </div>
      )}
    </article>
  );
}

/** A metric that describes how many people saw or engaged. */
export function MetricCard({ name, platformLabel, value, period, summary, series, loading }) {
  if (loading) {
    return <div className="skeleton rounded-xl2 h-[148px]" aria-label="Loading metric" />;
  }

  return (
    <article className="card p-4 transition-all duration-300 hover:shadow-lifted hover:-translate-y-0.5">
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs text-muted">{metricLabel(name, platformLabel)}</p>
        <TrendBadge summary={summary} />
      </div>

      <p className="stat-num text-xl mt-1">
        {typeof value === 'number' ? <AnimatedNumber value={value} format={fullNumber} /> : '—'}
      </p>

      {/*
        The window the figure covers. Meta's account insights are 28-day
        totals, and a total is meaningless without the period it totals over —
        a reader comparing it to a monthly figure elsewhere needs to know.
      */}
      {period && <p className="text-[11px] text-muted mt-0.5">{period}</p>}

      {series?.length >= 2 && <div className="mt-2"><Sparkline values={series} /></div>}
    </article>
  );
}

/** The interaction breakdown — real numbers, quiet weight. */
export function MetricStrip({ items, platformLabel }) {
  if (!items?.length) return null;

  return (
    <section className="panel p-4">
      {/* "Interaction breakdown", not "Interactions" — `total_interactions`
          is itself a metric and may well be a card above this strip. */}
      <h3 className="text-xs text-muted mb-3">Interaction breakdown</h3>
      <dl className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-x-4 gap-y-3">
        {items.map((m) => (
          <div key={m.name} className="min-w-0">
            <dt className="text-[11px] text-muted truncate">{metricLabel(m.name, platformLabel)}</dt>
            <dd className="stat-num text-base mt-0.5">{compact(m.value)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/**
 * What this account's platform would not serve.
 *
 * Shown rather than silently dropped. A creator whose Reach is missing is
 * better served by "Meta does not return this for your account type" than by a
 * page that quietly has one fewer card than their friend's.
 */
export function UnavailableList({ items, platformLabel }) {
  if (!items?.length) return null;

  return (
    <details className="panel p-4 group">
      <summary className="text-xs text-muted cursor-pointer focusable list-none flex items-center gap-2">
        <ChevDown className="w-3.5 h-3.5 transition-transform group-open:rotate-180" />
        {items.length} metric{items.length === 1 ? '' : 's'} not available for this account
      </summary>
      <ul className="mt-3 space-y-1.5">
        {items.map((m) => (
          <li key={m.name} className="text-[12px] text-muted flex flex-wrap gap-x-2">
            <span className="text-ink-soft font-medium">{metricLabel(m.name, platformLabel)}</span>
            <span>— {m.reason ?? 'Not returned by the platform for this account'}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}