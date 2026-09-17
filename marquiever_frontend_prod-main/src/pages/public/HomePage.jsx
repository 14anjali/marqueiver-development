import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import * as Icons from '../../components/icons';
import { PublicLayout } from '../../components/public/PublicChrome';
import { HeroEcosystem } from '../../components/public/HeroEcosystem';
import ClosingCta from '../../components/public/ClosingCta';
import {
  Reveal, RevealItem, Parallax, AmbientGlow, WordReveal, Magnetic, useSectionProgress,
  fadeUp, scaleIn, useLiquidPointer, motion, useReducedMotion, EASE,
} from '../../components/public/motion';
import {
  LIFECYCLE, PILLARS, INTELLIGENCE, CREATOR_STEPS, BRAND_STEPS, FEATURES,
} from './content';

/**
 * The Marqueiver landing page.
 *
 * The copy is not written here — it comes from `content.js`, which mirrors the
 * real rules in `dealStateMachine.js` and `messaging.policy.js`. That is
 * deliberate: a marketing page that describes a product the code does not
 * implement is worse than a plain one, and this way a backend rule change has a
 * single place to propagate.
 *
 * ── How the page is built ───────────────────────────────────────────────────
 *
 * Seven sections, and the rule is that **no two adjacent sections share a
 * layout**. A landing page assembled from one card grid repeated six times is
 * the most common way a premium brief produces an ordinary page: every section
 * is individually fine, and the whole is forgettable, because after the second
 * grid the reader stops looking and starts skimming.
 *
 *   hero          light · floating panels beside the headline
 *   pillars       dark  · a sticky index against scrolling panels
 *   flow          light · a centre-spine timeline that fills as you scroll
 *   intelligence  white · alternating editorial rows, no boxes
 *   audiences     wash  · two tall split panels
 *   platform      dark  · an asymmetric bento grid
 *   trust         white · three columns under a rule that draws itself
 *
 * Light and dark alternate so the page has a pulse, and every section paints its
 * own background edge to edge — there is no stretch of page that belongs to
 * nothing, which is where empty seams and black gaps come from.
 *
 * ── The motion budget ───────────────────────────────────────────────────────
 *
 * Only `transform` and `opacity` are animated anywhere on this page. Those are
 * the two properties the compositor can handle without the main thread, so the
 * ambient glows, the timeline fill and every reveal run off them. Nothing
 * animates `height`, `filter` or a gradient's stops — the blur on the glows is
 * set once and after that only the layer moves.
 *
 * Scroll-linked work is shared rather than repeated: the flow timeline runs one
 * `useScroll` for the whole section instead of an observer per stage. Reveals
 * fire once. Every piece of it collapses to its finished state under
 * `prefers-reduced-motion`.
 */

export default function HomePage() {
  return (
    <PublicLayout>
      <Hero />
      <Pillars />
      <Flow />
      <Intelligence />
      <Audiences />
      <Platform />
      <Trust />
      <ClosingCta />
    </PublicLayout>
  );
}

/* ═══════════════════════════════════════ hero ═══════════════════════════════ */

function Hero() {
  const reduce = useReducedMotion();

  return (
    <section className="liquid-stage relative overflow-hidden pt-10 pb-20 md:pt-16 md:pb-28 -mt-[4.5rem]">
      <AmbientGlow tone="brand" />

      {/* A third, slower field behind the other two. Three layers drifting at
          different rates is what stops a background reading as a flat gradient. */}
      <div
        className="pointer-events-none absolute left-[38%] -bottom-64 w-[40rem] h-[40rem] rounded-full
                   animate-liquid-slow"
        style={{
          background: 'radial-gradient(circle, rgba(245,166,35,.20) 0%, transparent 62%)',
          filter: 'blur(90px)',
        }}
        aria-hidden="true"
      />

      <div className="container-wide relative z-10 pt-[4.5rem]">
        <div className="grid lg:grid-cols-[1.02fr_0.98fr] gap-12 lg:gap-10 items-center">
          <div>
            <motion.div
              initial={reduce ? false : { opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, ease: EASE }}
            >
              {/* The pulsing dot that used to sit here read "live" — right for a
                  badge about activity, wrong for a positioning line, where a
                  blinking indicator looks like a status light for something. */}
              <span className="liquid-chip inline-flex items-center gap-2 px-3.5 py-1.5
                               text-[11px] font-semibold uppercase tracking-[0.11em] text-ink-soft">
                <Icons.ShieldCheck className="w-3.5 h-3.5 text-brand-600 shrink-0" />
                India&rsquo;s secure creator&ndash;brand marketplace
              </span>
            </motion.div>

            <h1 className="display-hero text-ink mt-6">
              <WordReveal text="Where brands find creators." delay={0.12} />
              <span className="block text-flow">
                <WordReveal text="And creators get discovered." delay={0.34} />
              </span>
            </h1>

            <motion.p
              className="text-lg text-ink-soft mt-6 max-w-xl leading-relaxed"
              initial={reduce ? false : { opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, ease: EASE, delay: 0.62 }}
            >
              Discover the right creators for your brand — from niche and micro creators to
              regional and vernacular voices across India. Find, connect and collaborate, all in
              one place.
            </motion.p>

            <motion.div
              className="flex flex-col sm:flex-row gap-3 mt-9"
              initial={reduce ? false : { opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, ease: EASE, delay: 0.72 }}
            >
              {/* The document writes the primary action as "Find creators →".
                  That arrow is the button's own chevron, not a character in the
                  label — typing both is how a control ends up with two arrows. */}
              <Magnetic strength={7}>
                <Link to="/signup?role=brand" className="btn-liquid w-full sm:w-auto">
                  Find creators
                  <Icons.ChevRight className="w-4 h-4" />
                </Link>
              </Magnetic>
              <Magnetic strength={5}>
                <Link to="/signup?role=creator" className="btn-liquid-ghost w-full sm:w-auto">
                  Join as a creator
                </Link>
              </Magnetic>
            </motion.div>

            <motion.p
              className="text-xs text-muted mt-5"
              initial={reduce ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.5, delay: 0.86 }}
            >
              Sign up with Google, email or WhatsApp — one is enough.
            </motion.p>
          </div>

          <div className="lg:pl-4">
            <HeroEcosystem />
          </div>
        </div>
      </div>
    </section>
  );
}

/* ═════════════════════════════════════ pillars ══════════════════════════════ */

/**
 * The five pillars, as a sticky index against scrolling panels.
 *
 * This slot used to hold the platform figures — creators, campaigns, paid out,
 * commission — read from `GET /api/platform/stats`. They were real counts, which
 * is what made them honest and also what made them unusable: on a marketplace
 * this young the band rendered "4 · 0 · ₹0 · 12.5%" directly beneath a headline
 * about finding creators. The fix is not a better number; it is not making that
 * argument in the first screen at all. The endpoint stays where it is — the auth
 * aside still reads it, and a dashboard is the right home for a count.
 *
 * Deliberately **not** five cards in a row. Five equal boxes is the layout that
 * says "feature list", and these are meant to read as a sequence — the left rail
 * keeps your position visible while the panels move, which is the only reason to
 * spend a full screen on five short lines.
 *
 * The active pillar comes from framer-motion's `onViewportEnter` rather than an
 * `IntersectionObserver` per panel, so the section holds one integer of state.
 */
function Pillars() {
  const [active, setActive] = useState(0);
  const reduce = useReducedMotion();

  return (
    <section className="liquid-stage liquid-stage--ink relative overflow-hidden text-white">
      <AmbientGlow tone="ink" />

      <div className="container-wide relative z-10 py-20 md:py-28">
        <div className="grid lg:grid-cols-[0.82fr_1.18fr] gap-10 lg:gap-16 items-start">
          {/* ── the index, pinned ── */}
          <div className="lg:sticky lg:top-28">
            <Reveal>
              <RevealItem variants={fadeUp}>
                <p className="eyebrow !text-brand-300">The Marqueiver advantage</p>
              </RevealItem>
              <RevealItem variants={fadeUp}>
                <h2 className="display-section mt-3 !text-white">
                  Everything you need to build better creator partnerships.
                </h2>
              </RevealItem>
            </Reveal>

            {/* The numeral is the one thing on the page that changes while you
                scroll rather than on arrival, which is what makes the rail feel
                attached to the panels instead of parked beside them. */}
            <div className="hidden lg:flex items-end gap-5 mt-12">
              <div className="relative h-24 w-[5.5rem] shrink-0" aria-hidden="true">
                {PILLARS.map((p, i) => (
                  <motion.span
                    key={p.n}
                    className="absolute inset-0 font-display font-extrabold text-[5rem] leading-none
                               bg-gradient-to-br from-brand-300 via-pink-500 to-money-300
                               bg-clip-text text-transparent tnum select-none"
                    initial={false}
                    animate={reduce
                      ? { opacity: i === active ? 1 : 0 }
                      : { opacity: i === active ? 1 : 0, y: i === active ? 0 : 12 }}
                    transition={{ duration: 0.35, ease: EASE }}
                  >
                    {p.n}
                  </motion.span>
                ))}
              </div>

              <ol className="space-y-1.5 pb-2">
                {PILLARS.map((p, i) => (
                  <li key={p.title}>
                    <span
                      className={`text-sm font-medium transition-colors duration-300 ${
                        i === active ? 'text-white' : 'text-white/35'}`}
                    >
                      {p.title}
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          </div>

          {/* ── the panels ── */}
          <ol className="space-y-4 lg:space-y-5">
            {PILLARS.map((pillar, i) => (
              <motion.li
                key={pillar.title}
                initial={reduce ? false : { opacity: 0, y: 30 }}
                whileInView={{ opacity: 1, y: 0 }}
                // Two different thresholds on purpose: the panel appears as soon
                // as its edge is in view, but only claims the rail once it is
                // well inside the screen, so "which one is active" is never
                // ambiguous between two neighbours.
                viewport={{ once: true, margin: '-60px 0px -60px 0px' }}
                transition={{ duration: 0.6, ease: EASE }}
                onViewportEnter={() => setActive(i)}
              >
                <PillarPanel pillar={pillar} Icon={Icons[pillar.icon]} isActive={i === active} />
              </motion.li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}

function PillarPanel({ pillar, Icon, isActive }) {
  const { ref, onPointerMove, onPointerLeave } = useLiquidPointer({ tilt: 3 });

  return (
    <div
      ref={ref}
      onPointerMove={onPointerMove}
      onPointerLeave={onPointerLeave}
      className={`liquid-pane-ink relative overflow-hidden p-6 sm:p-8
                  ${isActive ? '!border-white/25' : ''}`}
      style={{ transition: 'transform .4s cubic-bezier(.22,.7,.3,1), border-color .5s' }}
    >
      {/* The active panel lights its own left edge — one moving accent rather
          than five competing ones. */}
      <span
        className={`absolute left-0 top-0 bottom-0 w-[3px] origin-top
                    bg-gradient-to-b from-brand-300 via-pink-500 to-money-300
                    transition-transform duration-500 ${isActive ? 'scale-y-100' : 'scale-y-0'}`}
        aria-hidden="true"
      />

      <div className="flex items-start gap-4 sm:gap-5">
        <span
          className={`inline-flex w-12 h-12 rounded-xl2 shrink-0 items-center justify-center
                      transition-colors duration-500
                      ${isActive ? 'bg-white/15 text-white' : 'bg-white/[0.06] text-white/55'}`}
        >
          {Icon && <Icon className="w-5 h-5" />}
        </span>

        <div className="min-w-0">
          <div className="flex items-baseline gap-3">
            <span className="font-display font-extrabold text-xs tnum text-white/35 lg:hidden">
              {pillar.n}
            </span>
            <h3 className="font-display font-extrabold text-xl sm:text-2xl text-white">
              {pillar.title}
            </h3>
          </div>
          <p className="text-[15px] text-white/60 mt-2.5 leading-relaxed max-w-md">
            {pillar.body}
          </p>
        </div>
      </div>
    </div>
  );
}

/* ══════════════════════════════════════ flow ════════════════════════════════ */

/**
 * The ten stages, as a timeline that fills as you scroll.
 *
 * ── Why the layout is built this way ────────────────────────────────────────
 *
 * An earlier attempt at a winding path did two things that cannot work, and both
 * are worth recording because they read as correct in the source:
 *
 *  1. **`justify-self` cannot choose a column.** Stages were placed in a
 *     two-column grid and then pushed left or right with `justify-self`, from an
 *     array of sides. But the column is decided by the item's index, so
 *     `justify-self` only nudged each card *within* the column it was already
 *     in. Measured on the built page, row one sat at x=144/800 and every row
 *     after it at x=176/768 — a 32px jog on every row. The side is chosen by
 *     `col-start` here, which is the only thing that moves an item between
 *     columns.
 *  2. **A fixed-`viewBox` SVG cannot connect content-sized cards.** The path was
 *     drawn in a 1000×1500 box and stretched with `preserveAspectRatio="none"`
 *     over a grid whose height depends on the copy and the viewport. The curve
 *     landed wherever the scaling put it, which was never on the cards; on
 *     screen it was a dashed line in disconnected fragments.
 *
 * So the connector is ordinary layout: a rail down the centre, and each node
 * positioned against its own card at exactly half the column gap. They cannot
 * drift apart, however tall a card grows. The progress fill is `scaleY` on a
 * composited layer driven by one `useScroll` for the section.
 *
 * ── What is data, not decoration ────────────────────────────────────────────
 *
 * The stage list, its order, each stage's actor, whether campaign chat is open,
 * and which two stages move money all come from `content.js` and mirror the real
 * deal state machine. None of it is edited here. Stage 5 is labelled "Fund
 * collaboration" while its `state` stays `escrow_pending`: the label is copy,
 * the state is the contract.
 */
function Flow() {
  const section = useRef(null);
  const progress = useSectionProgress(section, ['start 60%', 'end 80%']);
  const reduce = useReducedMotion();

  return (
    <section ref={section} className="relative overflow-hidden bg-bg border-y border-line">
      <AmbientGlow tone="brand" className="opacity-60" />

      <div className="container-wide relative z-10 py-20 md:py-28">
        <Reveal className="max-w-2xl">
          <RevealItem variants={fadeUp}>
            <p className="eyebrow">The Marqueiver flow</p>
          </RevealItem>
          <RevealItem variants={fadeUp}>
            <h2 className="display-section mt-3 text-ink">
              From &ldquo;Let&rsquo;s collaborate&rdquo; to &ldquo;It&rsquo;s done.&rdquo;
            </h2>
          </RevealItem>
          <RevealItem variants={fadeUp}>
            <p className="text-base sm:text-lg text-ink-soft mt-5 leading-relaxed">
              A simple, structured way for brands and creators to discover, collaborate, and
              complete campaigns without the usual chaos.
            </p>
          </RevealItem>
          <RevealItem variants={fadeUp}>
            <p className="text-[15px] text-muted mt-4 leading-relaxed">
              Every collaboration follows a clear, structured journey. From discovery to payout,
              every campaign stays organised, transparent and on record.
            </p>
          </RevealItem>
        </Reveal>

        {/*
          One list, two shapes. Below `md` the rail runs down the left and every
          card sits to its right; from `md` the rail is the centre and the cards
          alternate around it. Same markup either way, so there is no second copy
          of the ten stages to keep in sync — which is how two versions drift.

          The node is positioned against its own card rather than placed in a
          grid column of its own. `left-full ml-3` puts it exactly half the
          column gap past the card's edge, which is where the rail is, so the
          node and the rail cannot separate no matter how tall a card grows.
        */}
        <ol className="relative mt-14 pl-[3.25rem] md:pl-0">
          <div
            className="pointer-events-none absolute inset-y-3 w-px -translate-x-1/2 bg-line
                       left-5 md:left-1/2"
            aria-hidden="true"
          >
            <motion.div
              className="w-full h-full origin-top bg-gradient-to-b
                         from-brand-500 via-pink-500 to-money-500"
              style={progress ? { scaleY: progress } : { scaleY: 1 }}
            />
          </div>

          {LIFECYCLE.map((stage, i) => {
            const money = Boolean(stage.money);
            // Odd stages take the right-hand column. `col-start-2` is written
            // out rather than built from a template string: Tailwind scans the
            // source for literal class names, so an interpolated one is simply
            // never generated.
            const right = i % 2 === 1;

            return (
              <motion.li
                key={stage.n}
                /*
                  One item per row, half the width, pushed to one side — rather
                  than a two-column grid. A `md:grid-cols-2` with alternating
                  `col-start` puts stages 1 and 2 in the *same* row, so their two
                  nodes both land on the centre rail at the same height and sit
                  on top of each other: on the built page stage 01's node was
                  simply invisible underneath stage 02's. Auto-placement fills a
                  row before it starts a new one, and `col-start` does not change
                  that. A single column cannot do it.

                  The negative top margin on the right-hand cards is what turns a
                  tall ladder into a zig-zag: without it each card owns a full row
                  and the opposite side of every row is dead space, so ten stages
                  run for twice the height they need. The two sides can never
                  collide — they are in opposite halves of the width.

                  Spacing is per-item rather than `space-y-*` on the list. The
                  `space-y` utility compiles to `.space-y-7 > :not([hidden]) ~
                  :not([hidden])`, which carries two pseudo-classes and therefore
                  outranks a plain `-mt-24` on the child — the pull-up was being
                  silently overridden, and the measured margin stayed at 28px.
                */
                className={`relative card-edge p-5 sm:p-6 md:w-[calc(50%-2rem)]
                            ${i === 0 ? '' : 'mt-5'}
                            ${right ? 'md:ml-auto md:-mt-24' : 'md:mt-7'}`}
                initial={reduce ? false : { opacity: 0, y: 28 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: '-50px 0px -50px 0px' }}
                transition={{ duration: 0.55, ease: EASE }}
              >
                <motion.span
                  className={`absolute top-6 z-10 w-10 h-10 rounded-xl2 flex items-center
                              justify-center text-[12px] font-bold tnum ring-4 ring-bg shadow-card
                              -left-[3.25rem]
                              ${right
                                ? 'md:left-auto md:right-full md:mr-3'
                                : 'md:left-full md:ml-3'}
                              ${money ? 'bg-money-500 text-ink' : 'bg-brand-600 text-white'}`}
                  initial={reduce ? false : { scale: 0.4, opacity: 0 }}
                  whileInView={{ scale: 1, opacity: 1 }}
                  viewport={{ once: true, margin: '-40px 0px -40px 0px' }}
                  transition={{ duration: 0.45, ease: EASE, delay: 0.08 }}
                  aria-hidden="true"
                >
                  {String(stage.n).padStart(2, '0')}
                </motion.span>

                <div className="flex flex-wrap items-center gap-2.5">
                  <h3 className="font-display font-bold text-lg text-ink leading-tight">
                    {stage.stage}
                  </h3>
                  {money && <span className="pill-money text-[10px]">Money moves</span>}
                </div>

                <p className="text-sm text-ink-soft mt-2.5 leading-relaxed">{stage.body}</p>

                <div className="flex flex-wrap items-center gap-2 mt-4 pt-3.5 border-t border-line">
                  <span className="pill-quiet text-[11px]">
                    {stage.actor === 'Both' ? 'Both parties' : stage.actor}
                  </span>
                  {stage.chat ? (
                    <span className="pill-live text-[11px]">
                      <Icons.Send className="w-3 h-3" /> Chat open
                    </span>
                  ) : (
                    <span className="pill-quiet text-[11px]">
                      <Icons.ShieldCheck className="w-3 h-3" /> Offers only
                    </span>
                  )}
                </div>
              </motion.li>
            );
          })}
        </ol>

        <p className="text-sm text-muted mt-12 max-w-prose leading-relaxed">
          Free-text messaging opens once the collaboration is funded and the campaign goes active —
          not while a payment is still pending. Everything before that stays in structured offers,
          so the terms both sides agreed to are always on the record.
        </p>
      </div>
    </section>
  );
}

/* ═════════════════════════════════ intelligence ═════════════════════════════ */

/**
 * ── This section describes capability the product does not have ─────────────
 *
 * Recorded here as well as in `content.js`, because this is the component
 * someone will open when they are asked why the page says what it says.
 *
 * Discovery today is a Mongo filter and a sort on follower count, engagement or
 * rate. The AI compatibility score and the AI profile analysis were both removed
 * deliberately — `discovery.controller.js` and `users.controller.js` say so and
 * cite scope §1/§20, "AI integration is out of scope". There is no rate
 * guidance, and no AI dependency in the server's `package.json`.
 *
 * The copy is the product owner's, shipped verbatim at their explicit direction
 * after that gap was put to them. It is forward-looking marketing, not a
 * description of the system, and nothing here is wired to a model.
 *
 * Laid out as editorial rows rather than boxes: after a timeline of ten cards,
 * another grid of five would read as the same section twice. The number and
 * heading sit left, the sentence runs long on the right, a hairline separates
 * them — closer to a page of a report than to a feature list.
 */
function Intelligence() {
  const reduce = useReducedMotion();

  return (
    <section className="relative overflow-hidden bg-white">
      <AmbientGlow tone="money" className="opacity-70" />

      <div className="container-wide relative z-10 py-20 md:py-28">
        <div className="grid lg:grid-cols-[0.9fr_1.1fr] gap-10 lg:gap-16 items-start">
          <Reveal className="lg:sticky lg:top-28">
            <RevealItem variants={fadeUp}>
              <p className="eyebrow">Intelligence</p>
            </RevealItem>
            <RevealItem variants={fadeUp}>
              <h2 className="display-section mt-3 text-ink">
                Intelligence that moves collaboration forward.
              </h2>
            </RevealItem>

            {/* A slow-turning ring, purely atmospheric. Rotation is a transform,
                so it costs one composited layer and no layout work. */}
            <RevealItem variants={fadeUp} className="hidden lg:block mt-14">
              <motion.div
                className="relative w-40 h-40"
                animate={reduce ? undefined : { rotate: 360 }}
                transition={reduce ? undefined : { duration: 46, repeat: Infinity, ease: 'linear' }}
                aria-hidden="true"
              >
                <span className="absolute inset-0 rounded-full border border-brand-200" />
                <span className="absolute inset-5 rounded-full border border-dashed border-pink-500/35" />
                <span className="absolute inset-0 grid place-items-center">
                  <span className="w-3 h-3 rounded-full bg-gradient-to-br from-brand-500 to-pink-500" />
                </span>
                <span className="absolute -top-1 left-1/2 -translate-x-1/2 w-2 h-2 rounded-full bg-money-500" />
              </motion.div>
            </RevealItem>
          </Reveal>

          <ol>
            {INTELLIGENCE.map((item, i) => (
              <motion.li
                key={item.title}
                className="group grid grid-cols-[2.5rem_1fr] sm:grid-cols-[3.5rem_1fr] gap-4 sm:gap-6
                           py-7 border-t border-line first:border-t-0 first:pt-0"
                initial={reduce ? false : { opacity: 0, y: 26 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: '-60px 0px -60px 0px' }}
                transition={{ duration: 0.55, ease: EASE, delay: 0.04 * i }}
              >
                <span
                  className="font-display font-extrabold text-2xl sm:text-3xl tnum text-brand-200
                             leading-none pt-0.5 select-none transition-colors duration-300
                             group-hover:text-brand-400"
                  aria-hidden="true"
                >
                  {String(i + 1).padStart(2, '0')}
                </span>

                <div className="min-w-0">
                  <h3 className="font-display font-bold text-xl text-ink">{item.title}</h3>
                  <p className="text-[15px] text-ink-soft mt-2 leading-relaxed max-w-xl">
                    {item.body}
                  </p>
                </div>
              </motion.li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}

/* ═══════════════════════════════════ audiences ══════════════════════════════ */

function Audiences() {
  return (
    <section className="py-24 md:py-32 bg-bg border-y border-line">
      <div className="container-wide">
        <Reveal className="max-w-2xl mb-14">
          <RevealItem variants={fadeUp}>
            <p className="eyebrow">Two sides, one record</p>
          </RevealItem>
          <RevealItem variants={fadeUp}>
            <h2 className="display-section mt-3">The same platform, read from either side</h2>
          </RevealItem>
        </Reveal>

        <div className="grid lg:grid-cols-2 gap-6">
          <AudienceColumn
            eyebrow="For brands"
            title="Hire on data, pay on delivery"
            steps={BRAND_STEPS}
            cta={{ to: '/signup?role=brand', label: 'Start hiring creators' }}
            more={{ to: '/for-brands', label: 'More for brands' }}
            tone="money"
          />
          <AudienceColumn
            eyebrow="For creators"
            title="Real offers, with the budget attached"
            steps={CREATOR_STEPS}
            cta={{ to: '/signup?role=creator', label: 'Join as a creator' }}
            more={{ to: '/for-creators', label: 'More for creators' }}
            tone="brand"
          />
        </div>
      </div>
    </section>
  );
}

function AudienceColumn({ eyebrow, title, steps, cta, more, tone }) {
  const accent = tone === 'money'
    ? 'from-money-500/14 to-transparent'
    : 'from-brand-500/14 to-transparent';

  return (
    <Reveal className="liquid-tile liquid-lit relative overflow-hidden p-7 sm:p-9" each={0.05}>
      <div className={`absolute inset-x-0 top-0 h-44 bg-gradient-to-b ${accent} pointer-events-none`} />

      <div className="relative">
        <RevealItem variants={fadeUp}><p className="eyebrow">{eyebrow}</p></RevealItem>
        <RevealItem variants={fadeUp}>
          <h3 className="font-display font-extrabold text-2xl text-ink mt-3 tracking-tight">{title}</h3>
        </RevealItem>

        <ol className="mt-7 space-y-4">
          {steps.map((s, i) => (
            <RevealItem as="li" key={s.title} variants={fadeUp} className="flex gap-3.5">
              <span className="w-6 h-6 rounded-full bg-white border border-line text-[11px] font-bold
                               text-ink-soft flex items-center justify-center shrink-0 mt-0.5 tnum">
                {i + 1}
              </span>
              <div className="min-w-0">
                <p className="font-semibold text-[14.5px] text-ink leading-snug">{s.title}</p>
                <p className="text-[13.5px] text-muted mt-1 leading-relaxed">{s.body}</p>
              </div>
            </RevealItem>
          ))}
        </ol>

        <RevealItem variants={fadeUp} className="flex flex-wrap items-center gap-3 mt-8">
          <Magnetic strength={5}>
            <Link to={cta.to} className="btn-liquid !px-6 !py-3 !text-sm">{cta.label}</Link>
          </Magnetic>
          <Link
            to={more.to}
            className="link-slide text-sm font-semibold text-brand-700 inline-flex items-center gap-1"
          >
            {more.label} <Icons.ChevRight className="w-4 h-4" />
          </Link>
        </RevealItem>
      </div>
    </Reveal>
  );
}

/* ═══════════════════════════════════ platform ═══════════════════════════════ */

/**
 * Nine features as an asymmetric bento grid.
 *
 * The first tile spans two columns and the fifth spans two rows, so the eye is
 * given somewhere to land instead of nine identical squares. The spans apply
 * only from `lg`; below that it is one or two columns in reading order, because
 * a bento that reflows into a jumble on a phone is a desktop trick rather than a
 * layout.
 */
const BENTO = {
  0: 'lg:col-span-2',
  4: 'lg:row-span-2',
};

function Platform() {
  const reduce = useReducedMotion();

  return (
    <section className="liquid-stage liquid-stage--ink text-white py-24 md:py-32 relative overflow-hidden">
      <Parallax speed={26} className="absolute inset-0 pointer-events-none">
        <div
          className="absolute top-1/4 left-1/2 -translate-x-1/2 w-[52rem] h-[52rem] rounded-full opacity-40"
          style={{
            background: 'radial-gradient(circle, rgba(168,85,247,.35) 0%, transparent 60%)',
            filter: 'blur(80px)',
          }}
        />
      </Parallax>

      <div className="container-wide relative z-10">
        <Reveal className="max-w-2xl">
          <RevealItem variants={fadeUp}>
            <p className="eyebrow text-brand-300">Inside the platform</p>
          </RevealItem>
          <RevealItem variants={fadeUp}>
            <h2 className="display-section mt-3 !text-white">
              Everything a collaboration needs, in one place
            </h2>
          </RevealItem>
          <RevealItem variants={fadeUp}>
            <p className="text-lg text-white/65 mt-5 leading-relaxed">
              Discovery, terms, payment and delivery all sit on the same record, so nothing depends
              on someone remembering what was said in a chat.
            </p>
          </RevealItem>
        </Reveal>

        <Reveal
          className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 lg:auto-rows-[minmax(11.5rem,auto)] mt-14"
          each={0.045}
        >
          {FEATURES.map((f, i) => {
            const Icon = Icons[f.icon];
            return (
              <RevealItem key={f.title} variants={scaleIn} className={BENTO[i] ?? ''}>
                <motion.div
                  className="liquid-tile-ink liquid-lit liquid-lit-ink h-full p-5 sm:p-6
                             transition-colors duration-300 hover:border-white/25"
                  whileHover={reduce ? undefined : { y: -5 }}
                  transition={{ duration: 0.3, ease: EASE }}
                >
                  {Icon && (
                    <span className="inline-flex w-10 h-10 rounded-xl2 bg-white/10 text-brand-200
                                     items-center justify-center mb-4">
                      <Icon className="w-5 h-5" />
                    </span>
                  )}
                  <h3 className="font-display font-bold text-white text-[15px]">{f.title}</h3>
                  <p className="text-[13.5px] text-white/60 mt-2 leading-relaxed">{f.body}</p>
                </motion.div>
              </RevealItem>
            );
          })}
        </Reveal>
      </div>
    </section>
  );
}

/* ════════════════════════════════════ trust ═════════════════════════════════ */

const TRUST = [
  {
    icon: 'ShieldCheck',
    title: 'The money is committed before work starts',
    body: 'A campaign only becomes active once the brand has funded escrow. A creator is never producing work against an unfunded promise, and a brand keeps its money until the deliverables are approved.',
  },
  {
    icon: 'FileText',
    title: 'Terms are versioned, not remembered',
    body: 'Every offer and counter-offer is kept — amount, deliverables and deadline. When a campaign is questioned months later, the record answers it.',
  },
  {
    icon: 'Verified',
    title: 'Metrics come from connected accounts',
    body: 'Audience and engagement figures are pulled from Instagram, YouTube and Facebook rather than typed into a profile. Discovery is only useful if the numbers behind it are real.',
  },
];

function Trust() {
  return (
    <section className="py-24 md:py-32 bg-white">
      <div className="container-wide">
        <Reveal className="max-w-2xl mb-14">
          <RevealItem variants={fadeUp}><p className="eyebrow">Why it holds up</p></RevealItem>
          <RevealItem variants={fadeUp}>
            <h2 className="display-section mt-3">The parts people worry about, handled</h2>
          </RevealItem>
        </Reveal>

        <div className="grid gap-x-8 gap-y-12 md:grid-cols-3">
          {TRUST.map((t, i) => {
            const Icon = Icons[t.icon];
            return (
              <div key={t.title} className="h-full">
                {/* A rule that draws itself in, rather than a border that is
                    simply there. One per column, staggered. */}
                <motion.span
                  className="block h-[2px] origin-left bg-gradient-to-r from-brand-500 to-pink-500"
                  initial={{ scaleX: 0 }}
                  whileInView={{ scaleX: 1 }}
                  viewport={{ once: true, margin: '-60px 0px' }}
                  transition={{ duration: 0.7, ease: EASE, delay: 0.12 * i }}
                  aria-hidden="true"
                />
                <RevealItem standalone variants={fadeUp}>
                  <span className="inline-flex w-10 h-10 rounded-xl2 bg-brand-50 text-brand-700
                                   items-center justify-center mt-6 mb-4">
                    {Icon && <Icon className="w-5 h-5" />}
                  </span>
                  <h3 className="font-display font-bold text-ink leading-snug">{t.title}</h3>
                  <p className="text-[14px] text-ink-soft mt-3 leading-relaxed">{t.body}</p>
                </RevealItem>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}