import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import AppPage from '../components/AppPage';
import { api } from '../lib/api';
import { timeAgo } from '../lib/notification-view';
import {
  TICKET_STATUS_LABEL, TICKET_STATUS_TONE, TICKET_CATEGORY_LABEL,
} from '../lib/support-view';

/**
 * "Help & Support" — the signed-in person's own tickets, newest activity first.
 * The API only ever returns tickets whose requester is the caller.
 */
export default function SupportPage() {
  const [rows, setRows] = useState([]);
  const [meta, setMeta] = useState(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const { data, meta: m } = await api.myTickets(page);
      setRows(data || []); setMeta(m);
    } catch (e) { setError(e); } finally { setLoading(false); }
  }, [page]);
  useEffect(() => { load(); }, [load]);

  const pages = meta ? Math.max(1, Math.ceil(meta.total / meta.limit)) : 1;

  return (
    <AppPage
      title="Help & Support"
      description="Raise a request and follow the replies from the Marqueiver team here."
      width="max-w-[760px]"
      loading={loading} error={error} onRetry={load}
      isEmpty={!rows.length}
      emptyTitle="No tickets yet"
      emptySub="If something is not right with a payment, a collaboration or your account, raise a ticket and we will reply here."
      emptyAction={<Link to="/support/new" className="btn-cta">Raise a ticket</Link>}
      actions={<Link to="/support/new" className="btn-cta text-sm">New ticket</Link>}
    >
      <ul className="card divide-y divide-line overflow-hidden">
        {rows.map((t) => (
          <li key={t.id}>
            <Link to={`/support/${t.id}`} className="flex items-start gap-3 p-4 hover:bg-bg transition-colors focusable">
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-semibold text-ink truncate">{t.subject}</span>
                <span className="block text-xs text-muted mt-1">
                  {t.ticketNumber} · {TICKET_CATEGORY_LABEL[t.category] ?? t.category}
                </span>
              </span>
              <span className="flex flex-col items-end gap-1.5 shrink-0">
                <span className={TICKET_STATUS_TONE[t.status] ?? 'pill-quiet'}>
                  {TICKET_STATUS_LABEL[t.status] ?? t.status}
                </span>
                <span className="text-[11px] text-muted tnum">{timeAgo(t.updatedAt)}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {pages > 1 && (
        <div className="flex items-center justify-between mt-4 text-sm">
          <button className="btn-ghost" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
          <span className="text-muted">Page {page} of {pages}</span>
          <button className="btn-ghost" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
        </div>
      )}
    </AppPage>
  );
}