/**
 * The admin panel's icon set.
 *
 * ── Why these are hand-written and not a package ─────────────────────────────
 *
 * An icon library is a dependency, a bundle and a second visual language to keep
 * in line with the one the product already has. The panel needs about two dozen
 * glyphs, all of them at one size, in one weight, in `currentColor` — which is a
 * file, not a package.
 *
 * All of them share the same construction so they sit together: a 24×24 box,
 * 1.75 stroke, round caps and joins, no fills. `currentColor` throughout, so an
 * icon inherits the state of whatever it sits in — an active nav item colours its
 * icon by colouring its text, with nothing to keep in sync.
 *
 * `aria-hidden` is on every one. An icon here always sits beside its own label,
 * so announcing it would read the same thing twice. The two places an icon is
 * alone — the menu button and the notifications link — carry an `aria-label` on
 * the control instead, which is where it belongs.
 */

function Svg({ children, className = 'w-5 h-5', ...rest }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
      {...rest}
    >
      {children}
    </svg>
  );
}

/* ── Navigation ──────────────────────────────────────────────────────────── */

export const IconDashboard = (p) => (
  <Svg {...p}><rect x="3" y="3" width="7.5" height="7.5" rx="1.5" /><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.5" /><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.5" /><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.5" /></Svg>
);

export const IconUsers = (p) => (
  <Svg {...p}><path d="M16 19v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 4 17.5V19" /><circle cx="10" cy="7.5" r="3.5" /><path d="M20 19v-1.5a3.5 3.5 0 0 0-2.6-3.4M15.5 4.2a3.5 3.5 0 0 1 0 6.6" /></Svg>
);

export const IconCreator = (p) => (
  <Svg {...p}><circle cx="12" cy="8" r="3.75" /><path d="M5 20v-1a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v1" /></Svg>
);

export const IconBrand = (p) => (
  <Svg {...p}><path d="M4 20V6.5A1.5 1.5 0 0 1 5.5 5h7A1.5 1.5 0 0 1 14 6.5V20" /><path d="M14 10h4.5A1.5 1.5 0 0 1 20 11.5V20" /><path d="M3 20h18M7.5 8.5h3M7.5 12h3M7.5 15.5h3M17 14h0M17 17h0" /></Svg>
);

export const IconCampaigns = (p) => (
  <Svg {...p}><path d="M3 11v2a1 1 0 0 0 1 1h2.5L12 18V6L6.5 10H4a1 1 0 0 0-1 1Z" /><path d="M15.5 9a4 4 0 0 1 0 6" /><path d="M18 6.5a7.5 7.5 0 0 1 0 11" /></Svg>
);

export const IconCollaborations = (p) => (
  <Svg {...p}><path d="M10.5 13.5a3.5 3.5 0 0 1 0-5l2-2a3.5 3.5 0 0 1 5 5l-1 1" /><path d="M13.5 10.5a3.5 3.5 0 0 1 0 5l-2 2a3.5 3.5 0 0 1-5-5l1-1" /></Svg>
);

export const IconVerifications = (p) => (
  <Svg {...p}><path d="M12 3.5 5 6v5.5c0 4 2.9 7.6 7 9 4.1-1.4 7-5 7-9V6l-7-2.5Z" /><path d="m9 12 2 2 4-4" /></Svg>
);

export const IconReviews = (p) => (
  <Svg {...p}><path d="m12 4 2.4 4.9 5.4.8-3.9 3.8.9 5.4-4.8-2.5-4.8 2.5.9-5.4L4.2 9.7l5.4-.8L12 4Z" /></Svg>
);

export const IconMessages = (p) => (
  <Svg {...p}><path d="M20 12.5a7.5 7.5 0 0 1-7.5 7.5 8 8 0 0 1-3.2-.65L4.5 21l1.15-4.3A7.5 7.5 0 0 1 12.5 5 7.5 7.5 0 0 1 20 12.5Z" /></Svg>
);

export const IconSupport = (p) => (
  <Svg {...p}><path d="M4 12a8 8 0 0 1 16 0" /><rect x="3" y="12" width="4" height="6" rx="1.5" /><rect x="17" y="12" width="4" height="6" rx="1.5" /><path d="M19 18c0 1.7-1.8 3-4.5 3H12" /></Svg>
);

export const IconFlag = (p) => (
  <Svg {...p}><path d="M5 21V4.5" /><path d="M5 5h9.5l-1.2 3L14.5 11H5" /></Svg>
);

export const IconDisputes = (p) => (
  <Svg {...p}><path d="M12 4v16M6 8h12" /><path d="M6 8 3.5 14h5L6 8ZM18 8l-2.5 6h5L18 8Z" /><path d="M8.5 20h7" /></Svg>
);

export const IconFinance = (p) => (
  <Svg {...p}><path d="M3.5 8.5A1.5 1.5 0 0 1 5 7h14a1.5 1.5 0 0 1 1.5 1.5v8A1.5 1.5 0 0 1 19 18H5a1.5 1.5 0 0 1-1.5-1.5v-8Z" /><path d="M3.5 10.5h17" /><path d="M16.5 14.5h1.5" /></Svg>
);

export const IconWallet = (p) => (
  <Svg {...p}><path d="M4 7.5A1.5 1.5 0 0 1 5.5 6H17a1.5 1.5 0 0 1 1.5 1.5V9" /><path d="M4 7.5v9A1.5 1.5 0 0 0 5.5 18H18a1.5 1.5 0 0 0 1.5-1.5v-6A1.5 1.5 0 0 0 18 9H5.5" /><path d="M15.5 13.5h1.5" /></Svg>
);

export const IconTransactions = (p) => (
  <Svg {...p}><path d="M4 8h13l-3-3M20 16H7l3 3" /></Svg>
);

export const IconPayouts = (p) => (
  <Svg {...p}><path d="M12 20V5" /><path d="m6.5 10.5 5.5-5.5 5.5 5.5" /></Svg>
);

export const IconRevenue = (p) => (
  <Svg {...p}><path d="M4 17.5 9 12l3.5 3L20 7" /><path d="M20 11.5V7h-4.5" /></Svg>
);

export const IconBell = (p) => (
  <Svg {...p}><path d="M18 15.5V11a6 6 0 0 0-12 0v4.5L4.5 18h15L18 15.5Z" /><path d="M9.75 18a2.25 2.25 0 0 0 4.5 0" /></Svg>
);

export const IconPlatform = (p) => (
  <Svg {...p}><path d="m12 3.5 8 4.25-8 4.25L4 7.75l8-4.25Z" /><path d="m4 12.25 8 4.25 8-4.25" /><path d="m4 16.5 8 4.25 8-4.25" /></Svg>
);

export const IconFaq = (p) => (
  <Svg {...p}><circle cx="12" cy="12" r="8.5" /><path d="M9.75 9.5a2.25 2.25 0 1 1 3.35 1.96c-.7.42-1.1.9-1.1 1.79" /><path d="M12 16.5h0" /></Svg>
);

export const IconBlog = (p) => (
  <Svg {...p}><path d="M6 3.5h8.5L19 8v12.5H6V3.5Z" /><path d="M14 3.5V8h5" /><path d="M9 12.5h7M9 16h4.5" /></Svg>
);

export const IconAdminTeam = (p) => (
  <Svg {...p}><path d="M12 3.5 5.5 6v5.5c0 4 2.7 7.6 6.5 9 3.8-1.4 6.5-5 6.5-9V6L12 3.5Z" /><circle cx="12" cy="11" r="2" /><path d="M8.75 16.5a3.5 3.5 0 0 1 6.5 0" /></Svg>
);

export const IconAudit = (p) => (
  <Svg {...p}><path d="M12 7v5l3.5 2" /><path d="M20.5 12a8.5 8.5 0 1 1-2.6-6.1" /><path d="M20.5 4v4h-4" /></Svg>
);

/* ── Chrome and controls ─────────────────────────────────────────────────── */

export const IconMenu = (p) => (
  <Svg {...p}><path d="M4 7h16M4 12h16M4 17h16" /></Svg>
);

export const IconClose = (p) => (
  <Svg {...p}><path d="m6 6 12 12M18 6 6 18" /></Svg>
);

export const IconChevron = (p) => (
  <Svg {...p}><path d="m9 6 6 6-6 6" /></Svg>
);

export const IconArrowRight = (p) => (
  <Svg {...p}><path d="M5 12h13" /><path d="m12.5 6 6 6-6 6" /></Svg>
);

export const IconLogout = (p) => (
  <Svg {...p}><path d="M14 5h4.5A1.5 1.5 0 0 1 20 6.5v11a1.5 1.5 0 0 1-1.5 1.5H14" /><path d="M10 8.5 6.5 12l3.5 3.5" /><path d="M6.5 12H15" /></Svg>
);

export const IconTrendUp = (p) => (
  <Svg {...p}><path d="M12 19V6" /><path d="m6.5 11.5 5.5-5.5 5.5 5.5" /></Svg>
);

export const IconTrendDown = (p) => (
  <Svg {...p}><path d="M12 5v13" /><path d="m17.5 12.5-5.5 5.5-5.5-5.5" /></Svg>
);

export const IconInfo = (p) => (
  <Svg {...p}><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5.5M12 7.75h0" /></Svg>
);