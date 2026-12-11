import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Platform, ChevDown, Check, Plus, Image as ImageIcon, Heart, Send, Share } from '../icons';
import { motion, AnimatePresence } from 'framer-motion';
import { api } from '../../lib/api';
import { useToast } from '../../lib/ui-state';
import { usePrefersReducedMotion } from '../../lib/motion';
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

/**
 * A factual chip for the header — account type, Page category, website.
 *
 * Facts the platform reported, not badges. Nothing here is a claim Marqueiver
 * makes about the account; each one is a field the API returned.
 */
function MetaChip({ children, href }) {
  const cls = `inline-flex items-center gap-1 rounded-full border border-line bg-white/80
               px-2.5 py-1 text-[11px] font-medium text-ink-soft max-w-full truncate`;
  return href
    ? <a href={href} target="_blank" rel="noreferrer" className={`${cls} focusable hover:border-brand-200`}>{children}</a>
    : <span className={cls}>{children}</span>;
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

/** `CREATOR` → `Creator`. Meta returns these upper-cased. */
const titleCase = (s) => (typeof s === 'string' && s
  ? s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' ')
  : null);

/**
 * The channel's picture, at the largest size Google returned.
 *
 * `thumbnails` is stored exactly as the Data API's `snippet` gives it, so the
 * sizes present vary by channel — falling through them is what makes this work
 * for a channel that has only a default thumbnail.
 */
const ytThumb = (c) => c?.thumbnails?.high?.url
  ?? c?.thumbnails?.medium?.url
  ?? c?.thumbnails?.default?.url
  ?? null;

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
      avatar={data.profilePicture}
      blurb={data.bio}
      meta={data.accountType ? [
        /*
          The account type is what makes the metrics below possible — Meta
          serves account insights to Creator and Business accounts only — so
          it belongs beside them rather than being kept purely as a
          server-side eligibility gate.
        */
        <MetaChip key="type">{titleCase(data.accountType)} account</MetaChip>,
      ] : null}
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

/* ──────────────────────────── the Page switcher ─────────────────────────── */

/**
 * Which Page you are looking at, and how to add another.
 *
 * ── Why it is a menu rather than a `<select>` ───────────────────────────────
 *
 * A native select can hold options and nothing else, and this needs to hold a
 * Page's picture, its follower count and a separate "connect another Page"
 * action at the bottom. It also needs to be obvious which Page the figures
 * below belong to — a creator running three Pages reading the wrong Page's
 * reach is the whole failure this control exists to prevent.
 *
 * ── Adding a Page does not disturb the ones already connected ───────────────
 *
 * "Connect another Page" sends the creator back through Facebook's own
 * authorisation, which returns the full list of Pages they administer;
 * choosing one adds it. Pages already connected stay connected and stay
 * selected — nothing is replaced.
 */
function PageSwitcher({ pages, selectedId, onPageChange }) {
  const reduced = usePrefersReducedMotion();
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const toast = useToast();
  const boxRef = useRef(null);

  const selected = pages.find((p) => p.facebookPageId === selectedId) ?? pages[0] ?? null;

  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => { if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  const addPage = async () => {
    setAdding(true);
    try {
      const { data } = await api.facebookAuthUrl();
      if (data?.authUrl) window.location.assign(data.authUrl);
      else throw new Error('Facebook did not return an authorisation link.');
    } catch (e) {
      toast.push(e?.message ?? 'Could not start the Facebook connection.', 'error');
      setAdding(false);
    }
  };

  return (
    <div className="relative" ref={boxRef}>
      <button
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-haspopup="listbox"
        className="inline-flex items-center gap-2 rounded-full border border-line bg-white
                   pl-2 pr-3 py-1.5 text-xs font-semibold text-ink focusable max-w-[15rem]
                   transition-colors duration-200 hover:border-brand-200"
      >
        {selected?.profilePicture ? (
          <img src={selected.profilePicture} alt="" className="w-5 h-5 rounded-full object-cover shrink-0"
               onError={(e) => { e.currentTarget.style.display = 'none'; }} />
        ) : (
          <Platform name="facebook" className="w-4 h-4 shrink-0" />
        )}
        <span className="truncate">{selected?.name ?? 'Choose a Page'}</span>
        <ChevDown className={`w-3.5 h-3.5 shrink-0 text-muted transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            role="listbox"
            aria-label="Facebook Pages"
            className="absolute right-0 z-30 mt-2 w-[19rem] max-w-[85vw] rounded-xl2 border border-line
                       bg-white shadow-lifted overflow-hidden"
            initial={reduced ? false : { opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, y: -6 }}
            transition={reduced ? { duration: 0 } : { duration: 0.18, ease: [0.2, 0.7, 0.3, 1] }}
          >
            <ul className="max-h-64 overflow-y-auto">
              {pages.map((p) => {
                const on = p.facebookPageId === selected?.facebookPageId;
                return (
                  <li key={p.facebookPageId}>
                    <button
                      role="option"
                      aria-selected={on}
                      onClick={() => { onPageChange(p.facebookPageId); setOpen(false); }}
                      className={`w-full text-left flex items-center gap-2.5 px-3 py-2.5 focusable
                                  transition-colors ${on ? 'bg-lilac' : 'hover:bg-bg'}`}
                    >
                      {p.profilePicture ? (
                        <img src={p.profilePicture} alt="" className="w-7 h-7 rounded-full object-cover shrink-0"
                             onError={(e) => { e.currentTarget.style.display = 'none'; }} />
                      ) : (
                        <span className="w-7 h-7 rounded-full bg-bg border border-line grid place-items-center shrink-0">
                          <Platform name="facebook" className="w-3.5 h-3.5" />
                        </span>
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block text-[13px] font-semibold text-ink truncate">
                          {p.name}
                          {p.isPrimary && <span className="pill-quiet ml-1.5 !py-0 !text-[10px]">Primary</span>}
                        </span>
                        <span className="block text-[11px] text-muted tnum">
                          {fullNumber(p.followersCount)} followers
                          {p.canModerate === false && ' · read-only'}
                        </span>
                      </span>
                      {on && <Check className="w-4 h-4 text-brand-600 shrink-0" />}
                    </button>
                  </li>
                );
              })}
            </ul>

            <div className="border-t border-line p-2">
              <button
                onClick={addPage}
                disabled={adding}
                className="w-full inline-flex items-center gap-2 rounded-lg px-2.5 py-2 text-[12.5px]
                           font-semibold text-brand-700 focusable hover:bg-lilac transition-colors
                           disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                {adding ? 'Opening Facebook…' : 'Connect another Page'}
              </button>
              <p className="text-[10px] text-muted px-2.5 pb-0.5 leading-relaxed">
                Pages you have already connected stay connected.
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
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
/**
 * A Page's recent posts, laid out like the Instagram content cards.
 *
 * Every figure is what `GET /facebook/posts` returned for the selected Page.
 * A count that is not a number is omitted rather than printed as zero, a post
 * without a picture keeps its tile shape, and the card links out only when
 * Facebook gave a permalink.
 */
function PostCard({ post }) {
  const [broken, setBroken] = useState(false);
  const when = post.createdTime
    ? new Date(post.createdTime).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
    : null;
  const num = (v) => (typeof v === 'number' ? v : null);
  const reactions = num(post.reactions);
  const comments = num(post.comments);
  const shares = num(post.shares);

  return (
    <li>
      <a
        href={post.permalink ?? undefined}
        target={post.permalink ? '_blank' : undefined}
        rel={post.permalink ? 'noreferrer' : undefined}
        className="card p-3 flex gap-3 h-full focusable transition-all duration-300
                   hover:shadow-lifted hover:-translate-y-0.5"
      >
        <span className="w-16 h-16 rounded-lg bg-bg border border-line shrink-0 overflow-hidden
                         grid place-items-center text-muted">
          {post.image && !broken ? (
            <img src={post.image} alt="" loading="lazy" className="w-full h-full object-cover"
                 onError={() => setBroken(true)} />
          ) : (
            <ImageIcon className="w-5 h-5" />
          )}
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="pill-quiet !px-2 !py-0.5 text-[10px]">Post</span>
            {when && <span className="text-[11px] text-muted">{when}</span>}
          </div>

          <p className={`text-[12px] mt-1 line-clamp-2 leading-snug ${post.message ? 'text-ink-soft' : 'text-muted italic'}`}>
            {post.message || 'No caption'}
          </p>

          <div className="flex flex-wrap gap-x-3 gap-y-1 mt-2 text-[11px] text-muted tnum">
            {reactions !== null && (
              <span className="inline-flex items-center gap-1" title={`Reactions: ${fullNumber(reactions)}`}>
                <Heart className="w-3.5 h-3.5" />{compact(reactions)}
              </span>
            )}
            {comments !== null && (
              <span className="inline-flex items-center gap-1" title={`Comments: ${fullNumber(comments)}`}>
                <Send className="w-3.5 h-3.5" />{compact(comments)}
              </span>
            )}
            {shares !== null && (
              <span className="inline-flex items-center gap-1" title={`Shares: ${fullNumber(shares)}`}>
                <Share className="w-3.5 h-3.5" />{compact(shares)}
              </span>
            )}
          </div>
        </div>
      </a>
    </li>
  );
}

function FacebookPosts({ posts, pageName, onRetry }) {
  const items = posts?.items ?? [];
  const status = posts?.status ?? 'idle';

  return (
    <section className="card-edge p-4 sm:p-5">
      <div>
        <h2 className="font-display font-bold text-ink text-sm">
          Recent posts
          {pageName && <span className="text-muted font-normal"> — {pageName}</span>}
        </h2>
        <p className="text-[11px] text-muted mt-0.5">
          The Page’s latest posts, newest first, as Facebook reports them now.
        </p>
      </div>

      {(status === 'loading' || status === 'idle') && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 mt-4" aria-busy="true"
             aria-label="Loading posts">
          {[0, 1, 2].map((i) => <div key={i} className="skeleton rounded-xl2 h-[104px]" />)}
        </div>
      )}

      {status === 'error' && (
        <div className="mt-4 text-sm py-6 text-center">
          <p className="text-ink-soft">{posts?.error?.message ?? 'Could not load this Page’s posts.'}</p>
          <button onClick={onRetry} className="mt-2 text-[12px] font-semibold text-brand-700 focusable">
            Try again
          </button>
        </div>
      )}

      {status === 'ready' && items.length === 0 && (
        <p className="text-sm text-muted py-10 text-center">
          Facebook returned no posts for this Page yet.
        </p>
      )}

      {status === 'ready' && items.length > 0 && (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 mt-4">
          {items.map((p) => <PostCard key={p.id} post={p} />)}
        </ul>
      )}
    </section>
  );
}

export function FacebookSection({ data, history, share, range, onRangeChange, pageId, onPageChange, posts, onRetryPosts }) {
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
      subtitle={[data.page?.name, data.page?.username && `@${data.page.username}`]
        .filter(Boolean).join(' · ') || 'Connected Page'}
      avatar={data.page?.picture}
      cover={data.page?.cover}
      blurb={data.page?.about || data.page?.description}
      meta={[
        data.page?.category && <MetaChip key="cat">{data.page.category}</MetaChip>,
        data.page?.website && (
          <MetaChip key="web" href={data.page.website}>
            {String(data.page.website).replace(/^https?:\/\//, '').replace(/\/$/, '')}
          </MetaChip>
        ),
      ].filter(Boolean)}
      counters={[
        { label: 'Page followers', value: data.followers },
        { label: 'Page likes', value: data.likes },
      ]}
      actions={(
        <PageSwitcher
          pages={connected}
          selectedId={pageId ?? data.page?.id ?? null}
          onPageChange={onPageChange}
        />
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

      <FacebookPosts posts={posts} pageName={data.page?.name} onRetry={onRetryPosts} />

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
      subtitle={[data.title, data.customUrl].filter(Boolean).join(' · ') || 'Connected channel'}
      avatar={ytThumb(data)}
      blurb={data.description}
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