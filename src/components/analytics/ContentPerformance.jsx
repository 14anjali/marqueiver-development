import { useMemo, useState } from 'react';
import { Image as ImageIcon, Play, Heart, Send, Bookmark, Share } from '../icons';
import { compact, fullNumber } from './social-metrics';

/**
 * How individual pieces of content did.
 *
 * ── Only what was actually fetched ──────────────────────────────────────────
 *
 * Instagram media arrives with likes and comments on the media edge itself,
 * and with reach/views/shares/saves only for the newest ten — per-item
 * insights are one request each, so the sync caps them rather than spending an
 * account's whole rate-limit budget on a thousand posts. A card therefore shows
 * the metrics that post has and omits the rest; it does not print zeros into
 * the gaps, and a post whose like count Meta would not serve shows a dash.
 *
 * Stories are absent, and that is not an oversight: they live on a different
 * edge, expire in twenty-four hours, and this project does not fetch them. A
 * "Stories" tab that could only ever be empty would be a worse answer than not
 * offering one, so the filters are built from what the rows actually contain.
 */

const KIND = {
  REELS: { id: 'REELS', label: 'Reels', Icon: Play },
  FEED: { id: 'FEED', label: 'Posts', Icon: ImageIcon },
  STORY: { id: 'STORY', label: 'Stories', Icon: ImageIcon },
};

const reads = (item) => {
  const i = item.insights ?? {};
  const v = (name) => (i[name]?.available === true && typeof i[name].value === 'number'
    ? i[name].value
    : null);
  return {
    views: v('views'),
    reach: v('reach'),
    likes: typeof item.likeCount === 'number' ? item.likeCount : v('likes'),
    comments: typeof item.commentsCount === 'number' ? item.commentsCount : v('comments'),
    shares: v('shares'),
    saves: v('saved') ?? v('saves'),
    /*
      `total_interactions` was fetched on every sync and rendered nowhere —
      asked for, stored, never shown. It is the one figure that summarises a
      post in a single number, so it belongs on the card.

      `shares` was already read here; what was missing was the render. Adding
      a second `shares:` key alongside it was a duplicate that a later edit
      would have "fixed" by deleting whichever copy it found first.
    */
    interactions: v('total_interactions'),
  };
};

export function InstagramContent({ media, loading }) {
  const [kind, setKind] = useState('all');

  const kinds = useMemo(() => {
    const present = new Set((media ?? []).map((m) => m.mediaProductType).filter(Boolean));
    return [...present].map((k) => KIND[k]).filter(Boolean);
  }, [media]);

  const rows = useMemo(() => (media ?? [])
    .filter((m) => kind === 'all' || m.mediaProductType === kind), [media, kind]);

  if (loading) {
    return (
      <section className="card-edge p-4 sm:p-5">
        <div className="skeleton-title" />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 mt-4">
          {[0, 1, 2].map((i) => <div key={i} className="skeleton rounded-xl2 h-[104px]" />)}
        </div>
      </section>
    );
  }

  return (
    <section className="card-edge p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display font-bold text-ink text-sm">Content performance</h2>
          <p className="text-[11px] text-muted mt-0.5">
            Your synced posts. Reach, shares and saves come from the newest ten — the rest carry
            likes and comments only.
          </p>
        </div>

        {kinds.length > 1 && (
          <div className="flex gap-2" role="tablist" aria-label="Content type">
            <TypeChip on={kind === 'all'} onClick={() => setKind('all')} label="All" />
            {kinds.map((k) => (
              <TypeChip key={k.id} on={kind === k.id} onClick={() => setKind(k.id)} label={k.label} Icon={k.Icon} />
            ))}
          </div>
        )}
      </div>

      {!rows.length ? (
        <p className="text-sm text-muted py-10 text-center">
          Nothing synced yet. Your posts appear here after the next sync.
        </p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 mt-4">
          {rows.map((m) => <MediaCard key={m.mediaId ?? m._id} item={m} />)}
        </ul>
      )}
    </section>
  );
}

function TypeChip({ on, onClick, label, Icon }) {
  return (
    <button
      role="tab"
      aria-selected={on}
      onClick={onClick}
      className={`pill focusable transition-all duration-200 ${
        on ? 'bg-brand-600 text-white shadow-flat'
           : 'bg-white border border-line text-muted hover:border-brand-200 hover:text-ink'}`}
    >
      {Icon && <Icon className="w-3.5 h-3.5" />}
      {label}
    </button>
  );
}

function MediaCard({ item }) {
  const m = reads(item);
  const when = item.timestamp
    ? new Date(item.timestamp).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
    : null;

  return (
    <li>
      <a
        href={item.permalink ?? undefined}
        target={item.permalink ? '_blank' : undefined}
        rel={item.permalink ? 'noreferrer' : undefined}
        className="card p-3 flex gap-3 h-full focusable transition-all duration-300
                   hover:shadow-lifted hover:-translate-y-0.5"
      >
        {/*
          Meta's media URLs are short-lived CDN links it expires, so a broken
          thumbnail is expected rather than exceptional — the tile keeps its
          shape and the card still reads when the image does not load.
        */}
        <span className="w-16 h-16 rounded-lg bg-bg border border-line shrink-0 overflow-hidden
                         grid place-items-center text-muted">
          {item.thumbnailUrl || item.mediaUrl ? (
            <img
              src={item.thumbnailUrl || item.mediaUrl}
              alt=""
              loading="lazy"
              className="w-full h-full object-cover"
            />
          ) : (
            <ImageIcon className="w-5 h-5" />
          )}
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="pill-quiet !px-2 !py-0.5 text-[10px]">
              {KIND[item.mediaProductType]?.label ?? item.mediaType ?? 'Post'}
            </span>
            {when && <span className="text-[11px] text-muted">{when}</span>}
          </div>

          {item.caption && (
            <p className="text-[12px] text-ink-soft mt-1 line-clamp-2 leading-snug">{item.caption}</p>
          )}

          <div className="flex flex-wrap gap-x-3 gap-y-1 mt-2 text-[11px] text-muted tnum">
            <Stat Icon={Heart} value={m.likes} title="Likes" />
            <Stat Icon={Send} value={m.comments} title="Comments" />
            {m.views !== null && <Stat value={m.views} title="Views" text="views" />}
            {m.reach !== null && <Stat value={m.reach} title="Reach" text="reach" />}
            {m.saves !== null && <Stat Icon={Bookmark} value={m.saves} title="Saves" />}
            {m.shares !== null && <Stat Icon={Share} value={m.shares} title="Shares" />}
            {m.interactions !== null && (
              <Stat value={m.interactions} title="Total interactions" text="interactions" />
            )}
          </div>
        </div>
      </a>
    </li>
  );
}

function Stat({ Icon, value, title, text }) {
  return (
    <span className="inline-flex items-center gap-1" title={`${title}: ${fullNumber(value)}`}>
      {Icon && <Icon className="w-3.5 h-3.5" />}
      {compact(value)}
      {text && <span className="text-muted/80">{text}</span>}
    </span>
  );
}

/*
  ── Why there is no Facebook equivalent here ────────────────────────────────

  There was one: a "Top posts" list ranking a Page's recent posts by reactions,
  comments and shares. It was removed on the instruction not to include a Top
  Performing Content section, and that reading is the narrow one — it was
  literally a ranked list of best-performing content, which this component is
  not. This shows the synced Instagram feed in time order, with whatever
  per-post metrics each post actually has.

  The data is untouched: `GET /api/facebook/insights` still returns `topPosts`,
  so restoring it — ranked, or as a plain reverse-chronological list — is a
  component, not a backend change.
*/