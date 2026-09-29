/**
 * How a notification is presented, in one place.
 *
 * The icon choice, the money tint, the relative timestamp and the link target
 * were all written inline in `NotificationsPage`. The creator dashboard shows
 * the newest few of the same records, and a second copy of these four rules is
 * how "escrow released" ends up ochre on one screen and lilac on the other —
 * which is precisely the drift `StatusPill` was centralised to prevent.
 *
 * Pure functions, no JSX: the icon is returned as a component so the caller
 * decides its size, and the href is a string so the caller decides whether it
 * is a `Link` or a plain row.
 */

import { Bell, Check, Handshake, Mail, Star, Wallet } from '../components/icons';

/** The icon for a notification type. */
export function notificationIcon(type) {
  if (type?.startsWith('deal.escrow') || type?.includes('payout')) return Wallet;
  if (type?.startsWith('deal.additional_terms')) return Handshake;
  if (type?.startsWith('deal.')) return Handshake;
  if (type?.startsWith('campaign.')) return Check;
  if (type === 'message') return Mail;
  if (type === 'review') return Star;
  return Bell;
}

/** Whether this notification is about money, and so belongs in ochre. */
export const isMoneyNotification = (type) => Boolean(
  type && (type.includes('escrow') || type.includes('payout') || type.includes('payment')),
);

/**
 * Where this notification leads.
 *
 * `Notification` has no `link` field, so the target is built from the ids the
 * payload carries. A notification with neither is not a link — rendering it as
 * one that goes to the notifications page would be a click that tells the
 * reader nothing they did not already have.
 */
export function notificationHref(n) {
  const dealId = n?.data?.dealId;
  if (dealId) return `/deals/${dealId}`;
  const campaignId = n?.data?.campaignId;
  if (campaignId) return `/campaigns/${campaignId}`;
  return null;
}

/**
 * A short relative time.
 *
 * Falls back to an absolute date past a week: "23d" is arithmetic the reader has
 * to do, and by then the exact day is the more useful fact anyway.
 */
export function timeAgo(iso) {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '';
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 604800) return `${Math.floor(s / 86400)}d`;
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}