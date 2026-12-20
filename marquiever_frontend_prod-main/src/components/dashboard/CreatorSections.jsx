import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  Bell, ChevRight, Clock, Handshake, Mail, Send, ShieldCheck, Sparkle, Users, Wallet,
} from '../icons';
import { AnimatedNumber, Money, Progress, StatusPill } from '../feedback';
import CampaignCard from '../campaign/CampaignCard';
import { CountUp, MultiMiniArea, PlatformAvatar, ShareRing } from '../analytics/visuals';
import { PLATFORM_THEME } from '../analytics/platform-theme';
import { compact } from '../analytics/social-metrics';
import { TOKEN } from '../../lib/chart-theme';
import { rupee } from '../../lib/normalize';
import { rise, stagger, withReducedMotion, usePrefersReducedMotion } from '../../lib/motion';
import {
  notificationIcon, isMoneyNotification, notificationHref, timeAgo,
} from '../../lib/notification-view';
import { dueLabel, hasSignal } from '../analytics/dashboard-metrics';

/**
 * The creator dashboard, section by section.
 *
 * ── What this page is, and what it is not ───────────────────────────────────
 *
 * It is the answer to "what needs me today". Every section is either a thing to
 * act on or a one-line state of play with a link to the screen that owns it. It
 * is **not** a second Analytics page: there is no range switcher, no per-metric
 * comparison, no chart with an axis. The two overlapping numbers — followers and
 * earnings — appear here as a current figure and a six-month shape, and the
 * moment a reader wants to interrogate either, the link to `/analytics` is
 * right there. Duplicating that page would mean maintaining two renderings of
 * the same arithmetic, and the one nobody was looking at would quietly go wrong.
 *
 * ── The design language ─────────────────────────────────────────────────────
 *
 * `card-edge` — the gradient hairline — is used exactly once, on the welcome
 * panel, because it marks the card that *is* the screen. Everything else is
 * `card` or `panel`, and money is `panel-money` in ochre, as it is everywhere
 * else in this product. Nothing here invents a colour.
 */

/* ──────────────────────────────── shells ───────────────────────────────── */

/**
 * The frame every section shares.
 *
 * A heading, an optional one-line explanation, an optional link out, and the
 * body. Written once because nine sections with nine slightly different heading
 * sizes is what a dashboard looks like when it is assembled rather than designed.
 */
export function Panel({ title, sub, to, toLabel = 'View all', icon: Icon, children, tone = 'card' }) {
  const reduced = usePrefersReducedMotion();

  return (
    <motion.section
      variants={withReducedMotion(rise, reduced)}
      className={`${tone} p-4 sm:p-5`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex items-start gap-2.5">
          {Icon && (
            <span className="w-8 h-8 rounded-lg wash text-brand-600 grid place-items-center shrink-0 mt-0.5" aria-hidden="true">
              <Icon className="w-4 h-4" />
            </span>
          )}
          <div className="min-w-0">
            <h2 className="font-display font-bold text-ink text-sm">{title}</h2>
            {sub && <p className="text-[11px] text-muted mt-0.5 leading-relaxed">{sub}</p>}
          </div>
        </div>

        {to && (
          <Link
            to={to}
            className="text-[12px] text-brand-600 hover:text-brand-700 inline-flex items-center gap-0.5
                       focusable shrink-0 whitespace-nowrap px-1 -mx-1 rounded"
          >
            {toLabel} <ChevRight className="w-3.5 h-3.5" />
          </Link>
        )}
      </div>

      <div className="mt-4">{children}</div>
    </motion.section>
  );
}

/**
 * What an empty section says.
 *
 * Never just "Nothing here". Each one says what would put something here and
 * links to where that happens — an empty state is the only part of a product
 * that gets to be instructions.
 */
export function Empty({ children, to, cta }) {
  return (
    <div className="text-center py-7 px-2">
      <p className="text-[13px] text-muted leading-relaxed max-w-[34ch] mx-auto">{children}</p>
      {to && cta && (
        <Link to={to} className="btn-outline mt-3 inline-flex text-[13px]">
          {cta} <ChevRight className="w-3.5 h-3.5" />
        </Link>
      )}
    </div>
  );
}

/** A right-aligned due marker, in the tone of how late it is. */
export function Due({ date, now }) {
  const l = dueLabel(date, now);
  if (!l) return null;
  const tone = {
    late: 'text-rose-600',
    soon: 'text-money-700',
    ok: 'text-muted',
  }[l.tone];
  return (
    <span className={`text-[11px] tnum whitespace-nowrap inline-flex items-center gap-1 ${tone}`}>
      <Clock className="w-3 h-3" aria-hidden="true" />
      {l.text}
    </span>
  );
}

export const initials = (name) => String(name || '?')
  .split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join('')
  .toUpperCase() || '?';

/* ───────────────────────────── 1. the welcome ──────────────────────────── */

/**
 * The top of the page.
 *
 * Carries four things and refuses a fifth: who you are, how ready your profile
 * is, the single most useful next action, and — only when there is one — the
 * count of things waiting. A hero that also summarised earnings and audience
 * would make the reader read the whole page twice.
 *
 * The greeting is time-of-day, from the browser's own clock. It is the one piece
 * of copy here that is not a fact about the account, and it is also the only
 * part a reader would notice being wrong, which is why it is derived rather
 * than fixed at "Welcome back".
 */
function greeting(now = new Date()) {
  const h = now.getHours();
  if (h < 5) return 'Still up';
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

export function WelcomeHero({ profile, completeness, attentionCount, verified }) {
  const reduced = usePrefersReducedMotion();
  const name = profile?.displayName?.trim();
  const first = name ? name.split(/\s+/)[0] : null;

  return (
    <motion.section
      variants={withReducedMotion(rise, reduced)}
      className="card-edge p-5 sm:p-6 relative overflow-hidden"
    >
      {/* A single soft bloom behind the text. Low enough opacity that the
          heading keeps its contrast — the reason there is one and not three. */}
      <div
        className="pointer-events-none absolute -top-24 -right-16 w-72 h-72 rounded-full opacity-[0.35]"
        style={{ background: 'radial-gradient(circle, rgba(167,139,250,.40) 0%, transparent 68%)', filter: 'blur(48px)' }}
        aria-hidden="true"
      />

      <div className="relative flex flex-col lg:flex-row lg:items-center gap-5 lg:gap-8">
        <div className="min-w-0 flex-1">
          <p className="eyebrow">{greeting()}</p>
          <h1 className="font-display font-extrabold text-ink text-xl sm:text-2xl mt-1">
            {first ? `${first}, here’s where you stand` : 'Here’s where you stand'}
          </h1>

          <p className="text-sm text-muted mt-2 leading-relaxed max-w-prose">
            {attentionCount > 0
              ? `${attentionCount} thing${attentionCount === 1 ? '' : 's'} need${attentionCount === 1 ? 's' : ''} you — they are listed first below.`
              : 'Nothing is waiting on you. Below are your live collaborations and what is open to apply for.'}
          </p>

          <div className="flex flex-wrap items-center gap-2 mt-4">
            <Link to="/campaigns" className="btn-cta text-[13px]">
              Browse open campaigns <Send className="w-4 h-4" />
            </Link>
            <Link to="/deals" className="btn-outline text-[13px]">
              My collaborations
            </Link>
            {verified && (
              <span className="pill-done">
                <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" /> Verified
              </span>
            )}
          </div>
        </div>

        {/*
          The profile meter sits in the hero rather than in a panel further down
          because it is the one number on this page the creator can move today,
          and the whole section below it is a list of how.
        */}
        {completeness && (
          <Link
            to="/profile"
            className="shrink-0 focusable rounded-xl2 p-3 -m-1 transition-colors hover:bg-white/70"
            aria-label={`Profile ${completeness.percent}% complete — open your profile`}
          >
            <ShareRing pct={completeness.percent} stroke={TOKEN.brand} size={96}>
              <div className="min-w-0">
                <p className="text-xs text-muted">Profile strength</p>
                <p className="text-sm font-semibold text-ink mt-0.5">
                  {completeness.todo.length === 0
                    ? 'Everything done'
                    : `${completeness.todo.length} left to add`}
                </p>
                <span className="text-[11px] text-brand-600 inline-flex items-center gap-0.5 mt-1">
                  Improve it <ChevRight className="w-3 h-3" />
                </span>
              </div>
            </ShareRing>
          </Link>
        )}
      </div>
    </motion.section>
  );
}

/* ──────────────────────── 2. the marketplace counts ───────────────────── */

/**
 * The four numbers.
 *
 * Deliberately counts, not money — the money has its own ochre panel, and a
 * rupee figure sitting in a row of plain counts is the fastest way to make a
 * reader stop noticing which surfaces are financial.
 */
export function CountsRow({ counts, openCampaigns }) {
  const reduced = usePrefersReducedMotion();

  const tiles = [
    {
      label: 'In progress', value: counts.active, to: '/deals',
      sub: 'Work underway', icon: Handshake,
    },
    {
      label: 'Awaiting a step', value: counts.pending, to: '/deals',
      sub: 'Invites, terms, funding', icon: Clock,
    },
    {
      label: 'Applications open', value: counts.pendingApplications, to: '/campaigns?tab=applied',
      sub: counts.shortlisted ? `${counts.shortlisted} shortlisted` : 'Awaiting a decision', icon: Send,
    },
    {
      label: 'Completed', value: counts.completed, to: '/deals',
      sub: counts.brands ? `${counts.brands} brand${counts.brands === 1 ? '' : 's'}` : 'All time', icon: ShieldCheck,
    },
  ];

  return (
    <motion.div
      variants={withReducedMotion(stagger, reduced)}
      className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4"
    >
      {tiles.map((t) => (
        <motion.div key={t.label} variants={withReducedMotion(rise, reduced)}>
          <Link to={t.to} className="card card-interactive p-4 block h-full">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-muted">{t.label}</p>
              <t.icon className="w-3.5 h-3.5 text-brand-400 shrink-0" aria-hidden="true" />
            </div>
            <p className="stat-num text-2xl sm:text-3xl mt-1">
              <CountUp value={t.value} format={(n) => String(n)} />
            </p>
            <p className="text-[11px] text-muted mt-1 truncate">{t.sub}</p>
          </Link>
        </motion.div>
      ))}

      {openCampaigns !== null && openCampaigns !== undefined && (
        <p className="col-span-2 lg:col-span-4 text-[11px] text-muted -mt-1">
          {openCampaigns === 0
            ? 'No campaigns are open to apply for right now.'
            : `${openCampaigns} campaign${openCampaigns === 1 ? '' : 's'} open to apply for right now.`}
        </p>
      )}
    </motion.div>
  );
}

/* ────────────────────────── 3. needs your attention ───────────────────── */

const SEVERITY_STYLE = {
  act: {
    ring: 'border-brand-200 bg-brand-50/50',
    dot: 'bg-brand-600',
    badge: 'pill-live',
    badgeText: 'Your move',
  },
  warn: {
    ring: 'border-money-200 bg-money-50/50',
    dot: 'bg-money-600',
    badge: 'pill-warn',
    badgeText: 'Time-sensitive',
  },
  info: {
    ring: 'border-line bg-white',
    dot: 'bg-muted/50',
    badge: 'pill-quiet',
    badgeText: 'For information',
  },
};

/**
 * The list that justifies the page.
 *
 * Ordered by severity and then by the nearest clock — see `attentionItems`,
 * which also documents why a negotiation never appears here as "waiting on you".
 * Severity is carried by a badge *and* a dot *and* the wording, never by colour
 * alone: a creator reading this on a phone in sunlight should still be able to
 * tell "your move" from "for information".
 */
/**
 * How many items are shown before the rest are counted rather than listed.
 *
 * A cap on a list of obligations is a real risk, so two things make it safe:
 * the list is sorted by severity, so what is hidden is always the least urgent
 * of what exists; and the overflow line states the number and links to the
 * page that lists all of them. Eight cards of "your move" push the whole rest
 * of the dashboard below the fold, which hides things just as effectively and
 * without saying so.
 */
const ATTENTION_LIMIT = 6;

export function NeedsAttention({ items, now }) {
  const reduced = usePrefersReducedMotion();
  const shown = items.slice(0, ATTENTION_LIMIT);
  const hidden = items.length - shown.length;

  return (
    <Panel
      title="Needs your attention"
      sub="Ordered by what costs you most if it slips."
      icon={Bell}
    >
      {!items.length ? (
        <Empty>
          Nothing is waiting on you. Invitations, revision requests and approaching
          deadlines show up here as soon as they exist.
        </Empty>
      ) : (
        <motion.ul variants={withReducedMotion(stagger, reduced)} className="space-y-2.5">
          {shown.map((it) => {
            const s = SEVERITY_STYLE[it.severity] ?? SEVERITY_STYLE.info;
            return (
              <motion.li key={it.id} variants={withReducedMotion(rise, reduced)}>
                <Link
                  to={it.href}
                  className={`block rounded-xl2 border p-3.5 focusable transition-all duration-300
                              hover:shadow-lifted hover:-translate-y-0.5 ${s.ring}`}
                >
                  <div className="flex items-start gap-3">
                    <span className={`w-1.5 h-1.5 rounded-full mt-2 shrink-0 ${s.dot}`} aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-ink">{it.heading}</span>
                        <span className={s.badge}>{s.badgeText}</span>
                      </div>
                      <p className="text-[12px] text-muted mt-1 leading-relaxed break-words">{it.detail}</p>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-2">
                        <span className="text-[12px] font-medium text-brand-600 inline-flex items-center gap-0.5">
                          {it.action} <ChevRight className="w-3.5 h-3.5" />
                        </span>
                        <Due date={it.due} now={now} />
                      </div>
                    </div>
                  </div>
                </Link>
              </motion.li>
            );
          })}
        </motion.ul>
      )}

      {hidden > 0 && (
        <p className="text-[11px] text-muted mt-3">
          {hidden} less urgent item{hidden === 1 ? '' : 's'} not shown.{' '}
          <Link to="/deals" className="text-brand-600 hover:text-brand-700 focusable rounded">
            See all your collaborations
          </Link>
          .
        </p>
      )}
    </Panel>
  );
}

/* ───────────────────────── 4. active collaborations ───────────────────── */

/**
 * The live work, with how far along each piece is.
 *
 * Two progress readings, and they answer different questions. `dealProgress` is
 * position in the lifecycle — invited, funded, submitted — and `deliverables`
 * is how much of the agreed work exists. A deal can be 70% through its lifecycle
 * with nothing submitted, and showing only one of the two hides exactly that.
 *
 * The deliverable count is shown only when the agreed terms carry structured
 * `contentItems`. Where they do not, `agreed` is `null` and the row shows the
 * lifecycle bar alone rather than "0 of 0".
 */
export function ActiveCollaborations({ rows, now }) {
  const reduced = usePrefersReducedMotion();

  return (
    <Panel
      title="Active collaborations"
      sub="Soonest deadline first. Collaborations whose deadline is not set yet come after."
      to="/deals"
      icon={Handshake}
    >
      {!rows.length ? (
        <Empty to="/campaigns" cta="Browse open campaigns">
          No live collaborations. Applying to an open campaign, or accepting a brand’s
          invitation, is what starts one.
        </Empty>
      ) : (
        <motion.ul variants={withReducedMotion(stagger, reduced)} className="space-y-3">
          {rows.slice(0, 4).map(({ deal, due, absence, progress, deliverables, stateLabel }) => (
            <motion.li key={deal._id} variants={withReducedMotion(rise, reduced)}>
              <Link
                to={`/deals/${deal._id}`}
                className="block panel p-3.5 focusable transition-all duration-300
                           hover:shadow-lifted hover:-translate-y-0.5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    {/*
                      The brand, then the work. `deal.counterparty` is resolved
                      by the server from who asked (see `listMyDeals`), so this
                      is the brand on a creator's dashboard and cannot become
                      the creator's own name — which is what `deal.title` alone
                      showed, since a brand names the deal after the creator.
                    */}
                    <p className="text-sm font-semibold text-ink truncate">
                      {deal.counterparty?.name ?? deal.title}
                    </p>
                    {deal.counterparty?.name && (
                      <p className="text-[12px] text-muted truncate mt-0.5">{deal.title}</p>
                    )}
                    <div className="flex flex-wrap items-center gap-2 mt-1.5">
                      <StatusPill status={deal.state} label={stateLabel} />
                      <span className="text-[12px] font-semibold">
                        <Money amount={deal.terms?.amount} />
                      </span>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    {due ? <Due date={due} now={now} /> : (
                      <span className="text-[11px] text-muted">
                        {absence?.kind === 'relative'
                          ? `${absence.days} days once it starts`
                          : 'No deadline set'}
                      </span>
                    )}
                  </div>
                </div>

                {/*
                  ── Why the stage bar only appears once work has begun ──────

                  `dealProgress` puts an invitation at step 0 of 7, which is
                  0% — and a labelled progress bar drawn at zero width is
                  indistinguishable from one that failed to render. It is also
                  telling the reader nothing the "Invited" pill beside it has
                  not already told them, more confusingly.

                  Before work starts, the state IS the whole story, so the pill
                  carries it alone. From `in_progress` onward the bar answers a
                  question the pill cannot: how much of the path is behind you.

                  The grid drops to one column when only one bar is present —
                  a lone half-width bar with a gap beside it reads as a second
                  bar that failed to load.
                */}
                {(() => {
                  const started = !['invitation', 'negotiation', 'accepted', 'escrow_pending']
                    .includes(deal.state);
                  const showStage = started && progress.pct !== null && !progress.ended;
                  const showWork = Boolean(deliverables.agreed);
                  if (!showStage && !showWork) return null;

                  return (
                    <div className={`mt-3 grid gap-2.5 ${showStage && showWork ? 'sm:grid-cols-2' : ''}`}>
                      {showStage && <Progress value={progress.pct} label="Stage" />}
                      {showWork && (
                        <Progress
                          value={deliverables.approved}
                          max={deliverables.agreed}
                          tone="done"
                          label={`Approved ${deliverables.approved} of ${deliverables.agreed}`}
                        />
                      )}
                    </div>
                  );
                })()}
              </Link>
            </motion.li>
          ))}
        </motion.ul>
      )}

      {rows.length > 4 && (
        <p className="text-[11px] text-muted mt-3">
          {rows.length - 4} more on the collaborations page.
        </p>
      )}
    </Panel>
  );
}

/* ──────────────────────────── 5. opportunities ────────────────────────── */

/**
 * Campaigns open to apply for.
 *
 * Titled "Open to apply for" and not "Recommended for you", because nothing in
 * this product ranks campaigns against a creator. There is no scoring code, no
 * match model and no Policy V2 rule defining fit — so a "Recommended" heading
 * would be a claim the data cannot support, and a creator who applied to five
 * "recommended" campaigns and heard nothing would have been misled by the
 * heading rather than by their applications.
 *
 * What the page can honestly say is whether a campaign falls in a category the
 * creator listed, so the ones that do carry a chip saying exactly that. It
 * changes no ordering.
 */
export function Opportunities({ rows, total }) {
  const reduced = usePrefersReducedMotion();

  return (
    <Panel
      title="Open to apply for"
      sub="Newest first. Nothing here is ranked or personalised — Marqueiver does not score campaigns against creators."
      to="/campaigns"
      toLabel={total ? `All ${total}` : 'All campaigns'}
      icon={Sparkle}
    >
      {!rows.length ? (
        <Empty to="/campaigns" cta="Open the campaign list">
          No campaigns are open right now, or you have already applied to the ones
          that are. New briefs appear here as brands publish them.
        </Empty>
      ) : (
        /*
          `CampaignCard` from the browse grid, unchanged apart from the optional
          note chip. A second, smaller campaign card written for this panel would
          be a second place that decides how a budget of zero is rendered and how
          an application window that has closed reads — and the copy nobody was
          looking at is the one that would start lying.
        */
        <motion.div
          variants={withReducedMotion(stagger, reduced)}
          className="grid gap-3 sm:grid-cols-2"
        >
          {rows.map(({ campaign, inMyCategories }) => (
            <CampaignCard
              key={campaign._id}
              campaign={campaign}
              compact
              note={inMyCategories ? 'In your categories' : undefined}
            />
          ))}
        </motion.div>
      )}
    </Panel>
  );
}

/* ─────────────────────── 6. campaign performance ──────────────────────── */

/**
 * Three rates and a shape — the whole-record view, compressed.
 *
 * The same three functions the Campaign Analytics page uses, imported rather
 * than re-derived, so the dashboard cannot disagree with the page a creator
 * opens to check it. Each reads "Not yet measurable" when there is nothing to
 * divide by, which is a different statement from 0%.
 */
export function PerformanceSnapshot({ rates, dealSeries, seriesUnknown }) {

  return (
    <Panel
      title="Your record"
      sub="Across every collaboration, not just this month."
      to="/analytics"
      toLabel="Full analytics"
      icon={ShieldCheck}
    >
      <dl className="grid grid-cols-3 gap-x-4 gap-y-2">
        {rates.map((r) => (
          <div key={r.label} className="min-w-0">
            <dt className="text-[11px] text-muted leading-tight">{r.label}</dt>
            <dd className="stat-num text-xl mt-0.5">
              {r.value === null
                ? <span className="text-muted text-[12px] font-medium">Not yet measurable</span>
                : <><CountUp value={Math.round(r.value)} format={(n) => String(n)} />%</>}
            </dd>
          </div>
        ))}
      </dl>

      <MiniSeries
        caption="Collaborations started, last 6 months"
        series={dealSeries}
        stroke={TOKEN.brand}
        unknown={seriesUnknown}
        emptyText="No collaborations started in the last six months."
      />
    </Panel>
  );
}

/**
 * A six-month shape, or an honest reason there is none.
 *
 * Three states, not two, and the third is the one that is easy to miss: the
 * series arrives as six zeroes both when nothing happened and when the request
 * that would have filled it failed. Rendering both as "nothing released in the
 * last six months" tells a creator who earned money that they earned none,
 * which is the kind of wrong that gets a support ticket.
 *
 * The month labels belong to the chart, so they are drawn with it. A bare row
 * of month names under a sentence explaining there is no chart is furniture
 * from a chart that is not there.
 */
function MiniSeries({ caption, series, stroke, unknown, emptyText }) {
  const drawable = !unknown && hasSignal(series);

  return (
    <div className="mt-4">
      <p className="text-[11px] text-muted">{caption}</p>

      {unknown ? (
        <p className="text-[12px] text-muted mt-1.5 leading-relaxed">
          Could not be loaded just now — this is not a figure of zero.
        </p>
      ) : !drawable ? (
        <p className="text-[12px] text-muted mt-1.5">{emptyText}</p>
      ) : (
        <>
          {/*
            `id` must be usable inside an SVG `url(#…)` reference — it is what
            names the fill gradient. Passing the caption here, which is how this
            was first written, produced `url(#mini-r1-Released, last 6 months)`;
            the browser cannot resolve that, falls back to the default fill, and
            both sparklines rendered as solid black rectangles. A literal token
            is the fix at this end; `MultiMiniArea` now also slugs whatever it
            is given, so the next caller cannot repeat it.
          */}
          <MultiMiniArea
            series={[{ id: 'series', stroke, values: series.map((p) => p.value) }]}
            height={48}
            className="mt-1.5"
          />
          <div className="flex justify-between mt-1">
            {series.map((p) => (
              <span key={`${p.year}-${p.month}`} className="text-[10px] text-muted">{p.label}</span>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/* ────────────────────────────── 7. earnings ───────────────────────────── */

/**
 * Money, in ochre, as everywhere else.
 *
 * Three real figures and a six-month shape:
 *
 *   `totalEarned`    successful escrow releases to this creator, all time
 *   `pendingPayout`  what is sitting in escrow on live collaborations
 *   `balance`        the withdrawable wallet balance
 *
 * There is deliberately no "payout in transit" figure. `withdraw` debits the
 * wallet balance before the transfer is confirmed and `Payout` has no
 * creator-facing route, so money that has left the balance and not yet landed is
 * in no field this page can read. Inventing a line for it would mean subtracting
 * two numbers that do not describe the same moment.
 */
export function EarningsSnapshot({ earnings, wallet, series, seriesUnknown }) {
  return (
    <Panel
      title="Earnings"
      sub="Released escrow, all time."
      to="/earnings"
      toLabel="Wallet"
      icon={Wallet}
      tone="panel-money"
    >
      {/*
        Ochre, via `AnimatedNumber` rather than `<Money>`.

        `.money` sets `text-ink`, because across this product a rupee figure is
        marked as money by the ochre *surface* it sits on, not by ochre text —
        `text-money-700` on a wrapper around `<Money>` is simply overridden and
        renders ink. The Earnings page makes the same distinction: its headline
        escrow figure is ochre and its inline figures are ink. This is that
        page's headline, so it matches it.
      */}
      <p className="font-display font-extrabold text-3xl text-money-700 tnum">
        {typeof earnings?.totalEarned === 'number'
          ? <AnimatedNumber value={earnings.totalEarned} format={rupee} />
          : '—'}
      </p>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 mt-4">
        <div>
          <dt className="text-[11px] text-muted">Held in escrow</dt>
          <dd className="text-sm font-semibold mt-0.5">
            {typeof earnings?.pendingPayout === 'number'
              ? <Money amount={earnings.pendingPayout} />
              : <span className="text-muted font-medium">—</span>}
          </dd>
          <p className="text-[10px] text-muted mt-0.5">Releases when work is approved</p>
        </div>
        <div>
          <dt className="text-[11px] text-muted">Wallet balance</dt>
          <dd className="text-sm font-semibold mt-0.5">
            {typeof wallet?.balance === 'number'
              ? <Money amount={wallet.balance} />
              : <span className="text-muted font-medium">—</span>}
          </dd>
          <p className="text-[10px] text-muted mt-0.5">Available to withdraw</p>
        </div>
      </dl>

      <MiniSeries
        caption="Released, last 6 months"
        series={series}
        stroke={TOKEN.money}
        unknown={seriesUnknown}
        emptyText="Nothing released in the last six months."
      />
    </Panel>
  );
}

/* ─────────────────────────── 8. social snapshot ───────────────────────── */

/**
 * Connected accounts and their follower counts.
 *
 * The `dataSource` distinction is the section's reason for existing in this
 * form. An account added by typing a handle during onboarding carries
 * pseudo-stats generated from that handle, and printing it next to an OAuth
 * account's real Graph figure — as one undifferentiated list of followers —
 * would hand a creator a number to quote to a brand that nobody measured.
 * Self-reported rows say so, and the audience total counts only the verified
 * ones.
 *
 * No engagement figure appears here, and that is not an omission: nothing in
 * this codebase computes engagement rate. See `socialSnapshot`.
 */
export function SocialSnapshot({ snapshot, loading, error }) {
  if (loading) {
    return (
      <Panel title="Your audience" icon={Users}>
        <div className="space-y-2.5" aria-busy="true">
          {[0, 1].map((i) => <div key={i} className="skeleton rounded-xl2 h-[52px]" />)}
        </div>
      </Panel>
    );
  }

  if (error) {
    return (
      <Panel title="Your audience" to="/analytics" toLabel="Analytics" icon={Users}>
        <p className="text-[12px] text-muted leading-relaxed">
          Your audience figures could not be loaded just now. The rest of this page is unaffected —
          the Analytics page will show them once the request succeeds.
        </p>
      </Panel>
    );
  }

  const { rows, verifiedAudience, selfReportedCount } = snapshot;

  return (
    <Panel
      title="Your audience"
      sub={verifiedAudience !== null
        ? `${compact(verifiedAudience)} across your connected accounts.`
        : undefined}
      to="/analytics"
      toLabel="Analytics"
      icon={Users}
    >
      {!rows.length ? (
        <Empty to="/profile?section=social" cta="Connect an account">
          No social accounts yet. Brands search on connected audience data, so a profile
          without one does not appear in discovery.
        </Empty>
      ) : (
        <>
          <ul className="space-y-2">
            {rows.map((r) => (
              <li key={r.platform} className="flex items-center gap-3">
                {PLATFORM_THEME[r.platform]
                  ? <PlatformAvatar theme={PLATFORM_THEME[r.platform]} size="w-9 h-9" mark="w-4.5 h-4.5" />
                  : <span className="w-9 h-9 rounded-xl2 bg-bg border border-line shrink-0" />}

                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-medium text-ink">{r.label}</p>
                  <p className="text-[11px] text-muted">
                    {r.verified ? 'Connected' : 'Self-reported handle'}
                  </p>
                </div>

                <div className="text-right shrink-0">
                  <p className="stat-num text-base">{compact(r.followers)}</p>
                  <p className="text-[10px] text-muted">followers</p>
                </div>
              </li>
            ))}
          </ul>

          {selfReportedCount > 0 && (
            <p className="text-[11px] text-muted mt-3 leading-relaxed">
              {selfReportedCount === rows.length
                ? 'These figures were entered, not measured. Connect the account to show verified numbers to brands.'
                : `${selfReportedCount} of these accounts is self-reported and is not counted in the total above.`}
            </p>
          )}
        </>
      )}
    </Panel>
  );
}

/* ─────────────────────────────── 9. messages ──────────────────────────── */

/**
 * The newest conversations.
 *
 * `GET /api/messages/threads` returns the counterparty's name and no avatar, so
 * these are monograms. A stock face here would be a picture of somebody who is
 * not the person the creator is talking to.
 */
export function MessagesPanel({ threads }) {
  const reduced = usePrefersReducedMotion();
  const unread = threads.reduce((s, t) => s + (t.unreadCount ?? 0), 0);

  return (
    <Panel
      title="Messages"
      sub={unread ? `${unread} unread.` : 'Newest first.'}
      to="/messages"
      icon={Mail}
    >
      {!threads.length ? (
        <Empty>
          Conversations open once a collaboration reaches the stage where messaging is
          unlocked. Nothing to read yet.
        </Empty>
      ) : (
        <motion.ul variants={withReducedMotion(stagger, reduced)} className="space-y-1">
          {threads.slice(0, 4).map((t) => (
            <motion.li key={t.dealId} variants={withReducedMotion(rise, reduced)}>
              <Link
                to={`/messages?deal=${t.dealId}`}
                className="flex items-start gap-3 p-2.5 -mx-1 rounded-lg hover:bg-bg transition-colors focusable"
              >
                <span
                  className="w-9 h-9 rounded-full wash text-brand-600 grid place-items-center
                             shrink-0 text-[11px] font-bold"
                  aria-hidden="true"
                >
                  {initials(t.counterpartName)}
                </span>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-[13px] font-medium text-ink truncate">
                      {t.counterpartName}
                    </span>
                    {t.unreadCount > 0 && (
                      <span className="pill-live !px-1.5 !py-0 text-[10px] tnum">{t.unreadCount}</span>
                    )}
                  </div>
                  <p className="text-[11px] text-muted truncate mt-0.5">
                    {t.lastMessage ?? (t.messagingUnlocked ? 'No messages yet' : 'Messaging not unlocked yet')}
                  </p>
                </div>

                {t.lastMessageAt && (
                  <span className="text-[10px] text-muted shrink-0 tnum mt-0.5">
                    {timeAgo(t.lastMessageAt)}
                  </span>
                )}
              </Link>
            </motion.li>
          ))}
        </motion.ul>
      )}
    </Panel>
  );
}

/* ──────────────────────────── 10. recent updates ──────────────────────── */

/**
 * The newest notifications.
 *
 * Titled "Recent updates" rather than "Recent activity", because that is what
 * these records are. There is no cross-deal activity feed in this product —
 * `activityFor(dealId)` is per-collaboration — and calling a notification list
 * an activity feed would promise a completeness it does not have: anything that
 * happened without emitting a notification is simply not in it.
 */
export function RecentUpdates({ items }) {
  const reduced = usePrefersReducedMotion();

  return (
    <Panel
      title="Recent updates"
      sub="The notifications behind the states above."
      to="/notifications"
      icon={Bell}
    >
      {!items.length ? (
        <Empty>
          No updates yet. Deal changes, messages and reviews are recorded here as they happen.
        </Empty>
      ) : (
        <motion.ul variants={withReducedMotion(stagger, reduced)} className="space-y-0.5">
          {items.slice(0, 5).map((n) => {
            const Icon = notificationIcon(n.type);
            const money = isMoneyNotification(n.type);
            const href = notificationHref(n);

            const body = (
              <>
                <span
                  className={`w-7 h-7 rounded-full grid place-items-center shrink-0 mt-0.5 ${
                    money ? 'bg-money-50 text-money-700' : 'wash text-brand-600'}`}
                  aria-hidden="true"
                >
                  <Icon className="w-3.5 h-3.5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-medium text-ink truncate">{n.title}</span>
                  {n.body && (
                    <span className="block text-[11px] text-muted line-clamp-2 leading-snug mt-0.5">
                      {n.body}
                    </span>
                  )}
                </span>
                <span className="shrink-0 flex flex-col items-end gap-1 mt-0.5">
                  <span className="text-[10px] text-muted tnum">{timeAgo(n.createdAt)}</span>
                  {!n.read && <span className="w-1.5 h-1.5 rounded-full bg-brand-500" aria-label="Unread" role="img" />}
                </span>
              </>
            );

            const cls = 'flex items-start gap-2.5 p-2 -mx-1 rounded-lg transition-colors';

            return (
              <motion.li key={n._id} variants={withReducedMotion(rise, reduced)}>
                {href
                  ? <Link to={href} className={`${cls} hover:bg-bg focusable`}>{body}</Link>
                  : <span className={cls}>{body}</span>}
              </motion.li>
            );
          })}
        </motion.ul>
      )}
    </Panel>
  );
}

/* ─────────────────────────── 11. profile health ───────────────────────── */

/**
 * What is still missing, and why each one matters.
 *
 * The same `profileCompleteness` the profile sidebar uses — one definition, so
 * the percentage in the hero and the checklist here cannot disagree. Each row
 * deep-links to the profile section that fixes it, and carries the reason
 * rather than just the instruction: "Add at least one rate" is an errand,
 * "brands filter by budget and you are excluded from that filter" is a reason.
 */
export function ProfileHealth({ completeness }) {
  const reduced = usePrefersReducedMotion();

  if (!completeness) return null;
  const { percent, todo, done } = completeness;

  return (
    <Panel
      title="Profile health"
      sub={`${done.length} of ${done.length + todo.length} done.`}
      to="/profile"
      toLabel="Edit profile"
      icon={ShieldCheck}
    >
      <Progress value={percent} label="Complete" />

      {!todo.length ? (
        <p className="text-[12px] text-muted mt-4 leading-relaxed">
          Everything we check for is filled in. Keeping your rates and connected accounts
          current is what keeps you in brand searches.
        </p>
      ) : (
        <motion.ul variants={withReducedMotion(stagger, reduced)} className="mt-4 space-y-2">
          {todo.slice(0, 4).map((c) => (
            <motion.li key={c.id} variants={withReducedMotion(rise, reduced)}>
              <Link
                to={`/profile?section=${c.section}`}
                className="block p-2.5 -mx-1 rounded-lg hover:bg-bg transition-colors focusable"
              >
                <div className="flex items-start gap-2">
                  <span className="w-4 h-4 rounded-full border border-brand-200 shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="text-[13px] font-medium text-ink">{c.label}</p>
                    <p className="text-[11px] text-muted leading-relaxed mt-0.5">{c.why}</p>
                  </div>
                </div>
              </Link>
            </motion.li>
          ))}
        </motion.ul>
      )}

      {todo.length > 4 && (
        <p className="text-[11px] text-muted mt-2">
          {todo.length - 4} more on your profile.
        </p>
      )}
    </Panel>
  );
}