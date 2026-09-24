import { Schema, model } from 'mongoose';

/**
 * One day's reading of a connected social account.
 *
 * ── Why this collection has to exist ────────────────────────────────────────
 *
 * Every other social document in this project holds a *current* value:
 * `InstagramAccount.followers`, `FacebookPage.insights`, `YouTubeChannel
 * .subscriberCount`. Each sync overwrites them. That is correct for "how many
 * followers does this creator have right now", and it is exactly why the
 * Analytics page has carried a footnote saying growth over time cannot be
 * charted — the history was never kept, and drawing a line through a single
 * point would have meant inventing the rest.
 *
 * This collection keeps the readings. Nothing here is derived, smoothed,
 * back-filled or estimated: a row is what the platform returned on the day it
 * was read, and a day with no row is a day nobody synced. A chart built on it
 * therefore starts empty on the day the feature ships and fills in from there,
 * which is the honest shape — a growth chart that is full on day one is a
 * growth chart that made its history up.
 *
 * ── One row per day, not per sync ───────────────────────────────────────────
 *
 * The scheduled job refreshes a stale account every six hours, and a person can
 * press Sync as often as they like. Appending a row per run would give an
 * irregular series whose density depends on how often someone clicked, and
 * would grow without bound. So the key is (user, platform, day) and a sync
 * updates that day's row: the series is one point per day, and a manual sync
 * refines today's point rather than adding a second one.
 *
 * ── Nullable, never zero ────────────────────────────────────────────────────
 *
 * The same rule the media and insight documents follow. A metric a platform
 * would not serve is absent, not zero — `metrics` carries only what actually
 * came back, so a gap in the line is a gap in the data rather than a claim that
 * the creator scored nothing that day.
 */

export const SNAPSHOT_PLATFORMS = ['instagram', 'facebook', 'youtube'];

const socialSnapshotSchema = new Schema(
    {
        user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },

        platform: { type: String, enum: SNAPSHOT_PLATFORMS, required: true },

        /**
         * UTC midnight of the day this reading belongs to — the deduplication
         * key. A Date rather than a 'YYYY-MM-DD' string so range queries are
         * ordinary date comparisons and the index is useful for them.
         */
        capturedOn: { type: Date, required: true },

        /** When the row was last written, which is finer than the day bucket. */
        capturedAt: { type: Date, required: true },

        /**
         * The counters every platform has some version of, normalised so one
         * chart can plot the same line across three platforms:
         *   followers  — IG followers / FB page followers / YT subscribers
         *   following  — Instagram only; null elsewhere
         *   contentCount — IG media count / YT video count
         *   lifetimeViews — YouTube's channel view total; null elsewhere
         *
         * All default to null, so "not served" and "zero" stay different.
         */
        followers: { type: Number, default: null },
        following: { type: Number, default: null },
        contentCount: { type: Number, default: null },
        lifetimeViews: { type: Number, default: null },

        /**
         * The platform's own insight metrics for the day, flattened to plain
         * numbers: `{ reach: 1240, total_interactions: 88 }`.
         *
         * Only metrics the platform actually served are present — the
         * `{ available: false }` entries that `normaliseInsights` produces are
         * dropped rather than stored as nulls, because a key that is absent
         * cannot later be mistaken for a measurement.
         *
         * Mixed for the reason `InstagramMedia.insights` is Mixed: the metric
         * names belong to Meta and Google, who retire them on their own
         * schedule. `impressions` disappearing in April 2025 would have been a
         * migration against a pinned schema; here it is simply a key that stops
         * appearing.
         */
        metrics: { type: Schema.Types.Mixed, default: {} },
    },
    { timestamps: true },
);

/**
 * One row per user, per platform, per day.
 *
 * This is what makes `recordSnapshot` idempotent: an upsert on this key updates
 * today's reading instead of appending a second one, so pressing Sync five
 * times produces one point, not five.
 */
socialSnapshotSchema.index({ user: 1, platform: 1, capturedOn: 1 }, { unique: true });

/** The chart query: one user's series for one platform, oldest first. */
socialSnapshotSchema.index({ user: 1, platform: 1, capturedOn: -1 });

export const SocialSnapshot = model('SocialSnapshot', socialSnapshotSchema);