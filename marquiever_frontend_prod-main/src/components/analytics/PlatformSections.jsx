import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Platform, ChevDown } from '../icons';
import { api } from '../../lib/api';
import { byPriority, compact, fullNumber, metricLabel } from './social-metrics';
import { themeFor, glowWash } from './platform-theme';
import { SectionShell, CountUp, MultiMiniArea, ShareRing } from './visuals';
import { MetricStrip, UnavailableList } from './MetricCards';
import GrowthChart from './GrowthChart';
import { InstagramContent } from './ContentPerformance';

/**
 * One section per platform, each looking like itself.
 *
 * ── Why three components rather than one parameterised by platform ──────────
 *
 * Because the three do not hold the same data, and a single template would
 * have to invent the difference away. Instagram has account insights and
 * per-post rows. A Facebook Page has Page insights, and a creator may
 * administer several Pages — which is a whole selector and a distinction
 * between "this Page" and "all your Pages" that neither of the others needs.
 * YouTube, through the integration this project has, is three channel
 * counters. A shared shell (`SectionShell`) carries what they do have in
 * common; the inside of each is written for what it actually is.
 *
 * ── What is deliberately not here ───────────────────────────────────────────
 *
 * The reference design's YouTube section shows Watch Time, Average View
 * Duration, a demographics donut and Subscribers Gained/Lost. All four come
 * from the YouTube Analytics API, which this connection does not request
 * access to, so none of them exist. The same design's Instagram section shows
 * Profile Visits, Website Clicks, Calls and Emails; Meta serves none of those
 * on the endpoint Marqueiver uses. They are not rendered as empty tiles or
 * filled with plausible numbers — the section says what it has and, where it
 * matters, says what it does not.
 */

/* ────────────────────── a chart tile used by every section ──────────────── */

/**
 * One metric's recorded trend, at card size.
 *
 * `MultiMiniArea` with a single series: the same drawing code as the overview,
 * so a small chart never looks like it came from a different product.
 */
function TrendTile({ title, theme, values, latest, hint }) {
  const drawable = (values ?? []).filter((v) => typeof v === 'number').length >= 2;

  return (
    <article className="rounded-xl2 border border-line bg-white p-4 group
                        transition-all duration-300 hover:shadow-lifted hover:-translate-y-0.5">
      <div className="flex items-center gap-2">
        <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: theme.stroke }}
              aria-hidden="true" />
        <p className="text-[11px] text-muted truncate">{title}</p>
        <span className="ml-auto stat-num text-sm">{compact(latest)}</span>
      </div>

      <div className="mt-2 -mx-1">
        {drawable
          ? <MultiMiniArea series={[{ id: theme.id, stroke: theme.stroke, values }]} height={64} />
          : (
            <div className="grid place-items-center text-[11px] text-muted" style={{ height: 64 }}>
              {hint ?? 'Needs two daily readings'}
            </div>
          )}
      </div>
    </article>
  );
}

/** The rail every section ends with: how fresh the figures are. */
function SyncedAt({ at }) {
  if (!at) return null;
  return (
    <p className="text-[11px] text-muted">
      From your last sync,{' '}
      {new Date(at).toLocaleString('en-IN', {
        day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit',
      })}
      . Sync again from{' '}
      <Link to="/profile" className="text-brand-700 font-semibold focusable">your profile</Link>.
    </p>
  );
}

const seriesOf = (history, name) => (history?.points ?? []).map((p) => (
  name === 'followers' ? p.followers : p.metrics?.[name] ?? null
));

function splitMetrics(metrics) {
  const available = [];
  const unavailable = [];
  for (const name of byPriority(Object.keys(metrics ?? {}))) {
    const m = metrics[name];
    if (m?.available === true && typeof m.value === 'number') available.push({ name, value: m.value });
    else unavailable.push({ name, reason: m?.reason });
  }
  return { available, unavailable };
}

/** Meta's account and Page insights are 28-day totals. */
const META_WINDOW = 'Last 28 days';

/* ──────────────────────────────── Instagram ─────────────────────────────── */

export function InstagramSection({ data, history, media, share, range, onRangeChange }) {
  const t = themeFor('instagram');
  const { available, unavailable } = useMemo(() => splitMetrics(data.metrics), [data.metrics]);

  const tiles = available.slice(0, 4);
  const rest = available.slice(4);

  return (
    <SectionShell
      theme={t}
      subtitle={data.username ? `@${data.username}` : 'Connected account'}
      counters={[
        { label: 'Followers', value: data.followers },
        { label: 'Following', value: data.following },
        { label: 'Posts', value: data.mediaCount },
        { label: 'Reels synced', value: (media ?? []).filter((m) => m.mediaProductType === 'REELS').length },
      ]}
    >
      <div className="grid lg:grid-cols-12 gap-4">
        <div className="lg:col-span-8 min-w-0">
          <GrowthChart
            history={history}
            range={range}
            onRangeChange={onRangeChange}
            showRange={false}
            surface="panel"
            platformLabel="Instagram"
            accent={t.stroke}
          />
        </div>

        <div className="lg:col-span-4 self-start rounded-xl2 border border-line bg-white p-4 relative overflow-hidden">
          <div
            className="pointer-events-none absolute -bottom-16 -right-12 w-44 h-44 rounded-full"
            style={{ background: glowWash(t), filter: 'blur(38px)' }}
            aria-hidden="true"
          />
          <p className="text-[11px] text-muted relative">Share of your total audience</p>
          <div className="mt-3 relative">
            <ShareRing pct={share} theme={t} label="Instagram followers" value={data.followers} />
          </div>
          <p className="text-[11px] text-muted mt-4 relative leading-relaxed">
            Your Instagram following as a share of everyone you reach across the accounts you have
            connected here.
          </p>
        </div>
      </div>

      {tiles.length > 0 && (
        <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-3">
          {tiles.map((m) => (
            <TrendTile
              key={m.name}
              title={`${metricLabel(m.name, 'Instagram')} · ${META_WINDOW}`}
              theme={t}
              values={seriesOf(history, m.name)}
              latest={m.value}
            />
          ))}
        </div>
      )}

      <MetricStrip items={rest} platformLabel="Instagram" />
      <InstagramContent media={media} />
      <UnavailableList items={unavailable} platformLabel="Instagram" />
      <SyncedAt at={data.syncedAt} />
    </SectionShell>
  );
}

/* ──────────────────────────────── Facebook ──────────────────────────────── */

/**
 * Facebook, where "your analytics" is genuinely ambiguous.
 *
 * A creator may administer several Pages. "How is my Facebook doing" can mean
 * the Page they are looking at or everything they run, and those are different
 * numbers — so the section answers both, separately and labelled, rather than
 * picking one and hoping it was the one meant.
 *
 * Overall is a sum over the Pages this account has connected. It is computed
 * from real per-Page figures and the count is printed beside it, so it can
 * never quietly mean "one Page" while looking like "all of them".
 */
export function FacebookSection({ data, history, share, range, onRangeChange, pageId, onPageChange }) {
  const t = themeFor('facebook');
  const { available, unavailable } = useMemo(() => splitMetrics(data.metrics), [data.metrics]);

  const [pages, setPages] = useState(null);

  useEffect(() => {
    // Additive: the section works with one Page if this never returns.
    api.connectedFacebookPages()
      .then(({ data: rows }) => setPages(Array.isArray(rows) ? rows : []))
      .catch(() => setPages([]));
  }, []);

  const connected = (pages ?? []).filter((p) => p.status === 'connected');
  const overall = useMemo(() => ({
    pages: connected.length,
    followers: connected.reduce((s, p) => s + (p.followersCount ?? 0), 0),
    likes: connected.reduce((s, p) => s + (p.likesCount ?? 0), 0),
  }), [connected]);

  const tiles = available.slice(0, 4);
  const rest = available.slice(4);

  return (
    <SectionShell
      theme={t}
      subtitle={data.page?.name ? `Selected Page — ${data.page.name}` : 'Connected Page'}
      counters={[
        { label: 'Page followers', value: data.followers },
        { label: 'Page likes', value: data.likes },
      ]}
      actions={connected.length > 1 && (
        <label className="relative inline-flex items-center">
          <span className="sr-only">Select a Page</span>
          <select
            value={pageId ?? data.page?.id ?? ''}
            onChange={(e) => onPageChange(e.target.value)}
            className="appearance-none rounded-full border border-line bg-white pl-3 pr-8 py-2
                       text-xs font-semibold text-ink focusable max-w-[14rem] truncate"
          >
            {connected.map((p) => (
              <option key={p.facebookPageId} value={p.facebookPageId}>
                {p.name}{p.isPrimary ? ' · primary' : ''}
              </option>
            ))}
          </select>
          <ChevDown className="w-3.5 h-3.5 absolute right-3 pointer-events-none text-muted" />
        </label>
      )}
    >
      {/* ── this Page ───────────────────────────────────────────────── */}
      <div>
        <h3 className="text-xs font-semibold text-ink-soft mb-2">
          Selected Page insights
          {data.page?.name && <span className="text-muted font-normal"> — {data.page.name}</span>}
        </h3>

        <div className="grid lg:grid-cols-12 gap-4">
          <div className="lg:col-span-8 min-w-0">
            <GrowthChart
              history={history}
              range={range}
              onRangeChange={onRangeChange}
              showRange={false}
              surface="panel"
              platformLabel="Facebook"
              accent={t.stroke}
            />
          </div>

          <div className="lg:col-span-4 self-start rounded-xl2 border border-line bg-white p-4 relative overflow-hidden">
            <div
              className="pointer-events-none absolute -bottom-16 -right-12 w-44 h-44 rounded-full"
              style={{ background: glowWash(t), filter: 'blur(38px)' }}
              aria-hidden="true"
            />
            <p className="text-[11px] text-muted relative">Share of your total audience</p>
            <div className="mt-3 relative">
              <ShareRing pct={share} theme={t} label="Page followers" value={data.followers} />
            </div>
            <p className="text-[11px] text-muted mt-4 relative leading-relaxed">
              This Page’s followers as a share of everyone you reach across your connected accounts.
            </p>
          </div>
        </div>
      </div>

      {tiles.length > 0 && (
        <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-3">
          {tiles.map((m) => (
            <TrendTile
              key={m.name}
              title={`${metricLabel(m.name, 'Facebook')} · ${META_WINDOW}`}
              theme={t}
              values={seriesOf(history, m.name)}
              latest={m.value}
            />
          ))}
        </div>
      )}

      <MetricStrip items={rest} platformLabel="Facebook" />

      {/* ── everything you run ──────────────────────────────────────── */}
      <div className="rounded-xl2 border border-line bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-ink-soft">Overall Facebook</h3>
          <span className="pill-quiet">
            {overall.pages} connected Page{overall.pages === 1 ? '' : 's'}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mt-3">
          <div className="rounded-xl2 bg-bg/70 border border-line px-3 py-2.5">
            <p className="text-[11px] text-muted">Followers, all Pages</p>
            <p className="stat-num text-lg mt-0.5"><CountUp value={overall.followers} /></p>
          </div>
          <div className="rounded-xl2 bg-bg/70 border border-line px-3 py-2.5">
            <p className="text-[11px] text-muted">Likes, all Pages</p>
            <p className="stat-num text-lg mt-0.5"><CountUp value={overall.likes} /></p>
          </div>
          <div className="rounded-xl2 bg-bg/70 border border-line px-3 py-2.5">
            <p className="text-[11px] text-muted">Pages connected</p>
            <p className="stat-num text-lg mt-0.5"><CountUp value={overall.pages} /></p>
          </div>
        </div>

        {/*
          Sums, not insights. Reach and engagement are per-Page metrics that
          would need one Meta call per Page to total honestly, and a "total
          reach" that silently covered only the selected Page is exactly the
          figure that ends up in a pitch deck meaning something else.
        */}
        <p className="text-[10px] text-muted mt-2">
          Followers and likes are totalled from your connected Pages. Reach and engagement stay
          per-Page above, because they are not additive across Pages.
        </p>

        {connected.length > 0 && (
          <ul className="divide-y divide-line mt-3">
            {connected.map((p) => {
              const on = (pageId ?? data.page?.id) === p.facebookPageId;
              return (
                <li key={p.facebookPageId} className="py-2.5 flex items-center gap-3">
                  <span className="w-8 h-8 rounded-lg grid place-items-center shrink-0"
                        style={{ background: `${t.stroke}14` }}>
                    <Platform name="facebook" className="w-4 h-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] font-semibold text-ink truncate">{p.name}</span>
                    <span className="block text-[11px] text-muted tnum">
                      {fullNumber(p.followersCount)} followers
                    </span>
                  </span>
                  {on ? (
                    <span className="pill-live shrink-0">Selected</span>
                  ) : (
                    <button
                      onClick={() => onPageChange(p.facebookPageId)}
                      className="text-[11px] font-semibold text-brand-700 focusable shrink-0"
                    >
                      View
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <UnavailableList items={unavailable} platformLabel="Facebook" />
      <SyncedAt at={data.syncedAt} />
    </SectionShell>
  );
}

/* ──────────────────────────────── YouTube ───────────────────────────────── */

export function YouTubeSection({ data, history, share, range, onRangeChange }) {
  const t = themeFor('youtube');

  /*
    Views per video is a real derivation from two real counters, labelled as
    the average it is. It is here because the reference design puts Watch Time
    and Average View Duration in this row and neither exists — this is the
    honest figure that answers a similar question.
  */
  const perVideo = data.videoCount > 0 && typeof data.viewCount === 'number'
    ? Math.round(data.viewCount / data.videoCount)
    : null;

  return (
    <SectionShell
      theme={t}
      subtitle={data.title ?? 'Connected channel'}
      counters={[
        { label: 'Subscribers', value: data.subscriberCount },
        { label: 'Videos', value: data.videoCount },
        { label: 'Lifetime views', value: data.viewCount },
        { label: 'Views per video', value: perVideo, sub: 'Lifetime average' },
      ]}
    >
      <div className="grid lg:grid-cols-12 gap-4">
        <div className="lg:col-span-8 min-w-0">
          <GrowthChart
            history={history}
            range={range}
            onRangeChange={onRangeChange}
            showRange={false}
            surface="panel"
            platformLabel="YouTube"
            accent={t.stroke}
          />
        </div>

        <div className="lg:col-span-4 self-start rounded-xl2 border border-line bg-white p-4 relative overflow-hidden">
          <div
            className="pointer-events-none absolute -bottom-16 -right-12 w-44 h-44 rounded-full"
            style={{ background: glowWash(t), filter: 'blur(38px)' }}
            aria-hidden="true"
          />
          <p className="text-[11px] text-muted relative">Share of your total audience</p>
          <div className="mt-3 relative">
            <ShareRing pct={share} theme={t} label="Subscribers" value={data.subscriberCount} />
          </div>
          <p className="text-[11px] text-muted mt-4 relative leading-relaxed">
            Your subscriber count as a share of everyone you reach across your connected accounts.
          </p>
        </div>
      </div>

      <div className="rounded-xl2 border border-line bg-white p-4">
        <h3 className="text-xs font-semibold text-ink-soft">Channel totals only, for now</h3>
        <p className="text-sm text-muted mt-1.5 leading-relaxed max-w-prose">
          Marqueiver reads your channel through YouTube’s public Data API, which returns
          subscribers, videos and lifetime views. Watch time, average view duration, per-video
          performance and viewer demographics come from the separate YouTube Analytics API, which
          this connection does not yet request access to — so they are not shown rather than
          estimated.
        </p>
        <p className="text-[11px] text-muted mt-2">
          Subscriber history is recorded on every sync, so the chart above fills in over time.
        </p>
      </div>

      <SyncedAt at={data.lastSyncedAt} />
    </SectionShell>
  );
}

/* ─────────────────────────────── not connected ──────────────────────────── */

/**
 * A platform the creator has not linked.
 *
 * Kept in the flow rather than hidden, at a quarter of the weight of a live
 * section: it is the one place on the page where "connect this" is a useful
 * thing to say, and hiding it would mean a creator with one account never
 * discovers the page does more.
 */
export function NotConnectedSection({ platform, reason }) {
  const t = themeFor(platform);

  return (
    <section className="rounded-xl3 border border-dashed border-line bg-white/60 p-5 sm:p-6
                        relative overflow-hidden">
      <div
        className="pointer-events-none absolute -top-16 -right-10 w-52 h-52 rounded-full opacity-70"
        style={{ background: glowWash(t), filter: 'blur(48px)' }}
        aria-hidden="true"
      />
      <div className="relative flex flex-wrap items-center gap-4">
        <span className="w-12 h-12 rounded-xl2 bg-white border border-line shadow-card grid
                         place-items-center shrink-0">
          <Platform name={platform} className="w-6 h-6" />
        </span>

        <div className="min-w-0 flex-1">
          <h2 className="font-display font-bold text-ink">
            {reason === 'page'
              ? 'Choose a Facebook Page'
              : `Connect ${t.label} to unlock your ${t.label} insights`}
          </h2>
          <p className="text-sm text-muted mt-1 leading-relaxed">
            {reason === 'page'
              ? 'Your Facebook account is connected, but insights belong to a Page. Pick the one Marqueiver should read.'
              : 'Once connected, Marqueiver reads your real figures on every sync and starts recording them — so this page shows measured performance rather than numbers you typed in.'}
          </p>
        </div>

        <Link to="/profile" className="btn-cta shrink-0">
          {reason === 'page' ? 'Choose a Page' : `Connect ${t.label}`}
        </Link>
      </div>
    </section>
  );
}