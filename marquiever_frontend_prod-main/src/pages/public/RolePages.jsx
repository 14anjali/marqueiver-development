import { Link } from 'react-router-dom';
import { PublicLayout } from '../../components/public/PublicChrome';
import FeatureGrid from '../../components/public/FeatureGrid';
import FaqList from '../../components/public/FaqList';
import AudienceFlows from '../../components/public/AudienceFlows';
import CreatorSections from '../../components/public/CreatorSections';
import ClosingCta from '../../components/public/ClosingCta';
// import MoneyExplainer from '../../components/public/MoneyExplainer';
import { useAuth } from '../../lib/auth';
import * as Icons from '../../components/icons';
import BrandSections from '../../components/public/BrandSections';
import CreatorMarquee from '../../components/public/CreatorMarquee';
import JourneyPreview from '../../components/public/JourneyPreview';
import { motion, useReducedMotion, EASE } from '../../components/public/motion';

/**
 * The four dedicated public pages behind the nav (scope §4).
 *
 * ── What was wrong ──────────────────────────────────────────────────────────
 *
 * These pages were written against the *previous* public design vocabulary —
 * `container-page`, `h-display`, `section`, `btn-cta` — while the home page and
 * the site chrome were rebuilt on the liquid one. So the nav, which is shared,
 * rendered the new glass bar over a page from the old system: different
 * gutters, a different heading scale, a different button. Clicking "For
 * creators" from the home page looked like leaving the product.
 *
 * Three real content faults went with it:
 *
 *  1. `HowItWorksPage` claimed "ten stages" as literal copy while `LIFECYCLE`
 *     held ten and the home page claimed nine. The number is now counted.
 *  2. A signed-in visitor was still offered "Join as a creator" and "Already
 *     have an account? Log in". The nav had been fixed to say "Go to
 *     dashboard"; the page body had not, so the two disagreed on the same
 *     screen. The head now reads the session.
 *  3. Neither role page answered the question each audience actually arrives
 *     with — what a creator takes home, and whether a brand pays a fee on top.
 *     `MoneyExplainer` answers it with the live rate rather than a sentence.
 *
 * The steps still come from `content.js`, so the claims here and on the home
 * page remain one copy.
 */

/* ──────────────────────────────── page head ────────────────────────────────── */

function PageHead({ title, lede, primary, primaryLabel, badge, aside, foot }) {
  const reduce = useReducedMotion();
  const { isAuthed } = useAuth();

  return (
    <section className="liquid-stage pt-10 pb-20 md:pt-16 md:pb-24 -mt-[4.5rem]">
      {/* One light field only. The home page carries two; a secondary page that
          matches it exactly competes with it. */}
      <div
        className="pointer-events-none absolute -top-40 -left-32 w-[42rem] h-[42rem] rounded-full
                   opacity-[0.45] animate-liquid"
        style={{
          background: 'radial-gradient(circle, rgba(167,139,250,.42) 0%, transparent 65%)',
          filter: 'blur(64px)',
        }}
      />

      {/*
        `aside` and `foot` are additive and defaulted, so the three pages that
        pass neither render exactly what they rendered before. They exist for
        /for-brands, whose reference puts a wall of creators beside the
        headline — a layout the other heads have nothing to put in.
      */}
      <div className="container-wide relative z-10 pt-[2rem]">
        <div className={aside ? 'grid lg:grid-cols-12 gap-10 lg:gap-12 items-center' : ''}>
        <div className={aside ? 'lg:col-span-7' : ''}>
        {/* {badge && (
          <motion.span
            className="liquid-chip inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-medium text-ink-soft"
            initial={reduce ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, ease: EASE }}
          >
            {badge}
          </motion.span>
        )} */}

        <motion.h1
          className="display-hero text-ink mt-6 max-w-4xl"
          initial={reduce ? false : { opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.65, ease: EASE, delay: 0.05 }}
        >
          {title}
        </motion.h1>

        <motion.p
          className="text-lg text-ink-soft mt-6 max-w-2xl leading-relaxed"
          initial={reduce ? false : { opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, ease: EASE, delay: 0.14 }}
        >
          {lede}
        </motion.p>

        {primary && (
          <motion.div
            className="flex flex-col sm:flex-row sm:items-center gap-3 mt-9"
            initial={reduce ? false : { opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, ease: EASE, delay: 0.22 }}
          >
            {isAuthed ? (
              // Already signed in — the sign-up call to action is noise, and
              // "already have an account?" is worse than noise.
              <Link to="/dashboard" className="btn-liquid">
                Go to your dashboard
                <Icons.ChevRight className="w-4 h-4" />
              </Link>
            ) : (
              <>
                <Link to={primary} className="btn-liquid">
                  {primaryLabel}
                  <Icons.ChevRight className="w-4 h-4" />
                </Link>
                <Link
                  to="/login"
                  className="link-slide text-sm font-semibold text-brand-700 inline-flex items-center gap-1"
                >
                  Already have an account? Log in
                </Link>
              </>
            )}
          </motion.div>
        )}

        {foot && (
          <motion.div
            initial={reduce ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.5, ease: EASE, delay: 0.32 }}
          >
            {foot}
          </motion.div>
        )}
        </div>

        {aside && (
          <motion.div
            className="lg:col-span-5"
            initial={reduce ? false : { opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.75, ease: EASE, delay: 0.18 }}
          >
            {aside}
          </motion.div>
        )}
        </div>
      </div>
    </section>
  );
}

/* ──────────────────────────────── the pages ────────────────────────────────── */

export function ForCreatorsPage() {
  return (
    <PublicLayout>
      <PageHead
        badge="For creators"
        title="You create. We help the right brands find you."
        lede="Turn your content into brand opportunities. Create your profile, connect your Instagram, and let Marqueiver help brands discover what makes you unique."
        primary="/signup?role=creator"
        primaryLabel="Join as a creator"
      />

      {/*
        How it starts → secure payments → your Instagram stays yours. Three
        sections, one argument, and they replace the generic numbered step grid
        that used to sit here: six platform steps that also appear on the home
        page and on /how-it-works, which is not what someone landing here is
        asking.

        `LifecycleTrack` came out with it. The secure-payments section is the
        creator's telling of the same record in four beats; a page carrying the
        four-step setup, the ten-stage track *and* the four-beat payment flow is
        three sequences deep before the FAQ, and a reader has no way to tell
        which one they are meant to follow. The ten-stage track is no longer
        anywhere on the site — /how-it-works now tells each side's journey
        instead of the shared list.
      */}
      <CreatorSections />

      {/* Kept — it answers "what do I actually take home" with the live rate. */}
      {/* <MoneyExplainer side="creator" /> */}

      <FaqList limit={4} />

      {/*
        The brief's reference for this section is a light rounded container with
        the call to action centred and creator portraits floating around it, so
        this one asks `ClosingCta` for that composition. Copy is unchanged.
      */}
      <ClosingCta
        faces
        title="Ready to get discovered?"
        body="Your next brand collaboration starts with being seen by the right people."
        actions={[{ to: '/signup?role=creator', label: 'Join as a creator', tone: 'solid' }]}
        note="Free to join. Built for creators."
      />
    </PublicLayout>
  );
}

export function ForBrandsPage() {
  return (
    <PublicLayout>
      {/*
        The brief's reference for this hero is an oversized headline beside a
        staggered wall of creators, over a trust strip. Two of those three are
        here.

        The third is not, deliberately. The reference's strip is a row of
        client logos — Sephora, Unilever, Nordstrom — and Marqueiver has no
        clients to name. A row of borrowed marks is the one kind of social
        proof that cannot be quietly corrected once it is live. What the strip
        says instead is true today and is the thing a brand actually wants
        confirmed at this point on the page: the audience figures come from
        accounts connected through these platforms' own APIs.
      */}
      <PageHead
        badge="For brands"
        title="Find the creators your brand actually needs."
        lede="Discover creators by niche, audience, location, language, and more—then find the ones that truly fit your campaign."
        primary="/signup?role=brand"
        primaryLabel="Join as a brand"
        aside={<CreatorMarquee />}
        foot={(
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3 mt-10 pt-6 border-t border-line">
            <span className="text-[11px] font-semibold tracking-[0.16em] uppercase text-muted">
              Audience data from
            </span>
            <span className="flex items-center gap-4">
              {['instagram', 'youtube', 'facebook'].map((name) => (
                <Icons.Platform key={name} name={name} className="w-6 h-6" />
              ))}
            </span>
            <span className="text-[13px] text-muted">
              Connected accounts, not self-reported numbers.
            </span>
          </div>
        )}
      />

      {/*
        Discovery → what you can see before you reach out → running the
        campaign. Three sections written for this page only, and they replace
        the `BRAND_STEPS` grid that used to sit here: that list is the six-step
        platform summary the home page and /how-it-works already show, which is
        not what someone landing on /for-brands is asking. `BRAND_STEPS` itself
        stays — `AudienceFlows` still tells it — so this is a page change, not
        a content change.

        With both role pages now on their own sections, the local `StepList`
        and `StepCard` had no callers left and came out with it rather than
        being kept as a component nobody renders.
      */}
      <BrandSections />

      {/* Kept — it answers "is there a fee on top" with the live rate. */}
      {/* <MoneyExplainer side="brand" /> */}

      <FaqList limit={4} />

      <ClosingCta
        title="Stop searching. Start finding the right fit."
        body="Discover creators who make sense for your brand — not just creators who make numbers."
        actions={[{ to: '/signup?role=brand', label: 'Start hiring creators', tone: 'solid' }]}
        note="Free to browse. Built for brands."
      />
    </PublicLayout>
  );
}

export function HowItWorksPage() {
  return (
    <PublicLayout>
      {/*
        It used to open "Every Marqueiver campaign moves through the same ten
        stages… and the platform will not let it skip". Counting the stages at
        someone before they know what a stage is leads with the least useful
        fact on the page.
      */}
      {/*
        The head's claim is that every campaign moves through one structured
        journey. `JourneyPreview` shows that journey running while the sentence
        is being read — and it reads every field from `LIFECYCLE`, so it cannot
        say something the rest of the site does not.

        No call to action here on purpose: this page's job is the explanation,
        and each journey below ends with the button for the side it belongs to.
        What the head owes the reader is a way down, which is what `foot` is.
      */}
      <PageHead
        badge="The Marqueiver flow"
        title="Every collaboration follows a clear, structured journey."
        lede="From discovery to payout, every campaign stays organised, transparent and on record."
        aside={<JourneyPreview />}
        foot={(
          <a
            href="#journeys"
            className="link-slide text-sm font-semibold text-brand-700 inline-flex items-center gap-1 mt-8"
          >
            See your side of it
            <Icons.ChevDown className="w-4 h-4" />
          </a>
        )}
      />
      {/*
        The two journeys are now this page's body.

        `ProcessTimeline` — the pinned ten-stage wave — used to sit above them,
        and `LifecycleTrack` told the same ten stages as a static list before
        that. Both are gone. One journey told three times is two tellings too
        many, and the one nobody edits is the one that goes stale; what a
        visitor actually asks here is "what happens on my side", which is what
        these two answer.
      */}
      <div id="journeys" className="scroll-mt-24">
      <AudienceFlows
        ground="white"
        title="Pick your side of the collaboration"
        lede="Every collaboration is one shared record. What each side actually does at each point is not — so here is each journey on its own."
      />
      </div>
      <FeatureGrid />
      <ClosingCta />
    </PublicLayout>
  );
}

export function FaqPage() {
  return (
    <PublicLayout>
      <PageHead
        badge="Answers"
        title="Frequently asked questions."
        lede="Everything you need to know about discovering, collaborating and growing with Marqueiver."
      />
      <FaqList />
      <ClosingCta />
    </PublicLayout>
  );
}