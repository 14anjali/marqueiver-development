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

/** Scope §4 — "For Creators" section. */
export const CREATOR_STEPS = [
  {
    title: 'Build a profile that reflects real numbers',
    body: 'Add your categories, languages, bio and rate card. Your audience and engagement figures come from the accounts you connect, so brands are looking at verified data.',
  },
  {
    title: 'Connect at least one account',
    body: 'Instagram, YouTube or Facebook. One eligible connected account is what unlocks your dashboard — Instagram needs to be a Creator or Business account, which is a Meta requirement, not ours.',
  },
  {
    title: 'Receive real collaboration requests',
    body: 'Brands that find you send an actual offer with a budget, deliverables and a deadline attached. No cold pitching into a void.',
  },
  {
    title: 'Negotiate on the record',
    body: 'Counter the amount, the deliverables or the timeline. Every version of the offer stays visible to both sides, so agreed terms cannot be quietly changed later.',
  },
  {
    title: 'Start work knowing the money exists',
    body: 'A campaign only becomes active once the brand has funded escrow. You are never producing work against an unfunded promise.',
  },
  {
    title: 'Get paid on approval',
    body: 'Approved deliverables release the escrowed payout to your wallet, and the completed campaign becomes a review on your profile.',
  },
];

/** Scope §4 — "For Brands" section. */
export const BRAND_STEPS = [
  {
    title: 'Set up your brand profile',
    body: 'Company details, industry, size, founded year and what you are looking for. Creators see who they would be working with before they accept.',
  },
  {
    title: 'Search creators on real criteria',
    body: 'Filter by category, audience size, engagement rate, location, language and rate. Save shortlists and export them for internal review.',
  },
  {
    title: 'Send a real offer, not a message',
    body: 'A collaboration request carries the budget, deliverables and deadline. The creator responds to specific terms rather than an open-ended conversation.',
  },
  {
    title: 'Negotiate without losing the thread',
    body: 'Counter-offers are versioned. You can always see what was proposed, by whom, and when — which matters when a campaign is questioned months later.',
  },
  {
    title: 'Fund escrow to start the campaign',
    body: 'Your payment is held until you approve the work. Escrow is what makes a creator comfortable starting, and it keeps your money protected until delivery.',
  },
  {
    title: 'Approve, request changes, or dispute',
    body: 'Review submitted deliverables and approve to release payment, send revision notes, or raise a dispute for the Marqueiver team to resolve.',
  },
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

/** Scope §4 — FAQ / supporting informational content. */
export const FAQ = [
  {
    q: 'Does it cost anything to join?',
    a: 'Creating a profile and browsing is free for creators and brands. Charges apply on campaign payouts; the exact fee is shown on the deal before either side commits.',
  },
  {
    q: 'Why do I have to connect a social account?',
    a: 'Audience and engagement figures on Marqueiver come from connected accounts rather than being typed in. That is what makes discovery trustworthy, so one eligible connected account is required before your dashboard opens.',
  },
  {
    q: 'My Instagram will not connect.',
    a: 'Meta only allows Creator and Business accounts to be connected through its API — personal accounts are not eligible. Switch the account type in the Instagram app, then retry the connection. Nothing on your Marqueiver profile is lost while you do.',
  },
  {
    q: 'Can creators and brands message each other freely?',
    a: 'Not before a campaign is funded and active. Until then the conversation happens through structured offers and counter-offers. It keeps terms on the record and keeps both sides out of an unaccountable side-channel.',
  },
  {
    q: 'When does a creator actually get paid?',
    a: 'The brand funds escrow before work begins, and approval of the submitted deliverables releases that money to the creator. Payment is tied to approval rather than to an invoice sent afterwards.',
  },
  {
    q: 'What happens if the work is not what was agreed?',
    a: 'A brand can send deliverables back with revision notes against the agreed terms. If the two sides cannot resolve it, either can raise a dispute and the Marqueiver team reviews the campaign record and the escrowed amount.',
  },
];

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