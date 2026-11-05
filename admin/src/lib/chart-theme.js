/**
 * One chart theme for the admin panel, drawn from the Marqueiver tokens.
 *
 * ── Why this is a copy of the public app's file ──────────────────────────────
 *
 * `frontend/src/lib/chart-theme.js` is the same idea and most of the same
 * values. It is copied here for the same reason `tailwind.config.js` is: the two
 * apps ship separately and must not import across the boundary, but they should
 * look like one company. If a third surface ever needs it, that is the moment to
 * extract a shared package — with evidence about which values actually drifted.
 *
 * The public file also carries deal-state labels and status-pill colours that no
 * admin chart uses; those are left out rather than carried along.
 *
 * ── The one rule that governs colour here ───────────────────────────────────
 *
 * **Ochre is money.** It marks amounts and escrow state and nothing else, so a
 * rupee figure is recognisable anywhere in the product. That is why the revenue
 * chart is ochre and the three count charts are violet — not for variety. Four
 * charts in four hues would be four colours carrying no meaning, and the first
 * thing to go wrong on a dashboard.
 *
 * Every chart on the dashboard is single-series, so no colour distinguishes one
 * line from another: identity comes from the card's own title. That is what
 * keeps the section calm.
 */

/** Marqueiver tokens, mirrored here so charts cannot drift from the CSS. */
export const TOKEN = {
  brand: '#7C3AED',      // brand-600
  brandSoft: '#C4B5FD',  // brand-300
  money: '#C9821D',      // money-600 — passes 3:1 on the light surface
  jade: '#0F8A6A',       // jade-500
  ink: '#1B1130',
  muted: '#6B6480',
  line: '#E8E4F0',       // the lilac hairline, not a neutral grey
  surface: '#FFFFFF',
};

/**
 * Axis and grid styling.
 *
 * Recessive by design: the grid is a reference, not content. Horizontal rules
 * only — vertical grid lines on a time series add nothing a labelled x-axis does
 * not already give you.
 */
export const axis = {
  tick: { fontSize: 11, fill: TOKEN.muted },
  axisLine: false,
  tickLine: false,
};

export const grid = {
  strokeDasharray: '3 3',
  vertical: false,
  stroke: TOKEN.line,
};

/** Bars: rounded at the data end only, so the baseline stays a baseline. */
export const barShape = {
  radius: [4, 4, 0, 0],
  maxBarSize: 34,
};
