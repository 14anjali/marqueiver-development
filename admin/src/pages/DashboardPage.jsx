import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { LEVEL_LABEL, useAuth } from '../lib/auth';
import { TOKEN } from '../lib/chart-theme';
import { count, rupeeAxis, rupeesFull } from '../lib/format';
import { useAsync } from '../components/admin/useAsync';
import ManagementShell from '../components/admin/ManagementShell';
import ChartCard from '../components/admin/ChartCard';
import GrowthChart from '../components/admin/GrowthChart';
import StatCard from '../components/admin/StatCard';
import OverviewSection from '../components/admin/OverviewSection';
import RecentActivity from '../components/admin/RecentActivity';

/**
 * The operator's first screen, built from live data.
 *
 * The server decides what each level receives (`GET /api/admin/dashboard`), so
 * this page only renders the sections present in the response. A Support admin's
 * response has no money in it; hiding a card here would not be what protects it.
 *
 * Only links to screens that exist are rendered as links. The other modules are
 * not built yet, and a card that leads to a bounce back to the login would read
 * as a lost session.
 */
const BUILT = new Set(['/admin/admin-management/role-requests', '/admin/admin-management', '/admin/profile']);
const link = (to) => (BUILT.has(to) ? to : undefined);

const HINT = {
  super: 'The period filter moves new registrations, campaigns created, payments and commission.',
  support: 'The period filter moves new registrations.',
  finance: 'The period filter moves payments and commission.',
};
const RANGES = [['today', 'Today'], ['7d', 'Last 7 days'], ['30d', 'Last 30 days'], ['month', 'This month'], ['custom', 'Custom range']];
const paise = (rupees) => Math.round((rupees ?? 0) * 100);
const STAGE = { raised: 'Raised', hold: 'On hold', review: 'In review', evidence_review: 'Evidence review', resolution: 'Resolution', settlement: 'Settlement' };
const pretty = (s) => String(s).replace(/[._]/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
const rows = (obj, label = pretty) => Object.entries(obj ?? {}).map(([k, v]) => ({ label: label(k), value: v }));
const series = (arr, mult = 1) => (arr ?? []).map((x) => ({ month: x.month, value: (x.value ?? 0) * mult }));

const feed = (items = []) => items.map((a) => ({
  id: a.id, kind: 'campaign', title: pretty(a.action),
  detail: [a.by, a.detail].filter(Boolean).join(' · ') || 'Recorded action',
  at: a.at ? new Date(a.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '',
}));

export default function DashboardPage() {
  const { admin } = useAuth();
  const [range, setRange] = useState('30d');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [applied, setApplied] = useState({ range: '30d' });
  const state = useAsync(() => api.dashboard(applied), [applied]);
  const d = state.data;

  const apply = (next) => {
    setRange(next);
    if (next !== 'custom') setApplied({ range: next });
  };
  const applyCustom = (e) => { e.preventDefault(); if (from && to) setApplied({ range: 'custom', from, to }); };

  const filter = (
    <form onSubmit={applyCustom} className="flex flex-wrap items-end gap-2">
      <div>
        <label className="admin-label" htmlFor="dash-range">Period</label>
        <select id="dash-range" className="admin-input !w-auto !py-2" value={range} onChange={(e) => apply(e.target.value)}>
          {RANGES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </div>
      {range === 'custom' && (
        <>
          <div><label className="admin-label" htmlFor="dash-from">From</label>
            <input id="dash-from" type="date" className="admin-input !py-2" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></div>
          <div><label className="admin-label" htmlFor="dash-to">To</label>
            <input id="dash-to" type="date" className="admin-input !py-2" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></div>
          <button className="admin-btn !w-auto px-4 !py-2" disabled={!from || !to}>Apply</button>
        </>
      )}
    </form>
  );

  return (
    <ManagementShell title="Dashboard" subtitle={`${LEVEL_LABEL[admin?.adminLevel] ?? 'Admin'} overview`} actions={filter}>
      {state.error && (
        <div className="admin-panel text-center" role="alert">
          <p className="admin-error">{state.error.message}</p>
          <button type="button" className="admin-btn-quiet mt-3" onClick={state.reload}>Try again</button>
        </div>
      )}
      {!state.error && (
        <div className="space-y-8" aria-busy={state.loading}>
          {state.loading && !d && <Skeleton />}
          {d && (
            <>
              <p className="text-[12px] text-muted">
                {HINT[d.level]} Totals and queues are always current.
              </p>
              {d.level === 'super' && <SuperView d={d} />}
              {d.level === 'support' && <SupportView d={d} />}
              {d.level === 'finance' && <FinanceView d={d} />}
              <Alerts items={d.alerts} />
              <RecentActivity items={feed(d.recentActivity)} auditHref={null} />
              {d.unavailable?.includes('supportTickets') && d.level !== 'super' && <TicketsNote />}
            </>
          )}
        </div>
      )}
    </ManagementShell>
  );
}

const Skeleton = () => (
  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
    {Array.from({ length: 8 }).map((_, i) => <StatCard key={i} loading stat={{}} />)}
  </div>
);

const Grid = ({ children }) => <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{children}</div>;
const Stat = (id, label, value, extra = {}) => <StatCard key={id} stat={{ id, label, value, ...extra }} />;
const Money = (id, label, rupees, extra = {}) => <StatCard key={id} stat={{ id, label, valuePaise: paise(rupees), money: true, ...extra }} />;

function SuperView({ d }) {
  const p = d.payments;
  return (
    <>
      <section aria-label="Platform overview" className="min-w-0">
        <h2 className="admin-section-title">Platform overview</h2>
        <div className="mt-3"><Grid>
          {Stat('users', 'Total registered users', d.users.total)}
          {Stat('creators', 'Creators', d.users.creators)}
          {Stat('brands', 'Brands', d.users.brands)}
          {Stat('new', 'New registrations', d.users.newInRange.creators + d.users.newInRange.brands,
            { hint: `${count(d.users.newInRange.creators)} creators · ${count(d.users.newInRange.brands)} brands` })}
          {Stat('active', 'Active users', d.users.active)}
          {Stat('inactive', 'Restricted, suspended or terminated', d.users.inactive, { tone: d.users.inactive ? 'attention' : undefined })}
          {Stat('campaigns', 'Total campaigns', d.campaigns.total, { hint: `${count(d.campaigns.createdInRange)} created in period` })}
          {Stat('apps', 'Applications', d.applications.total)}
          {Stat('ongoing', 'Ongoing collaborations', d.collaborations.ongoing)}
          {Stat('done', 'Completed collaborations', d.collaborations.completed)}
          {Stat('verif', 'Pending verifications', d.verifications.pending, { tone: d.verifications.pending ? 'attention' : undefined, hint: `${count(d.verifications.creators)} creators · ${count(d.verifications.brands)} brands` })}
          {Stat('disputes', 'Open disputes', d.disputes.open, { tone: d.disputes.open ? 'attention' : undefined })}
        </Grid></div>
      </section>

      <section aria-label="Payments" className="min-w-0">
        <h2 className="admin-section-title">Payment overview</h2>
        <div className="mt-3"><Grid>
          {Money('gmv', 'Value released to creators', p.gmvAllTime, { hint: 'All time' })}
          {Money('comm', 'Commission earned', p.commissionInRange, { hint: 'In period' })}
          {Money('commAll', 'Commission earned', p.commissionAllTime, { hint: 'All time' })}
          {Money('pend', 'Pending payouts', p.pendingPayouts.net, { tone: p.pendingPayouts.count ? 'attention' : undefined, hint: `${count(p.pendingPayouts.count)} payouts` })}
        </Grid></div>
      </section>

      <section aria-label="Growth" className="min-w-0">
        <h2 className="admin-section-title">Growth &amp; analytics</h2>
        <p className="admin-section-sub">Last 6 months, counted per month.</p>
        <div className="mt-3 grid gap-4 xl:grid-cols-2 min-w-0">
          <Chart title="Creator growth" sub="New creator registrations each month." data={d.growth.creators} unit="creators" />
          <Chart title="Brand growth" sub="New brand registrations each month." data={d.growth.brands} unit="brands" />
          <Chart title="Campaign activity" sub="Campaigns created each month." data={d.growth.campaigns} unit="campaigns" bar />
          <ChartCard title="Revenue trend" subtitle="Commission on paid payouts each month." isEmpty={!p.revenueByMonth.some((x) => x.value)}>
            <GrowthChart data={series(p.revenueByMonth, 100)} yKey="value" kind="area" accent={TOKEN.money}
              formatAxis={rupeeAxis} formatValue={rupeesFull} seriesLabel="Commission earned" />
          </ChartCard>
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-2 min-w-0">
        <OverviewSection title="Campaigns by status" subtitle="All campaigns." rows={rows(d.campaigns.byStatus)} />
        <OverviewSection title="Applications by status" subtitle="Across all campaigns." rows={rows(d.applications.byStatus)} />
        <OverviewSection title="Collaborations by state" subtitle="All collaborations." rows={rows(d.collaborations.byState)} />
        <OverviewSection title="Open disputes by stage" subtitle="Disputes not yet closed." rows={rows(d.disputes.byStage, (k) => STAGE[k] ?? pretty(k))} />
      </section>
    </>
  );
}

function SupportView({ d }) {
  return (
    <>
      <section aria-label="Operations" className="min-w-0">
        <h2 className="admin-section-title">Operations</h2>
        <div className="mt-3"><Grid>
          {Stat('verif', 'Pending verifications', d.verifications.pending, { tone: d.verifications.pending ? 'attention' : undefined, hint: `${count(d.verifications.creators)} creators · ${count(d.verifications.brands)} brands` })}
          {Stat('disputes', 'Open disputes', d.disputes.open, { tone: d.disputes.open ? 'attention' : undefined })}
          {Stat('flag', 'Flagged messages', d.queues.flaggedMessages, { tone: d.queues.flaggedMessages ? 'attention' : undefined })}
          {Stat('review', 'Campaigns awaiting review', d.queues.campaignsAwaitingReview)}
          {Stat('creators', 'Creators', d.users.creators)}
          {Stat('brands', 'Brands', d.users.brands)}
          {Stat('new', 'New registrations', d.users.newInRange.creators + d.users.newInRange.brands, { hint: 'In period' })}
        </Grid></div>
      </section>
      <OverviewSection title="Open disputes by stage" subtitle="Disputes not yet closed." rows={rows(d.disputes.byStage, (k) => STAGE[k] ?? pretty(k))} />
    </>
  );
}

function FinanceView({ d }) {
  const p = d.payments;
  const tx = Object.entries(p.transactionsInRange);
  return (
    <>
      <section aria-label="Finance" className="min-w-0">
        <h2 className="admin-section-title">Finance overview</h2>
        <div className="mt-3"><Grid>
          {Money('gmv', 'Value released to creators', p.gmvAllTime, { hint: 'All time' })}
          {Money('comm', 'Commission earned', p.commissionInRange, { hint: 'In period' })}
          {Money('pend', 'Pending payouts', p.pendingPayouts.net, { tone: p.pendingPayouts.count ? 'attention' : undefined, hint: `${count(p.pendingPayouts.count)} payouts` })}
          {Stat('esc', 'Escrow awaiting a decision', d.cases.escrowNeedsReview, { tone: d.cases.escrowNeedsReview ? 'attention' : undefined })}
          {Stat('disp', 'Disputes at resolution or settlement', d.cases.disputesAwaitingDecision, { tone: d.cases.disputesAwaitingDecision ? 'attention' : undefined })}
        </Grid></div>
      </section>

      <section className="grid gap-4 lg:grid-cols-2 min-w-0">
        <OverviewSection title="Payments in period" subtitle="Number of payments by type."
          rows={tx.map(([type, t]) => ({ label: pretty(type), value: t.count, hint: rupeesFull(paise(t.total)) }))} />
        <OverviewSection title="Payouts by status" subtitle="All payouts."
          rows={Object.entries(p.payouts).map(([s, v]) => ({ label: pretty(s), value: v.count, hint: rupeesFull(paise(v.net)) }))} />
      </section>

      <ChartCard title="Revenue trend" subtitle="Commission on paid payouts each month." isEmpty={!p.revenueByMonth.some((x) => x.value)}>
        <GrowthChart data={series(p.revenueByMonth, 100)} yKey="value" kind="area" accent={TOKEN.money}
          formatAxis={rupeeAxis} formatValue={rupeesFull} seriesLabel="Commission earned" />
      </ChartCard>
    </>
  );
}

function Chart({ title, sub, data, unit, bar }) {
  return (
    <ChartCard title={title} subtitle={sub} isEmpty={!(data ?? []).some((x) => x.value)}>
      <GrowthChart data={series(data)} yKey="value" kind={bar ? 'bar' : 'area'} accent={TOKEN.brand}
        formatAxis={count} formatValue={(v) => `${count(v)} ${unit}`} seriesLabel={title} />
    </ChartCard>
  );
}

function Alerts({ items = [] }) {
  return (
    <section className="admin-surface p-5" aria-label="Pending actions">
      <h2 className="admin-section-title">Needs attention</h2>
      {items.length === 0 ? (
        <p className="admin-section-sub">Nothing is waiting on you right now.</p>
      ) : (
        <ul className="mt-3 divide-y divide-line">
          {items.map((a) => {
            const to = link(a.to);
            return (
              <li key={a.key} className="flex items-center justify-between gap-3 py-2.5 text-[13.5px]">
                <span className="text-ink">{a.label}</span>
                <span className="flex items-center gap-3">
                  <span className="admin-badge admin-badge-warn admin-tnum">{count(a.count)}</span>
                  {to && <Link className="admin-link-cta" to={to}>Open</Link>}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

const TicketsNote = () => (
  <p className="admin-notice" role="note">
    <strong className="font-semibold">Support tickets are not available yet.</strong>{' '}
    The platform has no ticket system for the dashboard to read, so no ticket figures are shown
    rather than showing a misleading one.
  </p>
);