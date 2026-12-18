import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid,
  AreaChart, Area,
} from 'recharts';
import {
  Clock, Handshake, Send, ShieldCheck, Sparkle, Users, Wallet,
  BarChart as BarChartIcon, Check,
} from '../icons';
import {
  AnimatedNumber, Money, Progress, StatusPill,
} from '../feedback';
import { CountUp } from '../analytics/visuals';
import SegmentedTabs from '../SegmentedTabs';
import {
  TOKEN, axis, grid, rupeeAxis,
} from '../../lib/chart-theme';
import { rupee } from '../../lib/normalize';
import {
  rise, stagger, withReducedMotion, usePrefersReducedMotion,
} from '../../lib/motion';
import { RANGE_IDS } from '../analytics/campaign-metrics';
import { Panel, Empty, Due, initials } from './CreatorSections';
import {
  PERFORMANCE_METRICS, COMPARISON_METRICS,
} from './brand-dashboard-metrics';

/**
 * The brand dashboard, section by section.
 *
 * ── What this page is, and what it is not ───────────────────────────────────
 *
 * It is a brand's overview of everything already live on Marqueiver: their
 * campaigns, the people applying to them, the money committed and paid, and
 * the creators they are working with. It is not a second Campaign Analytics
 * page, a second Payments page or a second Applicants queue — every section
 * that could duplicate one of those instead shows a compact read of the same
 * real records and links straight to the screen that owns the detail.
 *
 * ── Shared shells ────────────────────────────────────────────────────────────
 *
 * `Panel`, `Empty`, `Due` and `initials` are imported from `CreatorSections`
 * rather than redeclared, because they are role-agnostic presentation shells
 * with no creator-specific assumption in them — the same reasoning that keeps
 * `MessagesPanel`, `RecentUpdates` and `ProfileHealth` imported directly into
 * `BrandDashboard.jsx` instead of being copied here a second time.
 */

/* ──────────────────────────── 1. the brand hero ───────────────────────────── */

function greeting(now = new Date()) {
  const h = now.getHours();
  if (h < 5) return 'Still up';
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

/**
 * The top of the page.
 *
 * Uses the brand's own uploaded cover image and logo when present — `profile
 * .coverUrl` and `profile.logo`, the same fields the public brand profile
 * renders — and falls back to the product's own gradient bloom when they are
 * not set, rather than a stock photo standing in for a company that has not
 * uploaded one yet.
 */
export function BrandHero({ profile, attentionCount, verified }) {
  const reduced = usePrefersReducedMotion();
  const name = profile?.companyName?.trim();
  const hasCover = Boolean(profile?.coverUrl);

  return (
    <motion.section
      variants={withReducedMotion(rise, reduced)}
      className="card-edge overflow-hidden relative"
    >
      <div
        className="relative h-20 sm:h-24"
        style={hasCover ? {
          backgroundImage: `url(${profile.coverUrl})`,
          backgroundSize: 'cover',
          backgroundPosition: 'center',
        } : undefined}
      >
        {!hasCover && (
          <div
            className="absolute inset-0"
            style={{ background: 'linear-gradient(120deg, rgba(124,58,237,.22), rgba(219,39,119,.16))' }}
            aria-hidden="true"
          />
        )}
        <div
          className="pointer-events-none absolute -top-16 -right-10 w-64 h-64 rounded-full opacity-[0.35]"
          style={{ background: 'radial-gradient(circle, rgba(167,139,250,.40) 0%, transparent 68%)', filter: 'blur(48px)' }}
          aria-hidden="true"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-white via-white/10 to-transparent" />
      </div>

      <div className="relative px-5 sm:px-6 pb-5 sm:pb-6 -mt-10">
        <div className="flex flex-col lg:flex-row lg:items-end gap-5 lg:gap-8">
          <div className="min-w-0 flex-1 flex items-end gap-4">
            {profile?.logo ? (
              <img
                src={profile.logo}
                alt=""
                className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl object-cover border-4 border-white shadow-lifted shrink-0 bg-white"
              />
            ) : (
              <span
                className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl border-4 border-white shadow-lifted shrink-0
                           wash text-brand-600 grid place-items-center font-display font-extrabold text-xl"
                aria-hidden="true"
              >
                {initials(name)}
              </span>
            )}

            <div className="min-w-0 pb-1">
              <p className="eyebrow">{greeting()}</p>
              <h1 className="font-display font-extrabold text-ink text-xl sm:text-2xl mt-0.5 truncate">
                {name || 'Your brand'}
              </h1>
              <p className="text-sm text-muted mt-1 leading-relaxed max-w-prose">
                {attentionCount > 0
                  ? `${attentionCount} thing${attentionCount === 1 ? '' : 's'} need${attentionCount === 1 ? 's' : ''} you — listed below.`
                  : 'Nothing is waiting on you. Here is where every campaign stands.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pb-1 shrink-0">
            <Link to="/campaigns/new" className="btn-cta text-[13px]">
              Create campaign <Send className="w-4 h-4" />
            </Link>
            <Link to="/discover" className="btn-outline text-[13px]">
              Find creators
            </Link>
            {verified && (
              <span className="pill-done">
                <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" /> Verified
              </span>
            )}
          </div>
        </div>
      </div>
    </motion.section>
  );
}

/* ─────────────────────────── 2. campaign overview ─────────────────────────── */

/**
 * The compact stat strip.
 *
 * Real counts, each with a secondary line that is a fact about that count
 * rather than filler — "3 need review" is a different sentence from "of 12
 * total", and the two counts they attach to are not the same number.
 *
 * ── Why one tile is conditional ────────────────────────────────────────────
 *
 * Brands publish their own campaigns, so `pending_review` is a legacy state:
 * the only campaigns in it are the ones that were sitting in the old approval
 * queue when it was removed. For every brand that never used that queue the
 * count is permanently zero, and a tile that can only ever read 0 teaches
 * people to stop reading the row. So it appears only for the brands that
 * actually have one, and the column count follows.
 */
export function OverviewStrip({ counts }) {
  const reduced = usePrefersReducedMotion();

  const tiles = [
    {
      label: 'Active campaigns', value: counts.active, to: '/campaigns',
      sub: counts.deadlinesThisWeek
        ? `${counts.deadlinesThisWeek} deadline${counts.deadlinesThisWeek === 1 ? '' : 's'} this week`
        : 'Live right now', icon: Handshake,
    },
    {
      label: 'Applications', value: counts.applications, to: '/campaigns',
      sub: counts.awaitingReview
        ? `${counts.awaitingReview} awaiting review`
        : 'All decided', icon: Send,
    },
    ...(counts.inReview > 0 ? [{
      label: 'In review', value: counts.inReview, to: '/campaigns',
      sub: 'From the old approval queue', icon: Clock,
    }] : []),
    {
      label: 'Completed', value: counts.completed, to: '/campaigns',
      sub: 'All time', icon: ShieldCheck,
    },
    {
      label: 'Drafts', value: counts.drafts, to: '/campaigns',
      sub: counts.rejected ? `${counts.rejected} need changes` : 'Unpublished', icon: BarChartIcon,
    },
    {
      label: 'Upcoming', value: counts.upcoming, to: '/campaigns',
      sub: 'Not started yet', icon: Sparkle,
    },
  ];

  /*
    Written out rather than interpolated: Tailwind scans source text for class
    names, so `xl:grid-cols-${n}` would compile to no rule at all and the row
    would silently fall back to three columns on a wide screen.
  */
  const wide = tiles.length === 6 ? 'xl:grid-cols-6' : 'xl:grid-cols-5';

  return (
    <motion.div
      variants={withReducedMotion(stagger, reduced)}
      className={`grid grid-cols-2 lg:grid-cols-3 ${wide} gap-3 sm:gap-4`}
    >
      {tiles.map((t) => (
        <motion.div key={t.label} variants={withReducedMotion(rise, reduced)}>
          <Link to={t.to} className="card card-interactive p-4 block h-full">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-muted">{t.label}</p>
              <t.icon className="w-3.5 h-3.5 text-brand-400 shrink-0" aria-hidden="true" />
            </div>
            <p className="stat-num text-2xl sm:text-3xl mt-1">
              <CountUp value={t.value} format={(n) => String(n)} />
            </p>
            <p className="text-[11px] text-muted mt-1 truncate">{t.sub}</p>
          </Link>
        </motion.div>
      ))}
    </motion.div>
  );
}

/* ─────────────────────────── 3. active campaigns ───────────────────────────── */

/**
 * The rich campaign cards — the heaviest section on the page, deliberately.
 *
 * Every figure is read straight from `activeCampaigns()`: real applicant
 * counts by status, real submission/approval counts from the campaign's own
 * deals, the real fill rate against the brand's own headcount target, and the
 * real money placed in escrow against the real total. Nothing here is a
 * six-stage pipeline invented for the card — it is the same `Campaign.status`
 * and applicant-status vocabulary the Applicants queue itself uses.
 */
export function ActiveCampaignsSection({ rows, total }) {
  const reduced = usePrefersReducedMotion();

  return (
    <Panel
      title="Active campaigns"
      sub="Nearest deliverable deadline first."
      to="/campaigns"
      toLabel={total ? `Explore campaigns (${total})` : 'Explore campaigns'}
      icon={Handshake}
    >
      {!rows.length ? (
        <Empty to="/campaigns/new" cta="Create a campaign">
          No campaigns are live right now. A campaign appears here once Marqueiver
          approves it and it opens for applications.
        </Empty>
      ) : (
        <motion.div variants={withReducedMotion(stagger, reduced)} className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
          {rows.map(({
            campaign: c, counts, approved, submitted, spent, total: campaignTotal, fillRate, deadline,
          }) => (
            <motion.article
              key={c._id}
              variants={withReducedMotion(rise, reduced)}
              className="panel p-4 flex flex-col"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-ink truncate">{c.title}</h3>
                  <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                    <StatusPill status={c.status} />
                    {(c.platforms ?? []).slice(0, 2).map((p) => (
                      <span key={p} className="chip capitalize">{p}</span>
                    ))}
                  </div>
                </div>
                {deadline && <Due date={deadline} now={Date.now()} />}
              </div>

              <dl className="grid grid-cols-3 gap-x-2 gap-y-2.5 mt-3.5">
                <div>
                  <dt className="text-[10px] text-muted">Applications</dt>
                  <dd className="stat-num text-base">{counts.total}</dd>
                </div>
                <div>
                  <dt className="text-[10px] text-muted">Shortlisted</dt>
                  <dd className="stat-num text-base">{counts.shortlisted}</dd>
                </div>
                <div>
                  <dt className="text-[10px] text-muted">Selected</dt>
                  <dd className="stat-num text-base">{counts.selected}</dd>
                </div>
                <div>
                  <dt className="text-[10px] text-muted">Submitted</dt>
                  <dd className="stat-num text-base">{submitted}</dd>
                </div>
                <div>
                  <dt className="text-[10px] text-muted">Approved</dt>
                  <dd className="stat-num text-base">{approved}</dd>
                </div>
                <div>
                  <dt className="text-[10px] text-muted">Budget</dt>
                  <dd className="text-[13px] font-semibold text-ink tnum">
                    {campaignTotal !== null ? <Money amount={campaignTotal} /> : '—'}
                  </dd>
                </div>
              </dl>

              <div className="mt-3.5 space-y-2.5">
                {fillRate !== null && (
                  <Progress value={fillRate} label={`Roster filled (${counts.selected} of ${c.commercials?.creatorCount})`} />
                )}
                {campaignTotal !== null && campaignTotal > 0 && (
                  <Progress value={spent} max={campaignTotal} tone="money" label={`Spent ${rupee(spent)} of ${rupee(campaignTotal)}`} />
                )}
              </div>

              <Link
                to={`/campaigns/${c._id}`}
                className="btn-outline w-full text-[13px] mt-4 justify-center"
              >
                Manage campaign
              </Link>
            </motion.article>
          ))}
        </motion.div>
      )}
    </Panel>
  );
}

/* ─────────────────────────── 4. the pipeline funnel ────────────────────────── */

/**
 * Applications → Shortlisted → Selected → Active → Completed, as ordered
 * horizontal bars.
 *
 * Bars rather than a drawn funnel shape, for the same reason `chart-theme.js`
 * uses bars for every state chart in this product: magnitude belongs on a
 * common baseline, and a funnel graphic makes width comparisons the eye is
 * bad at ("is that 40% or 55% of the top bar?") where a labelled bar makes
 * them exact. Widths are relative to the largest stage, which is always
 * "Applications" or close to it, so the shape still reads as a funnel.
 */
export function PipelineFunnel({ funnel }) {
  const reduced = usePrefersReducedMotion();
  const max = Math.max(1, ...funnel.map((f) => f.value));
  const anything = funnel.some((f) => f.value > 0);

  return (
    <Panel
      title="Application pipeline"
      sub="Where every applicant across your live campaigns stands right now."
      to="/campaigns"
      toLabel="Review applications"
      icon={Send}
    >
      {!anything ? (
        <Empty to="/campaigns" cta="View campaigns">
          No applications yet on your live campaigns.
        </Empty>
      ) : (
        <motion.ul variants={withReducedMotion(stagger, reduced)} className="space-y-3">
          {funnel.map((f, i) => {
            const pct = Math.max(f.value > 0 ? 3 : 0, (f.value / max) * 100);
            return (
              <motion.li key={f.id} variants={withReducedMotion(rise, reduced)}>
                <div className="flex items-baseline justify-between mb-1">
                  <span className="text-[12px] font-medium text-ink">{f.label}</span>
                  <span className="stat-num text-sm">{f.value}</span>
                </div>
                <div className="track">
                  <motion.div
                    className="track-fill"
                    style={{ background: `linear-gradient(90deg, ${TOKEN.brand}, ${TOKEN.pink})` }}
                    initial={reduced ? false : { width: 0 }}
                    animate={{ width: `${pct}%` }}
                    transition={reduced ? { duration: 0 } : { duration: 0.7, ease: [0.2, 0.7, 0.3, 1], delay: i * 0.06 }}
                  />
                </div>
              </motion.li>
            );
          })}
        </motion.ul>
      )}
    </Panel>
  );
}

/* ─────────────────────── 5. campaign performance graph ─────────────────────── */

/**
 * One coherent, animated graph with a metric selector and a range selector —
 * the section the brief calls out as the main graph.
 *
 * The metric options are `PERFORMANCE_METRICS` from `brand-dashboard-metrics`:
 * applications, shortlisted, selected, submitted, approved. Reach, engagement
 * and views are not offered, on purpose — see that module's header for why.
 * Bars, not a smoothed line, because every one of these is a count of
 * discrete events, for the same reason `CampaignAnalytics`'s activity chart
 * uses bars: a curve through them would draw values that never happened.
 */
export function CampaignPerformanceGraph({ campaigns, deals, seriesFn, hasAnyMetricFn }) {
  const reduced = usePrefersReducedMotion();
  const [metric, setMetric] = useState('applications');
  const [range, setRange] = useState('30D');

  const rows = useMemo(() => seriesFn(campaigns, deals, range), [campaigns, deals, range, seriesFn]);
  const anything = useMemo(() => hasAnyMetricFn(rows, [metric]), [rows, metric, hasAnyMetricFn]);
  const activeMeta = PERFORMANCE_METRICS.find((m) => m.id === metric);

  return (
    <Panel
      title="Campaign performance"
      sub="One metric at a time, over a timeframe you choose."
      icon={BarChartIcon}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedTabs
          idPrefix="perf-metric"
          label="Metric"
          options={PERFORMANCE_METRICS}
          value={metric}
          onChange={setMetric}
        />
        <div className="flex flex-wrap items-center gap-1.5">
          {RANGE_IDS.map((r) => (
            <button
              key={r}
              onClick={() => setRange(r)}
              aria-pressed={r === range}
              className={`rounded-full px-2.5 py-1 text-[11px] font-semibold focusable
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

      <div className="mt-4">
        {anything ? (
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={rows} margin={{ top: 10, right: 8, left: 0, bottom: 0 }} barCategoryGap="30%">
              <CartesianGrid {...grid} />
              <XAxis
                dataKey="at"
                {...axis}
                minTickGap={24}
                tickFormatter={(v) => new Date(v).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
              />
              <YAxis {...axis} width={30} allowDecimals={false} />
              <Tooltip
                cursor={{ fill: 'rgba(124,58,237,0.06)' }}
                labelFormatter={(v) => new Date(v).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                formatter={(v) => [v, activeMeta?.label]}
                contentStyle={{ borderRadius: 12, border: `1px solid ${TOKEN.line}`, fontSize: 12 }}
                isAnimationActive={!reduced}
              />
              <Bar
                dataKey={metric}
                name={activeMeta?.label}
                fill={TOKEN.brand}
                radius={[5, 5, 0, 0]}
                maxBarSize={34}
                isAnimationActive={!reduced}
                animationDuration={700}
              />
            </BarChart>
          </ResponsiveContainer>
        ) : (
          <div className="rounded-xl2 border border-dashed border-line bg-bg/50 grid place-items-center
                          text-center px-6" style={{ height: 260 }}>
            <p className="text-sm text-muted max-w-sm leading-relaxed">
              No {activeMeta?.label.toLowerCase()} in this timeframe. Try a longer range.
            </p>
          </div>
        )}
      </div>
    </Panel>
  );
}

/* ────────────────────────── 6. campaign comparison ─────────────────────────── */

/**
 * Campaigns compared on one chosen, real metric — horizontal bars, ordered
 * largest first, so the comparison reads as a ranking rather than a chart to
 * be studied.
 */
export function CampaignComparisonChart({ campaigns, deals, comparisonFn }) {
  const reduced = usePrefersReducedMotion();
  const [metric, setMetric] = useState('applications');

  const rows = useMemo(() => comparisonFn(campaigns, deals, metric), [campaigns, deals, metric, comparisonFn]);
  const activeMeta = COMPARISON_METRICS.find((m) => m.id === metric);
  const isMoney = metric === 'spend';

  return (
    <Panel title="Campaign comparison" sub="How your campaigns stack up against each other." icon={BarChartIcon}>
      <SegmentedTabs
        idPrefix="cmp-metric"
        label="Compare by"
        options={COMPARISON_METRICS}
        value={metric}
        onChange={setMetric}
      />

      <div className="mt-4">
        {!rows.length ? (
          <Empty>No campaigns have {activeMeta?.label.toLowerCase()} to compare yet.</Empty>
        ) : (
          <ResponsiveContainer width="100%" height={Math.max(120, rows.length * 44)}>
            <BarChart
              data={rows}
              layout="vertical"
              margin={{ top: 4, right: 24, left: 0, bottom: 4 }}
              barCategoryGap="28%"
            >
              <CartesianGrid {...grid} horizontal={false} />
              <XAxis type="number" {...axis} tickFormatter={isMoney ? rupeeAxis : undefined} allowDecimals={false} />
              <YAxis
                type="category"
                dataKey="title"
                {...axis}
                width={120}
                tickFormatter={(v) => (v?.length > 16 ? `${v.slice(0, 15)}…` : v)}
              />
              <Tooltip
                formatter={(v) => [isMoney ? rupee(v) : v, activeMeta?.label]}
                contentStyle={{ borderRadius: 12, border: `1px solid ${TOKEN.line}`, fontSize: 12 }}
                cursor={{ fill: 'rgba(124,58,237,0.06)' }}
                isAnimationActive={!reduced}
              />
              <Bar dataKey="value" fill={TOKEN.pink} radius={[0, 5, 5, 0]} maxBarSize={22} isAnimationActive={!reduced} animationDuration={700} />
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
    </Panel>
  );
}

/* ─────────────────────────────── 7. expenses ───────────────────────────────── */

/**
 * How much a brand is spending, distinct from what has actually been paid.
 *
 * "Spend" here means verified money that has cleared (`expensesSummary`'s
 * `spent`, driven off `Transaction.status`), plotted over time by when each
 * payment actually cleared — not a projected or invented historical curve.
 */
export function ExpensesPanel({ summary, series, range, onRangeChange }) {
  const reduced = usePrefersReducedMotion();
  const anything = series.some((r) => r.value > 0);

  return (
    <Panel title="Expenses" sub="What your campaigns have committed and spent." icon={Wallet} tone="panel-money">
      <dl className="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-3">
        <div>
          <dt className="text-[11px] text-muted">Allocated</dt>
          <dd className="text-lg font-semibold text-money-700 tnum mt-0.5">
            {summary.allocated !== null ? <AnimatedNumber value={summary.allocated} format={rupee} /> : '—'}
          </dd>
        </div>
        <div>
          <dt className="text-[11px] text-muted">Spent</dt>
          <dd className="text-lg font-semibold text-ink tnum mt-0.5"><AnimatedNumber value={summary.spent} format={rupee} /></dd>
        </div>
        <div>
          <dt className="text-[11px] text-muted">Pending</dt>
          <dd className="text-lg font-semibold text-ink tnum mt-0.5"><AnimatedNumber value={summary.pending} format={rupee} /></dd>
        </div>
        <div>
          <dt className="text-[11px] text-muted">Remaining</dt>
          <dd className="text-lg font-semibold text-ink tnum mt-0.5">
            {summary.remaining !== null ? <AnimatedNumber value={summary.remaining} format={rupee} /> : '—'}
          </dd>
        </div>
      </dl>

      {summary.allocated !== null && summary.allocated > 0 && (
        <Progress value={summary.spent} max={summary.allocated} tone="money" label="Of allocated budget" className="mt-4" />
      )}

      <div className="flex items-center justify-between mt-5 mb-2">
        <p className="text-[11px] text-muted">Spend over time</p>
        <div className="flex flex-wrap items-center gap-1.5">
          {RANGE_IDS.map((r) => (
            <button
              key={r}
              onClick={() => onRangeChange(r)}
              aria-pressed={r === range}
              className={`rounded-full px-2.5 py-1 text-[11px] font-semibold focusable transition-colors ${
                r === range ? 'bg-money-600 text-white' : 'bg-white border border-line text-muted hover:text-ink'}`}
            >
              {r}
            </button>
          ))}
        </div>
      </div>

      {!anything ? (
        <Empty>No verified payments in this timeframe.</Empty>
      ) : (
        <ResponsiveContainer width="100%" height={180}>
          <AreaChart data={series} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
            <defs>
              <linearGradient id="brand-spend-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={TOKEN.money} stopOpacity={0.28} />
                <stop offset="100%" stopColor={TOKEN.money} stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid {...grid} />
            <XAxis
              dataKey="at"
              {...axis}
              minTickGap={24}
              tickFormatter={(v) => new Date(v).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
            />
            <YAxis {...axis} width={44} tickFormatter={rupeeAxis} />
            <Tooltip
              formatter={(v) => [rupee(v), 'Spent']}
              labelFormatter={(v) => new Date(v).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
              contentStyle={{ borderRadius: 12, border: `1px solid ${TOKEN.line}`, fontSize: 12 }}
              isAnimationActive={!reduced}
            />
            <Area
              type="monotone"
              dataKey="value"
              stroke={TOKEN.money}
              strokeWidth={2}
              fill="url(#brand-spend-fill)"
              isAnimationActive={!reduced}
              animationDuration={700}
            />
          </AreaChart>
        </ResponsiveContainer>
      )}
    </Panel>
  );
}

/* ─────────────────────────────── 8. payments ───────────────────────────────── */

/**
 * What has actually moved, versus what Expenses says is committed.
 *
 * Deliberately narrow: four gateway states and the latest cleared payment,
 * with everything else — methods, retries, the full ledger — left to
 * `/earnings`, which already owns that. Duplicating it here would be a second
 * place for a payment's status to disagree with the one Payments itself shows.
 */
export function PaymentsPanel({ summary }) {
  const tiles = [
    { label: 'Paid', value: summary.paid, tone: 'text-jade-700' },
    { label: 'Pending', value: summary.pending, tone: 'text-ink' },
    { label: 'Processing', value: summary.processing, tone: 'text-ink' },
    { label: 'Failed', value: summary.failed, tone: 'text-rose-600' },
  ];

  return (
    <Panel title="Payments" sub="What has actually been paid, pending or failed." to="/earnings" toLabel="View payments" icon={Check}>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
        {tiles.map((t) => (
          <div key={t.label}>
            <dt className="text-[11px] text-muted">{t.label}</dt>
            <dd className={`text-lg font-semibold tnum mt-0.5 ${t.tone}`}>
              <AnimatedNumber value={t.value} format={rupee} />
            </dd>
          </div>
        ))}
      </dl>

      {summary.latest ? (
        <div className="mt-4 pt-3 border-t border-line/70">
          <p className="text-[11px] text-muted">Latest payment</p>
          <div className="flex items-center justify-between mt-1">
            <span className="text-[13px] font-medium text-ink">
              {new Date(summary.latest.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
            </span>
            <Money amount={summary.latest.amount} />
          </div>
        </div>
      ) : (
        <p className="text-[11px] text-muted mt-4">No cleared payments yet.</p>
      )}
    </Panel>
  );
}

/* ─────────────────────────── 9. creator performance ────────────────────────── */

/**
 * Brand-centric creator cards.
 *
 * Every figure is a real per-collaboration fact from Deal — deliverables
 * submitted, approved, on-time — never an invented "creator score". Follower
 * counts and category come from the applicant's embedded `profile` snapshot
 * (`APPLICANT_PROFILE_FIELDS` on the server), the same data the Applicants
 * queue itself shows, not a second fetch of the creator's live profile.
 */
export function CreatorPerformanceSection({ rows }) {
  const reduced = usePrefersReducedMotion();

  return (
    <Panel title="Creator performance" sub="Your selected creators, by real delivery record." to="/discover" toLabel="Find more creators" icon={Users}>
      {!rows.length ? (
        <Empty to="/campaigns" cta="Review applications">
          No selected creators yet. Once you select an applicant, their delivery
          record appears here.
        </Empty>
      ) : (
        <motion.div variants={withReducedMotion(stagger, reduced)} className="grid gap-3 sm:grid-cols-2">
          {rows.map(({ applicant, campaignTitle, record }) => {
            const p = applicant?.profile ?? {};
            return (
              <motion.div key={applicant._id ?? applicant.creator ?? p.user} variants={withReducedMotion(rise, reduced)} className="panel p-3.5">
                <div className="flex items-center gap-3">
                  {p.avatarUrl ? (
                    <img src={p.avatarUrl} alt="" className="w-10 h-10 rounded-full object-cover shrink-0" />
                  ) : (
                    <span className="w-10 h-10 rounded-full wash text-brand-600 grid place-items-center text-[11px] font-bold shrink-0" aria-hidden="true">
                      {initials(p.displayName)}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-semibold text-ink truncate">{p.displayName ?? 'Creator'}</p>
                    <p className="text-[11px] text-muted truncate">
                      {p.categories?.[0] ?? campaignTitle}
                    </p>
                  </div>
                  {typeof p.totalAudience === 'number' && (
                    <span className="text-[11px] text-muted shrink-0 tnum">{p.totalAudience.toLocaleString('en-IN')} audience</span>
                  )}
                </div>

                <p className="text-[11px] text-muted mt-2 truncate">{campaignTitle}</p>

                <dl className="grid grid-cols-3 gap-2 mt-3">
                  <div>
                    <dt className="text-[10px] text-muted">Deliverables</dt>
                    <dd className="stat-num text-base">{record.deliverables}</dd>
                  </div>
                  <div>
                    <dt className="text-[10px] text-muted">Approved</dt>
                    <dd className="stat-num text-base">{record.approved}</dd>
                  </div>
                  <div>
                    <dt className="text-[10px] text-muted">On-time</dt>
                    <dd className="text-[13px] font-semibold text-ink mt-0.5">
                      {record.onTimeRate === null ? '—' : `${Math.round(record.onTimeRate)}%`}
                    </dd>
                  </div>
                </dl>
              </motion.div>
            );
          })}
        </motion.div>
      )}
    </Panel>
  );
}