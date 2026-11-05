import { Link } from 'react-router-dom';
import * as Icons from '../icons';
import {
  CREATOR_START, CREATOR_PAYMENT_FLOW, INSTAGRAM_ASSURANCES,
} from '../../pages/public/content';
import {
  Reveal, RevealItem, fadeUp, scaleIn, motion, useReducedMotion, EASE,
} from './motion';

/**
 * The three sections that belong only to /for-creators.
 *
 * They live together because they are one argument told in three beats — get
 * set up, get paid, stay in control of your account — and because none of them
 * appears anywhere else on the site. A shared component per section would be
 * three files that each have exactly one caller.
 *
 * Everything here is built from the existing vocabulary: `liquid-stage`,
 * `liquid-pane`, `eyebrow`, `display-section`, `btn-liquid`, and the site's one
 * easing curve. Nothing new is introduced to the design system for one page.
 */

/* ═══════════════════════════════ how it starts ══════════════════════════════ */

/**
 * Four steps on a rising path.
 *
 * Built to the design reference: one climbing line with a station at each step,
 * an arrowhead where it leaves the frame, and an outsized ghost numeral sitting
 * behind each step's words.
 *
 * The path is the point. "Set up once" is a climb with an end, not a checklist,
 * and four equal cards say the opposite — so the line dips and rises between
 * stations rather than sloping evenly, and the last leg is the steepest.
 *
 * Below `lg` the curve is dropped entirely. A wave squeezed into 390px is a
 * squiggle: it costs legibility and says nothing the numbers do not.
 *
 * Everything drawn is `aria-hidden`. The order and the content live in the
 * `<ol>`, and the only properties animated are `pathLength`, `opacity` and
 * `transform`, all of which compose rather than lay out.
 */

/**
 * Stations in the 1200×300 box, and the offsets that pull each step up under
 * its own station.
 *
 * They are one table because they are one fact. When they were two — a path in
 * the SVG and margins in the class list — they drifted, and the drift is
 * invisible in code and obvious on screen.
 */
const CLIMB = [
  { x: 30, y: 212, lift: 'lg:mt-0' },
  { x: 330, y: 214, lift: 'lg:-mt-1' },
  { x: 630, y: 138, lift: 'lg:-mt-[3.2rem]' },
  { x: 930, y: 62, lift: 'lg:-mt-[7.4rem]' },
];

/** Dips between the stations, so the climb reads as a journey, not a ramp. */
const CLIMB_PATH = [
  'M30 212',
  'C 100 216, 120 240, 180 238',
  'C 250 236, 270 216, 330 214',
  'C 420 212, 424 158, 480 150',
  'C 545 141, 572 141, 630 138',
  'C 700 135, 722 132, 780 126',
  'C 860 118, 872 82, 930 62',
  'C 1012 34, 1092 20, 1152 10',
].join(' ');

function HowItStarts() {
  const reduce = useReducedMotion();

  return (
    <section className="liquid-stage py-20 md:py-28">
      <div className="container-wide relative z-10">
        <Reveal className="max-w-2xl">
          <RevealItem variants={fadeUp}><p className="eyebrow">How it starts</p></RevealItem>
          <RevealItem variants={fadeUp}>
            <h2 className="display-section mt-3">Set up once. Let your profile do the talking.</h2>
          </RevealItem>
        </Reveal>

        <div className="mt-14 lg:mt-16">
          <div className="hidden lg:block relative">
            <svg
              className="w-full h-64 pointer-events-none"
              viewBox="0 0 1200 300"
              fill="none"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id="creator-climb" x1="0" y1="1" x2="1" y2="0">
                  <stop offset="0%" stopColor="#34D399" />
                  <stop offset="30%" stopColor="#38BDF8" />
                  <stop offset="65%" stopColor="#A855F7" />
                  <stop offset="100%" stopColor="#EC4899" />
                </linearGradient>
              </defs>

              <motion.path
                d={CLIMB_PATH}
                stroke="url(#creator-climb)"
                strokeWidth="2.5"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
                initial={reduce ? false : { pathLength: 0, opacity: 0 }}
                whileInView={{ pathLength: 1, opacity: 1 }}
                viewport={{ once: true, margin: '-100px' }}
                transition={reduce ? { duration: 0 } : { duration: 1.5, ease: EASE }}
              />

              {/*
                The stations animate off the group's state, not their own.

                Each circle used to carry its own `whileInView`, and the first
                one never appeared: it starts at `scale(0)`, which collapses its
                bounding box to a point, and a point cannot satisfy a viewport
                test with a -100px inset. An element whose entry animation
                removes the very box the trigger measures cannot be its own
                trigger. The group has a real size and does the triggering.
              */}
              <motion.g
                initial={reduce ? false : 'hidden'}
                whileInView="show"
                viewport={{ once: true, margin: '-100px' }}
                variants={{ show: { transition: { staggerChildren: 0.3, delayChildren: 0.35 } } }}
              >
                {CLIMB.map(({ x, y }) => (
                  <motion.circle
                    key={x}
                    cx={x}
                    cy={y}
                    r="6"
                    fill="#7C3AED"
                    stroke="#fff"
                    strokeWidth="3"
                    vectorEffect="non-scaling-stroke"
                    variants={{
                      hidden: { scale: 0, opacity: 0 },
                      show: {
                        scale: 1,
                        opacity: 1,
                        transition: reduce ? { duration: 0 } : { duration: 0.35, ease: EASE },
                      },
                    }}
                    style={{ transformOrigin: `${x}px ${y}px` }}
                  />
                ))}
              </motion.g>
            </svg>

            {/*
              The arrowhead is a positioned element rather than part of the
              path, because the box is stretched with `preserveAspectRatio
              ="none"`: a smooth curve survives that unnoticed, a chevron does
              not — it would lean further the wider the screen got.
            */}
            <motion.span
              className="absolute text-brand-500"
              style={{ left: '95.5%', top: '1.5%' }}
              aria-hidden="true"
              initial={reduce ? false : { opacity: 0, x: -10, y: 8 }}
              whileInView={{ opacity: 1, x: 0, y: 0 }}
              viewport={{ once: true, margin: '-100px' }}
              transition={reduce ? { duration: 0 } : { duration: 0.5, ease: EASE, delay: 1.25 }}
            >
              <svg viewBox="0 0 24 24" className="w-7 h-7" fill="none" stroke="#EC4899"
                   strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M6 18 18 6M18 6h-8M18 6v8" />
              </svg>
            </motion.span>
          </div>

          <Reveal
            as="ol"
            className="relative grid gap-12 sm:grid-cols-2 lg:grid-cols-4 lg:gap-6 lg:-mt-14"
            each={0.12}
          >
            {CREATOR_START.map((s, i) => (
              <RevealItem
                as="li"
                key={s.title}
                variants={fadeUp}
                className={`relative ${CLIMB[i]?.lift ?? ''}`}
              >
                {/*
                  Behind the words, as in the reference — the numeral is scale
                  and rhythm, not something to read. It is `aria-hidden` and the
                  list already carries the order.
                */}
                <span
                  className="pointer-events-none select-none absolute -top-6 left-6 lg:-top-9 lg:left-8
                             font-display font-extrabold leading-none tracking-tight
                             text-[6rem] lg:text-[8rem] text-ink/[0.055]"
                  aria-hidden="true"
                >
                  {s.n}
                </span>

                {/* No curve below `lg`, so each step carries its own marker. */}
                <span
                  className="lg:hidden absolute -left-px top-1 w-3 h-3 rounded-full
                             bg-brand-600 ring-4 ring-white shadow-flat"
                  aria-hidden="true"
                />

                <div className="relative pl-6 lg:pl-0">
                  <h3 className="font-display font-bold text-lg text-ink">{s.title}</h3>
                  <p className="text-[14.5px] text-ink-soft mt-2 leading-relaxed max-w-[15rem]">
                    {s.body}
                  </p>
                </div>
              </RevealItem>
            ))}
          </Reveal>
        </div>
      </div>
    </section>
  );
}

/* ═════════════════════════════ secure payments ══════════════════════════════ */

/**
 * The creator's version of how money moves — four beats, on the dark ground.
 *
 * Dark because this is the section a creator is most likely to have arrived
 * for, and because the same ground already carries the lifecycle track on
 * /how-it-works: money is told against aubergine throughout the site.
 */
function SecurePayments() {
  const reduce = useReducedMotion();

  return (
    <section className="liquid-stage liquid-stage--ink text-white">
      <div className="container-wide relative z-10 py-20 md:py-28">
        <Reveal className="max-w-3xl">
        <RevealItem variants={fadeUp}>
  <div className="flex items-center gap-3">
    <span
      className="inline-flex h-9 w-9 items-center justify-center rounded-xl
                 bg-white/10 border border-white/15
                 shadow-[0_0_24px_rgba(168,85,247,0.25)]"
      aria-hidden="true"
    >
      <Icons.ShieldCheck className="w-5 h-5 text-brand-300" />
    </span>

    <p className="eyebrow !text-brand-300 !mb-0">
      Secure payments
    </p>
  </div>
</RevealItem>
          <RevealItem variants={fadeUp}>
            <h2 className="display-section !text-white mt-3">
              Your work deserves secure payments.
            </h2>
          </RevealItem>
          <RevealItem variants={fadeUp}>
            <p className="text-lg text-white/70 mt-6 leading-relaxed">
              You put your time, creativity and reputation into every collaboration.
              Your payment should be protected too.
            </p>
          </RevealItem>
          <RevealItem variants={fadeUp}>
            <p className="text-white/60 mt-4 leading-relaxed">
              Marqueiver helps keep collaboration terms, deliverables and payments
              structured — so you can focus on creating, not chasing.
            </p>
          </RevealItem>
        </Reveal>

        <Reveal className="mt-14" each={0.08}>
          <RevealItem variants={fadeUp}>
            <h3 className="font-display font-bold text-xl text-white/90">
              Clear terms. Secure payments. Less chasing.
            </h3>
          </RevealItem>

          {/*
            Four beats with the arrow between them, not four separate cards.
            The arrow is what says these happen in order and that payment is the
            last of them — which is the whole claim.

            The connectors live inside the list items rather than in an overlay
            row positioned on top. The overlay version put three chevrons at
            fixed percentages over a flex row, and they landed *inside* the
            cards instead of between them — a layout that only looked right at
            the one width it was eyeballed at.
          */}
          <RevealItem
            variants={fadeUp}
            as="ol"
            className="mt-7 flex flex-col sm:flex-row sm:items-center"
          >
            {CREATOR_PAYMENT_FLOW.map((beat, i) => (
              <li
                key={beat.title}
                className="flex flex-col sm:flex-row sm:items-center sm:flex-1 w-full"
              >
                <div className="liquid-tile-ink rounded-xl2 px-4 py-5 w-full sm:flex-1 text-center
                                min-h-[4.5rem] flex items-center justify-center">
                  <span className="text-[14.5px] font-semibold text-white/90 leading-snug">
                    {beat.title}
                  </span>
                </div>

                {i < CREATOR_PAYMENT_FLOW.length - 1 && (
                  <span
                    className="self-center shrink-0 text-white/35 py-2 sm:py-0 sm:px-2.5"
                    aria-hidden="true"
                  >
                    <Icons.ChevRight className="w-5 h-5 rotate-90 sm:rotate-0" />
                  </span>
                )}
              </li>
            ))}
          </RevealItem>

          <RevealItem variants={reduce ? fadeUp : scaleIn}>
            <p className="liquid-tile-ink rounded-xl2 mt-8 px-6 py-5 text-center
                          text-base sm:text-lg text-white/90 font-medium leading-relaxed">
              No chasing. No confusion. Just a clearer way to get paid for your work.
            </p>
          </RevealItem>
        </Reveal>
      </div>
    </section>
  );
}

/* ══════════════════════════════ instagram / meta ════════════════════════════ */

/**
 * What connecting an account does, and what it does not.
 *
 * The heading is the brief's conditional one — "Built with Meta. Built for
 * creators." — and it is used because the condition holds: the connection runs
 * through Meta's official Graph APIs, which is what `instagram.service.js` and
 * `metaSignedRequest.service.js` implement. It would be the wrong heading on a
 * product that scraped or asked for a password, and this one does neither.
 */
function InstagramSecurity() {
  return (
    <section className="py-20 md:py-28 bg-white">
      <div className="container-wide">
        <div className="grid lg:grid-cols-2 gap-10 lg:gap-16 items-center">
          <Reveal>
            <RevealItem variants={fadeUp}>
              <p className="eyebrow">Your Instagram stays yours</p>
            </RevealItem>
            <RevealItem variants={fadeUp}>
              <h2 className="display-section mt-3">Built with Meta. Built for creators.</h2>
            </RevealItem>
            <RevealItem variants={fadeUp}>
              <p className="text-lg text-ink-soft mt-6 leading-relaxed">
                Secure Instagram connection through Meta’s official APIs.
              </p>
            </RevealItem>
            <RevealItem variants={fadeUp}>
              <p className="text-ink-soft mt-4 leading-relaxed">
                Connect securely. Keep your credentials private. You stay in control of
                your account and connection.
              </p>
            </RevealItem>

            <RevealItem variants={fadeUp} className="flex flex-wrap gap-2.5 mt-8">
              {INSTAGRAM_ASSURANCES.map((a) => (
                <span
                  key={a}
                  className="liquid-chip inline-flex items-center gap-2 px-3.5 py-2 text-[13px]
                             font-medium text-ink-soft"
                >
                  <Icons.ShieldCheck className="w-4 h-4 text-jade-600 shrink-0" />
                  {a}
                </span>
              ))}
            </RevealItem>
          </Reveal>

          {/*
            A lock over the platform marks, rather than a screenshot of the
            connect screen. A screenshot of a real product surface in marketing
            is a promise about a UI that changes, and this one changes whenever
            Meta's consent screen does.
          */}
          <Reveal className="relative" each={0.08}>
            <RevealItem variants={scaleIn}>
              <div className="liquid-pane liquid-lit rounded-xl3 p-8 sm:p-10 text-center relative overflow-hidden">
                <div
                  className="absolute inset-x-0 top-0 h-40 bg-gradient-to-b from-brand-500/12 to-transparent
                             pointer-events-none"
                />
                <div className="relative">
                  <span className="w-16 h-16 rounded-2xl bg-white border border-line shadow-card
                                   grid place-items-center mx-auto">
                    <Icons.ShieldCheck className="w-8 h-8 text-brand-600" />
                  </span>

                  <p className="font-display font-bold text-ink mt-6">
                    You connect. You disconnect.
                  </p>
                  <p className="text-[14.5px] text-muted mt-2 leading-relaxed max-w-xs mx-auto">
                    Marqueiver reads the audience and engagement figures your account
                    already publishes. It never posts, and it never asks for a password.
                  </p>

                  {/* The site's own brand glyphs, not new ones drawn here. */}
                  <div className="flex items-center justify-center gap-5 mt-8 pt-6 border-t border-line">
                    {['instagram', 'facebook', 'youtube'].map((p) => (
                      <Icons.Platform key={p} name={p} className="w-7 h-7" />
                    ))}
                  </div>
                </div>
              </div>
            </RevealItem>

            <RevealItem variants={fadeUp}>
              <p className="text-xs text-muted text-center mt-4">
                Instagram connections require a Creator or Business account — a Meta
                requirement, not ours.
              </p>
            </RevealItem>
          </Reveal>
        </div>
      </div>
    </section>
  );
}

/* ═══════════════════════════════════ export ═════════════════════════════════ */

export { HowItStarts, SecurePayments, InstagramSecurity };

/** The three in order, which is how the page uses them. */
export default function CreatorSections() {
  return (
    <>
      <HowItStarts />
      <SecurePayments />
      <InstagramSecurity />
    </>
  );
}