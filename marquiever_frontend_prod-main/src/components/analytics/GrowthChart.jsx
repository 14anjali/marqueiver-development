import { useId, useMemo, useState } from 'react';
import {
  ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, CartesianGrid,
} from 'recharts';
import { TOKEN, axis, grid } from '../../lib/chart-theme';
import { usePrefersReducedMotion } from '../../lib/motion';
import { RANGE_IDS, metricLabel, compact, fullNumber, axisFormatter } from './social-metrics';
import SegmentedTabs from '../SegmentedTabs';

/**
 * The recorded history of one platform, drawn.
 *
 * ── What this chart is allowed to show ──────────────────────────────────────
 *
 * Only days that were actually recorded. `readHistory` does no gap filling, and
 * neither does this: `connectNulls` is off, so a week nobody synced is a break
 * in the line rather than a confident straight segment across it. That break is
 * information — it says "not measured", which is a different claim from "flat".
 *
 * Two readings are the minimum for a line. With one, the chart says so and
 * prints the single value instead of drawing a horizontal stroke that looks
 * like a week of no change. With none, it says when history will start.
 *
 * ── Motion ──────────────────────────────────────────────────────────────────
 *
 * The entrance is Recharts' own left-to-right reveal, which is a drawing
 * animation rather than a fade — the line arrives the way it was recorded, in
 * time order. Switching metric keeps the same `dataKey` and swaps the values
 * underneath it, so the path morphs between the two shapes instead of the old
 * one vanishing and a new one being drawn; that is what makes a metric switch
 * read as the same chart showing something else.
 *
 * Under `prefers-reduced-motion` every one of those is off and the chart is
 * simply there.
 */

const HEIGHT = 300;

export default function GrowthChart({
  history,
  loading = false,
  range,
  onRangeChange,
  platformLabel,
  /*
    The platform's own line colour. Defaults to Marqueiver's violet, which is
    what the chart uses anywhere it is not inside a platform's own section.
  */
  accent = TOKEN.brand,
  /*
    Whether this chart owns the time range. On the redesigned page the range
    is chosen once, at the top, and applies to everything — four identical
    range controls down one page is four chances to wonder whether they are
    linked.
  */
  showRange = true,
  /*
    `card-edge` is the gradient-hairline surface the design system keeps for
    the one card on a screen that is the point of it. Inside a platform's own
    section that hairline is Marqueiver's violet-to-amber running around a
    Facebook-blue panel, which reads as two design systems in one box — so a
    section chart asks for the plain surface and lets the platform's colour
    lead.
  */
  surface = 'card-edge',
}) {
  const reduced = usePrefersReducedMotion();
  const [metric, setMetric] = useState('followers');
  /*
    A unique gradient id per instance. With a fixed id, three of these on one
    page all resolve `url(#…)` to whichever definition the browser saw first,
    so every chart would take the first section's colour.
  */
  const gradientId = `mq-growth-${useId().replace(/[^\w-]/g, '')}`;

  const points = history?.points ?? [];
  const metricNames = history?.metricNames ?? [];

  /*
    The metric buttons are built from what this account's history actually
    contains, never from a fixed list. A fixed list would put four buttons on
    screen, three of which chart nothing — which is how an analytics page
    teaches people not to trust it.
  */
  const options = useMemo(() => ([
    { id: 'followers', label: metricLabel('followers', platformLabel) },
    ...metricNames.map((n) => ({ id: n, label: metricLabel(n, platformLabel) })),
  ]), [metricNames, platformLabel]);

  const active = options.some((o) => o.id === metric) ? metric : 'followers';

  const data = useMemo(() => points.map((p) => ({
    at: p.at,
    value: active === 'followers' ? p.followers : (p.metrics?.[active] ?? null),
  })), [points, active]);

  const drawn = data.filter((d) => typeof d.value === 'number');

  /*
    The axis formatter follows the spread, not just the magnitude — see
    `axisFormatter`. `compact` alone labelled four of five ticks "1.8L" on an
    account that grew by twelve thousand followers, and "92k" on all five of a
    channel that grew by five hundred.
  */
  const tick = axisFormatter(drawn.map((d) => d.value));

  const dayLabel = (at) => new Date(at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

  return (
    <section className={`${surface} p-4 sm:p-5`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display font-bold text-ink text-sm">Performance over time</h2>
          <p className="text-[11px] text-muted mt-0.5">
            Recorded on each sync — one reading per day, never estimated.
          </p>
        </div>
        {showRange && (
          <SegmentedTabs
            options={RANGE_IDS.map((id) => ({ id, label: id }))}
            value={range}
            onChange={onRangeChange}
            label="Time range"
            idPrefix="range"
            className="!p-0.5"
          />
        )}
      </div>

      {options.length > 1 && (
        <div className="flex gap-2 overflow-x-auto no-scrollbar mt-4 -mx-1 px-1 pb-1" role="tablist" aria-label="Metric">
          {options.map((o) => (
            <button
              key={o.id}
              role="tab"
              aria-selected={o.id === active}
              onClick={() => setMetric(o.id)}
              className={`pill whitespace-nowrap focusable transition-all duration-200 ${
                o.id === active
                  ? 'text-white shadow-flat'
                  : 'bg-white border border-line text-muted hover:border-brand-200 hover:text-ink'}`}
              style={o.id === active ? { background: accent } : undefined}
            >
              {o.label}
            </button>
          ))}
        </div>
      )}

      <div className="mt-4" style={{ minHeight: HEIGHT }}>
        {loading && <div className="skeleton rounded-xl2" style={{ height: HEIGHT }} aria-label="Loading chart" />}

        {!loading && drawn.length >= 2 && (
          <ResponsiveContainer width="100%" height={HEIGHT}>
            <AreaChart data={data} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={accent} stopOpacity={0.16} />
                  <stop offset="100%" stopColor={accent} stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid {...grid} />
              <XAxis dataKey="at" {...axis} tickFormatter={dayLabel} minTickGap={24} />
              {/*
                The axis fits the data rather than starting at zero.

                A follower count of 1.84 lakh plotted from a zero baseline is a
                flat line across the top of the frame: every real movement —
                the thing the chart exists to show — is compressed into two
                pixels. The reason a truncated axis is normally a lie is that
                it is usually unlabelled; this one prints its ticks, so the
                baseline is on screen and readable. The area fill is kept
                deliberately faint for the same reason, so the eye reads the
                line's slope rather than the block's area.
              */}
              <YAxis {...axis} width={58} tickFormatter={tick} domain={["auto", "auto"]} />
              <Tooltip
                cursor={{ stroke: TOKEN.brandSoft, strokeWidth: 1 }}
                content={<GrowthTooltip label={metricLabel(active, platformLabel)} />}
                isAnimationActive={!reduced}
                animationDuration={160}
              />
              <Area
                type="monotone"
                dataKey="value"
                stroke={accent}
                strokeWidth={2}
                fill={`url(#${gradientId})`}
                /* A gap is a gap: never bridge two readings across unsynced days. */
                connectNulls={false}
                dot={false}
                activeDot={{ r: 4, strokeWidth: 2, stroke: TOKEN.surface }}
                isAnimationActive={!reduced}
                animationDuration={700}
                animationEasing="ease-out"
              />
            </AreaChart>
          </ResponsiveContainer>
        )}

        {!loading && drawn.length < 2 && (
          <NotEnoughHistory
            points={drawn.length}
            value={drawn[0]?.value ?? null}
            firstEver={history?.coverage?.firstEver ?? null}
            metric={metricLabel(active, platformLabel)}
          />
        )}
      </div>
    </section>
  );
}

function GrowthTooltip({ active, payload, label, ...rest }) {
  if (!active || !payload?.length) return null;
  const point = payload[0];
  if (typeof point.value !== 'number') return null;

  return (
    <div className="bg-white rounded-xl2 border border-line shadow-lifted px-3 py-2">
      <p className="text-[11px] text-muted">
        {new Date(point.payload.at).toLocaleDateString('en-IN', {
          day: 'numeric', month: 'short', year: 'numeric',
        })}
      </p>
      <p className="font-display font-extrabold text-ink tnum text-lg leading-tight mt-0.5">
        {fullNumber(point.value)}
      </p>
      <p className="text-[11px] text-muted">{rest.label ?? label}</p>
    </div>
  );
}

/**
 * The two states a young history has.
 *
 * Deliberately not an error and not a shrug: the page explains that the series
 * begins when recording began, which is the one thing that makes an empty
 * chart reassuring rather than broken.
 */
function NotEnoughHistory({ points, value, firstEver, metric }) {
  return (
    <div className="rounded-xl2 border border-dashed border-line bg-bg/60 px-5 py-10 text-center"
         style={{ minHeight: HEIGHT }}>
      <p className="font-display font-bold text-ink text-sm">
        {points === 0 ? 'No history recorded yet' : 'One reading so far'}
      </p>

      {points === 1 && typeof value === 'number' && (
        <p className="stat-num text-2xl mt-2">{fullNumber(value)}</p>
      )}

      <p className="text-sm text-muted mt-2 max-w-md mx-auto leading-relaxed">
        {points === 0
          ? 'Marqueiver records one reading per day from your sync. This chart fills in from the first one — nothing before it can be shown, because it was never measured.'
          : `${metric} needs two readings before it can be drawn as a line. The next daily sync adds the second.`}
      </p>

      {firstEver && (
        <p className="text-[11px] text-muted mt-3">
          History starts {new Date(firstEver).toLocaleDateString('en-IN', {
            day: 'numeric', month: 'short', year: 'numeric',
          })}
        </p>
      )}
    </div>
  );
}