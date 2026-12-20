import { Link, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useAsync } from '../components/admin/useAsync';
import ManagementShell, { AsyncState, when } from '../components/admin/ManagementShell';
import { Avatar, Card, Kv, Timeline } from '../components/admin/ui';
import { FinanceTabs, StatusBadge, TXN_TYPE_LABEL, inr, label, pct } from '../components/admin/FinanceShared';

/** One transaction: its record, history, the deal's snapshotted commission breakdown, and the rest of the deal's money. */
export default function TransactionDetailPage() {
  const { id } = useParams();
  const state = useAsync(() => api.getTransaction(id), [id]);
  const t = state.data; const b = t?.breakdown;
  return (
    <ManagementShell title={t ? TXN_TYPE_LABEL[t.type] ?? t.type : 'Transaction'} subtitle={t ? `${inr(t.amount)} · ${t.currency}` : undefined}
      actions={<Link to="/admin/finance/transactions" className="admin-btn-quiet">← All transactions</Link>}>
      <FinanceTabs />
      <AsyncState state={state}>
        {t && (
          <div className="grid gap-5 lg:grid-cols-2">
            <Card title="Transaction">
              <dl>
                <Kv k="Status"><StatusBadge status={t.status} /></Kv>
                <Kv k="Type">{TXN_TYPE_LABEL[t.type] ?? t.type}</Kv><Kv k="Tranche">{t.tranche}</Kv>
                <Kv k="Amount"><span className="text-money-700 font-semibold">{inr(t.amount)}</span></Kv><Kv k="Gateway fee">{t.fee ? inr(t.fee) : null}</Kv>
                <Kv k="Gateway">{t.gateway}</Kv><Kv k="Gateway reference"><span className="font-mono text-[12.5px]">{t.reference}</span></Kv>
                <Kv k="Recorded">{when(t.createdAt)}</Kv><Kv k="Last updated">{when(t.updatedAt)}</Kv>
              </dl>
              <p className="mt-3 text-[12px] text-muted">The gateway&apos;s raw response, cards, bank and UPI details are never shown here.</p>
            </Card>
            <Card title="Related">
              <dl>
                <Kv k="Brand">{t.brand?.name && <span className="inline-flex items-center gap-2"><Avatar src={t.brand.picture} name={t.brand.name} square size={24} /><Link to={`/admin/users/brands/${t.brand.id}`}>{t.brand.name}</Link></span>}</Kv>
                <Kv k="Creator">{t.creator?.name && <span className="inline-flex items-center gap-2"><Avatar src={t.creator.picture} name={t.creator.name} size={24} /><Link to={`/admin/users/creators/${t.creator.id}`}>{t.creator.name}</Link></span>}</Kv>
                <Kv k="Collaboration">{t.deal && <Link to={`/admin/collaborations/${t.deal.id}`}>{t.deal.title ?? 'Open'}</Link>}</Kv>
                <Kv k="Collaboration state">{t.deal?.state && label(t.deal.state)}</Kv>
                <Kv k="Campaign">{t.campaign && <Link to={`/admin/campaigns/${t.campaign.id}`}>{t.campaign.title}</Link>}</Kv>
                <Kv k="Agreed amount">{t.deal?.agreedAmount != null ? inr(t.deal.agreedAmount) : null}</Kv>
              </dl>
            </Card>

            {t.refund && (
              <Card title="Refund" wide>
                <dl><Kv k="Refund status"><StatusBadge status={t.refund.status} /></Kv><Kv k="Refund amount">{inr(t.refund.amount)}</Kv><Kv k="Requested">{when(t.refund.at)}</Kv></dl>
                <p className="mt-3 text-[12px] text-muted">Refunds are issued inside deal settlement; the status is what the gateway confirmed.</p>
              </Card>
            )}

            <Card title="Commission and fee breakdown" wide>
              {!b ? <p className="text-[13.5px] text-muted">This transaction is not tied to a collaboration, so there is no commission breakdown.</p> : (
                <>
                  <div className="grid gap-x-8 sm:grid-cols-2">
                    <dl>
                      <Kv k="Commission rate (snapshotted)">{pct(b.commissionRatePct)}</Kv><Kv k="Snapshot taken">{b.rateSnapshotAt ? when(b.rateSnapshotAt) : null}</Kv>
                      <Kv k="Commission">{b.commissionAmount != null ? inr(b.commissionAmount) : null}</Kv><Kv k="Creator net">{b.creatorNet != null ? inr(b.creatorNet) : null}</Kv>
                    </dl>
                    <dl>
                      <Kv k="Advance">{b.advance ? `${inr(b.advance.amount)} · ${b.advance.funded ? 'funded' : 'not funded'}${b.advance.releasedAt ? ' · released' : ''}` : null}</Kv>
                      <Kv k="Balance">{b.balance ? `${inr(b.balance.amount)} · ${b.balance.funded ? 'funded' : 'not funded'}${b.balance.releasedAt ? ' · released' : ''}` : null}</Kv>
                      <Kv k="Settled to creator">{b.settlement?.creatorPayout != null ? inr(b.settlement.creatorPayout) : null}</Kv><Kv k="Refunded to brand">{b.settlement?.brandRefund != null ? inr(b.settlement.brandRefund) : null}</Kv>
                    </dl>
                  </div>
                  {b.records.length > 0 && (
                    <div className="mt-4 overflow-x-auto"><table>
                      <thead><tr>{['Recorded', 'Release', 'Charged on', 'Rate', 'Commission', 'GST'].map((h) => <th key={h} className="px-4 py-2.5">{h}</th>)}</tr></thead>
                      <tbody className="divide-y divide-line">{b.records.map((r, i) => (
                        <tr key={i}><td className="px-4 py-2.5 whitespace-nowrap">{when(r.at)}</td><td className="px-4 py-2.5 capitalize">{label(r.reason)}</td><td className="px-4 py-2.5 admin-tnum">{inr(r.chargedOn)}</td>
                          <td className="px-4 py-2.5">{pct(r.ratePct)}</td><td className="px-4 py-2.5 admin-tnum font-semibold text-money-700">{inr(r.amount)}</td><td className="px-4 py-2.5 admin-tnum">{r.gstAmount ? `${inr(r.gstAmount)} (${pct(r.gstRatePct)})` : '—'}</td></tr>))}</tbody>
                    </table></div>
                  )}
                </>
              )}
            </Card>

            <Card title="Status history">
              <Timeline empty="No status changes recorded." items={t.history.map((h) => ({ label: `${label(h.status)}${h.by ? ` · ${h.by}` : ''}`, detail: h.note, at: when(h.at) }))} />
            </Card>
            <Card title="Other money on this collaboration">
              {t.related.length === 0 ? <p className="text-[13.5px] text-muted">None.</p> : (
                <ul className="text-[13.5px] divide-y divide-line">{t.related.map((r) => (
                  <li key={r.id} className="py-2 flex flex-wrap items-center justify-between gap-2"><Link to={`/admin/finance/transactions/${r.id}`}>{TXN_TYPE_LABEL[r.type] ?? r.type}{r.tranche ? ` · ${r.tranche}` : ''}</Link>
                    <span className="flex items-center gap-2"><StatusBadge status={r.status} /><span className="admin-tnum text-money-700 font-semibold">{inr(r.amount)}</span></span></li>))}</ul>
              )}
            </Card>
          </div>
        )}
      </AsyncState>
    </ManagementShell>
  );
}