import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, useMotionValue, useTransform } from 'framer-motion';
import * as Icons from '../icons';
import { CREATOR_STEPS, BRAND_STEPS } from '../../pages/public/content';
import {
  Reveal, RevealItem, fadeUp, Magnetic, motion, useReducedMotion, useSectionProgress, EASE,
} from './motion';

/**
 * The two audiences, each with its own journey.
 *
 * This was a private section inside `HomePage.jsx`. It is here because the same
 * two journeys appear on `/how-it-works` as well, and the alternative was a
 * second copy of six brand steps and six creator steps written out again — the
 * copy that then drifts is the one on the page nobody remembers to edit.
 *
 * ── One layout, everywhere ──────────────────────────────────────────────────
 *
 * Both pages show the same thing: two role cards, and **one journey at a time**
 * behind them. There was briefly a second `columns` layout for the home page,
 * with both journeys side by side, and it is gone rather than kept as an
 * option — two layouts for one section means a visitor learns the interaction
 * on one page and has to learn it again on the other, and it means every later
 * change has to be made and checked twice.
 *
 * The other journey is not rendered at all. Hiding it with CSS looks identical
 * and is not the same thing: twelve steps stay in the accessibility tree and in
 * the reader's Ctrl+F, which is precisely the wall this layout exists to avoid.
 *
 * ── The journey is a timeline, not a list ───────────────────────────────────
 *
 * On a wide screen the six steps are drawn on one continuous snake, four
 * stations in frame at a time, one of them focused. The page's own vertical
 * scroll moves the focus forward: 1–4, then 2–5, then 3–6, and after the sixth
 * the section releases and the page carries on.
 *
 * Two things about how that is built, both learned the hard way:
 *
 *  1. **The section never takes the scroll.** It is a tall spacer with a
 *     `sticky` child, so the browser is still doing ordinary scrolling and a
 *     trackpad fling, a scrollbar drag, Page Down and a screen reader's own
 *     navigation all behave. A `wheel` handler with `preventDefault` would look
 *     the same and would break every one of them.
 *  2. **Below `lg` exactly one of the two renders.** The phone gets the plain
 *     numbered list, and it is chosen in JavaScript rather than with `hidden
 *     lg:block` on both: a CSS-hidden copy still puts six more steps in the
 *     accessibility tree and in Ctrl+F.
 */

const AUDIENCES = [
  {
    key: 'brands',
    eyebrow: 'For brands',
    label: 'Brands',
    title: 'Hire on data, pay on delivery',
    lede: 'From finding the right creators to releasing payment once the work is approved.',
    steps: BRAND_STEPS,
    cta: { to: '/signup?role=brand', label: 'Start hiring creators' },
    more: { to: '/for-brands', label: 'More for brands' },
    tone: 'money',
  },
  {
    key: 'creators',
    eyebrow: 'For creators',
    label: 'Creators',
    title: 'Real offers, with the budget attached',
    lede: 'From building a profile brands can trust to getting paid the moment work is approved.',
    steps: CREATOR_STEPS,
    cta: { to: '/signup?role=creator', label: 'Join as a creator' },
    more: { to: '/for-creators', label: 'More for creators' },
    tone: 'brand',
  },
];

const ACCENT = {
  money: 'from-money-500/14 to-transparent',
  brand: 'from-brand-500/14 to-transparent',
};

/** The focused station's ring, per side. Everything else is brand violet. */
const FOCUS_FILL = { money: '#C9821D', brand: '#7C3AED' };

/* ═══════════════════════════════ the timeline ═══════════════════════════════ */

const STAGE_COUNT = 6;
const VISIBLE = 4;              // stations in frame at once
const TRACK_W = 1680;           // wider coordinate box for more breathing room
const TRACK_H = 290;
const STEP = TRACK_W / STAGE_COUNT;
const LAST_WINDOW = STAGE_COUNT - VISIBLE;

/**
 * Stations, derived rather than typed.
 *
 * `x` is one expression, so adding a stage moves every station correctly and
 * the curve below is built from the same numbers. The `0.15` offset pulls each
 * station towards the left of its slot, leaving room for the block that hangs
 * off it — centred stations put the fourth block half outside the frame.
 */
/**
 * How far into its slot a station sits. Small on purpose: the block hangs to
 * the *right* of its station, so a centred station pushes the fourth block
 * half outside the frame.
 */
const LEAD = 0.08;

const STATION_X = Array.from({ length: STAGE_COUNT }, (_, i) => Math.round(STEP * LEAD + i * STEP));

/**
 * The snake. High, low, mid — a shape, not a sine wave.
 *
 * The floor matters: a block hangs *below* its station, and the focused one is
 * the tall one (two lines of heading plus four of body). A station sitting at
 * a station too low clips its own description off the bottom of the frame.
 *
 * The floor is not a matter of taste: a focused block is up to ~252px tall
 * (two lines of heading plus six of body at 15rem), the frame is 26rem, and
 * `top = y / TRACK_H * frameHeight`. That puts the lowest usable station at
 * about y=114. A wave whose lowest station sat at 142 clipped stage four's
 * description by 56px — measured, not guessed.
 */
const STATION_Y = [104, 34, 84, 114, 48, 88];

/** The curve through the stations, as one smooth path. */
const WAVE = STATION_X.reduce((d, x, i) => {
  const y = STATION_Y[i];
  if (i === 0) return `M${x - STEP * LEAD} ${y} L${x} ${y}`;
  const px = STATION_X[i - 1];
  const py = STATION_Y[i - 1];
  const c = (x - px) * 0.5;
  return `${d} C${px + c} ${py}, ${x - c} ${y}, ${x} ${y}`;
}, '') + ` L${STATION_X[STAGE_COUNT - 1] + STEP * 0.6} ${STATION_Y[STAGE_COUNT - 1]}`;

/**
 * One station's block: number and heading always, icon and description only
 * when it is the focused one.
 *
 * The block is *not* centred on its station. The badge is pinned to the block's
 * left edge, so centring the block puts the badge half a block to the left of
 * the point it is supposed to mark — which is exactly what it did before.
 */
function Station({ step, index, focused, tone }) {
  const reduce = useReducedMotion();
  const Icon = Icons[step.icon] ?? Icons.Check;

  return (
    <motion.li
      className="absolute w-[13.5rem]"
      style={{
        left: `${(STATION_X[index] / TRACK_W) * 100}%`,
        top: `${(STATION_Y[index] / TRACK_H) * 100}%`,
        marginLeft: '-0.9rem',
      }}
      animate={reduce ? undefined : { opacity: focused ? 1 : 0.45 }}
      transition={reduce ? { duration: 0 } : { duration: 0.4, ease: EASE }}
    >
      <div className="flex items-start gap-3 pt-4">
        <motion.span
          className="w-8 h-8 rounded-full grid place-items-center shrink-0 text-[11px] font-bold tnum ring-4 ring-white shadow-sm"
          animate={reduce ? undefined : {
            backgroundColor: focused ? FOCUS_FILL[tone] : '#FFFFFF',
            color: focused ? '#FFFFFF' : '#6B6480',
            scale: focused ? 1.12 : 1,
          }}
          transition={reduce ? { duration: 0 } : { duration: 0.35, ease: EASE }}
          style={{ border: '1px solid #E8E4F0' }}
        >
          {index + 1}
        </motion.span>

        <div className="min-w-0">
          <p className={`font-display font-bold leading-snug transition-all duration-300
                         ${focused ? 'text-ink text-[18px]' : 'text-ink-soft text-[13px]'}`}>
            {/* The glyph rides with the heading, the way the phone list shows
                it — on its own line under the title it read as a stray mark. */}
            {focused && <Icon className="w-4 h-4 text-brand-600 inline-block mr-1.5 -mt-0.5" />}
            {step.title}
          </p>

          {/*
            Only the focused station carries its icon and description. The
            others are a number and a heading, which is what keeps four
            stations on screen from reading as four competing paragraphs.
          */}
          <AnimatePresence initial={false}>
            {focused && (
              <motion.div
                initial={reduce ? false : { opacity: 0, y: -6, height: 0 }}
                animate={{ opacity: 1, y: 0, height: 'auto' }}
                exit={reduce ? { opacity: 0 } : { opacity: 0, y: -6, height: 0 }}
                transition={reduce ? { duration: 0 } : { duration: 0.32, ease: EASE }}
                className="overflow-hidden"
              >
                <p className="text-[13.5px] text-muted leading-relaxed mt-2">{step.body}</p>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </motion.li>
  );
}

/**
 * The pinned timeline.
 *
 * A tall spacer with a `sticky` child. `useSectionProgress` reads the spacer's
 * own scroll, so the focus advances with the page rather than instead of it.
 */
function PinnedWave({ audience, tabs }) {
  const ref = useRef(null);
  const progress = useSectionProgress(ref, ['start start', 'end end']);
  const [focus, setFocus] = useState(0);

  /*
    A real MotionValue to fall back on, because `useTransform` needs one and
    `useSectionProgress` returns null for a visitor who asked for no motion.
    It never changes, so that visitor gets the first window, standing still.
  */
  const still = useMotionValue(0);

  useEffect(() => {
    if (!progress) return undefined;
    return progress.on('change', (v) => {
      const i = Math.min(STAGE_COUNT - 1, Math.max(0, Math.round(v * (STAGE_COUNT - 1))));
      setFocus((cur) => (cur === i ? cur : i));
    });
  }, [progress]);

  /*
    The window follows the focus one station behind, so the focused station is
    never the leftmost one in frame: 1–4 while 1 or 2 is focused, then 2–5,
    then 3–6 for the rest.
  */
  const x = useTransform(progress ?? still, (v) => {
    const stage = v * (STAGE_COUNT - 1);
    const win = Math.min(LAST_WINDOW, Math.max(0, stage - 1));
    return `${-win * (100 / STAGE_COUNT)}%`;
  });

  return (
    <div ref={ref} style={{ height: `${STAGE_COUNT * 52 + 70}vh` }}>
      {/* The toggle rides inside the pin, so it stays reachable for the whole
          length of the journey rather than scrolling away at stage one. */}
      <div className="sticky top-0 h-screen flex items-center overflow-hidden">
        <div className="w-full pt-[4.5rem]">
          <div className="max-w-4xl mx-auto mb-4">{tabs}</div>

          <div
            id={`flow-panel-${audience.key}`}
            role="tabpanel"
            aria-labelledby={`flow-tab-${audience.key}`}
            className="liquid-pane liquid-lit relative overflow-hidden rounded-[2rem] p-6 sm:p-9 shadow-[0_24px_80px_rgba(51,32,82,.08)]"
          >
            <div className={`absolute inset-x-0 top-0 h-52 bg-gradient-to-b ${ACCENT[audience.tone]} pointer-events-none`} />

            <div className="relative flex flex-col lg:flex-row lg:items-end lg:justify-between gap-5">
              <div>
                <h3 className="font-display font-extrabold text-2xl sm:text-3xl text-ink tracking-tight">
                  {audience.title}
                </h3>
                <p className="text-ink-soft mt-2 leading-relaxed max-w-2xl">{audience.lede}</p>
              </div>
              <div className="shrink-0">{FlowActions({ cta: audience.cta, more: audience.more, bare: true })}</div>
            </div>

            {/* The frame. The track inside it is wider than the frame by
                exactly the ratio of all stages to visible ones, and slides. */}
            <div className="relative mt-6 h-[26rem] overflow-hidden">
              <motion.div
                className="absolute inset-y-0 left-0"
                style={{ width: `${(STAGE_COUNT / VISIBLE) * 100}%`, x }}
                transition={{ duration: 0.6, ease: EASE }}
              >
                <svg
                  className="absolute inset-x-0 top-0 w-full h-full"
                  viewBox={`0 0 ${TRACK_W} ${TRACK_H}`}
                  preserveAspectRatio="none"
                  fill="none"
                  aria-hidden="true"
                >
                  <defs>
                    <linearGradient id={`flow-wave-${audience.key}`} x1="0" y1="0" x2="1" y2="0">
                      <stop offset="0%" stopColor="#C4B5FD" />
                      <stop offset="50%" stopColor="#8B5CF6" />
                      <stop offset="100%" stopColor="#EC4899" />
                    </linearGradient>
                  </defs>
                  {/*
                    Half-opacity on purpose. A station on a peak has its block
                    hanging below it, so the curve's descent runs straight
                    through that block's heading — at full strength it read as
                    a strikethrough. The stations themselves stay solid.
                  */}
                  <path
                    d={WAVE}
                    stroke={`url(#flow-wave-${audience.key})`}
                    strokeWidth="2"
                    strokeOpacity="0.5"
                    strokeLinecap="round"
                    vectorEffect="non-scaling-stroke"
                  />
                </svg>

                <ol className="absolute inset-0">
                  {audience.steps.map((s, i) => (
                    <Station
                      key={s.title}
                      step={s}
                      index={i}
                      focused={i === focus}
                      tone={audience.tone}
                    />
                  ))}
                </ol>
              </motion.div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ───────────────────────────── the phone's list ────────────────────────────── */

/*
  One size. This carried a `size` prop while the columns layout existed and
  needed a smaller step; with that layout gone the prop had exactly one caller
  passing one value, which is a branch that looks like a decision and is not.
*/
function FlowStep({ index, step }) {
  const Icon = Icons[step.icon] ?? Icons.Check;
  return (
    <RevealItem as="li" variants={fadeUp} className="flex gap-5">
      <span
        className="w-9 h-9 mt-0.5 rounded-full bg-white border border-line text-xs font-bold
                   text-ink-soft flex items-center justify-center shrink-0 tnum"
      >
        {index + 1}
      </span>
      <div className="min-w-0">
        <p className="font-semibold text-ink leading-snug text-base sm:text-[17px] flex items-center gap-2">
          <Icon className="w-4 h-4 text-brand-600 shrink-0" />
          {step.title}
        </p>
        <p className="text-[14.5px] text-muted mt-1 leading-relaxed max-w-2xl">
          {step.body}
        </p>
      </div>
    </RevealItem>
  );
}

function StackedFlow({ audience }) {
  const reduce = useReducedMotion();

  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={audience.key}
        id={`flow-panel-${audience.key}`}
        role="tabpanel"
        aria-labelledby={`flow-tab-${audience.key}`}
        initial={reduce ? false : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        exit={reduce ? { opacity: 0 } : { opacity: 0, y: -8 }}
        transition={reduce ? { duration: 0 } : { duration: 0.28, ease: EASE }}
        className="liquid-pane liquid-lit relative overflow-hidden rounded-xl3 mt-5 p-7 sm:p-10"
      >
        <div className={`absolute inset-x-0 top-0 h-44 bg-gradient-to-b ${ACCENT[audience.tone]} pointer-events-none`} />

        <Reveal className="relative" each={0.05}>
          <RevealItem variants={fadeUp}>
            <h3 className="font-display font-extrabold text-2xl sm:text-3xl text-ink tracking-tight">
              {audience.title}
            </h3>
          </RevealItem>
          <RevealItem variants={fadeUp}>
            <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
              <p className="text-ink-soft mt-3 leading-relaxed max-w-2xl">{audience.lede}</p>
              <div className="shrink-0">{FlowActions({ cta: audience.cta, more: audience.more, bare: true })}</div>
            </div>
          </RevealItem>

          {/*
            A rail down the left, so six steps read as one sequence rather
            than six cards. `aria-hidden` — the order is already carried by
            the `<ol>` and by the numbers.
          */}
          <ol className="relative mt-8 space-y-6 sm:space-y-7">
            <span
              className="absolute left-[18px] top-3 bottom-3 w-px bg-line pointer-events-none"
              aria-hidden="true"
            />
            {audience.steps.map((s, i) => (
              <FlowStep key={s.title} index={i} step={s} />
            ))}
          </ol>

          <FlowActions cta={audience.cta} more={audience.more} />
        </Reveal>
      </motion.div>
    </AnimatePresence>
  );
}

function FlowActions({ cta, more, bare = false }) {
  const body = (
    <>
      <Magnetic strength={5}>
        <Link to={cta.to} className="btn-liquid !px-5 !py-2.5 !text-sm shadow-[0_10px_28px_rgba(124,58,237,.18)]">{cta.label}</Link>
      </Magnetic>
      <Link
        to={more.to}
        className="link-slide text-sm font-semibold text-brand-700 inline-flex items-center gap-1"
      >
        {more.label} <Icons.ChevRight className="w-4 h-4" />
      </Link>
    </>
  );

  // Inside the pinned panel there is no `Reveal` parent to be an item of.
  return bare
    ? <div className="relative flex flex-wrap items-center gap-3">{body}</div>
    : (
      <RevealItem variants={fadeUp} className="flex flex-wrap items-center gap-3 mt-8">
        {body}
      </RevealItem>
    );
}

/* ──────────────────────────────── split layout ─────────────────────────────── */

function RoleCard({ audience, selected, onSelect }) {
  return (
    <button
      id={`flow-tab-${audience.key}`}
      role="tab"
      type="button"
      aria-selected={selected}
      aria-controls={`flow-panel-${audience.key}`}
      tabIndex={selected ? 0 : -1}
      onClick={() => onSelect(audience.key)}
      className={`group relative min-w-[148px] sm:min-w-[168px] text-left rounded-full px-5 py-3
                  border transition-all duration-300 ease-out overflow-hidden
                  focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500
                  focus-visible:ring-offset-2
                  ${selected
                    ? 'border-transparent text-white shadow-[0_12px_35px_rgba(124,58,237,.22)] -translate-y-0.5'
                    : 'bg-white/75 border-line text-ink hover:border-brand-200 hover:shadow-card hover:-translate-y-0.5'}`}
      style={selected
        ? {
            background: audience.tone === 'money'
              ? 'linear-gradient(100deg, #B4761A 0%, #E8A33D 55%, #F0BE6B 100%)'
              : 'linear-gradient(100deg, #7C3AED 0%, #A855F7 45%, #EC4899 100%)',
          }
        : undefined}
    >
      {selected && (
        <span
          className="pointer-events-none absolute inset-x-7 top-0 h-px rounded-full"
          style={{ background: 'linear-gradient(90deg, transparent, rgba(255,255,255,.95), transparent)' }}
        />
      )}
      <span className="relative flex items-center justify-center gap-2">
        <span className={`text-[10px] font-semibold tracking-[0.16em] uppercase ${selected ? 'text-white/70' : 'text-brand-600'}`}>
          For
        </span>
        <span className={`font-display font-extrabold text-base sm:text-[17px] tracking-tight ${selected ? 'text-white' : 'text-ink'}`}>
          {audience.label}
        </span>
      </span>
    </button>
  );
}

/**
 * Is there room to pin?
 */
/**
 * Is there room to pin?
 *
 * Answered in JavaScript so exactly one of the two journeys is in the document.
 * `matchMedia` with a `change` listener rather than a resize handler, because
 * the question is "which layout", not "how many pixels".
 */
function useHasRoomToPin() {
  const [roomy, setRoomy] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const sync = () => setRoomy(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  return roomy;
}

function SplitFlows() {
  const [active, setActive] = useState(AUDIENCES[0].key);
  const roomy = useHasRoomToPin();
  const audience = AUDIENCES.find((a) => a.key === active) ?? AUDIENCES[0];

  const tabs = (
    <div
      role="tablist"
      aria-label="Choose your journey"
      className="flex items-center justify-center gap-2 p-1.5 rounded-full bg-white/65 border border-line/80 shadow-[0_8px_30px_rgba(51,32,82,.06)] w-fit mx-auto backdrop-blur-md"
      onKeyDown={(e) => {
        const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
        if (!step) return;
        e.preventDefault();
        const i = AUDIENCES.findIndex((a) => a.key === active);
        const next = AUDIENCES[(i + step + AUDIENCES.length) % AUDIENCES.length];
        setActive(next.key);
        document.getElementById(`flow-tab-${next.key}`)?.focus();
      }}
    >
      {AUDIENCES.map((a) => (
        <RoleCard key={a.key} audience={a} selected={a.key === active} onSelect={setActive} />
      ))}
    </div>
  );

  /*
    `key` on the pinned timeline, so switching side rebuilds it from stage one
    rather than leaving the new journey opened at whatever stage the old one
    happened to be on.
  */
  return roomy
    ? <PinnedWave key={audience.key} audience={audience} tabs={tabs} />
    : (
      <div className="max-w-4xl mx-auto">
        {tabs}
        <StackedFlow audience={audience} />
      </div>
    );
}

/* ───────────────────────────────── the section ─────────────────────────────── */

/**
 * `ground` is the only thing either page changes about the section chrome.
 *
 * The home page needs the tinted band with rules top and bottom, because this
 * section sits between two white ones there and would otherwise run into both.
 * On `/how-it-works` it is the page's body and needs no second boundary.
 */
const GROUND = {
  bg: 'py-24 md:py-32 bg-bg border-y border-line',
  white: 'py-20 md:py-28 bg-white',
};

export default function AudienceFlows({
  eyebrow = 'Two sides, one record',
  title = 'The same platform, read from either side',
  lede,
  ground = 'bg',
}) {
  return (
    <section className={GROUND[ground] ?? GROUND.bg}>
      <div className="container-wide">
        <Reveal className="max-w-2xl mb-10 mx-auto text-center">
          <RevealItem variants={fadeUp}><p className="eyebrow">{eyebrow}</p></RevealItem>
          <RevealItem variants={fadeUp}>
            <h2 className="display-section mt-3">{title}</h2>
          </RevealItem>
          {lede && (
            <RevealItem variants={fadeUp}>
              <p className="text-ink-soft mt-5 leading-relaxed">{lede}</p>
            </RevealItem>
          )}
        </Reveal>

        <SplitFlows />
      </div>
    </section>
  );
}