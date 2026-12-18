/**
 * Everything Campaign Analytics knows, derived from the deals themselves.
 *
 * ── Why this is a separate module of pure functions ─────────────────────────
 *
 * `GET /api/deals` returns whole, unprojected Deal documents — `state`,
 * `timeline[]`, `workSubmissions[]`, `terms.amount`, `revisions[]`, the lot. So
 * every figure on the page is a derivation, not a fetch, and a derivation is
 * where a plausible-looking mistake hides best: an on-time rate whose
 * denominator quietly includes submissions nobody has reviewed yet looks
 * completely normal on screen and is wrong.
 *
 * Pulling them out here means the arithmetic behind every badge can be tested
 * directly, with known deals in and known numbers out, rather than only being
 * looked at.
 *
 * ── The rule these all follow ───────────────────────────────────────────────
 *
 * A rate with nothing to divide by is `null`, never `0` and never `100`. "No
 * collaborations have finished yet" and "every collaboration failed" are
 * opposite statements, and `0%` says the second one.
 */

/* ────────────────────────────── the states ──────────────────────────────── */

/**
 * The twelve states a Deal can hold, grouped the way a creator reads them.
 *
 * Taken from `dealStateMachine.js`, not invented. `declined` sits with
 * `cancelled` because from the creator's side both mean the collaboration
 * ended without work being done — but they are counted separately anywhere the
 * distinction matters, because declining an invitation is not the same thing
 * as a funded campaign being cancelled.
 */
export const STAGE_BUCKETS = {
  pending: ['invitation', 'negotiation', 'accepted', 'escrow_pending'],
  ongoing: ['in_progress', 'submitted', 'revision', 'resolution', 'disputed'],
  completed: ['completed'],
  cancelled: ['cancelled', 'declined'],
};

/** Reading order for the working stages, used by the progress rail. */
export const STAGE_ORDER = [
  'invitation', 'negotiation', 'accepted', 'escrow_pending',
  'in_progress', 'submitted', 'revision', 'resolution', 'disputed',
  'completed', 'declined', 'cancelled',
];

export const STAGE_LABEL = {
  invitation: 'Invited',
  negotiation: 'Negotiating',
  accepted: 'Accepted',
  escrow_pending: 'Awaiting funding',
  in_progress: 'In progress',
  submitted: 'Submitted',
  revision: 'Revision requested',
  resolution: 'Needs resolution',
  disputed: 'Disputed',
  completed: 'Completed',
  declined: 'Declined',
  cancelled: 'Cancelled',
};

export const bucketOf = (state) => Object.keys(STAGE_BUCKETS)
  .find((b) => STAGE_BUCKETS[b].includes(state)) ?? null;

/* ─────────────────────────────── timeframes ─────────────────────────────── */

export const RANGE_DAYS = {
  '7D': 7, '30D': 30, '3M': 90, '6M': 180, '1Y': 365, All: null,
};

export const RANGE_IDS = ['7D', '30D', '3M', '6M', '1Y', 'All'];

/**
 * When a deal first entered a state.
 *
 * Read from `timeline[]`, which the state machine appends to on every
 * transition — the *first* entry into a state, not the latest, because a deal
 * that went `in_progress → revision → in_progress` started work once.
 *
 * Returns null rather than a guess when the deal has no such entry. Deals that
 * predate the timeline exist, and dating them from `createdAt` would put work
 * on a day it did not happen.
 */
export function enteredAt(deal, state) {
  const hit = (deal?.timeline ?? []).find((t) => t?.to === state && t?.at);
  if (hit) return new Date(hit.at);
  // A deal sitting in its opening state has not transitioned into it.
  if (state === 'invitation' && deal?.createdAt) return new Date(deal.createdAt);
  return null;
}

/** Deals whose `createdAt` falls inside the window. `All` filters nothing. */
export function withinRange(deals, range) {
  const days = RANGE_DAYS[range];
  if (!days) return [...(deals ?? [])];
  const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
  return (deals ?? []).filter((d) => d?.createdAt && new Date(d.createdAt).getTime() >= cutoff);
}

/* ──────────────────────────────── the counts ────────────────────────────── */

export function stageCounts(deals) {
  const out = {
    total: 0, pending: 0, ongoing: 0, completed: 0, cancelled: 0, declined: 0, byState: {},
  };

  for (const d of deals ?? []) {
    const state = d?.state;
    if (!state) continue;
    out.total += 1;
    out.byState[state] = (out.byState[state] ?? 0) + 1;

    const bucket = bucketOf(state);
    if (bucket) out[bucket] += 1;
    if (state === 'declined') out.declined += 1;
  }
  return out;
}

/**
 * Of the collaborations that reached an end, how many completed.
 *
 * The denominator is settled deals only. Counting the ones still running
 * against the creator would mean a busy month reads as a falling success rate,
 * which is the opposite of true — and it would move every time a new invitation
 * arrived, which is not something a creator did.
 */
export function completionRate(deals) {
  const c = stageCounts(deals);
  const settled = c.completed + c.cancelled;
  if (!settled) return null;
  return (c.completed / settled) * 100;
}

/* ─────────────────────────── the delivery record ────────────────────────── */

/**
 * Every work submission across a set of deals, flattened.
 *
 * `late` is the server's own flag, stamped when the submission was made
 * (`workSubmissions[].late`). Recomputing it in the browser from a deadline
 * would produce a different answer, because the server accounts for approved
 * brand-fault delays and granted extensions that the list response does not
 * carry.
 */
export function submissions(deals) {
  const out = [];
  for (const d of deals ?? []) {
    for (const s of d?.workSubmissions ?? []) {
      out.push({
        dealId: d._id,
        contentType: s?.deliverable?.contentType ?? null,
        platform: s?.deliverable?.platform ?? null,
        label: s?.deliverable?.label ?? null,
        submittedAt: s?.submittedAt ?? null,
        reviewStatus: s?.reviewStatus ?? null,
        late: s?.late === true,
      });
    }
  }
  return out;
}

/**
 * Approved as a share of reviewed.
 *
 * Reviewed, not submitted: a submission still waiting on the brand has not
 * been rejected, and putting it in the denominator would make a creator's
 * approval rate fall simply because a brand had not looked yet.
 */
export function approvalRate(deals) {
  const subs = submissions(deals);
  const reviewed = subs.filter((s) => s.reviewStatus === 'approved' || s.reviewStatus === 'rejected');
  if (!reviewed.length) return null;
  return (reviewed.filter((s) => s.reviewStatus === 'approved').length / reviewed.length) * 100;
}

/** Submitted on time as a share of everything submitted. */
export function onTimeRate(deals) {
  const subs = submissions(deals);
  if (!subs.length) return null;
  return (subs.filter((s) => !s.late).length / subs.length) * 100;
}

/**
 * Delivery grouped by the content types that actually appear.
 *
 * Not by a fixed Reel / Post / Story / Video / Short list: `contentType` is a
 * free-form string on both `Deal.terms.contentItems` and `Campaign
 * .deliverables`, with no enum anywhere in the schema. A fixed taxonomy would
 * either invent rows for types this creator has never delivered or silently
 * drop the ones they have.
 */
export function deliverablesByType(deals) {
  const groups = new Map();

  for (const s of submissions(deals)) {
    const key = s.contentType || 'Other';
    const g = groups.get(key) ?? {
      type: key, delivered: 0, approved: 0, rejected: 0, awaiting: 0, onTime: 0, late: 0,
    };
    g.delivered += 1;
    if (s.reviewStatus === 'approved') g.approved += 1;
    else if (s.reviewStatus === 'rejected') g.rejected += 1;
    else g.awaiting += 1;
    if (s.late) g.late += 1; else g.onTime += 1;
    groups.set(key, g);
  }

  return [...groups.values()]
    .map((g) => ({
      ...g,
      approvalRate: (g.approved + g.rejected) ? (g.approved / (g.approved + g.rejected)) * 100 : null,
      onTimeRate: g.delivered ? (g.onTime / g.delivered) * 100 : null,
    }))
    .sort((a, b) => b.delivered - a.delivered);
}

/* ─────────────────────────────── the money ──────────────────────────────── */

/**
 * The mean value of the collaborations that completed.
 *
 * Completed only. Averaging in invitations a creator has not accepted would
 * report an "average campaign value" made partly of offers that never became
 * money.
 */
export function averageCampaignValue(deals) {
  const amounts = (deals ?? [])
    .filter((d) => d?.state === 'completed')
    .map((d) => d?.agreedTerms?.amount ?? d?.terms?.amount)
    .filter((n) => typeof n === 'number' && Number.isFinite(n) && n > 0);

  if (!amounts.length) return null;
  return amounts.reduce((s, n) => s + n, 0) / amounts.length;
}

/* ───────────────────────── the repeat relationship ──────────────────────── */

/**
 * How many of the brands a creator has completed work for came back.
 *
 * Grouped on the brand id carried by every Deal. The list endpoint returns
 * `brand` as a bare ObjectId and no name, so this is a count and a rate — it
 * cannot name the brands, and it does not pretend to.
 *
 * Null below two completed collaborations: one cannot be repeated, and "0%
 * repeat rate" on a creator's first finished campaign is a judgement rather
 * than a measurement.
 */
export function repeatCollaboration(deals) {
  const byBrand = new Map();
  for (const d of deals ?? []) {
    if (d?.state !== 'completed') continue;
    const id = typeof d.brand === 'object' ? d.brand?._id ?? d.brand?.id : d.brand;
    if (!id) continue;
    const key = String(id);
    byBrand.set(key, (byBrand.get(key) ?? 0) + 1);
  }

  const brands = byBrand.size;
  const completed = [...byBrand.values()].reduce((s, n) => s + n, 0);
  if (completed < 2) return { brands, repeatBrands: 0, rate: null };

  const repeatBrands = [...byBrand.values()].filter((n) => n > 1).length;
  return { brands, repeatBrands, rate: brands ? (repeatBrands / brands) * 100 : null };
}

/* ────────────────────────── the activity series ─────────────────────────── */

/**
 * Campaign activity over time, one row per day.
 *
 * Each series is dated by the event it describes, taken from `timeline[]`:
 * received on the day the deal was created, accepted on the day it entered
 * `accepted`, started on `in_progress`, completed on `completed`. A deal
 * contributes to a series only if that transition actually happened — which is
 * why an older deal with no timeline shows up under "received" and nowhere
 * else, rather than being dated by guesswork.
 *
 * Days with no activity are present with zeros. Unlike social history, where a
 * missing day means nobody measured, a day here with no transition genuinely
 * had none — so a zero is a fact rather than a gap.
 */
export const ACTIVITY_SERIES = [
  { id: 'received', label: 'Received', state: null },
  { id: 'accepted', label: 'Accepted', state: 'accepted' },
  { id: 'started', label: 'In progress', state: 'in_progress' },
  { id: 'completed', label: 'Completed', state: 'completed' },
];

const dayKey = (d) => {
  const x = new Date(d);
  return new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate())).toISOString().slice(0, 10);
};

/**
 * How many days each point on the activity chart covers.
 *
 * One point per day over three months is ninety points holding mostly zero,
 * and a creator who ran three campaigns that quarter gets a flat line with
 * three single-day spikes — which a smooth curve renders as three bell shapes
 * and which says nothing about their quarter. Bucketing sums real events into
 * a period, so the line has values to have a shape with. Each bucket is still
 * a plain count of things that actually happened.
 */
export function bucketDays(range) {
  const days = RANGE_DAYS[range];
  if (!days) return 30;        // All time — monthly
  if (days <= 7) return 1;
  if (days <= 30) return 3;
  if (days <= 90) return 7;
  if (days <= 180) return 14;
  return 30;
}

export function activitySeries(deals, range) {
  const days = RANGE_DAYS[range];
  const size = bucketDays(range);
  const rows = new Map();

  /* Snap a date to the start of the bucket it falls in. */
  const anchor = (when) => {
    const t = new Date(dayKey(when)).getTime();
    if (size === 1) return dayKey(t);
    const origin = new Date(dayKey(Date.now())).getTime();
    const stepsBack = Math.ceil((origin - t) / (size * 864e5));
    return dayKey(origin - stepsBack * size * 864e5);
  };

  const bump = (when, key) => {
    if (!when) return;
    const k = anchor(when);
    const row = rows.get(k) ?? { at: `${k}T00:00:00.000Z`, received: 0, accepted: 0, started: 0, completed: 0 };
    row[key] += 1;
    rows.set(k, row);
  };

  for (const d of deals ?? []) {
    bump(d?.createdAt, 'received');
    bump(enteredAt(d, 'accepted'), 'accepted');
    bump(enteredAt(d, 'in_progress'), 'started');
    bump(enteredAt(d, 'completed'), 'completed');
  }

  // Fill the window so the axis is a calendar rather than only the busy days.
  if (days) {
    const origin = new Date(dayKey(Date.now())).getTime();
    for (let i = Math.ceil(days / size); i >= 0; i -= 1) {
      const k = dayKey(origin - i * size * 864e5);
      if (!rows.has(k)) {
        rows.set(k, { at: `${k}T00:00:00.000Z`, received: 0, accepted: 0, started: 0, completed: 0 });
      }
    }
  }

  const all = [...rows.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, r]) => r);
  if (!days) return all;

  const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
  return all.filter((r) => new Date(r.at).getTime() >= cutoff - 24 * 60 * 60 * 1000);
}

/* ─────────────────────────── one campaign's progress ────────────────────── */

/**
 * How far one deal has got, as a fraction of the working stages.
 *
 * Measured against the path a deal actually walks — invitation through
 * completed — rather than against the count of deliverables, because a deal
 * can be finished with one deliverable or with nine and neither is further
 * along than the other.
 *
 * A terminal failure returns its own marker rather than a percentage: a
 * cancelled deal is not "40% complete", it is over.
 */
const PROGRESS_PATH = ['invitation', 'negotiation', 'accepted', 'escrow_pending',
  'in_progress', 'submitted', 'completed'];

export function dealProgress(deal) {
  const state = deal?.state;
  if (state === 'cancelled' || state === 'declined') return { pct: null, ended: true, state };
  if (state === 'completed') return { pct: 100, ended: true, state };

  // Off-path working states sit where the work actually is.
  const at = state === 'revision' ? 'in_progress'
    : state === 'resolution' || state === 'disputed' ? 'submitted'
      : state;

  const i = PROGRESS_PATH.indexOf(at);
  if (i < 0) return { pct: null, ended: false, state };
  return { pct: (i / (PROGRESS_PATH.length - 1)) * 100, ended: false, state };
}

/** Deliverables agreed vs submitted, for one deal. */
export function deliverableProgress(deal) {
  const agreed = (deal?.agreedTerms?.contentItems ?? deal?.terms?.contentItems ?? [])
    .reduce((sum, c) => sum + (Number(c?.quantity) || 1), 0);
  const submitted = (deal?.workSubmissions ?? []).length;
  const approved = (deal?.workSubmissions ?? []).filter((s) => s?.reviewStatus === 'approved').length;
  return { agreed: agreed || null, submitted, approved };
}