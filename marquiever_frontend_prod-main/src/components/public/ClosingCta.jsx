import { Link } from 'react-router-dom';
import { Reveal, RevealItem, fadeUp, scaleIn, Magnetic, motion, useReducedMotion, EASE } from './motion';

/**
 * The closing call to action, shared by the home page and all four role pages.
 *
 * It previously lived inside HomePage and was imported from there by
 * RolePages — a page importing from another page, which is why replacing the
 * home page broke four unrelated routes. It belongs here: one component, one
 * copy of the closing claim, and no page depends on another page's internals.
 */
/**
 * `actions` and `note` are additive and defaulted, so every existing caller
 * renders exactly what it rendered before.
 *
 * They exist for the role pages. Offering a creator "Start hiring creators" as
 * the first and larger of two buttons, at the foot of a page written entirely
 * for creators, asks them to identify as the other audience at the last moment
 * — which is a strange thing for a page to do after spending its whole length
 * addressing them.
 */
const BOTH_AUDIENCES = [
  { to: '/signup?role=brand', label: 'Start hiring creators', tone: 'solid' },
  { to: '/signup?role=creator', label: 'Join as a creator', tone: 'ghost' },
];

/* ═══════════════════════════════ the faces variant ══════════════════════════ */

/**
 * `faces` renders the brief's reference composition for this section: a large
 * light rounded container with the call to action centred inside it and creator
 * portraits floating around the edges.
 *
 * It is a **prop, not a rewrite**. Five pages render this component and only
 * /for-creators asks for the portraits; a component with one appearance would
 * mean either five pages change at once or a second closing-CTA component that
 * drifts from this one.
 *
 * ── What the portraits are, and are not ─────────────────────────────────────
 *
 * They are decoration: `alt=""`, `aria-hidden`, no names, no captions, no
 * figures, and no sentence anywhere near them claiming these are creators on
 * Marqueiver. The images are the library in `public/images/` (they ship as the
 * 928×1152 originals; the derivatives used here are 480×600 at ~40 KB each, so
 * the section costs ~0.5 MB rather than ~25 MB). A portrait with a name under
 * it would be a testimonial, and there are no testimonials to show — so there
 * are no names.
 *
 * Positions are a table rather than hand-placed classes: the left column is the
 * source of truth and the right side is its mirror, which is why adding or
 * moving one card cannot leave the two sides unbalanced.
 */
const FACE_SLOTS = [
  { src: 'c1',  x: 2,  y: 14, w: 8.5, r: -7 },
  { src: 'c9',  x: 11, y: 4,  w: 6.5, r: 5 },
  { src: 'c4',  x: 11, y: 35, w: 9,   r: -3 },
  { src: 'c18', x: 2,  y: 58, w: 7.5, r: 6 },
  { src: 'c14', x: 14, y: 72, w: 7,   r: -6 },
  { src: 'c3',  x: 25, y: 11, w: 5.5, r: 8 },
  { src: 'c8',  x: 31, y: 79, w: 5,   r: -9 },
];

const FACE_SLOTS_MIRROR = [
  { src: 'c15', x: 2,  y: 16, w: 8.5, r: 6 },
  { src: 'c2',  x: 11, y: 5,  w: 6.5, r: -5 },
  { src: 'c10', x: 13, y: 38, w: 9,   r: 4 },
  { src: 'c19', x: 2,  y: 60, w: 7.5, r: -6 },
  { src: 'c12', x: 14, y: 70, w: 7,   r: 5 },
  { src: 'c6',  x: 25, y: 13, w: 5.5, r: -8 },
  { src: 'c17', x: 31, y: 77, w: 5,   r: 7 },
];

/** The phone's version: one overlapping row, because six floating cards at
    390px is a collage with no room left for the words it surrounds. */
const FACE_STRIP = ['c1', 'c9', 'c15', 'c10', 'c3'];

function FaceCard({ slot, side, index, reduce }) {
  const edge = side === 'left' ? { left: `${slot.x}%` } : { right: `${slot.x}%` };

  return (
    <motion.span
      className="absolute rounded-xl2 overflow-hidden shadow-raised ring-1 ring-white/70"
      style={{ ...edge, top: `${slot.y}%`, width: `${slot.w}rem` }}
      initial={reduce ? false : { opacity: 0, y: 18, scale: 0.92 }}
      whileInView={{ opacity: 1, y: 0, scale: 1, rotate: slot.r }}
      viewport={{ once: true, margin: '-80px' }}
      transition={reduce
        ? { duration: 0 }
        : { duration: 0.6, ease: EASE, delay: 0.1 + index * 0.07 }}
    >
      <img
       src={`/images/${slot.src}.png`}
        alt=""
        aria-hidden="true"
        loading="lazy"
        decoding="async"
        width="480"
        height="600"
        className="block w-full aspect-[4/5] object-cover"
      />
    </motion.span>
  );
}

function FaceField({ reduce }) {
  return (
    <>
      {/* Hidden rather than unrendered: these are decorative, so they cost
          nothing in the accessibility tree, and `display:none` keeps the
          browser from fetching them on the widths that do not show them. */}
      <div className="hidden lg:block absolute inset-0 pointer-events-none" aria-hidden="true">
        {FACE_SLOTS.map((slot, i) => (
          <FaceCard key={`l${slot.src}`} slot={slot} side="left" index={i} reduce={reduce} />
        ))}
        {FACE_SLOTS_MIRROR.map((slot, i) => (
          <FaceCard key={`r${slot.src}`} slot={slot} side="right" index={i} reduce={reduce} />
        ))}

        {/* The wash that makes the middle readable. Without it the words sit on
            whatever happens to be behind them, which changes with every image. */}
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(44% 48% at 50% 50%, rgba(250,249,253,.97) 28%, rgba(250,249,253,.80) 56%, rgba(250,249,253,0) 100%)',
          }}
        />
      </div>
    </>
  );
}

function FaceStrip({ reduce }) {
  return (
    <motion.span
      className="lg:hidden flex justify-center -space-x-3 mb-7"
      aria-hidden="true"
      initial={reduce ? false : { opacity: 0, y: 10 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-60px' }}
      transition={reduce ? { duration: 0 } : { duration: 0.5, ease: EASE }}
    >
      {FACE_STRIP.map((src) => (
        <img
          key={src}
          src={`/images/creators/${src}.jpg`}
          alt=""
          aria-hidden="true"
          loading="lazy"
          decoding="async"
          width="480"
          height="600"
          className="w-12 h-12 rounded-full object-cover ring-2 ring-white shadow-card"
        />
      ))}
    </motion.span>
  );
}

/* ═══════════════════════════════════ the section ════════════════════════════ */

export default function ClosingCta({
  title = 'Start your first collaboration',
  body = 'Creating a profile and browsing is free. Charges apply on campaign payouts, and the exact fee is shown on the deal before either side commits.',
  actions = BOTH_AUDIENCES,
  note = 'Google, email or WhatsApp — one verified method is all it takes.',
  faces = false,
}) {
  const reduce = useReducedMotion();

  const shell = faces
    ? 'liquid-lit rounded-xl3 border border-line bg-bg px-7 py-16 sm:px-14 sm:py-20 lg:py-24 text-center relative overflow-hidden lg:min-h-[40rem] lg:flex lg:items-center'
    : 'liquid-stage liquid-stage--ink liquid-lit liquid-lit-ink rounded-xl3 px-7 py-16 sm:px-14 sm:py-20 text-center relative overflow-hidden';

  return (
    <section className="pb-24 md:pb-32 bg-white">
      <div className="container-wide">
        <Reveal className={shell}>
          {faces
            ? <FaceField reduce={reduce} />
            : <div className="liquid-sheen opacity-25" />}

          <div className="relative z-10 max-w-2xl mx-auto">
            {faces && <FaceStrip reduce={reduce} />}

            <RevealItem variants={fadeUp}>
              <h2 className={faces ? 'display-section text-ink' : 'display-section !text-white'}>
                {title}
              </h2>
            </RevealItem>

            <RevealItem variants={fadeUp}>
              <p className={`text-lg mt-5 leading-relaxed ${faces ? 'text-ink-soft' : 'text-white/65'}`}>
                {body}
              </p>
            </RevealItem>

            <RevealItem
              variants={faces && !reduce ? scaleIn : fadeUp}
              className="flex flex-col sm:flex-row gap-3 justify-center mt-9"
            >
              {actions.map((a) => {
                const link = (
                  <Link
                    key={a.to + a.label}
                    to={a.to}
                    className={a.tone === 'ghost'
                      ? `btn-liquid-ghost ${faces ? '' : 'btn-liquid-ghost-ink'}`
                      : 'btn-liquid'}
                  >
                    {a.label}
                  </Link>
                );
                // The magnetic pull is worth it on the one button this
                // composition is built around; on a two-button row it reads as
                // the buttons fighting each other.
                return faces && actions.length === 1
                  ? <Magnetic key={a.to + a.label} strength={6}>{link}</Magnetic>
                  : link;
              })}
            </RevealItem>

            {note && (
              <RevealItem variants={fadeUp}>
                <p className={`text-xs mt-6 ${faces ? 'text-muted' : 'text-white/40'}`}>{note}</p>
              </RevealItem>
            )}
          </div>
        </Reveal>
      </div>
    </section>
  );
}

export { ClosingCta };