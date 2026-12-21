import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useAsync } from '../components/admin/useAsync';
import ManagementShell, { AsyncState, Badge, when } from '../components/admin/ManagementShell';
import { Card, Pagination, Tabs } from '../components/admin/ui';
import StatCard from '../components/admin/StatCard';
import { IconArrowRight } from '../components/icons';
import { StageBadge, TeamBadge, STAGES, STAGE_LABEL, REASONS, titleCase } from '../components/admin/DisputeShared';

const SEL = 'admin-input !py-2.5';
const VIEWS = [['open', 'Open'], ['mine', 'My assigned'], ['unassigned', 'Unassigned'], ['finance', 'With Finance'], ['closed', 'Closed'], ['all', 'All']];
const BLANK = { q: '', stage: '', reason: '', raisedByRole: '', assignedTo: '', from: '', to: '', sort: 'oldest' };

/** Disputes: counts, queue views, filters and a server-paged table. Reports are a separate (currently unavailable) section. */
export default function DisputesPage() {
  const { admin } = useAuth();
  const isFinance = admin?.adminLevel === 'finance';
  const views = isFinance ? VIEWS.filter(([v]) => ['finance', 'mine', 'closed'].includes(v)) : VIEWS;
  const [view, setView] = useState(isFinance ? 'finance' : 'open');
  const [f, setF] = useState(BLANK);
  const [page, setPage] = useState(1);
  const set = (k) => (e) => { setF((x) => ({ ...x, [k]: e.target.value })); setPage(1); };
  const dateBad = f.from && f.to && f.from > f.to;
  const dirty = Object.entries(f).some(([k, v]) => v && k !== 'sort');

  const summary = useAsync(() => api.disputeSummary({ from: dateBad ? '' : f.from, to: dateBad ? '' : f.to }), [f.from, f.to, dateBad]);
  const assignable = useAsync(() => (isFinance ? Promise.resolve(null) : api.disputeAssignable()), [isFinance]);
  const list = useAsync(() => (dateBad ? Promise.resolve({ data: [], meta: null }) : api.listDisputeCases({ ...f, q: f.q.trim(), view, page })), [f, view, page, dateBad]);
  const s = summary.data; const load = !s && summary.loading; const rows = list.data?.data ?? [];
  const admins = assignable.data ? [...assignable.data.support, ...assignable.data.finance] : [];

  return (
    <ManagementShell title="Disputes & Reports" subtitle="Disputes raised on collaborations. Settlements and refunds are decided through Finance, not here.">
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4 mb-6">
        <StatCard loading={load} stat={{ label: 'Total disputes', value: s?.total }} />
        <StatCard loading={load} stat={{ label: 'Open', value: s?.open, tone: s?.open ? 'attention' : undefined }} />
        <StatCard loading={load} stat={{ label: 'Closed', value: s?.closed }} />
        <StatCard loading={load} stat={{ label: 'Unassigned (open)', value: s?.unassigned }} />
        <StatCard loading={load} stat={{ label: 'With Finance', value: s?.withFinance }} />
        {STAGES.filter((k) => !['closed'].includes(k)).slice(0, 3).map((k) => <StatCard key={k} loading={load} stat={{ label: STAGE_LABEL[k], value: s?.byStage?.[k] }} />)}
      </div>
      {summary.error && <p className="admin-error mb-4" role="alert">Summary unavailable: {summary.error.message}</p>}
      {s && (
        <div className="grid gap-4 lg:grid-cols-3 mb-6">
          <Card title="By reason">
            {s.byReason.length === 0 ? <p className="text-[13.5px] text-muted">No disputes in this range.</p> : (
              <ul className="space-y-2">{s.byReason.map((r) => <li key={r.reason} className="flex justify-between text-[13.5px]"><span>{r.label}</span><span className="admin-tnum font-semibold">{r.count}</span></li>)}</ul>
            )}
          </Card>
          <Card title="Open by assignee">
            {s.assignment.length === 0 ? <p className="text-[13.5px] text-muted">No open disputes.</p> : (
              <ul className="space-y-2">{s.assignment.map((a, i) => <li key={a.admin?.id ?? `u${i}`} className="flex justify-between text-[13.5px]"><span>{a.admin?.name ?? 'Unassigned'}</span><span className="admin-tnum font-semibold">{a.open}</span></li>)}</ul>
            )}
          </Card>
          <Card title="Reports" aside={<Badge tone="neutral">not available</Badge>}>
            <p className="text-[13.5px] text-muted leading-relaxed">{s.reports?.reason} Disputes and reports are separate records, so nothing is shown here until the platform has a reporting feature.</p>
          </Card>
        </div>
      )}

      <Tabs tabs={views.map(([, l]) => l)} active={views.find(([v]) => v === view)?.[1]} label="Dispute views"
        onChange={(l) => { setView(views.find(([, x]) => x === l)[0]); setPage(1); }} />

      <section className="admin-surface p-4 sm:p-5 mb-5" aria-label="Search and filters">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="sm:col-span-2"><label className="admin-label" htmlFor="d-q">Search</label><input id="d-q" className={SEL} placeholder="Reference, collaboration or party name" value={f.q} onChange={set('q')} /></div>
          <div><label className="admin-label" htmlFor="d-st">Stage</label><select id="d-st" className={SEL} value={f.stage} onChange={set('stage')}><option value="">Any</option>{STAGES.map((v) => <option key={v} value={v}>{STAGE_LABEL[v]}</option>)}</select></div>
          <div><label className="admin-label" htmlFor="d-re">Reason</label><select id="d-re" className={SEL} value={f.reason} onChange={set('reason')}><option value="">Any</option>{REASONS.map((v) => <option key={v} value={v}>{titleCase(v)}</option>)}</select></div>
          <div><label className="admin-label" htmlFor="d-rb">Raised by</label><select id="d-rb" className={SEL} value={f.raisedByRole} onChange={set('raisedByRole')}><option value="">Anyone</option><option value="creator">Creator</option><option value="brand">Brand</option></select></div>
          {!isFinance && <div><label className="admin-label" htmlFor="d-as">Assigned admin</label><select id="d-as" className={SEL} value={f.assignedTo} onChange={set('assignedTo')}><option value="">Anyone</option><option value="none">Unassigned</option>{admins.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.level})</option>)}</select></div>}
          <div><label className="admin-label" htmlFor="d-so">Sort by</label><select id="d-so" className={SEL} value={f.sort} onChange={set('sort')}><option value="oldest">Oldest first</option><option value="newest">Newest first</option><option value="updated">Recently updated</option></select></div>
          <div><label className="admin-label" htmlFor="d-fr">Raised from</label><input id="d-fr" type="date" className={SEL} value={f.from} max={f.to || undefined} onChange={set('from')} /></div>
          <div><label className="admin-label" htmlFor="d-to">Raised to</label><input id="d-to" type="date" className={SEL} value={f.to} min={f.from || undefined} onChange={set('to')} /></div>
        </div>
        {dirty && <div className="mt-3 text-right"><button type="button" className="admin-link-cta" onClick={() => { setF(BLANK); setPage(1); }}>Clear filters</button></div>}
        {dateBad && <p className="admin-error mt-3" role="alert">The start date must be before the end date.</p>}
      </section>

      <AsyncState state={list} empty={rows.length === 0 && 'No disputes match'} emptyHint={dirty || view !== 'open' ? 'Try another view or remove a filter.' : 'Disputes raised on collaborations appear here.'}>
        <div className="admin-surface overflow-x-auto">
          <table>
            <thead><tr>{['Dispute', 'Reason', 'Raised by', 'Against', 'Collaboration', 'Stage', 'Assigned', 'Raised', ''].map((h, i) => <th key={i} className="px-4 py-3">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-line">
              {rows.map((d) => (
                <tr key={d.id}>
                  <td className="px-4 py-3.5 whitespace-nowrap"><Link to={`/admin/disputes/${d.id}`} className="font-mono">{d.ref}</Link></td>
                  <td className="px-4 py-3.5 min-w-[10rem]">{d.reasonLabel}</td>
                  <td className="px-4 py-3.5 whitespace-nowrap">{d.raisedBy?.name ?? 'Unnamed'}<div className="text-[12px] text-muted capitalize">{d.raisedBy?.role}</div></td>
                  <td className="px-4 py-3.5 whitespace-nowrap">{d.against?.name ?? '—'}</td>
                  <td className="px-4 py-3.5">{d.deal?.path ? <Link to={d.deal.path}>{d.deal.title ?? 'Collaboration'}</Link> : (d.deal?.title ?? '—')}</td>
                  <td className="px-4 py-3.5 whitespace-nowrap"><StageBadge stage={d.stage} />{!d.open && <span className="ml-1 text-[12px] text-muted">closed</span>}</td>
                  <td className="px-4 py-3.5 whitespace-nowrap"><TeamBadge team={d.assignedTeam} /><div className="text-[12px] text-muted">{d.assignedTo?.name ?? 'Unassigned'}</div></td>
                  <td className="px-4 py-3.5 whitespace-nowrap">{when(d.createdAt)}</td>
                  <td className="px-4 py-3.5 text-right whitespace-nowrap"><Link to={`/admin/disputes/${d.id}`} className="admin-link-cta">Open <IconArrowRight className="w-3.5 h-3.5" /></Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pagination meta={list.data?.meta} page={page} onPage={setPage} noun="disputes" />
      </AsyncState>
    </ManagementShell>
  );
}