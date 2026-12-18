import { Verified, Star, MapPin } from './icons';

/**
 * The Marqueiver mark — image only, no wordmark or tagline.
 *
 * ── What this pass fixed ────────────────────────────────────────────────────
 *
 *  1. **It was taller than the bar it sat in.** The image was fixed at
 *     `w-40 h-24` — 160×96px — while the public header is `h-[4.5rem]` (72px).
 *     The mark overflowed its own header by 24px on every marketing page, and
 *     did the same inside the app shell and the admin shell.
 *  2. **`className` went to the wrapper, not the image.** So every caller that
 *     tried to size it — `<Logo className="mx-auto mb-7 h-6" />` on the OAuth
 *     handoff and the Google callback — set the height of a `div` wrapped
 *     around an image that stayed 96px tall. The prop had no effect anywhere it
 *     was used for sizing. It lands on the image now, which is what those two
 *     call sites already assumed.
 *  3. **`tone` was passed and ignored.** `AuthShell` renders `<Logo tone="light" />`
 *     in its mobile header — which sits on the dark auth stage — and got the
 *     dark-ink mark, near-invisible against it. `tone="light"` now selects the
 *     white asset, the same one the aside already uses.
 *
 * The default height is the header height minus its padding; anything else
 * passes its own `h-*`, which wins because it comes last in the class list.
 */
export function Logo({ className = 'h-24', tone = 'dark' }) {
  return (
    <img
      src={tone === 'light' ? '/MQ-logo-white.png' : '/MQ-logo.png'}
      alt="Marqueiver"
      className={`w-auto shrink-0 object-contain object-left ${className}`}
    />
  );
}

/** The same mark at the larger size the footer and the auth aside use. */
export function FooterLogo({ className = 'h-24', tone = 'light' }) {
  return (
    <img
      src={tone === 'light' ? '/MQ-logo-white.png' : '/MQ-logo.png'}
      alt="Marqueiver"
      className={`w-auto object-contain object-left ${className}`}
    />
  );
}
/**
 * Whether this creator is taking new work.
 */
export const Avail = ({ available, className = '' }) => {
  if (available == null) return null;

  return available ? (
    <span className={`pill bg-avail-bg text-avail-fg ${className}`}>
      Available
    </span>
  ) : (
    <span className={`pill-quiet ${className}`}>
      Not taking work
    </span>
  );
};

/**
 * A name, with the verification tick only if there is a verification.
 */
export const VerifiedName = ({
  name,
  verified = false,
  className = '',
}) => (
  <span className={`inline-flex items-center gap-1 min-w-0 ${className}`}>
    <span className="truncate">{name}</span>

    {verified && (
      <Verified
        className="w-[15px] h-[15px] shrink-0"
        aria-label="Verified"
      />
    )}
  </span>
);

export const Rating = ({ value, count, className = '' }) => (
  <span className={`inline-flex items-center gap-1 text-sm ${className}`}>
    <Star className="w-4 h-4" />

    <span className="font-semibold text-ink">
      {value}
    </span>

    {count != null && (
      <span className="text-muted">
        ({count})
      </span>
    )}
  </span>
);

export const Location = ({ children }) => (
  <span className="inline-flex items-center gap-1 text-sm text-muted">
    <MapPin className="w-3.5 h-3.5" />
    {children}
  </span>
);

// vertical stat like "258.6K / Total Audience"
export const Stat = ({ value, label, accent }) => (
  <div className="text-center">
    <div className={`stat-num text-lg ${accent ? 'text-brand-600' : ''}`}>
      {value}
    </div>

    <div className="text-[11px] text-muted mt-0.5">
      {label}
    </div>
  </div>
);

export const SectionTitle = ({ children, action }) => (
  <div className="flex items-center justify-between mb-3">
    <h3 className="font-display font-bold text-ink">
      {children}
    </h3>

    {action}
  </div>
);