import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { sendEmail } from './email.service.js';
import {
    sendWhatsAppOtp,
    verifyWhatsAppOtpWithProvider,
    normalisePhone,
    toE164,
    isValidPhone,
} from './msg91.service.js';
import { Otp } from '../models/index.js';
import { isMetaReviewEmail } from '../utils/metaReview.js';

/**
 * One-time codes for phone (WhatsApp, via MSG91) and email.
 *
 * What changed and why: the previous implementation routed phone OTP through
 * Twilio Verify over **SMS**, and in live mode delegated the whole lifecycle to
 * Twilio — which meant expiry, attempt caps and resend limits existed only in
 * mock mode, and the code path a real user hit was not the one the tests
 * covered. Both are fixed here. Delivery is WhatsApp-only through MSG91, and the
 * lifecycle is enforced in this service identically in mock and live mode.
 *
 * Every failure is a named reason, never a bare false, because "wrong code",
 * "expired", "too many attempts" and "locked out" need different things from the
 * user and the UI has to be able to tell them apart.
 */

/** @typedef {'invalid'|'expired'|'not_found'|'too_many_attempts'|'locked'} OtpFailure */

const now = () => Date.now();

/**
 * The one place that decides whether this process is handling real users.
 *
 * Every decision that could leak a verification code — returning it to the
 * client as `devCode`, printing it to the log, using a fixed code instead of a
 * random one — reads *this* and nothing else. Previously those decisions each
 * consulted a different combination of `integrationMode` and the per-provider
 * setting, so `INTEGRATION_MODE=live` with `EMAIL_PROVIDER=mock` would still log
 * a live user's code and hand it back over the API. There is now no combination
 * of settings that can do that: live is live.
 */
export const isLiveMode = () => env.integrationMode === 'live';

/**
 * Mock mode uses a fixed code so the flow can be walked without a phone or an
 * inbox. Live mode uses a cryptographically random one — `randomInt` rather than
 * `Math.random`, because a predictable verification code is not a verification.
 */
function generateCode() {
    if (!isLiveMode()) return '123456789012'.slice(0, env.otp.length);
    const max = 10 ** env.otp.length;
    return String(crypto.randomInt(0, max)).padStart(env.otp.length, '0');
}

/**
 * The dev code, or nothing at all in live mode. Returned by both send paths so
 * neither can decide this for itself.
 */
const devCodeFor = (code) => (isLiveMode() ? {} : { devCode: code });

export function normaliseIdentifier(channel, value) {
    if (channel === 'phone') return toE164(value);
    return String(value ?? '').trim().toLowerCase();
}

/** Shape returned to callers when a send is refused. */
class OtpThrottle extends Error {
    constructor(reason, retryAfterSeconds, message) {
        super(message);
        this.reason = reason;
        this.retryAfterSeconds = Math.max(1, Math.ceil(retryAfterSeconds));
    }
}
export { OtpThrottle };

/**
 * Decide whether a new code may be issued for this challenge.
 *
 * Three distinct refusals, because they mean different things:
 *  - `locked`   — the caps were exhausted; waiting is the only remedy.
 *  - `cooldown` — a code was just sent; resending immediately is almost always
 *                 an impatient user rather than an attacker, so the wait is short.
 *  - `too_many_resends` — the resend cap for this challenge is spent.
 */
function assertCanSend(rec) {
    if (!rec) return;
    const t = now();

    if (rec.isLocked(t)) {
        throw new OtpThrottle('locked', (rec.lockedUntil.getTime() - t) / 1000,
            'Too many attempts. Try again later.');
    }

    const sinceLast = (t - new Date(rec.lastSentAt ?? 0).getTime()) / 1000;
    if (sinceLast < env.otp.resendCooldownSeconds && !rec.isExpired(t)) {
        throw new OtpThrottle('cooldown', env.otp.resendCooldownSeconds - sinceLast,
            `Please wait ${Math.ceil(env.otp.resendCooldownSeconds - sinceLast)}s before requesting another code.`);
    }

    if (!rec.isExpired(t) && rec.sendCount >= env.otp.maxResends + 1) {
        throw new OtpThrottle('too_many_resends', env.otp.lockoutSeconds,
            'You have requested too many codes. Try again later.');
    }
}

/**
 * Write the challenge. A resend against a live challenge increments `sendCount`
 * and resets `attempts` (the guesses were against a code that no longer exists);
 * a send against an expired or absent challenge starts a fresh one.
 */
async function persist(channel, identifier, code, purpose, providerRequestId) {
    const codeHash = await bcrypt.hash(code, 8);
    const expiresAt = new Date(now() + env.otp.ttlSeconds * 1000);

    const existing = await Otp.findOne({ channel, identifier });
    const continuing = existing && !existing.isExpired();

    /**
     * `sendCount` is the only field whose operator differs between a first send
     * and a resend, and it must appear under exactly one operator: `$set` and
     * `$inc` on the same path is a MongoDB conflict error.
     *
     * This is built as one explicit object rather than by spreading a
     * conditional into an object literal. The previous version did the latter:
     *
     *     {
     *       $set: { channel, identifier, codeHash, expiresAt, ... },
     *       ...(continuing ? { $inc: {...} } : { $set: { sendCount: 1 } }),
     *     }
     *
     * A duplicate key in an object literal is not merged — the last one wins.
     * So on a *first* send the spread replaced the whole `$set`, and the update
     * that reached MongoDB was `{ $set: { sendCount: 1 } }`. The upsert then
     * inserted a row with no `codeHash` and no `expiresAt`, the send returned
     * 200, and verification of a perfectly correct code failed. Resends worked,
     * because that branch spreads `$inc` and leaves `$set` intact — which is why
     * the failure looked intermittent rather than total.
     */
    const set = {
        channel,
        identifier,
        ...(channel === 'phone' ? { phone: identifier } : {}),
        codeHash,
        purpose,
        expiresAt,
        attempts: 0,
        lastSentAt: new Date(),
        providerRequestId: providerRequestId ?? null,
    };
    if (!continuing) set.sendCount = 1;

    const update = { $set: set, $unset: { lockedUntil: '' } };
    if (continuing) update.$inc = { sendCount: 1 };

    // `runValidators` is what turns a repeat of the bug above into a loud
    // failure at write time instead of a silent 401 minutes later: `codeHash`
    // and `expiresAt` are required, and an update that omits them now throws
    // here rather than inserting an unusable challenge.
    await Otp.updateOne({ channel, identifier }, update, {
        upsert: true,
        runValidators: true,
        setDefaultsOnInsert: true,
    });

    return { expiresAt };
}

/* ────────────────────────────── phone / WhatsApp ───────────────────────────── */

/**
 * Send a WhatsApp OTP. `purpose` is recorded but never used to decide whether an
 * account may be created — that decision belongs to the auth module, which reads
 * the database rather than trusting a request field.
 */
export async function sendPhoneOtp(rawPhone, purpose = 'login') {
    if (!isValidPhone(rawPhone)) {
        const err = new OtpThrottle('invalid_phone', 1, 'Enter a valid mobile number.');
        err.invalidIdentifier = true;
        throw err;
    }
    const identifier = normaliseIdentifier('phone', rawPhone);

    const existing = await Otp.findOne({ channel: 'phone', identifier });
    assertCanSend(existing);

    const code = generateCode();
    // Same ordering rule as email: MSG91 has to accept the message before a
    // challenge exists, so a failed send leaves nothing to be stuck on.
    const delivery = await sendWhatsAppOtp(normalisePhone(identifier), code, { purpose });
    const { expiresAt } = await persist('phone', identifier, code, purpose, delivery.requestId);

    return {
        channel: 'phone',
        identifier,
        expiresAt,
        expiresInSeconds: env.otp.ttlSeconds,
        resendAvailableInSeconds: env.otp.resendCooldownSeconds,
        ...devCodeFor(code),
    };
}

/* ───────────────────────────────── email ──────────────────────────────────── */

export function isValidEmail(value) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(value ?? '').trim());
}

/**
 * Is this the one email Meta App Review signs in with?
 *
 * Delegates to `utils/metaReview.js` rather than answering here, because the
 * onboarding state and the verification gate ask the same question and are
 * nowhere near this module. A bypass answered in three places is wider than
 * anyone intends.
 */
export function isMetaReviewIdentifier(identifier) {
    return isMetaReviewEmail(identifier);
}

/**
 * The sentence shown on the OTP screen, composed here rather than in the client.
 *
 * The code has to reach the browser — a reviewer who cannot see it cannot sign
 * in, which is the whole purpose. What is avoidable is the client knowing
 * *anything* else: it does not hold the review email, does not hold the code, and
 * does not decide when to show this. It renders a string the server chose to
 * send, for one request, for one address. So neither the address nor the code
 * appears anywhere in the frontend bundle.
 */
function metaReviewNotice() {
    return `Meta App Review: Use OTP ${env.metaReview.otp} to continue testing this application.`;
}

export async function sendEmailOtp(rawEmail, purpose = 'login') {
    if (!isValidEmail(rawEmail)) {
        const err = new OtpThrottle('invalid_email', 1, 'Enter a valid email address.');
        err.invalidIdentifier = true;
        throw err;
    }
    const identifier = normaliseIdentifier('email', rawEmail);

    const existing = await Otp.findOne({ channel: 'email', identifier });
    assertCanSend(existing);

    /**
     * ── The Meta App Review address ────────────────────────────────────────
     *
     * Two things differ for it, and only two: the code is the configured one
     * rather than a random one, and nothing is sent anywhere.
     *
     * Everything below this branch is shared with every other user — the same
     * `persist`, so the same bcrypt hash, the same TTL, the same resend counter,
     * and the same `verifyChannelOtp` with its attempt cap and lockout. The
     * review code is not "accepted specially"; it is a real challenge whose value
     * happens to be known. That matters because it means there is no second
     * verification path to get wrong.
     *
     * A resend re-enters here and derives the same code from configuration, so
     * the reviewer can press resend as often as the cooldown allows and the code
     * on screen stays correct. Nothing is sent on a resend either.
     */
    const isReview = isMetaReviewIdentifier(identifier);
    const code = isReview ? env.metaReview.otp : generateCode();

    if (isReview) {
        /*
          No `sendEmail`, and no mock log either.

          Skipping the log is the point, not an oversight: the mock branch below
          prints the code, and in a deployment running with INTEGRATION_MODE=mock
          that would put a working credential into the log stream for anything
          that ships logs onward. This line records that a review code was issued
          and deliberately does not contain it.
        */
        logger.info(`🔍 [META REVIEW] issued the configured review code for ${identifier} (${purpose}) — nothing sent`);
    } else if (isLiveMode()) {
        /**
         * Send first, persist second, deliberately.
         *
         * `sendEmail` throws on a delivery failure, so an email that never left
         * the building leaves no challenge behind either. The alternative
         * ordering produces the worst possible state: a user staring at "check
         * your inbox" with a valid code they will never receive, blocked from
         * resending by the cooldown that the failed attempt started.
         */
        await sendEmail(identifier, 'Your Marqueiver verification code', emailBody(code));
    } else {
        logger.info(`✉️  [MOCK EMAIL OTP] ${identifier} → ${code} (${purpose})`);
    }

    const { expiresAt } = await persist('email', identifier, code, purpose, null);

    return {
        channel: 'email',
        identifier,
        expiresAt,
        expiresInSeconds: env.otp.ttlSeconds,
        resendAvailableInSeconds: env.otp.resendCooldownSeconds,
        ...devCodeFor(code),
        /*
          Present for the review address only. Composed server-side so the client
          never holds the code or the address — see `metaReviewNotice`.
        */
        ...(isReview ? { reviewNotice: metaReviewNotice() } : {}),
    };
}

function emailBody(code) {
    const minutes = Math.ceil(env.otp.ttlSeconds / 60);

    return `
    <div style="
        margin:0;
        padding:40px 16px;
        background:#F7F5FA;
        font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;
    ">

      <!-- Main Email Card -->
      <div style="
          max-width:520px;
          margin:0 auto;
          background:#FFFFFF;
          border-radius:20px;
          overflow:hidden;
          border:1px solid #EEEAF2;
          box-shadow:0 8px 30px rgba(27,17,48,0.08);
      ">

        <!-- ==================== HEADER ==================== -->
        <div style="
            padding:30px 24px 26px;
            background:#FFFFFF;
            text-align:center;
            border-bottom:1px solid #EEEAF2;
        ">

          <!-- Security Tagline -->
          <div style="
              display:inline-block;
              padding:9px 16px;
              border-radius:999px;
              background:#FAF7FF;
              border:1px solid #E8DDF7;
              color:#49375F;
              font-family:Arial,sans-serif;
              font-size:11px;
              font-weight:700;
              letter-spacing:1px;
              line-height:1.4;
              text-transform:uppercase;
          ">
            🛡️&nbsp;&nbsp; INDIA’S SECURE CREATOR–BRAND MARKETPLACE
          </div>

        </div>


        <!-- ==================== EMAIL CONTENT ==================== -->
        <div style="
            padding:36px 32px 32px;
        ">

          <!-- Eyebrow -->
          <div style="
              display:inline-block;
              padding:6px 10px;
              border-radius:999px;
              background:#F3E8FF;
              color:#7C3AED;
              font-family:Arial,sans-serif;
              font-size:10px;
              font-weight:700;
              letter-spacing:0.8px;
              text-transform:uppercase;
              margin-bottom:16px;
          ">
            Email verification
          </div>


          <!-- Heading -->
          <h1 style="
              margin:0 0 10px;
              color:#1B1130;
              font-family:Arial,sans-serif;
              font-size:26px;
              line-height:1.25;
              font-weight:800;
              letter-spacing:-0.5px;
          ">
            Verify your email
          </h1>


          <!-- Description -->
          <p style="
              margin:0;
              color:#6B6480;
              font-family:Arial,sans-serif;
              font-size:14px;
              line-height:1.7;
          ">
            You're almost there. Use the verification code below
            to securely continue your account verification.
          </p>


          <!-- ==================== OTP BOX ==================== -->
          <div style="
              margin:28px 0 18px;
              padding:22px 16px;
              background:#F7F3FF;
              border:1px solid #E9DFFF;
              border-radius:16px;
              text-align:center;
          ">

            <div style="
                margin-bottom:8px;
                color:#8B819A;
                font-family:Arial,sans-serif;
                font-size:11px;
                font-weight:600;
                letter-spacing:1px;
                text-transform:uppercase;
            ">
              Verification code
            </div>

            <div style="
                color:#6D28D9;
                font-family:Arial,sans-serif;
                font-size:32px;
                line-height:1.2;
                font-weight:800;
                letter-spacing:9px;
                padding-left:9px;
            ">
              ${code}
            </div>

          </div>


          <!-- Expiry -->
          <p style="
              margin:0;
              text-align:center;
              color:#8B819A;
              font-family:Arial,sans-serif;
              font-size:12px;
              line-height:1.5;
          ">
            This code expires in
            <strong style="color:#5B526A;">
              ${minutes} minutes
            </strong>.
          </p>


          <!-- ==================== SECURITY NOTE ==================== -->
          <div style="
              margin-top:28px;
              padding:15px 16px;
              background:#FAFAFB;
              border-radius:12px;
              border:1px solid #EEEAF2;
          ">

            <p style="
                margin:0;
                color:#6B6480;
                font-family:Arial,sans-serif;
                font-size:12px;
                line-height:1.6;
            ">
              <strong style="color:#3A3147;">
                🔒 Keep your code private.
              </strong>
              We will never ask you to share your verification code.
            </p>

          </div>


          <!-- Ignore Message -->
          <p style="
              margin:24px 0 0;
              color:#9A93A5;
              font-family:Arial,sans-serif;
              font-size:11px;
              line-height:1.7;
          ">
            If you didn't request this verification code, you can safely
            ignore this email. No changes will be made to your account.
          </p>

        </div>


        <!-- ==================== FOOTER ==================== -->
        <div style="
            padding:22px 32px;
            border-top:1px solid #EEEAF2;
            text-align:center;
            background:#FCFBFD;
        ">

          <div style="
              color:#8B819A;
              font-family:Arial,sans-serif;
              font-size:11px;
              line-height:1.5;
          ">
            India's secure creator-brand marketplace
          </div>

          <div style="
              margin-top:10px;
              font-family:Arial,sans-serif;
              font-size:11px;
          ">
            <a
              href="mailto:hello@marqueiver.com"
              style="
                color:#7C3AED;
                text-decoration:none;
                font-weight:600;
              "
            >
              hello@marqueiver.com
            </a>
          </div>

          <div style="
              margin-top:12px;
              color:#B0A9B8;
              font-family:Arial,sans-serif;
              font-size:10px;
          ">
            © 2026 Marqueiver. All rights reserved.
          </div>

        </div>

      </div>

    </div>
    `;
}

/* ──────────────────────────────── verification ─────────────────────────────── */

/**
 * Check a code. Returns `{ ok: true }` or `{ ok: false, reason }` — never throws
 * on a wrong code, because a wrong code is an expected outcome of a working
 * system, not an error condition.
 *
 * A correct code deletes the challenge, so a code cannot be replayed. An
 * incorrect one increments the counter and, at the cap, sets a lockout that
 * outlives the code's own expiry.
 */
export async function verifyChannelOtp(channel, rawIdentifier, code) {
    const identifier = normaliseIdentifier(channel, rawIdentifier);
    if (!identifier) return { ok: false, reason: 'not_found' };

    const rec = await Otp.findOne({ channel, identifier });
    if (!rec) return { ok: false, reason: 'not_found' };

    /**
     * A record with no hash cannot verify anything. This should now be
     * unreachable — `persist()` writes the hash and the write is validated — but
     * a database can still hold rows written by an earlier build, and
     * `bcrypt.compare` against `undefined` throws, which would surface as a 500
     * on a correct code. Clear the unusable row and ask for a fresh one.
     */
    if (!rec.codeHash) {
        logger.warn(`OTP record for ${channel}:${identifier} has no codeHash — discarding`);
        await Otp.deleteOne({ _id: rec._id });
        return { ok: false, reason: 'not_found' };
    }

    const t = now();

    if (rec.isLocked(t)) {
        return {
            ok: false,
            reason: 'locked',
            retryAfterSeconds: Math.ceil((rec.lockedUntil.getTime() - t) / 1000),
        };
    }

    if (rec.isExpired(t)) return { ok: false, reason: 'expired' };

    if (rec.attempts >= env.otp.maxAttempts) {
        rec.lockedUntil = new Date(t + env.otp.lockoutSeconds * 1000);
        await rec.save();
        return { ok: false, reason: 'too_many_attempts', retryAfterSeconds: env.otp.lockoutSeconds };
    }

    // Count the guess before checking it, so a crash mid-verify cannot be used
    // to get a free attempt.
    rec.attempts += 1;
    await rec.save();

    const good = channel === 'phone' && env.msg91.verifyWith === 'msg91'
        ? (await verifyWhatsAppOtpWithProvider(identifier, code)).ok
        : await bcrypt.compare(String(code), rec.codeHash);

    if (good) {
        await Otp.deleteOne({ _id: rec._id });
        return { ok: true, channel, identifier, purpose: rec.purpose };
    }

    if (rec.attempts >= env.otp.maxAttempts) {
        rec.lockedUntil = new Date(t + env.otp.lockoutSeconds * 1000);
        await rec.save();
        return { ok: false, reason: 'too_many_attempts', retryAfterSeconds: env.otp.lockoutSeconds };
    }

    return {
        ok: false,
        reason: 'invalid',
        attemptsRemaining: Math.max(0, env.otp.maxAttempts - rec.attempts),
    };
}

/** Clear a challenge — used when an account action supersedes the verification. */
export async function clearOtp(channel, rawIdentifier) {
    const identifier = normaliseIdentifier(channel, rawIdentifier);
    if (identifier) await Otp.deleteOne({ channel, identifier });
}