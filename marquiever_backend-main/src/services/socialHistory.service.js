import { logger } from '../config/logger.js';
import { describeError } from '../utils/describeError.js';
import { SocialSnapshot, SNAPSHOT_PLATFORMS } from '../models/SocialSnapshot.js';

/**
 * Reading and writing the social history the Analytics page charts.
 *
 * ── Writing: a sync must never fail because of this ─────────────────────────
 *
 * `socialSync.service.js` is built on the rule that one failed call must not
 * fail the whole sync, and a snapshot is the least important thing that
 * happens during one — it is a record of the sync, not the sync itself. So
 * `recordSnapshot` swallows its own errors and reports them by returning
 * false. Losing one day's point is a gap in a chart; letting it throw would
 * mean a creator's followers stop refreshing because a write to a history
 * collection failed.
 *
 * ── Reading: no gap filling ─────────────────────────────────────────────────
 *
 * `readHistory` returns the days that were actually recorded, in order, and
 * nothing else. It does not interpolate between them, does not carry the last
 * value forward across a gap, and does not pad the window back to its start.
 * A week where nobody synced is a week with no points, and the chart is
 * supposed to show that rather than draw a confident straight line across it.
 */

/** The windows the UI offers, in days. */
export const RANGES = {
    '7D': 7,
    '30D': 30,
    '3M': 90,
    '6M': 180,
    '1Y': 365,
};

export const DEFAULT_RANGE = '30D';

/** UTC midnight of the day a reading belongs to — the per-day bucket key. */
export function dayBucket(at = new Date()) {
    const d = new Date(at);
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

/**
 * Flatten `normaliseInsights` output to the numbers that were actually served.
 *
 * `{ reach: { available: true, value: 12 }, impressions: { available: false } }`
 * becomes `{ reach: 12 }`. The unavailable entries are dropped rather than
 * stored as nulls: a key that is absent from a stored reading cannot later be
 * read back as a measurement of zero.
 */
export function flattenMetrics(insights) {
    const out = {};
    for (const [name, m] of Object.entries(insights ?? {})) {
        if (!m || typeof m !== 'object') continue;
        if (m.available !== true) continue;
        if (typeof m.value !== 'number' || !Number.isFinite(m.value)) continue;
        out[name] = m.value;
    }
    return out;
}

/**
 * Record (or refresh) today's reading for one platform.
 *
 * Upserts on (user, platform, day), so several syncs in a day refine one point
 * instead of appending several.
 *
 * @returns {Promise<boolean>} whether the row was written
 */
export async function recordSnapshot(userId, platform, reading = {}) {
    if (!userId || !SNAPSHOT_PLATFORMS.includes(platform)) return false;

    try {
        const now = new Date();
        const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

        await SocialSnapshot.updateOne(
            { user: userId, platform, capturedOn: dayBucket(now) },
            {
                $set: {
                    user: userId,
                    platform,
                    capturedOn: dayBucket(now),
                    capturedAt: now,
                    followers: num(reading.followers),
                    following: num(reading.following),
                    contentCount: num(reading.contentCount),
                    lifetimeViews: num(reading.lifetimeViews),
                    metrics: flattenMetrics(reading.insights),
                },
            },
            { upsert: true, runValidators: true },
        );
        return true;
    } catch (err) {
        // Deliberately swallowed — see the file header.
        logger.warn('Social snapshot not recorded', { platform, ...describeError(err) });
        return false;
    }
}

/**
 * Opening and latest values for one series, and the change between them.
 *
 * Returns `null` for `change` when the window holds fewer than two readings:
 * one point is a value, not a trend, and printing "0%" for it would claim the
 * number had been measured twice and held still.
 *
 * Exported because it is the piece worth testing directly — the arithmetic a
 * percentage badge on the page depends on.
 */
export function summarise(points, key) {
    const read = (p) => (key in p ? p[key] : p.metrics?.[key]);
    const seen = (points ?? [])
        .map((p) => ({ at: p.capturedOn, value: read(p) }))
        .filter((p) => typeof p.value === 'number' && Number.isFinite(p.value));

    if (!seen.length) return { latest: null, opening: null, change: null, changePct: null, points: 0 };

    const opening = seen[0];
    const latest = seen[seen.length - 1];
    if (seen.length < 2) {
        return { latest: latest.value, opening: null, change: null, changePct: null, points: 1 };
    }

    const change = latest.value - opening.value;
    return {
        latest: latest.value,
        opening: opening.value,
        change,
        // A percentage against a zero opening is undefined, not infinite.
        changePct: opening.value === 0 ? null : (change / opening.value) * 100,
        points: seen.length,
    };
}

/**
 * One platform's recorded history for a window.
 *
 * `coverage.firstEver` is what lets the UI say "history starts 12 Mar" instead
 * of showing an empty chart with no explanation — the difference between a
 * feature that looks broken and one that is honestly young.
 */
export async function readHistory(userId, platform, range = DEFAULT_RANGE) {
    const days = RANGES[range] ?? RANGES[DEFAULT_RANGE];
    const to = dayBucket();
    const from = new Date(to.getTime() - (days - 1) * 24 * 60 * 60 * 1000);

    const rows = await SocialSnapshot
        .find({ user: userId, platform, capturedOn: { $gte: from, $lte: to } })
        .sort({ capturedOn: 1 })
        .lean();

    const first = await SocialSnapshot
        .findOne({ user: userId, platform })
        .sort({ capturedOn: 1 })
        .select('capturedOn')
        .lean();

    const points = rows.map((r) => ({
        at: r.capturedOn,
        followers: r.followers ?? null,
        following: r.following ?? null,
        contentCount: r.contentCount ?? null,
        lifetimeViews: r.lifetimeViews ?? null,
        metrics: r.metrics ?? {},
    }));

    // Every metric name that appears anywhere in the window, so the UI can
    // offer exactly the series this account actually has rather than a fixed
    // list of buttons, three of which would chart nothing.
    const metricNames = [...new Set(rows.flatMap((r) => Object.keys(r.metrics ?? {})))].sort();

    return {
        platform,
        range,
        from,
        to,
        points,
        metricNames,
        coverage: {
            days,
            recorded: points.length,
            firstEver: first?.capturedOn ?? null,
        },
        summary: {
            followers: summarise(rows, 'followers'),
            ...Object.fromEntries(metricNames.map((n) => [n, summarise(rows, n)])),
        },
    };
}