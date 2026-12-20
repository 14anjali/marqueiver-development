import { useState } from 'react';
import { api } from '../lib/api';
import { useAsync } from '../components/admin/useAsync';
import ManagementShell, { AsyncState, when } from '../components/admin/ManagementShell';
import { Tabs } from '../components/admin/ui';
import { ConfigWarnings, Figure, FinanceTabs, inr, pct } from '../components/admin/FinanceShared';

const RANGES = { Today: 'today', 'Last 7 days': '7d', 'Last 30 days': '30d', 'This month': 'month', Custom: 'custom' };
const Group = ({ title, note, children }) => (
  <section className="mb-7" aria-label={title}>
    <h2 className="font-display font-bold text-[15px] text-ink">{title}</h2>
    <p className="text-[12.5px] text-muted mb-3 max-w-3xl">{note}</p>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{children}</div>
  </section>
);

/** Finance overview. Every figure is an aggregate of stored records for the chosen window; each group says what it measures. */
export default function FinancePage() {
  const [range, setRange] = useState('Last 30 days');
  const [from, setFrom] = useState(''); const [to, setTo] = useState('');
  const custom = range === 'Custom';
  const incomplete = custom && (!from || !to);
  const bad = custom && from && to && from > to;
  const state = useAsync(() => (incomplete || bad ? Promise.resolve(null)
    : api.financeOverview({ range: RANGES[range], ...(custom ? { from, to } : {}) })), [range, from, to]);
  const d = state.data;

  return (
    <ManagementShell title="Finance" subtitle="Money in, money out and what Marqueiver keeps: each measured separately, from recorded transactions.">
      <FinanceTabs />
      <section className="mb-6 flex flex-wrap items-end gap-4">
        <Tabs tabs={Object.keys(RANGES)} active={range} onChange={setRange} label="Date range" />
        {custom && (
          <div className="flex gap-2 items-end">
            <div><label className="admin-label" htmlFor="f-from">From</label><input id="f-from" type="date" className="admin-input !py-2" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></div>
            <div><label className="admin-label" htmlFor="f-to">To</label><input id="f-to" type="date" className="admin-input !py-2" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></div>
          </div>
        )}
      </section>
      {bad && <p className="admin-error mb-4" role="alert">The start date must be before the end date.</p>}
      {incomplete && <p className="admin-notice mb-4">Choose both dates for a custom range.</p>}

      <AsyncState state={state} empty={!d && 'Pick a date range'} emptyHint="Totals appear once the range is complete.">
        {d && (
          <>
            <p className="text-[12.5px] text-muted mb-4">{when(d.window.from)} – {when(new Date(new Date(d.window.to).getTime() - 1))} · India time</p>
            <ConfigWarnings config={d.config} />

            <Group title="Brand payments (transaction volume)" note="Money brands paid into escrow. This is volume passing through Marqueiver, not revenue and not creator earnings.">
              <Figure title="Successful payments" value={d.payments.volume.total} sub={`${d.payments.volume.count} payments`} />
              <Figure title="Pending payments" value={d.payments.pending.total} sub={`${d.payments.pending.count} awaiting confirmation`} />
              <Figure title="Failed payments" value={d.payments.failed.total} sub={`${d.payments.failed.count} failed`} tone="bad" />
              <Figure title="All payment attempts" value={d.payments.all.total} sub={`${d.payments.all.count} attempts`} />
            </Group>

            <Group title="Refunds and releases" note="Refunds return money to brands. Releases move escrow toward creators; what creators receive is under Creator payouts.">
              <Figure title="Refunds completed" value={d.refunds.completed.total} sub={`${d.refunds.completed.count} refunds`} />
              <Figure title="Refunds pending" value={d.refunds.pending.total} sub={`${d.refunds.pending.count} in progress`} />
              <Figure title="Refunds failed" value={d.refunds.failed.total} sub={`${d.refunds.failed.count} failed`} tone="bad" />
              <Figure title="Escrow released" value={d.released.total} sub={`${d.released.count} releases`} />
            </Group>

            <Group title="Creator payouts" note="What creators were paid after Marqueiver's commission and statutory deductions (the net amount on each payout).">
              <Figure title="Paid out" value={d.payouts.paid.total} sub={`${d.payouts.paid.count} completed`} />
              <Figure title="Pending payouts" value={d.payouts.pending.total} sub={`${d.payouts.pending.count} pending or processing`} />
              <Figure title="Failed payouts" value={d.payouts.failed.total} sub={`${d.payouts.failed.count} failed`} tone="bad" />
              <Figure title="Commission deducted" value={d.payouts.deductions.commission} sub={`TDS deducted ${inr(d.payouts.deductions.tds)}`} />
              <Figure title="Wallet withdrawals completed" value={d.withdrawals.completed.total} sub={`${d.withdrawals.completed.count} withdrawals`} />
            </Group>

            <Group title="Platform revenue" note="Marqueiver's commission as recorded at each release, at the rate snapshotted on that deal. GST on the commission is shown apart and is not revenue.">
              <Figure title="Commission earned" value={d.revenue.commission} sub={`${d.revenue.records} commission records`} />
              <Figure title="GST on commission" value={d.revenue.gstOnCommission} />
              <Figure title="Amount commission was charged on" value={d.revenue.chargedOn} />
            </Group>

            <section className="admin-surface p-5 sm:p-6" aria-label="Commission rates in this period">
              <h2 className="admin-card-title">Commission rates applied in this period</h2>
              {d.revenue.rates.length === 0 ? <p className="text-[13.5px] text-muted">No commission was recorded in this period.</p> : (
                <ul className="text-[13.5px] divide-y divide-line">
                  {d.revenue.rates.map((r) => <li key={r.ratePct} className="py-2 flex justify-between"><span>{pct(r.ratePct)} <span className="text-muted">· {r.records} records</span></span><span className="font-semibold text-money-700 admin-tnum">{inr(r.commission)}</span></li>)}
                </ul>
              )}
              <p className="mt-3 text-[12px] text-muted">Current policy rate: {pct(d.config.commission.pct)} ({d.config.commission.source === 'environment' ? 'set in the environment' : 'Policy 14.1 default'}). It applies only to deals accepted from now on.</p>
            </section>
          </>
        )}
      </AsyncState>
    </ManagementShell>
  );
}