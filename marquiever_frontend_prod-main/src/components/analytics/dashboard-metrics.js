/**
 * The arithmetic behind the creator dashboard.
 *
 * Every figure on that screen is derived in the browser from documents the API
 * already returns — `GET /api/deals`, `GET /api/campaigns`, `GET /api/campaigns/applied`,
 * `GET /api/messages/threads`, `GET /api/users/me/analytics`. There is no
 * dashboard endpoint, and this file exists so that fact does not turn into a
 * page full of inline arithmetic nobody can test.
 *
 * ── Three rules this file keeps ─────────────────────────────────────────────
 *
 * 1. **A rate with nothing to divide by is `null`, not `0`.** Reused verbatim
 *    from `campaign-metrics.js`, which is also where the rates themselves come
 *    from — this module does not define a second `completionRate`.
 *
 * 2. **An unknown date is unknown.** `terms.deadline` is genuinely empty on a
 *    collaboration whose `schedule.deadlineMode` is `'relative'` and which has
 *    not started yet: the date is not knowable until escrow funds. So those
 *    deals are counted separately and described, rather than being sorted to
 *    the end of a deadline list as though they were due at the epoch.
 *
 * 3. **Nothing is scored.** There is no recommendation engine in this product
 *    and this file does not quietly become one. `matchesCategories` answers a
 *    yes/no question about overlap and the UI labels it as exactly that; it
 *    does not return a percentage that a reader would take for a ranking.
 */

import {
  STAGE_BUCKETS, STAGE_LABEL, bucketOf, dealProgress, deliverableProgress,
} from './campaign-metrics.js';

const DAY = 864e5;

/** Deals where the collaboration is live and money or work is in play. */
export const ACTIVE_STATES = STAGE_BUCKETS.ongoing.concat(STAGE_BUCKETS.pending);

/** The window inside which a deadline is "soon" rather than merely future. */
export const DUE_SOON_DAYS = 3;

const asDate = (v) => {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
};

/* ─────────────────────────────── deadlines ──────────────────────────────── */

/**
 * The date this collaboration is actually measured against.
 *
 * `terms.deadline` is what both sides agreed; `delivery.extensionDays` is
 * verified brand-caused delay that the server adds on top before deciding
 * anything is late. Reading only the agreed date would mark a creator overdue
 * for time the brand already admitted losing — the server does not do that, and
 * neither does this.
 *
 * The agreed date is never rewritten here, exactly as the schema intends.
 */
export function effectiveDeadline(deal) {
  const agreed = asDate(deal?.terms?.deadline);
  if (!agreed) return null;
  const extra = Number(deal?.delivery?.extensionDays) || 0;
  return extra > 0 ? new Date(agreed.getTime() + extra * DAY) : agreed;
}

/**
 * Why a collaboration has no deadline to show.
 *
 * `'relative'` is the honest case: the deal agreed "N days after start" and has
 * not started, so no date exists yet. `'none'` means no deadline was agreed at
 * all, which is also a real shape — briefs with no structured items exist.
 * Returning which of the two it is lets the UI say the true thing instead of
 * printing an em dash and leaving the reader to guess.
 */
export function deadlineAbsence(deal) {
  if (effectiveDeadline(deal)) return null;
  const mode = deal?.schedule?.deadlineMode;
  const days = deal?.schedule?.deadlineDaysAfterStart;
  if (mode === 'relative' && Number.isFinite(Number(days))) {
    return { kind: 'relative', days: Number(days) };
  }
  return { kind: 'none' };
}

/**
 * Calendar days from today until the day `date` falls on; negative once past.
 *
 * Calendar days, not elapsed hours, and the difference is not pedantic.
 * `Math.ceil((date - now) / DAY)` — the obvious version, and the one this
 * replaced — returns 1 for a deadline four hours away, so work due at six this
 * evening rendered as "Due tomorrow". A creator reading that closes the tab.
 *
 * Comparing local midnights instead means "Due today" means the deadline is
 * today, "Due tomorrow" means it is tomorrow, and "1 day overdue" means it was
 * yesterday — which is how a person reads a date, and how the rest of the
 * product's deadline copy is worded.
 */
export function daysUntil(date, now = Date.now()) {
  const d = asDate(date);
  if (!d) return null;

  const midnight = (t) => {
    const x = new Date(t);
    x.setHours(0, 0, 0, 0);
    return x.getTime();
  };

  // Rounded, not floored: DST shifts a day by an hour, and a 23-hour gap must
  // still be one day rather than zero.
  return Math.round((midnight(d.getTime()) - midnight(now)) / DAY);
}

/**
 * How a deadline reads to a person.
 *
 * Deliberately not `Intl.RelativeTimeFormat`: that renders −1 day as
 * "1 day ago", and "1 day ago" is the wrong register for an obligation. A
 * creator who is late needs the word "overdue", which is also the word the
 * server's own `delivery.status` uses.
 */
export function dueLabel(date, now = Date.now()) {
  const d = daysUntil(date, now);
  if (d === null) return null;
  if (d < 0) return { text: `${Math.abs(d)} day${Math.abs(d) === 1 ? '' : 's'} overdue`, tone: 'late' };
  if (d === 0) return { text: 'Due today', tone: 'soon' };
  if (d === 1) return { text: 'Due tomorrow', tone: 'soon' };
  if (d <= DUE_SOON_DAYS) return { text: `Due in ${d} days`, tone: 'soon' };
  return { text: `Due in ${d} days`, tone: 'ok' };
}

/* ────────────────────────── active collaborations ───────────────────────── */

/**
 * The live collaborations, most urgent first.
 *
 * Sort order is by *urgency*, not by date, and the distinction matters: a deal
 * whose deadline is not yet knowable is not more urgent than one due tomorrow,
 * and it is not less urgent than one due in three months either — it is simply
 * not on the clock. So dated deals are ordered by their effective deadline and
 * undated ones follow, ordered by how recently they moved.
 */
export function activeCollaborations(deals, now = Date.now()) {
  const live = (deals ?? []).filter((d) => ACTIVE_STATES.includes(d?.state));

  const shaped = live.map((d) => {
    const due = effectiveDeadline(d);
    return {
      deal: d,
      due,
      absence: deadlineAbsence(d),
      label: due ? dueLabel(due, now) : null,
      progress: dealProgress(d),
      deliverables: deliverableProgress(d),
      stateLabel: STAGE_LABEL[d.state] ?? d.state,
    };
  });

  return shaped.sort((a, b) => {
    if (a.due && b.due) return a.due - b.due;
    if (a.due) return -1;
    if (b.due) return 1;
    const at = asDate(a.deal.updatedAt)?.getTime() ?? 0;
    const bt = asDate(b.deal.updatedAt)?.getTime() ?? 0;
    return bt - at;
  });
}

/* ──────────────────────────── the counts row ────────────────────────────── */

/**
 * The numbers across the top.
 *
 * `pendingApplications` counts applications still in play — not `selected`,
 * which has become a collaboration and is already counted there, and not
 * `rejected` or `withdrawn`, which are over. Counting a selected application
 * *and* the deal it produced would double-count the same piece of work, which
 * is how a dashboard total ends up larger than the list it summarises.
 */
const OPEN_APPLICATION_STATUSES = ['applied', 'under_review', 'shortlisted'];

export function dashboardCounts(deals, applications) {
  const list = deals ?? [];
  const apps = applications ?? [];

  const openApps = apps.filter((c) => OPEN_APPLICATION_STATUSES.includes(c?.myApplication?.status));

  return {
    active: list.filter((d) => STAGE_BUCKETS.ongoing.includes(d?.state)).length,
    pending: list.filter((d) => STAGE_BUCKETS.pending.includes(d?.state)).length,
    completed: list.filter((d) => d?.state === 'completed').length,
    pendingApplications: openApps.length,
    shortlisted: apps.filter((c) => c?.myApplication?.status === 'shortlisted').length,
    // Unique brands, counted from the ids the deal carries. `GET /api/deals`
    // does not populate the brand, so this is an id count and is labelled as
    // a brand count — which is what it is; it is not a name list.
    brands: new Set(list.filter((d) => d?.state === 'completed').map((d) => String(d?.brand ?? ''))).size,
  };
}

/* ───────────────────────── needs your attention ─────────────────────────── */

/**
 * The one section on this page that has to be right.
 *
 * Everything else is a summary a reader can cross-check elsewhere. This is a
 * list of things that will cost the creator money or standing if missed, so
 * every entry below is tied to a field the server actually gates on:
 *
 *   `disclosure.confirmedAt`   deals.controller.js refuses a submission
 *                              without it (Policy 15) — a creator who has not
 *                              confirmed it cannot deliver, and nothing else
 *                              in the product tells them so on the way in.
 *   `additionalTerms.status`   `'proposed'` is the brand waiting on the
 *                              creator's answer; the rounds do not exist until
 *                              it is accepted and funded.
 *   `delivery.status`          the server's own overdue marker, swept
 *                              server-side. Not recomputed here.
 *   `state`                    invitation and revision are turns; resolution
 *                              and disputed are deadlines with consequences.
 *
 * What is deliberately NOT here: anything requiring knowledge of whose turn it
 * is in a negotiation. Offers live in their own collection and `GET /api/deals`
 * returns only `sourceOffer`, so the page cannot tell a creator "they are
 * waiting on you" without guessing. A negotiation therefore appears as an open
 * negotiation and nothing stronger.
 *
 * Severity drives order and colour, and only three levels exist so that "act
 * now" keeps meaning something: `act` is the creator's move, `warn` is a clock
 * running against them, `info` is worth knowing.
 */
const SEVERITY_RANK = { act: 0, warn: 1, info: 2 };

export function attentionItems({ deals, threads, applications } = {}, now = Date.now()) {
  const items = [];
  const push = (it) => items.push(it);

  for (const d of deals ?? []) {
    const href = `/deals/${d._id}`;
    const title = d.title ?? 'Collaboration';
    const due = effectiveDeadline(d);

    if (d.state === 'invitation') {
      push({
        id: `${d._id}:invitation`, severity: 'act', kind: 'invitation',
        heading: 'A brand has invited you',
        detail: title, action: 'Review the brief', href,
      });
    }

    if (d.state === 'revision') {
      push({
        id: `${d._id}:revision`, severity: 'act', kind: 'revision',
        heading: 'A revision was requested',
        detail: title, action: 'See the feedback', href,
        due,
      });
    }

    if (d.additionalTerms?.status === 'proposed') {
      push({
        id: `${d._id}:additional-terms`, severity: 'act', kind: 'additional_terms',
        heading: 'The brand has proposed paid extra revisions',
        detail: title, action: 'Accept or decline', href,
      });
    }

    if (d.state === 'in_progress' && !d.disclosure?.confirmedAt) {
      push({
        id: `${d._id}:disclosure`, severity: 'act', kind: 'disclosure',
        heading: 'Confirm your advertising disclosure',
        detail: `Required before you can submit work on ${title}.`,
        action: 'Confirm disclosure', href,
      });
    }

    /*
      Lateness comes from the server's sweep, not from comparing dates here.
      The two would disagree the moment a verified delay was accepted, and the
      server's answer is the one the late marker on the submission uses.
    */
    if (d.delivery?.status === 'overdue') {
      push({
        id: `${d._id}:overdue`, severity: 'warn', kind: 'overdue',
        heading: 'Delivery is overdue',
        detail: title, action: 'Submit or raise a delay', href, due,
      });
    } else if (d.state === 'in_progress' && due) {
      const days = daysUntil(due, now);
      if (days !== null && days >= 0 && days <= DUE_SOON_DAYS) {
        push({
          id: `${d._id}:due-soon`, severity: 'warn', kind: 'due_soon',
          heading: 'A deadline is close',
          detail: title, action: 'Open the collaboration', href, due,
        });
      }
    }

    if (d.state === 'resolution') {
      push({
        id: `${d._id}:resolution`, severity: 'warn', kind: 'resolution',
        heading: 'This collaboration needs a resolution',
        detail: title, action: 'Choose how to resolve it', href,
        due: asDate(d.resolutionDeadline),
      });
    }

    if (d.state === 'disputed') {
      push({
        id: `${d._id}:disputed`, severity: 'warn', kind: 'disputed',
        heading: 'A collaboration is in dispute',
        detail: title, action: 'See where it stands', href,
      });
    }

    if (d.state === 'escrow_pending') {
      push({
        id: `${d._id}:escrow`, severity: 'info', kind: 'escrow_pending',
        heading: 'Waiting for the brand to fund escrow',
        detail: `Work starts on ${title} once the money is in.`,
        action: 'Open the collaboration', href,
        due: asDate(d.escrowFundingDeadline),
      });
    }

    if (d.state === 'submitted') {
      push({
        id: `${d._id}:submitted`, severity: 'info', kind: 'submitted',
        heading: 'Your work is with the brand',
        detail: title, action: 'Open the collaboration', href,
        due: asDate(d.reviewDeadline),
      });
    }
  }

  const unread = (threads ?? []).filter((t) => (t?.unreadCount ?? 0) > 0);
  if (unread.length) {
    const total = unread.reduce((s, t) => s + t.unreadCount, 0);
    push({
      id: 'messages:unread', severity: 'act', kind: 'messages',
      heading: `${total} unread message${total === 1 ? '' : 's'}`,
      detail: unread.length === 1
        ? `From ${unread[0].counterpartName ?? 'a brand'}`
        : `Across ${unread.length} conversations`,
      action: 'Open messages', href: '/messages',
    });
  }

  for (const c of applications ?? []) {
    if (c?.myApplication?.status === 'shortlisted') {
      push({
        id: `${c._id}:shortlisted`, severity: 'info', kind: 'shortlisted',
        heading: 'You have been shortlisted',
        detail: c.title ?? 'A campaign', action: 'See the campaign',
        href: `/campaigns/${c._id}`,
      });
    }
  }

  return items.sort((a, b) => {
    const s = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
    if (s !== 0) return s;
    // Within a severity, the nearest clock first; undated items last.
    if (a.due && b.due) return a.due - b.due;
    if (a.due) return -1;
    if (b.due) return 1;
    return 0;
  });
}

/* ──────────────────────────── opportunities ─────────────────────────────── */

/**
 * Does this campaign sit in a category the creator works in?
 *
 * A boolean, on purpose. The obvious next step — counting the overlap and
 * calling it a match score — would be inventing the ranking rule that Policy V2
 * does not define, and a "78% match" is read as a promise about who gets picked.
 * The UI prints "In your categories" beside the ones that overlap and orders
 * nothing by it.
 */
export function matchesCategories(campaign, categories) {
  const mine = new Set((categories ?? [])
    .filter(Boolean)
    .map((c) => String(c).trim().toLowerCase()));
  if (!mine.size) return false;

  /*
    Both places a campaign states a category, because it has two and they mean
    different things. `category` is Section A — what the campaign is about.
    `creatorRequirements.categories` is Section C — the categories the brand
    wants the creator to work in. A creator matches if either overlaps; reading
    only the first would miss a beauty brand running a campaign filed under
    "Lifestyle" that explicitly asks for beauty creators.
  */
  const theirs = [
    campaign?.category,
    ...(campaign?.creatorRequirements?.categories ?? []),
  ].filter(Boolean);

  return theirs.some((c) => mine.has(String(c).trim().toLowerCase()));
}

/**
 * Open campaigns worth showing a creator.
 *
 * Drops the ones they have already applied to — an Apply card for a campaign
 * you applied to last week is worse than an empty section — and the ones whose
 * application window has closed, which the server already computes and returns
 * as `applicationWindow`. Order is newest first, which is a fact about the
 * campaign rather than a claim about fit.
 */
export function openOpportunities(campaigns, categories, limit = 4) {
  const rows = (campaigns ?? [])
    .filter((c) => !c?.myApplication)
    .filter((c) => c?.applicationWindow?.open !== false)
    .map((c) => ({ campaign: c, inMyCategories: matchesCategories(c, categories) }));

  rows.sort((a, b) => {
    const at = asDate(a.campaign.createdAt)?.getTime() ?? 0;
    const bt = asDate(b.campaign.createdAt)?.getTime() ?? 0;
    return bt - at;
  });

  return rows.slice(0, limit);
}

/* ──────────────────────────── monthly series ────────────────────────────── */

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * The last `months` calendar months, with real figures where they exist.
 *
 * `GET /api/users/me/analytics` returns only the months that had activity, so a
 * quiet March is simply absent from the array. Charting that array directly
 * draws March's gap as a straight line from February to April, which reads as
 * "earnings held steady" — the opposite of what happened.
 *
 * So the calendar is built here and the figures are filled in. A month with no
 * record is `0`, and that zero is true: `earningsByMonth` sums successful
 * escrow releases, and no release in a month means nothing was released. This
 * is the one place a zero is honest, because the denominator is a month rather
 * than a count of observations.
 */
export function monthlySeries(rows, months = 6, now = new Date()) {
  const by = new Map();
  for (const r of rows ?? []) {
    if (!Number.isFinite(Number(r?.year)) || !Number.isFinite(Number(r?.month))) continue;
    by.set(`${r.year}-${r.month}`, r);
  }

  const out = [];
  const anchor = new Date(now.getFullYear(), now.getMonth(), 1);
  for (let i = months - 1; i >= 0; i -= 1) {
    const d = new Date(anchor.getFullYear(), anchor.getMonth() - i, 1);
    const year = d.getFullYear();
    const month = d.getMonth() + 1;
    const row = by.get(`${year}-${month}`);
    out.push({
      year,
      month,
      label: MONTH_SHORT[d.getMonth()],
      // `total` for earnings, `count` for deals — whichever the row carries.
      value: Number(row?.total ?? row?.count ?? 0),
    });
  }
  return out;
}

/** True when a series has at least one non-zero month to draw. */
export const hasSignal = (series) => (series ?? []).some((p) => p.value > 0);

/* ───────────────────────────── social snapshot ──────────────────────────── */

export const PLATFORM_LABEL = {
  instagram: 'Instagram',
  facebook: 'Facebook',
  youtube: 'YouTube',
};

/**
 * The connected accounts, and how much each figure can be trusted.
 *
 * `dataSource` is the whole point of this shape. A handle someone typed during
 * onboarding carries `'self_reported'` and pseudo-stats generated from the
 * handle itself (`meta.service.js`); an account connected through OAuth carries
 * `'connected'` and real Graph numbers. Printing both as plain follower counts
 * would present generated figures to a paying brand as measured ones.
 *
 * `engagementRate` is deliberately not read here. Nothing in this codebase
 * computes it — `socialSync.service.js` preserves whatever was there and
 * defaults it to 0, and the only writer is the synthetic-stats helper. The
 * engagement formula is an open product decision, so the dashboard shows no
 * engagement figure rather than a placeholder that looks like one.
 */
export function socialSnapshot(analytics) {
  const rows = (analytics?.platformBreakdown ?? [])
    .filter((p) => p?.platform)
    .map((p) => ({
      platform: p.platform,
      label: PLATFORM_LABEL[p.platform] ?? p.platform,
      followers: typeof p.followers === 'number' ? p.followers : null,
      verified: p.dataSource === 'connected',
      dataSource: p.dataSource ?? 'self_reported',
    }));

  const connected = rows.filter((r) => r.verified);

  return {
    rows,
    connectedCount: connected.length,
    selfReportedCount: rows.length - connected.length,
    /*
      Only verified audiences are totalled. `profile.totalAudience` sums every
      account including the self-reported ones, so using it here would put a
      generated number inside a figure the creator will quote to a brand.
      When nothing is connected there is no total — not zero.
    */
    verifiedAudience: connected.length
      ? connected.reduce((s, r) => s + (r.followers ?? 0), 0)
      : null,
  };
}

/* ─────────────────────────────── re-exports ─────────────────────────────── */

export { STAGE_LABEL, bucketOf, dealProgress, deliverableProgress };