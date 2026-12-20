/**
 * The arithmetic behind the brand dashboard.
 *
 * Same discipline as `dashboard-metrics.js` on the creator side: there is no
 * dashboard endpoint, so every figure here is derived in the browser from
 * documents the API already returns — `GET /api/campaigns` (brand mode, which
 * embeds the full `applicants[]` array, unlike the creator-facing shape),
 * `GET /api/deals`, `GET /api/payments/transactions`. Pure functions, tested on
 * their own, so the arithmetic behind a badge can be wrong in a unit test
 * before it is wrong in front of a brand.
 *
 * ── Three rules carried over from the creator module ────────────────────────
 *
 * 1. A rate with nothing to divide by is `null`, never `0`.
 * 2. Nothing here scores a creator, a campaign or a brand. `campaignFillRate`
 *    answers "how much of the roster is filled", a real fraction of a real
 *    target headcount — it is not a quality judgement.
 * 3. Reach, engagement and views do not appear anywhere in this file. No Deal,
 *    Campaign or CreatorProfile field carries per-deliverable performance, and
 *    Section 21/§16 of the project's own rules forbid inventing one. Where the
 *    brief's mockup shows a number for it, this file omits the row rather than
 *    filling it with something nobody measured.
 */

import {
  STAGE_BUCKETS, STAGE_LABEL, RANGE_DAYS, bucketDays, dealProgress, submissions,
} from '../analytics/campaign-metrics.js';

const DAY = 864e5;

/* ───────────────────────── application status ───────────────────────────── */

/**
 * `models/Campaign.js` normalises two legacy spellings written before the
 * current application-status vocabulary existed (`pending`→`applied`,
 * `accepted`→`selected`). That normaliser lives in a backend-only ESM module
 * that imports Mongoose and cannot be bundled into this app, so — exactly like
 * `STAGE_BUCKETS` below being a maintained copy of `dealStateMachine.js`
 * rather than an import of it — this is a small, deliberate copy. A test
 * cross-checks it against the server's own export so the two cannot drift
 * without a red test.
 */
const LEGACY_APPLICATION_MAP = { pending: 'applied', accepted: 'selected' };

export function normaliseApplicationStatus(status) {
  return LEGACY_APPLICATION_MAP[status] ?? status;
}

/* ─────────────────────────────── helpers ─────────────────────────────────── */

const asDate = (v) => {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
};

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Deals belonging to one campaign, from the brand's full, unfiltered list. */
export function dealsForCampaign(deals, campaignId) {
  const id = String(campaignId);
  return (deals ?? []).filter((d) => String(d?.campaign ?? '') === id);
}

/**
 * The campaign's total value.
 *
 * `budget` on a Campaign is documented as the per-creator fee, not a total —
 * "the wizard's Creator fee field writes here" — so the number a brand thinks
 * of as its campaign budget is `budget × commercials.creatorCount`. This is
 * the same derivation `CampaignBrief.jsx` already uses to show a brand its own
 * total; reusing it here rather than re-deriving is what keeps the figure on
 * this dashboard equal to the one on the campaign's own page.
 */
export function campaignTotalBudget(campaign) {
  const perCreator = num(campaign?.budget);
  const count = num(campaign?.commercials?.creatorCount);
  if (perCreator === null || !count) return null;
  return perCreator * count;
}

/**
 * Money actually placed into escrow for a set of deals.
 *
 * `escrow.funded` and `escrow.amount` are the same fields `payments.controller.js`
 * trusts for a creator's pending-payout figure — the snapshot the platform
 * itself treats as authoritative, rather than a second computation from
 * `terms.amount` that could disagree with what was actually charged. This
 * counts money that left the brand's account whether or not it has since been
 * released to the creator, which is what "spent" means from a brand's side of
 * the transaction — the money is committed the moment escrow is funded.
 */
export function spentOnDeals(deals) {
  return (deals ?? [])
    .filter((d) => d?.escrow?.funded === true)
    .reduce((sum, d) => sum + (num(d?.escrow?.amount) ?? 0), 0);
}

/* ────────────────────────── applicant counts ────────────────────────────── */

/** One campaign's applicants, counted by their current (normalised) status. */
export function applicantCounts(campaign) {
  const out = {
    total: 0, applied: 0, underReview: 0, shortlisted: 0, selected: 0, rejected: 0, withdrawn: 0,
  };
  for (const a of campaign?.applicants ?? []) {
    const status = normaliseApplicationStatus(a?.status);
    out.total += 1;
    if (status === 'applied') out.applied += 1;
    else if (status === 'under_review') out.underReview += 1;
    else if (status === 'shortlisted') out.shortlisted += 1;
    else if (status === 'selected') out.selected += 1;
    else if (status === 'rejected') out.rejected += 1;
    else if (status === 'withdrawn') out.withdrawn += 1;
  }
  out.awaitingReview = out.applied + out.underReview;
  return out;
}

/**
 * How much of the campaign's creator roster is filled.
 *
 * Selected, over the target headcount (`commercials.creatorCount`). This is a
 * fraction of a real, brand-set target — not a quality score and not a
 * completion percentage borrowed from the deal lifecycle. Null when no
 * headcount was set, which existing campaigns predating the structured brief
 * can be.
 */
export function campaignFillRate(campaign) {
  const count = num(campaign?.commercials?.creatorCount);
  if (!count) return null;
  const { selected } = applicantCounts(campaign);
  return Math.min(100, (selected / count) * 100);
}

/* ──────────────────────────── the campaign list ──────────────────────────── */

/**
 * Campaigns for the "Active Campaigns" section, with everything the rich card
 * needs already computed once.
 *
 * "Active" means `status === 'open'` — the real, single meaning that word has
 * in `Campaign.status`. Sorted by the nearest deliverable deadline, undated
 * ones after — the same ordering rule `activeCollaborations` uses on the
 * creator side, for the same reason: a campaign with no deadline is not more
 * or less urgent than one, it is simply not on that clock.
 */
export function activeCampaigns(campaigns, deals, limit = 3) {
  const open = (campaigns ?? []).filter((c) => c?.status === 'open');

  const shaped = open.map((c) => {
    const cDeals = dealsForCampaign(deals, c._id);
    const counts = applicantCounts(c);
    const subs = submissions(cDeals);
    const approved = subs.filter((s) => s.reviewStatus === 'approved').length;
    return {
      campaign: c,
      counts,
      approved,
      submitted: subs.length,
      spent: spentOnDeals(cDeals),
      total: campaignTotalBudget(c),
      fillRate: campaignFillRate(c),
      deadline: asDate(c?.deadline),
    };
  });

  shaped.sort((a, b) => {
    if (a.deadline && b.deadline) return a.deadline - b.deadline;
    if (a.deadline) return -1;
    if (b.deadline) return 1;
    const at = asDate(a.campaign.createdAt)?.getTime() ?? 0;
    const bt = asDate(b.campaign.createdAt)?.getTime() ?? 0;
    return bt - at;
  });

  return { rows: shaped.slice(0, limit), total: shaped.length };
}

/* ─────────────────────────────── the overview ────────────────────────────── */

/** Days until a date, or null. Whole days, not elapsed hours — see the creator
 * module's `daysUntil` for why `Math.ceil` on elapsed time misdates "today". */
function daysUntil(date, now = Date.now()) {
  const d = asDate(date);
  if (!d) return null;
  const midnight = (t) => { const x = new Date(t); x.setHours(0, 0, 0, 0); return x.getTime(); };
  return Math.round((midnight(d.getTime()) - midnight(now)) / DAY);
}

/**
 * The counts row across the top.
 *
 * Every number here is a count of real documents in a real state — see the
 * Campaign.status enum (`draft`, `pending_review`, `open`, `rejected`,
 * `closed`) for the five campaign tiles, and `commercials.creatorCount` for
 * the fill-in-progress figure. `inReview` and `rejected` count the two legacy
 * states: brands publish their own campaigns, so nothing new enters either,
 * and the strip hides the tile rather than printing a permanent zero. `upcoming` reads `schedule.campaignStart`,
 * which the publish checklist requires before a campaign can go live, so an
 * `open` campaign reliably carries it.
 */
export function overviewCounts(campaigns, now = Date.now()) {
  const list = campaigns ?? [];
  const byStatus = (s) => list.filter((c) => c.status === s);

  const open = byStatus('open');
  const applications = list.reduce((sum, c) => sum + (c.applicants?.length ?? 0), 0);
  const awaitingReview = list.reduce((sum, c) => sum + applicantCounts(c).awaitingReview, 0);

  const deadlinesThisWeek = open.filter((c) => {
    const d = daysUntil(c.deadline, now);
    return d !== null && d >= 0 && d <= 7;
  }).length;

  const upcoming = open.filter((c) => {
    const d = daysUntil(c?.schedule?.campaignStart, now);
    return d !== null && d > 0;
  }).length;

  return {
    active: open.length,
    deadlinesThisWeek,
    applications,
    awaitingReview,
    inReview: byStatus('pending_review').length,
    completed: byStatus('closed').length,
    drafts: byStatus('draft').length,
    rejected: byStatus('rejected').length,
    upcoming,
  };
}

/* ──────────────────────────── the pipeline funnel ────────────────────────── */

/**
 * Applications → Shortlisted → Selected → Active → Completed, across a set of
 * campaigns.
 *
 * "Active" and "Completed" are read from Deal, not from the application
 * status: an application's job ends at `selected`, and what happens to the
 * collaboration afterwards — whether it is under way or finished — is the
 * deal's state, not a sixth application status invented to describe it. Deals
 * are matched to the campaign set by `deal.campaign`, and a deal whose
 * campaign has since been excluded from `campaigns` (a closed one, say, if the
 * caller passed only open campaigns) is correctly left out.
 */
export function pipelineFunnel(campaigns, deals) {
  const ids = new Set((campaigns ?? []).map((c) => String(c._id)));
  const counts = (campaigns ?? []).reduce((acc, c) => {
    const a = applicantCounts(c);
    acc.applications += a.total;
    acc.shortlisted += a.shortlisted;
    acc.selected += a.selected;
    return acc;
  }, { applications: 0, shortlisted: 0, selected: 0 });

  const scoped = (deals ?? []).filter((d) => ids.has(String(d?.campaign ?? '')));
  const active = scoped.filter((d) => STAGE_BUCKETS.ongoing.includes(d.state)).length;
  const completed = scoped.filter((d) => d.state === 'completed').length;

  return [
    { id: 'applications', label: 'Applications', value: counts.applications },
    { id: 'shortlisted', label: 'Shortlisted', value: counts.shortlisted },
    { id: 'selected', label: 'Selected', value: counts.selected },
    { id: 'active', label: 'Active', value: active },
    { id: 'completed', label: 'Completed', value: completed },
  ];
}

/* ─────────────────────── campaign performance over time ─────────────────── */

export const PERFORMANCE_METRICS = [
  { id: 'applications', label: 'Applications' },
  { id: 'shortlisted', label: 'Shortlisted' },
  { id: 'selected', label: 'Selected' },
  { id: 'submitted', label: 'Submitted' },
  { id: 'approved', label: 'Approved' },
];

const dayKey = (d) => {
  const x = new Date(d);
  return new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate())).toISOString().slice(0, 10);
};

/**
 * A dated event, bucketed the same way `activitySeries` buckets deal
 * transitions: one point per day under 30 days, coarser above it, so a quarter
 * of activity draws as a shape instead of ninety mostly-empty points. Days
 * with no event are present with zero — a zero here is a fact (nothing of that
 * kind happened that day), not an absence of measurement.
 */
function bucketEvents(events, range) {
  const size = bucketDays(range);
  const rows = new Map();

  const anchor = (when) => {
    const t = new Date(dayKey(when)).getTime();
    if (size === 1) return dayKey(t);
    const origin = new Date(dayKey(Date.now())).getTime();
    const stepsBack = Math.ceil((origin - t) / (size * DAY));
    return dayKey(origin - stepsBack * size * DAY);
  };

  for (const { at, key } of events) {
    if (!at) continue;
    const k = anchor(at);
    const row = rows.get(k) ?? { at: `${k}T00:00:00.000Z` };
    row[key] = (row[key] ?? 0) + 1;
    rows.set(k, row);
  }

  return [...rows.values()].sort((a, b) => new Date(a.at) - new Date(b.at));
}

/**
 * When an applicant first reached a status, from its own history.
 *
 * `history[]` is the applicant's real event log — see `Campaign.js`'s
 * `applicantSchema.history`. `applied` has no history entry of its own (it is
 * the starting status), so it is dated by `appliedAt` instead, the field that
 * exists for exactly that.
 */
function applicantEnteredAt(applicant, status) {
  if (status === 'applied') return applicant?.appliedAt ?? null;
  const hit = (applicant?.history ?? []).find((h) => normaliseApplicationStatus(h?.status) === status);
  return hit?.at ?? null;
}

/**
 * The dated events behind the performance graph, filtered to a time window.
 *
 * `range` bounds which events are plotted, matching `withinRange`'s own
 * cutoff on the creator side — a 7D chart with a point from four months ago
 * would be an axis lying about its own scale.
 */
function windowedEvents(campaigns, deals, range) {
  const days = RANGE_DAYS[range];
  const cutoff = days ? Date.now() - days * DAY : null;
  const inWindow = (at) => {
    if (!at) return false;
    if (!cutoff) return true;
    return new Date(at).getTime() >= cutoff;
  };

  const events = [];
  for (const c of campaigns ?? []) {
    for (const a of c.applicants ?? []) {
      const applied = applicantEnteredAt(a, 'applied');
      if (inWindow(applied)) events.push({ at: applied, key: 'applications' });
      const shortlisted = applicantEnteredAt(a, 'shortlisted');
      if (inWindow(shortlisted)) events.push({ at: shortlisted, key: 'shortlisted' });
      const selected = applicantEnteredAt(a, 'selected');
      if (inWindow(selected)) events.push({ at: selected, key: 'selected' });
    }
  }
  for (const s of submissions(deals)) {
    if (inWindow(s.submittedAt)) events.push({ at: s.submittedAt, key: 'submitted' });
    // Approval time is not on the flattened submission; read it from the deal directly below.
  }
  for (const d of deals ?? []) {
    for (const s of d.workSubmissions ?? []) {
      if (s?.reviewStatus === 'approved' && inWindow(s?.review?.at)) {
        events.push({ at: s.review.at, key: 'approved' });
      }
    }
  }
  return events;
}

/** The performance chart's data: one bucketed row per period, all five series. */
export function performanceSeries(campaigns, deals, range) {
  return bucketEvents(windowedEvents(campaigns, deals, range), range);
}

/** Whether any bucketed row has a non-zero value for at least one shown metric. */
export function hasAnyMetric(rows, metricIds) {
  return (rows ?? []).some((r) => metricIds.some((id) => (r[id] ?? 0) > 0));
}

/* ────────────────────────────── comparison ───────────────────────────────── */

export const COMPARISON_METRICS = [
  { id: 'applications', label: 'Applications' },
  { id: 'selected', label: 'Selected' },
  { id: 'submitted', label: 'Deliverables submitted' },
  { id: 'spend', label: 'Spend' },
];

/**
 * One row per campaign for the comparison bars.
 *
 * Reach, engagement and views are deliberately not offered as metric options
 * here — no Deal or Campaign field records per-deliverable performance, so
 * there is nothing real to compare campaigns on for either. `spend` is money
 * actually placed in escrow (`spentOnDeals`), not the allocated budget, so a
 * campaign compares by what it has cost so far rather than what it was
 * planned to cost.
 */
export function campaignComparison(campaigns, deals, metric, limit = 6) {
  const rows = (campaigns ?? [])
    .filter((c) => c.status === 'open' || c.status === 'closed')
    .map((c) => {
      const cDeals = dealsForCampaign(deals, c._id);
      const counts = applicantCounts(c);
      const value = metric === 'applications' ? counts.total
        : metric === 'selected' ? counts.selected
          : metric === 'submitted' ? submissions(cDeals).length
            : spentOnDeals(cDeals);
      return { id: String(c._id), title: c.title, value };
    })
    .filter((r) => r.value > 0)
    .sort((a, b) => b.value - a.value);

  return rows.slice(0, limit);
}

/* ─────────────────────────── expenses & payments ─────────────────────────── */

/**
 * A payment's net direction for the brand.
 *
 * `Transaction.fromUser` is the brand on every row a brand's own list can
 * contain except a refund, which credits back to them (`toUser`). Reading only
 * `fromUser` rows would count refunds as spend a second time — the brand
 * already "spent" that money when the original `escrow_fund` posted, and the
 * refund is money coming back, not going out again.
 */
function isOutgoing(txn, userId) {
  return String(txn?.fromUser ?? '') === String(userId) && txn?.type !== 'refund';
}

const VERIFIED_STATUSES = new Set(['verified', 'success']);
const PENDING_STATUSES = new Set(['pending', 'initiated']);

/**
 * Paid / pending / processing / failed, from the brand's own transaction
 * ledger.
 *
 * These are the gateway's own payment states (`Transaction.status`), not a
 * derived approximation — `verified`/`success` is the only state
 * `payments.controller.js` itself trusts as money actually moved, so "Paid"
 * here means exactly that and nothing looser.
 */
export function paymentsSummary(transactions, userId) {
  const outgoing = (transactions ?? []).filter((t) => isOutgoing(t, userId));

  const sum = (pred) => outgoing.filter(pred).reduce((s, t) => s + (num(t.amount) ?? 0), 0);

  const paid = sum((t) => VERIFIED_STATUSES.has(t.status));
  const pending = sum((t) => PENDING_STATUSES.has(t.status));
  const processing = sum((t) => t.status === 'processing');
  const failed = sum((t) => t.status === 'failed');

  const latest = [...outgoing]
    .filter((t) => VERIFIED_STATUSES.has(t.status))
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0] ?? null;

  return { paid, pending, processing, failed, latest };
}

/**
 * Allocated / spent / pending / remaining, for the Expenses section.
 *
 * `allocated` sums the total value (`campaignTotalBudget`) of every campaign
 * that has actually gone live at some point — draft and pending-review
 * campaigns have not committed a rupee yet, so counting their budgets would
 * inflate "allocated" with money nothing has been promised against. `spent`
 * is verified payments only; `pending` is what is mid-flight. `remaining` is
 * null, not a negative number, when nothing has been allocated to measure it
 * against.
 */
export function expensesSummary(campaigns, transactions, userId) {
  const allocated = (campaigns ?? [])
    .filter((c) => c.status === 'open' || c.status === 'closed')
    .reduce((sum, c) => sum + (campaignTotalBudget(c) ?? 0), 0);

  const { paid, pending, processing } = paymentsSummary(transactions, userId);
  const spent = paid;
  const remaining = allocated > 0 ? Math.max(0, allocated - spent) : null;

  return { allocated: allocated || null, spent, pending: pending + processing, remaining };
}

/**
 * Spend over time, for the Expenses trend.
 *
 * Verified `escrow_fund` payments only, dated by when the payment actually
 * cleared. A pending or failed payment has not spent anything yet, so it does
 * not appear on a chart that is specifically about money that has left the
 * account.
 */
export function spendSeries(transactions, userId, range) {
  const events = (transactions ?? [])
    .filter((t) => isOutgoing(t, userId) && VERIFIED_STATUSES.has(t.status))
    .map((t) => ({ at: t.createdAt, key: 'spend', amount: num(t.amount) ?? 0 }));

  const days = RANGE_DAYS[range];
  const cutoff = days ? Date.now() - days * DAY : null;
  const inWindow = (at) => (!cutoff ? true : new Date(at).getTime() >= cutoff);

  const size = bucketDays(range);
  const rows = new Map();
  const anchor = (when) => {
    const t = new Date(dayKey(when)).getTime();
    if (size === 1) return dayKey(t);
    const origin = new Date(dayKey(Date.now())).getTime();
    const stepsBack = Math.ceil((origin - t) / (size * DAY));
    return dayKey(origin - stepsBack * size * DAY);
  };

  for (const e of events) {
    if (!inWindow(e.at)) continue;
    const k = anchor(e.at);
    rows.set(k, (rows.get(k) ?? 0) + e.amount);
  }

  return [...rows.entries()]
    .map(([k, value]) => ({ at: `${k}T00:00:00.000Z`, value }))
    .sort((a, b) => new Date(a.at) - new Date(b.at));
}

/* ─────────────────────────── creator performance ─────────────────────────── */

/**
 * How many of a brand's completed creators came back for a second campaign.
 *
 * The brand-side sibling of `repeatCollaboration`, which groups by `brand` —
 * meaningless here, since every deal a brand reads has the same brand: itself.
 * This groups by `creator` instead. Null below two completed collaborations,
 * for the same reason: one cannot be "repeated", and "0% repeat rate" on a
 * brand's first finished campaign is a judgement, not a measurement.
 */
export function repeatCreators(deals) {
  const byCreator = new Map();
  for (const d of deals ?? []) {
    if (d?.state !== 'completed') continue;
    const id = typeof d.creator === 'object' ? d.creator?._id ?? d.creator?.id : d.creator;
    if (!id) continue;
    const key = String(id);
    byCreator.set(key, (byCreator.get(key) ?? 0) + 1);
  }

  const creators = byCreator.size;
  const completed = [...byCreator.values()].reduce((s, n) => s + n, 0);
  if (completed < 2) return { creators, repeatCreators: 0, rate: null };

  const repeat = [...byCreator.values()].filter((n) => n > 1).length;
  return { creators, repeatCreators: repeat, rate: creators ? (repeat / creators) * 100 : null };
}

/**
 * Per-creator delivery record for the campaign a creator's card reads from.
 *
 * Real per-collaboration facts — deliverables submitted, approved, on-time —
 * rather than an engagement percentage, which nothing in this codebase
 * measures (see the module header). `deals` should already be scoped to one
 * campaign by the caller.
 */
export function creatorDeliveryRecord(deals, creatorId) {
  const mine = (deals ?? []).filter((d) => String(d?.creator ?? '') === String(creatorId));
  const subs = submissions(mine);
  const approved = subs.filter((s) => s.reviewStatus === 'approved').length;
  const onTime = subs.length ? subs.filter((s) => !s.late).length : null;
  return {
    deliverables: subs.length,
    approved,
    approvalRate: subs.length ? (approved / subs.length) * 100 : null,
    onTimeRate: subs.length ? (onTime / subs.length) * 100 : null,
  };
}

/* ────────────────────────── needs your attention ─────────────────────────── */

const SEVERITY_RANK = { act: 0, warn: 1, info: 2 };

/**
 * The brand-side sibling of the creator dashboard's `attentionItems`.
 *
 * Every entry is tied to something the brand can actually act on, from a field
 * the product already enforces or tracks:
 *
 *   applicants awaiting review    the application is `applied`/`under_review`
 *                                 and nobody has decided
 *   deliverables awaiting review  `workSubmissions[].reviewStatus === 'pending'`
 *   a draft or rejected campaign  `CAMPAIGN_EDITABLE_STATUSES` — it cannot go
 *                                 live until the brand acts
 *   a deadline approaching        the campaign's own deliverable deadline
 *   a failed payment              `Transaction.status === 'failed'`, retryable
 *   unread messages                from the message threads endpoint
 *
 * Nothing here is a guess about a creator's negotiation turn or a state this
 * product does not track — the same discipline the creator list follows.
 */
export function attentionItems({ campaigns, deals, threads, transactions, userId } = {}, now = Date.now()) {
  const items = [];

  for (const c of campaigns ?? []) {
    const counts = applicantCounts(c);
    if (counts.awaitingReview > 0) {
      items.push({
        id: `${c._id}:applicants`, severity: 'act', kind: 'applicants',
        heading: `${counts.awaitingReview} application${counts.awaitingReview === 1 ? '' : 's'} need${counts.awaitingReview === 1 ? 's' : ''} review`,
        detail: c.title, action: 'Review applications', href: `/campaigns/${c._id}/applicants`,
      });
    }

    if (c.status === 'draft' || c.status === 'rejected') {
      items.push({
        id: `${c._id}:draft`, severity: c.status === 'rejected' ? 'warn' : 'info', kind: 'draft',
        heading: c.status === 'rejected' ? 'A campaign was not approved' : 'A draft campaign is unfinished',
        detail: c.title, action: 'Continue editing', href: `/campaigns/${c._id}/edit`,
      });
    }

    if (c.status === 'open') {
      const d = daysUntil(c.deadline, now);
      if (d !== null && d >= 0 && d <= 3) {
        items.push({
          id: `${c._id}:deadline`, severity: 'warn', kind: 'deadline',
          heading: 'A deliverable deadline is close',
          detail: c.title, action: 'Open the campaign', href: `/campaigns/${c._id}`,
          due: c.deadline,
        });
      }
    }
  }

  const campaignTitle = new Map((campaigns ?? []).map((c) => [String(c._id), c.title]));
  for (const d of deals ?? []) {
    const pendingSubs = (d.workSubmissions ?? []).filter((s) => s.reviewStatus === 'pending');
    if (pendingSubs.length) {
      items.push({
        id: `${d._id}:review`, severity: 'act', kind: 'deliverable',
        heading: `${pendingSubs.length} deliverable${pendingSubs.length === 1 ? '' : 's'} awaiting approval`,
        detail: d.title, action: 'Review submissions', href: `/deals/${d._id}`,
      });
    }
  }

  const failed = (transactions ?? []).filter((t) => isOutgoing(t, userId) && t.status === 'failed');
  if (failed.length) {
    const total = failed.reduce((s, t) => s + (num(t.amount) ?? 0), 0);
    items.push({
      id: 'payments:failed', severity: 'warn', kind: 'payment_failed',
      heading: `${failed.length} payment${failed.length === 1 ? '' : 's'} failed`,
      detail: `Together worth ${total ? `₹${total.toLocaleString('en-IN')}` : 'an amount'} — retry from Payments.`,
      action: 'Open payments', href: '/earnings',
    });
  }

  const unread = (threads ?? []).filter((t) => (t?.unreadCount ?? 0) > 0);
  if (unread.length) {
    const total = unread.reduce((s, t) => s + t.unreadCount, 0);
    items.push({
      id: 'messages:unread', severity: 'act', kind: 'messages',
      heading: `${total} unread message${total === 1 ? '' : 's'}`,
      detail: unread.length === 1
        ? `From ${unread[0].counterpartName ?? 'a creator'}`
        : `Across ${unread.length} conversations`,
      action: 'Open messages', href: '/messages',
    });
  }

  return items.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);
}

export { dealProgress, STAGE_LABEL };