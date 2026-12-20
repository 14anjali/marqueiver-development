import { Link, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useAsync } from '../components/admin/useAsync';
import ManagementShell, { AsyncState, when } from '../components/admin/ManagementShell';
import { Avatar, Card, Kv } from '../components/admin/ui';
import { FinanceTabs, StatusBadge, inr, label, pct } from '../components/admin/FinanceShared';

/** One payout with its deduction breakdown. The destination is masked to its last four characters. */
export default function PayoutDetailPage() {
  const { id } = useParams();
  const state = useAsync(() => api.getPayout(id), [id]);
  const p = state.data; const b = p?.breakdown;
  return (
    <ManagementShell title="Payout" subtitle={p ? `${p.creator.name ?? 'Creator'} · ${inr(b.net)} net` : undefined}
      actions={<Link to="/admin/finance/payouts" className="admin-btn-quiet">← All payouts</Link>}>
      <FinanceTabs />
      <AsyncState state={state}>
        {p && (
          <div className="grid gap-5 lg:grid-cols-2">
            <Card title="Payout">
              <dl>
                <Kv k="Status"><StatusBadge status={p.status} /></Kv><Kv k="Attempt">{p.attempt}</Kv>
                <Kv k="Method">{p.method}</Kv><Kv k="Destination"><span className="font-mono">{p.destination}</span></Kv>
                <Kv k="Account name verified">{p.accountNameVerified ? 'Yes' : 'No'}</Kv>
                <Kv k="Provider reference"><span className="font-mono text-[12.5px]">{p.reference}</span></Kv>
                <Kv k="Requested">{p.requestedAt ? when(p.requestedAt) : null}</Kv><Kv k="Completed">{p.completedAt ? when(p.completedAt) : null}</Kv>
                {p.failureReason && <Kv k="Failure reason">{p.failureReason}</Kv>}
              </dl>
              <p className="mt-3 text-[12px] text-muted">Full bank or UPI details, PAN and the provider&apos;s raw response are never shown.</p>
            </Card>
            <Card title="Related">
              <dl>
                <Kv k="Creator"><span className="inline-flex items-center gap-2"><Avatar src={p.creator.picture} name={p.creator.name} size={24} /><Link to={`/admin/users/creators/${p.creator.id}`}>{p.creator.name ?? 'Unnamed'}</Link></span></Kv>
                <Kv k="Brand">{p.brand?.name && <Link to={`/admin/users/brands/${p.brand.id}`}>{p.brand.name}</Link>}</Kv>
                <Kv k="Collaboration"><Link to={`/admin/collaborations/${p.deal.id}`}>{p.deal.title ?? 'Open'}</Link></Kv><Kv k="Collaboration state">{p.deal.state && label(p.deal.state)}</Kv>
              </dl>
              {p.previousAttempt && <p className="mt-3 text-[13px] text-muted">Replaces attempt {p.previousAttempt.attempt}, which {label(p.previousAttempt.status)}{p.previousAttempt.failureReason ? `: ${p.previousAttempt.failureReason}` : ''}.</p>}
            </Card>
            <Card title="Amount breakdown" wide>
              <dl className="max-w-xl">
                <Kv k="Gross (released to this creator)">{inr(b.gross)}</Kv>
                <Kv k="Marqueiver commission">{inr(b.commission)}</Kv>
                <Kv k={`TDS${b.tdsSection ? ` (section ${b.tdsSection})` : ''}${b.tdsRatePct != null ? ` at ${pct(b.tdsRatePct)}` : ''}`}>{inr(b.tds)}</Kv>
                <Kv k="Other deductions">{inr(b.otherDeductions)}</Kv>
                <Kv k="Net payout"><span className="font-semibold text-money-700">{inr(b.net)}</span></Kv>
                <Kv k="PAN on record">{b.panOnRecord ? 'Yes' : 'No'}</Kv>
              </dl>
              {b.commissionRecord && (
                <p className="mt-3 text-[13px] text-muted">Commission recorded at {pct(b.commissionRecord.ratePct)} on {inr(b.commissionRecord.chargedOn)} ({label(b.commissionRecord.reason)}), the rate snapshotted on the deal{b.commissionRecord.gstAmount ? `, plus GST ${inr(b.commissionRecord.gstAmount)}` : ''}.</p>
              )}
            </Card>
          </div>
        )}
      </AsyncState>
    </ManagementShell>
  );
}