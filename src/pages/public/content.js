/**
 * Content model for the public Marqueiver website (scope §3, §4).
 *
 * Kept as data in one file rather than inline JSX across four pages so the
 * marketing copy and the product's real rules stay in sync — the lifecycle
 * stages below mirror `server/src/modules/deals/dealStateMachine.js` and the
 * messaging lock mirrors `modules/messaging/messaging.policy.js`. If a rule
 * changes in the backend, this file is the one place the website has to follow.
 */

/**
 * Small numbers spelled out, for prose that has to agree with a list length.
 *
 * The home page said "nine stages" and the how-it-works page said "ten" while
 * `LIFECYCLE` below held ten — three places holding the same fact, two of them
 * wrong. Every such sentence now reads its number from the array.
 */
const NUMBER_WORDS = [
  'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight',
  'nine', 'ten', 'eleven', 'twelve',
];

export const numberWord = (n) => NUMBER_WORDS[n] ?? String(n);

/**
 * Scope §4 — "Campaign/Deal Flow: visually explain Discover → Invite/Request →
 * Negotiate → Agree → Escrow → Campaign Active → Deliver → Approve/Revision →
 * Payout/Completion → Review."
 *
 * `state` maps each public stage onto the real deal state so the diagram is not
 * a marketing fiction. Three of these names used to be invented — `invited`,
 * `negotiating` and `escrow_funded` are not states the backend has, so the file
 * asserted a fidelity it did not have and anything keying on a state name
 * silently never matched. Every value below now appears in the `status` enum on
 * `models/Deal.js`. `chat` records whether free-text messaging is open at
 * that stage — this is a real enforced rule, and it is one of the more
 * surprising things about the product, so the public site explains it up front.
 */
export const LIFECYCLE = [
  {
    n: 1,
    stage: 'Discover',
    state: null,
    actor: 'Brand',
    chat: false,
    body: 'Find creators by category, audience, location, language, budget and more.',
  },
  {
    n: 2,
    stage: 'Invite',
    state: 'invitation',
    actor: 'Brand',
    chat: false,
    body: 'Send a campaign brief and collaboration request to selected creators.',
  },
  {
    n: 3,
    stage: 'Negotiate',
    state: 'negotiation',
    actor: 'Both',
    chat: false,
    body: 'Discuss deliverables, timelines and budget before confirming the collaboration.',
  },
  {
    n: 4,
    stage: 'Agree',
    state: 'accepted',
    actor: 'Creator',
    chat: false,
    body: 'Both sides confirm the final campaign terms before work begins.',
  },
  {
    n: 5,
    stage: 'Fund collaboration',
    state: 'escrow_pending',
    actor: 'Brand',
    money: true,
    // Messaging is NOT open here. `messaging.policy.js` allows chat only from
    // `in_progress` onward — while a deal is awaiting payment the parties are
    // still limited to structured offers. This said `true`, which advertised a
    // rule the product does not implement.
    chat: false,
    body: 'The agreed campaign payment is secured before the collaboration begins.',
  },
  {
    n: 6,
    stage: 'Campaign active',
    state: 'in_progress',
    actor: 'Creator',
    chat: true,
    body: 'Work begins and both sides stay connected through the campaign.',
  },
  {
    n: 7,
    stage: 'Deliver',
    state: 'submitted',
    actor: 'Creator',
    chat: true,
    body: 'Submit the agreed campaign deliverables for review.',
  },
  {
    n: 8,
    stage: 'Approve or revise',
    state: 'revision',
    actor: 'Brand',
    chat: true,
    body: 'The brand approves the work or sends it back with revision notes. A returned campaign goes back to the creator with the original terms intact.',
  },
  {
    n: 9,
    stage: 'Payout',
    state: 'completed',
    actor: 'System',
    money: true,
    chat: true,
    body: 'Payment is released according to the agreed campaign and approval terms.',
  },
  {
    n: 10,
    stage: 'Review',
    state: 'completed',
    actor: 'Both',
    chat: true,
    body: 'Both sides can review the completed collaboration.',
  },
];

/*
 * `SIDE_COPY`, `buildTrack` and `PROCESS_TRACKS` used to sit here: twenty
 * per-side lines derived from `LIFECYCLE`, read by `ProcessTimeline` and by
 * nothing else. The component is gone, so they are too — dead data outlives
 * the reason it was shaped that way and is the thing a later edit lands in by
 * mistake. `LIFECYCLE` itself stays; it is the one list of what a
 * collaboration is.
 */

/** Scope §4 — "For Creators" section. */
/**
 * The creator page's "How It Starts" — four steps, the brief's, verbatim.
 *
 * Deliberately not `CREATOR_STEPS` below. Those six describe the *platform*
 * from a creator's side, all the way to payout, and they are what the home page
 * and /how-it-works show. These four describe only getting set up, which is the
 * one question someone landing on /for-creators has before any other. Folding
 * them into one list would mean either the setup page explains escrow or the
 * platform summary stops at "get discovered".
 *
 * ── On step three ───────────────────────────────────────────────────────────
 *
 * "AI turns your content into a profile brands can understand" is the product's
 * own wording and is kept at the product's instruction. It is worth writing
 * down here that nothing in this repository does it today: there is no model,
 * no inference call and no AI service — `AI_PROVIDER` is a flag reported by
 * /health and read by nothing. What actually builds the profile is the
 * connected account's real audience and engagement figures plus the categories,
 * languages and rate card the creator enters. If this page is ever audited
 * against the product, this is the line to check first.
 */
export const CREATOR_START = [
  {
    n: '01',
    title: 'Create',
    body: 'Join Marqueiver and start your creator profile.',
  },
  {
    n: '02',
    title: 'Connect',
    body: 'Securely connect your Instagram.',
  },
  {
    n: '03',
    title: 'Get understood',
    body: 'AI turns your content into a profile brands can understand.',
  },
  {
    n: '04',
    title: 'Get discovered',
    body: 'Relevant brands can find you for collaborations.',
  },
];

/**
 * The creator-facing view of how money moves.
 *
 * Four beats, not the ten in `LIFECYCLE`. A creator asking "when do I get paid"
 * is not asking about invitations and counter-offers, and the full track is on
 * /how-it-works for anyone who is. Each beat still names the real deal state it
 * corresponds to, so this is a shorter telling of the same record rather than a
 * second, friendlier one that could drift from it.
 */
export const CREATOR_PAYMENT_FLOW = [
  { title: 'Campaign agreed', state: 'accepted' },
  { title: 'Work delivered', state: 'submitted' },
  { title: 'Content approved', state: 'completed' },
  { title: 'Payment released', state: 'completed' },
];

/**
 * What connecting an Instagram account does and does not give Marqueiver.
 *
 * All three are properties of the OAuth integration as built: the connection
 * runs through Meta's official APIs (`services/instagram.service.js`), no
 * password ever reaches this platform, and disconnecting is a real endpoint
 * rather than a promise.
 */
export const INSTAGRAM_ASSURANCES = [
  'Secure connection',
  'No password sharing',
  'Disconnect anytime',
];

/**
 * The two six-step journeys, as `AudienceFlows` tells them.
 *
 * `icon` was added when the section became a timeline: the focused stage shows
 * a glyph beside its number. The names come from `components/icons.jsx` — a
 * name that does not exist there renders nothing, so the tests sweep every one.
 * Only the glyph is new; not a word of `title` or `body` changed.
 */
export const CREATOR_STEPS = [
  {
    icon: 'Verified',
    title: 'Build a profile that reflects real numbers',
    body: 'Add your categories, languages, bio and rate card. Your audience and engagement figures come from the accounts you connect, so brands are looking at verified data.',
  },
  {
    icon: 'Lock',
    title: 'Connect at least one account',
    body: 'Instagram, YouTube or Facebook. One eligible connected account is what unlocks your dashboard — Instagram needs to be a Creator or Business account, which is a Meta requirement, not ours.',
  },
  {
    icon: 'Mail',
    title: 'Receive real collaboration requests',
    body: 'Brands that find you send an actual offer with a budget, deliverables and a deadline attached. No cold pitching into a void.',
  },
  {
    icon: 'Handshake',
    title: 'Negotiate on the record',
    body: 'Counter the amount, the deliverables or the timeline. Every version of the offer stays visible to both sides, so agreed terms cannot be quietly changed later.',
  },
  {
    icon: 'ShieldCheck',
    title: 'Start work knowing the money exists',
    body: 'A campaign only becomes active once the brand has funded escrow. You are never producing work against an unfunded promise.',
  },
  {
    icon: 'Wallet',
    title: 'Get paid on approval',
    body: 'Approved deliverables release the escrowed payout to your wallet, and the completed campaign becomes a review on your profile.',
  },
];

/** Scope §4 — "For Brands" section. */
export const BRAND_STEPS = [
  {
    icon: 'Verified',
    title: 'Set up your brand profile',
    body: 'Company details, industry, size, founded year and what you are looking for. Creators see who they would be working with before they accept.',
  },
  {
    icon: 'Search',
    title: 'Search creators on real criteria',
    body: 'Filter by category, audience size, engagement rate, location, language and rate. Save shortlists and export them for internal review.',
  },
  {
    icon: 'Send',
    title: 'Send a real offer, not a message',
    body: 'A collaboration request carries the budget, deliverables and deadline. The creator responds to specific terms rather than an open-ended conversation.',
  },
  {
    icon: 'Handshake',
    title: 'Negotiate without losing the thread',
    body: 'Counter-offers are versioned. You can always see what was proposed, by whom, and when — which matters when a campaign is questioned months later.',
  },
  {
    icon: 'ShieldCheck',
    title: 'Fund escrow to start the campaign',
    body: 'Your payment is held until you approve the work. Escrow is what makes a creator comfortable starting, and it keeps your money protected until delivery.',
  },
  {
    icon: 'Check',
    title: 'Approve, request changes, or dispute',
    body: 'Review submitted deliverables and approve to release payment, send revision notes, or raise a dispute for the Marqueiver team to resolve.',
  },
];

/**
 * The brand page's discovery steps — four, the brief's, verbatim.
 *
 * Every one of these is something the product does today: the filters are the
 * ones `discovery.controller.js` builds a query from, the shortlist is the
 * `SavedCreator` collection, and the brief is a `Campaign`. Nothing here
 * describes a screen that does not exist.
 *
 * Deliberately separate from `BRAND_STEPS`, which is the six-step platform
 * summary the home page and /how-it-works show. These four are only about
 * getting from "thousands of creators" to a shortlist worth writing to.
 *
 * Each carries the name of an existing glyph in `components/icons.jsx` — the
 * step cards show it. No new icons are drawn for this page.
 */
export const BRAND_DISCOVERY = [
  { n: '01', icon: 'Search',   title: 'Search',     body: 'Find creators by niche, platform, language, location and budget.' },
  { n: '02', icon: 'BarChart', title: 'Understand', body: 'See their content, audience, performance, brand fit and rates.' },
  { n: '03', icon: 'Bookmark', title: 'Shortlist',  body: 'Compare creators and build your campaign-ready shortlist.' },
  { n: '04', icon: 'Send',     title: 'Connect',    body: 'Send your brief and start the collaboration.' },
];

/**
 * What a brand can see about a creator before reaching out.
 *
 * Six fields, the brief's, and each one names something the profile actually
 * carries: content and portfolio, the audience the connected account reports,
 * engagement, the categories and content types the creator works in, the rate
 * card, and past campaign performance. They are written as questions because
 * that is how a brand arrives at them.
 */
export const BRAND_SIGNALS = [
  { icon: 'Image', title: 'Content Fit', body: 'Does their content match your brand?' },
  { icon: 'Users', title: 'Audience', body: 'Who actually follows them?' },
  { icon: 'Heart', title: 'Engagement', body: 'How actively does their audience engage?' },
  { icon: 'Sparkle', title: 'Brand Fit', body: 'Where do they naturally fit?' },
  { icon: 'Wallet', title: 'Rates', body: 'Know the expected collaboration range.' },
  { icon: 'BarChart', title: 'Performance', body: 'Understand how their content performs.' },
];

/**
 * The brand's four beats, the brief's arrow made literal.
 *
 * As with the creator page's payment flow, each beat names the deal state it
 * corresponds to, so this stays a shorter telling of the same record rather
 * than a second, friendlier one that could drift from it.
 */
export const BRAND_CAMPAIGN_FLOW = [
  { title: 'Brief', state: 'invitation' },
  { title: 'Collaborate', state: 'in_progress' },
  { title: 'Deliver', state: 'submitted' },
  { title: 'Review', state: 'completed' },
];

/** Scope §4 — "Platform Features". */
export const FEATURES = [
  { icon: 'Search', title: 'Creator discovery', body: 'Faceted search across category, audience, engagement, location, language and rate, with saved shortlists and CSV export.' },
  { icon: 'Grid', title: 'Campaign management', body: 'Every collaboration is a tracked campaign with its own terms, status and history rather than a thread of messages.' },
  { icon: 'Handshake', title: 'Structured negotiation', body: 'Offers and counter-offers are versioned records. Amount, deliverables and deadlines are kept for every round.' },
  { icon: 'ShieldCheck', title: 'Escrow payments', body: 'Brand funds are held until deliverables are approved, then released to the creator. Disputes go to the Marqueiver team.' },
  { icon: 'Send', title: 'Campaign messaging', body: 'Chat is scoped to an active campaign, so conversations stay attached to the work they are about.' },
  { icon: 'Bell', title: 'Notifications', body: 'Real-time alerts for new requests, counter-offers, submissions, approvals and payouts, in-app and on WhatsApp.' },
  { icon: 'Users', title: 'Profiles and verification', body: 'Connected-account data, portfolios and verification badges, so both sides know who they are dealing with.' },
  { icon: 'Star', title: 'Reviews', body: 'Ratings come only from completed campaigns, which keeps the signal on both creator and brand profiles honest.' },
  { icon: 'BarChart', title: 'Analytics', body: 'Audience and campaign performance for creators; spend, reach and creator performance for brands.' },
];

/**
 * Scope §4 — FAQ / supporting informational content.
 *
 * Four categories, and the questions under each are the brief's, in the brief's
 * order. The answers are the platform's actual behaviour — escrow at 50%,
 * messaging that opens on verified payment, figures that come from connected
 * accounts — because an FAQ that describes a product more generous than the one
 * that ships is the most expensive kind of copy there is: it is read as a
 * promise, and the first person to discover the gap discovers it mid-campaign.
 *
 * Two things are deliberately absent, and both are absences of claims rather
 * than of features:
 *
 *  - **No AI.** There is no model scoring brand fit or writing profiles
 *    anywhere in this codebase. "Brand fit" here means the categories,
 *    audience and content a creator has actually declared and connected.
 *  - **No numbers about the marketplace.** How many creators or brands have
 *    joined is not something these answers assert, for the same reason the
 *    platform-stats band was removed from the home page.
 *
 * The old flat list had a sixth entry, "My Instagram will not connect", which
 * is not one of the brief's questions. Rather than lose a genuinely useful
 * support answer, the Creator-and-Business eligibility rule it carried is folded
 * into the profile answer below, where someone hits it first.
 */
export const FAQ_CATEGORIES = [
  {
    key: 'about',
    label: 'About Marqueiver',
    blurb: 'What the platform is, who it is for, and how to begin.',
    items: [
      {
        q: 'What is Marqueiver and how does it work?',
        a: 'Marqueiver is a marketplace where brands find creators and run the whole collaboration in one place — discovery, the brief, negotiation, deliverables, approval and payment. A campaign moves through fixed stages, and a stage only advances when the party responsible for it acts, so both sides always know whose turn it is and what was agreed.',
      },
      {
        q: 'Who can use Marqueiver?',
        a: 'Brands and agencies looking to run creator campaigns, and creators with at least one eligible connected social account — Instagram, Facebook or YouTube. You choose your side when you sign up, and the account keeps that role.',
      },
      {
        q: 'Is it free to join Marqueiver?',
        a: 'Creating a profile and browsing is free for creators and brands. Charges apply on campaign payouts; the exact fee is shown on the deal before either side commits.',
      },
      {
        q: 'How do I get started on Marqueiver?',
        a: 'Sign up with Google, email or a WhatsApp number — one verified method is all it takes. Creators then complete a profile and connect one social account, which is what opens the dashboard. Brands complete a brand profile and can start searching straight away.',
      },
    ],
  },
  {
    key: 'brands',
    label: 'For Brands',
    blurb: 'Finding creators, sending a brief, and running the collaboration.',
    items: [
      {
        q: 'How do I find the right creators for my campaign?',
        a: 'Search narrows on the things that actually decide a fit: category, platform, language, location, audience size, engagement and rate range, plus the audience a creator has declared — age, gender, location and interests. You can shortlist as you go and compare the shortlist side by side before reaching out.',
      },
      {
        q: 'What information can I see before choosing a creator?',
        a: 'Their content and portfolio, audience and engagement figures pulled from their connected accounts, the categories and content types they work in, their rate range, and reviews from campaigns they have actually completed on Marqueiver. Reach is never typed in by the creator, which is the point of requiring a connected account.',
      },
      {
        q: 'How do I create and send a campaign brief?',
        a: 'A campaign is a structured brief rather than a message: platform and content requirements, the deliverables you want, creator requirements, budget and the timeline. Creators apply to it, or you invite the ones you shortlisted. Because the brief is structured, the terms of the resulting deal are built from it instead of being retyped.',
      },
      {
        q: 'How do I manage communication, deliverables and approvals?',
        a: 'Until a campaign is funded and active, the conversation happens through structured offers and counter-offers — it keeps terms on the record and keeps both sides out of an unaccountable side-channel. Once the advance is verified, chat opens on that campaign. Deliverables are submitted against the agreed list, and you either approve them, which releases payment, or send them back with revision notes.',
      },
    ],
  },
  {
    key: 'creators',
    label: 'For Creators',
    blurb: 'Getting found, your profile, and what a collaboration looks like.',
    items: [
      {
        q: 'How can I get discovered by brands on Marqueiver?',
        a: 'Brands search on category, audience, engagement, language, location and rate, so the more of your profile that is filled in and connected, the more searches you appear in. You can also apply to open campaigns directly rather than waiting to be found.',
      },
      {
        q: 'How does Marqueiver build my creator profile?',
        a: 'Your audience and engagement figures come from the account you connect rather than being typed in — that is what makes discovery trustworthy, and it is why one eligible connected account is required before your dashboard opens. Note that Meta only allows Creator and Business Instagram accounts to be connected through its API; if yours is a personal account, switch the type in the Instagram app and retry. You add the rest yourself: bio, categories, languages, content types, rate card and portfolio.',
      },
      {
        q: 'How will I receive and respond to collaboration opportunities?',
        a: 'Invitations and campaign updates arrive as notifications in the app and on WhatsApp. You can accept, decline or counter with your own terms — amount, deliverables and deadlines — and every round is kept as a record, so what was agreed is never a matter of memory.',
      },
      {
        q: 'How does Marqueiver help me understand my rates and brand fit?',
        a: 'You set a rate card per content type, and brands filter on it, so you are matched against budgets you have already said yes to instead of being asked to quote blind. Fit works the same way: the categories, content types, languages and audience on your profile are what brands search on, so the work that reaches you is work you said you do.',
      },
    ],
  },
  {
    key: 'trust',
    label: 'Trust, Payments & Safety',
    blurb: 'Escrow, when money moves, and what happens when something goes wrong.',
    items: [
      {
        q: 'How are payments handled on Marqueiver?',
        a: 'Through escrow. The brand funds a 50% advance before work begins and the money is held by the platform, not by either party. Verification of that payment is what unlocks messaging and starts the collaboration — so work never begins on an unfunded promise, and the balance is collected before the final release.',
      },
      {
        q: 'When do I get paid for a completed collaboration?',
        a: 'The brand funds escrow before work begins, and approval of the submitted deliverables releases that money to the creator. Payment is tied to approval rather than to an invoice sent afterwards.',
      },
      {
        q: 'How does Marqueiver help keep collaboration terms clear?',
        a: 'The agreed amount, deliverables and deadlines live on the deal, not in a chat. Every offer, counter-offer, submission, approval and payment is recorded with who did it and when, and once escrow holds the agreed amount that figure cannot be quietly rewritten. Scope changes have to be proposed and accepted like any other term.',
      },
      {
        q: 'What happens if there is a problem with a campaign or deliverables?',
        a: 'A brand can send deliverables back with revision notes against the agreed terms. If the two sides cannot resolve it, either can raise a dispute and the Marqueiver team reviews the campaign record and the escrowed amount. Raising a dispute holds the money — it does not stop the work or the conversation.',
      },
    ],
  },
];

/**
 * The flat list, derived rather than written twice.
 *
 * The home and role pages show `FaqList limit={4}` — the first few questions
 * with a link through to the full page. That preview and the page below it must
 * never be able to disagree, which a second hand-maintained array guarantees
 * they eventually would.
 */
export const FAQ = FAQ_CATEGORIES.flatMap((c) => c.items);

/**
 * The five pillars — the shape of the product, before any of the detail.
 *
 * These replace the platform figures that used to sit under the hero. That band
 * counted real rows (`GET /api/platform/stats`), which is why it was honest and
 * also why it had to go: on a young marketplace it read "4 creators · 0
 * campaigns · ₹0 paid out". Numbers that true are worse than no numbers at all
 * in the first screen after the headline, and inventing better ones was never an
 * option. Five pillars say what the platform is for, which does not depend on
 * how many people have joined yet.
 *
 * Headings and bodies are the brief's, verbatim.
 */
export const PILLARS = [
  {
    n: '01',
    icon: 'Search',
    title: 'Discover',
    body: 'Find creators that actually fit your brand and campaign.',
  },
  {
    n: '02',
    icon: 'Sparkle',
    title: 'Match',
    body: 'Go beyond reach and find creators who truly fit your brand.',
  },
  {
    n: '03',
    icon: 'ShieldCheck',
    title: 'Trust',
    body: "Know who you're partnering with before you make the decision.",
  },
  {
    n: '04',
    icon: 'Handshake',
    title: 'Collaborate',
    body: 'Turn the right match into a seamless creator partnership.',
  },
  {
    n: '05',
    icon: 'BarChart',
    title: 'Measure',
    body: 'Know what worked and understand the impact of every collaboration.',
  },
];

/**
 * The intelligence section.
 *
 * ── Read this before editing ────────────────────────────────────────────────
 *
 * This copy is the brief's, verbatim, and it describes capability the codebase
 * does not have. That is a deliberate, recorded decision by the product owner,
 * not an oversight, and it is written down here so nobody later reads it as a
 * description of the system:
 *
 *   - `discovery.controller.js` is a Mongo filter plus a sort on
 *     `totalAudience`, `avgEngagement` or `minRate`. The `relevance` sort is
 *     follower count. There is no ranking model.
 *   - The AI compatibility score and the AI profile analysis were both removed
 *     on purpose — see the comments in `discovery.controller.js` and
 *     `users.controller.js`, which cite scope §1/§20, "AI integration is out of
 *     scope".
 *   - There is no rate guidance feature, and no AI dependency in the server's
 *     `package.json`. `env.aiProvider` is a string that is logged at startup and
 *     read by nothing.
 *
 * So: this is forward-looking marketing copy. If anyone is asked to "wire this
 * up", the honest answer is that there is nothing behind it yet.
 */
export const INTELLIGENCE = [
  {
    icon: 'Search',
    title: 'Find better.',
    body: 'AI helps surface creators relevant to your brand, niche, and campaign.',
  },
  {
    icon: 'Users',
    title: 'Understand better.',
    body: 'Get a clearer picture of content, audience, tone, fit and performance.',
  },
  {
    icon: 'Sparkle',
    title: 'Decide better.',
    body: 'Use AI-powered insights and rate guidance to make more informed collaboration decisions.',
  },
  {
    icon: 'Star',
    title: 'Get discovered better.',
    body: 'AI turns your content, strengths and creator profile into clear insights — helping the right brands understand what you bring to the table and discover you for relevant collaborations.',
  },
  {
    icon: 'Handshake',
    title: 'Achieve better.',
    body: 'Bring the right creators and brands together for more meaningful campaigns.',
  },
];

/**
 * The Marqueiver League — scope §"About Us", the team section.
 *
 * Four roles and the area each one owns, and **nothing else**. The source
 * names no people, so this names no people: no invented founders, no invented
 * bios, no placeholder headshots of people who do not exist. The page says who
 * does what, which is what there is to say.
 *
 * `icon` names come from `components/icons.jsx`, as everywhere else here.
 */
/**
 * The Marqueiver League — four roles, four domains, and what each one does.
 *
 * All three fields are the source's, verbatim. The source names no people, so
 * there is no `name`, `bio` or `photo` here and there must never be one: an
 * about page that invents a team is the one kind of copy that cannot be
 * quietly corrected later.
 */
export const MARQUEIVER_LEAGUE = [
  {
    icon: 'Wallet',
    title: 'The Mastermind',
    domain: 'Strategy & Finance',
    body: 'Keeps the business moving and the numbers grounded.',
  },
  {
    icon: 'Grid',
    title: 'The Architect',
    domain: 'Product & Technology',
    body: 'Turns ideas, data and technology into the platform.',
  },
  {
    icon: 'Sparkle',
    title: 'The Catalyst',
    domain: 'Growth & Partnerships',
    body: 'Brings brands and creators together and grows the community.',
  },
  {
    icon: 'ShieldCheck',
    title: 'The Guardian',
    domain: 'Creator Success & Operations',
    body: 'Keeps creators supported, engaged, and moving forward.',
  },
];

/**
 * What Marqueiver is for, on the About page — the three the brief names.
 *
 * Each is a claim the product can stand behind: `discovery.controller.js`
 * filters on category and audience size, so a creator with five thousand
 * engaged followers is findable rather than buried; it filters on language and
 * location; and the whole thing is built and priced for India.
 */
export const ABOUT_REACH = [
  {
    icon: 'Users',
    title: 'Niche and micro creators',
    body: 'Discovery runs on category, audience and engagement rather than follower count alone, so a small, focused audience is something a brand can find on purpose.',
  },
  {
    icon: 'MapPin',
    title: 'Regional and vernacular voices',
    body: 'Language and location are filters in their own right, so a campaign can be built around the audience it is actually meant to reach.',
  },
  {
    icon: 'Sparkle',
    title: 'India’s creator economy',
    body: 'Built for how collaborations work here — rates in rupees, payouts through Indian rails, and terms both sides can point at later.',
  },
];