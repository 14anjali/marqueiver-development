/**
 * Migration — move campaign applications onto the six-status vocabulary.
 *
 * Applications used to have three statuses: `pending`, `accepted`, `rejected`.
 * They now have six — `applied`, `under_review`, `shortlisted`, `selected`,
 * `rejected`, `withdrawn` — because a creator asking "where is my application"
 * was being answered with a field that only ever said "not decided yet".
 *
 * Two of the old values were renamed:
 *
 *   pending  → applied
 *   accepted → selected
 *
 * `rejected` means the same thing and is left alone.
 *
 * ── Why this is safe to defer, and why you should not ──────────────────────
 *
 * Both old values are still in the schema enum, so nothing breaks before this
 * runs: mongoose validates on write, and a campaign holding a `pending`
 * applicant would otherwise fail to save the moment a *new* creator applied to
 * it — a failure with nothing in it to suggest the cause. Keeping the legacy
 * values avoids that, and this script removes the need for them.
 *
 * It also backfills `history`, which is what the creator's status timeline
 * reads. An application with no history shows as a status with no date, so
 * existing rows get one entry built from `appliedAt`, and a second from
 * `decidedAt` where a decision was recorded.
 *
 * Safe to run repeatedly: it only touches applications still on a legacy value
 * or still without history.
 *
 *   node src/utils/migrate-application-statuses.js           # report only
 *   node src/utils/migrate-application-statuses.js --apply   # make the changes
 */
import { connectDb, disconnectDb } from '../config/db.js';
import { Campaign } from '../models/index.js';

const APPLY = process.argv.includes('--apply');
const say = (...a) => console.log(APPLY ? '[migrate]' : '[dry-run]', ...a);

const RENAME = { pending: 'applied', accepted: 'selected' };

export async function migrateApplicationStatuses({ apply = false } = {}) {
    const campaigns = await Campaign.find({ 'applicants.0': { $exists: true } });

    let renamed = 0;
    let backfilled = 0;
    let touchedCampaigns = 0;

    for (const campaign of campaigns) {
        let changed = false;

        for (const applicant of campaign.applicants) {
            const mapped = RENAME[applicant.status];
            if (mapped) {
                say(`  ${campaign.id}: applicant ${applicant.creator} "${applicant.status}" → "${mapped}"`);
                if (apply) applicant.status = mapped;
                renamed += 1;
                changed = true;
            }

            if (!applicant.history?.length) {
                const current = mapped ?? applicant.status;
                const entries = [{
                    status: 'applied',
                    at: applicant.appliedAt ?? campaign.createdAt ?? new Date(),
                    byRole: 'creator',
                    by: applicant.creator,
                }];

                // A decided application gets its decision as a second entry, so
                // the timeline shows movement rather than a single dot.
                if (current !== 'applied' && applicant.decidedAt) {
                    entries.push({
                        status: current,
                        at: applicant.decidedAt,
                        byRole: 'brand',
                        by: campaign.brand,
                    });
                }

                say(`  ${campaign.id}: applicant ${applicant.creator} history backfilled (${entries.length} entries)`);
                if (apply) applicant.history = entries;
                backfilled += 1;
                changed = true;
            }
        }

        if (changed) {
            touchedCampaigns += 1;
            if (apply) await campaign.save();
        }
    }

    return { campaigns: campaigns.length, touchedCampaigns, renamed, backfilled };
}

async function main() {
    await connectDb();
    say('scanning campaigns with applicants…');

    const result = await migrateApplicationStatuses({ apply: APPLY });

    say(`campaigns scanned:  ${result.campaigns}`);
    say(`campaigns touched:  ${result.touchedCampaigns}`);
    say(`statuses renamed:   ${result.renamed}`);
    say(`histories added:    ${result.backfilled}`);

    if (!APPLY) say('nothing was written — re-run with --apply');
    await disconnectDb();
}

// Only when run directly, so the function above stays importable by a test.
if (process.argv[1] && process.argv[1].endsWith('migrate-application-statuses.js')) {
    main().catch((err) => {
        console.error('[migrate] failed:', err);
        process.exit(1);
    });
}