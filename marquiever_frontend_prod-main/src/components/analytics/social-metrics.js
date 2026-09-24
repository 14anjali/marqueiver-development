/**
 * Names, order and number formatting for the social metrics Marqueiver holds.
 *
 * ── Why the labels are written out rather than prettified ───────────────────
 *
 * The obvious shortcut is `name.replace(/_/g, ' ')`, and it produces labels
 * that are wrong in the way that matters. `profile_links_taps` would become
 * "Profile links taps", which a reader shortens to "profile views" — and it is
 * not that. It counts taps on the link in the bio. Meta serves no profile-view
 * metric at all on this endpoint, so there is no honest way to print that
 * heading, and the label here says what the number is instead of what someone
 * hoped it was.
 *
 * `views` is the same story from the other direction: it is what replaced
 * `impressions` when Meta retired that metric in April 2025, so it is labelled
 * Views, not Impressions, even though the older word is the one people expect.
 *
 * Anything not in this table renders under its raw Meta name. That is
 * deliberate — a metric nobody has looked at yet should look unfamiliar rather
 * than be given a confident label that may be a guess.
 */

export const RANGE_IDS = ['7D', '30D', '3M', '6M', '1Y'];

const LABELS = {
  // Instagram account insights
  reach: 'Reach',
  views: 'Views',
  total_interactions: 'Interactions',
  likes: 'Likes',
  comments: 'Comments',
  shares: 'Shares',
  saves: 'Saves',
  saved: 'Saves',
  replies: 'Replies',
  follows_and_unfollows: 'Follows & unfollows',
  profile_links_taps: 'Bio link taps',
  accounts_engaged: 'Accounts engaged',

  // Facebook Page insights
  page_impressions: 'Impressions',
  page_impressions_unique: 'Reach',
  page_post_engagements: 'Post engagements',
  page_fans: 'Page likes',
  page_fan_adds: 'New likes',
  page_fan_removes: 'Unlikes',
  page_views_total: 'Page views',
  page_video_views: 'Video views',
};

/**
 * The order metrics are shown in, most consequential first.
 *
 * Reach before interactions before the individual interaction types: a brand
 * reading this page is asking "how many people, and how many of them cared",
 * and the breakdown into likes and comments is the answer to a later question.
 */
export const PRIORITY = [
  'reach',
  'page_impressions_unique',
  'views',
  'page_impressions',
  'accounts_engaged',
  'total_interactions',
  'page_post_engagements',
  'page_views_total',
  'page_video_views',
  'likes',
  'comments',
  'shares',
  'saves',
  'saved',
  'replies',
  'page_fan_adds',
  'page_fan_removes',
  'follows_and_unfollows',
  'profile_links_taps',
];

/** What the follower line is called on each platform. */
const FOLLOWER_LABEL = {
  Instagram: 'Followers',
  Facebook: 'Page followers',
  YouTube: 'Subscribers',
};

export function metricLabel(name, platformLabel) {
  if (name === 'followers') return FOLLOWER_LABEL[platformLabel] ?? 'Followers';
  return LABELS[name] ?? name;
}

/** Sort a set of metric names into reading order, unknown ones last. */
export function byPriority(names) {
  return [...names].sort((a, b) => {
    const ia = PRIORITY.indexOf(a);
    const ib = PRIORITY.indexOf(b);
    if (ia === -1 && ib === -1) return a.localeCompare(b);
    if (ia === -1) return 1;
    if (ib === -1) return -1;
    return ia - ib;
  });
}

const FULL = new Intl.NumberFormat('en-IN');

/*
  Indian units, written the same way `rupeeAxis` writes them: k, L, Cr.

  `Intl.NumberFormat('en-IN', { notation: 'compact' })` was the obvious choice
  and is the wrong one — CLDR renders 50,000 as "50T" for this locale, so a
  likes count came out as "4.1T" and a view count as "92.4T". Every reader of
  this product reads that as trillions. The manual scale matches the money
  formatter beside it, which is what the rest of the app has already taught
  people to read.
*/
export const compact = (n) => {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '—';
  const abs = Math.abs(n);
  if (abs >= 10000000) return `${(n / 10000000).toFixed(1)}Cr`;
  if (abs >= 100000) return `${(n / 100000).toFixed(1)}L`;
  if (abs >= 1000) return `${Math.round(n / 1000)}k`;
  return FULL.format(n);
};
export const fullNumber = (n) => (typeof n === 'number' && Number.isFinite(n) ? FULL.format(n) : '—');

/**
 * An axis formatter with enough precision for the range it has to label.
 *
 * `compact` alone printed "1.8L" on four of a five-tick axis, because a
 * follower count moving from 1,72,000 to 1,84,000 is a large change and a tiny
 * fraction of its own magnitude — one decimal place cannot separate the ticks.
 * A fixed number of decimals cannot fix it either, since the same axis has to
 * label a channel that moved by five hundred.
 *
 * So the precision is derived: enough decimal places that roughly four ticks
 * across the visible spread come out as different strings, capped at two so
 * the axis never turns into a wall of digits.
 */
export function axisFormatter(values) {
  const nums = (values ?? []).filter((v) => typeof v === 'number' && Number.isFinite(v));
  if (nums.length < 2) return compact;

  const max = Math.max(...nums.map(Math.abs));
  const spread = Math.max(...nums) - Math.min(...nums);
  if (spread <= 0) return compact;

  const [unit, suffix] = max >= 10000000 ? [10000000, 'Cr']
    : max >= 100000 ? [100000, 'L']
      : max >= 1000 ? [1000, 'k']
        : [1, ''];

  if (unit === 1) return (n) => FULL.format(Math.round(n));

  const step = spread / 4;
  const decimals = Math.min(2, Math.max(0, Math.ceil(-Math.log10(step / unit))));
  return (n) => `${(n / unit).toFixed(decimals)}${suffix}`;
}

/** A signed percentage, or null when there was nothing to compare against. */
export function signedPct(pct) {
  if (typeof pct !== 'number' || !Number.isFinite(pct)) return null;
  const rounded = Math.abs(pct) >= 10 ? Math.round(pct) : Math.round(pct * 10) / 10;
  return `${rounded > 0 ? '+' : ''}${rounded}%`;
}