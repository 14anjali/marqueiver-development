/**
 * Cleanup — release social accounts still claimed by deleted users.
 *
 * ── What went wrong ─────────────────────────────────────────────────────────
 *
 * `deleteAccount` anonymised the User and cleared the profile's mirrored
 * `socialAccounts`, and left the connection rows themselves — `InstagramAccount`,
 * `FacebookPage`, `YouTubeChannel` — untouched, still carrying the deleted
 * user's id and the provider's account id.
 *
 * `assertNotLinkedElsewhere` asks "does another user hold this provider
 * account?" and never asks whether that user still exists. So every social
 * account belonging to a deleted user stayed permanently claimed: the next
 * person to connect it was told it belonged to another Marqueiver account, and
 * nothing in the product could release it — the disconnect endpoints all
 * require a session as the owner, and the owner can no longer sign in.
 *
 * `deleteAccount` now calls `disconnectAllSocials`, so no new rows are
 * orphaned. This clears the ones stranded before that fix.
 *
 * ── What counts as orphaned ─────────────────────────────────────────────────
 *
 * Two cases, both meaning "the owner is gone":
 *
 *   deleted   the User row exists and carries `deletedAt` — an account deleted
 *             through the product, which anonymises rather than erases.
 *   missing   no User row with that id at all — a record removed directly in
 *             the database, or from before deletion was a flow.
 *
 * A row whose owner is a live account is never touched, which is the whole
 * point: an active user's Instagram must keep blocking everybody else. That is
 * asserted by `tests/social-orphan-cleanup.test.js` rather than left to this
 * comment.
 *
 * ── Safety ──────────────────────────────────────────────────────────────────
 *
 * Dry by default: it prints what it would delete and writes nothing until
 * `--apply`. Safe to run repeatedly — a second run finds nothing, because the
 * first one removed it. It touches no financial, consent or collaboration
 * record, and nothing on Instagram, Facebook or YouTube: this deletes
 * Marqueiver's copy of a connection whose owner no longer exists.
 *
 *   node src/utils/cleanup-orphaned-socials.js            # report only
 *   node src/utils/cleanup-orphaned-socials.js --apply    # delete them
 */
import { connectDb, disconnectDb } from '../config/db.js';
import { logger } from '../config/logger.js';
import {
    User, InstagramAccount, InstagramMedia, FacebookPage, YouTubeChannel, SocialSnapshot,
} from '../models/index.js';

const APPLY = process.argv.includes('--apply');
const say = (...a) => console.log(APPLY ? '[cleanup]' : '[dry-run]', ...a);

/** The connection rows, and the provider id each one is blocking with. */
const COLLECTIONS = [
    { label: 'Instagram account', model: () => InstagramAccount, idField: 'igUserId' },
    { label: 'Facebook Page', model: () => FacebookPage, idField: 'facebookPageId' },
    { label: 'YouTube channel', model: () => YouTubeChannel, idField: 'youtubeChannelId' },
];

/** Cached content behind those connections. Blocks nobody; goes with them. */
const DEPENDENTS = [
    { label: 'Instagram media', model: () => InstagramMedia },
    { label: 'social snapshot', model: () => SocialSnapshot },
];

/**
 * Every user id that no longer owns anything — deleted, or gone entirely.
 *
 * Resolved from the ids actually present on social rows rather than by listing
 * all deleted users: the set of orphans is bounded by the connections that
 * exist, and a platform with a million deleted accounts and four stale
 * connections should cost four lookups, not a million.
 */
async function orphanedOwners() {
    const ids = new Set();
    for (const c of [...COLLECTIONS, ...DEPENDENTS]) {
        const rows = await c.model().find({}).select('user').lean();
        for (const r of rows) if (r.user) ids.add(String(r.user));
    }
    if (!ids.size) return { orphans: new Set(), scanned: 0 };

    const live = await User.find({ _id: { $in: [...ids] } })
        .select('_id deletedAt')
        .lean();

    const liveById = new Map(live.map((u) => [String(u._id), u]));

    const orphans = new Set();
    for (const id of ids) {
        const user = liveById.get(id);
        // No row at all, or a row that has been deleted. Anything else is a
        // live account and its claim on the provider account stands.
        if (!user || user.deletedAt) orphans.add(id);
    }
    return { orphans, scanned: ids.size };
}

export async function cleanupOrphanedSocials() {
    const { orphans, scanned } = await orphanedOwners();
    say(`${scanned} user(s) own social connection rows; ${orphans.size} of them are gone`);

    if (!orphans.size) return { released: [], deleted: 0 };

    const owners = [...orphans];
    const released = [];
    let deleted = 0;

    for (const c of COLLECTIONS) {
        const rows = await c.model().find({ user: { $in: owners } })
            .select(`user ${c.idField}`)
            .lean();

        for (const row of rows) {
            // Printed so the operator can see which provider accounts are about
            // to be freed, rather than being handed only a count.
            say(`  ${c.label} ${row[c.idField] ?? '(no id)'} — owner ${row.user} is gone`);
            released.push({ platform: c.label, providerId: row[c.idField] ?? null });
        }

        if (APPLY && rows.length) {
            const res = await c.model().deleteMany({ user: { $in: owners } });
            deleted += res.deletedCount ?? 0;
        }
    }

    for (const d of DEPENDENTS) {
        const count = await d.model().countDocuments({ user: { $in: owners } });
        if (!count) continue;
        say(`  ${count} ${d.label} row(s) belonging to gone owners`);
        if (APPLY) {
            const res = await d.model().deleteMany({ user: { $in: owners } });
            deleted += res.deletedCount ?? 0;
        }
    }

    say(APPLY
        ? `deleted ${deleted} row(s); ${released.length} provider account(s) released`
        : `would delete rows for ${released.length} provider account(s)`);

    return { released, deleted };
}

/* Run directly, not when imported by a test. */
const isMain = process.argv[1]?.endsWith('cleanup-orphaned-socials.js');

if (isMain) {
    try {
        await connectDb();
        const result = await cleanupOrphanedSocials();
        say('done', { released: result.released.length, deleted: result.deleted });
        if (!APPLY) {
            say('');
            say('Nothing was written. Re-run with --apply to delete these rows.');
        }
    } catch (err) {
        logger.error('Orphaned social cleanup failed', err);
        process.exitCode = 1;
    } finally {
        await disconnectDb().catch(() => {});
    }
}