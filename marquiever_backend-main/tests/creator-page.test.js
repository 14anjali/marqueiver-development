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

const SECTIONS = read('components', 'public', 'CreatorSections.jsx');
const CONTENT = read('pages', 'public', 'content.js');
const ROLES = read('pages', 'public', 'RolePages.jsx');
const CTA = read('components', 'public', 'ClosingCta.jsx');

const CREATOR_PAGE = ROLES.slice(
    ROLES.indexOf('export function ForCreatorsPage'),
    ROLES.indexOf('export function ForBrandsPage'),
);

/**
 * /for-creators — the brief's five sections, in the brief's words.
 *
 * The copy assertions are the point of most of this file. Marketing copy has no
 * compiler and no runtime: a word changed here is not caught by anything unless
 * something checks it, and this page's wording was supplied section by section.
 *
 * The rest pins two structural things that are easy to undo by accident: the
 * page must not go back to carrying three step-sequences at once, and its
 * closing call to action must not offer a creator the brand's button.
 */

/* ──────────────────────────────── hero ─────────────────────────────────────── */

test('the hero is the brief’s', () => {
    assert.match(CREATOR_PAGE, /title="You create\. We help the right brands find you\."/);
    assert.match(CREATOR_PAGE, /lede="Turn your content into brand opportunities\. Create your profile, connect your Instagram, and let Marqueiver help brands discover what makes you unique\."/);
    assert.match(CREATOR_PAGE, /primary="\/signup\?role=creator"/);
    assert.match(CREATOR_PAGE, /primaryLabel="Join as a creator"/);
});

/* ─────────────────────────── how it starts ─────────────────────────────────── */

test('How It Starts is the brief’s four steps, in order', () => {
    const block = CONTENT.slice(CONTENT.indexOf('export const CREATOR_START'),
                                CONTENT.indexOf('export const CREATOR_PAYMENT_FLOW'));

    const titles = [...block.matchAll(/title: '([^']+)'/g)].map((m) => m[1]);
    assert.deepEqual(titles, ['Create', 'Connect', 'Get understood', 'Get discovered']);

    const bodies = [...block.matchAll(/body: '([^']+)'/g)].map((m) => m[1]);
    assert.deepEqual(bodies, [
        'Join Marqueiver and start your creator profile.',
        'Securely connect your Instagram.',
        'AI turns your content into a profile brands can understand.',
        'Relevant brands can find you for collaborations.',
    ]);

    assert.deepEqual([...block.matchAll(/n: '(\d+)'/g)].map((m) => m[1]),
        ['01', '02', '03', '04']);
});

test('the four steps are separate from the six platform steps', () => {
    /*
      `CREATOR_STEPS` describes the platform all the way to payout and is what
      the home page and /how-it-works show. `CREATOR_START` is only about
      getting set up. Folding them together would mean either the setup page
      explains escrow or the platform summary stops at "get discovered".
    */
    assert.match(CONTENT, /export const CREATOR_START = \[/);
    assert.match(CONTENT, /export const CREATOR_STEPS = \[/);
    assert.match(SECTIONS, /CREATOR_START/);
    assert.doesNotMatch(SECTIONS, /CREATOR_STEPS/);
});

test('the climb is one table, not a path and a set of margins that can drift', () => {
    /*
      The station positions and the offsets that pull each step up under its own
      station were two lists once, and they disagreed: the curve floated a long
      way above its own labels and the gap grew with each step.
    */
    assert.match(SECTIONS, /const CLIMB = \[/);
    assert.equal((SECTIONS.match(/lift: 'lg:/g) ?? []).length, 4);
    assert.match(SECTIONS, /CLIMB\[i\]\?\.lift/);
    assert.match(SECTIONS, /CLIMB\.map\(\(\{ x, y \}\)/);
});

test('the stations animate off the group, not off their own collapsed box', () => {
    /*
      A circle that starts at `scale(0)` has a zero-sized bounding box, and a
      point cannot satisfy a viewport test with an inset — the first station
      stayed invisible. The group has a real size and does the triggering.
    */
    const g = SECTIONS.slice(SECTIONS.indexOf('<motion.g'), SECTIONS.indexOf('</motion.g>'));
    assert.match(g, /whileInView="show"/);
    assert.doesNotMatch(g.slice(g.indexOf('motion.circle')), /whileInView=\{/,
        'a station must not carry its own viewport trigger');
    assert.match(g, /variants=\{\{\s*hidden: \{ scale: 0, opacity: 0 \}/);
});

test('the drawn climb is decoration, and the order lives in the list', () => {
    assert.match(SECTIONS, /<Reveal\s*\n\s*as="ol"/);
    assert.match(SECTIONS, /aria-hidden="true"/);
    // The curve only exists where there is room for it.
    assert.match(SECTIONS, /hidden lg:block relative/);
});

/* ───────────────────────────── secure payments ─────────────────────────────── */

test('the payment section is the brief’s copy', () => {
    assert.match(SECTIONS, /Your work deserves secure payments\./);
    assert.match(SECTIONS, /You put your time, creativity and reputation into every collaboration\./);
    assert.match(SECTIONS, /Your payment should be protected too\./);
    assert.match(SECTIONS, /Marqueiver helps keep collaboration terms, deliverables and payments/);
    assert.match(SECTIONS, /so you can focus on creating, not chasing\./);
    assert.match(SECTIONS, /Clear terms\. Secure payments\. Less chasing\./);
    assert.match(SECTIONS, /No chasing\. No confusion\. Just a clearer way to get paid for your work\./);
});

test('the four beats are the brief’s, and each names a real deal state', () => {
    const block = CONTENT.slice(CONTENT.indexOf('export const CREATOR_PAYMENT_FLOW'),
                                CONTENT.indexOf('export const INSTAGRAM_ASSURANCES'));
    assert.deepEqual([...block.matchAll(/title: '([^']+)'/g)].map((m) => m[1]),
        ['Campaign agreed', 'Work delivered', 'Content approved', 'Payment released']);

    /*
      Each beat carries the deal state it corresponds to, so this is a shorter
      telling of the same record rather than a second, friendlier one.
    */
    const states = [...block.matchAll(/state: '([^']+)'/g)].map((m) => m[1]);
    assert.deepEqual(states, ['accepted', 'submitted', 'completed', 'completed']);
});

test('the connectors sit between the beats, not on top of them', () => {
    /*
      They were an overlay row of three chevrons at fixed percentages over a
      flex row, and they landed inside the cards — right at exactly one width.
      They are list content now.
    */
    assert.doesNotMatch(SECTIONS, /-mt-\[2\.35rem\]/);
    assert.match(SECTIONS, /i < CREATOR_PAYMENT_FLOW\.length - 1 &&/);
    assert.match(SECTIONS, /rotate-90 sm:rotate-0/);
});

/* ────────────────────────────── instagram / meta ───────────────────────────── */

test('the Meta section uses the conditional heading, which the product earns', () => {
    /*
      The brief offers "Built with Meta. Built for creators." only if the
      implementation uses Meta's official APIs. It does — that is what
      `instagram.service.js` and `metaSignedRequest.service.js` are.
    */
    assert.match(SECTIONS, /Built with Meta\. Built for creators\./);
    assert.match(SECTIONS, /Secure Instagram connection through Meta’s official APIs\./);
    assert.match(SECTIONS, /Your Instagram stays yours/);
    assert.match(SECTIONS, /Connect securely\. Keep your credentials private\./);
    assert.match(SECTIONS, /You stay in control of\s*\n?\s*your account and connection\./);
});

test('the three assurances are the brief’s three', () => {
    const block = CONTENT.slice(CONTENT.indexOf('export const INSTAGRAM_ASSURANCES'),
                                CONTENT.indexOf('export const CREATOR_STEPS'));
    assert.deepEqual([...block.matchAll(/'([^']+)',/g)].map((m) => m[1]),
        ['Secure connection', 'No password sharing', 'Disconnect anytime']);
});

test('the platform marks are the site’s own glyphs', () => {
    assert.match(SECTIONS, /Icons\.Platform/);
    assert.match(SECTIONS, /\['instagram', 'facebook', 'youtube'\]/);
});

/* ──────────────────────────── the closing call to action ───────────────────── */

test('the footer CTA is creator-facing, and does not offer the brand button', () => {
    assert.match(CREATOR_PAGE, /title="Ready to get discovered\?"/);
    assert.match(CREATOR_PAGE, /body="Your next brand collaboration starts with being seen by the right people\."/);
    assert.match(CREATOR_PAGE, /note="Free to join\. Built for creators\."/);

    /*
      One action, and it is the creator's. Offering "Start hiring creators" as
      the first and larger button at the foot of a page written entirely for
      creators asks them to identify as the other audience at the last moment.
    */
    assert.match(CREATOR_PAGE, /actions=\{\[\{ to: '\/signup\?role=creator', label: 'Join as a creator', tone: 'solid' \}\]\}/);
    assert.doesNotMatch(CREATOR_PAGE, /Start hiring creators/);
});

test('ClosingCta’s new props are additive — every other caller is unchanged', () => {
    /*
      Both default. The home page and the three other role pages pass neither
      and must render exactly what they rendered before.
    */
    assert.match(CTA, /actions = BOTH_AUDIENCES/);
    assert.match(CTA, /note = 'Google, email or WhatsApp — one verified method is all it takes\.'/);
    assert.match(CTA, /to: '\/signup\?role=brand', label: 'Start hiring creators'/);
    assert.match(CTA, /to: '\/signup\?role=creator', label: 'Join as a creator'/);
});

/* ─────────────────────────────── page structure ────────────────────────────── */

test('the page carries one step-sequence, not three', () => {
    /*
      The generic six-step `StepList` and the ten-stage `LifecycleTrack` both
      came off this page. With the new four-step setup and the four-beat payment
      flow, keeping them would put three sequences above the FAQ and leave a
      reader no way to tell which one they are meant to follow. The full track
      is on /how-it-works, which is the page for it.
    */
    assert.match(CREATOR_PAGE, /<CreatorSections \/>/);
    assert.doesNotMatch(CREATOR_PAGE, /<StepList/);
    assert.doesNotMatch(CREATOR_PAGE, /<LifecycleTrack/);

    /*
      `StepList` used to be kept for /for-brands. That page now has its own
      three sections too, so the local component had no callers left and came
      out of the file rather than being kept as a component nobody renders —
      which is the same reasoning that removed `LifecycleTrack` below.
    */
    assert.doesNotMatch(ROLES, /<StepList/);
    assert.doesNotMatch(ROLES, /function StepList\(/);
    assert.match(ROLES, /<BrandSections \/>/);
    /*
      Neither ten-stage telling survives in this file. `LifecycleTrack` went
      first and `ProcessTimeline` followed it, at the product's instruction;
      /how-it-works now tells each side's journey instead of the shared list.
    */
    assert.doesNotMatch(ROLES, /<LifecycleTrack/);
    assert.doesNotMatch(ROLES, /<ProcessTimeline/);
});

test('what already worked on this page is still on it', () => {
    assert.match(CREATOR_PAGE, /<MoneyExplainer side="creator" \/>/);
    assert.match(CREATOR_PAGE, /<FaqList limit=\{4\} \/>/);
});

test('the sections reuse the site’s vocabulary rather than inventing one', () => {
    for (const cls of ['liquid-stage', 'liquid-pane', 'liquid-tile-ink', 'liquid-chip',
                       'container-wide', 'display-section', 'eyebrow']) {
        assert.match(SECTIONS, new RegExp(cls), `${cls} should be reused`);
    }
    assert.doesNotMatch(SECTIONS, /createPortal/);
    /*
      No `<style>` tag. An unscoped rule in a page component reaches every
      element of that kind on the site — an earlier draft of the climb shipped
      `ol { --climb: … }`, which would have applied to every ordered list.
    */
    assert.doesNotMatch(SECTIONS, /<style>/);
});

test('reduced motion is honoured rather than merely shortened', () => {
    assert.match(SECTIONS, /useReducedMotion/);
    assert.match(SECTIONS, /transition=\{reduce \? \{ duration: 0 \}/);

    /*
      Every entry animation, not just one. Matching a single guarded `initial`
      was the first attempt and it stayed green when one of them lost its
      guard — which is exactly the shape the mistake takes, since these are
      written one section at a time. An unguarded `initial={{ … }}` is the
      thing that cannot exist here.
    */
    assert.doesNotMatch(SECTIONS, /initial=\{\{/,
        'every entry animation must be guarded by `reduce`');
    assert.equal(
        (SECTIONS.match(/initial=\{/g) ?? []).length,
        (SECTIONS.match(/initial=\{reduce \? false/g) ?? []).length,
        'an `initial` prop is not reduce-guarded',
    );
});