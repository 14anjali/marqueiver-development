import { useState } from 'react';
import { api } from '../lib/api';
import { useAsync } from '../components/admin/useAsync';
import ManagementShell, { AsyncState } from '../components/admin/ManagementShell';
import { Card } from '../components/admin/ui';
import { ConfigWarnings, Figure, FinanceTabs, inr, label } from '../components/admin/FinanceShared';

const iso = (d) => d.toISOString().slice(0, 10);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Platform revenue = commission recorded at release, by month and by release type. GST is separate. */
export default function RevenuePage() {
  const today = new Date();
  const [from, setFrom] = useState(iso(new Date(Date.UTC(today.getUTCFullYear() - 1, today.getUTCMonth(), 1))));
  const [to, setTo] = useState(iso(today));
  const bad = from && to && from > to;
  const state = useAsync(() => (!from || !to || bad ? Promise.resolve(null) : api.financeRevenue({ from, to })), [from, to]);
  const d = state.data;
  return (
    <ManagementShell title="Revenue" subtitle="Commission Marqueiver recorded on releases, at the rate snapshotted on each deal. Not payment volume, not creator earnings.">
      <FinanceTabs />
      <section className="mb-6 flex flex-wrap items-end gap-3" aria-label="Date range">
        <div><label className="admin-label" htmlFor="r-f">From</label><input id="r-f" type="date" className="admin-input !py-2" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></div>
        <div><label className="admin-label" htmlFor="r-t">To</label><input id="r-t" type="date" className="admin-input !py-2" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></div>
      </section>
      {bad && <p className="admin-error mb-4" role="alert">The start date must be before the end date.</p>}
      <AsyncState state={state} empty={!d && 'Choose a date range'} emptyHint="Revenue appears once both dates are set.">
        {d && (
          <>
            <ConfigWarnings config={d.config} />
            <div className="grid gap-3 sm:grid-cols-3 mb-6">
              <Figure title="Commission earned" value={d.totals.commission} sub={`${d.totals.records} commission records`} />
              <Figure title="GST on commission" value={d.totals.gst} sub="Shown apart from revenue" />
            </div>
            <div className="grid gap-5 lg:grid-cols-2">
              <Card title="By month">
                {d.months.length === 0 ? <p className="text-[13.5px] text-muted">No commission was recorded in this range.</p> : (
                  <ul className="text-[13.5px] divide-y divide-line">{d.months.map((m) => (
                    <li key={`${m.year}-${m.month}`} className="py-2.5 flex items-center justify-between gap-3">
                      <span>{MONTHS[m.month - 1]} {m.year} <span className="text-muted">· {m.records} records</span></span>
                      <span className="font-semibold text-money-700 admin-tnum">{inr(m.commission)}</span></li>))}</ul>
                )}
              </Card>
              <Card title="By release type">
                {d.byReason.length === 0 ? <p className="text-[13.5px] text-muted">Nothing to show.</p> : (
                  <ul className="text-[13.5px] divide-y divide-line">{d.byReason.map((r) => (
                    <li key={r.reason} className="py-2.5 flex items-center justify-between gap-3"><span className="capitalize">{label(r.reason)} <span className="text-muted">· {r.records}</span></span><span className="font-semibold text-money-700 admin-tnum">{inr(r.commission)}</span></li>))}</ul>
                )}
              </Card>
            </div>
          </>
        )}
      </AsyncState>
    </ManagementShell>
  );
}