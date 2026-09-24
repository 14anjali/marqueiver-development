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

const SECTIONS = read('components', 'public', 'BrandSections.jsx');
const CONTENT = read('pages', 'public', 'content.js');
const ROLES = read('pages', 'public', 'RolePages.jsx');

const BRAND_PAGE = ROLES.slice(
    ROLES.indexOf('export function ForBrandsPage'),
    ROLES.indexOf('export function HowItWorksPage'),
);

const block = (from, to) => CONTENT.slice(CONTENT.indexOf(from), CONTENT.indexOf(to));

/**
 * /for-brands — the brief's five sections, in the brief's words.
 *
 * Same shape as `creator-page.test.js`, for the same reason: marketing copy has
 * no compiler and no runtime, so a word changed here is caught by nothing
 * unless something checks it, and this page's wording was supplied section by
 * section.
 *
 * Beyond the copy, three things are pinned because they are easy to undo by
 * accident and expensive to notice:
 *
 *  1. The page must not go back to rendering `BRAND_STEPS` — the six-step
 *     platform summary the home page and /how-it-works already carry.
 *  2. The closing call to action must not offer a brand the creator's button.
 *  3. Nothing on the page may print an invented figure about a creator. A
 *     mocked "48.2K followers · 4.7% engagement" would be a number this
 *     platform made up about a creator who does not exist, on the page that
 *     sells verified audience data.
 */

/* ──────────────────────────────── hero ─────────────────────────────────────── */

test('the hero is the brief’s', () => {
    assert.match(BRAND_PAGE, /title="Find the creators your brand actually needs\."/);
    assert.match(
        BRAND_PAGE,
        /lede="Discover creators by niche, audience, location, language, and more—then find the ones that truly fit your campaign\."/,
    );
    assert.match(BRAND_PAGE, /primary="\/signup\?role=brand"/);
    assert.match(BRAND_PAGE, /primaryLabel="Join as a brand"/);
});

/* ───────────────────────────── creator discovery ───────────────────────────── */

test('discovery is the brief’s four steps, in order', () => {
    const b = block('export const BRAND_DISCOVERY', 'export const BRAND_SIGNALS');

    assert.deepEqual(
        [...b.matchAll(/title: '([^']+)'/g)].map((m) => m[1]),
        ['Search', 'Understand', 'Shortlist', 'Connect'],
    );
    assert.deepEqual(
        [...b.matchAll(/body: '([^']+)'/g)].map((m) => m[1]),
        [
            'Find creators by niche, platform, language, location and budget.',
            'See their content, audience, performance, brand fit and rates.',
            'Compare creators and build your campaign-ready shortlist.',
            'Send your brief and start the collaboration.',
        ],
    );
    // The numbers are shown, so they must be the numbers the brief gives.
    assert.deepEqual([...b.matchAll(/n: '(\d+)'/g)].map((m) => m[1]), ['01', '02', '03', '04']);
});

test('the discovery section carries the brief’s heading', () => {
    assert.match(SECTIONS, /From thousands of creators to your right shortlist\./);
    assert.match(SECTIONS, /eyebrow">Creator discovery</);
});

test('every filter chip names a filter discovery actually accepts', () => {
    const from = SECTIONS.indexOf('const FILTERS = [');
    const to = SECTIONS.indexOf('function SearchPanel()');
    assert.ok(from > -1 && to > from, 'could not isolate the filter rail');
    const named = [...SECTIONS.slice(from, to).matchAll(/'([^']+)'/g)].map((m) => m[1]);
    assert.ok(named.length >= 5, 'the filter rail should show the real search vocabulary');

    const controller = readFileSync(
        path.join(HERE, '..', 'src', 'modules', 'discovery', 'discovery.controller.js'),
        'utf8',
    );
    // Each chip must correspond to a query the controller actually builds.
    const QUERY_KEY = {
        Niche: 'category',
        Platform: 'platform',
        Language: 'language',
        Location: 'location',
        'Audience size': 'minFollowers',
        Engagement: 'minEngagement',
        Budget: 'maxRate',
    };
    for (const chip of named) {
        const key = QUERY_KEY[chip];
        assert.ok(key, `filter chip "${chip}" has no known query parameter behind it`);
        assert.ok(
            controller.includes(key),
            `filter chip "${chip}" claims a "${key}" filter the discovery controller does not build`,
        );
    }
});

test('the discovery section fills its width — panel beside steps', () => {
    /*
      The four steps were once drawn along a falling curve, the way the creator
      page draws its rising one. It was the right family resemblance and the
      wrong shape for this content: the brand steps are longer, the curve had
      to fall, and falling left the whole top-right of the frame empty with the
      copy crowded along the bottom. Panel and steps now share one grid and
      stretch to the same height, so neither side leaves a band of empty stage.
    */
    const from = SECTIONS.indexOf('function Discovery()');
    const to = SECTIONS.indexOf('function SignalCard(');
    assert.ok(from > -1 && to > from, 'could not isolate the Discovery section');
    const d = SECTIONS.slice(from, to);

    assert.match(d, /grid lg:grid-cols-12[^"]*items-stretch/);
    assert.match(d, /lg:col-span-5/);
    assert.match(d, /lg:col-span-7/);
    assert.match(d, /<SearchPanel \/>/);
    assert.ok(!/<svg/.test(d), 'the empty-cornered curve is back in the discovery section');
});

test('the signals are six cards, one per signal', () => {
    const from = SECTIONS.indexOf('function Signals()');
    const to = SECTIONS.indexOf('const BEAT_ICON');
    assert.ok(from > -1 && to > from, 'could not isolate the Signals section');
    const signals = SECTIONS.slice(from, to);

    assert.match(signals, /BRAND_SIGNALS\.map/);
    assert.match(signals, /<SignalCard signal=\{s\} \/>/);
    assert.match(signals, /lg:grid-cols-3/);
});

test('the search panel is a still, not a search box that does nothing', () => {
    const from = SECTIONS.indexOf('function SearchPanel()');
    const to = SECTIONS.indexOf('function StepCard(');
    assert.ok(from > -1 && to > from, 'could not isolate the search panel');
    const pane = SECTIONS.slice(from, to);

    assert.ok(!/<input/.test(pane), 'a dead input invites a visitor to type into nothing');
    assert.ok(!/<button/.test(pane), 'a dead button invites a click that does nothing');

    /*
      The whole panel is hidden from assistive tech, asserted on the panel's
      own opening tag rather than on a slice bounded by a class name — a class
      name changes with a spacing tweak, indexOf returns -1, and the "slice"
      quietly becomes the rest of the file, where some other aria-hidden would
      answer for it.
    */
    assert.match(
        pane.slice(0, pane.indexOf('>', pane.indexOf('<div'))),
        /aria-hidden="true"/,
        'the decorative panel must be hidden from assistive tech',
    );
});

/* ───────────────────── know before you collaborate ─────────────────────────── */

test('the six signals are the brief’s, in order', () => {
    const b = block('export const BRAND_SIGNALS', 'export const BRAND_CAMPAIGN_FLOW');

    assert.deepEqual(
        [...b.matchAll(/title: '([^']+)'/g)].map((m) => m[1]),
        ['Content Fit', 'Audience', 'Engagement', 'Brand Fit', 'Rates', 'Performance'],
    );
    assert.deepEqual(
        [...b.matchAll(/body: '([^']+)'/g)].map((m) => m[1]),
        [
            'Does their content match your brand?',
            'Who actually follows them?',
            'How actively does their audience engage?',
            'Where do they naturally fit?',
            'Know the expected collaboration range.',
            'Understand how their content performs.',
        ],
    );
});

test('the signals section carries the brief’s heading and lede', () => {
    assert.match(SECTIONS, /Don’t choose by followers alone\./);
    assert.match(SECTIONS, /See what actually matters before you reach out\./);
    assert.match(SECTIONS, /eyebrow">Know before you collaborate</);
});

test('nothing on the page invents a figure about a creator', () => {
    // Follower counts, engagement rates and rupee amounts, in the shapes a
    // mocked-up "creator card" reaches for first.
    const INVENTED = [
        /\b\d+(\.\d+)?[KMkm]\s*(followers|subscribers)/,
        /\b\d+(\.\d+)?%\s*(engagement|eng\b)/,
        /₹\s?\d/,
    ];
    for (const re of INVENTED) {
        assert.ok(!re.test(SECTIONS), `BrandSections prints an invented creator figure: ${re}`);
    }
});

/* ────────────────────────── campaign / collaboration ───────────────────────── */

test('the campaign flow is the brief’s four beats, in order', () => {
    const b = CONTENT.slice(CONTENT.indexOf('export const BRAND_CAMPAIGN_FLOW'),
                            CONTENT.indexOf('export const FEATURES'));
    assert.deepEqual(
        [...b.matchAll(/title: '([^']+)'/g)].map((m) => m[1]),
        ['Brief', 'Collaborate', 'Deliver', 'Review'],
    );
});

test('every campaign beat names a real deal state', () => {
    const flow = CONTENT.slice(CONTENT.indexOf('export const BRAND_CAMPAIGN_FLOW'),
                               CONTENT.indexOf('export const FEATURES'));
    const lifecycle = CONTENT.slice(CONTENT.indexOf('export const LIFECYCLE'),
                                    CONTENT.indexOf('export const CREATOR_START'));
    const known = new Set([...lifecycle.matchAll(/state: '([^']+)'/g)].map((m) => m[1]));

    const used = [...flow.matchAll(/state: '([^']+)'/g)].map((m) => m[1]);
    assert.equal(used.length, 4, 'each beat must name the state it stands for');
    for (const s of used) {
        assert.ok(known.has(s), `campaign beat claims a deal state "${s}" the lifecycle does not have`);
    }
});

test('the campaign section carries the brief’s heading and paragraph', () => {
    assert.match(SECTIONS, /Right creator\. Right brief\. One place\./);
    assert.match(
        SECTIONS.replace(/\s+/g, ' '),
        /Create your campaign, share the brief, communicate with creators and manage the collaboration from one place\./,
    );
});

test('the campaign connectors sit inside the list items', () => {
    // An overlay row positioned by percentage lands inside the cards at every
    // width but the one it was eyeballed at — the creator page's payment flow
    // was fixed for exactly this and the fix must not be undone here.
    const campaign = SECTIONS.slice(SECTIONS.indexOf('function Campaign()'));
    assert.match(campaign, /BRAND_CAMPAIGN_FLOW\.map\(\(beat, i\) => \{/);
    assert.match(campaign, /return \(\s*<li/);
    assert.match(campaign, /i < BRAND_CAMPAIGN_FLOW\.length - 1 &&/);
    assert.ok(
        !/absolute[^"]*inset-x-0[^"]*top-1\/2/.test(campaign),
        'the connectors are back to being an absolutely positioned overlay row',
    );
});

/* ──────────────────────────── page composition ─────────────────────────────── */

test('the page renders the three brand sections', () => {
    assert.match(ROLES, /import BrandSections from '\.\.\/\.\.\/components\/public\/BrandSections'/);
    assert.match(BRAND_PAGE, /<BrandSections \/>/);
});

test('the page no longer repeats the six-step platform summary', () => {
    assert.ok(
        !/BRAND_STEPS/.test(BRAND_PAGE),
        '/for-brands is showing the same six steps the home page and /how-it-works carry',
    );
    // BRAND_STEPS itself stays — AudienceFlows still tells it.
    assert.match(CONTENT, /export const BRAND_STEPS = \[/);
});

test('the page keeps the parts that were working', () => {
    assert.match(BRAND_PAGE, /<MoneyExplainer side="brand" \/>/);
    assert.match(BRAND_PAGE, /<FaqList limit=\{4\} \/>/);
});

test('the closing call to action is the brief’s, and is brand-only', () => {
    const cta = BRAND_PAGE.slice(BRAND_PAGE.indexOf('<ClosingCta'));
    assert.match(cta, /title="Stop searching\. Start finding the right fit\."/);
    assert.match(
        cta,
        /body="Discover creators who make sense for your brand — not just creators who make numbers\."/,
    );
    assert.match(cta, /to: '\/signup\?role=brand'/);
    assert.ok(!/role=creator/.test(cta), 'the brand page’s closing CTA is offering the creator sign-up');
});

/* ────────────────────────────── motion hygiene ─────────────────────────────── */

test('every entrance animation is guarded for reduced motion', () => {
    assert.ok(
        !/initial=\{\{/.test(SECTIONS),
        'an unguarded initial={{…}} animates for a visitor who asked for no motion',
    );
    for (const m of SECTIONS.matchAll(/initial=\{([^}]*)/g)) {
        assert.ok(
            m[1].trim().startsWith('reduce ? false'),
            `an initial={…} in BrandSections is not guarded by reduce: ${m[1].trim()}`,
        );
    }
});