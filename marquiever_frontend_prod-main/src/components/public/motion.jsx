import { useRef } from 'react';
import { motion, useReducedMotion, useScroll, useTransform, useSpring } from 'framer-motion';

/**
 * Motion primitives for the public site.
 *
 * Defined once so every section shares the same timing and easing. A landing
 * page where each section invents its own duration reads as several pages
 * stapled together, and the inconsistency is felt even when it is not noticed.
 *
 * Two rules hold everywhere:
 *
 *  - **Reveals are viewport-triggered and fire once.** Animating everything on
 *    load means the work below the fold is finished before anyone sees it, and
 *    re-animating on every scroll-back is nausea, not delight.
 *  - **`prefers-reduced-motion` is honoured by returning the finished state**,
 *    not a faster animation. Someone who asks for less motion gets none, and
 *    still gets the whole page.
 */

/** One easing curve for the entire site: quick out, soft settle. */
export const EASE = [0.22, 0.7, 0.3, 1];

export const fadeUp = {
  hidden: { opacity: 0, y: 24 },
  show: { opacity: 1, y: 0, transition: { duration: 0.55, ease: EASE } },
};

export const fadeIn = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { duration: 0.6, ease: EASE } },
};

export const scaleIn = {
  hidden: { opacity: 0, scale: 0.94 },
  show: { opacity: 1, scale: 1, transition: { duration: 0.6, ease: EASE } },
};

/**
 * Stagger container. 70ms is the useful window: below ~50ms the sequence reads
 * as one simultaneous jump, above ~120ms the last item keeps the reader waiting.
 */
export const stagger = (delay = 0, each = 0.07) => ({
  hidden: {},
  show: { transition: { staggerChildren: each, delayChildren: delay } },
});

/** Viewport config — fire once, slightly before the element is fully in view. */
export const inView = { once: true, margin: '-80px 0px -80px 0px' };

/**
 * A section that reveals its children in sequence when scrolled into view.
 * Children opt in by using `fadeUp` (or any variant with `hidden`/`show`).
 */
export function Reveal({
  as = 'div', children, className = '', delay = 0, each = 0.07, ...rest
}) {
  const reduce = useReducedMotion();
  const Tag = motion[as] ?? motion.div;

  if (reduce) {
    const Plain = as;
    return <Plain className={className} {...rest}>{children}</Plain>;
  }

  return (
    <Tag
      className={className}
      variants={stagger(delay, each)}
      initial="hidden"
      whileInView="show"
      viewport={inView}
      {...rest}
    >
      {children}
    </Tag>
  );
}

/** A single revealing item. Safe to use outside a Reveal — it self-triggers. */
export function RevealItem({
  as = 'div', children, className = '', variants = fadeUp, standalone = false, ...rest
}) {
  const reduce = useReducedMotion();
  const Tag = motion[as] ?? motion.div;

  if (reduce) {
    const Plain = as;
    return <Plain className={className} {...rest}>{children}</Plain>;
  }

  const trigger = standalone
    ? { initial: 'hidden', whileInView: 'show', viewport: inView }
    : {};

  return (
    <Tag className={className} variants={variants} {...trigger} {...rest}>
      {children}
    </Tag>
  );
}

/**
 * Scroll-linked parallax. `speed` is how far the element travels across the
 * whole scroll of its container, in pixels; negative moves against the scroll.
 *
 * Spring-smoothed because raw scroll values are jittery on trackpads and on
 * phones with high-frequency scroll events, and the jitter is very visible on a
 * slow-moving element.
 */
export function Parallax({ children, speed = 40, className = '' }) {
  const ref = useRef(null);
  const reduce = useReducedMotion();
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ['start end', 'end start'],
  });
  const raw = useTransform(scrollYProgress, [0, 1], [speed, -speed]);
  const y = useSpring(raw, { stiffness: 90, damping: 24, mass: 0.4 });

  if (reduce) return <div className={className}>{children}</div>;

  return (
    <div ref={ref} className={className}>
      <motion.div style={{ y }}>{children}</motion.div>
    </div>
  );
}

/**
 * Pointer-reactive tilt and glow for a card.
 *
 * Returns props to spread. The highlight is driven by CSS custom properties
 * rather than React state, so moving the pointer costs one style write and
 * never re-renders the tree — which is what keeps a grid of these cheap.
 * Disabled entirely under reduced motion and on touch, where there is no hover
 * and the tilt would only fight the scroll.
 */
export function useLiquidPointer({ tilt = 6 } = {}) {
  const ref = useRef(null);
  const reduce = useReducedMotion();

  if (reduce) return { ref: undefined, onPointerMove: undefined, onPointerLeave: undefined };

  const onPointerMove = (e) => {
    const el = ref.current;
    if (!el || e.pointerType === 'touch') return;
    const r = el.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width;
    const py = (e.clientY - r.top) / r.height;
    el.style.setProperty('--mx', `${px * 100}%`);
    el.style.setProperty('--my', `${py * 100}%`);
    el.style.transform =
      `perspective(1000px) rotateX(${(0.5 - py) * tilt}deg) rotateY(${(px - 0.5) * tilt}deg) translateY(-4px)`;
  };

  const onPointerLeave = () => {
    const el = ref.current;
    if (el) el.style.transform = '';
  };

  return { ref, onPointerMove, onPointerLeave };
}

export { motion, useReducedMotion };

/* ═══════════════════════════════════════════════════════════════════════════
   Redesign primitives

   Added for the home page rebuild. Everything below obeys the same two rules as
   the helpers above, plus one more that matters at this scale:

     **Only `transform` and `opacity` are animated.** Those are the two
     properties a browser can composite off the main thread. Animating `height`,
     `top`, `filter` or a gradient's colour stops forces layout or paint on every
     frame, and a landing page with four of those running at once drops frames on
     exactly the mid-range Android phones most of this audience is holding.
   ═══════════════════════════════════════════════════════════════════════════ */

/**
 * A heading that assembles itself word by word.
 *
 * Split on words, never on characters. Per-character staggers look impressive in
 * a demo and read as a ransom note in a sentence, and they destroy the text for
 * a screen reader — which is why the whole phrase is also exposed as one
 * `aria-label` here, with the animated copy hidden from assistive tech.
 */
export function WordReveal({
  text, className = '', delay = 0, each = 0.055, as = 'span',
}) {
  const reduce = useReducedMotion();
  const Tag = as;

  if (reduce) return <Tag className={className}>{text}</Tag>;

  return (
    <Tag className={className} aria-label={text}>
      {text.split(' ').map((word, i) => (
        <span
          key={`${word}-${i}`}
          // The clip lives on a wrapper so the word can rise out of nothing.
          // `inline-block` on both is what stops the mask eating the descenders.
          className="inline-block overflow-hidden align-bottom"
          aria-hidden="true"
        >
          <motion.span
            className="inline-block"
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            transition={{ duration: 0.75, ease: EASE, delay: delay + i * each }}
          >
            {word}
            {/* A trailing space inside the animated span, so words keep their
                gap without the parent needing white-space tricks. */}
            {' '}
          </motion.span>
        </span>
      ))}
    </Tag>
  );
}

/**
 * A control that leans toward the pointer.
 *
 * The movement is capped at a few pixels and eased by a spring: enough to feel
 * responsive, not enough to move the target out from under the cursor, which is
 * the failure mode of every magnetic button that overdoes it. Pointer position
 * is written to a motion value rather than React state, so a moving cursor costs
 * no renders.
 */
export function Magnetic({ children, strength = 10, className = '' }) {
  const ref = useRef(null);
  const reduce = useReducedMotion();
  const x = useSpring(0, { stiffness: 220, damping: 18, mass: 0.35 });
  const y = useSpring(0, { stiffness: 220, damping: 18, mass: 0.35 });

  if (reduce) return <span className={className}>{children}</span>;

  const onMove = (e) => {
    const el = ref.current;
    if (!el || e.pointerType === 'touch') return;
    const r = el.getBoundingClientRect();
    x.set(((e.clientX - r.left) / r.width - 0.5) * strength * 2);
    y.set(((e.clientY - r.top) / r.height - 0.5) * strength * 2);
  };

  const reset = () => { x.set(0); y.set(0); };

  return (
    <motion.span
      ref={ref}
      onPointerMove={onMove}
      onPointerLeave={reset}
      // Reset on blur too: a keyboard user tabbing away from a control that was
      // last hovered would otherwise leave it parked off-centre.
      onBlur={reset}
      style={{ x, y }}
      className={`inline-block ${className}`}
    >
      {children}
    </motion.span>
  );
}

/**
 * A rail that fills as its section scrolls past.
 *
 * `scaleY` on a composited layer rather than an animated `height`, because
 * height is layout and this runs for the length of a ten-item timeline. The
 * origin is pinned to the top so it grows downward.
 *
 * Returns the raw progress too, so a section can drive other things from the
 * same scroll — the stage markers light up off this rather than each running
 * its own observer.
 */
export function useSectionProgress(ref, offset = ['start 65%', 'end 75%']) {
  const reduce = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: ref, offset });
  const smooth = useSpring(scrollYProgress, { stiffness: 120, damping: 30, mass: 0.5 });
  return reduce ? null : smooth;
}

/**
 * The ambient colour field behind a section.
 *
 * Two large, heavily blurred radial gradients on a slow, offset loop. Blur is
 * what turns them from shapes into light, and the drift is 18–26s so it reads as
 * depth rather than as something happening.
 *
 * `pointer-events-none` and `aria-hidden` throughout: this is atmosphere and
 * must never intercept a click or be announced. The wrapper clips, so a glow can
 * sit outside the section's box without ever producing a horizontal scrollbar —
 * the single most common way a decorative element breaks a page on a phone.
 */
export function AmbientGlow({ tone = 'brand', className = '' }) {
  const tones = {
    brand: ['rgba(167,139,250,.42)', 'rgba(236,72,153,.32)'],
    ink: ['rgba(168,85,247,.38)', 'rgba(236,72,153,.24)'],
    money: ['rgba(245,166,35,.28)', 'rgba(167,139,250,.34)'],
  };
  const [a, b] = tones[tone] ?? tones.brand;

  return (
    <div
      className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`}
      aria-hidden="true"
    >
      <div
        className="absolute -top-40 -left-32 w-[42rem] h-[42rem] rounded-full animate-liquid"
        style={{ background: `radial-gradient(circle, ${a} 0%, transparent 65%)`, filter: 'blur(70px)' }}
      />
      <div
        className="absolute -bottom-52 -right-40 w-[38rem] h-[38rem] rounded-full animate-liquid-slow"
        style={{ background: `radial-gradient(circle, ${b} 0%, transparent 65%)`, filter: 'blur(80px)' }}
      />
    </div>
  );
}