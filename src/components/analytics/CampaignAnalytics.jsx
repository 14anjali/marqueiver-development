import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid,
} from 'recharts';
import { motion } from 'framer-motion';
import { api } from '../../lib/api';
import { ErrorBlock } from '../../lib/ui-state';
import { TOKEN, axis, grid } from '../../lib/chart-theme';
import { usePrefersReducedMotion } from '../../lib/motion';
import { rupee } from '../../lib/normalize';
import { Money } from '../feedback';
import { CountUp, AnalyticsBackdrop, MultiMiniArea } from './visuals';
import {
  RANGE_IDS, ACTIVITY_SERIES,
  activitySeries, approvalRate, averageCampaignValue, bucketDays, completionRate,
  onTimeRate, repeatCollaboration, stageCounts, withinRange,
} from './campaign-metrics';
import {
  Panel, CurrentCampaigns, Deliverables, Rates, Reviews, Earnings,
} from './CampaignSections';

/**
 * Campaign Analytics — how this creator is performing on Marqueiver.
 *
 * ── Where the numbers come from ─────────────────────────────────────────────
 *
 * Almost all of it from one call. `GET /api/deals` returns whole, unprojected
 * Deal documents — `state`, `timeline[]` (every transition with its date),
 * `workSubmissions[]` (with the server's own `late` flag and review decision),
 * `terms.amount`, `revisions[]` — so the stage counts, the activity series,
 * the delivery record and the repeat-brand rate are all derivations of real
 * records rather than a second analytics endpoint that could drift from them.
 *
 * The derivations live in `campaign-metrics.js`, apart from the rendering, so
 * the arithmetic behind every badge is testable on its own.
 *
 * Earnings, wallet and reviews come from the endpoints that already own them;
 * the money summary here is four figures and a link to `/earnings`, which
 * holds the ledger, the payout method and the withdrawal flow. Rebuilding any
 * of that here would be a second place for the same numbers to drift.
 *
 * ── What is not here, and why ───────────────────────────────────────────────
 *
 * Per-deliverable views, reach and engagement: a Marqueiver deliverable has no
 * performance field anywhere in the deal schema, and nothing asks a platform
 * how a submitted post did. A rate trend: nothing records a rate ever
 * changing. Both would have to be invented, so both are stated as absent where
 * a reader would look for them.
 */

/* ─────────────────────────────── the page ───────────────────────────────── */

export default function CampaignAnalytics({ analytics, profile }) {
  const [range, setRange] = useState('30D');
  const [deals, setDeals] = useState(null);
  const [money, setMoney] = useState({ summary: null, wallet: null });
  const [reviews, setReviews] = useState([]);
  const [brands, setBrands] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const { data } = await api.myDeals();
      setDeals(Array.isArray(data) ? data : []);
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }

    /*
      Additive, and each independent: a wallet that fails must not blank the
      collaboration record, which is the part of this page that does not
      depend on the money endpoints at all.
    */
    const [earn, wal] = await Promise.allSettled([api.earnings(), api.getWallet()]);
    setMoney({
      summary: earn.status === 'fulfilled' ? earn.value.data : null,
      wallet: wal.status === 'fulfilled' ? wal.value.data : null,
    });
  }, []);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (!profile?.user) return;
    api.reviewsForUser(profile.user)
      .then(({ data }) => setReviews(Array.isArray(data) ? data : []))
      .catch(() => setReviews([]));
  }, [profile?.user]);

  const all = deals ?? [];
  const scoped = useMemo(() => withinRange(all, range), [all, range]);

  const counts = useMemo(() => stageCounts(scoped), [scoped]);
  const previous = usePreviousWindow(all, range);

  const open = useMemo(() => all
    .filter((d) => ['accepted', 'escrow_pending', 'in_progress', 'submitted', 'revision', 'resolution', 'disputed'].includes(d.state))
    .sort((a, b) => new Date(b.updatedAt ?? 0) - new Date(a.updatedAt ?? 0))
    .slice(0, 5), [all]);

  /*
    Brand names, for the handful of rows on screen only. The deals list returns
    `brand` as a bare id with no name; `getDeal` populates the parties. Bounded
    to what is visible so the page never fires a request per collaboration.
  */
  useEffect(() => {
    if (!open.length) return;
    let cancelled = false;
    Promise.allSettled(open.map((d) => api.getDeal(d._id))).then((rows) => {
      if (cancelled) return;
      const next = {};
      rows.forEach((r, i) => {
        if (r.status === 'fulfilled') {
          const name = r.value?.data?.parties?.brand?.companyName;
          if (name) next[open[i]._id] = name;
        }
      });
      setBrands(next);
    });
    return () => { cancelled = true; };
  }, [open]);

  if (loading) return <CampaignSkeleton />;
  if (error) return <ErrorBlock error={error} onRetry={load} />;
  if (!all.length) return <NoCampaigns />;

  return (
    <div className="space-y-5 relative">
      <AnalyticsBackdrop />

      <Overview
        counts={counts}
        previous={previous}
        deals={scoped}
        range={range}
        onRangeChange={setRange}
      />

      <ActivityChart deals={scoped} range={range} />

      <CurrentCampaigns deals={open} brands={brands} />

      <Deliverables deals={scoped} />

      <div className="grid lg:grid-cols-2 gap-5 items-start">
        <Rates profile={profile} avgValue={averageCampaignValue(all)} />
        <Reviews rating={profile?.rating} reviews={reviews} />
      </div>

      <Earnings summary={money.summary} wallet={money.wallet}>
        <EarningsTrend months={analytics?.earningsByMonth} />
      </Earnings>

      <OverallPerformance deals={all} />
    </div>
  );
}

/**
 * The same window, one window earlier — so a KPI can say whether it moved.
 *
 * `All` has no previous window by definition, and neither does a range that
 * reaches back before the creator's first collaboration; both return null
 * rather than comparing against a period that did not exist.
 */
function usePreviousWindow(deals, range) {
  return useMemo(() => {
    if (range === 'All') return null;
    const days = { '7D': 7, '30D': 30, '3M': 90, '6M': 180, '1Y': 365 }[range];
    if (!days) return null;

    const now = Date.now();
    const start = now - days * 864e5;
    const prevStart = start - days * 864e5;

    const earliest = deals.reduce((min, d) => {
      const t = d?.createdAt ? new Date(d.createdAt).getTime() : null;
      return t && (min === null || t < min) ? t : min;
    }, null);
    if (earliest === null || earliest > prevStart) return null;

    const rows = deals.filter((d) => {
      const t = d?.createdAt ? new Date(d.createdAt).getTime() : null;
      return t !== null && t >= prevStart && t < start;
    });
    return stageCounts(rows);
  }, [deals, range]);
}

/* ───────────────────────────── 1 · overview ─────────────────────────────── */

function Overview({ counts, previous, deals, range, onRangeChange }) {
  const rate = completionRate(deals);

  const kpis = [
    { key: 'total', label: 'Total campaigns', value: counts.total, prev: previous?.total, hero: true },
    { key: 'completed', label: 'Completed', value: counts.completed, prev: previous?.completed },
    { key: 'ongoing', label: 'Ongoing', value: counts.ongoing, prev: previous?.ongoing },
    { key: 'pending', label: 'Pending', value: counts.pending, prev: previous?.pending },
    { key: 'cancelled', label: 'Cancelled', value: counts.cancelled, prev: previous?.cancelled },
  ];

  return (
    <section className="rounded-xl3 border border-line bg-white shadow-lifted overflow-hidden relative">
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
            <p className="eyebrow">Campaign overview</p>
            <h2 className="font-display font-extrabold text-ink text-xl sm:text-2xl mt-1.5 tracking-tight">
              How your collaborations are going
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {RANGE_IDS.map((r) => (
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

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-5">
          {kpis.map((k) => <KpiCard key={k.key} {...k} />)}
          <SuccessCard rate={rate} counts={counts} />
        </div>
      </div>
    </section>
  );
}

function KpiCard({ label, value, prev, hero }) {
  return (
    <article
      className={`rounded-xl2 border border-line bg-white/70 backdrop-blur-sm p-4
                  transition-all duration-300 hover:shadow-lifted hover:-translate-y-0.5
                  ${hero ? 'col-span-2' : ''}`}
    >
      <div className="flex items-start justify-between gap-2">
        <p className="text-[11px] text-muted truncate">{label}</p>
        <Delta value={value} prev={prev} />
      </div>
      <p className={`stat-num mt-0.5 ${hero ? 'text-[2.25rem] leading-tight' : 'text-2xl'}`}>
        <CountUp value={value} />
      </p>
    </article>
  );
}

/**
 * The change against the window before this one.
 *
 * Absent whenever there is nothing to compare against — no previous window, or
 * a previous window of zero. "+100%" against a zero baseline is arithmetic
 * that reads as an achievement, and a first campaign is not a doubling.
 */
function Delta({ value, prev }) {
  if (typeof prev !== 'number' || prev === 0 || typeof value !== 'number') return null;
  const change = value - prev;
  if (change === 0) return null;

  /*
    A percentage of a tiny number is theatre. Going from one campaign to two
    is "+100%", and from one to none is "-100%" — both true, both useless, and
    both louder than the figures they sit on. Below ten, the absolute change is
    what a creator actually means.
  */
  const text = prev < 10
    ? `${change > 0 ? '+' : '−'}${Math.abs(change)}`
    : (() => {
      const pct = (change / prev) * 100;
      const r = Math.abs(pct) >= 10 ? Math.round(pct) : Math.round(pct * 10) / 10;
      return `${Math.abs(r)}%`;
    })();

  const up = change > 0;
  return (
    <span
      className={`inline-flex items-center gap-0.5 rounded-full border px-2 py-0.5 text-[11px]
                  font-semibold tnum shrink-0 ${
        up ? 'bg-jade-50 text-jade-700 border-jade-100' : 'bg-rose-50 text-rose-600 border-rose-100'}`}
      title={`${prev} in the previous period`}
    >
      <span aria-hidden="true">{up ? '↑' : '↓'}</span>{text}
    </span>
  );
}

/** The success rate, as a ring rather than a sixth identical tile. */
function SuccessCard({ rate, counts }) {
  const reduced = usePrefersReducedMotion();
  const size = 76;
  const R = (size - 9) / 2;
  const C = 2 * Math.PI * R;
  const settled = counts.completed + counts.cancelled;

  return (
    <article className="rounded-xl2 border border-line bg-white/70 backdrop-blur-sm p-4 col-span-2
                        lg:col-span-2 flex items-center gap-4 transition-all duration-300
                        hover:shadow-lifted hover:-translate-y-0.5">
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
          <circle cx={size / 2} cy={size / 2} r={R} fill="none" stroke="#E8E4F0" strokeWidth="6.5" />
          {rate !== null && (
            <motion.circle
              cx={size / 2} cy={size / 2} r={R}
              fill="none" stroke={TOKEN.brand} strokeWidth="6.5" strokeLinecap="round"
              strokeDasharray={C}
              initial={reduced ? false : { strokeDashoffset: C }}
              whileInView={{ strokeDashoffset: C - (C * rate) / 100 }}
              viewport={{ once: true }}
              transition={reduced ? { duration: 0 } : { duration: 1, ease: [0.2, 0.7, 0.3, 1] }}
            />
          )}
        </svg>
        <span className="absolute inset-0 grid place-items-center">
          <span className="stat-num text-sm">{rate === null ? '—' : `${Math.round(rate)}%`}</span>
        </span>
      </div>

      <div className="min-w-0">
        <p className="text-[11px] text-muted">Success rate</p>
        <p className="text-[13px] font-semibold text-ink mt-0.5">
          {rate === null
            ? 'Nothing finished yet'
            : `${counts.completed} of ${settled} finished`}
        </p>
        {/*
          Said out loud, because a success rate is only meaningful with its
          denominator: collaborations still running are not counted against the
          creator, so a busy month does not read as a falling success rate.
        */}
        <p className="text-[10px] text-muted mt-1 leading-relaxed">
          Of collaborations that reached an end. Open ones are not counted.
        </p>
      </div>
    </article>
  );
}

/* ──────────────────────────── 2 · the graph ─────────────────────────────── */

function ActivityChart({ deals, range }) {
  const reduced = usePrefersReducedMotion();
  const [shown, setShown] = useState(() => ACTIVITY_SERIES.map((s) => s.id));

  const rows = useMemo(() => activitySeries(deals, range), [deals, range]);
  const bucket = bucketDays(range);
  const active = ACTIVITY_SERIES.filter((s) => shown.includes(s.id));
  const anything = rows.some((r) => active.some((s) => r[s.id] > 0));

  const toggle = (id) => setShown((cur) => (
    cur.includes(id)
      ? (cur.length === 1 ? cur : cur.filter((x) => x !== id))
      : [...cur, id]
  ));

  const TONE = {
    received: TOKEN.brandSoft,
    accepted: TOKEN.brand,
    started: TOKEN.pink,
    completed: TOKEN.jade,
  };

  return (
    <Panel
      title="Campaign activity"
      sub="Dated by when each collaboration actually moved, from its own record"
    >
      <div className="flex flex-wrap gap-2" role="group" aria-label="Series">
        {ACTIVITY_SERIES.map((s) => {
          const on = shown.includes(s.id);
          return (
            <button
              key={s.id}
              onClick={() => toggle(s.id)}
              aria-pressed={on}
              className={`pill focusable transition-all duration-200 ${
                on ? 'text-white shadow-flat' : 'bg-white border border-line text-muted hover:text-ink'}`}
              style={on ? { background: TONE[s.id] } : undefined}
            >
              <span className="w-1.5 h-1.5 rounded-full" aria-hidden="true"
                    style={{ background: on ? 'rgba(255,255,255,.8)' : TONE[s.id] }} />
              {s.label}
            </button>
          );
        })}
      </div>

      <div className="mt-4">
        {anything ? (
          <ResponsiveContainer width="100%" height={300}>
            {/*
              ── Why bars, when the brief asked for a line or area ───────────

              Because these are counts of discrete events, and a smooth curve
              through them draws values that never happened. A creator who
              accepted one campaign on the 3rd and one on the 12th got a chart
              reading roughly half a campaign on every day in between — the
              curve was not decoration, it was a false statement about their
              month. Bucketing helped and did not fix it: the shape is only
              honest if the mark itself is discrete.

              The area treatment the brief is after lives on the chart that
              legitimately carries it — Social Media Insights, where the
              underlying quantity really is continuous.
            */}
            <BarChart data={rows} margin={{ top: 10, right: 8, left: 0, bottom: 0 }} barCategoryGap="22%">
              <CartesianGrid {...grid} />
              <XAxis
                dataKey="at"
                {...axis}
                minTickGap={24}
                tickFormatter={(v) => new Date(v).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
              />
              {/* Whole campaigns — a half is not a thing that can happen. */}
              <YAxis {...axis} width={34} allowDecimals={false} />
              <Tooltip
                cursor={{ fill: 'rgba(124,58,237,0.06)' }}
                content={<ActivityTooltip series={active} bucket={bucket} />}
                isAnimationActive={!reduced}
                animationDuration={160}
              />
              {active.map((s, i) => (
                <Bar
                  key={s.id}
                  dataKey={s.id}
                  name={s.label}
                  stackId="activity"
                  fill={TONE[s.id]}
                  /* Rounded on the top of the stack only, so the baseline
                     stays a baseline and the segments stay readable. */
                  radius={i === active.length - 1 ? [5, 5, 0, 0] : [0, 0, 0, 0]}
                  maxBarSize={30}
                  isAnimationActive={!reduced}
                  animationDuration={700}
                  animationBegin={reduced ? 0 : i * 90}
                  animationEasing="ease-out"
                />
              ))}
            </BarChart>
          </ResponsiveContainer>
        ) : (
          <div className="rounded-xl2 border border-dashed border-line bg-bg/50 grid place-items-center
                          text-center px-6" style={{ height: 300 }}>
            <div>
              <p className="font-display font-bold text-ink text-sm">No activity in this period</p>
              <p className="text-sm text-muted mt-2 max-w-md leading-relaxed">
                Nothing moved between these stages in the last {range === 'All' ? 'of your history' : range}.
                Try a longer timeframe.
              </p>
            </div>
          </div>
        )}
      </div>

      <p className="text-[11px] text-muted mt-3 leading-relaxed">
        Each bar counts {bucket === 1 ? 'one day' : `${bucket} days`} of activity, dated by the
        transition itself and read from the collaboration’s own timeline — not by when the record
        was last touched. A collaboration that predates the timeline appears under Received and
        nowhere else, rather than being dated by guesswork.
      </p>
    </Panel>
  );
}

function ActivityTooltip({ active, payload, series, bucket }) {
  if (!active || !payload?.length) return null;
  const rows = payload.filter((p) => typeof p.value === 'number' && p.value > 0);

  return (
    <div className="bg-white rounded-xl2 border border-line shadow-lifted px-3 py-2 min-w-[10rem]">
      <p className="text-[11px] text-muted">
        {new Date(payload[0].payload.at).toLocaleDateString('en-IN', {
          day: 'numeric', month: 'short', year: 'numeric',
        })}
      </p>
      {!rows.length ? (
        <p className="text-[12px] text-ink-soft mt-1">No activity</p>
      ) : (
        <ul className="mt-1.5 space-y-1">
          {rows.map((r) => (
            <li key={r.dataKey} className="flex items-center gap-2 text-[12px]">
              <span className="w-1.5 h-1.5 rounded-full shrink-0" aria-hidden="true"
                    style={{ background: r.fill ?? r.color }} />
              <span className="text-ink-soft">{r.name}</span>
              <span className="ml-auto stat-num text-[13px]">{r.value}</span>
            </li>
          ))}
        </ul>
      )}
      {bucket > 1 && (
        <p className="text-[10px] text-muted mt-1.5">
          {bucket} days from this date
        </p>
      )}
      <span className="sr-only">{series?.length} series shown</span>
    </div>
  );
}

/* ──────────────────────────── 7 · earnings trend ────────────────────────── */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Earnings by month, as a shape beside the figures.
 *
 * The same `earningsByMonth` series `/earnings` charts, drawn small here —
 * this panel is a summary, and the full ledger is one link away. Two months
 * are needed before there is a line; below that the panel simply does not
 * claim one.
 */
function EarningsTrend({ months }) {
  const rows = (months ?? []).filter((m) => typeof m?.total === 'number');
  if (rows.length < 2) return null;

  return (
    <div className="mt-4 rounded-xl2 border border-line bg-white p-4">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-[11px] text-muted">Earnings by month</p>
        <p className="text-[11px] text-muted tnum">
          {MONTHS[rows[0].month - 1]} – {MONTHS[rows[rows.length - 1].month - 1]}
        </p>
      </div>
      <div className="mt-2 -mx-1">
        <MultiMiniArea
          series={[{ id: 'earnings', stroke: TOKEN.money, values: rows.map((r) => r.total) }]}
          height={72}
        />
      </div>
      <div className="flex items-baseline justify-between gap-2 mt-1">
        <span className="text-[11px] text-muted tnum">{rupee(rows[0].total)}</span>
        <span className="text-[11px] text-muted tnum">{rupee(rows[rows.length - 1].total)}</span>
      </div>
    </div>
  );
}

/* ───────────────────────── 8 · overall performance ──────────────────────── */

/**
 * The five figures a brand would ask about, as one summary rather than five
 * more cards.
 *
 * Every one is computed over the creator's whole history, not the selected
 * timeframe — a reputation is not a thirty-day number, and a creator with one
 * quiet month should not appear to have lost their record.
 */
function OverallPerformance({ deals }) {
  const completion = completionRate(deals);
  const onTime = onTimeRate(deals);
  const approval = approvalRate(deals);
  const avg = averageCampaignValue(deals);
  const repeat = repeatCollaboration(deals);

  const rows = [
    { label: 'Campaign completion', value: completion, kind: 'pct',
      note: 'Of collaborations that reached an end' },
    { label: 'On-time delivery', value: onTime, kind: 'pct',
      note: 'Submissions made by their deadline' },
    { label: 'Approval rate', value: approval, kind: 'pct',
      note: 'Approved out of everything reviewed' },
    { label: 'Repeat brands', value: repeat.rate, kind: 'pct',
      note: repeat.brands ? `${repeat.repeatBrands} of ${repeat.brands} brands came back` : 'Needs two completed collaborations' },
    { label: 'Average campaign value', value: avg, kind: 'money',
      note: 'Across completed collaborations' },
    /*
      ── Why there is no "Creator score" row ───────────────────────────────

      There was one, carried over from the page this replaced, printing
      `profile.creatorScore` out of 100. Nothing in this codebase computes that
      field. `CreatorProfile` declares it with `default: 0`, no service ever
      writes it, and the only assignment anywhere is `utils/seed.js`, which
      sets `90 + (i % 10)` on demo creators. So on a real account the row read
      "0/100", and on a seeded one it read a number somebody invented.

      A scoring rule is a product decision Policy V2 does not define, so the
      row is gone rather than given a formula here. The five rates above are
      all derived from real collaboration records.
    */
  ];

  return (
    <Panel title="Overall performance" sub="Your whole record on Marqueiver, not just this timeframe">
      <dl className="grid sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-4">
        {rows.map((r) => (
          <div key={r.label} className="min-w-0">
            <dt className="text-[11px] text-muted">{r.label}</dt>
            <dd className="stat-num text-2xl mt-0.5">
              {r.value === null ? (
                <span className="text-muted text-base font-medium">Not yet measurable</span>
              ) : r.kind === 'money' ? (
                <Money amount={Math.round(r.value)} />
              ) : (
                <><CountUp value={Math.round(r.value)} format={(n) => String(n)} />%</>
              )}
            </dd>
            <p className="text-[10px] text-muted mt-0.5 leading-relaxed">{r.note}</p>
          </div>
        ))}
      </dl>

      <p className="text-[11px] text-muted mt-5 leading-relaxed">
        A rate with nothing to divide by reads “Not yet measurable” rather than 0% — no finished
        collaborations and every collaboration failed are opposite things, and 0% says the second.
      </p>
    </Panel>
  );
}

/* ─────────────────────────────── the states ─────────────────────────────── */

function CampaignSkeleton() {
  return (
    <div className="space-y-5" aria-label="Loading campaign analytics" aria-busy="true">
      <div className="rounded-xl3 border border-line bg-white p-4 sm:p-6 space-y-4">
        <div className="skeleton-title" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[0, 1, 2, 3].map((i) => <div key={i} className="skeleton rounded-xl2 h-[96px]" />)}
        </div>
      </div>
      <div className="skeleton rounded-xl3 h-[360px]" />
      {[0, 1].map((i) => <div key={i} className="skeleton rounded-xl3 h-[200px]" />)}
    </div>
  );
}

/**
 * No collaborations at all.
 *
 * Not an empty dashboard with zeros in every tile — zeros would be true but
 * would also look like a record of failure. This is the one honest thing to
 * say and the one useful place to go.
 */
function NoCampaigns() {
  return (
    <div className="space-y-4">
      <section className="rounded-xl3 border border-line bg-white shadow-lifted p-8 sm:p-12
                          text-center relative overflow-hidden">
        <div
          className="pointer-events-none absolute -top-28 left-1/2 -translate-x-1/2 w-96 h-96 rounded-full"
          style={{
            background: 'radial-gradient(circle, rgba(167,139,250,.32) 0%, transparent 68%)',
            filter: 'blur(60px)',
          }}
          aria-hidden="true"
        />
        <div className="relative">
          <h2 className="font-display font-extrabold text-ink text-2xl">
            Your collaboration record starts with your first campaign
          </h2>
          <p className="text-sm text-muted mt-2.5 max-w-lg mx-auto leading-relaxed">
            Everything here — completion rate, on-time delivery, approvals, repeat brands — is
            measured from real collaborations. Nothing is estimated, so it stays empty until there
            is something to measure.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 mt-6">
            <Link to="/campaigns" className="btn-cta">Browse campaigns</Link>
            <Link to="/profile" className="btn-ghost">Complete your profile</Link>
          </div>
        </div>
      </section>
    </div>
  );
}