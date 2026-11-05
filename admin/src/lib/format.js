/**
 * Display formatting.
 *
 * ── These format. They do not calculate. ────────────────────────────────────
 *
 * Nothing here adds, multiplies, applies a rate or derives a total. Every figure
 * the admin panel shows arrives already computed, and when the mock data is
 * replaced that will mean computed by the server — which is where money
 * arithmetic belongs and where it already lives. A helper here that summed a
 * column would be the beginning of a second, divergent answer to a financial
 * question, so there is none.
 *
 * Amounts arrive in **paise** (integer), as they are stored. Rupees as a float
 * is how a rounding difference gets into a payout.
 */

/** 12480 → "12,480". Indian grouping, because the audience reads in lakh. */
export const count = (n) =>
  typeof n === 'number' ? n.toLocaleString('en-IN') : '—';

/**
 * Paise → a short rupee label. 2480000000 → "₹24.8L".
 *
 * Short form on purpose: a dashboard tile is read at a glance, and thirteen
 * digits is not a glance. The exact figure belongs on the screen that can act on
 * it, next to the transaction it came from.
 */
export const rupeesShort = (paise) => {
  if (typeof paise !== 'number') return '—';
  const r = paise / 100;
  const sign = r < 0 ? '-' : '';
  const a = Math.abs(r);
  /* One decimal on lakh and crore, dropped when it is a zero: ₹24.8L, ₹3.2L, ₹5L. */
  const one = (v) => v.toFixed(1).replace(/\.0$/, '');
  if (a >= 1e7) return `${sign}₹${one(a / 1e7)}Cr`;
  if (a >= 1e5) return `${sign}₹${one(a / 1e5)}L`;
  if (a >= 1e3) return `${sign}₹${Math.round(a / 1e3)}k`;
  return `${sign}₹${Math.round(a)}`;
};

/** Paise → the full figure, for a tooltip or a title attribute. */
export const rupeesFull = (paise) =>
  typeof paise === 'number'
    ? `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
    : '—';

/** Same short form, for a chart's y-axis ticks. Takes paise. */
export const rupeeAxis = (paise) => rupeesShort(paise);

/**
 * A signed percentage, as a label plus a direction.
 *
 * The direction is returned rather than inferred at the call site, so nothing has
 * to decide again whether up is good. It is not always: a rise in pending
 * payouts is not an improvement, which is why `StatCard` takes the tone
 * separately from the number.
 */
export const delta = (pct) => {
  if (typeof pct !== 'number') return null;
  const dir = pct > 0 ? 'up' : pct < 0 ? 'down' : 'flat';
  return { dir, label: `${pct > 0 ? '+' : ''}${pct.toFixed(1)}%` };
};

/** A relative time already expressed as a string stays as it is. */
export const initials = (email) => {
  const local = String(email ?? '').split('@')[0] ?? '';
  const parts = local.split(/[._-]+/).filter(Boolean);
  const letters = parts.length >= 2
    ? parts[0][0] + parts[1][0]
    : local.slice(0, 2);
  return (letters || '?').toUpperCase();
};
