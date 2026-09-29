import { useEffect, useId, useRef, useState } from 'react';
import { motion, useInView } from 'framer-motion';
import { Platform } from '../icons';
import { usePrefersReducedMotion } from '../../lib/motion';
import { compact, fullNumber } from './social-metrics';
import { glowWash, headerWash } from './platform-theme';

/**
 * The shared visual parts of the analytics page.
 *
 * Everything here is drawn by hand rather than pulled from the chart library.
 * That is a deliberate cost: a page with a dozen `ResponsiveContainer`s each
 * attaches its own resize observer and the whole thing judders when the window
 * moves, and library defaults are also exactly what makes an analytics page
 * look like every other analytics page. The one place Recharts is still used
 * is the large interactive chart, where the axes, the tooltip and the hit
 * testing are worth it.
 */

/* ───────────────────────────── section shell ────────────────────────────── */

/**
 * A platform's section: gradient header, mark, counters, then its own content.
 *
 * The header is the only place a platform's full-saturation gradient appears.
 * Repeating it down the section would leave three loud bands fighting each
 * other; used once at the top of each, it reads as a chapter opening.
 */
export function SectionShell({
  theme, subtitle, counters, children, actions,
  /*
    The platform's own picture, when the API returned one. Never a stock
    avatar and never a generated one: a placeholder face beside a real
    follower count reads as the creator's account, and it is not.
  */
  avatar,
  /** The Page's cover photo, used as a header backdrop where one exists. */
  cover,
  /** Bio / about text, shown under the name. */
  blurb,
  /** Small factual chips — account type, category, website. */
  meta,
}) {
  const reduced = usePrefersReducedMotion();

  return (
    <motion.section
      className="rounded-xl3 border border-line bg-white shadow-card overflow-hidden"
      initial={reduced ? false : { opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-80px 0px -80px 0px' }}
      transition={reduced ? { duration: 0 } : { duration: 0.5, ease: [0.2, 0.7, 0.3, 1] }}
    >
      <header className="relative overflow-hidden px-4 sm:px-5 py-4">
        {/*
          A real cover photo replaces the gradient rather than sitting on top
          of it, and it is heavily dimmed: it is a backdrop for the Page's
          name, not a picture to look at, and text has to stay readable over
          whatever the creator happened to upload.
        */}
        {cover ? (
          <>
            <div
              className="absolute inset-0 bg-center bg-cover"
              style={{ backgroundImage: `url(${cover})` }}
              aria-hidden="true"
            />
            <div className="absolute inset-0 bg-white/82 backdrop-blur-[2px]" aria-hidden="true" />
          </>
        ) : (
          <div
            className="absolute inset-0 opacity-[0.07]"
            style={{ background: headerWash(theme) }}
            aria-hidden="true"
          />
        )}
        <div
          className="pointer-events-none absolute -top-16 -left-10 w-56 h-56 rounded-full"
          style={{ background: glowWash(theme), filter: 'blur(44px)' }}
          aria-hidden="true"
        />

        <div className="relative flex flex-wrap items-center gap-3">
          <PlatformAvatar theme={theme} src={avatar} />

          <div className="min-w-0 flex-1">
            <h2 className="font-display font-extrabold text-ink text-lg leading-tight">
              {theme.label} analytics
            </h2>
            {subtitle && <p className="text-[11px] text-muted mt-0.5 truncate">{subtitle}</p>}
          </div>

          {actions}
        </div>

        {blurb && (
          <p className="relative text-[12.5px] text-ink-soft mt-2.5 leading-relaxed max-w-2xl">
            {blurb}
          </p>
        )}

        {meta?.length > 0 && (
          <div className="relative flex flex-wrap gap-1.5 mt-2.5">
            {meta}
          </div>
        )}

        {counters?.length > 0 && (
          <div className="relative grid grid-cols-2 sm:grid-cols-4 gap-2 mt-4">
            {counters.map((c) => <Counter key={c.label} {...c} theme={theme} />)}
          </div>
        )}
      </header>

      <div className="p-4 sm:p-5 space-y-4 bg-bg/40">{children}</div>
    </motion.section>
  );
}

/**
 * The account's real picture, with the platform mark behind it.
 *
 * The mark is not a fallback that appears only on failure — it is always the
 * layer underneath, so a picture that fails to load (Meta's CDN URLs expire,
 * routinely) reveals the platform rather than a broken-image glyph. A creator
 * whose account has no picture gets the mark, which is true, rather than a
 * stand-in face, which is not.
 */
export function PlatformAvatar({ theme, src, size = 'w-11 h-11', mark = 'w-6 h-6' }) {
  return (
    <span
      className={`${size} rounded-xl2 grid place-items-center shrink-0 shadow-raised
                  relative overflow-hidden`}
      style={{ background: headerWash(theme) }}
    >
      <Platform name={theme.id} className={mark} />
      {src && (
        <img
          src={src}
          alt=""
          loading="lazy"
          className="absolute inset-0 w-full h-full object-cover"
          onError={(e) => { e.currentTarget.style.display = 'none'; }}
        />
      )}
    </span>
  );
}

/** One figure in a section header's counter strip. */
function Counter({ label, value, sub, theme }) {
  return (
    <div className="rounded-xl2 bg-white/80 border border-white/70 backdrop-blur-sm px-3 py-2.5
                    shadow-flat transition-transform duration-300 hover:-translate-y-0.5">
      <p className="text-[11px] text-muted truncate">{label}</p>
      <p className="stat-num text-lg mt-0.5" style={{ color: theme?.stroke }}>
        <CountUp value={value} />
      </p>
      {sub && <p className="text-[10px] text-muted mt-0.5 truncate">{sub}</p>}
    </div>
  );
}

/* ──────────────────────────── number counter ────────────────────────────── */

/**
 * A figure that counts up when it first appears.
 *
 * `AnimatedNumber` in `components/feedback` animates on mount, which is the
 * wrong moment here — a section four screens down would finish counting long
 * before anyone scrolled to it. This one starts when it comes into view.
 *
 * It is a plain string under reduced motion, not a fast count: a number
 * rolling is exactly the kind of movement that preference is asking to be
 * spared.
 */
export function CountUp({ value, format = fullNumber, className = '', duration = 1100 }) {
  const reduced = usePrefersReducedMotion();
  const ref = useRef(null);
  const inView = useInView(ref, { once: true, margin: '-40px' });
  const [shown, setShown] = useState(null);

  const valid = typeof value === 'number' && Number.isFinite(value);

  useEffect(() => {
    if (!valid || reduced || !inView) return undefined;

    let raf;
    const started = performance.now();
    const tick = (now) => {
      const t = Math.min(1, (now - started) / duration);
      // Eased out, so it decelerates into the real figure instead of stopping dead.
      const eased = 1 - (1 - t) ** 3;
      setShown(Math.round(value * eased));
      if (t < 1) raf = requestAnimationFrame(tick);
      else setShown(value);   // always land exactly on the real number
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [valid, reduced, inView, value, duration]);

  if (!valid) return <span ref={ref} className={className}>—</span>;

  /*
    Reduced motion gets the figure, not a faster count. A number rolling is
    exactly the kind of movement that preference is asking to be spared — and
    the value, not the animation, is the content.

    Before it has counted, the full number is rendered rather than a zero, so
    the column width does not jump and a screen reader that reaches it early
    reads the true figure.
  */
  const n = reduced || shown === null || !inView ? value : shown;
  return <span ref={ref} className={`tnum ${className}`}>{format(n)}</span>;
}

/* ────────────────────────────── mini charts ─────────────────────────────── */

/**
 * Several platforms' trends in one small frame.
 *
 * ── On the normalisation ────────────────────────────────────────────────────
 *
 * Each series is scaled to its own range, so a channel with 31,000 followers
 * and one with 184,000 both fill the frame. That is a comparison of *shape*,
 * not of size, and it is only defensible because this has no axis: a sparkline
 * without an axis makes no magnitude claim, which is the whole convention.
 * Scaling them to a shared maximum instead would draw the smaller platform as
 * a flat line along the floor and say nothing at all about it.
 *
 * Magnitude is carried by the figure printed above, which is real and
 * unscaled.
 */
export function MultiMiniArea({ series, height = 56, className = '' }) {
  const reduced = usePrefersReducedMotion();
  const gid = useId();

  /*
    `id` names this series' fill gradient and is interpolated into an SVG
    `url(#…)` reference, so anything that is not id-safe silently breaks the
    fill rather than erroring: the reference fails to resolve, SVG falls back to
    black, and the sparkline renders as a solid rectangle. A caller passing a
    human caption as the id — which is an easy thing to do, and was done — got
    exactly that.

    Slugged here rather than only at the call sites, because a shared component
    that turns black on a plausible input is a trap. `idx` keeps two series that
    slug to the same string apart.
  */
  const drawable = (series ?? [])
    .map((s, idx) => ({
      ...s,
      gradId: `${String(s.id ?? idx).replace(/[^a-zA-Z0-9_-]/g, '-')}-${idx}`,
      values: (s.values ?? []).filter((v) => typeof v === 'number' && Number.isFinite(v)),
    }))
    .filter((s) => s.values.length >= 2);

  if (!drawable.length) {
    return (
      <div className={`grid place-items-center text-[11px] text-muted ${className}`} style={{ height }}>
        Not enough history yet
      </div>
    );
  }

  const W = 300;
  const H = height;

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className={`w-full ${className}`}
      style={{ height }}
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        {drawable.map((s) => (
          <linearGradient key={s.gradId} id={`mini-${gid}-${s.gradId}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={s.stroke} stopOpacity="0.26" />
            <stop offset="100%" stopColor={s.stroke} stopOpacity="0" />
          </linearGradient>
        ))}
      </defs>

      {drawable.map((s, si) => {
        const min = Math.min(...s.values);
        const max = Math.max(...s.values);
        const span = max - min || 1;
        const step = W / (s.values.length - 1);
        const y = (v) => H - ((v - min) / span) * (H - 8) - 4;

        const line = s.values
          .map((v, i) => `${i === 0 ? 'M' : 'L'}${(i * step).toFixed(1)},${y(v).toFixed(1)}`)
          .join(' ');

        return (
          <g key={s.gradId}>
            <path d={`${line} L${W},${H} L0,${H} Z`} fill={`url(#mini-${gid}-${s.gradId})`} />
            <path
              d={line}
              fill="none"
              stroke={s.stroke}
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              {...(reduced ? {} : {
                pathLength: 1,
                strokeDasharray: 1,
                strokeDashoffset: 1,
                style: { animation: `mq-spark-draw 1000ms ${160 + si * 120}ms ease-out forwards` },
              })}
            />
          </g>
        );
      })}
    </svg>
  );
}

/* ─────────────────────────── circular indicator ─────────────────────────── */

/**
 * A ring showing one platform's share of the combined audience.
 *
 * A real derivation — this platform's followers over the sum of all connected
 * platforms' followers — rather than a progress bar against an invented
 * target. The reference design puts a demographics donut in this slot, but
 * nothing Marqueiver connects to returns demographics, so this is the honest
 * thing that fits the same shape.
 */
export function ShareRing({ pct, theme, stroke, label, value, size = 92, children }) {
  const reduced = usePrefersReducedMotion();
  const safe = typeof pct === 'number' && Number.isFinite(pct) ? Math.max(0, Math.min(100, pct)) : null;

  /*
    `stroke` and `children` were added so the creator dashboard's profile-health
    meter could be this component rather than a second ring drawn by hand. A
    ring is twenty lines of SVG arithmetic and a dash-offset animation, and two
    copies of that is how one of them ends up not honouring reduced motion.

    Only the text block differs between the two uses — audience share prints a
    follower count, profile health prints a checklist summary — so that block is
    what `children` replaces. Both parameters are optional and every existing
    caller passes neither, so the platform sections render exactly as before.
  */
  const colour = stroke ?? theme?.stroke ?? '#7C3AED';

  const R = (size - 10) / 2;
  const C = 2 * Math.PI * R;

  return (
    <div className="flex items-center gap-3">
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
          <circle cx={size / 2} cy={size / 2} r={R} fill="none" stroke="#E8E4F0" strokeWidth="7" />
          {safe !== null && (
            <motion.circle
              cx={size / 2} cy={size / 2} r={R}
              fill="none"
              stroke={colour}
              strokeWidth="7"
              strokeLinecap="round"
              strokeDasharray={C}
              initial={reduced ? false : { strokeDashoffset: C }}
              whileInView={{ strokeDashoffset: C - (C * safe) / 100 }}
              viewport={{ once: true }}
              transition={reduced ? { duration: 0 } : { duration: 1, ease: [0.2, 0.7, 0.3, 1] }}
            />
          )}
        </svg>
        <span className="absolute inset-0 grid place-items-center">
          <span className="stat-num text-sm" style={{ color: colour }}>
            {safe === null ? '—' : `${Math.round(safe)}%`}
          </span>
        </span>
      </div>

      {children ?? (
        <div className="min-w-0">
          <p className="text-xs text-muted truncate">{label}</p>
          <p className="stat-num text-lg mt-0.5">{compact(value)}</p>
        </div>
      )}
    </div>
  );
}

/* ───────────────────────────── layered backdrop ─────────────────────────── */

/**
 * The soft field the page sits on.
 *
 * Two very low-opacity blooms, fixed behind the content. Anything stronger and
 * every card on top of it has to fight for contrast, which is how "premium"
 * turns into "hard to read".
 */
export function AnalyticsBackdrop() {
  return (
    <div className="pointer-events-none fixed inset-0 -z-10 overflow-hidden" aria-hidden="true">
      <div
        className="absolute -top-40 -left-32 w-[46rem] h-[46rem] rounded-full opacity-[0.30]"
        style={{
          background: 'radial-gradient(circle, rgba(167,139,250,.38) 0%, transparent 65%)',
          filter: 'blur(72px)',
        }}
      />
      <div
        className="absolute top-1/3 -right-40 w-[38rem] h-[38rem] rounded-full opacity-[0.22]"
        style={{
          background: 'radial-gradient(circle, rgba(236,72,153,.32) 0%, transparent 65%)',
          filter: 'blur(80px)',
        }}
      />
    </div>
  );
}