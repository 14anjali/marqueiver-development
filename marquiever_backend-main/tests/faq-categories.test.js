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

const CONTENT = read('pages', 'public', 'content.js');
const LIST = read('components', 'public', 'FaqList.jsx');
const ROLES = read('pages', 'public', 'RolePages.jsx');

/**
 * The FAQ page: four categories, one at a time.
 *
 * The brief's shape is the thing worth pinning. "Do not show all FAQ content at
 * once" is not a styling preference — it is the whole reason the categories
 * exist, and it is the property a later refactor breaks without noticing,
 * because a version that renders all four and hides three with CSS looks
 * identical on screen while being sixteen answers deep in the accessibility
 * tree and in the reader's Ctrl+F.
 */

/* ─────────────────────────────── the categories ────────────────────────────── */

test('the four categories are the brief’s, in the brief’s order', () => {
    const labels = [...CONTENT.matchAll(/label: '([^']+)'/g)].map((m) => m[1]);
    assert.deepEqual(labels, [
        'About Marqueiver',
        'For Brands',
        'For Creators',
        'Trust, Payments & Safety',
    ]);
});

test('every question from the brief is present, under its own category', () => {
    /* The brief's questions, verbatim, grouped as the brief groups them. */
    const BRIEF = {
        'About Marqueiver': [
            'What is Marqueiver and how does it work?',
            'Who can use Marqueiver?',
            'Is it free to join Marqueiver?',
            'How do I get started on Marqueiver?',
        ],
        'For Brands': [
            'How do I find the right creators for my campaign?',
            'What information can I see before choosing a creator?',
            'How do I create and send a campaign brief?',
            'How do I manage communication, deliverables and approvals?',
        ],
        'For Creators': [
            'How can I get discovered by brands on Marqueiver?',
            'How does Marqueiver build my creator profile?',
            'How will I receive and respond to collaboration opportunities?',
            'How does Marqueiver help me understand my rates and brand fit?',
        ],
        'Trust, Payments & Safety': [
            'How are payments handled on Marqueiver?',
            'When do I get paid for a completed collaboration?',
            'How does Marqueiver help keep collaboration terms clear?',
            'What happens if there is a problem with a campaign or deliverables?',
        ],
    };

    /* Slice the file by category so a question cannot satisfy the wrong one. */
    const blocks = CONTENT.split(/label: '/).slice(1);
    assert.equal(blocks.length, 4);

    for (const block of blocks) {
        const label = block.slice(0, block.indexOf("'"));
        const questions = BRIEF[label];
        assert.ok(questions, `unexpected category ${label}`);
        for (const q of questions) {
            assert.ok(block.includes(q), `${label} is missing: ${q}`);
        }
    }
});

test('every question has an answer, and no answer is a placeholder', () => {
    const answers = [...CONTENT.matchAll(/\n\s+a: '([^']*(?:\\'[^']*)*)'/g)].map((m) => m[1]);
    assert.equal(answers.length, 16, 'expected one answer per question');
    for (const a of answers) {
        assert.ok(a.length > 80, `answer is too short to be real: ${a}`);
        assert.doesNotMatch(a, /lorem|TODO|TBD|coming soon/i);
    }
});

test('the answers do not claim an AI the platform does not have', () => {
    /*
      There is no model scoring brand fit or writing profiles anywhere in this
      codebase. An FAQ is read as a promise, so a claim here is a claim the
      product has to honour — and the first person to find the gap finds it
      mid-campaign.
    */
    const answers = [...CONTENT.matchAll(/\n\s+a: '([^']*(?:\\'[^']*)*)'/g)].map((m) => m[1]);
    for (const a of answers) {
        assert.doesNotMatch(a, /\bAI\b|artificial intelligence|machine learning|algorithm/i,
            `FAQ answer claims an AI capability: ${a}`);
    }
});

/* ──────────────────────────── one category at a time ───────────────────────── */

test('only the selected category is rendered, not all four hidden with CSS', () => {
    /*
      The guard. `category.items.map` renders exactly one category's questions;
      a regression to `FAQ_CATEGORIES.map(... items.map ...)` inside the panel
      would put all sixteen in the DOM whatever the styling says.
    */
    assert.match(LIST, /const category = FAQ_CATEGORIES\.find\(/);
    assert.match(LIST, /category\.items\.map\(/);

    const panel = LIST.slice(LIST.indexOf('role="tabpanel"'));
    assert.doesNotMatch(panel.slice(0, panel.indexOf('</AnimatePresence>')),
        /FAQ_CATEGORIES\.map/,
        'the panel must render one category, not all of them');
    /*
      `\bhidden\b` was the first attempt and it was useless: it matches
      `overflow-hidden`, which this file legitimately uses on the animating
      panel. What must not appear is `hidden` as a class token of its own, or a
      `display: none`.
    */
    const panelBlock = panel.slice(0, panel.indexOf('</AnimatePresence>'));
    assert.doesNotMatch(panelBlock, /className="(?:[^"]*\s)?hidden(?:\s|")/,
        'categories must be unrendered, not visually hidden');
    assert.doesNotMatch(LIST, /display:\s*['"]?none/);
});

test('switching category closes whatever was open', () => {
    /*
      Open questions are tracked by their text, not their index. With an index,
      switching category would carry "the second one is open" across to a
      different category's second question — the page appears to open something
      on its own.
    */
    assert.match(LIST, /onSelect=\{\(key\) => \{ setActive\(key\); setOpenQ\(null\); \}\}/);
    assert.match(LIST, /isOpen=\{openQ === f\.q\}/);
});

test('the categories are a real tablist, keyboard included', () => {
    assert.match(LIST, /role="tablist"/);
    assert.match(LIST, /role="tab"/);
    assert.match(LIST, /role="tabpanel"/);
    assert.match(LIST, /aria-selected=\{selected\}/);
    // Roving tabindex, so Tab lands on the selection rather than walking all four.
    assert.match(LIST, /tabIndex=\{selected \? 0 : -1\}/);
    assert.match(LIST, /ArrowRight/);
});

test('each question is a button that owns its answer panel', () => {
    assert.match(LIST, /aria-expanded=\{isOpen\}/);
    assert.match(LIST, /aria-controls=\{`\$\{id\}-panel`\}/);
});

/* ──────────────────────────────── copy and reuse ───────────────────────────── */

test('the page heading and supporting text are the brief’s', () => {
    const faqPage = ROLES.slice(ROLES.indexOf('export function FaqPage'));
    assert.match(faqPage, /title="Frequently asked questions\."/);
    assert.match(faqPage,
        /lede="Everything you need to know about discovering, collaborating and growing with Marqueiver\."/);
});

test('the contact block is the new copy, and Contact us opens the dialog', () => {
    assert.match(LIST, /Still have a question\?/);
    assert.match(LIST, /We’re here to help\./);
    assert.match(LIST, /Contact us/);

    /*
      A button that opens the enquiry dialog, not a link. `/contact` is not a
      route that exists, and a mailto hands the person off to whatever mail
      client their device has — which on a phone or a webmail user is often
      nothing at all.
    */
    assert.match(LIST, /onClick=\{\(\) => \{ setSent\(false\); setOpen\(true\); \}\}/);
    assert.doesNotMatch(LIST, /to="\/contact"/);
    assert.doesNotMatch(LIST, /href="mailto:/,
        'the button must open the dialog, not hand off to a mail client');
    // The address survives as the fallback named when delivery fails.
    assert.match(LIST, /const SUPPORT_EMAIL = 'support@marqueiver\.com'/);
    // And the copy it replaces is gone.
    assert.doesNotMatch(LIST, /More Question/i);
});

test('the preview on the home and role pages still works off one source', () => {
    /*
      `FAQ` is derived from the categories rather than written twice. A second
      hand-maintained array is how the teaser and the page it links to end up
      disagreeing about the same question.
    */
    assert.match(CONTENT, /export const FAQ = FAQ_CATEGORIES\.flatMap\(/);
    // Both role pages preview it, and both must keep doing so.
    assert.equal((ROLES.match(/<FaqList limit=\{4\} \/>/g) ?? []).length, 2);
    assert.equal((ROLES.match(/<FaqList \/>/g) ?? []).length, 1);
    assert.match(LIST, /if \(limit\) \{/);
    // The preview must not sprout category tabs; four questions need no chrome.
    // Comments are stripped above, so the slice has to end on real code.
    const from = LIST.indexOf('if (limit) {');
    const to = LIST.indexOf('const category = FAQ_CATEGORIES.find(');
    assert.ok(from !== -1 && to > from, 'could not isolate the preview branch');
    const preview = LIST.slice(from, to);
    assert.doesNotMatch(preview, /CategoryTabs/);
});

test('the accordion is written once, not once per surface', () => {
    /*
      Counting `function FaqItem(` was the first attempt and it missed the case
      that matters: nothing stops a second accordion being written inline in the
      preview branch under any name at all, or under no name. What identifies an
      accordion is its markup — a disclosure button and the region it controls —
      so that is what is counted.
    */
    assert.equal((LIST.match(/aria-expanded=/g) ?? []).length, 1,
        'there is more than one disclosure control in this file');
    assert.equal((LIST.match(/role="region"/g) ?? []).length, 1,
        'there is more than one answer panel implementation in this file');

    assert.equal((LIST.match(/function FaqItem\(/g) ?? []).length, 1);
    // Both modes use it.
    assert.ok((LIST.match(/<FaqItem/g) ?? []).length >= 2);
});

test('reduced motion is honoured rather than merely shortened', () => {
    /*
      The answer animates `height: auto`, which is the one place this file
      departs from the site's transform-and-opacity rule. Someone who asks for
      less motion gets none of it, and still gets the whole answer.
    */
    assert.match(LIST, /useReducedMotion/);
    assert.match(LIST, /initial=\{reduce \? false : \{ height: 0, opacity: 0 \}\}/);
});