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
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

const code = (rel) => stripComments(readFileSync(path.join(SRC, rel), 'utf8'));
const jsx = (...p) => stripComments(readFileSync(path.join(FRONTEND, ...p), 'utf8'));

const {
    resolveDeadlineOnStart, effectiveDeadline, verifiedDelayDays, isLateAt,
    deliveryStatus, assertDeadlineChangeAllowed, timelineView, daysBetween,
    DELAY_KINDS, LATE_GRACE_HOURS,
} = await import('../src/modules/deals/timeline.service.js');
const { Deal } = await import('../src/models/Deal.js');

/**
 * The collaboration timeline and the deadline rules.
 *
 * Every assertion is about a rule that can be got wrong silently — a deadline
 * that moves on one party's word, an extension counted twice, a creator marked
 * late for the brand's week. Each was checked by breaking it and confirming
 * this file fails.
 */

const day = 24 * 3600 * 1000;
const deal = (over = {}) => ({
    state: 'in_progress',
    terms: { deadline: new Date('2026-10-01T23:59:59Z') },
    delivery: { extensionDays: 0, status: 'on_track' },
    delays: [],
    workSubmissions: [],
    schedule: {},
    ...over,
});

/* ─────────────────── a relative deadline becomes a date, once ─────────────── */

test('a relative deadline is resolved when the collaboration starts', () => {
    const d = deal({
        state: 'escrow_pending',
        terms: {},
        schedule: { deadlineMode: 'relative', deadlineDaysAfterStart: 14 },
    });

    resolveDeadlineOnStart(d, new Date('2026-09-17T09:14:00Z'));

    assert.ok(d.terms.deadline, 'the date should exist once work starts');
    assert.equal(d.terms.deadline.getFullYear(), 2026);
    assert.equal(d.terms.deadline.getMonth(), 9);  // October
    assert.equal(d.terms.deadline.getDate(), 1);

    // End of the day, not 09:14. A deadline that expires at the minute the
    // payment webhook happened to land is a deadline nobody agreed to.
    assert.equal(d.terms.deadline.getHours(), 23);
    assert.equal(d.terms.deadline.getMinutes(), 59);
});

test('resolving is idempotent, because the payment webhook retries', () => {
    const d = deal({
        state: 'escrow_pending',
        terms: {},
        schedule: { deadlineMode: 'relative', deadlineDaysAfterStart: 14 },
    });

    resolveDeadlineOnStart(d, new Date('2026-09-17T09:14:00Z'));
    const first = new Date(d.terms.deadline);
    resolveDeadlineOnStart(d, new Date('2026-09-25T00:00:00Z'));

    assert.equal(d.terms.deadline.getTime(), first.getTime(),
        'a retried webhook must not push the deadline out by another fortnight');
});

test('a fixed deadline is left exactly as agreed', () => {
    const agreed = new Date('2026-10-01T23:59:59Z');
    const d = deal({ state: 'escrow_pending', terms: { deadline: agreed }, schedule: { deadlineMode: 'fixed' } });

    resolveDeadlineOnStart(d, new Date('2026-09-17T00:00:00Z'));
    assert.equal(d.terms.deadline.getTime(), agreed.getTime());
});

test('starting the collaboration stamps the real start and locks the dates', () => {
    const d = deal({ state: 'escrow_pending', terms: {}, schedule: {} });
    const at = new Date('2026-09-17T09:14:00Z');

    resolveDeadlineOnStart(d, at);
    assert.equal(d.schedule.collaborationStartedAt.getTime(), at.getTime());
    assert.equal(d.schedule.lockedAt.getTime(), at.getTime());
});

/* ────────────────────── the deadline cannot move one-sidedly ──────────────── */

test('an agreed deadline cannot be changed by one side once work has begun', () => {
    const locked = deal({ schedule: { lockedAt: new Date('2026-09-17') } });

    assert.throws(
        () => assertDeadlineChangeAllowed(locked),
        (err) => err.code === 'DEADLINE_LOCKED' || /cannot be changed by one side/.test(err.message),
        'a locked deadline must refuse a unilateral change',
    );

    // And the refusal names the way through, or the user concludes it is broken.
    try {
        assertDeadlineChangeAllowed(locked);
    } catch (err) {
        assert.match(err.message, /change request/i);
    }
});

test('the change-request path is the one exemption', () => {
    const locked = deal({ schedule: { lockedAt: new Date('2026-09-17') } });
    assert.doesNotThrow(() => assertDeadlineChangeAllowed(locked, { viaChangeRequest: true }));

    // Before the collaboration starts there is nothing to lock.
    assert.doesNotThrow(() => assertDeadlineChangeAllowed(deal({ schedule: {} })));
});

test('the only writers of terms.deadline go through the guard', () => {
    // A new writer that skips the guard is how "deadlines require mutual
    // agreement" quietly stops being true, so the writers are enumerated.
    const writers = ['modules/deals/changeRequest.service.js', 'modules/deals/additionalTerms.service.js'];
    for (const w of writers) {
        const src = code(w);
        assert.match(src, /assertDeadlineChangeAllowed/, `${w} writes terms.deadline and must call the guard`);
    }

    const resolver = code('modules/deals/timeline.service.js');
    assert.match(resolver, /deal\.terms\.deadline = due/,
        'resolving a relative deadline is the third writer and belongs to the service that owns the lock');
});

/* ──────────────────────── verified delays, and only those ─────────────────── */

test('an unverified delay claim counts for nothing', () => {
    const d = deal({
        delays: [
            { status: 'pending', days: 5 },
            { status: 'disputed', days: 4 },
            { status: 'rejected', days: 9 },
        ],
    });
    assert.equal(verifiedDelayDays(d), 0,
        'a self-declared delay that moved the deadline would be an unlimited extension button');
});

test('a delay the brand accepted, or an admin upheld, counts', () => {
    const d = deal({ delays: [{ status: 'accepted', days: 3 }, { status: 'upheld', days: 2 }] });
    assert.equal(verifiedDelayDays(d), 5);
});

test('the agreed deadline is never rewritten by a delay', () => {
    const agreed = new Date('2026-10-01T23:59:59Z');
    const d = deal({ terms: { deadline: agreed }, delivery: { extensionDays: 3 } });

    assert.equal(effectiveDeadline(d).getTime(), agreed.getTime() + 3 * day);
    assert.equal(d.terms.deadline.getTime(), agreed.getTime(),
        'what the two sides signed has to stay readable beside what happened to it');
});

test('the creator is not marked late for verified brand-caused days', () => {
    const agreed = new Date('2026-10-01T23:59:59Z');
    const onTime = deal({ terms: { deadline: agreed } });
    const extended = deal({ terms: { deadline: agreed }, delivery: { extensionDays: 3 } });

    const submitAt = new Date('2026-10-04T12:00:00Z');   // three days past agreed
    assert.equal(isLateAt(onTime, submitAt), true, 'without the extension this is late');
    assert.equal(isLateAt(extended, submitAt), false, 'with it, the creator lost none of that time');

    // The grace is Policy 11's, and it is one place rather than two.
    assert.equal(LATE_GRACE_HOURS, 24);
});

test('the submission handler uses the shared definition of late', () => {
    const src = code('modules/deals/deals.controller.js');
    // It computed its own: `now > deadline + 24h`, against the AGREED date, so
    // the marker on a submission could disagree with the badge on the workspace
    // and with every verified delay claim on the deal.
    assert.match(src, /const late = isLateAt\(deal, now\)/);
    assert.ok(
        !/now > new Date\(deal\.terms\.deadline\.getTime\(\) \+ 24 \* 3600 \* 1000\)/.test(src),
        'the hand-rolled late check must not survive alongside the shared one',
    );
});

/* ───────────────────────────── delivery status ────────────────────────────── */

test('delivery status is derived from the effective deadline', () => {
    const d = deal();
    assert.equal(deliveryStatus(d, new Date('2026-09-20')), 'on_track');
    assert.equal(deliveryStatus(d, new Date('2026-09-30')), 'due_soon');
    assert.equal(deliveryStatus(d, new Date('2026-10-05')), 'overdue');

    // Three accepted days move every one of those boundaries.
    const ext = deal({ delivery: { extensionDays: 5 } });
    assert.equal(deliveryStatus(ext, new Date('2026-10-05')), 'due_soon');
});

test('overdue is not a deal state', () => {
    const states = Deal.schema.path('state').enumValues;
    assert.ok(!states.includes('overdue'),
        'lateness is a property of in_progress; a thirteenth state would mean every '
        + 'transition guard in the system had to learn about it');
    assert.ok(Deal.schema.path('delivery.status').enumValues.includes('overdue'));
});

test('a deal with no deadline yet is never late and never overdue', () => {
    // A relative deadline before the collaboration starts genuinely has no date.
    const d = deal({ terms: {}, schedule: { deadlineMode: 'relative', deadlineDaysAfterStart: 14 } });
    assert.equal(effectiveDeadline(d), null);
    assert.equal(isLateAt(d, new Date('2027-01-01')), false);
    assert.equal(deliveryStatus(d, new Date('2027-01-01')), 'on_track');
});

/* ─────────────────────────────── the read model ───────────────────────────── */

test('the timeline shows all seven milestones, in order', () => {
    const view = timelineView(deal({
        schedule: {
            campaignStart: new Date('2026-09-01'),
            applicationDeadline: new Date('2026-09-07'),
            selectionDeadline: new Date('2026-09-10'),
            collaborationStart: new Date('2026-09-15'),
            collaborationStartedAt: new Date('2026-09-17'),
            reviewWindowDays: 7,
        },
    }));

    assert.deepEqual(view.milestones.map((m) => m.key), [
        'campaign_start', 'application_deadline', 'selection_deadline',
        'collaboration_start', 'deliverable_deadline', 'review_window', 'final_completion',
    ]);

    // The actual start wins over the planned one, and says which it is.
    const start = view.milestones.find((m) => m.key === 'collaboration_start');
    assert.equal(start.date.getTime(), new Date('2026-09-17').getTime());
    assert.equal(start.actual, true);
});

test('an unresolved relative deadline is reported as pending, not as a date', () => {
    const view = timelineView(deal({
        terms: {},
        schedule: { deadlineMode: 'relative', deadlineDaysAfterStart: 14 },
    }));
    const due = view.milestones.find((m) => m.key === 'deliverable_deadline');

    assert.equal(due.date, null);
    assert.equal(due.pending, true);
    assert.equal(due.relativeDays, 14);
});

test('the view distinguishes counted delays from claimed ones', () => {
    const view = timelineView(deal({
        delays: [
            { _id: 'a', kind: 'late_product', description: 'x', days: 3, status: 'accepted' },
            { _id: 'b', kind: 'late_feedback', description: 'y', days: 4, status: 'pending' },
        ],
    }));
    assert.deepEqual(view.delays.map((d) => d.counted), [true, false]);
});

/* ───────────────────────────────── reminders ──────────────────────────────── */

test('every reminder is idempotent by key', () => {
    const src = code('jobs/policyJobs.js');
    const job = src.slice(src.indexOf('export async function runTimelineReminders'));

    // Each of the eight writes its key before it can be sent again. Without
    // this a restart mid-window re-notifies everyone who was already told.
    for (const key of [
        'application_deadline', 'selection_deadline', 'collaboration_start',
        'deadline_', 'overdue', 'review_pending', 'revision_',
    ]) {
        assert.ok(job.includes(key), `missing reminder: ${key}`);
    }
    assert.match(job, /\$addToSet: \{ 'schedule\.remindersSent'/);
    assert.match(job, /\$addToSet: \{ remindersSent: key \}/);
});

test('deadline reminders read the effective deadline', () => {
    const src = code('jobs/policyJobs.js');
    const job = src.slice(src.indexOf('export async function runTimelineReminders'));
    // Chasing a creator on a date a verified brand delay already moved is
    // exactly the unfair penalty the delay claim exists to undo.
    assert.match(job, /effectiveDeadline\(d\)/);
    assert.ok(!/d\.terms\.deadline\.getTime\(\)/.test(job),
        'the raw agreed date must not drive a reminder');
});

test('the scheduler runs the timeline sweep', () => {
    const src = code('jobs/policyJobs.js');
    assert.match(src, /await runTimelineReminders\(\)/);
});

/* ─────────────────────────── shape and surface ────────────────────────────── */

test('the delay kinds are the ones the brief names', () => {
    assert.deepEqual(DELAY_KINDS, [
        'late_product', 'late_approval', 'late_feedback',
        'late_clarification', 'delayed_information', 'other',
    ]);
    assert.deepEqual(Deal.schema.path('delays').schema.path('kind').enumValues, DELAY_KINDS);
});

test('only the creator reports a delay and only the brand or an admin answers', () => {
    const routes = code('modules/deals/deals.routes.js');
    assert.match(routes, /router\.post\('\/:id\/delays', requireRole\('creator'\)/);
    assert.match(routes, /router\.post\('\/:id\/delays\/:claimId\/respond'/);

    // And there is no route that simply sets a date.
    assert.ok(!/\/:id\/deadline/.test(routes),
        'a deadline setter would bypass the whole mutual-agreement rule');
});

test('days are applied once, however many times a claim is answered', () => {
    const src = code('modules/deals/timeline.service.js');
    const review = src.slice(src.indexOf('export async function reviewDelayClaim'));
    // Without the guard, accept → dispute → accept extends the deadline twice.
    assert.match(review, /!claim\.appliedAt/);
    assert.match(review, /claim\.appliedAt = new Date\(\)/);
});

test('the panel offers no way to set a deadline', () => {
    const src = jsx('components', 'deals', 'TimelinePanel.jsx');
    assert.ok(!/setDeadline|api\.updateDeadline/.test(src));
    assert.match(src, /api\.dealTimeline/);
    assert.match(src, /api\.reportDelay/);
    /*
      The overdue state has to name what can be done, or it is only a scolding.
      Asserted against the creator's branch specifically: "still submit" also
      appears in the brand's copy, so a bare match on the whole file passes even
      when the creator is told there is nothing they can do — which is what this
      test exists to prevent.
    */
    const creatorCopy = src.slice(src.indexOf('isCreator\n              ?'), src.indexOf(': \' The creator can'));
    assert.ok(creatorCopy.length > 40, 'the creator branch should be findable');
    for (const action of [/marked late/, /report it/, /change request/]) {
        assert.match(creatorCopy, action, 'an overdue creator must be told this option');
    }
});

test('daysBetween counts whole days and never goes negative', () => {
    assert.equal(daysBetween(new Date('2026-09-01'), new Date('2026-09-04')), 3);
    assert.equal(daysBetween(new Date('2026-09-04'), new Date('2026-09-01')), 0);
    assert.equal(daysBetween(null, new Date()), 0);
});

test('a missed deadline is not drawn as a met one', () => {
    const src = jsx('components', 'deals', 'TimelinePanel.jsx');

    // It drew a tick on anything whose date had passed, so an overdue
    // collaboration showed a green check beside the deadline it had missed,
    // two lines above the banner saying it was overdue.
    assert.ok(
        !/const done = Boolean\(m\.date\) && new Date\(m\.date\) <= new Date\(\)/.test(src),
        'a passed date is not a met deadline',
    );
    assert.match(src, /status === 'overdue' \? 'missed'/);
    assert.match(src, /missed: 'bg-rose-50 text-rose-600'/);
    // And the review window is only met once something was submitted into it.
    assert.match(src, /m\.openedAt \? 'met' : 'ahead'/);
});