import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useAsync } from '../components/admin/useAsync';
import ManagementShell, { AsyncState, Badge, when } from '../components/admin/ManagementShell';
import { Card, Pagination, Tabs } from '../components/admin/ui';
import StatCard from '../components/admin/StatCard';
import { IconArrowRight } from '../components/icons';
import { StatusBadge, PriorityBadge, TeamBadge, CATEGORY_LABEL, STATUS_LABEL, titleCase } from '../components/admin/SupportShared';

const SEL = 'admin-input !py-2.5';
const VIEWS = [['all', 'All tickets'], ['mine', 'My assigned'], ['unassigned', 'Unassigned'], ['pending', 'Pending'], ['closed', 'Resolved / closed'], ['finance', 'With Finance']];
const BLANK = { q: '', status: '', priority: '', category: '', requesterRole: '', assignedTo: '', from: '', to: '', sort: 'recent' };

/** Support: real ticket counts, queue views, filters and a server-paged table. */
export default function SupportPage() {
  const { admin } = useAuth();
  const isFinance = admin?.adminLevel === 'finance';
  const views = isFinance ? VIEWS.filter(([v]) => v === 'finance' || v === 'mine') : VIEWS;
  const [view, setView] = useState(isFinance ? 'finance' : 'all');
  const [f, setF] = useState(BLANK);
  const [page, setPage] = useState(1);
  const set = (k) => (e) => { setF((x) => ({ ...x, [k]: e.target.value })); setPage(1); };
  const dateBad = f.from && f.to && f.from > f.to;
  const dirty = Object.entries(f).some(([k, v]) => v && k !== 'sort');

  const summary = useAsync(() => api.supportSummary({ from: dateBad ? '' : f.from, to: dateBad ? '' : f.to }), [f.from, f.to, dateBad]);
  const assignable = useAsync(() => (isFinance ? Promise.resolve(null) : api.supportAssignable()), [isFinance]);
  const list = useAsync(() => (dateBad ? Promise.resolve({ data: [], meta: null })
    : api.listSupportTickets({ ...f, q: f.q.trim(), view, page })), [f, view, page, dateBad]);
  const s = summary.data; const load = !s && summary.loading; const rows = list.data?.data ?? [];
  const admins = assignable.data ? [...assignable.data.support, ...assignable.data.finance] : [];

  return (
    <ManagementShell title="Support & Tickets" subtitle="Customer requests from creators and brands. Replies you send publicly reach the customer; internal notes never do.">
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-5 mb-6">
        <StatCard loading={load} stat={{ label: 'Total tickets', value: s?.total }} />
        {Object.keys(STATUS_LABEL).map((k) => <StatCard key={k} loading={load} stat={{ label: STATUS_LABEL[k], value: s?.byStatus?.[k] }} />)}
        <StatCard loading={load} stat={{ label: 'Awaiting Finance', value: s?.awaitingFinance }} />
        <StatCard loading={load} stat={{ label: 'Requiring attention', value: s?.requiringAttention, tone: s?.requiringAttention ? 'attention' : undefined }} />
      </div>
      {summary.error && <p className="admin-error mb-4" role="alert">Summary unavailable: {summary.error.message}</p>}
      {s && (
        <div className="grid gap-4 lg:grid-cols-3 mb-6">
          <Card title="By category">
            {s.byCategory.length === 0 ? <p className="text-[13.5px] text-muted">No tickets in this range.</p> : (
              <ul className="space-y-2">{s.byCategory.map((c) => (
                <li key={c.category} className="flex justify-between text-[13.5px]"><span>{CATEGORY_LABEL[c.category] ?? titleCase(c.category)}</span><span className="admin-tnum font-semibold">{c.count}</span></li>
              ))}</ul>
            )}
          </Card>
          <Card title="Open tickets by assignee">
            {s.assignment.length === 0 ? <p className="text-[13.5px] text-muted">No open tickets.</p> : (
              <ul className="space-y-2">{s.assignment.map((a, i) => (
                <li key={a.admin?.id ?? `u${i}`} className="flex justify-between text-[13.5px]"><span>{a.admin?.name ?? (a.admin ? 'Admin' : 'Unassigned')}</span><span className="admin-tnum font-semibold">{a.open}</span></li>
              ))}</ul>
            )}
          </Card>
          <Card title="Recent activity">
            {s.recent.length === 0 ? <p className="text-[13.5px] text-muted">Nothing yet.</p> : (
              <ul className="space-y-2.5">{s.recent.map((r) => (
                <li key={r.id} className="text-[13.5px]"><Link to={`/admin/support/${r.id}`}>{r.ticketNumber}</Link> <span className="text-muted">· {r.subject}</span><div className="text-[12px] text-muted">{STATUS_LABEL[r.status]} · {when(r.at)}</div></li>
              ))}</ul>
            )}
          </Card>
        </div>
      )}

      <Tabs tabs={views.map(([, l]) => l)} active={views.find(([v]) => v === view)?.[1]} label="Ticket views"
        onChange={(l) => { setView(views.find(([, x]) => x === l)[0]); setPage(1); }} />

      <section className="admin-surface p-4 sm:p-5 mb-5" aria-label="Search and filters">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="sm:col-span-2"><label className="admin-label" htmlFor="s-q">Search</label><input id="s-q" className={SEL} placeholder="Ticket ID, subject or requester" value={f.q} onChange={set('q')} /></div>
          <div><label className="admin-label" htmlFor="s-st">Status</label><select id="s-st" className={SEL} value={f.status} onChange={set('status')}><option value="">Any</option>{Object.entries(STATUS_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
          <div><label className="admin-label" htmlFor="s-pr">Priority</label><select id="s-pr" className={SEL} value={f.priority} onChange={set('priority')}><option value="">Any</option>{['low', 'normal', 'high', 'urgent'].map((v) => <option key={v} value={v}>{titleCase(v)}</option>)}<option value="unset">Not set</option></select></div>
          <div><label className="admin-label" htmlFor="s-ca">Category</label><select id="s-ca" className={SEL} value={f.category} onChange={set('category')}><option value="">Any</option>{Object.entries(CATEGORY_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
          <div><label className="admin-label" htmlFor="s-rt">Requester type</label><select id="s-rt" className={SEL} value={f.requesterRole} onChange={set('requesterRole')}><option value="">Any</option><option value="creator">Creator</option><option value="brand">Brand</option></select></div>
          {!isFinance && <div><label className="admin-label" htmlFor="s-as">Assigned admin</label><select id="s-as" className={SEL} value={f.assignedTo} onChange={set('assignedTo')}><option value="">Anyone</option><option value="none">Unassigned</option>{admins.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.level})</option>)}</select></div>}
          <div><label className="admin-label" htmlFor="s-so">Sort by</label><select id="s-so" className={SEL} value={f.sort} onChange={set('sort')}><option value="recent">Latest activity</option><option value="oldest">Oldest activity</option><option value="created">Newest created</option></select></div>
          <div><label className="admin-label" htmlFor="s-fr">Created from</label><input id="s-fr" type="date" className={SEL} value={f.from} max={f.to || undefined} onChange={set('from')} /></div>
          <div><label className="admin-label" htmlFor="s-to">Created to</label><input id="s-to" type="date" className={SEL} value={f.to} min={f.from || undefined} onChange={set('to')} /></div>
        </div>
        {dirty && <div className="mt-3 text-right"><button type="button" className="admin-link-cta" onClick={() => { setF(BLANK); setPage(1); }}>Clear filters</button></div>}
        {dateBad && <p className="admin-error mt-3" role="alert">The start date must be before the end date.</p>}
      </section>

      <AsyncState state={list} empty={rows.length === 0 && 'No tickets match'} emptyHint={dirty || view !== 'all' ? 'Try another view or remove a filter.' : 'Tickets raised by creators and brands appear here.'}>
        <div className="admin-surface overflow-x-auto">
          <table>
            <thead><tr>{['Ticket', 'Requester', 'Category', 'Priority', 'Status', 'Assigned', 'Created', 'Updated', ''].map((h, i) => <th key={i} className="px-4 py-3">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-line">
              {rows.map((t) => (
                <tr key={t.id}>
                  <td className="px-4 py-3.5 min-w-[12rem]"><Link to={`/admin/support/${t.id}`}>{t.subject}</Link><div className="text-[12px] text-muted font-mono">{t.ticketNumber}</div>{t.awaitingReply && <Badge tone="bad">awaiting reply</Badge>}</td>
                  <td className="px-4 py-3.5 whitespace-nowrap">{t.requester?.name ?? 'Unnamed'}<div className="text-[12px] text-muted capitalize">{t.requester?.role}</div></td>
                  <td className="px-4 py-3.5 whitespace-nowrap">{CATEGORY_LABEL[t.category] ?? titleCase(t.category)}</td>
                  <td className="px-4 py-3.5"><PriorityBadge priority={t.priority} /></td>
                  <td className="px-4 py-3.5"><StatusBadge status={t.status} /></td>
                  <td className="px-4 py-3.5 whitespace-nowrap"><TeamBadge team={t.assignedTeam} /><div className="text-[12px] text-muted">{t.assignedTo?.name ?? 'Unassigned'}</div></td>
                  <td className="px-4 py-3.5 whitespace-nowrap">{when(t.createdAt)}</td>
                  <td className="px-4 py-3.5 whitespace-nowrap">{when(t.lastActivityAt)}</td>
                  <td className="px-4 py-3.5 text-right whitespace-nowrap"><Link to={`/admin/support/${t.id}`} className="admin-link-cta">Open <IconArrowRight className="w-3.5 h-3.5" /></Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pagination meta={list.data?.meta} page={page} onPage={setPage} noun="tickets" />
      </AsyncState>
    </ManagementShell>
  );
}