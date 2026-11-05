import { useId } from 'react';
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { TOKEN, axis, barShape, grid } from '../../lib/chart-theme';
import { usePrefersReducedMotion } from '../../lib/motion';

/**
 * One series over time.
 *
 * ── Single series, on purpose ───────────────────────────────────────────────
 *
 * Each chart draws exactly one measure, so no colour has to distinguish one line
 * from another and no legend is needed — the card's title names the series, which
 * is the only label there is to read. Four one-colour charts read calmer than one
 * four-colour chart, and they can be compared side by side because they share an
 * x-axis.
 *
 * It also sidesteps the mistake this section would otherwise invite: creators
 * (hundreds) and revenue (lakhs) on one plot needs two y-scales, and a dual-axis
 * chart can be made to show any correlation you like by choosing the scales. Two
 * charts, one axis each.
 *
 * ── Area or bars ────────────────────────────────────────────────────────────
 *
 * Both are magnitude on a common baseline. Area for a quantity that accumulates
 * continuously — registrations, revenue — where the slope is the story. Bars for
 * discrete events counted per month, where each month is a thing rather than a
 * point on a curve. Not for variety: the mark says which kind of number it is.
 *
 * ── Why the axis starts at zero ─────────────────────────────────────────────
 *
 * These are counts and amounts from zero, and the question is "how much" — so the
 * baseline is meaningful and the area's height is readable as the value. (The
 * public app's follower chart truncates its axis, correctly: 1.84 lakh followers
 * from a zero baseline is a flat line. That is a different question — "how did
 * this move" — on a series that never starts near zero.)
 *
 * ── Motion ──────────────────────────────────────────────────────────────────
 *
 * The entrance is Recharts' left-to-right reveal: the line arrives in time order,
 * which is a drawing animation rather than decoration. Off entirely under
 * `prefers-reduced-motion` — Recharts takes that as a prop, so CSS alone would
 * not stop it.
 */
export default function GrowthChart({
  data,
  xKey = 'month',
  yKey,
  kind = 'area',
  accent = TOKEN.brand,
  /** Formats the y-axis ticks. Identity by default. */
  formatAxis = (v) => String(v),
  /** Formats the tooltip's figure — the exact value, not the axis's short form. */
  formatValue = (v) => String(v),
  /** What the tooltip calls the number. */
  seriesLabel,
}) {
  const reduced = usePrefersReducedMotion();

  /*
    A gradient id unique to this instance. With a fixed id, four charts on one
    page all resolve `url(#…)` to whichever definition the browser saw first — so
    every chart would be painted in the first one's colour.
  */
  const gradientId = `mq-admin-chart-${useId().replace(/[^\w-]/g, '')}`;

  const common = {
    data,
    margin: { top: 8, right: 6, left: -6, bottom: 0 },
  };

  const axes = (
    <>
      <CartesianGrid {...grid} />
      <XAxis dataKey={xKey} {...axis} dy={4} />
      <YAxis {...axis} width={52} tickFormatter={formatAxis} allowDecimals={false} />
      <Tooltip
        content={<ChartTooltip seriesLabel={seriesLabel} format={formatValue} />}
        cursor={kind === 'bar'
          ? { fill: 'rgba(124,58,237,0.06)' }
          : { stroke: TOKEN.brandSoft, strokeWidth: 1 }}
        isAnimationActive={!reduced}
        animationDuration={160}
      />
    </>
  );

  return (
    <ResponsiveContainer width="100%" height="100%">
      {kind === 'bar' ? (
        <BarChart {...common}>
          {axes}
          <Bar
            dataKey={yKey}
            fill={accent}
            {...barShape}
            isAnimationActive={!reduced}
            animationDuration={600}
          />
        </BarChart>
      ) : (
        <AreaChart {...common}>
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={accent} stopOpacity={0.18} />
              <stop offset="100%" stopColor={accent} stopOpacity={0} />
            </linearGradient>
          </defs>
          {axes}
          <Area
            type="monotone"
            dataKey={yKey}
            stroke={accent}
            strokeWidth={2}
            fill={`url(#${gradientId})`}
            /*
              A dot on every reading is six things competing with the line. The
              active dot appears on hover, where it is confirming what is being
              read, and carries a surface-coloured ring so it stays visible over
              the fill.
            */
            dot={false}
            activeDot={{ r: 4, strokeWidth: 2, stroke: TOKEN.surface }}
            isAnimationActive={!reduced}
            animationDuration={700}
            animationEasing="ease-out"
          />
        </AreaChart>
      )}
    </ResponsiveContainer>
  );
}

/**
 * The tooltip.
 *
 * Written out rather than styled through Recharts' `contentStyle` so it is the
 * product's raised surface — same radius, same hairline, same shadow as every
 * other floating thing in the app.
 *
 * The figure is in ink, not the series colour: text wears text colours, and the
 * chart's own mark is what carries identity.
 *
 * The series name is `seriesLabel`, not `label`. Recharts injects its own `label`
 * — the x value — into whatever component it is given as `content`, so a prop of
 * that name is silently overwritten and the tooltip prints the month twice.
 */
function ChartTooltip({ active, payload, label, seriesLabel, format }) {
  if (!active || !payload?.length) return null;
  const point = payload[0];
  if (typeof point.value !== 'number') return null;

  return (
    <div className="rounded-xl2 border border-line bg-white shadow-pop px-3 py-2">
      <p className="text-[11px] text-muted">{point.payload?.month ?? label ?? ''}</p>
      <p className="admin-stat text-[1.05rem] mt-0.5">{format(point.value)}</p>
      {seriesLabel && <p className="text-[11px] text-muted mt-0.5">{seriesLabel}</p>}
    </div>
  );
}
