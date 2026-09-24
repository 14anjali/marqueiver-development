import { FEATURES } from '../../pages/public/content';
import * as Icons from '../icons';
import {
  Reveal, RevealItem, fadeUp, useLiquidPointer,
} from './motion';

/**
 * Scope §4 — "Platform Features: creator discovery, campaign management,
 * negotiation, payments/escrow, messaging, notifications, profiles, reviews,
 * analytics, and administration."
 *
 * ── Why this used to be deliberately plain, and is not any more ─────────────
 *
 * The original note here said the icons and a hairline carried the structure
 * "so the lifecycle band above stays the loudest thing on the page". That band
 * is gone — `ProcessTimeline` came off this page — and what sits above now is
 * the two journeys, which are quiet and pinned. Nine unbordered text blocks
 * under them read as a footnote rather than as the platform's capability list,
 * and the section carried a third of a screen of unused width beside its own
 * heading.
 *
 * So: a heading row that uses its width, and real cards. The surfaces are the
 * site's existing ones — `liquid-card`, `liquid-glow`, `useLiquidPointer` —
 * the same treatment the brand page's signal cards carry, which is what makes
 * the two pages feel like one product rather than two templates.
 */
function FeatureCard({ feature }) {
  const pointer = useLiquidPointer({ tilt: 4 });
  const Icon = Icons[feature.icon];

  return (
    <article
      {...pointer}
      className="liquid-card liquid-glow group h-full p-6 relative overflow-hidden
                 will-change-transform"
    >
      {/* Two washes swapped on hover rather than one that changes colour: a
          single gradient transitioning hue reads as a flicker at this size. */}
      <div
        className="absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-brand-500/[0.07] to-transparent
                   pointer-events-none transition-opacity duration-300 group-hover:opacity-0"
      />
      <div
        className="absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-pink-500/[0.09] to-transparent
                   pointer-events-none opacity-0 transition-opacity duration-300 group-hover:opacity-100"
      />

      <div className="relative">
        {Icon && (
          <span
            className="w-11 h-11 rounded-xl2 bg-white border border-line shadow-flat grid
                       place-items-center text-brand-600 transition-colors duration-300
                       group-hover:border-brand-200 group-hover:text-pink-600"
          >
            <Icon className="w-5 h-5" />
          </span>
        )}
        <h3 className="font-display font-bold text-ink mt-5 leading-snug">{feature.title}</h3>
        <p className="text-[14px] text-ink-soft mt-2 leading-relaxed">{feature.body}</p>
      </div>
    </article>
  );
}

export default function FeatureGrid() {
  return (
    <section className="py-20 md:py-28">
      <div className="container-wide">
        <Reveal className="grid lg:grid-cols-12 gap-6 lg:gap-10 items-end">
          <div className="lg:col-span-7">
            <RevealItem variants={fadeUp}>
              <p className="eyebrow">Inside a collaboration</p>
            </RevealItem>
            <RevealItem variants={fadeUp}>
              <h2 className="display-section mt-3">
                Everything a collaboration needs, in one place
              </h2>
            </RevealItem>
          </div>
          <div className="lg:col-span-5">
            <RevealItem variants={fadeUp}>
              <p className="text-lg text-ink-soft leading-relaxed">
                Discovery, terms, payment and delivery all sit on the same record, so nothing
                depends on someone remembering what was said in a chat.
              </p>
            </RevealItem>
          </div>
        </Reveal>

        <Reveal className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 mt-10" each={0.05}>
          {FEATURES.map((f) => (
            <RevealItem key={f.title} variants={fadeUp}>
              <FeatureCard feature={f} />
            </RevealItem>
          ))}
        </Reveal>
      </div>
    </section>
  );
}