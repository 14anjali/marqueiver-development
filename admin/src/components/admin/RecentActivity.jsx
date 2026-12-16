import { Link } from 'react-router-dom';
import {
  IconArrowRight, IconBrand, IconCampaigns, IconCreator, IconVerifications,
} from '../icons';

/**
 * What just happened on the platform.
 *
 * ── An ordered list, because it is one ──────────────────────────────────────
 *
 * `<ol>` rather than a stack of divs: the order is the information — newest
 * first — and a screen reader announces the count and the position, which is how
 * someone not seeing the timeline knows where they are in it.
 *
 * ── The rail ────────────────────────────────────────────────────────────────
 *
 * A hairline behind the icons, stopping at the last one. It is what makes this a
 * feed rather than five unrelated rows, and it costs one absolutely-positioned
 * element rather than a border on every item — which would draw a line past the
 * final entry and imply more below.
 *
 * ── The icon is not the only signal ─────────────────────────────────────────
 *
 * Every row states its own kind in the title ("New creator registered"), so the
 * glyph and its tint are reinforcement. Nothing here is distinguishable only by
 * the colour of a circle.
 *
 * ── On the timestamps ───────────────────────────────────────────────────────
 *
 * `at` arrives already phrased ("10 min ago"). The sample data has no real
 * instants, and generating some so a live relative time could be computed from
 * them would be dressing a mock as a real feed. When the endpoint exists it will
 * send an ISO instant and this becomes a formatter.
 */

const KIND = {
  creator: { icon: IconCreator, className: 'bg-brand-50 text-brand-700' },
  brand: { icon: IconBrand, className: 'bg-brand-50 text-brand-700' },
  campaign: { icon: IconCampaigns, className: 'bg-lilac text-ink-soft' },
  verification: { icon: IconVerifications, className: 'bg-money-50 text-money-700' },
  completed: { icon: IconVerifications, className: 'bg-jade-50 text-jade-700' },
};

export default function RecentActivity({ items = [], loading = false, error = null, auditHref = '/admin/audit-logs' }) {
  const empty = !loading && !error && items.length === 0;

  return (
    <section className="admin-surface p-5 min-w-0">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="admin-section-title">Recent Activity</h2>
          <p className="admin-section-sub">The latest events across the platform.</p>
        </div>
        {auditHref && (
          <Link to={auditHref} className="admin-link-cta shrink-0">
          Audit Logs
          <IconArrowRight className="w-4 h-4" />
        </Link>
        )}
      </div>

      {error && <p role="alert" className="admin-error mt-4">{error}</p>}

      {empty && (
        <div className="mt-4 rounded-xl2 border border-dashed border-line bg-bg/60 px-5 py-8 text-center">
          <p className="text-[13.5px] font-semibold text-ink">Nothing has happened yet</p>
          <p className="admin-section-sub mx-auto max-w-sm">
            Registrations, campaigns and verifications appear here as they occur.
          </p>
        </div>
      )}

      {loading && (
        <div className="mt-4 space-y-4" aria-hidden="true">
          {Array.from({ length: 4 }).map((_, i) => (
            // eslint-disable-next-line react/no-array-index-key
            <div key={i} className="flex gap-3">
              <div className="admin-skeleton w-8 h-8 rounded-full shrink-0" />
              <div className="flex-1">
                <div className="admin-skeleton h-3.5 w-2/5" />
                <div className="admin-skeleton h-3 w-3/5 mt-2" />
              </div>
            </div>
          ))}
        </div>
      )}

      {!loading && !error && items.length > 0 && (
        <ol className="mt-4 relative">
          {/* The rail, stopping short of the last icon. */}
          <span
            aria-hidden="true"
            className="absolute left-4 top-4 bottom-8 w-px bg-line"
          />

          {items.map((item) => {
            const { icon: Icon, className } = KIND[item.kind] ?? {
              icon: IconCampaigns,
              className: 'bg-lilac text-ink-soft',
            };
            return (
              <li key={item.id} className="relative flex gap-3 py-2.5">
                <span
                  className={`grid place-items-center w-8 h-8 shrink-0 rounded-full
                              ring-4 ring-white ${className}`}
                >
                  <Icon className="w-4 h-4" />
                </span>
                <div className="min-w-0 flex-1 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                  <div className="min-w-0">
                    <p className="text-[13.5px] font-semibold text-ink leading-snug">
                      {item.title}
                    </p>
                    <p className="text-[12.5px] text-muted leading-snug mt-0.5">
                      {item.detail}
                    </p>
                  </div>
                  <span className="text-[11.5px] text-muted shrink-0 admin-tnum">
                    {item.at}
                  </span>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}