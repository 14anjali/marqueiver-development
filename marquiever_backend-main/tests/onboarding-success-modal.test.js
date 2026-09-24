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

const SRC = stripComments(
    readFileSync(path.join(FRONTEND, 'pages', 'InfluencerOnboarding.jsx'), 'utf8'),
);

/**
 * Creator onboarding: the confirmation between the two steps.
 *
 * Saving the profile used to advance straight to "Connect a social account",
 * which gave the creator no acknowledgement that the account existed and no
 * reason why a second step was being asked for. A dialog now sits between them.
 *
 * The property worth protecting is narrow and easy to regress: **the save must
 * not advance the step by itself**. If `saveProfile` ever calls `setStep(2)`
 * again, the dialog either never appears or appears over a step the creator did
 * not choose to reach — and either way the visible bug is subtle enough to ship.
 */

/** `saveProfile`'s body, so a `setStep(2)` anywhere else cannot satisfy these. */
function saveProfileBody() {
    const start = SRC.indexOf('async function saveProfile()');
    assert.notEqual(start, -1, 'saveProfile() is gone — this test needs rewriting');
    // Up to the next top-level `async function`, which is `finish()`.
    const rest = SRC.slice(start + 1);
    const end = rest.indexOf('\n  async function');
    return rest.slice(0, end === -1 ? undefined : end);
}

test('saving the profile opens the dialog instead of advancing the step', () => {
    const body = saveProfileBody();

    assert.match(body, /setShowCreated\(true\)/,
        'a successful save must raise the confirmation');

    /*
      The whole point. A `setStep(2)` left here would race the dialog: the social
      step would already be behind it, so dismissing — or a reduced-motion user
      seeing the swap first — would make Continue do nothing visible.
    */
    assert.doesNotMatch(body, /setStep\(2\)/,
        'saveProfile must not advance to the social step; Continue does that');
});

test('the reload after saving is silent, so it cannot advance the step either', () => {
    /*
      `load()` without `silent` resumes at step 2 once the server reports
      `profile_completed` — which is exactly what saving just made true. The
      silent flag is load-bearing here, not tidiness.
    */
    assert.match(saveProfileBody(), /load\(\{\s*silent:\s*true\s*\}\)/,
        'the post-save reload must be silent or it advances the step on its own');
});

test('Continue is the only way from the dialog to the social step', () => {
    const start = SRC.indexOf('<Modal');
    assert.notEqual(start, -1, 'the confirmation Modal is gone');
    const modal = SRC.slice(start, SRC.indexOf('/>', start));

    assert.match(modal, /open=\{showCreated\}/);
    assert.match(modal, /setShowCreated\(false\);\s*setStep\(2\)/,
        'Continue must close the dialog and move to the social step');

    /*
      Escape and the scrim must not dismiss it. They would leave the creator on a
      profile form that has already been saved — a step that looks unfinished and
      cannot be finished a second time.
    */
    assert.match(modal, /dismissible=\{false\}/,
        'the dialog must not be dismissible, or Continue stops being the only exit');
});

test('the dialog carries the copy the product asked for', () => {
    const start = SRC.indexOf('<Modal');
    const modal = SRC.slice(start, SRC.indexOf('/>', start));

    assert.match(modal, /Your account was created successfully! 🎉/);
    assert.match(modal, /Connect at least one social account to get dashboard access\./);
    assert.match(modal, />\s*Continue\s/);
});

test('the dialog reuses the shared Modal rather than a second overlay', () => {
    /*
      A bespoke fixed-position panel here would need its own focus trap, its own
      scroll lock and its own scrim — three things that then drift from every
      other dialog in the product.
    */
    assert.match(SRC, /import \{ Modal \} from '\.\.\/components\/overlay'/);
    assert.doesNotMatch(SRC, /createPortal/,
        'onboarding must not hand-roll an overlay');
});

test('nothing about the social step or completion changed', () => {
    // Completion is still the server's call, reached from the social step only.
    assert.match(SRC, /await api\.completeOnboarding\(\)/);
    assert.match(SRC, /<SocialStep/);
    assert.match(SRC, /onBack=\{\(\) => setStep\(1\)\}/);
    assert.match(SRC, /onFinish=\{finish\}/);
});