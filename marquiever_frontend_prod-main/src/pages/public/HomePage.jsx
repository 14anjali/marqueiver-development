import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import * as Icons from '../../components/icons';
import { api } from '../../lib/api';
import { AnimatedNumber, Money, Skeleton } from '../../components/feedback';
import { PublicLayout } from '../../components/public/PublicChrome';
import { HeroEcosystem } from '../../components/public/HeroEcosystem';
import ClosingCta from '../../components/public/ClosingCta';
import {
  Reveal, RevealItem, Parallax, fadeUp, scaleIn, useLiquidPointer, motion, useReducedMotion, EASE,
} from '../../components/public/motion';
import { LIFECYCLE, CREATOR_STEPS, BRAND_STEPS, FEATURES, numberWord } from './content';

/**
 * The Marqueiver landing page.
 *
 * The copy is not written here — it comes from `content.js`, which mirrors the
 * real rules in `dealStateMachine.js` and `messaging.policy.js`. That is
 * deliberate: a marketing page that describes a product the code does not
 * implement is worse than a plain one, and this way a backend rule change has a
 * single place to propagate.
 *
 * Structure, in the order a visitor needs it:
 *
 *   hero            what this is, shown as the real product
 *   proof           the numbers, immediately after the claim
 *   lifecycle       how a collaboration actually runs, end to end
 *   two audiences   the same platform read from each side
 *   platform        what you get, once you are inside
 *   trust           why the money is safe — the objection nobody says out loud
 *   close           one clear action
 */

export default function HomePage() {
  return (
    <PublicLayout>
      <Hero />
      {/* <Proof /> */}
      <Lifecycle />
      <Audiences />
      <Platform />
      <Trust />
      <ClosingCta />
    </PublicLayout>
  );
}

/* ─────────────────────────────────── hero ──────────────────────────────────── */

function Hero() {
  const reduce = useReducedMotion();

  return (
    <section className="liquid-stage pt-10 pb-20 md:pt-16 md:pb-28 -mt-[4.5rem]">
      {/* Two slow light fields. Blurred to the point of being light rather than
          shape — this is what separates depth from decoration. */}
      <div
        className="pointer-events-none absolute -top-40 -left-40 w-[46rem] h-[46rem] rounded-full
                   opacity-[0.55] animate-liquid"
        style={{
          background: 'radial-gradient(circle, rgba(167,139,250,.45) 0%, transparent 65%)',
          filter: 'blur(60px)',
        }}
      />
      <div
        className="pointer-events-none absolute top-20 -right-52 w-[38rem] h-[38rem] rounded-full
                   opacity-[0.45] animate-liquid-slow"
        style={{
          background: 'radial-gradient(circle, rgba(236,72,153,.40) 0%, transparent 65%)',
          filter: 'blur(70px)',
        }}
      />

      <div className="container-wide relative z-10 pt-[4.5rem]">
        <div className="grid lg:grid-cols-[1.05fr_0.95fr] gap-14 lg:gap-10 items-center">
          {/* ── copy ── */}
          <div>
            <motion.div
              initial={reduce ? false : { opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, ease: EASE }}
            >
              <span className="liquid-chip inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-medium text-ink-soft">
                <span className="relative flex w-1.5 h-1.5">
                  {!reduce && (
                    <span className="absolute inline-flex w-full h-full rounded-full bg-jade-500 opacity-70 animate-ping" />
                  )}
                  <span className="relative inline-flex w-1.5 h-1.5 rounded-full bg-jade-500" />
                </span>
                Escrow-secured creator collaborations
              </span>
            </motion.div>

            <motion.h1
              className="display-hero text-ink mt-6"
              initial={reduce ? false : { opacity: 0, y: 22 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.7, ease: EASE, delay: 0.06 }}
            >
              Brands and creators,
              <span className="block text-flow">on the same record.</span>
            </motion.h1>

            <motion.p
              className="text-lg text-ink-soft mt-6 max-w-xl leading-relaxed"
              initial={reduce ? false : { opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, ease: EASE, delay: 0.16 }}
            >
              Find creators on verified audience data, agree terms that are versioned rather than
              remembered, and hold the payment in escrow until the work is approved.
            </motion.p>

            <motion.div
              className="flex flex-col sm:flex-row gap-3 mt-9"
              initial={reduce ? false : { opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, ease: EASE, delay: 0.24 }}
            >
              <Link to="/signup?role=brand" className="btn-liquid">
                Start hiring creators
                <Icons.ChevRight className="w-4 h-4" />
              </Link>
              <Link to="/signup?role=creator" className="btn-liquid-ghost">
                Join as a creator
              </Link>
            </motion.div>

            <motion.p
              className="text-xs text-muted mt-5"
              initial={reduce ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.5, delay: 0.34 }}
            >
              Sign up with Google, email or WhatsApp — one is enough.
            </motion.p>
          </div>

          {/* ── the product itself ── */}
          <div className="lg:pl-4">
            <HeroEcosystem />
          </div>
        </div>
      </div>
    </section>
  );
}

/* ─────────────────────────────────── proof ─────────────────────────────────── */

/**
 * The four numbers, counted rather than claimed.
 *
 * These used to be a literal array — `2,843` creators, `320+` campaigns,
 * `₹2Cr+` paid out — sitting directly under a headline about verified data and
 * money you can trust. Invented figures in that position are not a placeholder
 * to fix later; they are the page contradicting itself.
 *
 * They now come from `GET /api/platform/stats`, which counts non-suspended
 * creators, campaigns that actually reached creators, and escrow that has
 * actually been released. Because that is a network call on the first screen a
 * visitor sees, all three states are designed, not assumed:
 *
 *   loading  a skeleton the exact size of the figure, so the band does not
 *            change height when the numbers land and push the page down
 *   error    the whole band is removed. A landing page must never show
 *            "couldn't load" — the rest of the page still makes the argument,
 *            and a broken strip under the headline costs more than four
 *            numbers are worth
 *   empty    a brand-new install genuinely has zeros. Zeros are shown rather
 *            than hidden; the alternative is inventing numbers again
 */
// function Proof() {
//   const [stats, setStats] = useState(null);
//   const [failed, setFailed] = useState(false);

//   useEffect(() => {
//     let live = true;
//     api.platformStats()
//       .then(({ data }) => { if (live) setStats(data ?? {}); })
//       .catch(() => { if (live) setFailed(true); });
//     return () => { live = false; };
//   }, []);

//   // Nothing to show and nothing coming — drop the band entirely.
//   if (failed) return null;

//   const loading = !stats;

//   const items = loading ? [] : [
//     {
//       key: 'creators',
//       node: <AnimatedNumber value={stats.creators ?? 0} />,
//       label: 'Creators on the platform',
//     },
//     {
//       key: 'campaigns',
//       node: <AnimatedNumber value={stats.campaigns ?? 0} />,
//       label: 'Campaigns run',
//     },
//     {
//       key: 'paidOut',
//       node: <Money amount={stats.paidOut ?? 0} animate />,
//       label: 'Paid out through escrow',
//     },
//     {
//       key: 'commission',
//       // The live rate from commission.service, so a Policy 14.7 rate change
//       // reaches this page without anyone editing it.
//       node: <span className="tnum">{stats.commissionPct ?? 12.5}%</span>,
//       label: 'Flat commission, creator-side',
//     },
//   ];

//   return (
//     <section className="border-y border-line bg-white">
//       {loading ? (
//         <div
//           className="container-wide py-10 grid grid-cols-2 lg:grid-cols-4 gap-8"
//           aria-busy="true"
//           aria-live="polite"
//           aria-label="Loading platform figures"
//         >
//           {[0, 1, 2, 3].map((i) => (
//             <div key={i}>
//               {/* Sized to the real figure so nothing reflows on arrival. */}
//               <Skeleton className="h-8 sm:h-9 w-28 rounded-lg" />
//               <Skeleton className="h-3 w-36 mt-2.5 rounded" />
//             </div>
//           ))}
//         </div>
//       ) : (
//         <Reveal className="container-wide py-10 grid grid-cols-2 lg:grid-cols-4 gap-8" each={0.06}>
//           {items.map((s) => (
//             <RevealItem key={s.key} variants={fadeUp}>
//               <p className="stat-num text-2xl sm:text-3xl">{s.node}</p>
//               <p className="text-[13px] text-muted mt-1.5 leading-snug">{s.label}</p>
//             </RevealItem>
//           ))}
//         </Reveal>
//       )}
//     </section>
//   );
// }

/* ───────────────────────────────── lifecycle ───────────────────────────────── */

/**
 * The nine real stages, from `content.js`. This is the section that does the
 * most work on the page: the product's whole argument is that a collaboration
 * should be a tracked record rather than a conversation, and that is only
 * convincing if you can see the record.
 */
function Lifecycle() {
  const reduce = useReducedMotion();
  const stageRefs = useRef([]);
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (reduce) return undefined;

    const nodes = stageRefs.current.filter(Boolean);
    if (!nodes.length) return undefined;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio);

        if (visible[0]) {
          const index = nodes.indexOf(visible[0].target);
          if (index >= 0) setActiveIndex(index);
        }
      },
      {
        root: null,
        rootMargin: '-38% 0px -38% 0px',
        threshold: [0, 0.15, 0.35, 0.6, 0.9],
      },
    );

    nodes.forEach((node) => observer.observe(node));
    return () => observer.disconnect();
  }, [reduce]);

  return (
    <section className="relative overflow-hidden bg-[#170b2d] text-white">
      {/* Background stays inside the lifecycle section so the next section can
          start cleanly without a black/empty overflow area. */}
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute -top-40 -right-40 h-[34rem] w-[34rem] rounded-full bg-fuchsia-500/10 blur-[110px]" />
        <div className="absolute bottom-0 -left-40 h-[30rem] w-[30rem] rounded-full bg-violet-500/10 blur-[110px]" />
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_15%,rgba(139,92,246,.12),transparent_42%)]" />
      </div>

      <div className="container-wide relative z-10 py-16 md:py-20">
        <div className="grid lg:grid-cols-[0.72fr_1.28fr] gap-10 lg:gap-14 items-start">
          <div className="lg:sticky lg:top-24">
            <Reveal className="max-w-lg">
              <RevealItem variants={fadeUp}>
                <p className="eyebrow !text-brand-300">How Marqueiver works</p>
              </RevealItem>
              <RevealItem variants={fadeUp}>
                <h2 className="display-section mt-3 !text-white">
                  Every collaboration follows the same {numberWord(LIFECYCLE.length)} stages
                </h2>
              </RevealItem>
              <RevealItem variants={fadeUp}>
                <p className="text-base sm:text-lg text-white/60 mt-5 leading-relaxed">
                  Scroll through the journey. Each stage becomes active as it reaches the center of
                  the screen, then the next stage takes over naturally.
                </p>
              </RevealItem>
            </Reveal>

            <div className="mt-7 flex items-center gap-3">
              <div className="h-1 flex-1 max-w-52 rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-violet-400 via-fuchsia-400 to-pink-400 transition-all duration-500"
                  style={{ width: `${((activeIndex + 1) / LIFECYCLE.length) * 100}%` }}
                />
              </div>
              <span className="tnum text-xs font-semibold text-white/55">
                {String(activeIndex + 1).padStart(2, '0')} / {String(LIFECYCLE.length).padStart(2, '0')}
              </span>
            </div>
          </div>

          <div className="relative pl-14 sm:pl-20">
            {/* Base rail */}
            <div className="absolute left-[15px] sm:left-[27px] top-8 bottom-8 w-px bg-white/10" />

            {/* Progress rail — based on the currently active stage, not the
                section's page height, so it cannot run into empty space. */}
            <div
              className="absolute left-[15px] sm:left-[27px] top-8 w-px bg-gradient-to-b from-violet-400 via-fuchsia-400 to-pink-400 transition-[height] duration-500"
              style={{
                height: `${(activeIndex / Math.max(LIFECYCLE.length - 1, 1)) * 100}%`,
              }}
            />

            <div>
              {LIFECYCLE.map((stage, index) => {
                const isActive = index === activeIndex;
                const isPast = index < activeIndex;

                return (
                  <article
                    key={stage.n}
                    ref={(node) => {
                      stageRefs.current[index] = node;
                    }}
                    className={`relative min-h-[300px] sm:min-h-[340px] flex items-center transition-opacity duration-500 ${
                      isActive ? 'opacity-100' : isPast ? 'opacity-70' : 'opacity-40'
                    }`}
                  >
                    {/* Number node */}
                    <div
                      className={`absolute -left-14 sm:-left-20 top-1/2 -translate-y-1/2 flex items-center justify-center rounded-full border-4 border-[#170b2d] transition-all duration-500 ${
                        isActive
                          ? 'h-11 w-11 sm:h-12 sm:w-12 bg-violet-500 shadow-[0_0_0_6px_rgba(139,92,246,.12),0_0_35px_rgba(139,92,246,.45)] scale-110'
                          : isPast
                            ? 'h-9 w-9 sm:h-10 sm:w-10 bg-violet-600/80'
                            : 'h-9 w-9 sm:h-10 sm:w-10 bg-[#2a1747]'
                      }`}
                    >
                      <span className={`tnum text-xs sm:text-sm font-bold ${
                        isActive || isPast ? 'text-white' : 'text-white/45'
                      }`}>
                        {stage.n}
                      </span>
                    </div>

                    <div className={`w-full py-7 sm:py-9 px-4 sm:px-5 rounded-2xl transition-all duration-500 ${
                      isActive ? 'translate-x-1 bg-white/[0.045] shadow-[0_18px_60px_rgba(0,0,0,.16)] ring-1 ring-white/[0.06]' : ''
                    }`}>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                        <h3 className="font-display font-extrabold text-2xl sm:text-3xl md:text-4xl tracking-tight text-white">
                          {stage.stage}
                        </h3>
                        <span className="text-sm sm:text-base text-white/45 font-medium">
                          {stage.actor}
                        </span>
                        <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] sm:text-xs font-semibold border ${
                          stage.chat
                            ? 'border-white/15 bg-white/10 text-white/65'
                            : 'border-white/10 bg-white/[0.045] text-white/45'
                        }`}>
                          <span className="text-[10px]">♢</span>
                          {stage.chat ? 'Chat open' : 'Offers only'}
                        </span>
                      </div>

                      <p className="mt-3.5 max-w-2xl text-sm sm:text-base md:text-lg leading-relaxed text-white/60">
                        {stage.body}
                      </p>

                      <div className={`mt-5 h-px max-w-md origin-left bg-gradient-to-r from-violet-400/60 to-transparent transition-all duration-700 ${
                        isActive ? 'scale-x-100 opacity-100' : 'scale-x-40 opacity-20'
                      }`} />
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ──────────────────────────────── audiences ────────────────────────────────── */

function Audiences() {
  return (
    <section className="py-24 md:py-32 bg-white">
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
    ? 'from-money-500/12 to-transparent'
    : 'from-brand-500/12 to-transparent';

  return (
    <Reveal className="liquid-tile liquid-lit relative overflow-hidden p-7 sm:p-9" each={0.05}>
      <div className={`absolute inset-x-0 top-0 h-40 bg-gradient-to-b ${accent} pointer-events-none`} />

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
          <Link to={cta.to} className="btn-liquid !px-6 !py-3 !text-sm">{cta.label}</Link>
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

/* ──────────────────────────────── platform ─────────────────────────────────── */

function Platform() {
  return (
    <section className="liquid-stage liquid-stage--ink text-white py-24 md:py-32 relative">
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

        <Reveal className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 mt-14" each={0.045}>
          {FEATURES.map((f) => {
            const Icon = Icons[f.icon];
            return (
              <RevealItem key={f.title} variants={scaleIn}>
                <div className="liquid-tile-ink liquid-lit liquid-lit-ink h-full p-5
                                transition-[transform,border-color] duration-300 hover:-translate-y-1
                                hover:border-white/25">
                  {Icon && (
                    <span className="inline-flex w-10 h-10 rounded-xl2 bg-white/10 text-brand-200
                                     items-center justify-center mb-4">
                      <Icon className="w-5 h-5" />
                    </span>
                  )}
                  <h3 className="font-display font-bold text-white text-[15px]">{f.title}</h3>
                  <p className="text-[13.5px] text-white/60 mt-2 leading-relaxed">{f.body}</p>
                </div>
              </RevealItem>
            );
          })}
        </Reveal>
      </div>
    </section>
  );
}

/* ────────────────────────────────── trust ──────────────────────────────────── */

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
            <h2 className="display-section mt-3">
              The parts people worry about, handled
            </h2>
          </RevealItem>
        </Reveal>

        <Reveal className="grid gap-5 md:grid-cols-3" each={0.08}>
          {TRUST.map((t) => {
            const Icon = Icons[t.icon];
            return (
              <RevealItem key={t.title} variants={fadeUp}>
                <div className="h-full border-t-2 border-brand-500 pt-6">
                  {Icon && (
                    <span className="inline-flex w-10 h-10 rounded-xl2 bg-brand-50 text-brand-700
                                     items-center justify-center mb-4">
                      <Icon className="w-5 h-5" />
                    </span>
                  )}
                  <h3 className="font-display font-bold text-ink leading-snug">{t.title}</h3>
                  <p className="text-[14px] text-ink-soft mt-3 leading-relaxed">{t.body}</p>
                </div>
              </RevealItem>
            );
          })}
        </Reveal>
      </div>
    </section>
  );
}
