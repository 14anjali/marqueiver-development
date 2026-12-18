import { useEffect, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import * as Icons from '../icons';
import { LIFECYCLE } from '../../pages/public/content';
import { motion, useReducedMotion, EASE } from './motion';

/**
 * The How It Works hero's aside — the collaboration record, playing.
 *
 * The page's claim is that every campaign moves through one structured
 * journey. A static illustration can only assert that; this shows it, by
 * stepping through the journey while you read the sentence next to it.
 *
 * ── Why it is built on `LIFECYCLE` rather than its own list ─────────────────
 *
 * Every field on screen is read from the same array the rest of the site
 * reads: the stage number and name, the side whose move it is, the stage's
 * own sentence, whether messaging is open at that point, and which stages
 * move money. A second hand-written list would be a marketing animation that
 * drifts away from the product the first time a stage changes — and nobody
 * checks a loop for accuracy.
 *
 * `chat` in particular is a real enforced rule (`messaging.policy.js` opens
 * chat from `in_progress` onward), and it is one of the more surprising things
 * about the product, so the preview says it out loud on every stage rather
 * than hiding it in the FAQ.
 *
 * ── Motion ──────────────────────────────────────────────────────────────────
 *
 * One stage every `DWELL` ms. The card cross-fades with `mode="wait"`, so two
 * stages are never on screen together — a dissolve between two different
 * stage names reads as a glitch rather than as a transition. The rail fills
 * with a spring so the progress feels driven rather than ticked.
 *
 * With reduced motion the loop does not run at all: the card holds stage one,
 * every transition is zero-length, and nothing moves. Not "slower" — stopped.
 */

/** How long a stage holds. Long enough to read the sentence under it. */
const DWELL = 2900;

/**
 * A glyph per stage. `LIFECYCLE` carries no icon field — it is the state
 * machine's public copy, not presentation — so the mapping lives here, keyed
 * by the stage name it labels.
 *
 * It replaced a single tick used on every stage: a check mark beside the word
 * "Negotiate" says that step is done, which is the opposite of what the card
 * is showing.
 */
const STAGE_ICON = {
  Discover: 'Search',
  Invite: 'Send',
  Negotiate: 'Handshake',
  Agree: 'Check',
  'Fund collaboration': 'ShieldCheck',
  'Campaign active': 'Grid',
  Deliver: 'Image',
  'Approve or revise': 'Sparkle',
  Payout: 'Wallet',
  Review: 'Star',
};

const ACTOR_TONE = {
  Brand: 'bg-brand-50 text-brand-700 border-brand-100',
  Creator: 'bg-jade-50 text-jade-700 border-jade-100',
  Both: 'bg-lilac text-ink-soft border-line',
  System: 'bg-white text-muted border-line',
};

export default function JourneyPreview() {
  const reduce = useReducedMotion();
  const [i, setI] = useState(0);

  useEffect(() => {
    if (reduce) return undefined;
    const id = setInterval(() => setI((n) => (n + 1) % LIFECYCLE.length), DWELL);
    return () => clearInterval(id);
  }, [reduce]);

  const stage = LIFECYCLE[i];
  const pct = ((i + 1) / LIFECYCLE.length) * 100;
  const Glyph = Icons[STAGE_ICON[stage.stage]] ?? Icons.Check;

  return (
    <div className="liquid-pane liquid-lit rounded-xl3 p-6 sm:p-7 relative overflow-hidden">
      {/* The wash follows the stage, so the card has somewhere warm to move. */}
      <motion.div
        className="pointer-events-none absolute -top-24 -right-16 w-72 h-72 rounded-full"
        style={{
          background: stage.money
            ? 'radial-gradient(circle, rgba(232,163,61,.28) 0%, transparent 68%)'
            : 'radial-gradient(circle, rgba(139,92,246,.26) 0%, transparent 68%)',
          filter: 'blur(50px)',
        }}
        animate={reduce ? undefined : { opacity: [0.7, 1, 0.7] }}
        transition={reduce ? undefined : { duration: DWELL / 1000, ease: EASE, repeat: Infinity }}
        aria-hidden="true"
      />

      <div className="relative">
        <div className="flex items-center justify-between">
          <p className="eyebrow">The record</p>
          <p className="text-[11px] font-semibold tnum text-muted">
            <span className="text-ink">{String(stage.n).padStart(2, '0')}</span>
            {' / '}
            {LIFECYCLE.length}
          </p>
        </div>

        {/*
          `mode="wait"` — the outgoing stage finishes leaving before the next
          arrives. Overlapped, two stage names dissolve through each other and
          the card reads as broken for about 200ms, ten times a minute.
        */}
        {/*
          The reserved height is measured, not guessed: the tallest stage
          renders at 12.63rem on a phone, 9.69rem in the single wide column a
          tablet gets, and 11.19rem in the 5-of-12 aside from `lg` up. Reserving
          one height for all three left a tablet with nearly three rem of empty
          card under the copy. Each step keeps roughly a rem of slack so a font
          fallback cannot make a stage jump the card.
        */}
        <div className="mt-5 min-h-[13.5rem] sm:min-h-[10.5rem] lg:min-h-[12.25rem]">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={stage.n}
              initial={reduce ? false : { opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduce ? { opacity: 0 } : { opacity: 0, y: -10 }}
              transition={reduce ? { duration: 0 } : { duration: 0.42, ease: EASE }}
            >
              <div className="flex items-center gap-3">
                <span
                  className={`w-11 h-11 rounded-xl2 grid place-items-center shrink-0 text-white
                              ${stage.money ? 'bg-money-600' : 'bg-brand-grad'} shadow-raised`}
                >
                  <Glyph className="w-5 h-5" />
                </span>

                <span
                  className={`inline-flex items-center px-2.5 py-1 rounded-full border text-[11px]
                              font-semibold ${ACTOR_TONE[stage.actor] ?? ACTOR_TONE.Both}`}
                >
                  {stage.actor}
                </span>

                <span
                  className={`inline-flex items-center gap-1.5 text-[11px] font-medium
                              ${stage.chat ? 'text-jade-600' : 'text-muted'}`}
                >
                  {stage.chat
                    ? <Icons.Send className="w-3.5 h-3.5" />
                    : <Icons.Lock className="w-3.5 h-3.5" />}
                  {stage.chat ? 'Chat open' : 'Chat locked'}
                </span>
              </div>

              <h2 className="font-display font-extrabold text-2xl sm:text-[1.75rem] text-ink mt-5 tracking-tight">
                {stage.stage}
              </h2>
              <p className="text-[14.5px] text-ink-soft mt-3 leading-relaxed">{stage.body}</p>
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Ten segments, one per stage: the shape of the journey, at a glance. */}
        <div className="mt-6" aria-hidden="true">
          <div className="flex gap-1.5">
            {LIFECYCLE.map((s, idx) => (
              <span
                key={s.n}
                className="h-1.5 flex-1 rounded-full overflow-hidden bg-line"
              >
                <motion.span
                  className={`block h-full rounded-full ${s.money ? 'bg-money-500' : 'bg-brand-500'}`}
                  initial={false}
                  animate={{ scaleX: idx <= i ? 1 : 0 }}
                  style={{ originX: 0 }}
                  transition={reduce
                    ? { duration: 0 }
                    : { type: 'spring', stiffness: 260, damping: 28 }}
                />
              </span>
            ))}
          </div>

          <div className="flex items-center justify-between mt-3">
            <p className="text-[11px] text-muted">Discover → Review</p>
            <p className="text-[11px] font-semibold text-muted tnum">{Math.round(pct)}%</p>
          </div>
        </div>
      </div>
    </div>
  );
}