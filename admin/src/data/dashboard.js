/**
 * Sample dashboard data.
 *
 * ── This is not real, and the dashboard says so ──────────────────────────────
 *
 * Every figure below is invented. None of it is read from the platform, and the
 * dashboard carries a banner saying exactly that, because a number on an admin
 * screen is something an operator acts on — a "pending payouts" figure that is
 * actually a placeholder is worse than an empty state, not better. When the
 * endpoints exist, this file is replaced and the banner goes with it.
 *
 * ── Shaped like the response that will replace it ────────────────────────────
 *
 * Every export is the shape an endpoint would return, so swapping it is changing
 * where the object comes from rather than rewriting the components that read it.
 * No component below `DashboardPage` imports this file: the page passes data down
 * as props, so every one of them already works against a fetch.
 *
 * Amounts are integer **paise**, as the database stores them. Percentages arrive
 * pre-computed. Nothing in the UI derives a financial figure from another — see
 * `lib/format.js`.
 *
 * ── Why the charts count months and the cards count all time ─────────────────
 *
 * They answer different questions and are deliberately not the same number.
 * "460 new creators in June" and "12,480 creators" are both true of a platform
 * older than six months. Each chart says which it is in its own subtitle, because
 * a reader who assumes the line is the total will read the dashboard as broken.
 */

/** Marks the whole payload as sample data. The banner reads this, not a literal. */
export const IS_SAMPLE_DATA = true;

/* ── Growth and analytics ────────────────────────────────────────────────── */

/**
 * Six months of monthly counts.
 *
 * One array rather than four, because the four charts share an x-axis and always
 * will: two series that can fall out of alignment are two series that eventually
 * do. `revenuePaise` rides along in the same rows for the same reason.
 */
export const monthlyGrowth = [
  /* revenuePaise, in order: ₹1.8L ₹2.4L ₹3.1L ₹3.9L ₹5.2L ₹6.4L */
  { month: 'Jan', creators: 120, brands: 14, campaigns: 38, revenuePaise: 18_000_000 },
  { month: 'Feb', creators: 180, brands: 22, campaigns: 51, revenuePaise: 24_000_000 },
  { month: 'Mar', creators: 240, brands: 29, campaigns: 64, revenuePaise: 31_000_000 },
  { month: 'Apr', creators: 310, brands: 35, campaigns: 78, revenuePaise: 39_000_000 },
  { month: 'May', creators: 390, brands: 46, campaigns: 96, revenuePaise: 52_000_000 },
  { month: 'Jun', creators: 460, brands: 58, campaigns: 118, revenuePaise: 64_000_000 },
];

/* ── Platform overview ───────────────────────────────────────────────────── */

/**
 * The overview tiles.
 *
 * `tone` is set here rather than derived from the sign of `deltaPct`, because up
 * is not always good: a rise in pending verifications or pending payouts is a
 * growing queue, which is work, not progress. `neutral` means "this number moved,
 * draw no conclusion" — which is the honest reading for most operational counts.
 *
 * `money: true` marks the two figures that are amounts. It is what puts them in
 * ochre, which the design system reserves for money and nothing else.
 */
export const platformStats = [
  { id: 'creators', label: 'Total Creators', value: 12_480, deltaPct: 8.4, tone: 'good', to: '/admin/users/creators' },
  { id: 'brands', label: 'Total Brands', value: 1_284, deltaPct: 5.2, tone: 'good', to: '/admin/users/brands' },
  { id: 'campaigns-active', label: 'Active Campaigns', value: 326, to: '/admin/campaigns' },
  { id: 'verifications', label: 'Pending Verifications', value: 48, tone: 'attention', hint: 'Awaiting review', to: '/admin/verifications' },
  { id: 'collaborations', label: 'Ongoing Collaborations', value: 214, to: '/admin/collaborations' },
  { id: 'campaigns-done', label: 'Completed Campaigns', value: 1_842, to: '/admin/campaigns' },
  /* ₹24.8L and ₹3.2L. All-time, which is why neither matches a month on the chart. */
  { id: 'revenue', label: 'Platform Revenue', valuePaise: 248_000_000, money: true, hint: 'All time', to: '/admin/finance/revenue' },
  { id: 'payouts', label: 'Pending Payouts', valuePaise: 32_000_000, money: true, tone: 'attention', hint: 'Queued for transfer', to: '/admin/finance/payouts' },
];

/* ── Creator and brand overviews ─────────────────────────────────────────── */

export const creatorOverview = {
  rows: [
    { label: 'Total Creators', value: 12_480 },
    { label: 'Active Creators', value: 9_356, status: 'Active' },
    { label: 'Pending Verification', value: 48, status: 'Pending' },
    { label: 'New Creators', value: 460, hint: 'This month' },
  ],
};

export const brandOverview = {
  rows: [
    { label: 'Total Brands', value: 1_284 },
    { label: 'Active Brands', value: 872, status: 'Active' },
    { label: 'Pending Verification', value: 19, status: 'Pending' },
    { label: 'New Brands', value: 58, hint: 'This month' },
  ],
};

/* ── Recent activity ─────────────────────────────────────────────────────── */

/**
 * The activity feed.
 *
 * `kind` picks the icon and the badge — it is a key, not a label, so the wording
 * can change without touching a colour. `at` is a pre-formatted relative time
 * because the sample data has no real timestamps to compute one from; the real
 * feed will carry an ISO instant and this becomes a formatter. Inventing
 * timestamps to make a relative time look computed would be dressing a mock up as
 * a real one.
 */
export const recentActivity = [
  { id: 'a1', kind: 'creator', title: 'New creator registered', detail: 'Anjali Sharma joined the platform', at: '10 min ago' },
  { id: 'a2', kind: 'brand', title: 'New brand registered', detail: 'ABC Brand created an account', at: '24 min ago' },
  { id: 'a3', kind: 'campaign', title: 'Campaign created', detail: 'Summer Campaign was created', at: '1 hour ago' },
  { id: 'a4', kind: 'verification', title: 'Verification submitted', detail: 'Creator verification request received', at: '2 hours ago' },
  { id: 'a5', kind: 'completed', title: 'Campaign completed', detail: 'Campaign #MQ1024 completed', at: '3 hours ago' },
];

/* ── Blog ────────────────────────────────────────────────────────────────── */

export const blogOverview = {
  rows: [
    { label: 'Total Blogs', value: 42 },
    { label: 'Published', value: 35, status: 'Published' },
    { label: 'Drafts', value: 7, status: 'Draft' },
  ],
};
