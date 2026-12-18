import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Star, Wallet, ChevRight, FileText, Clock } from '../icons';
import { Money } from '../feedback';
import { rupee } from '../../lib/normalize';
import { usePrefersReducedMotion } from '../../lib/motion';
import { CountUp } from './visuals';
import { STAGE_LABEL, dealProgress, deliverableProgress, deliverablesByType } from './campaign-metrics';

/**
 * The sections below the fold on Campaign Analytics.
 *
 * Each one answers a different question — what am I working on, what have I
 * delivered, what do I charge, what do brands say, what have I earned — so
 * each gets a different shape rather than another row of identical cards. The
 * shared frame is `Panel`, which is quiet on purpose: the reference design's
 * mistake to avoid here is making every section a coloured card until nothing
 * on the page is emphasised.
 */

/* ─────────────────────────────── the frame ──────────────────────────────── */

export function Panel({ title, sub, action, children, className = '' }) {
  const reduced = usePrefersReducedMotion();

  return (
    <motion.section
      className={`rounded-xl3 border border-line bg-white shadow-card p-4 sm:p-5 ${className}`}
      initial={reduced ? false : { opacity: 0, y: 16 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-70px 0px -70px 0px' }}
      transition={reduced ? { duration: 0 } : { duration: 0.45, ease: [0.2, 0.7, 0.3, 1] }}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display font-extrabold text-ink text-lg leading-tight">{title}</h2>
          {sub && <p className="text-[11px] text-muted mt-0.5">{sub}</p>}
        </div>
        {action}
      </div>
      <div className="mt-4">{children}</div>
    </motion.section>
  );
}

/** A section with nothing in it yet, said usefully. */
export function Nothing({ icon: Icon = FileText, title, sub, action }) {
  return (
    <div className="text-center py-8">
      <span className="w-11 h-11 rounded-xl2 bg-bg border border-line grid place-items-center
                       text-muted mx-auto">
        <Icon className="w-5 h-5" />
      </span>
      <p className="font-display font-bold text-ink text-sm mt-3">{title}</p>
      {sub && <p className="text-sm text-muted mt-1 max-w-md mx-auto leading-relaxed">{sub}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/* ───────────────────────────── current work ─────────────────────────────── */

/**
 * What the creator is working on right now.
 *
 * ── On the brand name ──────────────────────────────────────────────────────
 *
 * `GET /api/deals` returns `brand` as a bare ObjectId and no name, so the list
 * alone cannot say who a collaboration is with. Rather than print an id or
 * invent a placeholder, the rows shown here are enriched by the caller with
 * `api.getDeal()` — bounded to the handful on screen — and a row whose lookup
 * failed simply shows the collaboration's own title, which is what the brand
 * wrote.
 */
export function CurrentCampaigns({ deals, brands }) {
  if (!deals.length) {
    return (
      <Panel title="Current collaborations" sub="Everything you have open right now">
        <Nothing
          title="Nothing open right now"
          sub="Campaigns you accept appear here with their stage, deadline and deliverable progress."
          action={<Link to="/campaigns" className="btn-outline">Browse campaigns</Link>}
        />
      </Panel>
    );
  }

  return (
    <Panel
      title="Current collaborations"
      sub={`${deals.length} open · stage, deadline and deliverables`}
      action={<Link to="/deals" className="text-xs font-semibold text-brand-700 focusable inline-flex items-center gap-1">
        All collaborations <ChevRight className="w-3.5 h-3.5" />
      </Link>}
    >
      <ul className="divide-y divide-line">
        {deals.map((d) => <CampaignRow key={d._id} deal={d} brand={brands?.[d._id]} />)}
      </ul>
    </Panel>
  );
}

function CampaignRow({ deal, brand }) {
  const reduced = usePrefersReducedMotion();
  const progress = dealProgress(deal);
  const del = deliverableProgress(deal);
  const deadline = deal?.agreedTerms?.deadline ?? deal?.terms?.deadline ?? null;

  const overdue = deal?.delivery?.status === 'overdue';
  const dueSoon = deal?.delivery?.status === 'due_soon';

  return (
    <li className="py-3.5 group">
      <Link
        to={`/deals/${deal._id}`}
        className="block focusable rounded-xl2 -mx-2 px-2 py-1 transition-colors duration-200
                   hover:bg-bg/70"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[14px] font-semibold text-ink truncate">{deal.title}</p>
            <p className="text-[11px] text-muted mt-0.5 truncate">
              {brand ?? 'Brand name loads on the collaboration'}
              {deal.terms?.amount ? <> · <span className="tnum">{rupee(deal.terms.amount)}</span></> : null}
            </p>
          </div>

          <span className={`pill shrink-0 ${
            deal.state === 'completed' ? 'pill-done'
              : deal.state === 'disputed' || deal.state === 'resolution' ? 'pill-warn'
                : deal.state === 'revision' ? 'pill-wait'
                  : 'pill-live'}`}
          >
            {STAGE_LABEL[deal.state] ?? deal.state}
          </span>
        </div>

        {/*
          The rail is the stage path, not the deliverable count: a deal is no
          further along for having nine deliverables than for having one.
        */}
        {progress.pct !== null && (
          <div className="track mt-2.5">
            {/*
              The width is set in `style` as well as animated.

              `whileInView` alone leaves the element with no width until it
              scrolls into view — and a block element inside the track with no
              width resolves to auto, which is the full track. Every bar on the
              page rendered as 100% complete, including a collaboration that
              had not started.
            */}
            <motion.span
              className="block h-full rounded-full track-fill"
              style={{ width: `${progress.pct}%` }}
              initial={reduced ? false : { width: 0 }}
              whileInView={{ width: `${progress.pct}%` }}
              viewport={{ once: true }}
              transition={reduced ? { duration: 0 } : { duration: 0.8, ease: [0.2, 0.7, 0.3, 1] }}
            />
          </div>
        )}

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2 text-[11px] text-muted">
          {del.agreed !== null && (
            <span className="tnum">
              {del.submitted}/{del.agreed} delivered
              {del.approved > 0 && ` · ${del.approved} approved`}
            </span>
          )}
          {deadline && (
            <span className={`inline-flex items-center gap-1 ${
              overdue ? 'text-rose-600 font-semibold' : dueSoon ? 'text-money-700 font-semibold' : ''}`}
            >
              <Clock className="w-3.5 h-3.5" />
              {overdue ? 'Overdue — ' : dueSoon ? 'Due soon — ' : 'Due '}
              {new Date(deadline).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
            </span>
          )}
          {deal.revisionCount > 0 && (
            <span>{deal.revisionCount} revision{deal.revisionCount === 1 ? '' : 's'}</span>
          )}
        </div>
      </Link>
    </li>
  );
}

/* ──────────────────────────── deliverables ─────────────────────────────── */

/**
 * What has actually been delivered, by the content types that appear.
 *
 * ── Why there are no views, reach or engagement here ───────────────────────
 *
 * Because a Marqueiver deliverable has none. `Deal.workSubmissions[]` carries
 * the URLs, the submission date, the review decision and a late flag — there
 * is no performance field anywhere in the deal schema, and nothing fetches
 * per-post metrics for a submitted piece of content. The reference brief asks
 * for views and reach per deliverable; they would have to be invented.
 *
 * What the data does support is the thing a brand actually judges a creator
 * on: how much was delivered, how much was approved, and how much arrived on
 * time. That is what the bars show.
 */
export function Deliverables({ deals }) {
  const rows = deliverablesByType(deals);

  if (!rows.length) {
    return (
      <Panel title="Deliverables" sub="Everything you have submitted through Marqueiver">
        <Nothing
          title="No deliverables submitted yet"
          sub="Once you submit work on a collaboration, it appears here broken down by content type."
        />
      </Panel>
    );
  }

  const max = Math.max(...rows.map((r) => r.delivered));

  return (
    <Panel
      title="Deliverables"
      sub="Submitted through Marqueiver · approval and on-time record"
    >
      <ul className="space-y-3.5">
        {rows.map((r) => <DeliverableRow key={r.type} row={r} max={max} />)}
      </ul>

      <p className="text-[11px] text-muted mt-4 leading-relaxed">
        Views, reach and engagement are not shown: a Marqueiver deliverable records what was
        submitted, when, and how it was reviewed — the platforms are not asked how the finished
        post performed, so there is nothing measured to show.
      </p>
    </Panel>
  );
}

function DeliverableRow({ row, max }) {
  const reduced = usePrefersReducedMotion();
  const pct = max ? (row.delivered / max) * 100 : 0;

  return (
    <li className="group">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-[13px] font-semibold text-ink capitalize truncate">{row.type}</p>
        <p className="text-[11px] text-muted tnum shrink-0">
          {row.delivered} delivered
          {row.awaiting > 0 && ` · ${row.awaiting} awaiting review`}
        </p>
      </div>

      <div className="track mt-1.5 !h-2">
        <motion.span
          className="block h-full rounded-full track-fill"
          style={{ width: `${pct}%` }}
          initial={reduced ? false : { width: 0 }}
          whileInView={{ width: `${pct}%` }}
          viewport={{ once: true }}
          transition={reduced ? { duration: 0 } : { duration: 0.75, ease: [0.2, 0.7, 0.3, 1] }}
        />
      </div>

      <div className="flex flex-wrap gap-x-4 gap-y-0.5 mt-1.5 text-[11px] text-muted">
        <Rate label="Approved" value={row.approvalRate} note={`${row.approved}/${row.approved + row.rejected}`} />
        <Rate label="On time" value={row.onTimeRate} note={`${row.onTime}/${row.delivered}`} />
      </div>
    </li>
  );
}

function Rate({ label, value, note }) {
  if (value === null) return <span>{label} — not reviewed yet</span>;
  return (
    <span className="tnum">
      {label} <span className="font-semibold text-ink-soft">{Math.round(value)}%</span>
      <span className="text-muted/70"> ({note})</span>
    </span>
  );
}

/* ──────────────────────────────── rates ────────────────────────────────── */

/**
 * What the creator charges, as marketplace pricing rather than statistics.
 *
 * `rateCard` is a free-form list of `{contentType, price}` — there is no enum,
 * so the rows are whatever this creator set, in their own words. A fixed
 * Reel / Post / Story / Video / Short list would show empty rows for formats
 * they do not offer.
 *
 * There is no rate trend, and there cannot be: nothing in the schema records a
 * rate ever changing. A sparkline here would be drawn from nothing.
 */
export function Rates({ profile, avgValue }) {
  const card = (profile?.rateCard ?? []).filter((r) => typeof r?.price === 'number');

  return (
    <Panel
      title="Your rates"
      sub="What brands see on your profile"
      action={<Link to="/profile" className="text-xs font-semibold text-brand-700 focusable inline-flex items-center gap-1">
        Edit rates <ChevRight className="w-3.5 h-3.5" />
      </Link>}
    >
      {!card.length ? (
        <Nothing
          icon={Wallet}
          title="No rates set"
          sub="Brands filter by budget. Setting your rates makes you findable for briefs that match what you charge."
          action={<Link to="/profile" className="btn-outline">Set your rates</Link>}
        />
      ) : (
        <>
          <ul className="grid sm:grid-cols-2 gap-2.5">
            {card.map((r) => (
              <li
                key={`${r.contentType}-${r.price}`}
                className="rounded-xl2 border border-line bg-white px-4 py-3 flex items-baseline
                           justify-between gap-3 transition-all duration-300
                           hover:shadow-card hover:-translate-y-0.5 hover:border-brand-200"
              >
                <span className="text-[13px] font-semibold text-ink capitalize truncate">
                  {r.contentType}
                </span>
                <span className="money text-base shrink-0">{rupee(r.price)}</span>
              </li>
            ))}
          </ul>

          {avgValue !== null && (
            <div className="panel-money mt-3 flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-xs text-ink-soft">Average completed campaign</span>
              <span className="money text-lg"><Money amount={Math.round(avgValue)} /></span>
            </div>
          )}

          <p className="text-[11px] text-muted mt-3">
            Rate history is not shown — Marqueiver stores your current rates, not a record of when
            they changed, so a trend would have to be invented.
          </p>
        </>
      )}
    </Panel>
  );
}

/* ─────────────────────────────── reviews ───────────────────────────────── */

const CRITERIA = [
  ['contentQuality', 'Content quality'],
  ['communication', 'Communication'],
  ['timeliness', 'Timeliness'],
  ['professionalism', 'Professionalism'],
];

/**
 * What brands said, presented as a record rather than a shop front.
 *
 * The four category averages come from `CreatorProfile.rating`, which the
 * review controller recomputes — they are the criteria a brand is actually
 * asked to score (`REVIEW_CRITERIA` in the Review model), not a set invented
 * to fill a panel.
 *
 * Reviewer names are absent because the endpoint does not populate the author,
 * and a name is not something to guess at. The rating, the date and the words
 * are what a brand wrote, and that is what is shown.
 */
export function Reviews({ rating, reviews }) {
  const count = rating?.reviewCount ?? reviews?.length ?? 0;

  if (!count) {
    return (
      <Panel title="Reviews" sub="What brands say after a collaboration completes">
        <Nothing
          icon={Star}
          title="No reviews yet"
          sub="Brands can review you once a collaboration completes. The first one usually arrives with your first finished campaign."
        />
      </Panel>
    );
  }

  const visible = (reviews ?? []).filter((r) => r?.text).slice(0, 3);

  return (
    <Panel title="Reviews" sub={`${count} review${count === 1 ? '' : 's'} from completed collaborations`}>
      <div className="grid sm:grid-cols-12 gap-4">
        <div className="sm:col-span-4">
          <div className="rounded-xl2 border border-line bg-bg/60 p-4 text-center">
            <p className="stat-num text-[2.5rem] leading-none">
              {typeof rating?.overall === 'number' ? rating.overall.toFixed(1) : '—'}
            </p>
            <div className="flex justify-center gap-0.5 mt-1.5" aria-hidden="true">
              {[1, 2, 3, 4, 5].map((i) => (
                <Star
                  key={i}
                  className={`w-3.5 h-3.5 ${i <= Math.round(rating?.overall ?? 0)
                    ? 'text-money-500' : 'text-line'}`}
                />
              ))}
            </div>
            <p className="text-[11px] text-muted mt-1.5">
              from <CountUp value={count} /> review{count === 1 ? '' : 's'}
            </p>
          </div>
        </div>

        <div className="sm:col-span-8 space-y-2.5">
          {CRITERIA.map(([key, label]) => {
            const v = rating?.[key];
            return (
              <div key={key}>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[12px] text-ink-soft">{label}</span>
                  <span className="text-[12px] tnum font-semibold text-ink">
                    {typeof v === 'number' && v > 0 ? v.toFixed(1) : '—'}
                  </span>
                </div>
                <CriterionBar value={v} />
              </div>
            );
          })}
        </div>
      </div>

      {visible.length > 0 && (
        <ul className="mt-5 space-y-3">
          {visible.map((r) => (
            <li key={r._id} className="rounded-xl2 border border-line bg-white p-3.5">
              <div className="flex items-center gap-2">
                <span className="flex gap-0.5" aria-label={`${r.rating} out of 5`}>
                  {[1, 2, 3, 4, 5].map((i) => (
                    <Star key={i} className={`w-3 h-3 ${i <= r.rating ? 'text-money-500' : 'text-line'}`} />
                  ))}
                </span>
                {r.createdAt && (
                  <span className="text-[11px] text-muted ml-auto">
                    {new Date(r.createdAt).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}
                  </span>
                )}
              </div>
              <p className="text-[13px] text-ink-soft mt-1.5 leading-relaxed">{r.text}</p>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function CriterionBar({ value }) {
  const reduced = usePrefersReducedMotion();
  const pct = typeof value === 'number' && value > 0 ? (value / 5) * 100 : 0;

  return (
    <div className="track mt-1">
      <motion.span
        className="block h-full rounded-full track-fill"
        style={{ width: `${pct}%` }}
        initial={reduced ? false : { width: 0 }}
        whileInView={{ width: `${pct}%` }}
        viewport={{ once: true }}
        transition={reduced ? { duration: 0 } : { duration: 0.7, ease: [0.2, 0.7, 0.3, 1] }}
      />
    </div>
  );
}

/* ────────────────────────────── earnings ───────────────────────────────── */

/**
 * The money summary — a summary, and a door to the real thing.
 *
 * Deliberately four figures and a link. `/earnings` already holds the
 * transaction ledger, the payout method and the withdrawal flow; rebuilding
 * any of that here would be a second place for the same numbers to drift.
 */
export function Earnings({ summary, wallet, children }) {
  const tiles = [
    { label: 'Earned lifetime', value: summary?.totalEarned, tone: 'money',
      sub: summary?.completedDeals ? `${summary.completedDeals} released payment${summary.completedDeals === 1 ? '' : 's'}` : null },
    { label: 'Held in escrow', value: summary?.pendingPayout, sub: 'Funded, not yet released' },
    { label: 'Available to withdraw', value: wallet?.balance, sub: 'In your Marqueiver wallet' },
    { label: 'Withdrawn', value: wallet?.lifetimeWithdrawn, sub: 'Paid out to your account' },
  ];

  return (
    <Panel
      title="Earnings"
      sub="Money through Marqueiver"
      action={<Link
        to="/earnings"
        className="text-xs font-semibold text-brand-700 focusable inline-flex items-center gap-1"
      >
        View payment details <ChevRight className="w-3.5 h-3.5" />
      </Link>}
    >
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {tiles.map((t) => (
          <div
            key={t.label}
            className={`${t.tone === 'money' ? 'panel-money' : 'rounded-xl2 border border-line bg-white p-4'}
                        transition-all duration-300 hover:shadow-card hover:-translate-y-0.5`}
          >
            <p className="text-[11px] text-muted">{t.label}</p>
            <p className="money text-xl mt-0.5">
              {typeof t.value === 'number' ? <Money amount={t.value} /> : '—'}
            </p>
            {t.sub && <p className="text-[10px] text-muted mt-0.5">{t.sub}</p>}
          </div>
        ))}
      </div>

      {children}
    </Panel>
  );
}