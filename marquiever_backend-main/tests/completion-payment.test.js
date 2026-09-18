import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.INTEGRATION_MODE = 'mock';
process.env.NODE_ENV = 'test';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(HERE, '..', 'src');
const FRONTEND = path.join(HERE, '..', '..', '..', 'frontend', 'src');

const stripComments = (s) => s
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '');

const code = (rel) => stripComments(readFileSync(path.join(SRC, rel), 'utf8'));
const jsx = (...p) => stripComments(readFileSync(path.join(FRONTEND, ...p), 'utf8'));

/**
 * The body of one function, so an assertion cannot drift into the next one.
 *
 * Anchored on the declaration rather than the first mention of the name: most of
 * these functions are called from each other, and slicing from a call site would
 * quietly test the caller instead.
 */
const fn = (src, name) => {
    const decl = new RegExp(`^(export )?(async )?function ${name}\\b`, 'm');
    const m = decl.exec(src);
    assert.ok(m, `${name} is gone`);
    const from = m.index;
    const next = src.slice(from + 1).search(/^(export )?(async )?function \w/m);
    return next === -1 ? src.slice(from) : src.slice(from, from + 1 + next);
};

const {
    completionSummary, PAYMENT_STATES, PAYOUT_STATES,
} = await import('../src/modules/deals/completion.service.js');

const COMPLETION = code('modules/deals/completion.service.js');
const DEALS_SVC = code('modules/deals/deals.service.js');
const PAYMENTS_CTRL = code('modules/payments/payments.controller.js');
const ROUTES = code('modules/deals/deals.routes.js');

/**
 * Completion: the remaining half, and the creator actually being paid.
 *
 * Everything here guards one of four ways this could quietly start lying:
 *
 *   the brand is charged for work they have not approved
 *   more is released than was ever collected, or the same money twice
 *   a deal says Completed while the creator's account is empty
 *   a campaign closes while four other creators are still shooting
 *
 * Each of those is a sentence someone would have to explain to a customer.
 */

/* ── fixtures ──────────────────────────────────────────────────────────────── */

const REEL = { contentType: 'Reel', quantity: 2, platform: 'instagram' };
const STORY = { contentType: 'Story', quantity: 3, platform: 'instagram' };

const SCHEDULE = {
    advancePct: 50, commissionPct: 12.5, commission: 7750,
    creatorNet: 54250, creatorAdvance: 27125, creatorBalance: 27125,
    advance: { amount: 31000, funded: true, fundedAt: new Date('2026-09-05T13:00:00Z') },
    balance: { amount: 31000, funded: false },
};

const sub = (label, status) => ({
    deliverable: { key: `${label.toLowerCase()}|instagram|${label === 'Reel' ? 0 : 1}`, label },
    urls: ['https://cdn.example.com/x.mp4'],
    submittedAt: new Date('2026-10-20T10:00:00Z'),
    reviewStatus: status,
    ...(status === 'approved' ? { review: { decision: 'approved', at: new Date() } } : {}),
});

const deal = (over = {}) => ({
    _id: 'd1', brand: 'u1', creator: 'u9', state: 'submitted',
    terms: { amount: 62000, contentItems: [REEL, STORY] },
    agreedTerms: { amount: 62000, contentItems: [REEL, STORY] },
    escrow: { funded: true, amount: 62000, fundedAt: new Date('2026-09-05T13:00:00Z'), schedule: SCHEDULE },
    commission: { ratePct: 12.5 },
    workSubmissions: [],
    ...over,
});

/* ── 1. nothing is owed before the work is approved ───────────────────────── */

test('the balance cannot be asked for before the work is approved', () => {
    const half = completionSummary(deal({
        workSubmissions: [sub('Reel', 'pending'), sub('Story', 'approved')],
    }));

    assert.equal(half.balance.amount, 31000, 'the remaining half is still owed');
    assert.equal(half.balance.payable, false, 'and it is not payable with a reel in review');
    assert.ok(
        half.balance.blockedBy.some((l) => /Reel/i.test(l)),
        'the refusal names what is still to review, or the brand sees a dead button',
    );
});

test('approving everything is what makes the balance payable', () => {
    const done = completionSummary(deal({
        workSubmissions: [sub('Reel', 'approved'), sub('Story', 'approved')],
    }));

    assert.equal(done.balance.payable, true);
    assert.deepEqual(done.balance.blockedBy, []);
});

test('an already-paid balance is not payable a second time', () => {
    const paid = completionSummary(deal({
        workSubmissions: [sub('Reel', 'approved'), sub('Story', 'approved')],
        escrow: {
            funded: true, amount: 62000,
            schedule: { ...SCHEDULE, balance: { amount: 31000, funded: true, fundedAt: new Date() } },
        },
    }));

    assert.equal(paid.balance.paid, true);
    assert.equal(paid.balance.payable, false, 'a paid balance must never be payable again');
});

test('the guard in the payment session is approval, and it names what is missing', () => {
    const body = fn(COMPLETION, 'createBalancePaymentSession');

    assert.match(body, /if \(summary\.balance\.paid\)[\s\S]{0,160}already been made/,
        'paying a balance twice must be refused');
    assert.match(body, /if \(!summary\.balance\.payable\)/,
        'the session must refuse an unapproved balance');
    assert.match(body, /blockedBy[\s\S]{0,400}not approved yet/,
        'the refusal must say which deliverables are blocking it');

    // The refusals come before the order is raised, not after.
    assert.ok(
        body.indexOf('summary.balance.payable') < body.indexOf('createEscrowOrder'),
        'the approval check has to run before an order exists at the gateway',
    );
});

/* ── 2. the figures are the frozen ones, not recomputed ───────────────────── */

test('the summary reads the schedule frozen at acceptance', () => {
    const s = completionSummary(deal());

    assert.equal(s.total, 62000);
    assert.equal(s.advance.amount, 31000);
    assert.equal(s.balance.amount, 31000);
    assert.equal(s.creator.net, 54250);
    assert.equal(s.creator.commission, 7750);
    assert.equal(s.creator.commissionPct, 12.5);

    // Recomputing would let a later rate change rewrite a settled agreement.
    const body = fn(COMPLETION, 'completionSummary');
    assert.ok(!/ratePct\s*\/\s*100|\*\s*0\.\d/.test(body),
        'the summary must not recompute commission — it reads the snapshot');
});

test('a single-payment collaboration has no second half to ask for', () => {
    const one = completionSummary(deal({
        escrow: { funded: true, amount: 62000, schedule: { advancePct: 100, advance: { amount: 62000, funded: true } } },
    }));

    assert.equal(one.split, false);
    assert.equal(one.balance.amount, 0);
    assert.equal(one.advance.amount, 62000, 'the one payment is the whole value');

    // And the panel disappears rather than showing a ₹0 balance.
    assert.match(jsx('components', 'deals', 'CompletionPayment.jsx'),
        /if \(!data\.split\) return null/);
});

/* ── 3. release cannot exceed what was collected, or run twice ────────────── */

test('an unpaid balance blocks the release', () => {
    assert.match(
        DEALS_SVC,
        /const balanceOwed = sched\?\.balance\?\.amount > 0 && !sched\.balance\.funded;[\s\S]{0,120}if \(balanceOwed\) \{[\s\S]{0,200}unprocessable/,
        'releasing against a half-funded escrow would pay out money nobody collected',
    );
    assert.match(DEALS_SVC, /The remaining payment has not been received/,
        'and the refusal has to say why, or it reads as a bug');
});

test('settling twice would pay twice, so it cannot happen', () => {
    assert.match(fn(DEALS_SVC, 'settleRelease'), /if \(deal\.escrow\?\.releasedAt\) return;/,
        'settleRelease must be idempotent on releasedAt');
});

test('completion settles through settleRelease rather than its own arithmetic', () => {
    assert.match(COMPLETION, /import \{[^}]*settleRelease[^}]*\} from '\.\/deals\.service\.js'/,
        'a second copy of the payout arithmetic is a second answer to what the creator is owed');
    assert.match(fn(COMPLETION, 'settleAndPayout'), /if \(!deal\.escrow\?\.releasedAt\)[\s\S]{0,200}settleRelease\(/);
});

/* ── 4. the deal completes on the bank's word, and nothing else ───────────── */

test('only the payout confirmation marks the collaboration complete', () => {
    assert.match(fn(COMPLETION, 'confirmPayout'), /to: 'completed'/,
        'confirmPayout is what completes the deal');

    for (const name of ['confirmBalanceFunded', 'settleAndPayout', 'initiateCreatorPayout']) {
        assert.ok(!/to: 'completed'/.test(fn(COMPLETION, name)),
            `${name} must not complete the deal — the money has not arrived yet`);
    }
});

test('a transfer the provider has not settled leaves the payout processing', () => {
    const body = fn(COMPLETION, 'initiateCreatorPayout');

    assert.match(body, /payout\.status = 'processing'/);
    assert.match(body, /if \(result\.status === 'success'\) return confirmPayout\(/,
        'a synchronous success still goes through confirmPayout, so completion has one door');
    assert.match(body, /return \{ payout, deal, processing: true \}/,
        'anything else stays in flight rather than being called paid');
});

test('the transfer webhook is matched on the transfer id, not the order id', () => {
    assert.match(PAYMENTS_CTRL, /TRANSFER_SUCCESS|TRANSFER_FAILED/,
        'transfer events must be handled');
    assert.match(PAYMENTS_CTRL, /confirmPayout\(\{[\s\S]{0,200}transferId/,
        'a payout is identified by its transferId — an orderId belongs to a payment in');
});

test('a funded balance is routed to the balance handler, not the advance one', () => {
    assert.match(PAYMENTS_CTRL, /txn\.tranche === 'balance'[\s\S]{0,200}confirmBalanceFunded\(/,
        'a balance webhook must not be mistaken for the advance');
});

/* ── 5. a failed payout loses nothing and retries as a new attempt ────────── */

test('a failed transfer puts the money back on the wallet', () => {
    const body = fn(COMPLETION, 'failPayout') || COMPLETION.slice(COMPLETION.indexOf('async function failPayout'));

    assert.match(body, /payout\.status = 'failed'/);
    assert.match(body, /Wallet\.findOneAndUpdate\([\s\S]{0,200}\$inc: \{ balance: payout\.netAmount/,
        'the creator\'s money must be visible on their balance, never nowhere');
});

test('a retry is a new attempt, never a rewrite of the failed one', () => {
    const body = fn(COMPLETION, 'retryCreatorPayout');

    assert.match(body, /Payout\.create\(/, 'the retry creates a row');
    assert.match(body, /supersedes: last\._id/, 'and points back at the attempt it replaces');
    assert.match(body, /attempt: \(last\.attempt \?\? 1\) \+ 1/, 'with the attempt counter moved on');
    assert.ok(!/last\.status = /.test(body), 'the failed attempt is the record — it is not edited');

    assert.match(body, /if \(last\.status === 'paid'\) throw/, 'a paid payout cannot be retried');
    assert.match(body, /if \(last\.status === 'processing'\)[\s\S]{0,120}throw/,
        'retrying a transfer already with the bank is how a creator is paid twice');
});

test('a missing payout method waits, it does not fail', () => {
    const body = fn(COMPLETION, 'initiateCreatorPayout');

    assert.match(body, /if \(!method\?\.type\) \{[\s\S]{0,200}payout\.status = 'pending'/,
        'no bank details is a form to fill in, not a failure on the creator\'s record');
    assert.match(body, /failureReason = 'No payout method on file'/);

    const missing = body.slice(body.indexOf('if (!method?.type)'), body.indexOf('const transferId'));
    assert.ok(!/status = 'failed'/.test(missing));
});

test('the wallet is debited before the transfer, and only if the money is there', () => {
    const body = fn(COMPLETION, 'initiateCreatorPayout');

    assert.match(body, /balance: \{ \$gte: payout\.netAmount \}/,
        'a conditional debit is what stops the same release being sent twice');
    assert.ok(
        body.indexOf('$inc: { balance: -payout.netAmount') < body.indexOf('payoutToBeneficiary'),
        'debit first: a transfer sent against a balance that is not there cannot be undone',
    );
});

/* ── 6. one creator finishing does not end everyone else's campaign ───────── */

test('a campaign with a live collaboration stays open', () => {
    // The conditions live in campaignClosureReadiness; closeCampaignIfFinished
    // is what acts on them. Both halves are asserted so neither can drift.
    const readiness = fn(COMPLETION, 'campaignClosureReadiness');
    const close = fn(COMPLETION, 'closeCampaignIfFinished');

    assert.match(readiness, /const running = deals\.filter\(\(d\) => !TERMINAL\.includes\(d\.state\)\)/,
        'closure has to work out what is still running');
    assert.match(readiness, /key: 'collaborations'/,
        'and a live collaboration has to be reported as a blocker');
    assert.match(close, /if \(!readiness\.ready\)[\s\S]{0,140}closed: false/,
        'any blocker keeps the campaign open');
    assert.match(close, /if \(campaign\.status !== 'open'\)[\s\S]{0,140}closed: false/,
        'a campaign the brand already closed is not reopened or re-closed');
    assert.match(COMPLETION, /const TERMINAL = \['completed', 'cancelled', 'declined'\]/);

    assert.ok(
        fn(COMPLETION, 'confirmPayout').includes('closeCampaignIfFinished'),
        'the campaign is considered at completion, not on a schedule',
    );
});

/* ── 7. what the workspace shows is what the record says ──────────────────── */

test('the panel names exactly the states the records use', () => {
    const panel = jsx('components', 'deals', 'CompletionPayment.jsx');

    assert.deepEqual(PAYMENT_STATES, ['pending', 'initiated', 'processing', 'verified', 'failed']);
    assert.deepEqual(PAYOUT_STATES, ['pending', 'processing', 'paid', 'failed']);

    const map = (name) => {
        const from = panel.indexOf(`const ${name} = {`);
        assert.notEqual(from, -1, `${name} is gone`);
        const body = panel.slice(from, panel.indexOf('};', from));
        return [...body.matchAll(/^\s{2}(\w+):/gm)].map((m) => m[1]);
    };

    assert.deepEqual(map('PAYMENT_STATE').filter((k) => k !== 'success'), PAYMENT_STATES,
        'the payment track must show the five states the brief names, in order');
    assert.deepEqual(map('PAYOUT_STATE'), PAYOUT_STATES,
        'the payout track must show the payout states, in order');

    // Only the provider-confirmed state may say the creator was paid.
    assert.match(panel, /paid: \{ label: 'Creator paid'/);
    assert.ok(!/processing: \{ label: '[^']*Creator paid/.test(panel),
        'a transfer in flight must never read as money received');
});

test('the failure path offers a retry, a detail check and a person', () => {
    const panel = jsx('components', 'deals', 'CompletionPayment.jsx');
    const block = panel.slice(panel.indexOf('function PayoutFailure'));

    assert.match(block, /onClick=\{onRetry\}/, 'retry');
    assert.match(block, /to="\/earnings"/, 'somewhere to check the details the money was sent to');
    assert.match(block, /to: 'disputed'/, 'an escalation that is a real state on the deal');
    assert.match(block, /mailto:support@marqueiver\.com/, 'and a human');
    assert.match(block, /back on the creator(&rsquo;|’|')s Marqueiver balance/,
        'the creator must be told where their money is');
});

test('the brand failure path does not send them to a page that does not exist', () => {
    const panel = jsx('components', 'deals', 'CompletionPayment.jsx');
    const block = panel.slice(panel.indexOf('function PaymentFailure'), panel.indexOf('function PayoutMethodNeeded'));

    assert.match(block, /onClick=\{onRetry\}/);
    // Marqueiver never holds the card, so there is no payment-details page here
    // to link to; App.jsx would bounce /settings/payments to the dashboard.
    assert.ok(!/settings\/payments/.test(panel),
        'a link that redirects home teaches the brand the page is broken');
    assert.match(block, /Cashfree/, 'the copy says where the card actually lives');
});

test('the workspace can reach all three completion endpoints', () => {
    const apiJs = jsx('lib', 'api.js');

    for (const [name, route] of [
        ['dealCompletion', '/completion'],
        ['startBalancePayment', '/balance-payment-session'],
        ['retryPayout', '/payout/retry'],
    ]) {
        assert.ok(apiJs.includes(name), `api.${name} is missing`);
        assert.ok(apiJs.includes(route), `the ${route} path is missing from the api client`);
        assert.ok(ROUTES.includes(route.replace(/^\//, '')), `${route} is not routed on the server`);
    }

    assert.match(ROUTES, /balance-payment-session',[\s\S]{0,80}requireRole\('brand'\)/,
        'only the brand pays the balance');
    assert.match(ROUTES, /balance-payment-session',[\s\S]{0,120}requireCompliance/);
});

test('the panel is mounted on the states where the money finishes', () => {
    const page = jsx('pages', 'DealDetailPage.jsx');

    assert.match(page, /import CompletionPayment from '\.\.\/components\/deals\/CompletionPayment'/);

    // The element itself, not just something starting with that name — a
    // renamed or removed panel has to turn this red.
    const at = page.search(/<CompletionPayment\s/);
    assert.notEqual(at, -1, 'the completion panel is not rendered anywhere');
    const mount = page.slice(at, at + 400);
    for (const prop of ['dealId=', 'role=', 'state=', 'onUpdated=']) {
        assert.ok(mount.includes(prop), `the panel is mounted without ${prop}`);
    }

    /*
      The states it is reachable in. `submitted` is where the balance is asked
      for; the payout can still be in flight in `completed`, and a dispute can
      be raised from the failure block, so it has to survive both.
    */
    const gate = page.slice(page.lastIndexOf('[', at), at);
    for (const s of ['submitted', 'revision', 'resolution', 'disputed', 'completed']) {
        assert.ok(gate.includes(`'${s}'`), `the panel has to be reachable in ${s}`);
    }
});