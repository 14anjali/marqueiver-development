import { Verified, Star, MapPin } from './icons';

// Marqueiver logo — image only, no wordmark or tagline.
export function Logo({ className = '' }) {
  return (
    <div className={`flex items-center ${className}`}>
      <img
        src="/MQ-logo.png"
        alt="Marqueiver"
        className="w-40 h-24 shrink-0 object-contain"
      />
    </div>
  );
}
export function FooterLogo({ className = '' }) {
  return (
    <img
      src="/MQ-logo-white.png"
      alt="Marqueiver"
      className={`w-auto h-24 object-contain ${className}`}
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