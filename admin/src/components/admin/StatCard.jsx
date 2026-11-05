import { Link } from 'react-router-dom';
import { count, delta, rupeesFull, rupeesShort } from '../../lib/format';
import { IconTrendDown, IconTrendUp } from '../icons';

/**
 * One number, its label, and how it moved.
 *
 * ── Why the tone is passed in rather than read off the sign ──────────────────
 *
 * A green "+12%" on **Pending Payouts** says the platform is doing well at owing
 * people money. Up is good for creators and brands and revenue; up is a growing
 * queue for verifications and payouts. Nothing here can tell which from the
 * number, so the caller says: `good` colours it, `attention` marks it as work,
 * and the default states the change without judging it.
 *
 * ── Why money looks different ───────────────────────────────────────────────
 *
 * `money` puts the figure in ochre, which the design system reserves for amounts
 * and escrow state and uses for nothing else. It is the one place colour carries
 * meaning on these tiles, and it means "this is rupees" — so a reader never has
 * to check whether 326 is a count or an amount.
 *
 * The short form (`₹24.8L`) is the tile; the exact figure is in the `title`, for
 * anyone who wants it without leaving the page. Neither is calculated here — see
 * `lib/format.js`.
 */
export default function StatCard({ stat, loading = false }) {
  if (loading) return <StatCardSkeleton />;

  const isMoney = Boolean(stat.money);
  const hasValue = typeof (isMoney ? stat.valuePaise : stat.value) === 'number';
  const shown = isMoney ? rupeesShort(stat.valuePaise) : count(stat.value);
  const move = delta(stat.deltaPct);

  const body = (
    <>
      <p className="text-[12.5px] font-medium text-muted leading-snug">{stat.label}</p>

      <p
        className={`admin-stat mt-2 ${isMoney ? 'text-money-700' : ''}`}
        title={isMoney && hasValue ? rupeesFull(stat.valuePaise) : undefined}
      >
        {hasValue ? shown : <span className="text-muted font-semibold text-[1.1rem]">No data</span>}
      </p>

      <div className="mt-2 flex items-center gap-2 min-h-[1.25rem]">
        {move && move.dir !== 'flat' && (
          <span
            className={`admin-badge ${
              stat.tone === 'good' ? 'admin-badge-good'
                : stat.tone === 'attention' ? 'admin-badge-warn'
                  : 'admin-badge-neutral'}`}
          >
            {move.dir === 'up'
              ? <IconTrendUp className="w-3 h-3" />
              : <IconTrendDown className="w-3 h-3" />}
            {move.label}
          </span>
        )}
        {stat.hint && (
          <span className="text-[11.5px] text-muted truncate">{stat.hint}</span>
        )}
      </div>
    </>
  );

  /*
    A tile that leads somewhere is a link, so it is reachable by keyboard and
    opens in a new tab with a middle click like any other link. A tile that leads
    nowhere is a plain box rather than a button that does nothing.
  */
  return stat.to
    ? (
      <Link
        to={stat.to}
        className="admin-surface p-4 sm:p-[1.15rem] block transition
                   hover:border-brand-200 hover:shadow-cardhover"
      >
        {body}
      </Link>
    )
    : <div className="admin-surface p-4 sm:p-[1.15rem]">{body}</div>;
}

/**
 * The same box, the same heights, nothing in it.
 *
 * Matching the real card's geometry is the whole point: a skeleton that is a
 * different size just moves the reflow from load time to paint time.
 */
export function StatCardSkeleton() {
  return (
    <div className="admin-surface p-4 sm:p-[1.15rem]" aria-hidden="true">
      <div className="admin-skeleton h-3 w-2/3" />
      <div className="admin-skeleton h-6 w-1/2 mt-3" />
      <div className="admin-skeleton h-3.5 w-16 mt-3" />
    </div>
  );
}
