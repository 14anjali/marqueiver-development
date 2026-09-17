import { LIFECYCLE } from '../../pages/public/content';
import { ShieldCheck, Send } from '../icons';

/**
 * Scope §4 — the campaign/deal flow, visually explained.
 *
 * This is the page's signature element, so the rest of the site stays quiet
 * around it. Numbering is used here because the content genuinely is a
 * sequence; the same treatment is deliberately not repeated elsewhere.
 *
 * Two columns of information beyond the prose carry real product rules: which
 * side acts at each stage, and whether campaign chat is open — the second one
 * is the platform behaviour people are most likely to be surprised by, so it
 * is stated in the diagram rather than buried in the FAQ.
 */
/**
 * The two stages where money actually moves are marked in ochre.
 *
 * This read `s.state === 'escrow_funded' || s.n === 9` once — `escrow_funded` is
 * not a state the backend has, so that half never matched and the fallback on
 * `n === 9` coloured whichever row happened to be ninth. Keying it on real state
 * names fixed that but introduced a quieter error: Payout and Review are *both*
 * `completed`, so Review was marked as a stage where money moves. It carries its
 * own `money` flag in `content.js` now, which is the only place that can state it
 * unambiguously.
 */
export default function LifecycleTrack({ heading = true }) {
  return (
    <section className="liquid-stage liquid-stage--ink text-white">
      <div className="container-wide relative z-10 py-20 md:py-28">
        {heading && (
          <div className="max-w-2xl mb-12">
            {/* Same words as the home page's flow section. This component renders
                the same ten stages on /for-creators, /for-brands and
                /how-it-works, so a second framing here is two descriptions of one
                thing — and the one nobody edits is the one that goes stale. */}
            <p className="eyebrow !text-brand-300">The Marqueiver flow</p>
            <h2 className="display-section !text-white mt-3">
              From &ldquo;Let&rsquo;s collaborate&rdquo; to &ldquo;It&rsquo;s done.&rdquo;
            </h2>
            <p className="text-white/70 mt-5 leading-relaxed max-w-prose">
              A simple, structured way for brands and creators to discover, collaborate, and
              complete campaigns without the usual chaos. From discovery to payout, every campaign
              stays organised, transparent and on record.
            </p>
          </div>
        )}

        <ol className="relative border-l border-white/15 ml-3 md:ml-4">
          {LIFECYCLE.map((s) => (
            <li key={s.n} className="relative pl-8 md:pl-12 pb-10 last:pb-0">
              <span
                className={`absolute -left-[13px] top-0.5 w-6 h-6 rounded-full text-[11px] font-bold flex items-center justify-center ring-4 ring-ink tnum ${
                  s.money ? 'bg-money-500 text-ink' : 'bg-brand-600 text-white'
                }`}
                aria-hidden="true"
              >
                {s.n}
              </span>

              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h3 className="font-display font-bold text-lg">{s.stage}</h3>
                <span className="text-xs text-white/50">{s.actor === 'Both' ? 'Both parties' : s.actor}</span>
                {s.chat ? (
                  <span className="inline-flex items-center gap-1 text-xs text-avail-fg bg-avail-bg rounded-full px-2 py-0.5 font-medium">
                    <Send className="w-3 h-3" /> Chat open
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs text-white/60 bg-white/10 rounded-full px-2 py-0.5 font-medium">
                    <ShieldCheck className="w-3 h-3" /> Offers only
                  </span>
                )}
              </div>

              <p className="text-white/70 text-sm mt-2 max-w-prose leading-relaxed">{s.body}</p>
            </li>
          ))}
        </ol>

        <p className="text-white/50 text-sm mt-12 max-w-prose leading-relaxed">
          Free-text messaging opens once the collaboration is funded and the campaign goes active —
          not while a payment is still pending. Everything before that stays in structured offers, so the terms
          both sides agreed to are always on the record.
        </p>
      </div>
    </section>
  );
}