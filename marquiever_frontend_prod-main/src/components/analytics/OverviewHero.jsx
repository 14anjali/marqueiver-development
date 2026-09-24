import { useMemo, useState } from 'react';
import {
  ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, CartesianGrid,
} from 'recharts';
import { motion } from 'framer-motion';
import { Platform } from '../icons';
import { axis, grid, TOKEN } from '../../lib/chart-theme';
import { usePrefersReducedMotion } from '../../lib/motion';
import { axisFormatter, compact, fullNumber, metricLabel, signedPct } from './social-metrics';
import { themeFor } from './platform-theme';
import { CountUp, MultiMiniArea } from './visuals';

/**
 * The first thing on the page: every connected platform, in one frame.
 *
 * ── Why this replaced a grid of cards ───────────────────────────────────────
 *
 * The page used to open with four equal tiles, which is the shape of a status
 * board — a thing you glance at. This is a creator's own performance, and the
 * question they arrive with is "is it going up", which is a question about a
 * line, not a number. So the line is the opening, at full width, with the
 * platforms overlaid so the comparison is free.
 *
 * ── The one honest difficulty, and how it is handled ────────────────────────
 *
 * Overlaying platforms of very different sizes on a shared axis draws the
 * smallest as a flat line along the floor. Two things address it without
 * distorting anything:
 *
 *   · clicking a platform in the legend isolates it, which re-scales the axis
 *     to that platform alone — so a small channel is one click from readable;
 *   · the totals rail beside the chart prints every platform's real figure and
 *     real change, so no platform's magnitude depends on being legible in the
 *     drawing.
 *
 * The axis is never normalised per series. Stacking unlike platforms onto a
 * shared 0–100 scale would make the picture comfortable by making it false.
 */

const HEIGHT = 320;

/** The largest value one platform reaches in the visible rows. */
const maxOf = (rows, id) => rows.reduce(
  (m, r) => (typeof r[id] === 'number' && r[id] > m ? r[id] : m),
  Number.NEGATIVE_INFINITY,
);

export default function OverviewHero({ platforms, range, onRangeChange, ranges }) {
  const reduced = usePrefersReducedMotion();
  const [metric, setMetric] = useState('followers');
  const [isolated, setIsolated] = useState(null);

  const live = platforms.filter((p) => p.connected);

  /*
    Which metrics can be charted across the connected platforms — keyed by
    what they are *called*, not by the platform's field name.

    Instagram's `reach` and a Facebook Page's `page_impressions_unique` are
    both Reach. Keyed by field name, the switcher showed two buttons both
    labelled "Reach", each drawing one platform. Keyed by label, there is one
    Reach button and it draws both, with `byPlatform` remembering which field
    to read on each.
  */
  const metricOptions = useMemo(() => {
    const byLabel = new Map();
    for (const p of live) {
      for (const n of p.history?.metricNames ?? []) {
        const label = metricLabel(n);
        const entry = byLabel.get(label) ?? { id: label, label, byPlatform: {} };
        entry.byPlatform[p.id] ??= n;
        byLabel.set(label, entry);
      }
    }
    return [
      { id: 'followers', label: 'Audience', byPlatform: Object.fromEntries(live.map((p) => [p.id, 'followers'])) },
      ...[...byLabel.values()].sort((a, b) => a.label.localeCompare(b.label)),
    ];
  }, [live]);

  const activeOption = metricOptions.find((o) => o.id === metric) ?? metricOptions[0];
  const active = activeOption?.id ?? 'followers';

  /*
    One row per day across all platforms, so the chart has a single shared time
    axis rather than three that happen to overlap. A platform with no reading
    that day contributes nothing, and `connectNulls={false}` leaves the gap.
  */
  const rows = useMemo(() => {
    const byDay = new Map();
    for (const p of live) {
      const field = activeOption?.byPlatform?.[p.id];
      if (!field) continue;
      for (const pt of p.history?.points ?? []) {
        const key = new Date(pt.at).toISOString().slice(0, 10);
        const row = byDay.get(key) ?? { at: pt.at };
        const v = field === 'followers' ? pt.followers : pt.metrics?.[field];
        if (typeof v === 'number') row[p.id] = v;
        byDay.set(key, row);
      }
    }
    return [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, r]) => r);
  }, [live, activeOption]);

  const shown = isolated ? live.filter((p) => p.id === isolated) : live;
  const drawable = shown.filter((p) => rows.filter((r) => typeof r[p.id] === 'number').length >= 2);

  /*
    The axis fits the drawn values, rather than being left to include zero.

    Recharts' `auto` domain anchors an area chart at zero, which on three
    platforms of very different sizes pushed the two smaller ones into a band a
    few pixels tall along the floor. Fitting the data keeps all three legible;
    the ticks are printed, so the baseline is on screen and stated rather than
    assumed — the thing that makes a non-zero axis honest.
  */
  const values = rows.flatMap((r) => drawable.map((p) => r[p.id]))
    .filter((v) => typeof v === 'number');
  const pad = values.length ? (Math.max(...values) - Math.min(...values)) * 0.08 || 1 : 0;
  const domain = values.length
    ? [Math.floor(Math.min(...values) - pad), Math.ceil(Math.max(...values) + pad)]
    : ['auto', 'auto'];

  const totalAudience = live.reduce((sum, p) => sum + (p.followers ?? 0), 0);

  return (
    <section className="rounded-xl3 border border-line bg-white shadow-lifted overflow-hidden relative">
      {/* The one place the product's own gradient appears at full strength. */}
      <div
        className="pointer-events-none absolute -top-32 -right-24 w-[32rem] h-[32rem] rounded-full opacity-60"
        style={{
          background: 'radial-gradient(circle, rgba(167,139,250,.30) 0%, transparent 68%)',
          filter: 'blur(64px)',
        }}
        aria-hidden="true"
      />

      <div className="relative p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="eyebrow">Social media overview</p>
            <h2 className="font-display font-extrabold text-ink text-xl sm:text-2xl mt-1.5 tracking-tight">
              Your performance across every connected account
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {ranges.map((r) => (
              <button
                key={r}
                onClick={() => onRangeChange(r)}
                aria-pressed={r === range}
                className={`rounded-full px-3 py-1.5 text-xs font-semibold focusable
                            transition-all duration-200 ${
                  r === range
                    ? 'bg-brand-600 text-white shadow-flat'
                    : 'bg-white border border-line text-muted hover:border-brand-200 hover:text-ink'}`}
              >
                {r}
              </button>
            ))}
          </div>
        </div>

        {/* ── the overview strip ─────────────────────────────────────── */}
        <OverviewStrip live={live} totalAudience={totalAudience} />

        {/* ── metric switcher ────────────────────────────────────────── */}
        {metricOptions.length > 1 && (
          <div className="flex gap-2 overflow-x-auto no-scrollbar mt-6 -mx-1 px-1 pb-1"
               role="tablist" aria-label="Overview metric">
            {metricOptions.map((o) => (
              <button
                key={o.id}
                role="tab"
                aria-selected={o.id === active}
                onClick={() => setMetric(o.id)}
                className={`pill whitespace-nowrap focusable transition-all duration-200 ${
                  o.id === active
                    ? 'bg-ink text-white shadow-flat'
                    : 'bg-white border border-line text-muted hover:border-brand-200 hover:text-ink'}`}
              >
                {o.label}
              </button>
            ))}
          </div>
        )}

        {/* ── the chart and the totals rail ──────────────────────────── */}
        <div className="grid lg:grid-cols-12 gap-4 mt-4">
          <div className="lg:col-span-9 min-w-0">
            {drawable.length ? (
              <ResponsiveContainer width="100%" height={HEIGHT}>
                <AreaChart data={rows} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
                  <defs>
                    {live.map((p) => {
                      const t = themeFor(p.id);
                      return (
                        <linearGradient key={p.id} id={`hero-${p.id}`} x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor={t.stroke} stopOpacity={0.20} />
                          <stop offset="100%" stopColor={t.stroke} stopOpacity={0} />
                        </linearGradient>
                      );
                    })}
                  </defs>
                  <CartesianGrid {...grid} />
                  <XAxis
                    dataKey="at"
                    {...axis}
                    minTickGap={28}
                    tickFormatter={(v) => new Date(v).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                  />
                  {/* Same dynamic precision as the section charts — see `axisFormatter`. */}
                  <YAxis
                    {...axis}
                    width={54}
                    tickFormatter={axisFormatter(values)}
                    domain={domain}
                  />
                  <Tooltip
                    cursor={{ stroke: TOKEN.brandSoft, strokeWidth: 1 }}
                    content={<HeroTooltip metric={activeOption?.label ?? 'Audience'} />}
                    isAnimationActive={!reduced}
                    animationDuration={160}
                  />
                  {/*
                    Painted largest-first, so the tallest area sits behind the
                    smaller ones rather than burying them. Three stacked
                    gradients also add up to a solid wash, so the fill is
                    lighter whenever more than one platform is drawn — the
                    lines stay the message, the fill stays the atmosphere.
                  */}
                  {[...drawable]
                    .sort((a, b) => maxOf(rows, b.id) - maxOf(rows, a.id))
                    .map((p, i) => {
                    const t = themeFor(p.id);
                    return (
                      <Area
                        key={p.id}
                        type="monotone"
                        dataKey={p.id}
                        name={t.label}
                        stroke={t.stroke}
                        strokeWidth={2.25}
                        fill={`url(#hero-${p.id})`}
                        fillOpacity={drawable.length > 1 ? 0.55 : 1}
                        connectNulls={false}
                        dot={false}
                        activeDot={{ r: 4, strokeWidth: 2, stroke: TOKEN.surface }}
                        isAnimationActive={!reduced}
                        animationDuration={800}
                        animationBegin={reduced ? 0 : i * 130}
                        animationEasing="ease-out"
                      />
                    );
                  })}
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <EmptyChart live={live} />
            )}
          </div>

          <div className="lg:col-span-3 space-y-2">
            {live.map((p) => (
              <TotalRow
                key={p.id}
                platform={p}
                metric={activeOption?.byPlatform?.[p.id] ?? 'followers'}
                label={activeOption?.label}
                isolated={isolated}
                onToggle={() => setIsolated(isolated === p.id ? null : p.id)}
              />
            ))}
            {isolated && (
              <p className="text-[11px] text-muted px-1">
                Showing {themeFor(isolated).label} only — the axis is scaled to it.
              </p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

/* ─────────────────────────── the overview strip ─────────────────────────── */

/**
 * Combined figures, each over a shape of all platforms' trends.
 *
 * Audience is a sum and therefore real. The rest are only shown when at least
 * one connected platform actually served them, and the label says how many
 * platforms the figure covers — a "Reach" that silently means "Instagram only"
 * is the kind of number that gets quoted in a pitch and later turns out to
 * have been something else.
 */
function OverviewStrip({ live, totalAudience }) {
  const cards = useMemo(() => {
    const out = [{
      key: 'followers',
      label: 'Total audience',
      value: totalAudience,
      covered: live.length,
      series: live.map((p) => ({
        id: p.id,
        stroke: themeFor(p.id).stroke,
        values: (p.history?.points ?? []).map((pt) => pt.followers),
      })),
      summary: combinedChange(live, 'followers'),
    }];

    /*
      Grouped by label, not by metric name.

      Instagram calls it `reach` and a Facebook Page calls it
      `page_impressions_unique`, and both are Reach — keyed by name, the strip
      showed two separate cards both titled "Reach", which reads as a bug and
      halves the figure the reader wanted. Grouping means one Reach card
      covering both platforms, which is also the number they were after.
    */
    const groups = new Map();
    for (const name of ['reach', 'page_impressions_unique', 'views', 'page_impressions',
                        'total_interactions', 'page_post_engagements', 'accounts_engaged']) {
      for (const p of live) {
        const m = p.metrics?.[name];
        if (m?.available !== true || typeof m.value !== 'number') continue;

        const label = metricLabel(name);
        const g = groups.get(label) ?? { label, value: 0, members: [] };
        // One platform per group: a Page serving both `page_impressions_unique`
        // and `page_impressions` must not be counted into Reach twice.
        if (g.members.some((x) => x.id === p.id)) continue;

        g.value += m.value;
        g.members.push({ id: p.id, name });
        groups.set(label, g);
      }
    }

    for (const g of groups.values()) {
      const holders = g.members.map((m) => ({
        platform: live.find((p) => p.id === m.id),
        name: m.name,
      }));

      out.push({
        key: g.label,
        label: g.label,
        value: g.value,
        covered: holders.length,
        series: holders.map(({ platform, name }) => ({
          id: platform.id,
          stroke: themeFor(platform.id).stroke,
          values: (platform.history?.points ?? []).map((pt) => pt.metrics?.[name] ?? null),
        })),
        summary: combinedChangeMixed(holders),
      });
      if (out.length >= 4) break;
    }
    return out;
  }, [live, totalAudience]);

  return (
    <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-3 mt-5">
      {cards.map((c, i) => (
        <motion.article
          key={c.key}
          className="rounded-xl2 border border-line bg-white/70 backdrop-blur-sm p-4 relative
                     overflow-hidden group transition-all duration-300
                     hover:shadow-lifted hover:-translate-y-0.5"
          initial={false}
          transition={{ delay: i * 0.04 }}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[11px] text-muted truncate">{c.label}</p>
              <p className="stat-num text-2xl mt-0.5"><CountUp value={c.value} /></p>
            </div>
            <Delta summary={c.summary} />
          </div>

          <p className="text-[10px] text-muted mt-1">
            {c.covered === 1 ? 'From 1 platform' : `Across ${c.covered} platforms`}
          </p>

          <div className="mt-2 -mx-1">
            <MultiMiniArea series={c.series} height={52} />
          </div>
        </motion.article>
      ))}
    </div>
  );
}

/**
 * The change in a combined figure over the window.
 *
 * Summed at each end rather than averaging the platforms' percentages, because
 * an average of percentages weights a 400-follower channel the same as a
 * 400,000-follower one. Platforms without two readings are left out of both
 * ends, so the comparison is always like for like.
 */
/**
 * The same arithmetic where each platform contributes under its own metric
 * name — Instagram's `reach` and a Page's `page_impressions_unique` summed as
 * one Reach figure.
 */
function combinedChangeMixed(holders) {
  let opening = 0;
  let latest = 0;
  let counted = 0;

  for (const { platform, name } of holders) {
    const s = platform.history?.summary?.[name];
    if (!s || typeof s.opening !== 'number' || typeof s.latest !== 'number') continue;
    opening += s.opening;
    latest += s.latest;
    counted += 1;
  }

  if (!counted || opening === 0) return null;
  return { change: latest - opening, changePct: ((latest - opening) / opening) * 100 };
}

function combinedChange(platforms, key) {
  let opening = 0;
  let latest = 0;
  let counted = 0;

  for (const p of platforms) {
    const s = p.history?.summary?.[key];
    if (!s || typeof s.opening !== 'number' || typeof s.latest !== 'number') continue;
    opening += s.opening;
    latest += s.latest;
    counted += 1;
  }

  if (!counted || opening === 0) return null;
  return { change: latest - opening, changePct: ((latest - opening) / opening) * 100 };
}

function Delta({ summary }) {
  const pct = signedPct(summary?.changePct);
  if (pct === null) return null;

  const up = summary.change > 0;
  const flat = summary.change === 0;

  return (
    <span className={`inline-flex items-center gap-0.5 rounded-full border px-2 py-0.5 text-[11px]
                      font-semibold tnum shrink-0 ${
      flat ? 'bg-bg text-muted border-line'
           : up ? 'bg-jade-50 text-jade-700 border-jade-100'
                : 'bg-rose-50 text-rose-600 border-rose-100'}`}
    >
      {!flat && <span aria-hidden="true">{up ? '↑' : '↓'}</span>}
      {pct}
    </span>
  );
}

/* ───────────────────────────── the totals rail ──────────────────────────── */

function TotalRow({ platform, metric, isolated, onToggle }) {
  const t = themeFor(platform.id);
  const dimmed = isolated && isolated !== platform.id;
  const value = metric === 'followers'
    ? platform.followers
    : platform.metrics?.[metric]?.value ?? null;

  return (
    <button
      onClick={onToggle}
      aria-pressed={isolated === platform.id}
      className={`w-full text-left rounded-xl2 border p-3 focusable transition-all duration-300
                  ${dimmed ? 'opacity-45' : 'opacity-100'}
                  ${isolated === platform.id ? 'border-transparent shadow-card' : 'border-line'}
                  bg-white hover:shadow-card`}
      style={isolated === platform.id ? { boxShadow: `0 0 0 1.5px ${t.stroke}33` } : undefined}
      title={isolated === platform.id ? `Show all platforms` : `Show ${t.label} only`}
    >
      <span className="flex items-center gap-2">
        <Platform name={platform.id} className="w-4 h-4 shrink-0" />
        <span className="text-xs font-semibold text-ink truncate">{t.label}</span>
        <span className="ml-auto w-2 h-2 rounded-full shrink-0" style={{ background: t.stroke }}
              aria-hidden="true" />
      </span>
      <span className="flex items-baseline justify-between gap-2 mt-1.5">
        <span className="stat-num text-lg">
          {typeof value === 'number' ? compact(value) : '—'}
        </span>
        <Delta summary={platform.history?.summary?.[metric]} />
      </span>
    </button>
  );
}

/* ───────────────────────────────── states ──────────────────────────────── */

function HeroTooltip({ active, payload, metric }) {
  if (!active || !payload?.length) return null;
  const rows = payload.filter((p) => typeof p.value === 'number');
  if (!rows.length) return null;

  return (
    <div className="bg-white rounded-xl2 border border-line shadow-lifted px-3 py-2 min-w-[11rem]">
      <p className="text-[11px] text-muted">
        {new Date(payload[0].payload.at).toLocaleDateString('en-IN', {
          day: 'numeric', month: 'short', year: 'numeric',
        })}
      </p>
      <ul className="mt-1.5 space-y-1">
        {rows.map((r) => (
          <li key={r.dataKey} className="flex items-center gap-2 text-[12px]">
            <Platform name={r.dataKey} className="w-3.5 h-3.5 shrink-0" />
            <span className="text-ink-soft">{r.name}</span>
            <span className="ml-auto stat-num text-[13px]">{fullNumber(r.value)}</span>
          </li>
        ))}
      </ul>
      <p className="text-[10px] text-muted mt-1.5">{metric}</p>
    </div>
  );
}

function EmptyChart({ live }) {
  const first = live
    .map((p) => p.history?.coverage?.firstEver)
    .filter(Boolean)
    .sort()[0];

  return (
    <div className="rounded-xl2 border border-dashed border-line bg-bg/50 grid place-items-center
                    text-center px-6" style={{ height: HEIGHT }}>
      <div>
        <p className="font-display font-bold text-ink text-sm">The line starts filling in from here</p>
        <p className="text-sm text-muted mt-2 max-w-md leading-relaxed">
          Marqueiver records one reading per platform per day from your sync. Two readings are
          needed before anything can be drawn — nothing earlier can be shown, because it was
          never measured.
        </p>
        {first && (
          <p className="text-[11px] text-muted mt-3">
            History starts {new Date(first).toLocaleDateString('en-IN', {
              day: 'numeric', month: 'short', year: 'numeric',
            })}
          </p>
        )}
      </div>
    </div>
  );
}