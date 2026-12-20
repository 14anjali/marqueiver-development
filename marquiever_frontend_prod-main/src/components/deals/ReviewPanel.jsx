import { useState, useEffect, useCallback } from 'react';
import { api } from '../../lib/api';
import { Spinner, useToast, ErrorBlock } from '../../lib/ui-state';
import { Skeleton } from '../feedback';
import { Check, Star } from '../icons';

/**
 * The review, at the end of a finished collaboration.
 *
 * ── Two forms, not one ─────────────────────────────────────────────────────
 *
 * A brand rates work; a creator rates a client. The questions are therefore
 * different, and this component does not decide which is which — the server
 * sends `criteria` with the direction already resolved. That matters because
 * the rule is a permission, not a layout preference: a form that decided for
 * itself could show a brand "payment experience" and post a rating the API
 * would reject, or worse, accept.
 *
 * ── Why the other side's review is shown ───────────────────────────────────
 *
 * Reviews are public on a profile. Hiding the other party's review here, where
 * both people already know each other's names, would only mean they read it on
 * a profile page instead and wonder what else was withheld. It is shown as soon
 * as it exists, and writing one is not a condition of seeing one — a review
 * held hostage is a review written under pressure.
 */

const STARS = [1, 2, 3, 4, 5];

export default function ReviewPanel({ dealId, role, onUpdated }) {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const [rating, setRating] = useState(0);
  const [breakdown, setBreakdown] = useState({});
  const [text, setText] = useState('');

  const load = useCallback(async () => {
    try {
      const { data: d } = await api.dealReviews(dealId);
      setData(d);
    } catch (err) {
      setError(err);
    }
  }, [dealId]);

  useEffect(() => { load(); }, [load]);

  if (error) {
    return (
      <div className="card-edge p-5 sm:p-6">
        <ErrorBlock error={error} onRetry={() => { setError(null); load(); }} />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="card-edge p-5 sm:p-6" aria-busy="true" aria-label="Loading the review">
        <Skeleton className="h-5 w-32 rounded" />
        <Skeleton className="h-20 rounded-xl2 mt-4" />
      </div>
    );
  }

  /*
    Nothing to show before the collaboration finishes. A greyed-out review form
    on a deal still being shot is an invitation to rate work nobody has seen.
  */
  if (!data.eligible && !data.mine && !data.theirs) return null;

  const isBrand = role === 'brand';
  const about = isBrand ? 'the creator' : 'the brand';

  async function submit(e) {
    e.preventDefault();
    if (!rating) { toast.push('Give an overall rating first', 'error'); return; }

    setBusy(true);
    try {
      await api.createReview(dealId, {
        rating,
        text: text.trim() || undefined,
        // Only the criteria actually rated. An unanswered one is left out
        // rather than sent as zero, so it does not drag an average down.
        breakdown: Object.fromEntries(
          Object.entries(breakdown).filter(([, v]) => Number(v) > 0),
        ),
      });
      toast.push('Review posted', 'info');
      await load();
      onUpdated?.();
    } catch (err) {
      toast.push(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card-edge p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display font-extrabold text-lg text-ink">Reviews</h2>
        {data.mine && (
          <span className="pill-done text-[11px]"><Check className="w-3 h-3" /> Yours posted</span>
        )}
      </div>

      {/* ── not finished yet ── */}
      {!data.eligible && (
        <p className="text-[13px] text-muted mt-3 leading-relaxed">
          You can review {about} once this collaboration is complete — that is, once the work is
          approved, the final payment is made and the creator has been paid.
        </p>
      )}

      {/* ── the form ── */}
      {data.canWrite && (
        <form onSubmit={submit} className="mt-5">
          <fieldset disabled={busy} className="space-y-5">
            <div>
              <p className="field-label">Overall rating</p>
              <Stars value={rating} onChange={setRating} label="Overall rating" />
            </div>

            <div className="grid sm:grid-cols-2 gap-x-6 gap-y-4">
              {data.criteria.map((c) => (
                <div key={c.key}>
                  <p className="field-label">{c.label}</p>
                  <Stars
                    value={breakdown[c.key] ?? 0}
                    onChange={(v) => setBreakdown((b) => ({ ...b, [c.key]: v }))}
                    label={c.label}
                  />
                </div>
              ))}
            </div>

            <div>
              <label className="field-label" htmlFor="review-text">
                Your review <span className="text-muted font-normal">(optional)</span>
              </label>
              <textarea
                id="review-text"
                className="field min-h-[96px]"
                maxLength={4000}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder={isBrand
                  ? 'How was the content, and how was it to work together?'
                  : 'How was the brief, and how was it to work with this brand?'}
              />
            </div>

            <button type="submit" className="btn-cta w-full sm:w-auto justify-center">
              {busy ? <><Spinner className="w-4 h-4" /> Posting…</> : 'Post review'}
            </button>
          </fieldset>
          <p className="text-[11px] text-muted mt-3">
            {/* Said before they post, not after. */}
            Reviews are public on {about}&rsquo;s profile and cannot be edited once posted.
          </p>
        </form>
      )}

      {/* ── what has been written ── */}
      {(data.mine || data.theirs) && (
        // The rule only separates the written reviews from a form above them.
        // With no form there is nothing to separate, and a line hanging under
        // the heading reads as a section that failed to load.
        <div className={`space-y-4 ${data.canWrite || !data.eligible
          ? 'mt-6 pt-5 border-t border-line'
          : 'mt-4'}`}>
          {data.mine && <ReviewCard review={data.mine} who="Your review" />}
          {data.theirs && (
            <ReviewCard review={data.theirs} who={isBrand ? 'The creator’s review' : 'The brand’s review'} />
          )}
        </div>
      )}

      {data.eligible && !data.canWrite && !data.mine && (
        <p className="text-[13px] text-muted mt-3">You have already reviewed this collaboration.</p>
      )}

      {data.eligible && data.mine && !data.theirs && (
        <p className="text-[12.5px] text-muted mt-4">
          {isBrand ? 'The creator' : 'The brand'} has not written a review yet.
        </p>
      )}
    </div>
  );
}

/* ────────────────────────────────── pieces ─────────────────────────────────── */

/**
 * A one-to-five rating.
 *
 * Real radio inputs rather than clickable divs: a rating is a single choice out
 * of five and the browser already knows how to do that with a keyboard, which
 * a div listening for clicks does not.
 */
function Stars({ value, onChange, label, readOnly = false }) {
  if (readOnly) {
    return (
      <span className="inline-flex items-center gap-0.5" aria-label={`${value} out of 5`}>
        {STARS.map((n) => (
          <Star key={n} className="w-3.5 h-3.5" fill={n <= value ? '#F5A623' : '#E5E7EB'} />
        ))}
      </span>
    );
  }

  return (
    <div role="radiogroup" aria-label={label} className="inline-flex items-center gap-1 mt-1">
      {STARS.map((n) => (
        <label key={n} className="focusable rounded cursor-pointer p-0.5" title={`${n} of 5`}>
          <input
            type="radio"
            className="sr-only"
            // One name for all five, or they are five separate choices
            // rather than one rating and arrow keys do nothing.
            name={label}
            checked={value === n}
            onChange={() => onChange(n)}
          />
          <Star className="w-6 h-6" fill={n <= value ? '#F5A623' : '#E5E7EB'} />
          <span className="sr-only">{n} out of 5</span>
        </label>
      ))}
      {value > 0 && <span className="text-xs text-muted ml-1.5 tnum">{value}/5</span>}
    </div>
  );
}

const LABELS = {
  contentQuality: 'Content quality',
  communication: 'Communication',
  timeliness: 'Timeliness',
  professionalism: 'Professionalism',
  requirementClarity: 'Requirement clarity',
  paymentExperience: 'Payment experience',
  paymentReliability: 'Payment reliability',
  campaignExperience: 'Campaign experience',
  repeatCollaboration: 'Repeat collaboration',
};

function ReviewCard({ review, who }) {
  const entries = Object.entries(review.breakdown ?? {})
    .filter(([, v]) => typeof v === 'number' && v > 0);

  return (
    <div className="rounded-xl2 border border-line bg-bg p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13px] font-semibold text-ink">{who}</p>
        <Stars value={review.rating} readOnly label="Overall rating" />
      </div>

      {review.text && (
        <p className="text-[13px] text-ink-soft mt-2 leading-relaxed whitespace-pre-line">
          {review.text}
        </p>
      )}

      {entries.length > 0 && (
        <dl className="grid sm:grid-cols-2 gap-x-6 gap-y-1.5 mt-3">
          {entries.map(([k, v]) => (
            <div key={k} className="flex items-center justify-between gap-3">
              <dt className="text-[12px] text-muted">{LABELS[k] ?? k}</dt>
              <dd><Stars value={v} readOnly label={LABELS[k] ?? k} /></dd>
            </div>
          ))}
        </dl>
      )}

      <p className="text-[11px] text-muted mt-3">
        {new Date(review.createdAt).toLocaleDateString('en-IN', {
          day: 'numeric', month: 'short', year: 'numeric',
        })}
      </p>
    </div>
  );
}