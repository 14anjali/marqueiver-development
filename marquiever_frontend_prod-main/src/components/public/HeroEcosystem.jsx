import { useRef } from 'react';
import { motion, useReducedMotion, EASE } from './motion';
import { Search, Verified, ShieldCheck, MapPin } from '../icons';

/**
 * The hero visual: what the product does, shown rather than described.
 *
 * ── Why this was rebuilt ────────────────────────────────────────────────────
 *
 * It used to be three cards carrying a named brand and a named creator: a
 * Mamaearth brief worth ₹45,000, matched to "Damyanti Verma" with 128K followers
 * and 6.4% engagement, and an escrow card holding the ₹45,000. All three were
 * asked to be removed, and the request is right for a reason worth writing down:
 * Mamaearth is a real company whose name and mark were being used to illustrate
 * someone else's product, and the creator, her audience and her engagement rate
 * were invented — on the page whose whole argument is that figures here come
 * from connected accounts rather than being typed in.
 *
 * Deleting those three left two gutted cards: a brief from nobody for no budget,
 * and a creator with no name. So the composition was rebalanced rather than
 * patched, and it now shows the thing the new headline promises — discovery.
 *
 *     Search panel (the real facets)  →  Results (what a match looks like)
 *
 * Nothing here names a company or a person, and nothing states a follower count
 * or a rate. The filter values are filter values; the rows describe category,
 * city and language, which is what the search actually returns. The one factual
 * claim on the visual — that audience data comes from connected accounts — is
 * true and enforced: a creator cannot reach their dashboard without connecting
 * one.
 *
 * The facets are the same five the Discover stage names in `content.js`, and
 * `searchCreators` really does filter on category, audience, location, language
 * and rate. If that list changes, change it in both places.
 *
 * Motion discipline: cards enter once on load in sequence, then only drift by a
 * few pixels on a long loop. The whole group tilts very slightly toward the
 * pointer, driven by a CSS variable rather than React state so pointer movement
 * costs a style write and no re-render. On touch and under reduced motion the
 * tilt and the drift are both off, and the composition stands still.
 */

const CARD_IN = {
  hidden: { opacity: 0, y: 28, scale: 0.96 },
  show: (i) => ({
    opacity: 1,
    y: 0,
    scale: 1,
    transition: { delay: 0.25 + i * 0.13, duration: 0.7, ease: EASE },
  }),
};

export function HeroEcosystem() {
  const wrap = useRef(null);
  const reduce = useReducedMotion();

  const onPointerMove = (e) => {
    if (reduce || e.pointerType === 'touch') return;
    const el = wrap.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width - 0.5;
    const py = (e.clientY - r.top) / r.height - 0.5;
    el.style.setProperty('--tilt-x', `${-py * 5}deg`);
    el.style.setProperty('--tilt-y', `${px * 5}deg`);
  };

  const onPointerLeave = () => {
    const el = wrap.current;
    if (!el) return;
    el.style.setProperty('--tilt-x', '0deg');
    el.style.setProperty('--tilt-y', '0deg');
  };

  return (
    <div
      ref={wrap}
      onPointerMove={onPointerMove}
      onPointerLeave={onPointerLeave}
      className="relative w-full max-w-[30rem] mx-auto lg:mx-0 select-none"
      style={{
        perspective: '1400px',
        transform: 'rotateX(var(--tilt-x,0deg)) rotateY(var(--tilt-y,0deg))',
        transition: 'transform .45s cubic-bezier(.22,.7,.3,1)',
        transformStyle: 'preserve-3d',
      }}
      aria-hidden="true"
    >
      {/* Connective spine. The flow between the cards is the actual message, so
          it is drawn rather than implied by proximity alone. */}
      <div
        className="absolute left-1/2 top-[14%] bottom-[14%] w-px -translate-x-1/2
                   bg-gradient-to-b from-transparent via-brand-300/50 to-transparent hidden sm:block"
      />

      <div className="space-y-3.5">
        <FloatCard i={0} drift={-6}>
          <SearchCard />
        </FloatCard>

        <FlowArrow label="matched on verified data" />

        <FloatCard i={1} drift={5} offset="sm:translate-x-6">
          <ResultsCard />
        </FloatCard>
      </div>
    </div>
  );
}

/* ─────────────────────────────── scaffolding ───────────────────────────────── */

function FloatCard({ i, drift, offset = '', children }) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      custom={i}
      variants={CARD_IN}
      initial="hidden"
      animate="show"
      className={`relative ${offset}`}
      style={{ transformStyle: 'preserve-3d' }}
    >
      <motion.div
        animate={reduce ? undefined : { y: [0, drift, 0] }}
        transition={reduce ? undefined
          : { duration: 9 + i * 2.5, repeat: Infinity, ease: 'easeInOut' }}
        className="will-change-transform"
      >
        {children}
      </motion.div>
    </motion.div>
  );
}

function FlowArrow({ label }) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      className="flex items-center justify-center gap-2 py-0.5"
      initial={reduce ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ delay: 1, duration: 0.5 }}
    >
      <span className="liquid-chip px-3 py-1 text-[10.5px] font-medium text-ink-soft whitespace-nowrap">
        {label}
      </span>
    </motion.div>
  );
}

/* ──────────────────────────────── the cards ────────────────────────────────── */

/** The facets a brand actually searches on — the same five Discover names. */
const FACETS = [
  { label: 'Category', value: 'Fitness & Lifestyle' },
  { label: 'Location', value: 'Delhi NCR' },
  { label: 'Language', value: 'Hindi' },
  { label: 'Audience', value: 'Micro' },
  { label: 'Budget', value: 'Under ₹50k' },
];

function SearchCard() {
  return (
    <div className="liquid-pane liquid-lit p-4 sm:p-5">
      <div className="flex items-center gap-2.5">
        <span className="w-9 h-9 rounded-xl2 bg-gradient-to-br from-brand-500 to-pink-500
                         flex items-center justify-center text-white shrink-0">
          <Search className="w-4 h-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-display font-bold text-[14px] text-ink leading-tight">Find creators</p>
          <p className="text-[11.5px] text-muted">Across India, in every language</p>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5 mt-4">
        {FACETS.map((f) => (
          <span
            key={f.label}
            className="rounded-full bg-lilac/80 border border-brand-100 px-2.5 py-1
                       text-[11px] text-ink-soft"
          >
            <span className="text-muted">{f.label}</span>
            <span className="mx-1 text-brand-300">·</span>
            <span className="font-medium text-ink">{f.value}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

/**
 * What the search gives back.
 *
 * No names and no follower counts — see the note at the top of this file. The
 * bars are visual weight, not a figure: they carry no number and no unit, so
 * nothing here can be read as a claim about a particular creator.
 */
const RESULTS = [
  { niche: 'Fitness & Lifestyle', city: 'Delhi', language: 'Hindi', weight: 'w-[82%]', tone: 'from-brand-400 to-brand-600' },
  { niche: 'Food & Regional', city: 'Chennai', language: 'Tamil', weight: 'w-[64%]', tone: 'from-brand-400 to-pink-500' },
  { niche: 'Beauty & Skincare', city: 'Pune', language: 'Marathi', weight: 'w-[71%]', tone: 'from-money-500 to-brand-500' },
];

function ResultsCard() {
  return (
    <div className="liquid-pane liquid-lit p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <p className="font-display font-bold text-[14px] text-ink">Creators who fit</p>
        <span className="pill-live text-[10px] shrink-0">
          <Verified className="w-3 h-3" /> Verified profiles
        </span>
      </div>

      <ul className="mt-3.5 space-y-2.5">
        {RESULTS.map((r) => (
          <li key={r.niche} className="flex items-center gap-3">
            <span className={`w-9 h-9 rounded-full shrink-0 bg-gradient-to-br ${r.tone}
                              flex items-center justify-center text-white/90`}>
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="1.7" aria-hidden="true">
                <circle cx="12" cy="9" r="3.2" /><path d="M5 20a7 7 0 0 1 14 0" />
              </svg>
            </span>

            <div className="min-w-0 flex-1">
              <p className="text-[12.5px] font-semibold text-ink truncate">{r.niche}</p>
              <p className="text-[11px] text-muted flex items-center gap-1 truncate">
                <MapPin className="w-3 h-3 shrink-0" />
                {r.city}
                <span className="text-brand-300">·</span>
                {r.language}
              </p>
            </div>

            <span className="w-16 h-1.5 rounded-full bg-brand-50 overflow-hidden shrink-0">
              <span className={`block h-full rounded-full bg-gradient-to-r ${r.tone} ${r.weight}`} />
            </span>
          </li>
        ))}
      </ul>

      <div className="flex items-center gap-1.5 mt-4 pt-3.5 border-t border-line/80 text-[11px] text-jade-700">
        <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
        <span>Audience data comes from connected accounts, not self-reported</span>
      </div>
    </div>
  );
}