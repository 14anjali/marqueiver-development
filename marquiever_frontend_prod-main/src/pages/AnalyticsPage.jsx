import { useState, useEffect } from 'react';
import AppPage from '../components/AppPage';
import SegmentedTabs from '../components/SegmentedTabs';
import SocialInsights from '../components/analytics/SocialInsights';
import CampaignAnalytics from '../components/analytics/CampaignAnalytics';
import { BarChart as BarIcon, Sparkle } from '../components/icons';
import { api } from '../lib/api';

/**
 * A creator's own numbers, in two halves.
 *
 * ── Why one page and one route ──────────────────────────────────────────────
 *
 * "How am I doing on Instagram" and "how am I doing on Marqueiver" are the same
 * question asked of two different systems, and a creator moves between them
 * constantly. Two routes would mean two page loads, two entries in the nav and
 * a decision to make before either set of numbers is visible. One page with a
 * segmented control keeps both a click away and neither hidden.
 *
 * The split is by *whose* performance is being measured:
 *
 *   Social Media Insights — the creator's performance on Instagram, Facebook
 *   and YouTube, read from connected accounts.
 *
 *   Campaign Analytics — the creator's performance on Marqueiver: what they
 *   have been asked to do, what they delivered, what brands said, what they
 *   earned.
 *
 * ── This file is now a frame, and that is the point ─────────────────────────
 *
 * It used to hold the whole of Campaign Analytics inline — four tiles, a
 * platform bar list and two bar charts. The platform bars have gone from this
 * half deliberately: follower counts per network are social performance, and
 * they are shown properly, per platform and with history, under Social Media
 * Insights. Keeping a second, thinner copy here was the page disagreeing with
 * itself about which half owns that question.
 *
 * Both halves now own their own loading, error and empty states, so this file
 * fetches only what both need: the analytics rollup and the profile.
 */

const VIEWS = [
  /*
    `short` is what a phone shows. Both full labels together are about 460px at
    this weight, which is wider than a 390px screen — and a two-option control
    that has to be scrolled to reveal the second option defeats itself. The
    accessible name stays the full label at every width.
  */
  { id: 'social', label: 'Social Media Insights', short: 'Social', icon: Sparkle },
  { id: 'campaign', label: 'Campaign Analytics', short: 'Campaign', icon: BarIcon },
];

export default function AnalyticsPage() {
  const [view, setView] = useState('social');

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [profile, setProfile] = useState(null);

  const load = async () => {
    setLoading(true); setError(null);
    try { const { data } = await api.analytics(); setData(data); }
    catch (e) { setError(e); } finally { setLoading(false); }
  };

  useEffect(() => { load(); }, []);

  /*
    The profile carries the rate card, the rating breakdown and the declared
    audience. A failure here must not take either half down — both render
    their own empty state when it is missing.
  */
  useEffect(() => {
    api.myProfile().then(({ data }) => setProfile(data)).catch(() => setProfile(null));
  }, []);

  const shapeError = !loading && !error && !data
    ? { message: 'The server returned an unexpected response for analytics.' }
    : null;

  const social = view === 'social';

  return (
    <AppPage
      title="Analytics"
      description="Your connected accounts and your real collaboration history. Nothing here is estimated."
      width="max-w-[1000px]"
      toolbar={(
        <SegmentedTabs
          options={VIEWS}
          value={view}
          onChange={setView}
          label="Analytics view"
          idPrefix="analytics"
        />
      )}
      /*
        Only Campaign Analytics waits on `api.analytics()`. Social Media
        Insights loads its own platform data and owns its own skeletons, so
        gating the whole page on a call it does not use would make it appear to
        load twice.
      */
      loading={social ? false : loading}
      error={social ? null : (error ?? shapeError)}
      onRetry={load}
      isEmpty={false}
      skeletonRows={3}
    >
      {social && (
        <div id="analytics-panel-social" role="tabpanel" aria-labelledby="analytics-tab-social">
          <SocialInsights profile={profile} />
        </div>
      )}

      {!social && data && (
        <div id="analytics-panel-campaign" role="tabpanel" aria-labelledby="analytics-tab-campaign">
          <CampaignAnalytics analytics={data} profile={profile} />
        </div>
      )}
    </AppPage>
  );
}