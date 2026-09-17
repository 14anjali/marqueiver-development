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

/** Comments stripped — these files quote the old behaviour while explaining it. */
const stripComments = (s) => s
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

const code = (rel) => stripComments(readFileSync(path.join(SRC, rel), 'utf8'));
const jsx = (...p) => stripComments(readFileSync(path.join(FRONTEND, ...p), 'utf8'));

const {
    CHANGE_CATEGORIES, CHANGEABLE_FIELDS, REQUESTABLE_STATES, changeHistory,
} = await import('../src/modules/deals/changeRequest.service.js');
const { changeRequestSchema } = await import('../src/modules/deals/deals.controller.js');

/**
 * The Change Request system — the only way work outside the agreed scope gets
 * agreed.
 *
 * Four rules underneath everything here: nobody changes scope alone, the
 * original terms stay binding until the change is actually in force, every ask
 * and every answer survives, and the extra money is tracked as its own thing.
 */

const AGREED = {
    amount: 62000,
    deadline: '2026-10-27T00:00:00.000Z',
    revisionsAllowed: 3,
    lockedAt: '2026-09-05T11:00:00.000Z',
};

const deal = (over = {}) => ({
    _id: 'd1',
    state: 'in_progress',
    terms: { ...AGREED },
    agreedTerms: { ...AGREED },
    termsAmendments: [],
    changeRequests: [],
    escrow: { funded: true, amount: 62000 },
    ...over,
});

const request = (over = {}) => ({
    _id: 'cr1',
    changes: { deliverables: 'Two reels and one story' },
    reason: 'We want a story cut for the launch day takeover.',
    category: 'additional_deliverable',
    fee: { amount: 0, status: 'none' },
    version: 1,
    status: 'pending',
    proposedByRole: 'brand',
    proposedAt: '2026-10-01T09:00:00.000Z',
    ...over,
});

/* ────────────────── revision is not a change request ────────────────────── */

test('the categories name new requirements, and revision is not one of them', () => {
    /**
     * A revision is a change WITHIN the agreed scope and runs on the included
     * rounds. Offering it here as a category would let a brand file "also do a
     * story" as a revision, which is asking for a second deliverable for free.
     */
    for (const c of ['additional_deliverable', 'new_platform', 'creative_direction',
        'usage_rights', 'timeline']) {
        assert.ok(CHANGE_CATEGORIES.includes(c), `${c} is missing`);
    }
    assert.equal(CHANGE_CATEGORIES.includes('revision'), false);
});

test('the request form asks which kind of change it is before anything else', () => {
    const panel = jsx('components', 'deals', 'ChangeRequestPanel.jsx');
    assert.match(panel, /What kind of change/);
    assert.match(panel, /A fix to what was delivered is a revision/);
    // And the six categories the server accepts.
    for (const c of CHANGE_CATEGORIES) assert.match(panel, new RegExp(`'${c}'`));
});

test('the category reaches the server, validated against one list', () => {
    const ok = changeRequestSchema.safeParse({
        changes: { deadline: '2026-11-10' },
        reason: 'The festive launch moved by two weeks.',
        category: 'timeline',
    });
    assert.equal(ok.success, true);

    assert.equal(changeRequestSchema.safeParse({
        changes: { deadline: '2026-11-10' },
        reason: 'The festive launch moved by two weeks.',
        category: 'revision',
    }).success, false, 'a revision is not a change request category');
});

/* ─────────────────────── no unilateral scope change ────────────────────── */

test('the proposer cannot answer their own request', () => {
    const service = code('modules/deals/changeRequest.service.js');
    assert.match(service, /request\.proposedByRole === actorRole/);
    assert.match(service, /The other party has to answer a change request/);
});

test('a reason is required, on both sides of the wire', () => {
    assert.equal(changeRequestSchema.safeParse({
        changes: { deadline: '2026-11-10' }, category: 'timeline', reason: 'too short',
    }).success, false);
    assert.match(jsx('components', 'deals', 'ChangeRequestPanel.jsx'), /Say why — at least a sentence/);
});

test('a change request cannot be raised during a dispute or a resolution', () => {
    /**
     * Policy 10 and Policy 7 own those. Renegotiating scope while an
     * adjudication over that same scope runs would undercut both.
     */
    for (const s of ['accepted', 'escrow_pending', 'in_progress', 'submitted', 'revision']) {
        assert.equal(REQUESTABLE_STATES.has(s), true, `${s} should allow a change request`);
    }
    for (const s of ['resolution', 'disputed', 'completed', 'cancelled', 'declined',
        'invitation', 'negotiation']) {
        assert.equal(REQUESTABLE_STATES.has(s), false, `${s} must not`);
    }
});

test('the changeable fields stay a named list, not whatever arrives', () => {
    // A request that could move any field could move the commission snapshot.
    assert.equal(CHANGEABLE_FIELDS.includes('amount'), true);
    assert.equal(CHANGEABLE_FIELDS.includes('commission'), false);
    assert.equal(CHANGEABLE_FIELDS.includes('state'), false);

    const service = code('modules/deals/changeRequest.service.js');
    assert.match(service, /if \(!CHANGEABLE_FIELDS\.includes\(field\)\) continue/);
});

/* ──────────── the original terms stay binding until it is in force ─────── */

test('an accepted change with a fee does not amend anything yet', () => {
    /**
     * The rule the whole fee path rests on. Applying the amendment on acceptance
     * would bind the creator to extra work against a payment that may never
     * arrive — the exact failure the original escrow exists to prevent.
     */
    const service = code('modules/deals/changeRequest.service.js');
    const respond = service.slice(
        service.indexOf('export async function respondToChange'),
        service.indexOf('export async function fundChangeRequest'),
    );

    const feeBranch = respond.slice(respond.indexOf("if ((request.fee?.amount ?? 0) > 0)"));
    const untilReturn = feeBranch.slice(0, feeBranch.indexOf('return {'));
    assert.match(untilReturn, /status = 'awaiting_payment'/);
    assert.equal(/recordAmendment/.test(untilReturn), false,
        'nothing may be amended before the money arrives');
});

test('the amendment lands only in the funding path, and only from awaiting_payment', () => {
    const service = code('modules/deals/changeRequest.service.js');
    const fund = service.slice(service.indexOf('export async function fundChangeRequest'));
    assert.match(fund, /request\.status !== 'awaiting_payment'/);
    assert.match(fund.slice(0, 1200), /recordAmendment\(deal, \{/);
    assert.match(fund, /applyAmendmentToWorkingTerms\(deal, amendment\)/);
});

test('funding is reached only from the verified webhook', () => {
    /**
     * Same rule as the original escrow: work begins when the payment partner
     * confirms, not when somebody says it has. So nothing client-facing may call
     * it — the routes expose a checkout session and nothing else.
     */
    const routes = code('modules/deals/deals.routes.js');
    assert.match(routes, /change-requests\/:requestId\/payment-session/);
    assert.equal(/fundChangeRequest/.test(routes), false);
    assert.equal(/fundChangeRequest/.test(code('modules/deals/deals.controller.js')), false);

    const webhook = code('modules/payments/payments.controller.js');
    assert.match(webhook, /txn\.meta\?\.changeRequest/);
    assert.match(webhook, /fundChangeRequest\(\{/);
});

test('the paid change puts the collaboration back to work', () => {
    // A change accepted while the brand was reviewing means there is new work to
    // do — asking the creator to deliver in a state with no submit button is not
    // an answer.
    const fund = code('modules/deals/changeRequest.service.js');
    const body = fund.slice(fund.indexOf('export async function fundChangeRequest'));
    assert.match(body, /\['submitted', 'revision'\]\.includes\(deal\.state\)/);
    assert.match(body, /to: 'in_progress'/);
    assert.match(body, /actor: 'system'/);
});

/* ─────────────────────────── negotiation ───────────────────────────────── */

test('a counter is a new version that supersedes the one it answers', () => {
    /**
     * Not an edit. "What did they originally ask for, and what did we settle on"
     * has to survive, which it cannot if the request is rewritten in place.
     */
    const service = code('modules/deals/changeRequest.service.js');
    assert.match(service, /version: prior \? \(prior\.version \?\? 1\) \+ 1 : 1/);
    assert.match(service, /prior\.status = 'countered'/);
    assert.match(service, /supersedes: prior\._id/);

    const panel = jsx('components', 'deals', 'ChangeRequestPanel.jsx');
    assert.match(panel, /supersedes: countering\._id/);
    assert.match(panel, /Counter/);
});

test('only one request is in play at a time, and an unpaid agreement counts', () => {
    /**
     * Starting a second negotiation on top of terms that are about to move is
     * how two changes end up diffed against the same stale base.
     */
    const service = code('modules/deals/changeRequest.service.js');
    assert.match(service, /c\.status === 'pending' \|\| c\.status === 'awaiting_payment'/);
    assert.match(service, /!supersedes && livePending\(deal\)/);
});

/* ──────────────────────── the money, tracked apart ─────────────────────── */

test('only the brand may attach a fee', () => {
    // A creator attaching a fee would be invoicing through the change form, and
    // "who owes what" would point in two directions at once.
    const service = code('modules/deals/changeRequest.service.js');
    assert.match(service, /feeAmount > 0 && actorRole !== feeAllowedFrom/);
});

test('the fee is its own payment, keyed to its own request', () => {
    const service = code('modules/deals/changeRequest.service.js');
    const session = service.slice(service.indexOf('export async function createChangeRequestPaymentSession'));
    assert.match(session, /changereq_\$\{deal\.id\}_\$\{request\._id\}/);
    assert.match(session, /meta: \{ paymentSessionId: order\.paymentSessionId, changeRequest: String\(request\._id\) \}/);
    // A live session is reused — Cashfree refuses a duplicate order id.
    assert.match(session, /status: \{ \$in: \['pending', 'initiated'\] \}/);
});

test('the extra fee tops up escrow and does not rewrite the agreed value', () => {
    /**
     * `terms.amount` is what the commission snapshot and the Final Terms summary
     * were computed from. The fee joins the escrow — money now held — and stays
     * recorded on its own request.
     */
    const service = code('modules/deals/changeRequest.service.js');
    const fund = service.slice(service.indexOf('export async function fundChangeRequest'));
    assert.match(fund, /deal\.escrow\.amount = \(deal\.escrow\.amount \?\? 0\) \+ \(request\.fee\.amount \?\? 0\)/);
    assert.equal(/terms\.amount\s*=/.test(fund), false);
});

test('the agreed value still cannot be rewritten once escrow holds it', () => {
    const service = code('modules/deals/changeRequest.service.js');
    assert.match(service, /'amount' in requested && deal\.escrow\?\.funded/);
    assert.match(service, /Attach an additional fee to this change instead/);
});

test('every fee ever attached is reported as one list', () => {
    const d = deal({
        changeRequests: [
            request({ _id: 'cr1', status: 'accepted', fee: { amount: 8000, status: 'paid', paidAt: '2026-10-03' } }),
            request({ _id: 'cr2', status: 'awaiting_payment', fee: { amount: 5000, status: 'awaiting_payment' } }),
            request({ _id: 'cr3', status: 'rejected' }),
        ],
    });
    const history = changeHistory(d);

    assert.equal(history.additionalFees.length, 2, 'a change with no fee is not a fee');
    assert.deepEqual(history.additionalFees.map((f) => f.status), ['paid', 'awaiting_payment']);
    assert.equal(history.live?._id, 'cr2', 'the unpaid agreement is the live one');
    assert.equal(history.canRequest, false, 'and it blocks a second request');
});

test('the history keeps every request, including the ones that went nowhere', () => {
    const d = deal({
        changeRequests: [
            request({ _id: 'cr1', status: 'countered' }),
            request({ _id: 'cr2', status: 'rejected', version: 2, supersedes: 'cr1' }),
        ],
    });
    const history = changeHistory(d);
    assert.equal(history.changeRequests.length, 2);
    assert.equal(history.live, null);
    assert.equal(history.canRequest, true, 'nothing is in play, so a new one may be raised');
});

/* ──────────────────────────── timeline changes ─────────────────────────── */

test('a new deadline from an approved change is what the rest of the app reads', () => {
    /**
     * Reminders, the review window and the late marker all read `terms.deadline`.
     * An amendment that only appended to the record would leave them chasing the
     * original date — which is the shape of the bug where a creator is marked
     * late against a deadline both parties had agreed to move.
     */
    const service = code('modules/deals/changeRequest.service.js');
    assert.match(service, /function applyAmendmentToWorkingTerms\(deal, amendment\)/);
    assert.match(service, /else deal\.terms\[field\] = change\.to/);
    assert.match(service, /usageRights.*deal\.usageRights = change\.to/s);

    /*
      Both paths apply it — a free change on acceptance, a paid one on funding.
      Asserted per path rather than by counting occurrences: the count was 3,
      because the function's own definition matches the same text.
    */
    const respond = service.slice(
        service.indexOf('export async function respondToChange'),
        service.indexOf('export async function fundChangeRequest'),
    );
    const fund = service.slice(service.indexOf('export async function fundChangeRequest'),
        service.indexOf('export async function createChangeRequestPaymentSession'));
    assert.match(respond, /applyAmendmentToWorkingTerms\(deal, amendment\)/);
    assert.match(fund, /applyAmendmentToWorkingTerms\(deal, amendment\)/);
});

test('timeline is offered as a category of its own', () => {
    // A date change is a scope change in the only sense that matters: the
    // creator agreed to deliver by a date and is asked to agree to another.
    assert.ok(CHANGE_CATEGORIES.includes('timeline'));
    assert.match(jsx('components', 'deals', 'ChangeRequestPanel.jsx'), /A new start date or deadline/);
});

/* ─────────────────────────────── the UI ────────────────────────────────── */

test('the page reads the live request from the server, not its own guess', () => {
    /**
     * Two readers deciding independently which request is "the live one" is how
     * a page ends up offering to answer a request that has already been
     * countered.
     */
    const page = jsx('pages', 'DealDetailPage.jsx');
    assert.match(page, /const pendingChange = terms\?\.live \?\? null/);
    assert.equal(/changeRequests \?\? \[\]\)\.find/.test(page), false);
});

test('an additional deliverable can be added as a trackable line', () => {
    /**
     * Caught by looking at the page: the only editable field for "another reel"
     * was the free-text deliverables line, which reads fine and is tracked
     * nowhere — the deliverables panel still listed the original two items, so
     * the extra reel had no row, no status and nothing to submit against.
     */
    const panel = jsx('components', 'deals', 'ChangeRequestPanel.jsx');
    assert.match(panel, /key: 'contentItems', label: 'Deliverable list'/);
    assert.match(panel, /function ItemsEditor/);

    // And the server accepts it as a changeable field.
    assert.ok(CHANGEABLE_FIELDS.includes('contentItems'));
    assert.equal(changeRequestSchema.safeParse({
        changes: { contentItems: [{ contentType: 'Reel', quantity: 3 }] },
        reason: 'One more reel for the festive push.',
        category: 'additional_deliverable',
    }).success, true);
});

test('the composer points at the fee field rather than a flow it does not use', () => {
    /**
     * Caught in the rendered drawer: the note under the field list still said
     * "extra paid scope goes through additional terms instead", directly above
     * the additional-fee field that now does exactly that job.
     */
    const panel = jsx('components', 'deals', 'ChangeRequestPanel.jsx');
    assert.match(panel, /paid for with the\s+additional fee below/);
    assert.equal(/goes through additional terms instead/.test(panel), false);
});

test('an unpaid agreement says the old terms still stand', () => {
    const panel = jsx('components', 'deals', 'ChangeRequestPanel.jsx');
    assert.match(panel, /Change agreed — awaiting payment/);
    assert.match(panel, /The agreed terms still stand/);
    assert.match(panel, /work does not start on a promise/);
});

test('the creator is told they are not committed until the money is in', () => {
    const panel = jsx('components', 'deals', 'ChangeRequestPanel.jsx');
    assert.match(panel, /not committed to the extra work until/);
});

test('nothing is marked paid by the browser returning from checkout', () => {
    // The signature-verified webhook is what applies the change.
    const panel = jsx('components', 'deals', 'ChangeRequestPanel.jsx');
    assert.match(panel, /the change applies once the gateway confirms it/);
    assert.equal(/fee\.status = 'paid'/.test(panel), false);
});

test('the history shows what each change cost and when it was paid', () => {
    const h = jsx('components', 'deals', 'ActivityHistory.jsx');
    // And says it in words: the line read "Change request awaiting_payment".
    assert.match(h, /\(c\.status \?\? ''\)\.replace\(\/_\/g, ' '\)/);
    assert.match(h, /Additional fee paid/);
    assert.match(h, /c\.fee\?\.paidAt/);
    assert.match(h, /<Money amount=\{e\.amount\}/);
});