import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Users } from '../icons';
import { api } from '../../lib/api';
import { ErrorBlock } from '../../lib/ui-state';
import { RANGE_IDS } from './social-metrics';
import { PLATFORM_IDS } from './platform-theme';
import { AnalyticsBackdrop } from './visuals';
import OverviewHero from './OverviewHero';
import {
  InstagramSection, FacebookSection, YouTubeSection, NotConnectedSection,
} from './PlatformSections';

/**
 * Social Media Insights — every connected account, on one scroll.
 *
 * ── What changed, and why ───────────────────────────────────────────────────
 *
 * This used to show one platform at a time behind a selector. The question a
 * creator actually arrives with is "how am I doing", not "how am I doing on
 * Instagram" — the platform breakdown is the second question. So the page now
 * opens with all of them in one chart and then gives each its own section
 * below, which also means a creator with three accounts sees three, rather
 * than discovering the other two exist by clicking.
 *
 * The cost is three times the requests on load. They are issued in parallel
 * and each platform fails on its own: a revoked Facebook token leaves the
 * Facebook section saying so while Instagram and YouTube carry on.
 *
 * ── Where every number comes from ───────────────────────────────────────────
 *
 * Current figures are read from the last sync, not fetched live — the server
 * serves them that way deliberately, because an analytics page that calls Meta
 * on every render spends the app's whole rate-limit budget on repeat views of
 * identical numbers. Every section prints `syncedAt` for that reason.
 *
 * History comes from `SocialSnapshot`: one reading per platform per day, never
 * interpolated or back-filled. A newly connected account has a young chart and
 * the page says so instead of drawing a line through a single point.
 */

/** The shape each platform is reduced to before anything is rendered. */
const blank = (id) => ({
  id,
  connected: false,
  reason: null,
  error: null,
  data: null,
  history: null,
  metrics: null,
  followers: null,
});

export default function SocialInsights({ profile }) {
  const [range, setRange] = useState('30D');
  const [pageId, setPageId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [state, setState] = useState(() => PLATFORM_IDS.map(blank));

  /*
    The selected Page's posts. Kept apart from `load()` on purpose: posts are a
    live Graph call, `load()` re-runs on every range change, and neither the
    range nor the other platforms have anything to do with which posts show.
    Its own status also means a failed posts request cannot blank the Page
    insights or charts — only the posts card reports it.
  */
  const [fbPosts, setFbPosts] = useState({ pageId: null, status: 'idle', items: [], error: null });
  const [postsTry, setPostsTry] = useState(0);

  /*
    One loader for all three. `Promise.allSettled` rather than `all`: the whole
    point is that one dead connection does not blank the page.
  */
  const load = useCallback(async () => {
    setLoading(true);

    const [ig, igMedia, fb, yt, hIg, hFb, hYt] = await Promise.allSettled([
      api.instagramInsights(),
      api.instagramMedia(24),
      api.facebookInsights(pageId ?? undefined),
      api.youtubeProfile(),
      api.socialHistory('instagram', range),
      api.socialHistory('facebook', range),
      api.socialHistory('youtube', range),
    ]);

    const hist = (r) => (r.status === 'fulfilled' ? r.value.data : null);

    const reasonFor = (r) => {
      if (r.status === 'fulfilled') return null;
      if (r.reason?.detail?.code === 'FACEBOOK_PAGE_NOT_SELECTED') return 'page';
      if (r.reason?.status === 404) return 'absent';
      return 'error';
    };

    setState([
      ig.status === 'fulfilled'
        ? {
          ...blank('instagram'),
          connected: true,
          data: ig.value.data,
          media: igMedia.status === 'fulfilled' ? igMedia.value.data ?? [] : [],
          history: hist(hIg),
          metrics: ig.value.data.metrics,
          followers: ig.value.data.followers ?? null,
        }
        : { ...blank('instagram'), reason: reasonFor(ig), error: ig.reason },

      fb.status === 'fulfilled'
        ? {
          ...blank('facebook'),
          connected: true,
          data: fb.value.data,
          history: hist(hFb),
          metrics: fb.value.data.metrics,
          followers: fb.value.data.followers ?? null,
        }
        : { ...blank('facebook'), reason: reasonFor(fb), error: fb.reason },

      yt.status === 'fulfilled'
        ? {
          ...blank('youtube'),
          connected: true,
          data: yt.value.data,
          history: hist(hYt),
          metrics: null,
          followers: yt.value.data.subscriberCount ?? null,
        }
        : { ...blank('youtube'), reason: reasonFor(yt), error: yt.reason },
    ]);

    setLoading(false);
  }, [range, pageId]);

  useEffect(() => { load(); }, [load]);

  /*
    The Page whose posts are shown: the one the creator picked, or — before
    they have picked — the Page the insights call resolved. Always an explicit
    id, so the posts can never belong to a different Page than the figures above.
    Stays null when Facebook is not connected, which is what stops the request.
  */
  const fbEntry = state.find((p) => p.id === 'facebook');
  const fbPageId = fbEntry?.connected ? (pageId ?? fbEntry.data?.page?.id ?? null) : null;

  useEffect(() => {
    if (!fbPageId) return undefined;
    let cancelled = false;

    // Drop the previous Page's posts at once rather than showing them under the new name.
    setFbPosts({ pageId: fbPageId, status: 'loading', items: [], error: null });

    api.facebookPosts({ pageId: fbPageId, limit: 12 })
      .then(({ data }) => {
        if (cancelled) return;
        setFbPosts({ pageId: fbPageId, status: 'ready', items: Array.isArray(data) ? data : [], error: null });
      })
      .catch((error) => {
        if (cancelled) return;
        setFbPosts({ pageId: fbPageId, status: 'error', items: [], error });
      });

    // A quick Page switch must not let the slower, earlier response win.
    return () => { cancelled = true; };
  }, [fbPageId, postsTry]);

  const live = state.filter((p) => p.connected);
  const totalAudience = live.reduce((sum, p) => sum + (p.followers ?? 0), 0);

  /** A platform's share of the combined audience — a real ratio of real sums. */
  const shareOf = (p) => (totalAudience > 0 && typeof p.followers === 'number'
    ? (p.followers / totalAudience) * 100
    : null);

  if (loading) return <SocialSkeleton />;

  if (!live.length) return <NothingConnected state={state} onRetry={load} />;

  return (
    <div className="space-y-5 relative">
      <AnalyticsBackdrop />

      <OverviewHero
        platforms={state}
        range={range}
        onRangeChange={setRange}
        ranges={RANGE_IDS}
      />

      {state.map((p) => {
        if (!p.connected) {
          return p.reason === 'error'
            ? <ErrorBlock key={p.id} error={p.error} onRetry={load} />
            : <NotConnectedSection key={p.id} platform={p.id} reason={p.reason} />;
        }

        const shared = {
          history: p.history,
          share: shareOf(p),
          range,
          onRangeChange: setRange,
        };

        if (p.id === 'instagram') {
          return <InstagramSection key={p.id} data={p.data} media={p.media} {...shared} />;
        }
        if (p.id === 'facebook') {
          return (
            <FacebookSection
              key={p.id}
              data={p.data}
              pageId={pageId ?? p.data.page?.id ?? null}
              onPageChange={setPageId}
              posts={fbPosts.pageId === fbPageId ? fbPosts : { status: 'loading', items: [] }}
              onRetryPosts={() => setPostsTry((n) => n + 1)}
              {...shared}
            />
          );
        }
        return <YouTubeSection key={p.id} data={p.data} {...shared} />;
      })}

      <AudienceInsights profile={profile} />
    </div>
  );
}

/* ───────────────────────────── audience insights ────────────────────────── */

/**
 * Who the creator says their audience is.
 *
 * ── Why this is not a chart ─────────────────────────────────────────────────
 *
 * Because there are no measurements to chart. No API this project connects to
 * returns follower demographics: Instagram's account insights are reach and
 * engagement metrics, a Facebook Page's are Page-level counters, and the
 * YouTube connection reads three channel totals. The only audience data
 * Marqueiver holds is what the creator typed into their profile — a set of
 * labels, "18–24", "Mumbai", with no percentages behind them.
 *
 * The reference design puts a gender donut here. Drawing one from labels with
 * no numbers would mean inventing the numbers, so these are rendered as what
 * they are: declared, and labelled as declared, which is what Policy 3.2 /
 * 13.2 requires of any figure that has not been verified.
 */
function AudienceInsights({ profile }) {
  const a = profile?.audience;
  const groups = [
    { label: 'Age ranges', values: a?.ageRanges },
    { label: 'Gender', values: a?.genders },
    { label: 'Top locations', values: a?.locations },
    { label: 'Interests', values: a?.interests },
  ].filter((g) => g.values?.length);

  return (
    <section className="rounded-xl3 border border-line bg-white shadow-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display font-extrabold text-ink text-lg">Audience</h2>
        <span className="pill-quiet" title="Entered by you — not verified against the platform">
          Self-reported
        </span>
      </div>

      {!groups.length ? (
        <div className="text-center py-8">
          <span className="w-11 h-11 rounded-xl2 bg-bg border border-line grid place-items-center
                           text-muted mx-auto">
            <Users className="w-5 h-5" />
          </span>
          <p className="font-display font-bold text-ink text-sm mt-3">No audience details yet</p>
          <p className="text-sm text-muted mt-1 max-w-md mx-auto leading-relaxed">
            Brands filter discovery by audience. Describing yours makes you findable for the briefs
            you actually fit.
          </p>
          <Link to="/profile" className="btn-outline mt-4">Add audience details</Link>
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 mt-4">
            {groups.map((g) => (
              <div key={g.label}>
                <p className="text-xs text-muted mb-1.5">{g.label}</p>
                <div className="flex flex-wrap gap-1.5">
                  {g.values.map((v) => <span key={v} className="chip">{v}</span>)}
                </div>
              </div>
            ))}
          </div>

          <p className="text-[11px] text-muted mt-4 leading-relaxed">
            These are the details you entered. None of the platforms Marqueiver connects to returns
            follower demographics, so nothing here has been checked against Instagram, Facebook or
            YouTube — and it is shown to brands with the same label it carries here.
          </p>
        </>
      )}
    </section>
  );
}

/* ─────────────────────────────── page states ────────────────────────────── */

/**
 * Shaped like what is coming — a wide hero with its chart, then three
 * sections. A generic spinner would leave the page reflowing at exactly the
 * moment the reader starts reading it.
 */
function SocialSkeleton() {
  return (
    <div className="space-y-5" aria-label="Loading insights" aria-busy="true">
      <div className="rounded-xl3 border border-line bg-white p-4 sm:p-6 space-y-4">
        <div className="skeleton-title" />
        <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-3">
          {[0, 1, 2, 3].map((i) => <div key={i} className="skeleton rounded-xl2 h-[124px]" />)}
        </div>
        <div className="skeleton rounded-xl2 h-[320px]" />
      </div>
      {[0, 1, 2].map((i) => <div key={i} className="skeleton rounded-xl3 h-[200px]" />)}
    </div>
  );
}

/**
 * Nothing linked at all — the only time this page has no numbers to show.
 *
 * It does not pretend to be an analytics page with empty charts; it is an
 * invitation, and the three platform prompts sit under it so the next step is
 * one click away.
 */
function NothingConnected({ state, onRetry }) {
  const broken = state.filter((p) => p.reason === 'error');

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
            Connect an account to unlock your insights
          </h2>
          <p className="text-sm text-muted mt-2.5 max-w-lg mx-auto leading-relaxed">
            Marqueiver reads your real figures on every sync and starts recording them from the
            first one — so this page shows measured performance rather than numbers you typed in.
          </p>
          <Link to="/profile" className="btn-cta mt-6">Connect an account</Link>
        </div>
      </section>

      {broken.length > 0 && <ErrorBlock error={broken[0].error} onRetry={onRetry} />}

      {state.filter((p) => p.reason !== 'error').map((p) => (
        <NotConnectedSection key={p.id} platform={p.id} reason={p.reason} />
      ))}
    </div>
  );
}