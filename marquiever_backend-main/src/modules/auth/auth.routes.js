import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { validate } from '../../middleware/validate.js';
import { authenticate } from '../../middleware/auth.js';
import * as c from './auth.controller.js';

const router = Router();

/**
 * Two layers of rate limiting, because they stop different things.
 *
 * Per-identifier limits (attempt caps, resend cooldowns, lockouts) live in
 * otp.service.js and follow the phone number or email around. These IP limits
 * sit in front of them and stop one host enumerating many identifiers — an
 * attacker walking a number range never reaches the per-identifier counters,
 * because each number is only touched once.
 */
const sendLimiter = rateLimit({
    windowMs: 60_000, max: 8, standardHeaders: true, legacyHeaders: false,
    message: { ok: false, error: { code: 'RATE_LIMITED', message: 'Too many requests. Please wait a moment.' } },
});
const verifyLimiter = rateLimit({
    windowMs: 60_000, max: 20, standardHeaders: true, legacyHeaders: false,
    message: { ok: false, error: { code: 'RATE_LIMITED', message: 'Too many attempts. Please wait a moment.' } },
});
const accountLimiter = rateLimit({
    windowMs: 60_000, max: 20, standardHeaders: true, legacyHeaders: false,
    message: { ok: false, error: { code: 'RATE_LIMITED', message: 'Too many requests. Please wait a moment.' } },
});

/**
 * Admin password login gets two limiters, not one.
 *
 * The per-IP limit is the one every other auth route has, and on its own it is
 * the wrong shape for this endpoint: an attacker who knows a real admin address
 * — which is the realistic case, since admin addresses are guessable and often
 * public — spreads attempts across hosts and never troubles a per-IP counter.
 * The per-email limit follows the account instead, so a single address cannot be
 * attacked faster than this regardless of where the requests come from.
 *
 * Five a minute per address is generous for a person typing a password they know
 * and useless for a script. It is deliberately NOT a persistent lockout: that
 * needs a counter on the user record, and a lockout an attacker can trigger at
 * will is also a way to lock a real admin out of their own platform. The
 * decision on that belongs with the password-reset decision, which is not part
 * of this change.
 */
const adminLoginIpLimiter = rateLimit({
    windowMs: 60_000, max: 20, standardHeaders: true, legacyHeaders: false,
    message: { ok: false, error: { code: 'RATE_LIMITED', message: 'Too many attempts. Please wait a moment.' } },
});
const adminLoginEmailLimiter = rateLimit({
    windowMs: 60_000,
    max: 5,
    standardHeaders: true,
    legacyHeaders: false,
    // Normalised the same way the handler normalises it, so a different casing
    // is not a fresh allowance. Falls back to the IP when there is no email to
    // key on, so a malformed body cannot slip past unlimited.
    keyGenerator: (req) => String(req.body?.email ?? '').trim().toLowerCase() || req.ip,
    message: { ok: false, error: { code: 'RATE_LIMITED', message: 'Too many attempts. Please wait a moment.' } },
});

/**
 * Administrators only. See the handler for why this is not a branch of `login`.
 * It lives under `/auth` rather than `/admin` because `/admin` requires an
 * authenticated admin, and this is how one becomes authenticated.
 */
router.post(
    '/admin/login',
    adminLoginIpLimiter,
    adminLoginEmailLimiter,
    validate(c.adminLoginSchema),
    c.adminLogin,
);

/** What this deployment can offer — drives which buttons the client renders. */
router.get('/config', c.authConfig);

/* Step 1 — send a code. WhatsApp via MSG91, or email. No SMS path exists. */
router.post('/otp/whatsapp/send', sendLimiter, validate(c.sendPhoneOtpSchema), c.requestPhoneOtp);
router.post('/otp/email/send', sendLimiter, validate(c.sendEmailOtpSchema), c.requestEmailOtp);

/**
 * Resending is the same operation as sending — a new code, a fresh expiry, a
 * reset attempt counter — with the cooldown and resend cap applied in the
 * service. Giving it its own path only so the client can be explicit.
 */
router.post('/otp/whatsapp/resend', sendLimiter, validate(c.sendPhoneOtpSchema), c.requestPhoneOtp);
router.post('/otp/email/resend', sendLimiter, validate(c.sendEmailOtpSchema), c.requestEmailOtp);

/* Step 2 — verify. Returns a verification token; never a session, never a role. */
router.post('/otp/verify', verifyLimiter, validate(c.verifyOtpSchema), c.verifyOtp);

/* Google — id_token from the browser SDK, or the full redirect flow. */
router.post('/google/verify', verifyLimiter, validate(c.googleIdTokenSchema), c.googleVerify);
router.get('/google/start', c.googleStart);
router.get('/google/callback', c.googleCallback);

/* Step 3 — become a session. */
router.get('/signup/requirements', c.signupRequirements);
router.post('/signup', accountLimiter, validate(c.signupSchema), c.signup);
router.post('/login', accountLimiter, validate(c.loginSchema), c.login);

/* Session maintenance and post-registration compliance. */
router.post('/refresh', validate(c.refreshSchema), c.refresh);
/**
 * Sign out. Authenticated, because it revokes the caller's own sessions and we
 * need to know whose — an unauthenticated logout taking a user id in the body
 * would let anyone sign anyone else out.
 */
router.post('/logout', authenticate, c.logout);
router.get('/me', authenticate, c.me);
router.post('/link', authenticate, validate(c.linkSchema), c.linkVerifiedIdentity);
router.post('/policies/accept', authenticate, validate(c.acceptPoliciesSchema), c.acceptOutstandingPolicies);

export default router;