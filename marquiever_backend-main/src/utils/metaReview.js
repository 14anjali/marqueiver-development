import { env } from '../config/env.js';

/**
 * The one test account Meta App Review signs in with.
 *
 * ── Why this is its own module ──────────────────────────────────────────────
 *
 * Three different places have to agree on "is this the review account": the OTP
 * service (which code to issue), the onboarding state (whether to demand a
 * mobile number), and the verification gate. Two of them are nowhere near the
 * OTP service, and importing it just for this predicate would drag bcrypt,
 * MSG91 and the email provider into a middleware.
 *
 * More importantly, a bypass answered differently in different places is a
 * bypass that is wider than anyone thinks. One function, one configuration, one
 * answer.
 *
 * ── Fail closed ─────────────────────────────────────────────────────────────
 *
 * Returns false whenever the mode is off or half-configured, so every caller
 * gets the ordinary behaviour by default. `env.metaReview.active` is the only
 * thing that can turn it on, and `config/env.js` refuses to set that unless the
 * email is present and the code is usable.
 */

/**
 * Exact match against the configured address, nothing looser.
 *
 * Not `includes`, not a domain check, not a prefix. A review account that
 * skipped mobile verification for a whole domain would be a standing invitation
 * to create unverifiable accounts, and the person who widened it would think
 * they were being convenient.
 */
export function isMetaReviewEmail(email) {
    const cfg = env.metaReview;
    if (!cfg?.active) return false;
    if (!email) return false;
    // Normalised the same way `normaliseIdentifier('email', …)` does it, so a
    // stored address differing only in case still matches.
    return String(email).trim().toLowerCase() === cfg.email;
}