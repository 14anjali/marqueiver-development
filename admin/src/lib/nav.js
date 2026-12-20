import {
  IconDashboard, IconUsers, IconCreator, IconBrand, IconCampaigns,
  IconCollaborations, IconVerifications, IconReviews, IconMessages, IconFlag,
  IconDisputes, IconFinance, IconWallet, IconTransactions, IconPayouts,
  IconRevenue, IconBell, IconPlatform, IconFaq, IconBlog, IconAdminTeam,
  IconAudit, IconSupport,
} from '../components/icons';

/**
 * The navigation tree — one definition, four consumers.
 *
 * The sidebar, the router, the page titles and the section landing pages are all
 * generated from this. That is the point: a route that exists in the router but
 * not the sidebar is a page nobody can reach, and a sidebar item with no route is
 * a dead link. Both are the normal outcome of keeping two lists, so there is one.
 *
 * ── Two spellings reconciled ────────────────────────────────────────────────
 *
 * The specification named a few things twice, and rather than pick a winner
 * silently:
 *
 *  • **Admin Team** is the label; `/admin/admin-management` is the path. The nav
 *    list said the first and the route list said the second, and they are not in
 *    conflict — one is what an operator reads, the other is where they land.
 *
 *  • **Blogs.** The nav places blog management under Platform Management
 *    (`/admin/platform-management/blog`); the Blog Overview card was specified to
 *    link to `/admin/blogs`. One page, two ways in: `/admin/blogs` redirects to
 *    the canonical path rather than becoming a second copy of the same screen.
 *    See `App.jsx`.
 *
 *  • **Section parents.** Users, Messages, Finance and Platform Management are
 *    groups in the sidebar, and `/admin/finance`, `/admin/messages` and
 *    `/admin/platform-management` were also listed as routes to test. Each parent
 *    resolves to a small landing page listing its children, so the URL is never a
 *    dead end. `SectionPage` builds those from this tree too.
 *
 * ── What `children` means ───────────────────────────────────────────────────
 *
 * A group with `children` is expandable in the sidebar and has a landing page of
 * its own. A leaf is a single destination. Nothing here is three levels deep, and
 * nothing should be: a sidebar that needs a third level is a sidebar that needs
 * splitting.
 */

export const NAV = [
  { label: 'Dashboard', path: '/admin/dashboard', icon: IconDashboard },

  {
    label: 'Users',
    path: '/admin/users', levels: ['support', 'finance'],
    icon: IconUsers,
    blurb: 'Creator and brand accounts on the platform.',
    children: [
      { label: 'Creators', path: '/admin/users/creators', icon: IconCreator },
      { label: 'Brands', path: '/admin/users/brands', icon: IconBrand },
    ],
  },

  { label: 'Campaigns', path: '/admin/campaigns', levels: ['support'], icon: IconCampaigns },
  { label: 'Collaborations', path: '/admin/collaborations', levels: ['support', 'finance'], icon: IconCollaborations },
  { label: 'Verifications', path: '/admin/verifications', levels: ['support'], icon: IconVerifications },
  { label: 'Reviews', path: '/admin/reviews', levels: ['support'], icon: IconReviews },

  {
    label: 'Messages',
    path: '/admin/messages', levels: ['support'],
    icon: IconMessages,
    blurb: 'Conversations between brands and creators.',
    children: [
      { label: 'Flagged Messages', path: '/admin/messages/flagged', icon: IconFlag },
    ],
  },

  { label: 'Support', path: '/admin/support', levels: ['support', 'finance'], icon: IconSupport },
  { label: 'Disputes', path: '/admin/disputes', levels: ['support', 'finance'], icon: IconDisputes },

  {
    label: 'Finance',
    path: '/admin/finance', levels: ['finance'],
    icon: IconFinance,
    blurb: 'Escrow, wallets, transactions and payouts.',
    children: [
      { label: 'Wallets', path: '/admin/finance/wallets', icon: IconWallet },
      { label: 'Transactions', path: '/admin/finance/transactions', icon: IconTransactions },
      { label: 'Payouts', path: '/admin/finance/payouts', icon: IconPayouts },
      { label: 'Revenue', path: '/admin/finance/revenue', icon: IconRevenue },
    ],
  },

  { label: 'Notifications', path: '/admin/notifications', icon: IconBell },

  {
    label: 'Platform Management',
    path: '/admin/platform-management', levels: ['support'],
    icon: IconPlatform,
    blurb: 'Public content: help articles and the blog.',
    children: [
      { label: 'FAQ', path: '/admin/platform-management/faq', icon: IconFaq },
      { label: 'Blog', path: '/admin/platform-management/blog', icon: IconBlog },
    ],
  },

  { label: 'Admin Team', path: '/admin/admin-management', levels: [], icon: IconAdminTeam },
  { label: 'Audit Logs', path: '/admin/audit-logs', icon: IconAudit },
];

/**
 * Which admin levels see an item. Super sees everything; an item with no `levels`
 * is for every admin. This mirrors the backend's gates so the menu does not offer
 * what the API would refuse — it is presentation, and the API remains the check.
 */
export const visibleTo = (item, level) =>
  level === 'super' || !item.levels || item.levels.includes(level);

/** Pages that exist but are not in the menu, so the header can still say where you are. */
const EXTRA = [
  { label: 'My account', path: '/admin/profile' },
  { label: 'Role requests', path: '/admin/admin-management/role-requests', parent: '/admin/admin-management' },
  { label: 'Applications', path: '/admin/collaborations/applications', parent: '/admin/collaborations' },
];

/** Every node, flattened, parents included. Built once at module load. */
export const NAV_FLAT = NAV.flatMap((item) => [item, ...(item.children ?? [])]);

/** The group a path belongs to, or null for a top-level leaf. */
export const parentOf = (path) =>
  NAV.find((item) => item.children?.some((c) => c.path === path)) ?? null;

/**
 * The group a path is *inside*, counting the group's own landing page.
 *
 * Distinct from `parentOf`, which answers "what is above me" and is therefore
 * null on `/admin/finance` itself — correct for a breadcrumb, wrong for deciding
 * which sidebar group to open. Landing directly on a group page with the group
 * collapsed hides the very links that page exists to offer.
 */
export const groupFor = (path) =>
  NAV.find((item) => item.children
    && (item.path === path || item.children.some((c) => c.path === path))) ?? null;

export const nodeAt = (path) => NAV_FLAT.find((n) => n.path === path) ?? null;

/**
 * Where the caller is, as a breadcrumb.
 *
 * Returns the group and then the page, or just the page. The header renders the
 * last entry as the title and anything before it as context, so a nested page
 * says where it sits without a second navigation control.
 */
export function trailFor(path) {
  const node = nodeAt(path);
  if (node) {
    const parent = parentOf(path);
    return parent ? [parent, node] : [node];
  }
  const extra = EXTRA.find((e) => e.path === path);
  if (extra) {
    const up = extra.parent ? nodeAt(extra.parent) : null;
    return up ? [up, extra] : [extra];
  }
  // A detail page (…/creators/:id): the closest menu page, then "Details".
  const owner = [...NAV_FLAT].sort((a, b) => b.path.length - a.path.length)
    .find((n) => path.startsWith(`${n.path}/`));
  if (!owner) return [];
  const up = parentOf(owner.path);
  return [...(up ? [up] : []), owner, { label: 'Details', path }];
}