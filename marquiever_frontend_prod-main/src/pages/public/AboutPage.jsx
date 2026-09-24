import { Link } from 'react-router-dom';
import { PublicLayout } from '../../components/public/PublicChrome';
import ClosingCta from '../../components/public/ClosingCta';
import * as Icons from '../../components/icons';
import {
  Reveal, RevealItem, fadeUp, scaleIn, Magnetic, useLiquidPointer,
  motion, useReducedMotion, EASE,
} from '../../components/public/motion';
import { MARQUEIVER_LEAGUE, ABOUT_REACH } from './content';

/**
 * /about — scope §"About Us".
 *
 * Four sections in the brief's order: what Marqueiver is, who it is for, who
 * is building it, and the team itself. The headings and the supporting message
 * are the brief's words; the prose in between is written to the brief's
 * instruction ("explain Marqueiver's role… mention niche and micro creators,
 * regional and vernacular voices, India's creator economy") and says only
 * things the product actually does — every claim in `ABOUT_REACH` maps to a
 * filter `discovery.controller.js` builds.
 *
 * ── On the team section ─────────────────────────────────────────────────────
 *
 * Four roles, four domains, and no people. The source names nobody, so this
 * page names nobody: no invented founders, no invented bios, no stock
 * headshots standing in for people who do not exist. An about page that
 * fabricates a team is the one kind of marketing copy that cannot be quietly
 * corrected later — someone will have already screenshotted it.
 *
 * Everything is the existing vocabulary — `liquid-stage`, `liquid-pane`,
 * `liquid-card`, `liquid-chip`, `liquid-tile-ink`, `eyebrow`,
 * `display-hero`, `display-section`, `btn-liquid`, `useLiquidPointer`, the
 * site's one easing curve — and the nav, footer and closing call to action are
 * the shared components. Nothing is added to the design system for one page.
 */

/* ════════════════════════════════════ hero ══════════════════════════════════ */

/**
 * The three words the whole page is about, drawn as one line.
 *
 * Decorative and `aria-hidden`: the heading beside it already says it. It is a
 * drawn element rather than a stock illustration because the site has no
 * illustration style and inventing one for a single page is how a design
 * system starts to fork.
 */
function BrandsCreatorsMark() {
  const reduce = useReducedMotion();

  const node = (label, Icon, delay) => (
    <motion.div
      className="flex flex-col items-center gap-3"
      initial={reduce ? false : { opacity: 0, scale: 0.85 }}
      whileInView={{ opacity: 1, scale: 1 }}
      viewport={{ once: true, margin: '-60px' }}
      transition={reduce ? { duration: 0 } : { duration: 0.5, ease: EASE, delay }}
    >
      <span className="w-[4.5rem] h-[4.5rem] rounded-full bg-white border border-line shadow-card
                       grid place-items-center text-brand-600">
        <Icon className="w-7 h-7" />
      </span>
      <span className="text-[13px] font-semibold text-ink-soft">{label}</span>
    </motion.div>
  );

  return (
    <div className="relative w-full max-w-sm" aria-hidden="true">
      {/*
        The arc sits behind the two tiles rather than containing them. The icon
        set returns a whole `<svg>` sized by `className` and forwards nothing
        else, so an icon placed inside another SVG's coordinate space lands at
        the origin at its default size — it has to be an HTML element.
      */}
      <svg
        className="absolute inset-x-0 top-[1.6rem] w-full h-20 pointer-events-none"
        viewBox="0 0 320 80"
        preserveAspectRatio="none"
        fill="none"
      >
        <defs>
          <linearGradient id="about-link" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#7C3AED" />
            <stop offset="100%" stopColor="#EC4899" />
          </linearGradient>
        </defs>
        <motion.path
          d="M56 46 C 120 4, 200 4, 264 46"
          stroke="url(#about-link)"
          strokeWidth="2"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
          initial={reduce ? false : { pathLength: 0, opacity: 0 }}
          whileInView={{ pathLength: 1, opacity: 1 }}
          viewport={{ once: true, margin: '-60px' }}
          transition={reduce ? { duration: 0 } : { duration: 1.1, ease: EASE, delay: 0.3 }}
        />
      </svg>

      <div className="relative flex items-start justify-between px-2">
        {node('Brands', Icons.Grid, 0.15)}
        {node('Creators', Icons.Sparkle, 0.35)}
      </div>
    </div>
  );
}

function Hero() {
  const reduce = useReducedMotion();

  return (
    <section className="liquid-stage pt-10 pb-16 md:pt-16 md:pb-24 -mt-[4.5rem]">
      {/* Liquid background */}
      <div
        className="pointer-events-none absolute -top-40 -left-32 w-[42rem] h-[42rem] rounded-full
                   opacity-[0.45] animate-liquid"
        style={{
          background:
            "radial-gradient(circle, rgba(167,139,250,.42) 0%, transparent 65%)",
          filter: "blur(64px)",
        }}
      />

      <div
        className="pointer-events-none absolute -bottom-52 right-0 w-[34rem] h-[34rem] rounded-full
                   opacity-[0.35] animate-liquid"
        style={{
          background:
            "radial-gradient(circle, rgba(236,72,153,.34) 0%, transparent 65%)",
          filter: "blur(72px)",
          animationDelay: "-8s",
        }}
      />

      <div className="container-wide relative z-10 pt-[4.5rem]">

        {/* Original content */}
        <div className="text-center max-w-4xl mx-auto">
          <motion.span
            className="liquid-chip inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-medium text-ink-soft"
            initial={reduce ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, ease: EASE }}
          >
            About Marqueiver
          </motion.span>

          <motion.h1
            className="display-hero text-ink mt-6"
            initial={reduce ? false : { opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{
              duration: 0.65,
              ease: EASE,
              delay: 0.05,
            }}
          >
            Built for the next wave of creator collaborations.
          </motion.h1>

          <motion.p
            className="text-lg text-ink-soft mt-6 max-w-2xl mx-auto leading-relaxed"
            initial={reduce ? false : { opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{
              duration: 0.6,
              ease: EASE,
              delay: 0.14,
            }}
          >
            We’re building a simpler, smarter and more transparent way for
            brands and creators to discover each other, work together and build
            meaningful partnerships.
          </motion.p>

          <motion.div
            className="flex flex-col sm:flex-row sm:items-center sm:justify-center gap-3 mt-9"
            initial={reduce ? false : { opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{
              duration: 0.6,
              ease: EASE,
              delay: 0.22,
            }}
          >
            <Magnetic strength={5}>
              <a href="#team" className="btn-liquid">
                Meet the team
                <Icons.ChevDown className="w-4 h-4" />
              </a>
            </Magnetic>

            <Link
              to="/how-it-works"
              className="link-slide text-sm font-semibold text-brand-700 inline-flex items-center gap-1"
            >
              See how it works
              <Icons.ChevRight className="w-4 h-4" />
            </Link>
          </motion.div>
        </div>

        {/*
          The team photograph.

          ── On the caption ────────────────────────────────────────────────────

          This slot used to read "Where ideas meet action. / The team turning
          ideas into agents." — which is the reference layout's own caption,
          lightly reworded. Marqueiver does not build agents, so the page was
          making a claim about itself that it borrowed from another company's
          website. The source supplies no caption for this slot, so rather than
          writing a new claim, the caption now says only what the picture is.

          The gradient sits under the words rather than over the whole image:
          the photograph's left side is bright, and white text on it was close
          to unreadable. The image is no longer held at 82% opacity either —
          dimming a real photograph of real people to make a caption legible is
          solving the wrong half of the problem.
        */}
        <motion.div
          className="relative mx-auto mt-12 md:mt-14 w-full max-w-5xl overflow-hidden
                     rounded-xl3 shadow-lifted"
          initial={reduce ? false : { opacity: 0, y: 25 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{
            duration: 0.75,
            ease: EASE,
            delay: 0.18,
          }}
        >
          <img
            src="/images/team.jpeg"
            alt="The Marqueiver team"
            className="block w-full h-auto object-cover"
          />

          <div
            className="pointer-events-none absolute inset-x-0 bottom-0 h-1/3
                       bg-gradient-to-t from-ink/75 via-ink/35 to-transparent"
            aria-hidden="true"
          />

          <div className="absolute bottom-5 left-5 md:bottom-7 md:left-7 text-white">
            <h3 className="text-sm md:text-base font-semibold">
              The team building Marqueiver.
            </h3>
          </div>
        </motion.div>

      </div>
    </section>
  );
}
/* ═══════════════════ the future of creator collaboration ════════════════════ */

function ReachCard({ item }) {
  const pointer = useLiquidPointer({ tilt: 4 });
  const Icon = Icons[item.icon] ?? Icons.Sparkle;

  return (
    <article
      {...pointer}
      className="liquid-card liquid-glow group h-full p-6 relative overflow-hidden will-change-transform"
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
        <span className="w-11 h-11 rounded-xl2 bg-white border border-line shadow-flat grid place-items-center
                         text-brand-600 transition-colors duration-300
                         group-hover:border-brand-200 group-hover:text-pink-600">
          <Icon className="w-5 h-5" />
        </span>
        <h3 className="font-display font-bold text-ink mt-5 leading-snug">{item.title}</h3>
        <p className="text-[14px] text-ink-soft mt-2 leading-relaxed">{item.body}</p>
      </div>
    </article>
  );
}

function Future() {
  return (
    <section className="py-20 md:py-28 bg-white">
      <div className="container-wide">
        <Reveal className="grid lg:grid-cols-12 gap-6 lg:gap-10 items-end">
          <div className="lg:col-span-7">
            <RevealItem variants={fadeUp}>
              <p className="eyebrow">The future of creator collaboration</p>
            </RevealItem>
            <RevealItem variants={fadeUp}>
              <h2 className="display-section mt-3">
                Where the right creators meet the right brands.
              </h2>
            </RevealItem>
          </div>
          <div className="lg:col-span-5">
            <RevealItem variants={fadeUp}>
              {/*
                Both sentences are the source's, in its order. The first used
                to be paraphrased here and the second was missing entirely —
                its three ideas had been split into the cards below, which is a
                fine elaboration but is not the same as saying the sentence.
              */}
              <p className="text-lg text-ink-soft leading-relaxed">
                Marqueiver brings brands and creators together on one platform—making
                discovery easier, collaboration clearer and opportunities more relevant.
              </p>
            </RevealItem>
            <RevealItem variants={fadeUp}>
              <p className="text-lg text-ink-soft leading-relaxed mt-4">
                From niche and micro creators to regional and vernacular voices, we’re
                building a more connected creator economy for India.
              </p>
            </RevealItem>
          </div>
        </Reveal>

        <Reveal className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 mt-10" each={0.06}>
          {ABOUT_REACH.map((item) => (
            <RevealItem key={item.title} variants={fadeUp}>
              <ReachCard item={item} />
            </RevealItem>
          ))}
        </Reveal>
      </div>
    </section>
  );
}

/* ═══════════════════ built by people who love building ══════════════════════ */

function Builders() {
  const reduce = useReducedMotion();

  return (
    <section className="liquid-stage liquid-stage--ink text-white">
      <div className="container-wide relative z-10 py-20 md:py-28">
        {/* Heading left, call to action right. Stacked, this band was a
            heading on one side of a wide dark stage and nothing on the other. */}
        <Reveal className="grid lg:grid-cols-12 gap-8 lg:gap-10 items-center">
          <div className="lg:col-span-8">
            <RevealItem variants={fadeUp}>
              <p className="eyebrow !text-brand-300">Built by people who love building</p>
            </RevealItem>
            <RevealItem variants={fadeUp}>
              <h2 className="display-section !text-white mt-3">
                People building a better way to collaborate.
              </h2>
            </RevealItem>
            {/*
              The source's supporting sentence for this band. It was missing,
              which left a wide dark stage carrying a heading and a button and
              nothing else — the band read as unfinished rather than as quiet.
            */}
            <RevealItem variants={fadeUp}>
              <p className="text-lg text-white/70 mt-5 max-w-2xl leading-relaxed">
                We’re a team passionate about creators, brands and the possibilities that
                happen when the right people find each other.
              </p>
            </RevealItem>
          </div>

          <div className="lg:col-span-4 lg:justify-self-end">
            <RevealItem variants={reduce ? fadeUp : scaleIn}>
              <Magnetic strength={5}>
                <a href="#team" className="btn-liquid">
                  Meet the team
                  <Icons.ChevDown className="w-4 h-4" />
                </a>
              </Magnetic>
            </RevealItem>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

/* ═════════════════════════════ the marqueiver league ════════════════════════ */

function LeagueCard({ member, index }) {
  const pointer = useLiquidPointer({ tilt: 5 });
  const Icon = Icons[member.icon] ?? Icons.Star;

  return (
    <article
      {...pointer}
      className="liquid-card liquid-glow group h-full p-6 sm:p-7 relative overflow-hidden
                 will-change-transform"
    >
      <span
        className="pointer-events-none select-none absolute -top-4 right-4 font-display font-extrabold
                   text-[5rem] leading-none tracking-tight text-ink/[0.05] tnum
                   transition-colors duration-300 group-hover:text-brand-500/[0.12]"
        aria-hidden="true"
      >
        {String(index + 1).padStart(2, '0')}
      </span>

      {/*
        A glyph, not a portrait. There is no photograph to show and a silhouette
        placeholder would read as a person whose picture is missing rather than
        as a role.
      */}
      <span className="relative w-14 h-14 rounded-xl3 bg-brand-grad text-white grid place-items-center
                       shadow-raised transition-transform duration-300 group-hover:-translate-y-0.5">
        <Icon className="w-6 h-6" />
      </span>

      <h3 className="relative font-display font-extrabold text-xl text-ink mt-6 tracking-tight">
        {member.title}
      </h3>
      {/* `items-start` and `max-w-full`: "Creator Success & Operations" wraps
          to two lines, and a centred, unbounded pill pushed past the card. */}
      {/*
        The chip is one line for three domains and two for "Creator Success &
        Operations", which left that card's description starting 19px below
        its neighbours' in a side-by-side row. Reserving the taller of the two
        measured heights (33px / 52px) lines all four descriptions up. Only
        from `sm`, because below that the cards are stacked and the reserve
        would just be dead space.
      */}
      <p className="relative mt-3 sm:min-h-[3.25rem]">
        <span className="liquid-chip inline-flex items-start gap-2 max-w-full px-3 py-1.5
                         text-[12.5px] font-semibold text-brand-700 text-left">
          <span className="w-1.5 h-1.5 mt-[0.45rem] rounded-full bg-brand-400 shrink-0" />
          {member.domain}
        </span>
      </p>

      {/*
        What the role actually does — the source's sentence for this entry.
        Without it the card was a title and a category, which reads as a
        placeholder waiting for its copy.
      */}
      <p className="relative text-[14px] text-ink-soft mt-4 leading-relaxed">{member.body}</p>
    </article>
  );
}

function League() {
  return (
    <section id="team" className="liquid-stage py-20 md:py-28 scroll-mt-24">
      <div className="container-wide relative z-10">
        <Reveal className="max-w-2xl">
          <RevealItem variants={fadeUp}><p className="eyebrow">The Marqueiver League</p></RevealItem>
          <RevealItem variants={fadeUp}>
            <h2 className="display-section mt-3">Meet the team behind the mission.</h2>
          </RevealItem>
        </Reveal>

        <Reveal
          as="ol"
          className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4 mt-10"
          each={0.07}
        >
          {MARQUEIVER_LEAGUE.map((member, i) => (
            <RevealItem as="li" key={member.title} variants={fadeUp}>
              <LeagueCard member={member} index={i} />
            </RevealItem>
          ))}
        </Reveal>
      </div>
    </section>
  );
}

/* ═══════════════════════════════════ the page ═══════════════════════════════ */

export default function AboutPage() {
  return (
    <PublicLayout>
      <Hero />
      <Future />
      <Builders />
      <League />
      <ClosingCta />
    </PublicLayout>
  );
}