/**
 * Keeping the collaboration on Marqueiver.
 *
 * ── What this is for ───────────────────────────────────────────────────────
 *
 * Everything the platform promises — escrow, the 50/50 schedule, the review
 * window, the dispute process — depends on the money and the agreement passing
 * through it. A collaboration settled over UPI is a collaboration where the
 * creator has no escrow, the brand has no recourse, and an adjudicator asked to
 * decide it has nothing to read.
 *
 * ── Flag, do not block ─────────────────────────────────────────────────────
 *
 * The message is delivered. That is a deliberate choice and the opposite of the
 * obvious one.
 *
 * Blocking "send it to my UPI" does not stop the payment; it stops the sentence.
 * The two people then agree it on WhatsApp, where the platform cannot see it,
 * cannot warn anyone, and — when it goes wrong three weeks later — has no
 * evidence of it at all. The flag is worth more than the silence: both parties
 * get told, the record carries it, and an adjudicator reading the thread sees
 * exactly who proposed going around the platform and when.
 *
 * It also fails safely. A false positive on a flag is a warning somebody
 * ignores. A false positive on a block is a creator unable to send a legitimate
 * message and no way to explain why.
 *
 * ── What is detected ───────────────────────────────────────────────────────
 *
 * Only what is worth acting on. This is not a contact-details scanner: a phone
 * number is how two people arrange a shoot, and flagging every one of them
 * would train everybody to ignore the warning. What is flagged is a proposal to
 * move the *money* off the platform, and the payment handles that carry one.
 */

/** Payment handles, which have no innocent reason to appear in a brief. */
const HANDLE_PATTERNS = [
    {
        key: 'upi_id',
        label: 'a UPI ID',
        // name@bank — deliberately not matching email addresses, which end in a
        // dotted domain. `ok@ybl`, `9876543210@paytm`, but not `a@b.com`.
        re: /\b[\w.-]{2,}@(?!(?:[\w-]+\.)+[a-z]{2,})[a-z]{2,}\b/i,
    },
    {
        key: 'bank_account',
        // An IFSC is unambiguous: four letters, a zero, six alphanumerics.
        label: 'bank account details',
        re: /\b[A-Z]{4}0[A-Z0-9]{6}\b/,
    },
    {
        key: 'payment_link',
        label: 'an external payment link',
        re: /\b(?:razorpay\.me|paypal\.me|pay\.google\.com|gpay|phonepe|paytm\.me|buymeacoffee|wise\.com|payoneer)\b/i,
    },
];

/**
 * Phrases that propose settling outside the platform.
 *
 * Written against how people actually word it, and kept narrow on purpose. Each
 * of these needs both a money word and a going-around word in the same breath —
 * "pay" alone is the most ordinary word in a collaboration thread.
 */
const PHRASE_PATTERNS = [
    {
        key: 'off_platform_payment',
        label: 'paying outside Marqueiver',
        re: /\b(?:pay|send|transfer|settle|paid)\w*\b[^.!?\n]{0,40}\b(?:outside|off[- ]?platform|directly|direct|offline|without)\b[^.!?\n]{0,30}\b(?:marqueiver|the platform|app|site|escrow)\b/i,
    },
    {
        key: 'off_platform_payment',
        label: 'paying outside Marqueiver',
        // The other word order: "outside the platform ... pay".
        re: /\b(?:outside|off[- ]?platform|without)\b[^.!?\n]{0,30}\b(?:marqueiver|the platform|escrow)\b[^.!?\n]{0,40}\b(?:pay|payment|transfer|settle)\w*\b/i,
    },
    {
        key: 'escrow_bypass',
        label: 'skipping escrow',
        re: /\b(?:skip|bypass|avoid|no need for|without)\b[^.!?\n]{0,20}\b(?:escrow|the platform fee|commission|marqueiver)\b/i,
    },
    {
        key: 'off_platform_settlement',
        label: 'settling the collaboration off Marqueiver',
        re: /\b(?:cancel|close)\b[^.!?\n]{0,30}\b(?:here|on marqueiver|on the platform)\b[^.!?\n]{0,40}\b(?:continue|carry on|do it|work)\b[^.!?\n]{0,30}\b(?:directly|outside|offline|whatsapp)\b/i,
    },
];

/** Every flag key this can produce. Exported so the workspace can label them. */
export const PROTECTION_FLAGS = [
    'off_platform_payment', 'escrow_bypass', 'off_platform_settlement',
    'upi_id', 'bank_account', 'payment_link',
];

export const PROTECTION_FLAG_LABELS = {
    off_platform_payment: 'Payment outside Marqueiver',
    escrow_bypass: 'Skipping escrow',
    off_platform_settlement: 'Settling off Marqueiver',
    upi_id: 'UPI ID shared',
    bank_account: 'Bank details shared',
    payment_link: 'External payment link',
};

/**
 * Inspect a message. Returns the flags it earns, and nothing else.
 *
 * Pure, and it never sees the sender or the deal: whether a sentence proposes
 * going around the platform does not depend on who typed it, and a detector
 * that took the role would sooner or later be asked to be lenient with one of
 * them.
 */
export function inspectMessage(body = '') {
    const text = String(body ?? '');
    if (!text.trim()) return [];

    const found = new Map();

    for (const { key, label, re } of [...PHRASE_PATTERNS, ...HANDLE_PATTERNS]) {
        const m = re.exec(text);
        if (!m) continue;
        // First match per key. Three UPI IDs in one message is one problem.
        if (!found.has(key)) found.set(key, { key, label, match: m[0].slice(0, 120) });
    }

    return [...found.values()];
}

/**
 * The warning both parties see.
 *
 * Addressed to the pair rather than to the sender: the person being asked to
 * pay off-platform is the one at risk, and a warning only the proposer sees
 * protects nobody.
 */
export function protectionWarning(flags) {
    if (!flags.length) return null;

    const money = flags.some((f) => f.key !== 'upi_id' && f.key !== 'bank_account' && f.key !== 'payment_link');

    return {
        flags: flags.map((f) => f.key),
        title: money ? 'This looks like a payment outside Marqueiver' : 'Payment details were shared in chat',
        body: 'Marqueiver can only protect what goes through it. A payment made outside the platform '
            + 'has no escrow behind it, no record for a dispute, and nothing anyone can recover. '
            + 'This message has been recorded.',
    };
}