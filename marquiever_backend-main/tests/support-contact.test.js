import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.NODE_ENV = 'test';
process.env.INTEGRATION_MODE = 'mock';
process.env.EMAIL_PROVIDER = 'resend';
process.env.RESEND_API_KEY = 'RESEND-TEST';
process.env.EMAIL_FROM = 'hello@marqueiver.com';
process.env.SUPPORT_EMAIL = 'inbox@marqueiver.com';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND = path.join(HERE, '..', '..', '..', 'frontend', 'src');

const stripComments = (s) => s
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

const FE = (...p) => stripComments(readFileSync(path.join(FRONTEND, ...p), 'utf8'));
const LIST = FE('components', 'public', 'FaqList.jsx');
const API = FE('lib', 'api.js');

const ROUTES = readFileSync(path.join(HERE, '..', 'src', 'modules', 'support', 'support.routes.js'), 'utf8');
const AUTHCOVER = readFileSync(path.join(HERE, '..', 'qa', 'authcover.mjs'), 'utf8');

const { env } = await import('../src/config/env.js');
const { contactSchema, submitContact } = await import('../src/modules/support/support.controller.js');

/**
 * The public contact enquiry.
 *
 * This is the only unauthenticated endpoint in the product that causes an email
 * to be sent from our verified sending domain, which makes two properties worth
 * a test each rather than a comment:
 *
 *  - **The recipient is not the caller's to choose.** A public endpoint that
 *    took a destination would be an open relay with our reputation attached.
 *  - **A failed send is not reported as a success.** Nothing stores the
 *    enquiry, so a silent 200 on an undelivered message means the person
 *    believes they have been heard and nobody has heard them.
 */

/* ────────────────────────────── a tiny harness ─────────────────────────────── */

/**
 * `catchAsync` returns undefined and hands failures to `next`, so the handler
 * cannot simply be awaited — the promise here is settled by whichever of
 * `res.json` or `next` the handler reaches.
 */
function runHandler(body, { ip = '1.2.3.4' } = {}) {
    return new Promise((resolve, reject) => {
        const req = { body, ip };
        const res = {
            status() { return this; },
            json(p) { resolve(p); return this; },
        };
        submitContact(req, res, reject);
    });
}

/** Capture what the email service would have sent, without sending it. */
function stubFetch() {
    const calls = [];
    const original = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
        calls.push({ url: String(url), init, body: JSON.parse(init.body) });
        return { ok: true, status: 200, json: async () => ({ id: 'email_1' }) };
    };
    return { calls, restore: () => { globalThis.fetch = original; } };
}

/* ──────────────────────────────── validation ───────────────────────────────── */

test('the schema refuses what a support inbox cannot act on', () => {
    assert.equal(contactSchema.safeParse({ name: 'A', email: 'a@b.co', message: 'x'.repeat(20) }).success,
        false, 'a one-character name is not a name');
    assert.equal(contactSchema.safeParse({ name: 'Aarohi', email: 'not-an-email', message: 'x'.repeat(20) }).success,
        false);
    assert.equal(contactSchema.safeParse({ name: 'Aarohi', email: 'a@b.co', message: 'too short' }).success,
        false, 'a nine-character question is not a question');
    assert.equal(contactSchema.safeParse({ name: 'Aarohi', email: 'a@b.co', message: 'x'.repeat(2001) }).success,
        false);
});

test('the email is normalised, and the fields are trimmed', () => {
    const parsed = contactSchema.parse({
        name: '  Aarohi Menon  ',
        email: '  Aarohi@Example.COM ',
        message: '   How does escrow work on a 50/50 campaign?   ',
    });
    assert.equal(parsed.name, 'Aarohi Menon');
    assert.equal(parsed.email, 'aarohi@example.com');
    assert.equal(parsed.message, 'How does escrow work on a 50/50 campaign?');
});

/* ─────────────────────────────── what is sent ──────────────────────────────── */

test('the enquiry goes to the configured address and nowhere else', async () => {
    const { calls, restore } = stubFetch();
    try {
        await runHandler(contactSchema.parse({
            name: 'Aarohi Menon',
            email: 'aarohi@example.com',
            message: 'When is the balance payment collected?',
        }));
    } finally { restore(); }

    assert.equal(calls.length, 1);
    assert.equal(calls[0].body.to, env.supportEmail);
    assert.equal(calls[0].body.to, 'inbox@marqueiver.com');
    // Sent from our own verified sender — never as the enquirer's domain.
    assert.equal(calls[0].body.from, 'hello@marqueiver.com');
    // …with a reply-to, or the inbox can read it and cannot answer it.
    assert.equal(calls[0].body.reply_to, 'aarohi@example.com');
    assert.match(calls[0].body.subject, /Aarohi Menon/);
    assert.match(calls[0].body.html, /When is the balance payment collected\?/);
});

test('the caller cannot choose the recipient', async () => {
    /*
      The point of the test. An extra field in the body must not be able to
      redirect the message — a public endpoint that sends mail wherever it is
      told, from a domain we have verified, is an open relay.
    */
    const { calls, restore } = stubFetch();
    try {
        await runHandler({
            ...contactSchema.parse({
                name: 'Aarohi Menon',
                email: 'aarohi@example.com',
                message: 'A perfectly ordinary question about payouts.',
            }),
            to: 'victim@elsewhere.test',
            supportEmail: 'victim@elsewhere.test',
        });
    } finally { restore(); }

    assert.equal(calls[0].body.to, 'inbox@marqueiver.com');
    assert.doesNotMatch(JSON.stringify(calls[0].body), /victim@elsewhere\.test/);
});

test('what the sender typed cannot become markup in the inbox', async () => {
    const { calls, restore } = stubFetch();
    try {
        await runHandler(contactSchema.parse({
            name: '<img src=x onerror=alert(1)>',
            email: 'aarohi@example.com',
            message: 'Why does <script>steal()</script> not run here?',
        }));
    } finally { restore(); }

    const { html } = calls[0].body;
    assert.doesNotMatch(html, /<script>/);
    assert.doesNotMatch(html, /<img src=x/);
    assert.match(html, /&lt;script&gt;/);
});

test('a name cannot inject a header into the subject line', async () => {
    const { calls, restore } = stubFetch();
    try {
        await runHandler(contactSchema.parse({
            name: 'Aarohi\r\nBcc: everyone@example.com',
            email: 'aarohi@example.com',
            message: 'An ordinary question, with an extraordinary name.',
        }));
    } finally { restore(); }

    assert.doesNotMatch(calls[0].body.subject, /[\r\n]/);
});

test('a filled honeypot is answered normally and sends nothing', async () => {
    const { calls, restore } = stubFetch();
    let out;
    try {
        out = await runHandler({
            ...contactSchema.parse({
                name: 'Aarohi Menon',
                email: 'aarohi@example.com',
                message: 'A message that a bot filled every field of.',
            }),
            website: 'http://spam.example',
        });
    } finally { restore(); }

    assert.equal(calls.length, 0, 'no email may be sent for a honeypot submission');
    /*
      And it looks exactly like a success. Telling a bot which field gave it
      away is telling it what to leave blank next time.
    */
    assert.equal(out.ok, true);
    assert.deepEqual(out.data, { received: true });
});

/* ───────────────────────────── failure is reported ─────────────────────────── */

test('an undelivered enquiry fails loudly rather than returning success', async () => {
    const original = globalThis.fetch;
    globalThis.fetch = async () => ({
        ok: false, status: 500, json: async () => ({ message: 'Internal error' }),
    });

    try {
        await assert.rejects(
            runHandler(contactSchema.parse({
                name: 'Aarohi Menon',
                email: 'aarohi@example.com',
                message: 'A question that never reached anybody.',
            })),
            (err) => {
                assert.equal(err.code, 'CONTACT_DELIVERY_FAILED');
                // Nothing kept a copy, so the message has to name the way out.
                assert.match(err.message, /inbox@marqueiver\.com/);
                return true;
            },
        );
    } finally { globalThis.fetch = original; }
});

/* ────────────────────────────── the route itself ───────────────────────────── */

test('the endpoint is rate-limited far below the global API limit', () => {
    /*
      app.js allows 300 requests a minute across /api. That is the wrong order
      of magnitude for the one route that causes mail to leave our domain.
    */
    /*
      Defining a limiter is not applying one. The first version of this test
      checked only that `rateLimit(` appeared in the file, which stayed green
      when the limiter was defined and then left out of the route's chain — the
      exact shape a careless edit takes.
    */
    assert.match(stripComments(ROUTES),
        /router\.post\('\/contact',\s*contactLimiter\s*,/,
        'the limiter must be applied to the route, not merely defined');

    assert.match(ROUTES, /rateLimit\(/);
    const max = Number(ROUTES.match(/max:\s*(\d+)/)?.[1]);
    const windowMs = ROUTES.match(/windowMs:\s*([^,]+),/)?.[1];
    assert.ok(max > 0 && max <= 10, `contact limit is ${max}, which is not a limit`);
    assert.match(windowMs, /60 \* 60 \* 1000/, 'the window should be an hour, not a minute');
});

test('the route is public on purpose, and the auth gate knows it', () => {
    /*
      The people most likely to have a question are the ones who have not signed
      up. Being public is the feature — being public *by accident* is what the
      allowlist exists to prevent.
    */
    /*
      Stripped first: "Unauthenticated because…" in the comment above the route
      contains the word, which made the first version of this assertion fail on
      the explanation of the very thing it was checking.
    */
    assert.doesNotMatch(stripComments(ROUTES), /\bauthenticate\b/);
    assert.match(AUTHCOVER, /\['POST \/api\/support\/contact',/);
});

test('validation runs at the boundary, not inside the handler', () => {
    assert.match(ROUTES, /validate\(c\.contactSchema\)/);
});

/* ──────────────────────────────── the frontend ─────────────────────────────── */

test('the form posts through the existing api client, unauthenticated', () => {
    assert.match(API, /contactSupport: \(payload\) =>/);
    assert.match(API, /req\('\/api\/support\/contact', \{ method: 'POST', body: payload, noAuth: true \}\)/);
    assert.match(LIST, /api\.contactSupport\(/);
    // No second fetch path invented for this one form.
    assert.doesNotMatch(LIST, /fetch\(/);
});

test('the dialog is the shared Modal and the fields are the shared Field', () => {
    assert.match(LIST, /import \{ Modal \} from '\.\.\/overlay'/);
    assert.match(LIST, /import \{ Field \} from '\.\.\/profile\/shared'/);
    assert.doesNotMatch(LIST, /createPortal/);
});

test('the form has all four states — idle, sending, sent, failed', () => {
    assert.match(LIST, /disabled=\{busy\}/);          // sending
    assert.match(LIST, /Sending…/);
    assert.match(LIST, /<Spinner/);
    assert.match(LIST, /sent\s*\?/);                  // sent
    assert.match(LIST, /<SuccessMark/);
    assert.match(LIST, /failure &&/);                 // failed
    assert.match(LIST, /role="alert"/);
});

test('a failed send tells the person where to write instead', () => {
    /*
      There is no stored copy to retry from, so the failure message is the only
      thing standing between the person and a question nobody ever reads.
    */
    const onFail = LIST.slice(LIST.indexOf('setFailure(err?.message'));
    assert.match(onFail.slice(0, 300), /SUPPORT_EMAIL/);
});

test('the honeypot is hidden from people but present for bots', () => {
    const pot = LIST.slice(LIST.indexOf('id="contact-website"') - 400,
                           LIST.indexOf('id="contact-website"') + 300);
    assert.match(pot, /aria-hidden="true"/);
    assert.match(pot, /tabIndex=\{-1\}/);
    assert.match(pot, /autoComplete="off"/);
    // Off-screen, not `display: none` — some bots skip what is displayed as none.
    assert.match(pot, /left-\[-9999px\]/);
    // And it is sent, or the server's check has nothing to check.
    assert.match(LIST, /website: values\.website/);
});

test('validation waits for a submit before it scolds anyone', () => {
    /*
      `touched` gates every error. Without it the email field is red from the
      first keystroke — correct, and useless, because nobody types a valid
      address one character at a time.
    */
    assert.match(LIST, /error=\{touched \? errors\.name : undefined\}/);
    assert.match(LIST, /error=\{touched \? errors\.email : undefined\}/);
    assert.match(LIST, /error=\{touched \? errors\.message : undefined\}/);
    assert.match(LIST, /if \(touched\) setErrors\(validate\(next\)\)/);
});

test('an unsent question is not lost to a stray Escape', () => {
    /*
      The dialog is dismissible, which is right for a confirmation and would be
      wrong mid-sentence — so the guard is that `sent` resets only after the
      dialog has closed, and the close is deliberate rather than automatic.
    */
    assert.match(LIST, /const close = \(\) => \{/);
    assert.match(LIST, /setTimeout\(\(\) => setSent\(false\), 300\)/);
    assert.match(LIST, /onClose=\{close\}/);
});