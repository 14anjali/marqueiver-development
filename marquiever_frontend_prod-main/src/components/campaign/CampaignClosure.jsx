import { useState, useEffect, useCallback } from 'react';
import { api } from '../../lib/api';
import { Spinner, useToast, ErrorBlock } from '../../lib/ui-state';
import { Skeleton } from '../feedback';
import { Check, Clock, X } from '../icons';

/**
 * Whether this campaign can close yet, and what is holding it open.
 *
 * ── Why this panel exists at all ───────────────────────────────────────────
 *
 * A campaign closes itself when the last collaboration on it finishes. Until
 * then the brand sees a campaign marked open and has no way to tell whether
 * that is because work is outstanding, because somebody has not been paid, or
 * because a dispute is sitting with an admin. "Still open" with no reason is
 * how a brand ends up asking support what their own campaign is waiting for.
 *
 * So the four conditions are listed, each either met or naming what is left.
 *
 * ── Closing by hand is still allowed ───────────────────────────────────────
 *
 * A brand may close its own campaign at any point — that is an existing right
 * and this does not take it away. What the button does is stop new applications
 * arriving; it does not cancel anyone's live collaboration, and the copy says
 * so, because "Close campaign" next to a list of unfinished work reads like it
 * might.
 */

const CONDITIONS = [
  ['collaborations', 'All collaborations completed'],
  ['payments', 'All payments settled'],
  ['disputes', 'No open dispute'],
  ['deliverables', 'No deliverable waiting for approval'],
];

export default function CampaignClosure({ campaignId, status, onUpdated }) {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const { data: d } = await api.campaignClosure(campaignId);
      setData(d);
    } catch (err) {
      // A brand looking at somebody else's campaign gets a 403 here, and the
      // right answer to "can this close" is then nothing at all, not an error.
      if (err.status === 403 || err.status === 404) setData(null);
      else setError(err);
    }
  }, [campaignId]);

  useEffect(() => { load(); }, [load]);

  if (error) {
    return (
      <div className="card-edge p-5">
        <ErrorBlock error={error} onRetry={() => { setError(null); load(); }} />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="card-edge p-5" aria-busy="true" aria-label="Loading campaign closure">
        <Skeleton className="h-5 w-40 rounded" />
        <Skeleton className="h-16 rounded-xl2 mt-4" />
      </div>
    );
  }

  // Nothing has been hired yet: this is a campaign taking applications, and a
  // closure checklist on it would answer a question nobody has asked.
  if (!data.collaborations.total && data.status !== 'closed') return null;

  const blocked = Object.fromEntries(data.blockers.map((b) => [b.key, b]));
  const closed = data.status === 'closed';

  async function closeNow() {
    setBusy(true);
    try {
      await api.updateCampaign(campaignId, { status: 'closed' });
      toast.push('Campaign closed', 'info');
      await load();
      onUpdated?.();
    } catch (e) {
      toast.push(e.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card-edge p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display font-extrabold text-base text-ink">Campaign closure</h2>
        {closed
          ? <span className="pill-done text-[11px]"><Check className="w-3 h-3" /> Closed</span>
          : data.ready
            ? <span className="pill-done text-[11px]">Ready to close</span>
            : <span className="pill-live text-[11px]">Active</span>}
      </div>

      {/* ── the collaborations, counted ── */}
      <p className="text-[13px] text-ink-soft mt-2">
        <span className="tnum font-semibold">{data.collaborations.completed}</span>
        {' of '}
        <span className="tnum font-semibold">
          {data.collaborations.total - data.collaborations.abandoned}
        </span>
        {' collaborations completed'}
        {data.creatorsWanted
          ? <span className="text-muted"> · {data.creatorsWanted} creator{data.creatorsWanted === 1 ? '' : 's'} asked for</span>
          : null}
      </p>

      {/* ── the four conditions ── */}
      <ul className="mt-4 space-y-2">
        {CONDITIONS.map(([key, label]) => {
          const b = blocked[key];
          return (
            <li key={key} className="flex items-start gap-2.5">
              {b
                ? <X className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                : <Check className="w-4 h-4 text-jade-700 shrink-0 mt-0.5" />}
              <div className="min-w-0">
                <p className={`text-[13px] ${b ? 'text-ink' : 'text-muted'}`}>{label}</p>
                {/* The reason, in the server's words — it counted, not this. */}
                {b && <p className="text-[12px] text-ink-soft mt-0.5">{b.reason}</p>}
              </div>
            </li>
          );
        })}
      </ul>

      {closed ? (
        data.closedAt && (
          <p className="text-[12px] text-muted mt-4">
            Closed on {new Date(data.closedAt).toLocaleDateString('en-IN', {
              day: 'numeric', month: 'short', year: 'numeric',
            })}.
          </p>
        )
      ) : data.ready ? (
        <p className="text-[12.5px] text-jade-700 mt-4 inline-flex items-center gap-1.5">
          <Check className="w-3.5 h-3.5" />
          Everything is finished — this campaign closes itself as the last collaboration settles.
        </p>
      ) : (
        <>
          <p className="text-[12.5px] text-muted mt-4 inline-flex items-start gap-1.5 leading-relaxed">
            <Clock className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>
              The campaign stays active until these are done, and closes on its own once they are.
            </span>
          </p>
          <div className="mt-3">
            <button type="button" onClick={closeNow} disabled={busy}
              className="btn-outline !py-1.5 !px-3 !text-xs">
              {busy ? <Spinner className="w-3.5 h-3.5" /> : null} Stop taking applications
            </button>
            <p className="text-[11px] text-muted mt-2">
              {/* Named for what it does. "Close campaign" beside unfinished
                  work reads as though it would end the work. */}
              This closes the campaign to new applicants. Collaborations already running carry on
              exactly as they are, and everyone still gets paid.
            </p>
          </div>
        </>
      )}
    </div>
  );
}