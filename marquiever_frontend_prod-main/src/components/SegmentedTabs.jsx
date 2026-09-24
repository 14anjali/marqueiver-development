import { motion } from 'framer-motion';
import { usePrefersReducedMotion } from '../lib/motion';

/**
 * A segmented control: two or three peers, one selected, all visible at once.
 *
 * ── Why not `FilterRail` ────────────────────────────────────────────────────
 *
 * `FilterRail` is a rail of filters — it scrolls, it can hold ten chips, and a
 * chip is a narrowing of what is already on screen. This is a different thing:
 * the options are whole experiences, there are only ever a few, and choosing
 * one replaces the page's contents. A control that can scroll its own options
 * out of view is wrong for a choice the reader has to be able to see they have.
 *
 * ── The indicator ───────────────────────────────────────────────────────────
 *
 * One element with a `layoutId`, so framer measures the old and new positions
 * and slides between them. The alternative — a background colour swapping from
 * one button to another — reads as two separate things blinking rather than as
 * one selection moving, which is the whole point of a segmented control.
 *
 * Under `prefers-reduced-motion` the slide is zero-length. The indicator still
 * moves, because where it is *is* the state; it simply arrives instantly.
 */
export default function SegmentedTabs({
  options,
  value,
  onChange,
  label = 'View',
  idPrefix = 'seg',
  className = '',
}) {
  const reduced = usePrefersReducedMotion();

  return (
    <div
      role="tablist"
      aria-label={label}
      /*
        `max-w-full` and the scroll are a floor, not the plan: a two-option
        segmented control that scrolls can hide the option nobody has chosen
        yet, which is the one thing it exists to show. `short` below is how the
        control actually fits a phone. This stops a long label pushing the
        whole page sideways if one ever arrives without a short form.
      */
      className={`inline-flex max-w-full overflow-x-auto no-scrollbar items-center gap-1 p-1
                  rounded-full bg-white border border-line shadow-flat relative ${className}`}
    >
      {options.map((o) => {
        const id = typeof o === 'string' ? o : o.id;
        const text = typeof o === 'string' ? o : o.label;
        const short = typeof o === 'string' ? null : o.short;
        const Icon = typeof o === 'string' ? null : o.icon;
        const on = value === id;

        return (
          <button
            key={id}
            role="tab"
            id={`${idPrefix}-tab-${id}`}
            aria-selected={on}
            aria-controls={`${idPrefix}-panel-${id}`}
            // The accessible name is the full label at every width, so the
            // shortened phone label never becomes what a screen reader says.
            aria-label={short ? text : undefined}
            onClick={() => onChange(id)}
            className={`relative inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm
                        font-semibold whitespace-nowrap focusable transition-colors duration-200
                        ${on ? 'text-white' : 'text-muted hover:text-ink'}`}
          >
            {on && (
              <motion.span
                layoutId={`${idPrefix}-indicator`}
                className="absolute inset-0 rounded-full bg-cta-grad shadow-flat"
                /*
                  Behind the label, not over it. `-z-10` would leave the
                  gradient behind the track's own background on Safari, so the
                  label is lifted instead.
                */
                style={{ zIndex: 0 }}
                transition={reduced
                  ? { duration: 0 }
                  : { type: 'spring', stiffness: 360, damping: 32 }}
              />
            )}
            {Icon && <Icon className="w-4 h-4 relative shrink-0" style={{ zIndex: 1 }} />}
            {short ? (
              <span className="relative" style={{ zIndex: 1 }}>
                <span className="sm:hidden">{short}</span>
                <span className="hidden sm:inline">{text}</span>
              </span>
            ) : (
              <span className="relative" style={{ zIndex: 1 }}>{text}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}