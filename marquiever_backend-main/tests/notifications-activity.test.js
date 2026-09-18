import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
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

/**
 * Every .js file under src, so "is this emitted anywhere" is answerable.
 *
 * `skip` excludes the catalogue itself. Without it, asking whether anything
 * sends `payment_required` finds the string in the declaration that names it
 * and the test passes for every event whether or not a single one is wired —
 * which is what it did on the first draft.
 */
function allSource(dir = SRC, out = [], skip = '') {
    for (const name of readdirSync(dir)) {
        const full = path.join(dir, name);
        if (statSync(full).isDirectory()) allSource(full, out, skip);
        else if (name.endsWith('.js') && !(skip && full.endsWith(skip))) {
            out.push(stripComments(readFileSync(full, 'utf8')));
        }
    }
    return out;
}
const ALL = allSource().join('\n');
const CALLERS = allSource(SRC, [], 'notification.catalog.js').join('\n');

const { NOTIFICATION_EVENTS, SELF_DISPATCHED } =
    await import('../src/modules/notifications/notification.catalog.js');
const { ACTIVITY_ACTIONS } = await import('../src/modules/activity/activity.service.js');
const { ACTIVITY_ENTITIES } = await import('../src/models/ActivityLog.js');

const CATALOG = code('modules/notifications/notification.catalog.js');
const ACTIVITY = code('modules/activity/activity.service.js');
const ACTIVITY_MODEL = code('models/ActivityLog.js');
const NOTIF_SERVICE = code('modules/notifications/notifications.service.js');
const DEALS_SVC = code('modules/deals/deals.service.js');
const DEALS_CTRL = code('modules/deals/deals.controller.js');
const CAMPAIGNS = code('modules/campaigns/campaigns.controller.js');
const DEAL_ROUTES = code('modules/deals/deals.routes.js');

/**
 * Notifications and the activity record.
 *
 * What these guard:
 *
 *   every event the brief names reaches somebody
 *   nothing built a second notification system beside the one that exists
 *   the history records all six things the brief asks for, including the two
 *   the old derived merge could never carry
 */

/* ── 1. the brief's two lists ──────────────────────────────────────────────── */

/** The creator's list, in the brief's order, mapped to catalogue keys. */
const CREATOR_EVENTS = [
    ['Application received', 'application_received_creator'],
    ['Application shortlisted', 'application_shortlisted'],
    ['Creator selected', 'creator_selected'],
    ['Proposal received', 'proposal_received'],
    ['Counter proposal received', 'counter_proposal_received'],
    ['Proposal accepted', 'proposal_accepted'],
    ['Proposal rejected', 'proposal_rejected'],
    ['Escrow paid', 'escrow_paid'],
    ['Collaboration started', 'collaboration_started'],
    ['Deadline approaching', 'deadline_approaching'],
    ['Deliverable submitted', 'deliverable_submitted_creator'],
    ['Deliverable approved', 'deliverable_approved'],
    ['Revision requested', 'revision_requested'],
    ['Payment completed', 'payment_completed'],
    ['Payout completed', 'payout_completed'],
    ['Collaboration completed', 'collaboration_completed_creator'],
];

const BRAND_EVENTS = [
    ['Application received', 'application_received_brand'],
    ['Creator shortlisted', 'creator_shortlisted_brand'],
    ['Creator selected', 'creator_selected_brand'],
    ['Proposal accepted', 'proposal_accepted'],
    ['Proposal rejected', 'proposal_rejected'],
    ['Counter proposal received', 'counter_proposal_received'],
    ['Escrow pending', 'escrow_pending'],
    ['Deliverable submitted', 'deliverable_submitted_brand'],
    ['Revision submitted', 'revision_submitted_brand'],
    ['Payment required', 'payment_required'],
    ['Collaboration completed', 'collaboration_completed_brand'],
];

test('every notification the brief names the creator is catalogued', () => {
    for (const [label, key] of CREATOR_EVENTS) {
        assert.ok(NOTIFICATION_EVENTS[key], `"${label}" (${key}) is not in the catalogue`);
    }
});

test('every notification the brief names the brand is catalogued', () => {
    for (const [label, key] of BRAND_EVENTS) {
        assert.ok(NOTIFICATION_EVENTS[key], `"${label}" (${key}) is not in the catalogue`);
    }
});

test('every catalogued event actually reaches somebody', () => {
    /*
      The part that makes a catalogue worth having. An entry either carries its
      own copy — in which case something must call `notifyEvent` with that key —
      or it names the call site that already sends it, and that `type` must
      appear in the source. A list nothing checks is a list that drifts.
    */
    for (const [key, event] of Object.entries(NOTIFICATION_EVENTS)) {
        if (typeof event.title === 'function') {
            /*
              Searched outside the catalogue, and for the call rather than the
              string: declaring an event is not sending one, and neither is
              mentioning its key. Renaming `notifyEvent` at a call site left
              this green on the first draft.
            */
            assert.match(
                CALLERS,
                new RegExp(`\\bnotifyEvent\\(\\s*\\n?\\s*'${key}'`),
                `${key} carries copy but nothing outside the catalogue sends it`,
            );
        } else {
            assert.ok(event.emittedBy, `${key} has neither copy nor a call site`);
            assert.ok(
                ALL.includes(`'${event.type}'`) || ALL.includes(`\`${event.type}\``)
                || new RegExp(`type: \`[a-z.]*\\$\\{`).test(ALL),
                `${key} claims to be sent as ${event.type}, which appears nowhere`,
            );
        }
    }
});

test('the events that were missing are the ones this phase sends', () => {
    assert.deepEqual(new Set(SELF_DISPATCHED), new Set([
        'application_received_creator',
        'creator_shortlisted_brand',
        'creator_selected_brand',
        'deliverable_submitted_creator',
        'revision_submitted_brand',
        'payment_required',
        'collaboration_completed_brand',
    ]));
});

/* ── 2. one notification system, not two ───────────────────────────────────── */

test('the catalogue dispatches through the existing notify()', () => {
    assert.match(CATALOG, /import \{ notify \} from '\.\/notifications\.service\.js'/,
        'the brief said not to build a second notification system');
    assert.match(fn(CATALOG, 'notifyEvent'), /await notify\(\{/);

    // No second model, no second queue, no second delivery path.
    assert.ok(!/Notification\.create|new Schema|sendEmail|sendWhatsApp|sendSms/.test(CATALOG),
        'dispatch, storage and channels all stay in notifications.service.js');
});

test('a failed notification never breaks the thing it was about', () => {
    const body = fn(CATALOG, 'notifyEvent');
    assert.match(body, /try \{[\s\S]*\} catch \{[\s\S]{0,60}return null;/,
        'a notification that throws must not roll back an escrow release');
});

test('the Notification model was not changed', () => {
    const model = code('models/Notification.js');
    assert.match(model, /channel: \{ type: String, enum: \['in_app', 'email', 'sms', 'whatsapp'\]/,
        'the existing record is what stores these — it should not have needed touching');
});

/* ── 3. the events this phase wired ────────────────────────────────────────── */

test('the creator is told their application landed', () => {
    assert.match(CAMPAIGNS, /notifyEvent\('application_received_creator'/);
    // And the brand's own notification is still sent, unchanged.
    assert.match(CAMPAIGNS, /type: 'campaign\.application'/);
});

test('the brand gets a record of its own shortlist and selection', () => {
    // Scoped to the handler: `creatorDisplayName(` also matches its own
    // declaration at the top of the file, which is true whether or not
    // anything calls it.
    const body = CAMPAIGNS.slice(CAMPAIGNS.indexOf('export const decideApplicant'));

    assert.match(body, /if \(next === 'shortlisted'\) await notifyEvent\('creator_shortlisted_brand'/);
    assert.match(body, /if \(next === 'selected'\) await notifyEvent\('creator_selected_brand'/);
    assert.match(body, /await creatorDisplayName\(req\.params\.creatorId\)/,
        'a notification saying "a creator" is not a record of which one');
});

test('a submission tells the creator it arrived and the brand it is waiting', () => {
    assert.match(DEALS_CTRL, /notifyEvent\('deliverable_submitted_creator'/);
    assert.match(DEALS_CTRL, /notifyEvent\('revision_submitted_brand'/);
    assert.match(DEALS_CTRL, /const wasRevision = deal\.state === 'revision';/,
        'read before the transition, which is what moves it to submitted');
});

test('the submission path still never touches the revision counter', () => {
    /*
      An existing test asserts `revisionCount` never appears in `submitWork`,
      because a submission path that can touch the counter is one that can reset
      it. The round for the brand's notification therefore comes from the
      revision row, which already carries it.
    */
    const submit = DEALS_CTRL.slice(
        DEALS_CTRL.indexOf('export const submitWork'),
        DEALS_CTRL.indexOf('export const listDeliverables'),
    );
    assert.equal(/revisionCount/.test(submit), false);
    assert.match(submit, /answeredRound = resolveOpenRevision\(deal, added\?\._id\)\?\.round/);
});

test('approving the last deliverable asks the brand for the balance', () => {
    assert.match(DEALS_CTRL, /notifyEvent\('payment_required'/);
    const block = DEALS_CTRL.slice(DEALS_CTRL.indexOf("notifyEvent('payment_required'") - 400,
        DEALS_CTRL.indexOf("notifyEvent('payment_required'"));
    assert.match(block, /if \(allApproved\)/,
        'nothing is due before every deliverable is approved');
    assert.match(block, /sched\?\.amount > 0 && !sched\.funded/,
        'and nothing is due on a balance that is already paid, or does not exist');
});

test('completion is told to both parties', () => {
    const body = fn(DEALS_SVC, 'afterTransition');
    assert.match(body, /notifyEvent\('collaboration_completed_brand'/,
        'afterTransition picked one recipient per state, and for completed that was '
        + 'the creator alone — a brand\'s collaboration finished and nothing told it');
    assert.match(body, /if \(to === 'completed'\)/, 'and only for that state');
});

/* ── 4. the activity record ────────────────────────────────────────────────── */

test('the log carries all six things the brief asks for', () => {
    for (const field of ['action', 'actor', 'at', 'fromState', 'toState', 'entity']) {
        assert.match(ACTIVITY_MODEL, new RegExp(`\\b${field}:`), `the log has no ${field}`);
    }
    assert.match(ACTIVITY_MODEL, /actorRole: \{ type: String, enum: \['creator', 'brand', 'admin', 'system'\]/,
        'and who it was, when it was nobody');
    assert.match(ACTIVITY_MODEL, /entity: \{\s*kind: \{ type: String, enum: ACTIVITY_ENTITIES \}/,
        'the related entity is a known kind, so the history can be filtered');
});

test('the actor name is frozen, not joined at read time', () => {
    assert.match(ACTIVITY_MODEL, /actorName: \{ type: String/);
    assert.match(fn(ACTIVITY, 'record'), /User\.findById\(e\.actorId\)[\s\S]{0,140}actorName =/,
        'a join at read time renames every historical entry when somebody '
        + 'changes their display name');
});

test('recording never throws and never blocks', () => {
    assert.match(fn(ACTIVITY, 'record'), /\} catch \{[\s\S]{0,120}return null;/,
        'a history row that failed to write must not roll back an escrow release');
    assert.match(fn(ACTIVITY, 'recordAsync'), /record\(e\)\.catch\(\(\) => void 0\)/,
        'and the caller does not await a log line before doing the thing it is about');
});

test('the state change is recorded with what it came from and who moved it', () => {
    const body = fn(DEALS_SVC, 'afterTransition');
    assert.match(body, /action: 'deal\.state_changed'/);
    assert.match(body, /fromState: from,\s*\n\s*toState: to,/,
        'the previous state is the thing the derived merge could never carry');
    assert.match(body, /actorId: actorId \?\? undefined,\s*\n\s*actorRole: actor \?\? 'system',/,
        'and the person, which it could not carry either');

    // The actor has to reach it from both call sites.
    assert.match(DEALS_SVC, /afterTransition\(deal, from, to, \{ actor, actorId \}\)/);
    assert.match(DEALS_SVC, /afterTransition\(deal, from, to, \{ actor: params\.actor, actorId: params\.actorId \}\)/);
});

test('the money path records what happened to the money', () => {
    const completion = code('modules/deals/completion.service.js');
    for (const action of ['payment.verified', 'payout.paid', 'payout.failed']) {
        assert.match(completion, new RegExp(`action: '${action}'`), `${action} is not recorded`);
    }
    assert.match(completion, /action: 'payout\.failed'[\s\S]{0,200}fromState: 'processing',\s*\n\s*toState: 'failed'/,
        'a failure is a state change and is recorded as one');
});

test('every recorded action has a label', () => {
    /*
      Case-insensitive on purpose. `[a-z_.]+` silently skipped an action that
      had been renamed to something with a capital in it — so the one change
      most likely to orphan a label was the one this could not see.
    */
    const ACTION = /action: '([A-Za-z_.]+)'/g;
    const used = [...code('modules/deals/completion.service.js').matchAll(ACTION),
        ...DEALS_SVC.matchAll(ACTION),
        ...DEALS_CTRL.matchAll(ACTION),
        ...CAMPAIGNS.matchAll(ACTION),
        ...code('modules/deals/disputes.service.js').matchAll(ACTION)]
        .map((m) => m[1]);

    assert.ok(used.length > 0, 'nothing is being recorded at all');
    for (const a of new Set(used)) {
        assert.ok(ACTIVITY_ACTIONS[a], `${a} is recorded but has no label — it would render as its key`);
    }
});

test('the entity kinds recorded are ones the model allows', () => {
    /*
      Scoped to the entity block. A bare /kind: '…'/ also matches a verification
      kind and an attachment kind, neither of which this enum governs — the
      first run of this test failed on `social`, which is a verification.
    */
    const ENTITY_KIND = /entity:\s*\{\s*kind: '([a-z_]+)'/g;
    const kinds = [...code('modules/deals/completion.service.js').matchAll(ENTITY_KIND),
        ...DEALS_SVC.matchAll(ENTITY_KIND),
        ...DEALS_CTRL.matchAll(ENTITY_KIND),
        ...CAMPAIGNS.matchAll(ENTITY_KIND),
        ...code('modules/deals/disputes.service.js').matchAll(ENTITY_KIND)]
        .map((m) => m[1]);

    assert.ok(kinds.length > 0, 'no entity kinds are being recorded at all');

    for (const k of new Set(kinds)) {
        assert.ok(ACTIVITY_ENTITIES.includes(k), `${k} is not a known entity kind — mongoose would reject it`);
    }
});

test('a partial log is not presented as the whole history', () => {
    assert.match(fn(ACTIVITY, 'activityFor'), /complete: entries\.length > 0 && entries\[0\]\.action === 'deal\.created'/,
        'a history that does not begin at creation is not the whole history');
});

test('only the parties and an admin can read the history', () => {
    const body = DEALS_CTRL.slice(DEALS_CTRL.indexOf('export const getActivity'));
    assert.match(body, /!isParty && req\.auth\.role !== 'admin'/);
    assert.match(DEAL_ROUTES, /router\.get\('\/:id\/activity', c\.getActivity\)/);
});

/* ── 5. the workspace ──────────────────────────────────────────────────────── */

test('the history shows the record where it is complete, and the merge otherwise', () => {
    const panel = jsx('components', 'deals', 'ActivityHistory.jsx');

    assert.match(panel, /const useRecord = recorded\?\.complete && recorded\.entries\?\.length > 0/);
    assert.match(panel, /: activityEvents\(\{ deal, payments \}\)/,
        'the derived merge stays as the fallback');
    assert.ok(!/\[\.\.\.recorded\.entries[\s\S]{0,120}\.\.\.activityEvents/.test(panel),
        'showing both would make every act look like it happened twice');
});

test('a system act does not read as a person', () => {
    const panel = jsx('components', 'deals', 'ActivityHistory.jsx');
    assert.match(panel, /automatic: e\.actorRole === 'system' && !e\.actorName/,
        'nobody at Marqueiver verified a payment — the gateway did, on a webhook');
    assert.ok(!/'Marqueiver'/.test(panel));
});

test('a summary that repeats the title is not shown twice', () => {
    const panel = jsx('components', 'deals', 'ActivityHistory.jsx');
    assert.match(panel, /const detail = e\.summary && e\.summary !== title \? e\.summary : ''/);
});

test('the page loads the history and hands it to the panel', () => {
    const page = jsx('pages', 'DealDetailPage.jsx');
    assert.match(page, /const \{ data \} = await api\.dealActivity\(id\)/);
    assert.match(page, /<ActivityHistory deal=\{deal\} payments=\{payments\} recorded=\{activity\} \/>/);
    assert.match(page, /catch \{ setActivity\(null\); \}/,
        'a collaboration that predates the log has none, and that is not an error');
    assert.match(jsx('lib', 'api.js'), /dealActivity: \(dealId\) => req\(`\/api\/deals\/\$\{dealId\}\/activity`\)/);
});