import { Campaign, Deal } from '../models/index.js';
import { transitionDeal } from '../modules/deals/deals.service.js';
import { notify } from '../modules/notifications/notifications.service.js';
import { REVIEW_WINDOW_DAYS, RESOLUTION_AUTO_DAYS } from '../modules/deals/dealStateMachine.js';
import {
    effectiveDeadline, deliveryStatus, DEADLINE_WARNING_DAYS,
} from '../modules/deals/timeline.service.js';

/**
 * Scheduled policy jobs — Policy 5.3, 5.5, 10.3.
 *
 * In-process scheduler rather than a queue: the platform runs a single API
 * process today, and adding Redis for three periodic sweeps would be
 * infrastructure without a payer. Every job is idempotent and driven by
 * database state rather than by in-memory timers, so a restart loses nothing
 * and a missed tick is picked up on the next run. If the deployment ever scales
 * to multiple instances this needs a lock — see `SCHEDULER_ENABLED`.
 *
 * Jobs:
 *  - 5.3 — Brand review reminders at day 3 and day 6, then automatic
 *    completion and release at day 7.
 *  - 5.5 — Resolution option C (release without use, 50/50) applies
 *    automatically after 7 days without agreement.
 *  - 10.3 — dispute SLA breach surfacing for Admin.
 *  - Timeline reminders — the eight moments a collaboration can quietly stall
 *    at. See `runTimelineReminders` below.
 */

const TICK_MS = Number(process.env.SCHEDULER_TICK_MS ?? 15 * 60 * 1000); // 15 min

/**
 * Off by default in test. Set SCHEDULER_ENABLED=false on every instance but one
 * if the API is ever horizontally scaled, otherwise two instances will race to
 * auto-complete the same Collaboration.
 */
const enabled = () => process.env.SCHEDULER_ENABLED !== 'false' && process.env.NODE_ENV !== 'test';

const daysAgo = (n) => new Date(Date.now() - n * 24 * 3600 * 1000);

/**
 * Policy 5.3 — "If the Brand does not respond within 7 days, the deliverable is
 * deemed approved and payment is released."
 *
 * Deemed approval is not a dispute and not a penalty; it is the policy's
 * default outcome, so it runs as `system` and takes the normal release path,
 * which deducts commission and writes the Payout record like any other release.
 */
export async function runAutoCompletion(now = new Date()) {
    const due = await Deal.find({
        state: 'submitted',
        reviewDeadline: { $lte: now },
        'escrow.funded': true,
        'escrow.releasedAt': null,
    }).select('_id title brand creator').lean();

    const completed = [];
    for (const d of due) {
        try {
            await transitionDeal({
                dealId: String(d._id),
                to: 'completed',
                actor: 'system',
                actorId: null,
                note: `Automatically completed — the Brand did not respond within ${REVIEW_WINDOW_DAYS} days (Policy 5.3)`,
                releaseReason: 'auto_completion',
            });
            completed.push(String(d._id));

            for (const [user, body] of [
                [d.creator, `"${d.title}" was automatically completed and your payment has been released.`],
                [d.brand, `"${d.title}" was automatically completed because the review period ended without a response.`],
            ]) {
                await notify({
                    user: String(user),
                    type: 'deal.auto_completed',
                    title: 'Collaboration completed automatically',
                    body,
                    data: { dealId: String(d._id) },
                }).catch(() => void 0);
            }
        } catch (err) {
            // One bad deal must not stop the sweep.
            console.error(`[scheduler] auto-completion failed for ${d._id}:`, err.message);
        }
    }
    return completed;
}

/**
 * Policy 5.3 — review reminders. `reviewRemindersSent` records which have gone
 * out so a restart cannot send day 3 twice.
 */
export async function runReviewReminders(now = new Date()) {
    const sent = [];
    for (const day of [3, 6]) {
        const cutoff = new Date(now.getTime() - day * 24 * 3600 * 1000);
        const deals = await Deal.find({
            state: 'submitted',
            'workSubmissions.submittedAt': { $lte: cutoff },
            reviewRemindersSent: { $ne: day },
        }).select('_id title brand reviewDeadline').lean();

        for (const d of deals) {
            const remaining = REVIEW_WINDOW_DAYS - day;
            await notify({
                user: String(d.brand),
                type: 'deal.review_reminder',
                title: `Review needed on "${d.title}"`,
                body: `You have ${remaining} day${remaining === 1 ? '' : 's'} left to approve or request a revision. `
                    + 'After that the collaboration completes automatically and payment is released.',
                data: { dealId: String(d._id), day },
            }).catch(() => void 0);

            await Deal.updateOne({ _id: d._id }, { $addToSet: { reviewRemindersSent: day } });
            sent.push({ deal: String(d._id), day });
        }
    }
    return sent;
}

/**
 * Policy 5.5 option C — "release without use", 50/50, applied automatically if
 * the parties do not agree an outcome within 7 days of entering Resolution.
 */
export async function runResolutionAutoOptionC(now = new Date()) {
    const due = await Deal.find({
        state: 'resolution',
        resolutionDeadline: { $lte: now },
        'escrow.releasedAt': null,
    }).select('_id title brand creator escrow').lean();

    const applied = [];
    for (const d of due) {
        try {
            await Deal.updateOne({ _id: d._id }, { $set: { resolutionOption: 'C' } });
            await transitionDeal({
                dealId: String(d._id),
                to: 'completed',
                actor: 'system',
                actorId: null,
                note: `Resolution option C applied automatically after ${RESOLUTION_AUTO_DAYS} days (Policy 5.5)`,
                creatorShare: (d.escrow?.amount ?? 0) / 2,
            });
            applied.push(String(d._id));

            for (const user of [d.creator, d.brand]) {
                await notify({
                    user: String(user),
                    type: 'deal.resolution_auto',
                    title: 'Resolution applied automatically',
                    body: `No outcome was agreed on "${d.title}" within ${RESOLUTION_AUTO_DAYS} days, so the fee has been `
                        + 'split equally and the Brand may not use the content.',
                    data: { dealId: String(d._id) },
                }).catch(() => void 0);
            }
        } catch (err) {
            console.error(`[scheduler] resolution option C failed for ${d._id}:`, err.message);
        }
    }
    return applied;
}


/* ══════════════════════════ timeline reminders ═══════════════════════════ */

/**
 * The eight reminders, in one sweep.
 *
 * All of them share three properties, and every one of the three is the
 * difference between a reminder system and a spam generator:
 *
 *  - **Idempotent by key.** Each reminder writes a stable key into
 *    `schedule.remindersSent` (or the campaign equivalent) and is filtered out
 *    on the next pass. A restart mid-window cannot re-send "3 days left", and a
 *    tick that runs twice does nothing the second time.
 *  - **Driven by the database, not by a timer.** Nothing is scheduled in
 *    memory, so a process that was down for six hours catches up on its next
 *    tick instead of silently skipping everyone who was due meanwhile.
 *  - **Sent to the party who can act.** A reminder to somebody with no action
 *    available teaches them to ignore the next one.
 *
 * The deadline reminders read the **effective** deadline, so a creator with a
 * verified brand-caused delay is not chased on a date that no longer applies —
 * which would be precisely the unfair penalty the delay claim exists to undo.
 */
export async function runTimelineReminders(now = new Date()) {
    const sent = [];
    const push = (type, id) => sent.push({ type, id: String(id) });

    /* ── 1 & 2. application and selection deadlines (campaign-level) ──────── */

    for (const [field, key, audience, copy] of [
        ['applicationDeadline', 'application_deadline', 'creators',
            'Applications close in 1 day.'],
        ['selectionDeadline', 'selection_deadline', 'brand',
            'You have 1 day left to select creators for this campaign.'],
    ]) {
        const soon = new Date(now.getTime() + 24 * 3600 * 1000);
        const campaigns = await Campaign.find({
            status: 'open',
            [`schedule.${field}`]: { $gt: now, $lte: soon },
            remindersSent: { $ne: key },
        }).select('_id title brand applicants').lean();

        for (const c of campaigns) {
            // Creators are reminded through the applications they already have;
            // the platform does not broadcast to people who never applied.
            const recipients = audience === 'brand'
                ? [c.brand]
                : (c.applicants ?? []).map((a) => a.creator).filter(Boolean);

            for (const user of recipients) {
                await notify({
                    user: String(user),
                    type: `campaign.${key}`,
                    title: `"${c.title}"`,
                    body: copy,
                    data: { campaignId: String(c._id) },
                }).catch(() => void 0);
            }
            await Campaign.updateOne({ _id: c._id }, { $addToSet: { remindersSent: key } });
            push(key, c._id);
        }
    }

    /* ── 3. collaboration start ───────────────────────────────────────────── */

    const startingSoon = await Deal.find({
        state: { $in: ['accepted', 'escrow_pending'] },
        'schedule.collaborationStart': { $gt: now, $lte: new Date(now.getTime() + 24 * 3600 * 1000) },
        'schedule.remindersSent': { $ne: 'collaboration_start' },
    }).select('_id title brand creator state').lean();

    for (const d of startingSoon) {
        // Escrow is what starts the work, so an unfunded deal a day from its
        // start date is a reminder to the brand, not a countdown for the creator.
        const waitingOnBrand = d.state !== 'in_progress';
        await notify({
            user: String(waitingOnBrand ? d.brand : d.creator),
            type: 'deal.collaboration_start',
            title: `"${d.title}" starts tomorrow`,
            body: waitingOnBrand
                ? 'Fund the collaboration so the creator can begin on time.'
                : 'Work begins tomorrow.',
            data: { dealId: String(d._id) },
        }).catch(() => void 0);
        await Deal.updateOne({ _id: d._id }, { $addToSet: { 'schedule.remindersSent': 'collaboration_start' } });
        push('collaboration_start', d._id);
    }

    /* ── 4 & 5. deliverable deadline approaching ──────────────────────────── */

    const active = await Deal.find({
        state: 'in_progress',
        'terms.deadline': { $ne: null },
    }).select('_id title brand creator terms delivery schedule workSubmissions state').lean();

    for (const d of active) {
        const due = effectiveDeadline(d);
        if (!due) continue;
        const msLeft = due.getTime() - now.getTime();

        for (const day of DEADLINE_WARNING_DAYS) {
            const key = `deadline_${day}d`;
            if ((d.schedule?.remindersSent ?? []).includes(key)) continue;
            // The window for each warning is the day it names, so a deal that
            // passes 3 days and 1 day between ticks still gets both.
            if (msLeft <= 0 || msLeft > day * 24 * 3600 * 1000) continue;

            await notify({
                user: String(d.creator),
                type: 'deal.deadline_approaching',
                title: `${day} day${day === 1 ? '' : 's'} left on "${d.title}"`,
                body: `Your deliverables are due ${due.toDateString()}.`,
                data: { dealId: String(d._id), daysLeft: day },
            }).catch(() => void 0);

            await Deal.updateOne({ _id: d._id }, { $addToSet: { 'schedule.remindersSent': key } });
            push(key, d._id);
        }
    }

    /* ── 6. overdue ───────────────────────────────────────────────────────── */

    for (const d of active) {
        const status = deliveryStatus(d, now);
        if (status !== 'overdue') continue;

        const already = (d.schedule?.remindersSent ?? []).includes('overdue');
        await Deal.updateOne({ _id: d._id }, {
            $set: {
                'delivery.status': 'overdue',
                ...(d.delivery?.overdueAt ? {} : { 'delivery.overdueAt': now }),
            },
            $addToSet: { 'schedule.remindersSent': 'overdue' },
        });
        if (already) continue;

        const due = effectiveDeadline(d);
        /*
          Both sides are told, and the creator's message names the way out.

          Nothing is cancelled and no money moves: Policy 11 accepts a late
          submission and marks it, and the resolution actions available here —
          submit anyway, agree a new date through a change request, or report a
          brand-caused delay — are all things a person does, not things a timer
          does to them.
        */
        await notify({
            user: String(d.creator),
            type: 'deal.overdue',
            title: `"${d.title}" is overdue`,
            body: `The deliverable deadline (${due.toDateString()}) has passed. You can still submit — `
                + 'it will be marked late. If the delay was caused by the brand, report it, or agree a '
                + 'new date with a change request.',
            data: { dealId: String(d._id) },
        }).catch(() => void 0);

        await notify({
            user: String(d.brand),
            type: 'deal.overdue',
            title: `"${d.title}" is overdue`,
            body: `The deliverable deadline (${due.toDateString()}) has passed without a submission.`,
            data: { dealId: String(d._id) },
        }).catch(() => void 0);

        push('overdue', d._id);
    }

    /* ── 7. brand review pending ──────────────────────────────────────────── */

    /*
      Policy 5.3's own reminders at day 3 and 6 are `runReviewReminders` above
      and are not duplicated here. This is the nudge on the first day, which is
      the one that most often clears the queue before a window is anywhere near
      running out.
    */
    const awaitingReview = await Deal.find({
        state: 'submitted',
        reviewDeadline: { $gt: now },
        'schedule.remindersSent': { $ne: 'review_pending' },
    }).select('_id title brand reviewDeadline').lean();

    for (const d of awaitingReview) {
        await notify({
            user: String(d.brand),
            type: 'deal.review_pending',
            title: `Deliverables waiting on "${d.title}"`,
            body: `Review them by ${new Date(d.reviewDeadline).toDateString()} — after that the `
                + 'collaboration completes automatically and payment is released.',
            data: { dealId: String(d._id) },
        }).catch(() => void 0);
        await Deal.updateOne({ _id: d._id }, { $addToSet: { 'schedule.remindersSent': 'review_pending' } });
        push('review_pending', d._id);
    }

    /* ── 8. revision deadline ─────────────────────────────────────────────── */

    /*
      A revision round has no deadline of its own in the data, and inventing one
      would be inventing an obligation neither party agreed to. What it has is
      the collaboration's deadline, which a round opened near the end can put at
      risk — so the reminder is keyed to the round and says what is actually
      true: the round is open and the deadline is close.
    */
    const inRevision = await Deal.find({
        state: 'revision',
        'terms.deadline': { $ne: null },
    }).select('_id title creator terms delivery schedule revisionCount state').lean();

    for (const d of inRevision) {
        const key = `revision_${d.revisionCount ?? 0}_due`;
        if ((d.schedule?.remindersSent ?? []).includes(key)) continue;

        const due = effectiveDeadline(d);
        if (!due) continue;
        const msLeft = due.getTime() - now.getTime();
        if (msLeft > DEADLINE_WARNING_DAYS[0] * 24 * 3600 * 1000) continue;

        await notify({
            user: String(d.creator),
            type: 'deal.revision_deadline',
            title: `Revision ${d.revisionCount} open on "${d.title}"`,
            body: msLeft > 0
                ? `The collaboration deadline is ${due.toDateString()}. Resubmit before then.`
                : `The collaboration deadline (${due.toDateString()}) has passed with a revision still open.`,
            data: { dealId: String(d._id), round: d.revisionCount },
        }).catch(() => void 0);

        await Deal.updateOne({ _id: d._id }, { $addToSet: { 'schedule.remindersSent': key } });
        push(key, d._id);
    }

    return sent;
}

async function tick() {
    try {
        await runReviewReminders();
        await runTimelineReminders();
        await runAutoCompletion();
        await runResolutionAutoOptionC();
    } catch (err) {
        console.error('[scheduler] tick failed:', err.message);
    }
}

let handle = null;

export function startScheduler() {
    if (!enabled()) return null;
    if (handle) return handle;
    // First run shortly after boot so a restart during a due window catches up.
    setTimeout(tick, 30_000);
    handle = setInterval(tick, TICK_MS);
    handle.unref?.();
    console.log(`[scheduler] policy jobs running every ${Math.round(TICK_MS / 60000)} min`);
    return handle;
}

export function stopScheduler() {
    if (handle) clearInterval(handle);
    handle = null;
}