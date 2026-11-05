import * as Icons from '../icons';
import {
  BRAND_DISCOVERY, BRAND_SIGNALS, BRAND_CAMPAIGN_FLOW,
} from '../../pages/public/content';
import {
  Reveal, RevealItem, fadeUp, scaleIn, useLiquidPointer, motion, useReducedMotion, EASE,
} from './motion';

/**
 * The three sections that belong only to /for-brands.
 *
 * Discovery → what you can see before you reach out → running the campaign.
 * One argument in three beats, none of which appears anywhere else on the site,
 * which is why they live in one file rather than three with one caller each.
 *
 * ── Layout ──────────────────────────────────────────────────────────────────
 *
 * Every section fills its width: a panel beside a grid, then a six-card grid,
 * then four beats on the dark ground. An earlier pass drew the four discovery
 * steps along a curve, the way the creator page draws its four — it was the
 * right family resemblance and the wrong shape for this content. The creator
 * curve rises across a wide frame and its four short lines sit under it; the
 * brand steps are longer, the curve had to fall, and falling left the whole
 * top-right of the frame empty with the copy crowded along the bottom. A
 * marketplace page cannot afford a third of a screen of nothing.
 *
 * Everything is the existing vocabulary — `liquid-stage`, `liquid-pane`,
 * `liquid-card`, `liquid-chip`, `liquid-tile-ink`, `eyebrow`,
 * `display-section`, `useLiquidPointer`, the site's one easing curve. Nothing
 * is added to the design system for one page.
 *
 * ── On the "data-style UI" ──────────────────────────────────────────────────
 *
 * The filter chips and the signal cards are drawn from the real vocabulary:
 * every chip names a filter `discovery.controller.js` actually builds a query
 * from, and every card names a field the creator profile actually carries.
 * Nothing shows a figure. A mocked-up "48.2K followers · 4.7% engagement" would
 * make the page look more like a product and would be a number this platform
 * invented about a creator who does not exist — the one thing a marketplace
 * selling verified audience data cannot afford to put on its own brand page.
 */

/* ═══════════════════════════════ discovery ══════════════════════════════════ */

/**
 * The filters, as they are actually named in search.
 *
 * Decorative — `aria-hidden`, not focusable, and not a form. It says what
 * "search on real criteria" means in one glance, and the four steps beside it
 * say it in words.
 */
const FILTERS = [
  'Niche', 'Platform', 'Language', 'Location', 'Audience size', 'Engagement', 'Budget',
];

/** The still search panel: the section's picture, and the left half of its grid. */
function SearchPanel() {
  const reduce = useReducedMotion();

  return (
    <div
      className="liquid-pane liquid-lit rounded-xl3 p-5 sm:p-6 h-full flex flex-col"
      aria-hidden="true"
    >
      <div className="flex items-center gap-3 rounded-xl2 border border-line bg-white px-4 py-3
                      shadow-flat">
        <Icons.Search className="w-4 h-4 text-muted shrink-0" />
        <span className="text-sm text-muted">Search creators</span>
        <span className="ml-auto liquid-chip inline-flex items-center gap-1.5 px-3 py-1.5
                         text-[11px] font-semibold text-brand-700">
          <Icons.Sliders className="w-3.5 h-3.5" />
          Filters
        </span>
      </div>

      <div className="flex flex-wrap gap-2 mt-5">
        {FILTERS.map((f, i) => (
          <motion.span
            key={f}
            className="liquid-chip inline-flex items-center gap-1.5 px-3 py-1.5
                       text-[12.5px] font-medium text-ink-soft"
            initial={reduce ? false : { opacity: 0, y: 8 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: '-60px' }}
            transition={reduce
              ? { duration: 0 }
              : { duration: 0.4, ease: EASE, delay: 0.1 + i * 0.05 }}
          >
            <span className="w-1.5 h-1.5 rounded-full bg-brand-400 shrink-0" />
            {f}
          </motion.span>
        ))}
      </div>

      {/*
        Result rows with no figures in them. A shortlist is what the section is
        about, so the panel shows one narrowing — but every row is a shape, not
        an invented creator with invented numbers.
      */}
      <div className="mt-6 pt-5 border-t border-line space-y-2.5 grow">
        {[0, 1, 2].map((r) => (
          <motion.div
            key={r}
            className="flex items-center gap-3 rounded-xl2 border border-line bg-white/70 px-3 py-3"
            initial={reduce ? false : { opacity: 0, x: -10 }}
            whileInView={{ opacity: 1, x: 0 }}
            viewport={{ once: true, margin: '-60px' }}
            transition={reduce
              ? { duration: 0 }
              : { duration: 0.45, ease: EASE, delay: 0.45 + r * 0.12 }}
          >
            <span className="w-9 h-9 rounded-full bg-lilac shrink-0" />
            <span className="grow space-y-1.5">
              <span className="block h-2 rounded-full bg-ink/[0.09]"
                    style={{ width: `${62 - r * 12}%` }} />
              <span className="block h-2 rounded-full bg-ink/[0.05]"
                    style={{ width: `${44 - r * 8}%` }} />
            </span>
            <span className="liquid-chip px-2.5 py-1 text-[11px] font-semibold text-brand-700 shrink-0">
              {r === 0 ? 'Shortlisted' : 'Match'}
            </span>
          </motion.div>
        ))}
      </div>
    </div>
  );
}

function StepCard({ step }) {
  const pointer = useLiquidPointer({ tilt: 4 });
  const Icon = Icons[step.icon] ?? Icons.Search;

  return (
    <article
      {...pointer}
      className="liquid-card liquid-glow group h-full p-5 sm:p-6 relative overflow-hidden
                 will-change-transform"
    >
      <span
        className="pointer-events-none select-none absolute -top-3 right-3 font-display
                   font-extrabold text-[4.5rem] leading-none tracking-tight text-ink/[0.05] tnum
                   transition-colors duration-300 group-hover:text-brand-500/[0.12]"
        aria-hidden="true"
      >
        {step.n}
      </span>

      <span className="relative w-11 h-11 rounded-xl2 bg-brand-grad text-white grid place-items-center
                       shadow-raised transition-transform duration-300 group-hover:-translate-y-0.5">
        <Icon className="w-5 h-5" />
      </span>

      <h3 className="relative font-display font-bold text-lg text-ink mt-5">{step.title}</h3>
      <p className="relative text-[14px] text-ink-soft mt-2 leading-relaxed">{step.body}</p>
    </article>
  );
}

function Discovery() {
  return (
    <section className="liquid-stage py-20 md:py-28">
      <div className="container-wide relative z-10">
        <Reveal className="max-w-2xl">
          <RevealItem variants={fadeUp}><p className="eyebrow">Creator discovery</p></RevealItem>
          <RevealItem variants={fadeUp}>
            <h2 className="display-section mt-3">
              From thousands of creators to your right shortlist.
            </h2>
          </RevealItem>
        </Reveal>

        {/* Panel beside steps: on `lg` the two halves are the same height, so
            neither side leaves a band of empty stage under it. */}
        <div className="grid lg:grid-cols-12 gap-5 lg:gap-6 mt-12 items-stretch">
          <Reveal className="lg:col-span-5">
            <RevealItem variants={scaleIn} className="h-full">
              <SearchPanel />
            </RevealItem>
          </Reveal>

          <Reveal
            as="ol"
            className="lg:col-span-7 grid sm:grid-cols-2 gap-5 lg:gap-6"
            each={0.07}
          >
            {BRAND_DISCOVERY.map((step) => (
              <RevealItem as="li" key={step.title} variants={fadeUp}>
                <StepCard step={step} />
              </RevealItem>
            ))}
          </Reveal>
        </div>
      </div>
    </section>
  );
}

/* ══════════════════════ know before you collaborate ═════════════════════════ */

function SignalCard({ signal }) {
  const pointer = useLiquidPointer({ tilt: 4 });
  const Icon = Icons[signal.icon] ?? Icons.Check;

  return (
    <article
      {...pointer}
      className="liquid-card liquid-glow group h-full p-6 relative overflow-hidden
                 will-change-transform"
    >
      <div
        className="absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-brand-500/[0.07] to-transparent
                   pointer-events-none transition-opacity duration-300 group-hover:opacity-0"
      />
      <div
        className="absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-pink-500/[0.09] to-transparent
                   pointer-events-none opacity-0 transition-opacity duration-300 group-hover:opacity-100"
      />

      <div className="relative">
        <span className="w-11 h-11 rounded-xl2 bg-white border border-line shadow-flat
                         grid place-items-center text-brand-600 transition-colors duration-300
                         group-hover:border-brand-200 group-hover:text-pink-600">
          <Icon className="w-5 h-5" />
        </span>
        <h3 className="font-display font-bold text-ink mt-5">{signal.title}</h3>
        <p className="text-[14px] text-ink-soft mt-2 leading-relaxed">{signal.body}</p>
      </div>
    </article>
  );
}

function Signals() {
  return (
    <section className="py-20 md:py-28 bg-white">
      <div className="container-wide">
        {/* Heading on the left, supporting line on the right: the row is full
            width, so the six cards below start against a finished band rather
            than a half-empty one. */}
        <Reveal className="grid lg:grid-cols-12 gap-6 lg:gap-10 items-end">
          <div className="lg:col-span-7">
            <RevealItem variants={fadeUp}>
              <p className="eyebrow">Know before you collaborate</p>
            </RevealItem>
            <RevealItem variants={fadeUp}>
              <h2 className="display-section mt-3">Don’t choose by followers alone.</h2>
            </RevealItem>
          </div>
          <div className="lg:col-span-5">
            <RevealItem variants={fadeUp}>
              <p className="text-lg text-ink-soft leading-relaxed">
                See what actually matters before you reach out.
              </p>
            </RevealItem>
            <RevealItem variants={fadeUp}>
              <p className="text-[14.5px] text-muted mt-3 leading-relaxed">
                Audience and engagement figures come from the creator’s own connected
                account — not from an estimate.
              </p>
            </RevealItem>
          </div>
        </Reveal>

        <Reveal className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 mt-10" each={0.05}>
          {BRAND_SIGNALS.map((s) => (
            <RevealItem key={s.title} variants={fadeUp}>
              <SignalCard signal={s} />
            </RevealItem>
          ))}
        </Reveal>
      </div>
    </section>
  );
}

/* ═════════════════════════ campaign / collaboration ═════════════════════════ */

/** The glyph each beat carries — existing icons, matched to the deal state. */
const BEAT_ICON = {
  Brief: 'FileText',
  Collaborate: 'Users',
  Deliver: 'Send',
  Review: 'Check',
};

function Campaign() {
  const reduce = useReducedMotion();

  return (
    <section className="liquid-stage liquid-stage--ink text-white">
      <div className="container-wide relative z-10 py-20 md:py-28">

        {/* Header */}
        <Reveal className="grid lg:grid-cols-12 gap-6 lg:gap-10 items-end">
          <div className="lg:col-span-7">
            <RevealItem variants={fadeUp}>
              <div className="flex items-center gap-3">
                <span
                  className="inline-flex h-9 w-9 items-center justify-center rounded-xl
                             bg-white/10 border border-white/15
                             shadow-[0_0_24px_rgba(168,85,247,0.25)]"
                  aria-hidden="true"
                >
                  <Icons.FileText className="w-5 h-5 text-brand-300" />
                </span>

                <p className="eyebrow !text-brand-300 !mb-0">
                  Campaign
                </p>
              </div>
            </RevealItem>

            <RevealItem variants={fadeUp}>
              <h2 className="display-section !text-white mt-4">
                Right creator. Right brief. One place.
              </h2>
            </RevealItem>
          </div>

          <div className="lg:col-span-5">
            <RevealItem variants={fadeUp}>
              <p className="text-lg text-white/70 leading-relaxed">
                Create your campaign, share the brief, communicate with creators
                and manage the collaboration from one place.
              </p>
            </RevealItem>
          </div>
        </Reveal>

        {/* Campaign workflow */}
        <Reveal className="mt-14" each={0.08}>

          <RevealItem variants={fadeUp}>
            <div className="flex items-center gap-3 mb-7">
              <span className="h-px w-8 bg-brand-300/40" />

              <h3 className="font-display font-bold text-xl text-white/90">
                From brief to review.
              </h3>
            </div>
          </RevealItem>

          <RevealItem
            variants={fadeUp}
            as="ol"
            className="flex flex-col sm:flex-row sm:items-stretch"
          >
            {BRAND_CAMPAIGN_FLOW.map((beat, i) => {
              const Icon = Icons[BEAT_ICON[beat.title]] ?? Icons.Check;

              return (
                <li
                  key={beat.title}
                  className="flex flex-col sm:flex-row sm:items-center sm:flex-1 w-full"
                >
                  {/* Step card */}
                  <div
                    className="liquid-tile-ink group relative rounded-xl2
                               px-5 py-7 w-full sm:flex-1 text-center
                               border border-white/[0.08]
                               transition-all duration-300
                               hover:bg-white/[0.07]
                               hover:border-brand-300/20
                               hover:-translate-y-1"
                  >
                    {/* Icon */}
                    <span
                      className="relative w-11 h-11 rounded-xl2
                                 bg-white/[0.07]
                                 border border-white/10
                                 grid place-items-center mx-auto
                                 text-brand-300
                                 shadow-[0_0_22px_rgba(168,85,247,0.12)]
                                 transition-all duration-300
                                 group-hover:bg-brand-400/10
                                 group-hover:border-brand-300/20
                                 group-hover:shadow-[0_0_28px_rgba(168,85,247,0.22)]
                                 group-hover:-translate-y-0.5"
                    >
                      <Icon className="w-5 h-5" />
                    </span>

                    {/* Step number */}
                    <span
                      className="block text-[10px] font-semibold
                                 tracking-[0.16em] uppercase
                                 text-brand-300/60 tnum mt-5"
                    >
                      Step {String(i + 1).padStart(2, '0')}
                    </span>

                    {/* Title */}
                    <span
                      className="block text-[15px] font-semibold
                                 text-white/90 leading-snug mt-2"
                    >
                      {beat.title}
                    </span>
                  </div>

                  {/* Connector */}
                  {i < BRAND_CAMPAIGN_FLOW.length - 1 && (
                    <span
                      className="self-center shrink-0
                                 text-brand-300/45
                                 py-2 sm:py-0 sm:px-3"
                      aria-hidden="true"
                    >
                      <Icons.ChevRight
                        className="w-5 h-5 rotate-90 sm:rotate-0"
                      />
                    </span>
                  )}
                </li>
              );
            })}
          </RevealItem>

          {/* Bottom statement */}
          <RevealItem variants={reduce ? fadeUp : scaleIn}>
            <div
              className="liquid-tile-ink rounded-xl2 mt-7
                         px-6 py-5 text-center
                         border border-white/[0.07]
                         bg-white/[0.025]"
            >
              <p className="text-base sm:text-lg text-white/90
                            font-medium leading-relaxed">
                One campaign, one thread, one record —
                from the brief to the review.
              </p>
            </div>
          </RevealItem>

        </Reveal>
      </div>
    </section>
  );
}

/* ═══════════════════════════════════ export ═════════════════════════════════ */

export { Discovery, Signals, Campaign };

/** The three in order, which is how the page uses them. */
export default function BrandSections() {
  return (
    <>
      <Discovery />
      <Signals />
      <Campaign />
    </>
  );
}