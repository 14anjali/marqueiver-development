import { useCallback, useEffect, useMemo, useState } from 'react';
import AppPage from '../AppPage';
import { AnalyticsBackdrop } from '../analytics/visuals';
import { brandCompleteness } from '../profile/brandCompleteness';
import {
  activeCampaigns, attentionItems, campaignComparison, expensesSummary,
  hasAnyMetric, overviewCounts, paymentsSummary, performanceSeries, pipelineFunnel,
  spendSeries,
} from './brand-dashboard-metrics';
import {
  BrandHero, OverviewStrip, ActiveCampaignsSection, PipelineFunnel,
  CampaignPerformanceGraph, CampaignComparisonChart, ExpensesPanel, PaymentsPanel,
  CreatorPerformanceSection,
} from './BrandSections';
import {
  MessagesPanel, NeedsAttention, ProfileHealth, RecentUpdates,
} from './CreatorSections';
import { useAuth } from '../../lib/auth';
import { api } from '../../lib/api';

/**
 * The brand's landing screen.
 *
 * ── Six requests, and why none of them can fail the page ────────────────────
 *
 * Exactly the same resilience pattern as `CreatorDashboard.jsx`: there is no
 * dashboard endpoint, so this screen composes `GET /api/campaigns` (brand
 * mode, which embeds each campaign's full `applicants[]`), `GET /api/deals`,
 * `GET /api/users/me/profile`, `GET /api/payments/transactions`,
 * `GET /api/messages/threads` and `GET /api/notifications`. Campaigns and
 * deals are the page — without them there is nothing to derive a single
 * section from — and their failure is the page's own error with a retry.
 * Everything else is a section that degrades on its own.
 *
 * ── The one bounded extra fetch ──────────────────────────────────────────────
 *
 * "Creator performance" needs real display data (name, avatar, category,
 * audience) for a brand's selected creators, and there is no batch creator
 * lookup in this product. Rather than fan out one request per campaign, this
 * page asks only the two or three campaigns already shown in "Active
 * campaigns" for their `selected` applicants — the same bound
 * `activeCampaigns()` already applies, so the request count cannot grow with
 * a brand's whole campaign history.
 */
export default function BrandDashboard() {
  const { user } = useAuth();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [profile, setProfile] = useState(null);
  const [campaigns, setCampaigns] = useState([]);
  const [deals, setDeals] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [threads, setThreads] = useState([]);
  const [updates, setUpdates] = useState([]);

  const [selectedApplicants, setSelectedApplicants] = useState([]);
  const [now, setNow] = useState(() => Date.now());

  const [spendRange, setSpendRange] = useState('30D');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);

    const settled = await Promise.allSettled([
      api.listCampaigns(),
      api.myDeals(),
      api.myProfile(),
      api.transactions(),
      api.listMessageThreads(),
      api.notifications(),
    ]);

    const [c, d, p, t, th, n] = settled;

    // The two that are the page.
    if (c.status === 'rejected') { setError(c.reason); setLoading(false); return; }
    if (d.status === 'rejected') { setError(d.reason); setLoading(false); return; }

    setCampaigns(c.value?.data ?? []);
    setDeals(d.value?.data ?? []);

    // The four that are sections.
    setProfile(p.status === 'fulfilled' ? (p.value?.data ?? null) : null);
    setTransactions(t.status === 'fulfilled' ? (t.value?.data ?? []) : []);
    setThreads(th.status === 'fulfilled' ? (th.value?.data ?? []) : []);
    setUpdates(n.status === 'fulfilled' ? (n.value?.data ?? []) : []);

    setNow(Date.now());
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  /* ─────────────────────────── the derivations ──────────────────────────── */

  const completeness = useMemo(
    () => (profile ? brandCompleteness(profile) : null),
    [profile],
  );

  const counts = useMemo(() => overviewCounts(campaigns, now), [campaigns, now]);

  const active = useMemo(() => activeCampaigns(campaigns, deals, 3), [campaigns, deals]);

  const funnel = useMemo(() => pipelineFunnel(
    campaigns.filter((c) => c.status === 'open'),
    deals,
  ), [campaigns, deals]);

  const userId = user?.id;

  const expenses = useMemo(
    () => expensesSummary(campaigns, transactions, userId),
    [campaigns, transactions, userId],
  );
  const spend = useMemo(
    () => spendSeries(transactions, userId, spendRange),
    [transactions, userId, spendRange],
  );
  const payments = useMemo(
    () => paymentsSummary(transactions, userId),
    [transactions, userId],
  );

  const attention = useMemo(
    () => attentionItems({
      campaigns, deals, threads, transactions, userId,
    }, now),
    [campaigns, deals, threads, transactions, userId, now],
  );

  /*
    Only the campaigns already surfaced in "Active campaigns" are asked for
    their selected applicants — see the module header for why this stays
    bounded rather than fanning out across a brand's whole history.
  */
  useEffect(() => {
    const ids = active.rows.map((r) => r.campaign._id).filter(Boolean);
    if (!ids.length) { setSelectedApplicants([]); return undefined; }

    let cancelled = false;
    Promise.allSettled(ids.map((id) => api.listCampaignApplicants(id, { status: 'selected' })))
      .then((results) => {
        if (cancelled) return;
        const rows = [];
        results.forEach((r, i) => {
          if (r.status !== 'fulfilled') return;
          const campaign = active.rows[i].campaign;
          (r.value?.data ?? []).forEach((applicant) => {
            rows.push({ applicant, campaignTitle: campaign.title, campaignId: campaign._id });
          });
        });
        setSelectedApplicants(rows.slice(0, 6));
      });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active.rows.map((r) => r.campaign._id).join(',')]);

  const creatorRows = useMemo(() => selectedApplicants.map((row) => {
    const creatorId = row.applicant.creator ?? row.applicant.profile?.user;
    const campaignDeals = deals.filter((d) => String(d.campaign ?? '') === String(row.campaignId)
      && String(d.creator ?? '') === String(creatorId));
    const subs = campaignDeals.flatMap((d) => d.workSubmissions ?? []);
    const approved = subs.filter((s) => s.reviewStatus === 'approved').length;
    const onTime = subs.length ? subs.filter((s) => !s.late).length : null;
    return {
      ...row,
      record: {
        deliverables: subs.length,
        approved,
        onTimeRate: subs.length ? (onTime / subs.length) * 100 : null,
      },
    };
  }), [selectedApplicants, deals]);

  const verified = Boolean(profile?.verificationLevel?.brandVerified);

  return (
    <>
      <AnalyticsBackdrop />

      <AppPage
        title="Your dashboard"
        description="Every campaign, application and rupee, in one place."
        width="max-w-[1400px]"
        loading={loading}
        error={error}
        onRetry={load}
        isEmpty={false}
        skeletonRows={4}
      >
        <div className="space-y-4 sm:space-y-5">
          <BrandHero profile={profile} attentionCount={attention.length} verified={verified} />

          <OverviewStrip counts={counts} />

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-5 items-start">
            <div className="lg:col-span-2 space-y-4 sm:space-y-5">
              <NeedsAttention items={attention} now={now} />
              <ActiveCampaignsSection rows={active.rows} total={active.total} />
              <PipelineFunnel funnel={funnel} />
              <CampaignPerformanceGraph
                campaigns={campaigns}
                deals={deals}
                seriesFn={performanceSeries}
                hasAnyMetricFn={hasAnyMetric}
              />
              <CampaignComparisonChart
                campaigns={campaigns}
                deals={deals}
                comparisonFn={campaignComparison}
              />
              <CreatorPerformanceSection rows={creatorRows} />
            </div>

            <div className="space-y-4 sm:space-y-5">
              <ProfileHealth completeness={completeness} />
              <ExpensesPanel
                summary={expenses}
                series={spend}
                range={spendRange}
                onRangeChange={setSpendRange}
              />
              <PaymentsPanel summary={payments} />
              <MessagesPanel threads={threads} />
              <RecentUpdates items={updates} />
            </div>
          </div>
        </div>
      </AppPage>
    </>
  );
}