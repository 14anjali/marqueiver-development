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

const FLOWS = read('components', 'public', 'AudienceFlows.jsx');
const HOME = read('pages', 'public', 'HomePage.jsx');
const ROLES = read('pages', 'public', 'RolePages.jsx');
const CONTENT = read('pages', 'public', 'content.js');

/**
 * One set of steps, two journeys, one layout, two pages.
 *
 * The brief's requirement is that a brand and a creator can each read their own
 * journey without reading the other's. That is a property of what the page
 * *renders*, not of how it is styled — a version that renders both and hides
 * one is the same wall of twelve steps to a screen reader and to Ctrl+F, so it
 * is the rendering that is pinned here.
 *
 * Two more properties go with it:
 *
 *  - **One layout.** The home page and `/how-it-works` show the same section
 *    with the same interaction. A second layout behind a prop is a thing a
 *    visitor has to learn twice and a change has to be checked twice.
 *  - **One copy of the steps.** A paste of six brand steps onto the second page
 *    would pass every visual check and go stale the first time the first page
 *    is edited.
 */

/* ──────────────────────────── one source of steps ──────────────────────────── */

test('the steps live in content.js and are not restated in the component', () => {
    assert.match(FLOWS, /import \{ CREATOR_STEPS, BRAND_STEPS \} from '\.\.\/\.\.\/pages\/public\/content'/);

    /*
      No step prose inside the component. `body:` entries here would be a second
      copy of the journeys, which is the failure this extraction exists to
      prevent.
    */
    /*
      `\n\s+body: '` was the first attempt and it only caught a pasted array
      formatted one property per line — `{ body: '…' }` on one line slipped
      straight past it. Any `body:` string literal in this file is a second
      copy of the journeys, however it is laid out.
    */
    assert.doesNotMatch(FLOWS, /\bbody:\s*'/,
        'step copy belongs in content.js, not in the component');

    // Six a side, still.
    const creator = CONTENT.slice(CONTENT.indexOf('export const CREATOR_STEPS'),
                                  CONTENT.indexOf('export const BRAND_STEPS'));
    // Bounded by the next export, not by `FEATURES` — the brand page's own
    // lists (`BRAND_DISCOVERY`, `BRAND_SIGNALS`, `BRAND_CAMPAIGN_FLOW`) now sit
    // between the two, and counting through them counted their titles too.
    const brand = CONTENT.slice(CONTENT.indexOf('export const BRAND_STEPS'),
                                CONTENT.indexOf('export const BRAND_DISCOVERY'));
    assert.equal((creator.match(/\n\s+title: '/g) ?? []).length, 6);
    assert.equal((brand.match(/\n\s+title: '/g) ?? []).length, 6);
});

test('the home page uses the shared section rather than its own copy', () => {
    assert.match(HOME, /import AudienceFlows from '\.\.\/\.\.\/components\/public\/AudienceFlows'/);
    assert.match(HOME, /<AudienceFlows \/>/);

    /*
      The old private `Audiences`/`AudienceColumn` must be gone, not merely
      unused — a dead second implementation is the one a later edit lands in.
    */
    assert.doesNotMatch(HOME, /function Audiences\(/);
    assert.doesNotMatch(HOME, /function AudienceColumn\(/);
    assert.doesNotMatch(HOME, /CREATOR_STEPS|BRAND_STEPS/,
        'the home page no longer needs the step arrays');
});

test('the step row is written once, and takes no size branch', () => {
    /*
      Counting `function FlowStep(` was the first attempt and it missed what
      matters: a second step row can be written inline in either layout, under
      any name or none. What identifies one is its markup — a list item and a
      numbered marker — so that is what is counted.
    */
    assert.equal((FLOWS.match(/as="li"/g) ?? []).length, 1,
        'there is more than one step-row implementation in this file');
    /*
      Two step markers, and exactly two: the pinned timeline's station and the
      phone's list row. A third would mean a step row written inline somewhere.
    */
    assert.equal((FLOWS.match(/\{index \+ 1\}/g) ?? []).length, 2,
        'there is a third step marker in this file');
    assert.equal((FLOWS.match(/btn-liquid/g) ?? []).length, 1,
        'there is more than one actions row in this file');

    assert.equal((FLOWS.match(/function FlowStep\(/g) ?? []).length, 1);
    assert.equal((FLOWS.match(/function FlowActions\(/g) ?? []).length, 1);
    /*
      The `size` prop had one caller passing one value once the columns layout
      went — a branch that looks like a decision and is not.
    */
    assert.doesNotMatch(FLOWS, /size = 'sm'|size="lg"/);
});

/* ───────────────────────────── the pinned timeline ─────────────────────────── */

test('the timeline shows a window of four of the six stages', () => {
    assert.match(FLOWS, /const STAGE_COUNT = 6;/);
    assert.match(FLOWS, /const VISIBLE = 4;/);
    assert.match(FLOWS, /const LAST_WINDOW = STAGE_COUNT - VISIBLE;/);

    /*
      The window follows the focus one station behind, clamped at both ends:
      1–4 while 1 or 2 is focused, then 2–5, then 3–6 to the finish. Without
      the clamp the track runs past its own last stage and the frame empties.
    */
    assert.match(FLOWS, /Math\.min\(LAST_WINDOW, Math\.max\(0, stage - 1\)\)/);
    assert.match(FLOWS, /width: `\$\{\(STAGE_COUNT \/ VISIBLE\) \* 100\}%`/);
});

test('the stations and the curve come from one table', () => {
    /*
      `STATION_X` is one expression and `WAVE` is built from it, so the curve
      cannot drift away from the points it is supposed to pass through. Typed
      out separately they disagreed, invisibly in code and obviously on screen.
    */
    assert.match(FLOWS, /const STATION_X = Array\.from\(\{ length: STAGE_COUNT \}/);
    assert.match(FLOWS, /const WAVE = STATION_X\.reduce\(/);
    assert.equal((FLOWS.match(/const STATION_Y = \[[^\]]*\]/g) ?? []).length, 1);

    const ys = FLOWS.match(/const STATION_Y = \[([^\]]*)\]/)[1]
        .split(',').map((n) => Number(n.trim()));
    assert.equal(ys.length, 6, 'one y per stage');
    /*
      The floor matters. A block hangs below its station and the focused one is
      the tall one; a station too far down clipped stage six's description off
      the bottom of the frame.
    */
    assert.ok(Math.max(...ys) <= 130, `a station sits too low for its block: ${Math.max(...ys)}`);
});

test('only the focused stage carries its icon and description', () => {
    const station = FLOWS.slice(FLOWS.indexOf('function Station('),
                                FLOWS.indexOf('function PinnedWave('));
    // Number and heading are unconditional; the rest is behind `focused`.
    assert.match(station, /\{index \+ 1\}/);
    assert.match(station, /\{step\.title\}/);
    assert.match(station, /\{focused && <Icon/);
    assert.match(station, /\{focused && \(/);
    assert.match(station.slice(station.indexOf('{focused && (')), /\{step\.body\}/);
});

test('the section never takes the page’s scroll', () => {
    /*
      A tall spacer with a `sticky` child, driven by `useSectionProgress`. A
      `wheel` handler with `preventDefault` would look identical and would
      break a trackpad fling, a scrollbar drag, Page Down and a screen
      reader's own navigation.
    */
    assert.match(FLOWS, /useSectionProgress\(ref, \['start start', 'end end'\]\)/);
    assert.match(FLOWS, /sticky top-0 h-screen/);
    assert.match(FLOWS, /height: `\$\{STAGE_COUNT \* \d+ \+ \d+\}vh`/);
    assert.doesNotMatch(FLOWS, /onWheel|'wheel'/);
    assert.doesNotMatch(FLOWS, /overscroll/);
});

test('the toggle rides inside the pin, and switching rebuilds the journey', () => {
    // The tabs are handed to the pinned panel rather than left above the
    // spacer, so they do not scroll away at stage one.
    assert.match(FLOWS, /<PinnedWave key=\{audience\.key\} audience=\{audience\} tabs=\{tabs\} \/>/);
    assert.match(FLOWS, /function PinnedWave\(\{ audience, tabs \}\)/);
    assert.match(FLOWS, /\{tabs\}/);
});

test('every stage icon is a glyph that exists', () => {
    const icons = read('components', 'icons.jsx');
    const named = [...CONTENT.matchAll(/icon: '([A-Za-z]+)'/g)].map((m) => m[1]);
    assert.ok(named.length >= 12, 'both journeys should name an icon per step');
    for (const name of new Set(named)) {
        assert.ok(
            icons.includes(`export const ${name}`),
            `content.js names an icon "${name}" that components/icons.jsx does not export`,
        );
    }
});

test('the step titles and bodies were not rewritten for the timeline', () => {
    /*
      The timeline was a layout change. `icon` was added; not a word of the
      journeys moved. These four are the first and last step of each side.
    */
    assert.match(CONTENT, /title: 'Set up your brand profile',/);
    assert.match(CONTENT, /title: 'Approve, request changes, or dispute',/);
    assert.match(CONTENT, /title: 'Build a profile that reflects real numbers',/);
    assert.match(CONTENT, /title: 'Get paid on approval',/);

    // And the bodies, which a title check alone leaves wide open.
    assert.match(CONTENT, /body: 'Company details, industry, size, founded year and what you are looking for\. Creators see who they would be working with before they accept\.',/);
    assert.match(CONTENT, /body: 'Review submitted deliverables and approve to release payment, send revision notes, or raise a dispute for the Marqueiver team to resolve\.',/);
    assert.match(CONTENT, /body: 'Add your categories, languages, bio and rate card\./);
    assert.match(CONTENT, /body: 'Approved deliverables release the escrowed payout to your wallet, and the completed campaign becomes a review on your profile\.',/);
});

/* ─────────────────────────── one journey at a time ─────────────────────────── */

test('the section renders the selected journey only', () => {
    /*
      The requirement. `audience.steps.map` is one journey; a regression to
      `AUDIENCES.map(... steps.map ...)` inside the panel puts both on the page
      whatever the styling says.
    */
    assert.match(FLOWS, /const audience = AUDIENCES\.find\(/);

    const panel = FLOWS.slice(FLOWS.indexOf('role="tabpanel"'));
    const body = panel.slice(0, panel.indexOf('</AnimatePresence>'));
    assert.match(body, /audience\.steps\.map\(/);
    assert.doesNotMatch(body, /AUDIENCES\.map/,
        'the panel must render one journey, not both');
    assert.doesNotMatch(body, /className="(?:[^"]*\s)?hidden(?:\s|")/,
        'the other journey must be unrendered, not visually hidden');
});

test('there is exactly one layout, on both pages', () => {
    /*
      The second layout is gone, not kept behind a prop. Two layouts for one
      section is an interaction a visitor learns twice and a change that has to
      be checked twice.
    */
    /*
      `/variant/` was the first attempt and it matched `variants={fadeUp}` —
      the motion prop this file uses on every revealed element. What must be
      gone is a `variant` prop: its default here, and any caller passing one.
    */
    assert.doesNotMatch(FLOWS, /variant\s*=\s*'|variant\s*===/);
    assert.doesNotMatch(FLOWS, /AudienceColumn/);
    assert.doesNotMatch(HOME, /variant="/);
    assert.doesNotMatch(ROLES, /variant="/);
    // One `<section>`, one role picker.
    assert.equal((FLOWS.match(/role="tablist"/g) ?? []).length, 1);
    assert.equal((FLOWS.match(/<section/g) ?? []).length, 1);

    /*
      Two panels in the source — the pinned timeline and the phone's list —
      and never both in the document. The choice is made in JavaScript, not
      with `hidden lg:block` on both: a CSS-hidden copy still puts six more
      steps in the accessibility tree and in Ctrl+F, which is the wall this
      section exists to avoid.
    */
    assert.equal((FLOWS.match(/role="tabpanel"/g) ?? []).length, 2);
    assert.match(FLOWS, /matchMedia\('\(min-width: 1024px\)'\)/);
    assert.match(FLOWS, /roomy\s*\n?\s*\?\s*<PinnedWave/);
    assert.doesNotMatch(FLOWS, /hidden lg:block/);
    // Both pages render the same component.
    assert.match(HOME, /<AudienceFlows \/>/);
    assert.match(ROLES, /<AudienceFlows\n/);
});

test('the home page keeps its own framing, and the default is its copy', () => {
    /*
      Only the sentence above the cards differs, and it has to: on
      `/how-it-works` it points at the lifecycle track directly above it, and on
      the home page there is nothing above it to point at.
    */
    assert.match(FLOWS, /title = 'The same platform, read from either side'/);
    assert.match(FLOWS, /eyebrow = 'Two sides, one record'/);
    // The home page passes nothing, so it gets exactly that.
    assert.match(HOME, /<AudienceFlows \/>/);
    assert.match(ROLES, /title="Pick your side of the collaboration"/);
});

test('the role picker is a real tablist, keyboard included', () => {
    assert.match(FLOWS, /role="tablist"/);
    assert.match(FLOWS, /role="tab"/);
    assert.match(FLOWS, /role="tabpanel"/);
    assert.match(FLOWS, /aria-selected=\{selected\}/);
    assert.match(FLOWS, /tabIndex=\{selected \? 0 : -1\}/);
    assert.match(FLOWS, /ArrowRight/);
});

test('both journeys are reachable and named for the audience', () => {
    const keys = [...FLOWS.matchAll(/\n\s+key: '(brands|creators)'/g)].map((m) => m[1]);
    assert.deepEqual(keys, ['brands', 'creators']);
    assert.match(FLOWS, /label: 'Brands'/);
    assert.match(FLOWS, /label: 'Creators'/);
    // Each side keeps its own calls to action.
    assert.match(FLOWS, /to: '\/signup\?role=brand'/);
    assert.match(FLOWS, /to: '\/signup\?role=creator'/);
    assert.match(FLOWS, /to: '\/for-brands'/);
    assert.match(FLOWS, /to: '\/for-creators'/);
});

/* ──────────────────────────── the how-it-works page ────────────────────────── */

test('the how-it-works page carries the flows as its body', () => {
    const page = ROLES.slice(ROLES.indexOf('export function HowItWorksPage'));
    assert.match(page, /<AudienceFlows\n\s+ground="white"/);
    // Directly under the head now — the shared ten-stage track that used to
    // sit between them is gone from the site.
    assert.ok(page.indexOf('<AudienceFlows') < page.indexOf('<FeatureGrid'),
        'each side’s journey comes before the feature grid');
});

test('the page head is the brief’s copy, and the count claim is gone', () => {
    const page = ROLES.slice(ROLES.indexOf('export function HowItWorksPage'));
    assert.match(page, /title="Every collaboration follows a clear, structured journey\."/);
    assert.match(page,
        /lede="From discovery to payout, every campaign stays organised, transparent and on record\."/);
    assert.match(page, /badge="The Marqueiver flow"/);

    /*
      Scoped to the head. A bare "no `stages`" over the whole page used to pass
      and now would not — the flows section below it says "The stages above",
      which is a reference to the track, not a count aimed at the reader.
    */
    const head = page.slice(page.indexOf('<PageHead'), page.indexOf('<AudienceFlows'));
    assert.doesNotMatch(head, /stages/,
        'the head no longer counts stages at the reader');
});

test('the ten-stage track is told nowhere, not twice', () => {
    /*
      Two components once told the same ten stages — `LifecycleTrack` as a
      static list, then `ProcessTimeline` as a pinned wave. Both are gone, at
      the product's instruction, and each side's journey is what this page
      says now. Asserted across the whole file, not just this page, because a
      second telling reintroduced on the brand page would be the same fault.
    */
    assert.doesNotMatch(ROLES, /<LifecycleTrack/);
    assert.doesNotMatch(ROLES, /<ProcessTimeline/);
    assert.doesNotMatch(ROLES, /from '\.\.\/\.\.\/components\/public\/ProcessTimeline'/);
});

test('reduced motion is honoured rather than merely shortened', () => {
    assert.match(FLOWS, /useReducedMotion/);
    assert.match(FLOWS, /initial=\{reduce \? false : \{ opacity: 0, y: 12 \}\}/);
    assert.match(FLOWS, /transition=\{reduce \? \{ duration: 0 \}/);
});

test('the section reuses the site’s surfaces rather than inventing one', () => {
    for (const cls of ['liquid-tile', 'liquid-pane', 'liquid-lit', 'container-wide',
                       'display-section', 'eyebrow', 'btn-liquid', 'link-slide']) {
        assert.match(FLOWS, new RegExp(cls), `${cls} should be reused, not replaced`);
    }
    assert.doesNotMatch(FLOWS, /createPortal/);
});