import { TOKEN } from '../lib/chart-theme';
import { count, rupeeAxis, rupeesFull } from '../lib/format';
import {
  IS_SAMPLE_DATA, blogOverview, brandOverview, creatorOverview,
  monthlyGrowth, platformStats, recentActivity,
} from '../data/dashboard';
import ChartCard from '../components/admin/ChartCard';
import GrowthChart from '../components/admin/GrowthChart';
import StatCard from '../components/admin/StatCard';
import CreatorOverview from '../components/admin/CreatorOverview';
import BrandOverview from '../components/admin/BrandOverview';
import RecentActivity from '../components/admin/RecentActivity';
import BlogOverview from '../components/admin/BlogOverview';
import { IconInfo } from '../components/icons';

/**
 * The operator's first screen.
 *
 * ── The order, and why the tiles are not at the top ─────────────────────────
 *
 * Charts first, then the tiles. A dashboard that opens with sixteen numbers is a
 * page you read; one that opens with a trend is a page you understand. The tiles
 * answer "how much right now" and the charts answer "which way is this going" —
 * the second question is the one that decides whether anything needs doing, so it
 * goes where the eye lands.
 *
 * Then the two sides of the marketplace, then what just happened, then content.
 * Roughly: direction → state → who → events → housekeeping.
 *
 * ── Every component below takes props ───────────────────────────────────────
 *
 * This page is the only file that imports the sample data. Nothing underneath it
 * knows where its numbers came from, so replacing the import with four fetches is
 * a change to this file and nothing else — and `loading` / `error` are already
 * threaded through every component for when those fetches exist.
 *
 * ── Why the banner is not optional ──────────────────────────────────────────
 *
 * These figures are invented. A "Pending Payouts: ₹3.2L" that an operator believes
 * is worse than no figure at all, because it is something they might act on. The
 * banner is driven by `IS_SAMPLE_DATA` in the data module, so it disappears when
 * the data becomes real rather than when someone remembers to delete it.
 */
export default function DashboardPage() {
  /*
    Fixed for now, and named rather than inlined: these are the two props every
    section already accepts, so wiring a real request means assigning them from a
    fetch instead of threading new arguments through eight components.
  */
  const loading = false;
  const error = null;

  return (
    <div className="space-y-8">
      {/* ── Page header ──────────────────────────────────────────────────── */}
      <header>
        <h1 className="font-display font-extrabold text-display-sm tracking-tight text-ink">
          Dashboard
        </h1>
        <p className="mt-2 text-[14.5px] text-muted leading-relaxed max-w-prose">
          Overview of what&apos;s happening across the Marqueiver platform.
        </p>

        {IS_SAMPLE_DATA && (
          <p className="admin-notice mt-4 flex items-start gap-2 max-w-2xl">
            <IconInfo className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              <strong className="font-semibold">Sample data.</strong>{' '}
              Every figure on this page is placeholder content — nothing here is read
              from the platform yet. Do not act on these numbers.
            </span>
          </p>
        )}
      </header>

      {/* ── 1. Growth and analytics ──────────────────────────────────────── */}
      <section aria-labelledby="growth-heading" className="min-w-0">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="growth-heading" className="admin-section-title">Growth &amp; Analytics</h2>
          <p className="text-[12px] text-muted">Last 6 months</p>
        </div>

        {/*
          Two by two from `xl`, stacked below. Each chart is single-series on its
          own axis: creators in the hundreds and revenue in lakhs cannot share a
          plot without two y-scales, and a dual-axis chart can be made to show any
          relationship you like by choosing the scales.
        */}
        <div className="mt-3 grid gap-4 xl:grid-cols-2 min-w-0">
          <ChartCard
            title="Creator Growth"
            subtitle="New creator registrations each month — not the running total."
            loading={loading}
            error={error}
            isEmpty={monthlyGrowth.length === 0}
          >
            <GrowthChart
              data={monthlyGrowth}
              yKey="creators"
              kind="area"
              accent={TOKEN.brand}
              formatAxis={count}
              formatValue={(v) => `${count(v)} creators`}
              seriesLabel="New creators"
            />
          </ChartCard>

          <ChartCard
            title="Brand Growth"
            subtitle="New brand registrations each month."
            loading={loading}
            error={error}
            isEmpty={monthlyGrowth.length === 0}
          >
            <GrowthChart
              data={monthlyGrowth}
              yKey="brands"
              kind="area"
              accent={TOKEN.brand}
              formatAxis={count}
              formatValue={(v) => `${count(v)} brands`}
              seriesLabel="New brands"
            />
          </ChartCard>

          <ChartCard
            title="Campaign Activity"
            subtitle="Campaigns created each month."
            loading={loading}
            error={error}
            isEmpty={monthlyGrowth.length === 0}
          >
            {/*
              Bars, not an area: a campaign is a discrete event counted per month,
              not a quantity flowing between readings. The mark says which kind of
              number it is.
            */}
            <GrowthChart
              data={monthlyGrowth}
              yKey="campaigns"
              kind="bar"
              accent={TOKEN.brand}
              formatAxis={count}
              formatValue={(v) => `${count(v)} campaigns`}
              seriesLabel="Campaigns created"
            />
          </ChartCard>

          <ChartCard
            title="Revenue Trend"
            subtitle="Platform commission earned each month."
            loading={loading}
            error={error}
            isEmpty={monthlyGrowth.length === 0}
          >
            {/*
              The one chart in ochre. The palette reserves it for money and uses it
              for nothing else, so this is not a fourth colour for variety — it is
              the same signal the rupee tiles carry.
            */}
            <GrowthChart
              data={monthlyGrowth}
              yKey="revenuePaise"
              kind="area"
              accent={TOKEN.money}
              formatAxis={rupeeAxis}
              formatValue={rupeesFull}
              seriesLabel="Commission earned"
            />
          </ChartCard>
        </div>
      </section>

      {/* ── 2. Platform overview ─────────────────────────────────────────── */}
      <section aria-labelledby="overview-heading" className="min-w-0">
        <h2 id="overview-heading" className="admin-section-title">Platform Overview</h2>
        <p className="admin-section-sub">Current totals across the platform.</p>

        {/* 1 → 2 → 4 columns. Tiles stay compact; the grid does the adapting. */}
        <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {platformStats.map((stat) => (
            <StatCard key={stat.id} stat={stat} loading={loading} />
          ))}
        </div>
      </section>

      {/* ── 3. Creator and brand ─────────────────────────────────────────── */}
      <section aria-label="Creator and brand overview" className="grid gap-4 lg:grid-cols-2 min-w-0">
        <CreatorOverview data={creatorOverview} loading={loading} error={error} />
        <BrandOverview data={brandOverview} loading={loading} error={error} />
      </section>

      {/* ── 4. Activity, 5. Blog ─────────────────────────────────────────── */}
      {/*
        Activity is the wider column: it is five rows of two lines each and the
        blog card is three numbers. Equal columns would leave one half empty and
        the other cramped.
      */}
      <div className="grid gap-4 lg:grid-cols-3 min-w-0">
        <div className="lg:col-span-2 min-w-0">
          <RecentActivity items={recentActivity} loading={loading} error={error} />
        </div>
        {/*
          `self-start` so the blog card sizes to its three rows instead of
          stretching to the activity feed's height, which would leave it mostly
          empty with its link stranded at the bottom.
        */}
        <div className="lg:self-start min-w-0">
          <BlogOverview data={blogOverview} loading={loading} error={error} />
        </div>
      </div>
    </div>
  );
}
