import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.INTEGRATION_MODE = 'mock';
process.env.NODE_ENV = 'test';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND = path.join(HERE, '..', '..', '..', 'frontend', 'src');

const stripComments = (s) => s
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

const read = (...p) => stripComments(readFileSync(path.join(FRONTEND, ...p), 'utf8'));

const TL = read('components', 'public', 'ProcessTimeline.jsx');
const CONTENT = read('pages', 'public', 'content.js');
const ROLES = read('pages', 'public', 'RolePages.jsx');
const ICONS = read('components', 'icons.jsx');

/**
 * The pinned ten-stage process.
 *
 * Two things are worth a test each, and neither is visible in a screenshot.
 *
 *  1. **The page's own scrolling still belongs to the page.** The pin is a tall
 *     spacer with a sticky child. A wheel handler with `preventDefault` would
 *     look identical and would quietly break keyboard paging, scrollbar drags,
 *     find-in-page and scroll restoration for everyone whose input the handler
 *     did not anticipate. That is the regression this file exists to catch.
 *  2. **The ten stages are still one list.** Each side's copy is attached to
 *     `LIFECYCLE` at build time, so twenty hand-written stages cannot drift
 *     away from the state machine one stage at a time.
 */

/* ────────────────────── the page keeps its own scrolling ───────────────────── */

test('nothing here intercepts the page’s scrolling', () => {
    /*
      `preventDefault` is checked separately, below: the side toggle's arrow-key
      handler uses it legitimately, and a blunt ban on the whole file failed on
      the one use that is correct.
    */
    for (const banned of [
        /addEventListener\(\s*['"]wheel/,
        /onWheel/,
        /addEventListener\(\s*['"]touchmove/,
        /onTouchMove/,
        /scrollTo\(/,
        /scrollIntoView\(/,
        /overflow\s*=\s*['"]hidden/,
        /document\.body\.style/,
    ]) {
        assert.doesNotMatch(TL, banned,
            `the pin must not take the page's scrolling: ${banned}`);
    }
});

test('the only preventDefault is the toggle’s arrow keys', () => {
    /*
      Arrow keys inside a tablist move between tabs and must not also scroll the
      page — that is the one place stopping the default is right. Anywhere else
      in this file it would mean the pin had started taking the page's scrolling
      for itself.
    */
    const outsideToggle = TL.slice(0, TL.indexOf('function SideToggle'))
        + TL.slice(TL.indexOf('function StageHeading'));
    assert.doesNotMatch(outsideToggle, /preventDefault/);

    const toggle = TL.slice(TL.indexOf('function SideToggle'), TL.indexOf('function StageHeading'));
    assert.equal((toggle.match(/preventDefault/g) ?? []).length, 1);
    assert.match(toggle, /const step = \{ ArrowRight: 1, ArrowLeft: -1 \}\[e\.key\];/);
    assert.match(toggle, /if \(!step\) return;/,
        'the default is only stopped once an arrow key is confirmed');
});

test('the pin is a tall spacer with a sticky child', () => {
    assert.match(TL, /sticky top-0 h-screen/);
    assert.match(TL, /height: `\$\{STAGE_COUNT \* \d+ \+ \d+\}vh`/);
    // Progress is read, not driven.
    assert.match(TL, /useScroll\(\{\s*\n?\s*target: sectionRef,/);
    assert.match(TL, /offset: \['start start', 'end end'\]/);
});

test('only transform and opacity are animated', () => {
    /*
      The rule the whole public site follows. Animating a layout property here
      would run for the length of a ten-stage pin on every frame of a scroll.
    */
    assert.doesNotMatch(TL, /animate=\{\{[^}]*(?:height|width|top|left|margin|padding):/);

    /*
      The only thing the scroll drives on the line is how much of it is drawn.
      `pathLength` is a presentation attribute, not a layout one.
    */
    assert.match(TL, /style=\{\{ pathLength: drawn \}\}/);
    assert.match(TL, /const drawn = useTransform\(progress, \[0, 1\]/);

    /*
      The window translation is a transform, and it is the only one. It is
      derived from the stage count rather than typed, so the shift per stage
      cannot drift away from the track width.
    */
    assert.match(TL, /style=\{\{ x \}\}/);
    assert.match(TL, /`\$\{-window \* \(100 \/ STAGE_COUNT\)\}%`/);
    assert.match(TL, /w-\[250%\]/);
});

/* ───────────────────────── ten stages, one source ──────────────────────────── */

test('both sides are built from LIFECYCLE, not written out again', () => {
    assert.match(CONTENT, /const buildTrack = \(side\) => LIFECYCLE\.map\(/);
    assert.match(CONTENT, /export const PROCESS_TRACKS = \{/);
    assert.match(CONTENT, /creator: buildTrack\('creator'\)/);
    assert.match(CONTENT, /brand: buildTrack\('brand'\)/);

    /*
      The stage identity — its number, its name and its deal state — comes from
      `LIFECYCLE`. A literal `stage:` or `state:` in the side copy would be the
      start of two lists that disagree.
    */
    const sideCopy = CONTENT.slice(CONTENT.indexOf('const SIDE_COPY'),
                                   CONTENT.indexOf('const buildTrack'));
    assert.doesNotMatch(sideCopy, /\bstate:/);
    assert.doesNotMatch(sideCopy, /\bstage:/);
});

test('each side has exactly ten stages, matching the ten in LIFECYCLE', () => {
    const lifecycle = CONTENT.slice(CONTENT.indexOf('export const LIFECYCLE'),
                                    CONTENT.indexOf('export const FEATURES'));
    assert.equal((lifecycle.match(/\n\s+stage: '/g) ?? []).length, 10);

    const sideCopy = CONTENT.slice(CONTENT.indexOf('const SIDE_COPY'),
                                   CONTENT.indexOf('const buildTrack'));
    const creator = sideCopy.slice(sideCopy.indexOf('creator: ['), sideCopy.indexOf('brand: ['));
    const brand = sideCopy.slice(sideCopy.indexOf('brand: ['));
    assert.equal((creator.match(/\n\s+\['/g) ?? []).length, 10, 'creator side is not ten stages');
    assert.equal((brand.match(/\n\s+\['/g) ?? []).length, 10, 'brand side is not ten stages');

    assert.match(TL, /const STAGE_COUNT = 10;/);
    /*
      The x positions are generated from the stage count and the step, so there
      can be no mismatch between the number of stages and the number of
      stations. Only the heights are a literal table.
    */
    assert.match(TL, /const STATION_X = Array\.from\(\{ length: STAGE_COUNT \}/);
    assert.equal((TL.match(/const STATION_Y = \[([^\]]+)\]/)[1].split(',')).length, 10);
});

test('every icon named by a stage exists', () => {
    /*
      `Icons[name]` on a name that does not exist renders the fallback and
      nothing says so — a typo would ship as a silently different icon.
    */
    const sideCopy = CONTENT.slice(CONTENT.indexOf('const SIDE_COPY'),
                                   CONTENT.indexOf('const buildTrack'));
    const named = [...sideCopy.matchAll(/\n\s+\['([A-Za-z]+)',/g)].map((m) => m[1]);
    assert.equal(named.length, 20);
    for (const name of new Set(named)) {
        assert.match(ICONS, new RegExp(`export const ${name}\\b`),
            `icons.jsx has no export named ${name}`);
    }
});

test('the wave is derived from the station table, not hand-tuned', () => {
    /*
      The path used to be ten literal cubic segments, re-tuned by eye whenever a
      station moved — and the ends were where it quietly stopped agreeing with
      the table it was supposed to pass through. It is computed now, so passing
      through every station is a property of the code rather than of somebody's
      attention.
    */
    assert.match(TL, /const WAVE = STATION_X\.reduce\(/);
    assert.match(TL, /`M\$\{x\} \$\{STATION_Y\[0\]\}`/);
    assert.match(TL, /\$\{x\} \$\{STATION_Y\[i\]\}`/,
        'each segment must end exactly on its station');
    assert.doesNotMatch(TL, /'C \d+ \d+, \d+ \d+, \d+ \d+',/,
        'no hand-written path segments');
});

test('the markers are positioned from the same table as the path', () => {
    assert.match(TL, /left: `\$\{\(STATION_X\[index\] \/ TRACK_W\) \* 100\}%`/);
    assert.match(TL, /top: `\$\{\(STATION_Y\[index\] \/ TRACK_H\) \* 100\}%`/);

    /*
      The block's left edge sits on the station, not its centre. It was centred
      once, and because the badge is pinned to the block's left edge the badge
      ended up 7.75rem left of the point it marks — the line visibly started to
      the right of its own first station.
    */
    assert.doesNotMatch(TL, /absolute -translate-x-1\/2 w-\[/);

    /*
      One box for the path and the markers. `TRACK_H` is also the viewBox
      height, so a wave retuned in one place cannot leave the text behind in
      the other — which is exactly what happened when the SVG was `meet`-fitted
      inside a taller panel and every marker landed on top of its own station.
    */
    assert.match(TL, /const TRACK_W = \d+;/);
    assert.match(TL, /const TRACK_H = \d+;/);
    assert.match(TL, /viewBox=\{`0 0 \$\{TRACK_W\} \$\{TRACK_H\}`\}/);
    assert.match(TL, /preserveAspectRatio="none"/);


});

/* ─────────────────────── what phones and reduced motion get ────────────────── */

test('exactly one of the pin and the rail is rendered', () => {
    /*
      `hidden lg:block` beside `lg:hidden` was the first version and is wrong
      for the reason it was wrong on the FAQ and the audience flows: both are
      then in the document, so twenty stages sit in the accessibility tree and
      in find-in-page, and a phone mounts a scroll subscription for a pin it
      will never show.
    */
    assert.doesNotMatch(TL, /className="(?:[^"]*\s)?(?:hidden lg:block|lg:hidden)/);
    assert.match(TL, /function useHasRoomToPin\(\)/);
    assert.match(TL, /matchMedia\('\(min-width: 1024px\)'\)/);
    assert.match(TL, /if \(!roomToPin \|\| reduce\) return <StageRail/);
    assert.match(TL, /return <PinnedWave/);
});

test('the media query is listened to, not read once', () => {
    // A window dragged across the breakpoint must swap, not keep what mounted.
    assert.match(TL, /mq\.addEventListener\('change', apply\)/);
    assert.match(TL, /mq\.removeEventListener\('change', apply\)/);
});

test('reduced motion gets the rail, not a faster pin', () => {
    assert.match(TL, /useReducedMotion/);
    assert.match(TL, /!roomToPin \|\| reduce/);
});

test('the rail carries the same ten stages, from the same source', () => {
    const rail = TL.slice(TL.indexOf('function StageRail'), TL.indexOf('function useHasRoomToPin'));
    assert.match(rail, /PROCESS_TRACKS\[side\]/);
    assert.match(rail, /track\.map\(\(stage\)/);
    assert.doesNotMatch(rail, /\bbody: '/, 'the rail must not restate the copy');
});

/* ───────────────────────────── states and controls ─────────────────────────── */

test('four stations are in frame at a time, of ten', () => {
    /*
      The requirement, and the thing the first version got wrong: it rendered
      one card and left the other nine at `opacity-0`, which is a carousel
      wearing a wave. Every stage is legible at all times now; `active` changes
      contrast and scale, nothing more.
    */
    assert.match(TL, /const VISIBLE = 4;/);
    /*
      The window is clamped at both ends, so the first stage is never pushed
      off the left and the last window is 7–10 rather than one that leaves the
      tenth half off the right.
    */
    assert.match(TL, /const LAST_WINDOW = STAGE_COUNT - VISIBLE;/);
    assert.match(TL, /Math\.min\(LAST_WINDOW, Math\.max\(0, stage - 1\)\)/);

    // Every station is still rendered — the frame clips, nothing is unmounted.
    assert.match(TL, /track\.map\(\(stage, i\) => \(/);
    assert.match(TL, /<Station\b/);
    assert.match(TL, /active=\{i === active\}/);
    assert.match(TL, /done=\{i < active\}/);
    assert.doesNotMatch(TL, /opacity-0 translate-y-3/);

    // Three levels: the focused station, the ones passed, and the ones ahead.
    assert.match(TL, /: done/);
    assert.match(TL, /bg-white\/\[0\.06\] text-white\/45/);

    /*
      Each station carries its own words now — there is room for them at four
      per frame, which is the whole reason for showing four.
    */
    assert.equal((TL.match(/\{stage\.body\}/g) ?? []).length, 2,
        'one on the station, one in the rail — no more');
    assert.doesNotMatch(TL, /function StageDetail\(/);
});

test('the money stages are marked in the site’s money colour', () => {
    assert.match(TL, /stage\.money\s*\n?\s*\? 'bg-money-500 text-ink ring-money-200\/40'/);
    assert.match(TL, /stage\.money \? 'bg-money-500\/60 text-ink' : 'bg-brand-600\/55 text-white'/);
});

test('the side toggle is a real tablist, keyboard included', () => {
    assert.match(TL, /role="tablist"/);
    assert.match(TL, /role="tab"/);
    assert.match(TL, /role="tabpanel"/);
    assert.match(TL, /aria-selected=\{selected\}/);
    assert.match(TL, /tabIndex=\{selected \? 0 : -1\}/);
    assert.match(TL, /ArrowRight: 1, ArrowLeft: -1/);
});

test('the counter and progress line are gone', () => {
    /*
      Removed on request. What tells the reader where they are now is the lit
      part of the line itself and the stage number in the detail block, which
      is the same information without a second widget saying it.
    */
    assert.doesNotMatch(TL, /\/ \{STAGE_COUNT\}/);
    assert.doesNotMatch(TL, /Keep scrolling to move through the stages/);
    assert.doesNotMatch(TL, /scaleX: drawn/);
    // The stage number still appears, once, on the station itself.
    assert.match(TL, /Stage \{stage\.n\}/);
    // And a scroll hint, which is the only thing saying the pin advances.
    assert.match(TL, /Scroll to explore/);
});

test('the heading, the sentence and the toggle never move', () => {
    /*
      They are inside the pinned frame, above the line, and nothing about the
      scroll touches them — only the drawn length, the lit station and the one
      block of words change.
    */
    const frame = TL.slice(TL.indexOf('function PinnedWave'), TL.indexOf('function StageRail'));
    assert.match(frame, /<StageHeading side=\{side\} \/>/);
    assert.match(frame, /<SideToggle active=\{side\} onSelect=\{onSide\} \/>/);
    assert.ok(frame.indexOf('<StageHeading') < frame.indexOf('id="process-panel"'),
        'the heading sits above the panel that changes');
});

/* ─────────────────────────────── where it is used ──────────────────────────── */

test('it replaces the old static track rather than sitting beside it', () => {
    assert.match(ROLES, /import ProcessTimeline from '\.\.\/\.\.\/components\/public\/ProcessTimeline'/);
    assert.match(ROLES, /<ProcessTimeline \/>/);
    assert.match(ROLES, /<ProcessTimeline side="brand" \/>/);
    assert.doesNotMatch(ROLES, /<LifecycleTrack/);
    assert.doesNotMatch(ROLES, /import LifecycleTrack/);
});

test('the brand page opens on the brand’s side', () => {
    const brandPage = ROLES.slice(ROLES.indexOf('export function ForBrandsPage'),
                                  ROLES.indexOf('export function HowItWorksPage'));
    assert.match(brandPage, /<ProcessTimeline side="brand" \/>/);
    assert.match(TL, /side: initial = 'creator'/);
});

test('the section reuses the site’s vocabulary rather than inventing one', () => {
    for (const cls of ['liquid-stage--ink', 'liquid-tile-ink',
                       'container-wide', 'display-section', 'eyebrow']) {
        assert.match(TL, new RegExp(cls), `${cls} should be reused`);
    }
    assert.doesNotMatch(TL, /<style>/);
    assert.doesNotMatch(TL, /createPortal/);
});