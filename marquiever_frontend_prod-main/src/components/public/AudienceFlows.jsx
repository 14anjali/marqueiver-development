import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, useMotionValue, useTransform } from 'framer-motion';
import * as Icons from '../icons';
import { CREATOR_STEPS, BRAND_STEPS } from '../../pages/public/content';
import {
  Reveal, RevealItem, fadeUp, Magnetic, motion, useReducedMotion, useSectionProgress, EASE,
} from './motion';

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

const FOCUS_FILL = { money: '#C9821D', brand: '#7C3AED' };

/* ═══════════════════════════════ the timeline ═══════════════════════════════ */

const STAGE_COUNT = 6;
const VISIBLE = 4;
const TRACK_W = 1680;
const TRACK_H = 290;
const STEP = TRACK_W / STAGE_COUNT;
const LAST_WINDOW = STAGE_COUNT - VISIBLE;
const LEAD = 0.08;

const STATION_X = Array.from({ length: STAGE_COUNT }, (_, i) => Math.round(STEP * LEAD + i * STEP));
const STATION_Y = [104, 34, 84, 114, 48, 88];

const WAVE = STATION_X.reduce((d, x, i) => {
  const y = STATION_Y[i];
  if (i === 0) return `M${x - STEP * LEAD} ${y} L${x} ${y}`;
  const px = STATION_X[i - 1];
  const py = STATION_Y[i - 1];
  const c = (x - px) * 0.5;
  return `${d} C${px + c} ${py}, ${x - c} ${y}, ${x} ${y}`;
}, '') + ` L${STATION_X[STAGE_COUNT - 1] + STEP * 0.6} ${STATION_Y[STAGE_COUNT - 1]}`;

function Station({ step, index, focused, tone }) {
  const reduce = useReducedMotion();
  const Icon = Icons[step.icon] ?? Icons.Check;

  return (
    <motion.li
      className="absolute w-[13.5rem] cursor-default"
      style={{
        left: `${(STATION_X[index] / TRACK_W) * 100}%`,
        top: `${(STATION_Y[index] / TRACK_H) * 100}%`,
        marginLeft: '-0.9rem',
      }}
      animate={reduce ? undefined : { 
        opacity: focused ? 1 : 0.35,
        scale: focused ? 1 : 0.98,
        filter: focused ? 'blur(0px)' : 'blur(0.5px)',
      }}
      transition={reduce ? { duration: 0 } : { duration: 0.5, ease: EASE }}
    >
      <div className="flex items-start gap-3 pt-4">
        <motion.span
          className="w-8 h-8 rounded-full grid place-items-center shrink-0 text-[11px] font-bold tnum ring-4 ring-white shadow-sm transition-shadow duration-300"
          animate={reduce ? undefined : {
            backgroundColor: focused ? FOCUS_FILL[tone] : '#FFFFFF',
            color: focused ? '#FFFFFF' : '#6B6480',
            scale: focused ? 1.15 : 1,
            boxShadow: focused 
              ? '0 0 0 3px rgba(124, 58, 237, 0.2), 0 8px 20px rgba(0,0,0,0.12)' 
              : '0 1px 3px rgba(0,0,0,0.08)',
          }}
          transition={reduce ? { duration: 0 } : { duration: 0.4, ease: EASE }}
          style={{ border: '1px solid #E8E4F0' }}
        >
          {index + 1}
        </motion.span>

        <div className="min-w-0">
          <p className={`font-display font-bold leading-snug transition-all duration-300
                         ${focused ? 'text-ink text-[18px]' : 'text-ink-soft text-[13px]'}`}>
            {focused && <Icon className="w-4 h-4 text-brand-600 inline-block mr-1.5 -mt-0.5" />}
            {step.title}
          </p>

          <AnimatePresence initial={false}>
            {focused && (
              <motion.div
                initial={reduce ? false : { opacity: 0, y: -4, height: 0 }}
                animate={{ opacity: 1, y: 0, height: 'auto' }}
                exit={reduce ? { opacity: 0 } : { opacity: 0, y: -4, height: 0 }}
                transition={reduce ? { duration: 0 } : { duration: 0.35, ease: EASE }}
                className="overflow-hidden"
              >
                <p className="text-[14px] text-muted leading-relaxed mt-2.5">{step.body}</p>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </motion.li>
  );
}

function PinnedWave({ audience, tabs }) {
  const ref = useRef(null);
  const progress = useSectionProgress(ref, ['start start', 'end end']);
  const [focus, setFocus] = useState(0);
  const still = useMotionValue(0);

  useEffect(() => {
    if (!progress) return undefined;
    return progress.on('change', (v) => {
      const i = Math.min(STAGE_COUNT - 1, Math.max(0, Math.round(v * (STAGE_COUNT - 1))));
      setFocus((cur) => (cur === i ? cur : i));
    });
  }, [progress]);

  const x = useTransform(progress ?? still, (v) => {
    const stage = v * (STAGE_COUNT - 1);
    const win = Math.min(LAST_WINDOW, Math.max(0, stage - 1));
    return `${-win * (100 / STAGE_COUNT)}%`;
  });

  return (
    <div ref={ref} style={{ height: `${STAGE_COUNT * 52 + 70}vh` }}>
      <div className="sticky top-0 h-screen flex items-center overflow-hidden">
<div className="w-full pt-8">
              <div className="max-w-4xl mx-auto ">{tabs}</div>

          <div
            id={`flow-panel-${audience.key}`}
            role="tabpanel"
            aria-labelledby={`flow-tab-${audience.key}`}
            className="liquid-pane liquid-lit relative overflow-hidden rounded-[2rem] p-6 sm:p-9 shadow-[0_24px_80px_rgba(51,32,82,.08)]"
          >
            <div className={`absolute inset-x-0 top-0 h-52 bg-gradient-to-b ${ACCENT[audience.tone]} pointer-events-none`} />

            <div className="relative flex flex-col lg:flex-row lg:items-end lg:justify-between gap-6">
              <div>
                <h3 className="font-display font-extrabold text-2xl sm:text-3xl text-ink tracking-tight">
                  {audience.title}
                </h3>
                <p className="text-ink-soft mt-2.5 leading-relaxed max-w-2xl">{audience.lede}</p>
              </div>
              <div className="shrink-0">{FlowActions({ cta: audience.cta, more: audience.more, bare: true })}</div>
            </div>

            <div className="relative mt-8 h-[26rem] overflow-hidden">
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
                      <stop offset="0%" stopColor="#C4B5FD" stopOpacity="0.6" />
                      <stop offset="50%" stopColor="#8B5CF6" stopOpacity="0.6" />
                      <stop offset="100%" stopColor="#EC4899" stopOpacity="0.6" />
                    </linearGradient>
                  </defs>
                  <path
                    d={WAVE}
                    stroke={`url(#flow-wave-${audience.key})`}
                    strokeWidth="2.5"
                    strokeOpacity="0.4"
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

function FlowStep({ index, step }) {
  const Icon = Icons[step.icon] ?? Icons.Check;
  return (
    <RevealItem as="li" variants={fadeUp} className="flex gap-5">
      <span
        className="w-9 h-9 mt-0.5 rounded-full bg-white border border-line text-xs font-bold
                   text-ink-soft flex items-center justify-center shrink-0 tnum shadow-sm"
      >
        {index + 1}
      </span>
      <div className="min-w-0">
        <p className="font-semibold text-ink leading-snug text-base sm:text-[17px] flex items-center gap-2">
          <Icon className="w-4 h-4 text-brand-600 shrink-0" />
          {step.title}
        </p>
        <p className="text-[14.5px] text-muted mt-1.5 leading-relaxed max-w-2xl">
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

          <ol className="relative mt-10 space-y-7 sm:space-y-8">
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
      className={`
        relative min-w-[145px] sm:min-w-[165px]
        px-6 py-3.5
        rounded-xl
        transition-colors duration-300
        focus-visible:outline-none
        focus-visible:ring-2 focus-visible:ring-brand-500/30
        ${selected ? 'text-ink' : 'text-ink-soft hover:text-ink'}
      `}
    >
      {/* Active soft background */}
      {selected && (
        <motion.span
          layoutId="active-tab-bg"
          className="absolute inset-0 rounded-xl bg-gradient-to-b from-white/90 via-white/60 to-brand-50/40"
          transition={{ duration: 0.4, ease: EASE }}
        />
      )}

      {/* Content */}
      <span className="relative z-10 flex items-baseline justify-center gap-2">
        <span className="text-[10px] font-medium tracking-[0.18em] uppercase">
          For
        </span>

        <span className="font-display font-extrabold text-[18px] tracking-tight">
          {audience.label}
        </span>
      </span>

      {/* Sliding bottom indicator */}
      {selected && (
        <motion.span
          layoutId="active-tab-indicator"
          className="absolute left-4 right-4 bottom-0 h-[2px] rounded-full"
          style={{
            background:
              audience.tone === 'money'
                ? 'linear-gradient(90deg, transparent, #C9821D 20%, #F0BE6B 50%, #C9821D 80%, transparent)'
                : 'linear-gradient(90deg, transparent, #7C3AED 20%, #EC4899 50%, #7C3AED 80%, transparent)',
          }}
          transition={{ duration: 0.5, ease: EASE }}
        />
      )}
    </button>
  );
}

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
className="
  relative flex items-center justify-center
  gap-1 sm:gap-2
  w-fit mx-auto
  p-1.5
  rounded-2xl
  bg-gradient-to-b
  from-white
  via-white/90
  to-[#F7F4FC]
  border border-white
  shadow-[0_12px_35px_rgba(51,32,82,.08)]
  backdrop-blur-md
"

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

  return roomy
    ? <PinnedWave key={audience.key} audience={audience} tabs={tabs} />
    : (
      <div className="max-w-4xl mx-auto">
        {tabs}
        <StackedFlow audience={audience} />
      </div>
    );
}

const GROUND = {
bg: 'py-16 md:py-20 bg-bg border-y border-line',
  white: 'py-15 md:py-28 bg-white',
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
        <Reveal className="max-w-2xl mx-auto text-center">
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