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

const fn = (src, name) => {
    const m = new RegExp(`^(export )?(async )?function ${name}\\b`, 'm').exec(src);
    assert.ok(m, `${name} is gone`);
    const next = src.slice(m.index + 1).search(/^(export )?(async )?function \w/m);
    return next === -1 ? src.slice(m.index) : src.slice(m.index, m.index + 1 + next);
};

const {
    DISPUTE_REASONS, DISPUTE_STAGES, DISPUTE_REASON_LABELS,
    DISPUTE_STAGE_LABELS, ALWAYS_RAISABLE_REASONS, OPEN_STAGES,
} = await import('../src/models/Dispute.js');
const { canRaise, DISPUTABLE_STATES, EVIDENCE_SECTIONS } =
    await import('../src/modules/deals/disputes.service.js');
const { inspectMessage, protectionWarning, PROTECTION_FLAGS } =
    await import('../src/modules/messaging/platformProtection.js');

const DISPUTES = code('modules/deals/disputes.service.js');
const HOLD = code('modules/deals/disputeHold.js');
const DEALS_SVC = code('modules/deals/deals.service.js');
const COMPLETION = code('modules/deals/completion.service.js');
const MESSAGING = code('modules/messaging/messaging.controller.js');
const MESSAGE_MODEL = code('models/Message.js');
const DISPUTE_MODEL = code('models/Dispute.js');
const DEAL_ROUTES = code('modules/deals/deals.routes.js');
const ADMIN_ROUTES = code('modules/admin/admin.routes.js');

/**
 * Disputes, and keeping the collaboration on Marqueiver.
 *
 * What these guard:
 *
 *   every category the brief names can actually be raised, and only when it should
 *   an open dispute freezes the money — and nothing else
 *   the evidence the brief lists is all there, and read rather than copied
 *   an attempt to take the payment off-platform is recorded, not silenced
 */

/* ── 1. the eight categories ───────────────────────────────────────────────── */

test('every category the brief names exists', () => {
    assert.deepEqual(DISPUTE_REASONS, [
        'payment_issue',
        'deliverable_disagreement',
        'scope_disagreement',
        'cancellation',
        'major_delay',
        'fraud_abuse',
        'policy_violation',
        'other',
    ]);

    for (const r of DISPUTE_REASONS) {
        assert.ok(DISPUTE_REASON_LABELS[r], `${r} would render as its own key`);
    }
});

test('a category is a key, not what somebody typed', () => {
    assert.match(DISPUTE_MODEL, /reason: \{ type: String, enum: DISPUTE_REASONS, required: true \}/,
        'free-text categories cannot be triaged, routed or counted');
    assert.match(DISPUTE_MODEL, /detail: \{ type: String/,
        'and the person\'s own words still have somewhere to go');
});

test('the ordinary categories can only be raised on a live collaboration', () => {
    const live = { state: 'submitted' };
    const done = { state: 'completed' };

    assert.equal(canRaise(live, 'deliverable_disagreement').allowed, true);
    assert.equal(canRaise(done, 'deliverable_disagreement').allowed, false);
    assert.match(canRaise(done, 'deliverable_disagreement').reason, /completed/,
        'the refusal has to say what state it is in');

    // And the list is the state machine's own, not a second one.
    assert.deepEqual(DISPUTABLE_STATES, ['in_progress', 'submitted', 'revision', 'resolution']);
});

test('fraud and policy violations can be raised after the fact', () => {
    assert.deepEqual(ALWAYS_RAISABLE_REASONS, ['fraud_abuse', 'policy_violation']);

    for (const r of ALWAYS_RAISABLE_REASONS) {
        assert.equal(canRaise({ state: 'completed' }, r).allowed, true,
            `${r} is usually discovered after the collaboration finished`);
        assert.equal(canRaise({ state: 'cancelled' }, r).allowed, true);
    }

    // But not before there is a collaboration at all.
    assert.equal(canRaise({ state: 'negotiation' }, 'fraud_abuse').allowed, false);
});

test('a report on a finished collaboration does not un-finish it', () => {
    assert.equal(canRaise({ state: 'completed' }, 'fraud_abuse').movesDealState, false,
        'the money is already with the creator — reversing that is a determination, '
        + 'not a side effect of filing a report');
    assert.equal(canRaise({ state: 'submitted' }, 'fraud_abuse').movesDealState, true);

    assert.match(fn(DISPUTES, 'raiseDispute'), /if \(verdict\.movesDealState\) \{[\s\S]{0,200}to: 'disputed'/,
        'the deal only moves when the verdict says it may');
});

test('an unknown category is refused', () => {
    assert.equal(canRaise({ state: 'submitted' }, 'i_am_cross').allowed, false);
});

/* ── 2. the seven stages ───────────────────────────────────────────────────── */

test('the flow is the one the brief draws, in order', () => {
    assert.deepEqual(DISPUTE_STAGES, [
        'raised', 'hold', 'review', 'evidence_review', 'resolution', 'settlement', 'closed',
    ]);
    for (const s of DISPUTE_STAGES) assert.ok(DISPUTE_STAGE_LABELS[s], `${s} has no label`);
    assert.deepEqual(OPEN_STAGES, DISPUTE_STAGES.filter((s) => s !== 'closed'));
});

test('the hold is applied when the dispute is raised, not when an agent gets to it', () => {
    const body = fn(DISPUTES, 'raiseDispute');
    /*
      Anchored at the start of the line, so the call cannot be made conditional
      and still pass. "Held, unless…" is not a hold.
    */
    assert.match(body, /^ {4}await appendStage\(dispute, \{\n\s+stage: 'hold',/m,
        'a dispute whose money kept moving while it queued would settle before anyone read it');
    assert.match(body, /byRole: 'system'/, 'nobody pressed a button for it');
});

test('stages only move forward', () => {
    const body = fn(DISPUTES, 'advanceDispute');
    assert.match(body, /if \(next <= from\)[\s\S]{0,200}throw/,
        'a case that could be rewound would let a resolution be quietly undone');
    assert.match(body, /\['settlement', 'closed'\]\.includes\(to\)[\s\S]{0,200}throw/,
        'settlement and closure follow the determination — they are not stages to click');
});

test('every stage entry is kept, not overwritten', () => {
    assert.match(DISPUTE_MODEL, /stages: \{ type: \[stageEntrySchema\], default: \[\] \}/,
        '"when did this reach evidence review" has to be answerable');
    assert.match(fn(DISPUTES, 'appendStage'), /dispute\.stages\.push\(/);
});

test('one open dispute per collaboration, held by an index', () => {
    assert.match(DISPUTE_MODEL, /partialFilterExpression: \{ open: true \}/,
        'two open disputes means two adjudicators deciding the same money');
    assert.match(DISPUTE_MODEL, /unique: true/);
    assert.match(DISPUTE_MODEL, /this\.open = this\.stage !== 'closed'/,
        '`open` must be derived from `stage`, or the two disagree');

    const body = fn(DISPUTES, 'raiseDispute');
    assert.match(body, /Dispute\.findOne\(\{ deal: deal\._id, open: true \}\)[\s\S]{0,200}conflict/,
        'and a readable refusal for the ordinary case');
    assert.match(body, /err\?\.code === 11000/, 'and the index for the race');
});

/* ── 3. the determination is the existing money path ───────────────────────── */

test('the settlement runs through the transition that already moves disputed money', () => {
    const body = fn(DISPUTES, 'resolveDispute');
    assert.match(body, /transitionDeal\(\{[\s\S]{0,300}creatorPayout: creatorShare/,
        'a second implementation is a second answer to what each party was owed');
    assert.ok(!/settleRelease\(/.test(DISPUTES),
        'disputes must not settle escrow themselves');
    assert.match(DEALS_SVC, /effect === 'dispute_determination'/,
        'the determination effect is still where the money arithmetic lives');
});

test('an outcome that moves no money says so and moves none', () => {
    const body = fn(DISPUTES, 'resolveDispute');
    assert.match(body, /\['creator_favour', 'brand_favour', 'split'\]\.includes\(outcome\)/,
        'only the money outcomes reach the money path');
    assert.match(body, /outcome === 'no_action' \|\| outcome === 'withdrawn'/,
        'and a no-action outcome carries no split');
});

test('the parties are not shown the note written for the next adjudicator', () => {
    const body = fn(DISPUTES, 'publicDispute');
    assert.match(body, /summary: d\.resolution\.summary/);
    assert.ok(!/internalNote/.test(body),
        'a note written to be candid becomes a note written for an audience '
        + 'the moment the parties can read it');
});

/* ── 4. the hold: money only ───────────────────────────────────────────────── */

test('the hold refuses the three money paths', () => {
    assert.match(COMPLETION, /assertNoPaymentHold\(String\(deal\._id\), \{ what: 'The remaining payment' \}\)/);
    assert.match(COMPLETION, /assertNoPaymentHold\(String\(deal\._id\), \{ what: 'The creator payout' \}\)/);
    assert.match(DEALS_SVC, /assertNoPaymentHold\(String\(deal\._id\), \{ what: 'Releasing the escrow' \}\)/);
});

test('the hold refuses nothing else', () => {
    /*
      The instruction is explicit: do not interfere with a normal collaboration
      unless a dispute requires it. Messaging, submissions, revisions and change
      requests are where a dispute actually gets resolved, and freezing them
      pushes the conversation somewhere nobody can read it.
    */
    for (const rel of [
        'modules/messaging/messaging.controller.js',
        'modules/deals/deliverables.service.js',
        'modules/deals/revisions.service.js',
        'modules/deals/changeRequest.service.js',
    ]) {
        assert.ok(!/assertNoPaymentHold/.test(code(rel)),
            `${rel} must not be held — a dispute freezes money, not the collaboration`);
    }
});

test('the balance is refused before it asks for an approval that is being disputed', () => {
    const body = fn(COMPLETION, 'createBalancePaymentSession');
    assert.ok(
        body.indexOf('assertNoPaymentHold') < body.indexOf('summary.balance.payable'),
        '"approve the deliverables first" is the wrong sentence for a brand who is '
        + 'disputing those very deliverables',
    );
});

test('the determination itself is never held', () => {
    // The hold sits inside `release_escrow`. `dispute_determination` is a
    // different effect and does not pass through it — a hold that blocked the
    // only thing able to lift it would be a deadlock.
    const release = DEALS_SVC.slice(
        DEALS_SVC.indexOf("if (effect === 'release_escrow')"),
        DEALS_SVC.indexOf("if (effect === 'dispute_determination')"),
    );
    assert.match(release, /assertNoPaymentHold/);
    const determination = DEALS_SVC.slice(DEALS_SVC.indexOf("if (effect === 'dispute_determination')"));
    assert.ok(!/assertNoPaymentHold/.test(determination));
});

test('the refusal says the money is safe', () => {
    assert.match(HOLD, /The money is safe and nothing has been lost/,
        'the first thing either party assumes when a payment is refused is that '
        + 'something has happened to their money');
    assert.match(HOLD, /DISPUTE_REASON_LABELS\[dispute\.reason\]/, 'and names which dispute');
});

test('the hold does not import the deal service', () => {
    // deals → disputes → deals is a module cycle around the money path.
    assert.ok(!/deals\.service\.js/.test(HOLD));
    assert.ok(!/completion\.service\.js/.test(HOLD));
});

/* ── 5. evidence ───────────────────────────────────────────────────────────── */

test('the bundle carries every record the brief lists', () => {
    assert.deepEqual(EVIDENCE_SECTIONS, [
        'messages', 'proposals', 'terms', 'submissions',
        'revisions', 'payments', 'timeline', 'changeRequests',
    ]);

    const body = fn(DISPUTES, 'evidenceBundle');
    for (const section of EVIDENCE_SECTIONS) {
        assert.match(body, new RegExp(`\\b${section}:`), `the bundle has no ${section}`);
    }
});

test('the evidence is read from the records, not copied into the dispute', () => {
    const body = fn(DISPUTES, 'evidenceBundle');

    // Each section names its real source.
    assert.match(body, /Message\.find\(\{ deal: deal\._id \}\)/);
    assert.match(body, /Offer\.find\(\{ thread: thread\._id \}\)/);
    assert.match(body, /Transaction\.find\(\{ deal: deal\._id \}\)/);
    assert.match(body, /Payout\.find\(\{ deal: deal\._id \}\)/);
    assert.match(body, /timelineView\(deal\)/);

    // And the dispute stores none of it.
    assert.ok(!/messages:|submissions:|payments:/.test(DISPUTE_MODEL),
        'a copy taken at raise time is a second version of the truth');
});

test('a flagged message travels with the evidence', () => {
    assert.match(fn(DISPUTES, 'evidenceBundle'), /flags: m\.flags \?\? \[\]/,
        'who proposed going around the platform, and when, is the point of recording it');
});

test('both parties can read the case being decided about them', () => {
    const controller = code('modules/deals/deals.controller.js');
    const body = controller.slice(controller.indexOf('export const getEvidence'));
    assert.match(body, /isParty \|\| req\.auth\.role === 'admin'|!isParty && req\.auth\.role !== 'admin'/,
        'a party who cannot see the case cannot answer it');
    assert.match(DEAL_ROUTES, /'\/:id\/evidence'/);
});

/* ── 6. platform protection ────────────────────────────────────────────────── */

test('a proposal to pay outside the platform is flagged', () => {
    for (const text of [
        'Send the 31000 to my UPI 9876543210@paytm',
        'Can we settle this directly outside Marqueiver?',
        'Lets skip escrow and I will pay you',
        'Account HDFC0001234, name Damyanti',
        'razorpay.me/damyanti',
    ]) {
        assert.ok(inspectMessage(text).length > 0, `not flagged: ${text}`);
    }
});

test('an ordinary message is not flagged', () => {
    /*
      A detector that cries wolf gets ignored, and this one is read by the two
      people least able to tell a false positive from a real one. A phone
      number is how a shoot gets arranged.
    */
    for (const text of [
        'I will pay the balance today',
        'Email me at damyanti@gmail.com',
        'My number is 9876543210, call me after the shoot',
        'The payment went through, thanks!',
        'Please approve so the platform can release the payment',
        'Shall we do the shoot outside, in daylight?',
        '',
    ]) {
        assert.deepEqual(inspectMessage(text), [], `wrongly flagged: ${text}`);
    }
});

test('the message is delivered, not blocked', () => {
    const body = MESSAGING.slice(MESSAGING.indexOf('export const sendMessage'),
        MESSAGING.indexOf('async function warnBothParties'));

    assert.match(body, /const flags = inspectMessage\(b\.body\)/);
    assert.match(body, /await Message\.create\(/, 'the message is still written');
    assert.match(body, /flags: flags\.map/, 'and the flag travels on the record');

    /*
      Nothing may throw between inspecting the message and writing it. Any
      refusal in that window is a block, whatever it is worded as — and blocking
      the sentence does not stop the payment, it moves the conversation to
      WhatsApp where nothing can be warned about or used as evidence.
    */
    const between = body.slice(
        body.indexOf('inspectMessage'),
        body.indexOf('await Message.create('),
    );
    assert.ok(!/\bthrow\b|assertNoPaymentHold/.test(between),
        'the send path must not refuse a message on the strength of a flag');
});

test('both parties are warned, not only the sender', () => {
    const body = fn(MESSAGING, 'warnBothParties');
    assert.match(body, /for \(const user of \[deal\.brand, deal\.creator\]\)/,
        'the person being asked to pay off-platform is the one carrying the risk');
});

test('the warning explains what is actually lost', () => {
    const w = protectionWarning(inspectMessage('pay me outside Marqueiver'));
    assert.ok(w, 'a flagged message must produce a warning');
    assert.match(w.body, /no escrow/i);
    assert.match(w.body, /dispute/i);
    assert.equal(protectionWarning([]), null, 'and a clean message produces none');
});

test('the flag is stored on the message it belongs to', () => {
    assert.match(MESSAGE_MODEL, /flags: \{[\s\S]{0,400}key: \{ type: String, required: true \}/,
        'a separate moderation store is one more thing that can fail to be joined');
    assert.match(MESSAGE_MODEL, /match: \{ type: String/,
        'a human has to be able to see what the detector saw');
});

test('the detector does not know who is speaking', () => {
    const protection = code('modules/messaging/platformProtection.js');
    assert.ok(!/senderRole|role|isBrand|isCreator/.test(protection),
        'a detector that took the role would sooner or later be asked to be lenient with one');
    assert.deepEqual(new Set(PROTECTION_FLAGS).size, PROTECTION_FLAGS.length);
});

/* ── 7. the workspace and the adjudicator ──────────────────────────────────── */

test('the form offers only the categories the server allows', () => {
    const panel = jsx('components', 'deals', 'DisputePanel.jsx');

    assert.match(panel, /data\.reasons\.filter\(\(r\) => r\.allowed\)/,
        'a greyed-out option nobody can pick is a question about why');
    assert.ok(!/payment_issue|deliverable_disagreement/.test(panel),
        'the categories come from the server, not from a copy in the browser');
});

test('the panel says what is held and what is not', () => {
    const panel = jsx('components', 'deals', 'DisputePanel.jsx');
    const hold = panel.slice(panel.indexOf('function HoldNotice'));

    assert.match(hold, /Nothing has been lost/);
    assert.match(hold, /still message, send work and request\s+revisions/,
        'that the collaboration carries on is the part people do not expect');
});

test('the stages shown are the ones this dispute actually passed through', () => {
    const panel = jsx('components', 'deals', 'DisputePanel.jsx');
    const stages = panel.slice(panel.indexOf('function Stages'));

    assert.match(stages, /new Set\(\(reached \?\? \[\]\)\.map\(\(s\) => s\.stage\)\)/,
        'a case withdrawn at review never passed through evidence review, and ticking '
        + 'it because it comes earlier in the list would invent a step');
});

test('a flagged message is marked in the thread and not hidden', () => {
    const chat = jsx('components', 'deals', 'DealChat.jsx');
    assert.match(chat, /<ProtectionFlag flags=\{m\.flags\} \/>/);
    assert.ok(!/blur|hidden.*flags|flags.*\?\s*null\s*:/.test(chat),
        'the message was delivered; hiding it afterwards would be the platform '
        + 'editing a conversation it later asks an adjudicator to read');
});

test('the adjudicator gets the evidence with the case', () => {
    const admin = code('modules/admin/admin.controller.js');
    const body = admin.slice(admin.indexOf('export const getDispute'));
    assert.match(body, /evidence: await evidenceBundle\(/,
        'an adjudicator who has to go and fetch the evidence sometimes decides without it');

    assert.match(ADMIN_ROUTES, /'\/disputes\/:id\/decide', requireAdminLevel\('finance'\)/,
        'a determination moves escrow');
    assert.match(ADMIN_ROUTES, /'\/flagged-messages'/);
});

test('the workspace can reach the dispute endpoints', () => {
    const apiJs = jsx('lib', 'api.js');
    for (const [name, route] of [
        ['dealDisputes', '/disputes'],
        ['raiseDispute', '/disputes'],
        ['dealEvidence', '/evidence'],
    ]) {
        assert.ok(apiJs.includes(name), `api.${name} is missing`);
        assert.ok(apiJs.includes(route), `${route} is missing from the api client`);
    }
    assert.match(DEAL_ROUTES, /router\.get\('\/:id\/disputes', c\.getDisputes\)/);
    assert.match(DEAL_ROUTES, /router\.post\('\/:id\/disputes', validate\(c\.raiseDisputeSchema\), c\.openDispute\)/);
});

test('reporting something is not behind the compliance gate', () => {
    const raise = DEAL_ROUTES.slice(DEAL_ROUTES.indexOf("router.post('/:id/disputes'"));
    const line = raise.slice(0, raise.indexOf('\n'));
    assert.ok(!/requireCompliance/.test(line),
        'a party mid-compliance-review is exactly the party most likely to need to '
        + 'report something, and a gate there is how a problem goes unreported');
});

test('a completed collaboration still shows its disputes', () => {
    const page = jsx('pages', 'DealDetailPage.jsx');
    const at = page.search(/<DisputePanel\s/);
    assert.notEqual(at, -1, 'the dispute panel is not rendered anywhere');

    const gate = page.slice(Math.max(0, at - 260), at);
    for (const s of ['in_progress', 'disputed', 'completed', 'cancelled']) {
        assert.ok(gate.includes(`'${s}'`), `the panel has to be reachable in ${s}`);
    }
});

test('there is one review form on the page, not two', () => {
    const page = jsx('pages', 'DealDetailPage.jsx');
    assert.match(page, /<ReviewPanel\s/);
    assert.ok(!/api\.createReview\(/.test(page),
        'the page had its own review form as well as the panel, and a completed '
        + 'collaboration showed both');
    assert.ok(!/reviewSubmitted|setReviewRating/.test(page),
        'and its state is gone with it');
});