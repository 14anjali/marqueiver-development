/**
 * One visual identity per platform.
 *
 * ── Why platform colour is allowed here, when `chart-theme.js` argues against
 *    multi-hue categorical charts ──────────────────────────────────────────
 *
 * That argument is recorded against a specific failure: an audience-share pie
 * coloured six platforms from an arbitrary hex list, which put identity into
 * colour *alone* and failed colourblind separation. The objection was never to
 * colour — it was to colour carrying the whole message.
 *
 * Here it does not. Every place a platform colour appears, its brand mark
 * appears beside it: in each section header, in the legend, and in the totals
 * rail. The combined chart additionally lets you click a platform in the
 * legend to isolate it, which resolves any remaining ambiguity by interaction
 * rather than by hue — and that matters most for the Instagram/YouTube pair,
 * the magenta and the red, which are the two a deuteranope is likeliest to
 * confuse.
 *
 * So colour is a redundant, faster-to-read second signal, which is the case
 * where it earns its place.
 *
 * ── The palette is the platforms' own ───────────────────────────────────────
 *
 * Not invented, and not Marqueiver's. A creator already knows what colour
 * Instagram is; borrowing that recognition is the point. Marqueiver's own
 * violet stays where it belongs — the shared surfaces, the combined totals,
 * and anything that belongs to the product rather than to one network.
 */

export const PLATFORM_THEME = {
  instagram: {
    id: 'instagram',
    label: 'Instagram',
    /** The line and the solid accents. */
    stroke: '#D62976',
    /** The header wash and the glow behind the section mark. */
    from: '#F58529',
    via: '#D62976',
    to: '#8134AF',
    tint: 'rgba(214,41,118,0.10)',
    glow: 'rgba(214,41,118,0.28)',
    /** What the follower line is called here. */
    audience: 'Followers',
  },
  facebook: {
    id: 'facebook',
    label: 'Facebook',
    stroke: '#1877F2',
    from: '#1877F2',
    via: '#0C63D4',
    to: '#4293FB',
    tint: 'rgba(24,119,242,0.10)',
    glow: 'rgba(24,119,242,0.26)',
    audience: 'Page followers',
  },
  youtube: {
    id: 'youtube',
    label: 'YouTube',
    stroke: '#FF0033',
    from: '#FF0033',
    via: '#D9001B',
    to: '#FF5A5F',
    tint: 'rgba(255,0,51,0.09)',
    glow: 'rgba(255,0,51,0.24)',
    audience: 'Subscribers',
  },
};

export const PLATFORM_IDS = ['instagram', 'facebook', 'youtube'];

export const themeFor = (id) => PLATFORM_THEME[id] ?? PLATFORM_THEME.instagram;

/** The header wash for a platform section. */
export const headerWash = (t) =>
  `linear-gradient(120deg, ${t.from} 0%, ${t.via} 48%, ${t.to} 100%)`;

/** A soft radial glow, for the layer behind a section mark or a hero panel. */
export const glowWash = (t) =>
  `radial-gradient(circle, ${t.glow} 0%, transparent 68%)`;