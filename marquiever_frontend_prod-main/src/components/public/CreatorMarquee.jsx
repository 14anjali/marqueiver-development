import { motion, useReducedMotion } from './motion';

/**
 * The brand hero's creator wall — two columns of portraits drifting in
 * opposite directions.
 *
 * This is the brief's reference for /for-brands: a staggered collage of
 * creators beside the headline. The movement is the point. A static grid of
 * faces reads as a stock-photo band; two columns sliding past each other read
 * as a population you are looking through, which is what a marketplace hero is
 * trying to say.
 *
 * ── How the loop is seamless ────────────────────────────────────────────────
 *
 * Each column renders its list **twice** and the track travels exactly 50% of
 * its own height. At the end of the travel, copy B sits precisely where copy A
 * started, so the jump back to 0% lands on an identical frame and the seam is
 * invisible. Animating a percentage of the element — rather than a pixel count
 * — is what keeps that true at every column width and image height.
 *
 * Only `transform` is animated, so the browser composites it and never runs
 * layout. `ease: 'linear'` because any easing turns a constant drift into a
 * visible pulse once per cycle.
 *
 * ── What these images are ───────────────────────────────────────────────────
 *
 * Decoration: `alt=""`, `aria-hidden`, no names, no captions, no figures.
 * Nothing on this page claims they are creators on Marqueiver, because there
 * is no roster to claim. They are the same 480×600 derivatives the creator
 * page's closing call to action uses — about 40 KB each, against the ~2 MB
 * originals in `public/images/`.
 */

/**
 * Three columns, alternating direction, every portrait used once.
 *
 * Three rather than two because the aside is about 560px wide: at two columns
 * each card is 270px and barely two are in frame, which reads as a slideshow.
 * At three they are ~175px — the density the reference has — and the third
 * column is dropped below `lg`, where there is only room for two.
 */
const COLUMNS = [
  { items: ['c1', 'c9', 'c4', 'c9', 'c3'], direction: 'down', seconds: 46, offset: '0rem' },
  { items: ['c6', 'c2', 'c7', 'c12', 'c5'], direction: 'up', seconds: 52, offset: '-3.5rem' },
  { items: ['c8', 'c11', 'c8', 'c10'], direction: 'down', seconds: 58, offset: '2rem', wide: true },
];

function Column({ items, direction, seconds, wide, offset, reduce }) {
  // The track is two copies of the list; 50% of it is exactly one copy.
  const track = [...items, ...items];
  const travel = direction === 'down' ? ['-50%', '0%'] : ['0%', '-50%'];

  return (
    /* The start offset only matters for the first second: the columns run at
       different speeds and directions, so they fall out of step on their own.
       Without it they all begin flush and the wall opens as a tidy grid. */
    <div className={`flex-1 min-w-0 ${wide ? 'hidden lg:block' : ''}`} style={{ marginTop: offset }}>
      <motion.div
        className="flex flex-col gap-4 will-change-transform"
        animate={reduce ? undefined : { y: travel }}
        transition={reduce
          ? undefined
          : { duration: seconds, ease: 'linear', repeat: Infinity }}
      >
        {track.map((src, i) => (
          <span
            key={`${src}-${i}`}
            className="block rounded-xl2 overflow-hidden bg-lilac shadow-card ring-1 ring-white/60"
          >
            <img
              src={`/images/${src}.png`}
              alt=""
              aria-hidden="true"
              /*
                The first copy loads eagerly, the duplicate lazily. Lazy on both
                defers every card whose box sits below the fold — and their
                boxes do, because the track is laid out at full height and only
                clipped — so they popped in one by one as the track travelled.
                The duplicate costs nothing: it is the same URL, already cached.
              */
              loading={i < items.length ? 'eager' : 'lazy'}
              decoding="async"
              width="480"
              height="600"
              className="block w-full aspect-[4/5] object-cover"
            />
          </span>
        ))}
      </motion.div>
    </div>
  );
}

export default function CreatorMarquee() {
  const reduce = useReducedMotion();

  return (
    <div
      className="relative h-[22rem] sm:h-[26rem] lg:h-[32rem] overflow-hidden"
      aria-hidden="true"
    >
      {/*
        The fade is a mask rather than two gradient overlays, so it works over
        whatever the hero's light fields are doing behind it. Overlays in a
        fixed colour show up as two pale bands the moment the background moves.
      */}
      <div
        className="h-full flex gap-4"
        style={{
          maskImage: 'linear-gradient(to bottom, transparent, #000 13%, #000 87%, transparent)',
          WebkitMaskImage: 'linear-gradient(to bottom, transparent, #000 13%, #000 87%, transparent)',
        }}
      >
        {COLUMNS.map((col) => (
          <Column key={col.items[0]} {...col} reduce={reduce} />
        ))}
      </div>
    </div>
  );
}

export { COLUMNS };