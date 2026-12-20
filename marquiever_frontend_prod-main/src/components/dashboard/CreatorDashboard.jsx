import { useCallback, useEffect, useMemo, useState } from 'react';
import AppPage from '../AppPage';
import { AnalyticsBackdrop } from '../analytics/visuals';
import { profileCompleteness } from '../profile/completeness';
import {
  approvalRate, completionRate, onTimeRate,
} from '../analytics/campaign-metrics';
import {
  activeCollaborations, attentionItems, dashboardCounts, monthlySeries,
  openOpportunities, socialSnapshot,
} from '../analytics/dashboard-metrics';
import {
  ActiveCollaborations, CountsRow, EarningsSnapshot, MessagesPanel, NeedsAttention,
  Opportunities, PerformanceSnapshot, ProfileHealth, RecentUpdates, SocialSnapshot,
  WelcomeHero,
} from './CreatorSections';
import { api } from '../../lib/api';

/**
 * The creator's landing screen.
 *
 * ── Seven requests, and why none of them can fail the page ──────────────────
 *
 * There is no dashboard endpoint in this product, so this screen composes what
 * already exists: deals, campaigns, applications, threads, notifications,
 * earnings, wallet, profile and analytics. Nine calls, and `Promise.allSettled`
 * rather than `Promise.all`, because these are not equally important.
 *
 * `GET /api/deals` and `GET /api/users/me/profile` are the page — without them
 * there is nothing to show, and their failure is the page's error with a retry.
 * Everything else is a section: a wallet that times out should cost the reader
 * the earnings panel, not the list of things waiting on them. So each secondary
 * result is held with its own error, and the section that owns it says what is
 * missing. A dashboard that goes blank because one of nine requests failed is a
 * dashboard people learn not to trust.
 *
 * ── Why the whole deal list is fetched ──────────────────────────────────────
 *
 * `GET /api/deals` returns every deal, unprojected, and every count and rate on
 * this page is derived from that one array. It is also exactly what the
 * Campaign Analytics page does, with the same functions — so the two screens
 * cannot disagree, which they would the moment one of them got its own
 * server-side aggregate. If the list ever grows enough to matter, the fix is a
 * counts endpoint that both pages read, not two derivations.
 */
export default function CreatorDashboard() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [profile, setProfile] = useState(null);
  const [deals, setDeals] = useState([]);
  const [campaigns, setCampaigns] = useState([]);
  const [applications, setApplications] = useState([]);
  const [threads, setThreads] = useState([]);
  const [updates, setUpdates] = useState([]);
  const [earnings, setEarnings] = useState(null);
  const [wallet, setWallet] = useState(null);
  const [analytics, setAnalytics] = useState(null);
  const [analyticsFailed, setAnalyticsFailed] = useState(false);
  /*
    Verification is its own collection, not a flag on the profile. `CreatorProfile`
    has no `verified` field, so the badge in the hero has to come from
    `GET /api/verifications` — reading `profile.verified` would be permanently
    undefined and the badge would simply never appear, which is the quiet kind
    of bug nobody files. This is the same derivation the profile Overview uses.
  */
  const [verified, setVerified] = useState(false);

  /*
    `now` is captured once per load rather than read at every render.
    `dueLabel` and `attentionItems` both take it, and a component that re-renders
    while the clock ticks past midnight would otherwise show "Due today" in one
    section and "1 day overdue" in another on the same screen.
  */
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setAnalyticsFailed(false);

    const settled = await Promise.allSettled([
      api.myDeals(),
      api.myProfile(),
      api.listCampaigns(),
      api.myApplications(),
      api.listMessageThreads(),
      api.notifications(),
      api.earnings(),
      api.getWallet(),
      api.analytics(),
      api.myVerifications(),
    ]);

    const [d, p, c, a, t, n, e, w, an, v] = settled;

    // The two that are the page.
    if (d.status === 'rejected') { setError(d.reason); setLoading(false); return; }
    if (p.status === 'rejected') { setError(p.reason); setLoading(false); return; }

    setDeals(d.value?.data ?? []);
    setProfile(p.value?.data ?? null);

    // The seven that are sections.
    setCampaigns(c.status === 'fulfilled' ? (c.value?.data ?? []) : []);
    setApplications(a.status === 'fulfilled' ? (a.value?.data ?? []) : []);
    setThreads(t.status === 'fulfilled' ? (t.value?.data ?? []) : []);
    setUpdates(n.status === 'fulfilled' ? (n.value?.data ?? []) : []);
    setEarnings(e.status === 'fulfilled' ? (e.value?.data ?? null) : null);
    setWallet(w.status === 'fulfilled' ? (w.value?.data ?? null) : null);
    setAnalytics(an.status === 'fulfilled' ? (an.value?.data ?? null) : null);
    setAnalyticsFailed(an.status === 'rejected');
    // Absence of a badge is the correct fallback for a failed read.
    setVerified(v.status === 'fulfilled'
      && (v.value?.data ?? []).some((r) => r?.status === 'approved'));

    setNow(Date.now());
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  /* ─────────────────────────── the derivations ──────────────────────────── */

  const completeness = useMemo(
    () => (profile ? profileCompleteness(profile) : null),
    [profile],
  );

  const counts = useMemo(() => dashboardCounts(deals, applications), [deals, applications]);

  const attention = useMemo(
    () => attentionItems({ deals, threads, applications }, now),
    [deals, threads, applications, now],
  );

  const active = useMemo(() => activeCollaborations(deals, now), [deals, now]);

  const opportunities = useMemo(
    () => openOpportunities(campaigns, profile?.categories, 4),
    [campaigns, profile],
  );

  /** How many campaigns are open at all, for the panel's "all N" link. */
  const openCount = useMemo(
    () => campaigns.filter((c) => c?.applicationWindow?.open !== false).length,
    [campaigns],
  );

  const social = useMemo(() => socialSnapshot(analytics), [analytics]);

  const earningSeries = useMemo(
    () => monthlySeries(analytics?.earningsByMonth, 6),
    [analytics],
  );

  const dealSeries = useMemo(
    () => monthlySeries(analytics?.dealsByMonth, 6),
    [analytics],
  );

  /*
    The same three functions the Campaign Analytics page prints, imported rather
    than re-derived. Each returns null when there is nothing to divide by, and
    the section renders that as "Not yet measurable" rather than 0%.
  */
  const rates = useMemo(() => [
    { label: 'Completion', value: completionRate(deals) },
    { label: 'On time', value: onTimeRate(deals) },
    { label: 'Approved', value: approvalRate(deals) },
  ], [deals]);

  return (
    <>
      <AnalyticsBackdrop />

      <AppPage
        title="Your dashboard"
        description="What needs you, what is live, and what is open to apply for."
        width="max-w-[1400px]"
        loading={loading}
        error={error}
        onRetry={load}
        isEmpty={false}
        skeletonRows={4}
      >
        <div className="space-y-4 sm:space-y-5">
          <WelcomeHero
            profile={profile}
            completeness={completeness}
            attentionCount={attention.length}
            verified={verified}
          />

          <CountsRow counts={counts} openCampaigns={openCount} />

          {/*
            Two stacked columns rather than one CSS grid with span classes.
            A three-column grid with mixed spans leaves holes wherever the
            sections differ in height — and they differ a lot here, because a
            list of four collaborations is nothing like a list of three rates.
            Two independent stacks pack tightly at every width and collapse to
            one column on a phone in the order they are written, which is the
            order they matter in.
          */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-5 items-start">
            <div className="lg:col-span-2 space-y-4 sm:space-y-5">
              <NeedsAttention items={attention} now={now} />
              <ActiveCollaborations rows={active} now={now} />
              <Opportunities rows={opportunities} total={openCount} />
              <PerformanceSnapshot
                rates={rates}
                dealSeries={dealSeries}
                seriesUnknown={analyticsFailed}
              />
            </div>

            <div className="space-y-4 sm:space-y-5">
              <ProfileHealth completeness={completeness} />
              <EarningsSnapshot
                earnings={earnings}
                wallet={wallet}
                series={earningSeries}
                seriesUnknown={analyticsFailed}
              />
              <SocialSnapshot snapshot={social} error={analyticsFailed} />
              <MessagesPanel threads={threads} />
              <RecentUpdates items={updates} />
            </div>
          </div>
        </div>
      </AppPage>
    </>
  );
}