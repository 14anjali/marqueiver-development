import dotenv from 'dotenv';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Load `.env` from the server package, not from wherever the process happened
 * to be started.
 *
 * `dotenv.config()` with no path resolves `.env` against `process.cwd()`. That
 * is fine when the server is started from `marqueiver-js/server`, and silently
 * loads *nothing* when it is started from the repository root, from
 * `marqueiver-js`, or by an IDE run configuration with a different working
 * directory — no error, no warning, just an app running entirely on defaults.
 * Anchoring the path to this file's own location removes that class of failure:
 * the same `.env` is read no matter where `npm run dev` is invoked from.
 *
 * `envFile` is exported so the boot diagnostics can state which file was
 * actually read, and whether it existed at all.
 */
const SERVER_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ENV_PATH = process.env.DOTENV_PATH ?? path.join(SERVER_ROOT, '.env');

/**
 * Under test, ignore the developer's `.env` entirely.
 *
 * Several tests assert on configuration — which provider variables are missing,
 * whether live mode is on. Reading the local `.env` made those assertions
 * depend on whose machine ran them: the suite passed on a laptop with no
 * credentials and failed on one with a Google secret set, for the same commit.
 * A suite whose result depends on ambient configuration cannot gate a deploy,
 * which matters here because undetected deploy drift is what has broken this
 * project's integrations repeatedly.
 *
 * Tests that need a specific value set it explicitly in `process.env`, which
 * still works — this only stops the *file* from leaking in. `DOTENV_PATH`
 * remains an escape hatch for pointing a test run at a fixture env file.
 *
 * `NODE_TEST_CONTEXT` is set by `node --test` itself, so this needs no change
 * to the npm scripts and works the same on Windows, where `NODE_ENV=test cmd`
 * is not valid shell syntax. Detecting the test runner directly also means the
 * isolation cannot be lost by someone editing the test script later.
 */
const SKIP_ENV_FILE = Boolean(
    (process.env.NODE_TEST_CONTEXT || process.env.NODE_ENV === 'test')
    && !process.env.DOTENV_PATH,
);

const result = SKIP_ENV_FILE ? { parsed: {} } : dotenv.config({ path: ENV_PATH });

export const envFile = {
    path: ENV_PATH,
    exists: fs.existsSync(ENV_PATH),
    // dotenv never overrides a variable already present in the real
    // environment, so a value set by the shell or the host wins over the file.
    loadedKeys: result.parsed ? Object.keys(result.parsed).length : 0,
    error: result.error ? String(result.error.message) : null,
};

const bool = (v, def = false) => v == null ? def : ['1', 'true', 'yes', 'on'].includes(v.toLowerCase());
;

/**
 * Read once, because two places reading the same variable with their own default
 * is how two settings drift apart. The review OTP below has to be exactly this
 * long or the code is unenterable.
 */
const OTP_LENGTH = Number(process.env.OTP_LENGTH ?? 6);

/**
 * Meta App Review — a fixed verification code for ONE configured email.
 *
 * ── Why this exists ─────────────────────────────────────────────────────────
 *
 * Meta's app reviewers have to be able to sign in to test the Facebook,
 * Instagram and YouTube integrations. They cannot receive a WhatsApp OTP on a
 * number they do not own, and they cannot read an inbox they do not have. So one
 * named email gets a known code.
 *
 * ── This is an authentication bypass, so it is gated three times ─────────────
 *
 * The mode must be on, the email must match exactly, and even then the code is
 * hashed, persisted, expired, attempt-capped and locked out exactly like a real
 * one — `otp.service.js` changes only where the code comes from and the fact
 * that nothing is sent. Nothing about verification is special-cased.
 *
 * ── Fail closed ─────────────────────────────────────────────────────────────
 *
 * `active` is false unless all three values are present AND the code is digits
 * of exactly `OTP_LENGTH`. That last check is not pedantry: the OTP input renders
 * exactly `OTP_LENGTH` boxes and the submit button stays disabled until they are
 * full, so a four-digit review code against a six-digit input produces a screen
 * the reviewer cannot get past — and no error explaining why. Half-configured is
 * therefore treated as off, and `server.js` warns at boot.
 *
 * ── Turn it off after the review ────────────────────────────────────────────
 *
 * Whoever knows the email can read the code off the screen. That is the entire
 * point of the feature, so it cannot be mitigated by hiding it — it is mitigated
 * by the account being a single disposable Creator with no elevated access, and
 * by `META_REVIEW_MODE` going back to false once Meta has finished.
 */
const metaReview = (() => {
    /**
     * Surrounding quotes are stripped before anything else is decided.
     *
     * `.env` files are parsed by dotenv, which removes quotes — but a variable
     * set in a hosting dashboard is not, so typing `"123456"` into the field
     * stores the quote characters literally. The value then fails the digits
     * check, the mode silently stays off, and the reviewer is sent an ordinary
     * OTP to an inbox nobody can open. There is nothing on screen to explain it,
     * which makes this the single most likely way to lose a review cycle.
     *
     * Two kinds of quote, because both get typed.
     */
    const unquote = (v) => String(v ?? '').trim().replace(/^["']|["']$/g, '').trim();

    const rawMode = unquote(process.env.META_REVIEW_MODE);
    // Lower-cased to match `normaliseIdentifier('email', …)` exactly. A
    // configured address that differs only in case must still match.
    const email = unquote(process.env.META_REVIEW_EMAIL).toLowerCase();
    const otp = unquote(process.env.META_REVIEW_OTP);

    const TRUTHY = ['1', 'true', 'yes', 'on'];
    const FALSY = ['', '0', 'false', 'no', 'off'];
    const modeWord = rawMode.toLowerCase();
    const enabled = TRUTHY.includes(modeWord);

    /*
      A mode value that is neither truthy nor falsy is a typo, not a decision.
      It must not read as "off" silently: somebody set the variable on purpose,
      and the whole feature is now doing nothing.
    */
    const modeUnrecognised = !enabled && !FALSY.includes(modeWord);

    const codeIsUsable = new RegExp(`^\\d{${OTP_LENGTH}}$`).test(otp);
    const active = enabled && Boolean(email) && codeIsUsable;

    /** Whether anything was configured at all — decides if silence is correct. */
    const anySet = Boolean(rawMode || email || otp);

    /**
     * Why it is off, for the boot warning. Never contains the code.
     *
     * Reported whenever something was set and the mode is not active, rather
     * than only when the mode parsed as on — the previous version said nothing
     * at all for a quoted `"true"`, which is precisely the case that needs a
     * message.
     */
    let misconfigured = null;
    if (!active && anySet) {
        if (modeUnrecognised) misconfigured = `META_REVIEW_MODE is "${rawMode}" — expected true or false`;
        else if (!enabled) misconfigured = 'META_REVIEW_MODE is not set to true';
        else if (!email) misconfigured = 'META_REVIEW_EMAIL is not set';
        else misconfigured = `META_REVIEW_OTP must be exactly ${OTP_LENGTH} digits`;
    }

    return { enabled, email, otp, active, misconfigured };
})();

export const env = {
    nodeEnv: process.env.NODE_ENV ?? 'development',
    port: Number(process.env.PORT ?? 4000),
    clientUrl: process.env.CLIENT_URL ?? 'http://localhost:5173',
    apiUrl: process.env.API_URL ?? 'http://localhost:4000',
    mongoUri: process.env.MONGO_URI ?? 'mongodb://127.0.0.1:27017/marqueiver',
    useMemoryDb: bool(process.env.USE_MEMORY_DB,false),
    atlasRegion: process.env.ATLAS_REGION ?? 'ap-south-1',
    appRegion: process.env.APP_REGION ?? 'ap-south-1',
    jwt: {
        accessSecret: process.env.JWT_ACCESS_SECRET ?? 'dev_access_secret',
        refreshSecret: process.env.JWT_REFRESH_SECRET ?? 'dev_refresh_secret',
        accessTtl: process.env.JWT_ACCESS_TTL ?? '15m',
        refreshTtl: process.env.JWT_REFRESH_TTL ?? '30d',
    },
    /**
     * OTP lifecycle. These are policy-shaped numbers, not magic constants: a
     * code that never expires, or that can be guessed indefinitely, is not a
     * verification. All four are enforced in otp.service.js and surfaced to the
     * client as distinct error codes so the UI can say what actually happened.
     */
    otp: {
        ttlSeconds: Number(process.env.OTP_TTL_SECONDS ?? 300),
        length: OTP_LENGTH,
        maxAttempts: Number(process.env.OTP_MAX_ATTEMPTS ?? 5),
        resendCooldownSeconds: Number(process.env.OTP_RESEND_COOLDOWN_SECONDS ?? 30),
        maxResends: Number(process.env.OTP_MAX_RESENDS ?? 3),
        lockoutSeconds: Number(process.env.OTP_LOCKOUT_SECONDS ?? 900),
    },

    /** Meta App Review test login — see the block above this object. */
    metaReview,
    /** Kept for backward compatibility with existing callers. */
    otpTtlSeconds: Number(process.env.OTP_TTL_SECONDS ?? 300),

    /**
     * Whether a collaboration requires BOTH a verified mobile and a verified
     * email (Policy V2 clause 13.1), or just one verified identity.
     *
     * Off by default, which matches what signup promises: any one of Google,
     * email OTP or WhatsApp OTP creates a usable account. Turn it on when the
     * policy owner confirms 13.1 should bind — it gates deal and payment
     * actions only, never sign-in, so a user who hits it can still reach their
     * account and add the second channel.
     */
    requireDualVerification: bool(process.env.REQUIRE_DUAL_VERIFICATION, false),

    /**
     * MSG91 — WhatsApp OTP delivery. Phone verification runs over WhatsApp only;
     * there is deliberately no SMS fallback, because a silent downgrade to SMS
     * would send a verification code over a channel the product does not claim
     * to use. Missing credentials in live mode fail loudly instead.
     *
     * `verifyWith` decides who owns the OTP lifecycle:
     *   'local'  (default) — we generate the code, MSG91 delivers it, and expiry,
     *                        attempt caps and resend limits are enforced here.
     *   'msg91'            — MSG91 generates and verifies; we hold only the
     *                        request state.
     * Local is the default because the lifecycle rules above are ours to
     * enforce and must behave identically in mock and live mode.
     */
    msg91: {
        authKey: process.env.MSG91_AUTH_KEY ?? '',

        /**
         * Delivery now runs on the WhatsApp outbound-message API, which
         * addresses a template by NAME, not by the numeric id the older
         * `/otp` endpoint took. `templateId` is gone rather than left unused:
         * two template settings in the environment, one of which does nothing,
         * is how a deployment ends up configuring the wrong one.
         */
        templateName: process.env.MSG91_WHATSAPP_TEMPLATE_NAME ?? 'marqueiver_otp_verify',
        /** The WhatsApp business number registered with MSG91, digits only. */
        integratedNumber: process.env.MSG91_WHATSAPP_NUMBER ?? '',
        /** Must match the language the template was approved in. */
        templateLanguage: process.env.MSG91_WHATSAPP_TEMPLATE_LANG ?? 'en',
        /** Optional; only some MSG91 accounts require a namespace. */
        templateNamespace: process.env.MSG91_WHATSAPP_NAMESPACE ?? '',

        /** Where the outbound-message API lives — a different host from below. */
        whatsappUrl: process.env.MSG91_WHATSAPP_URL
            ?? 'https://api.msg91.com/api/v5/whatsapp/whatsapp-outbound-message/bulk/',

        /** Still used by the provider-side verify/retry endpoints only. */
        baseUrl: process.env.MSG91_BASE_URL ?? 'https://control.msg91.com/api/v5',
        verifyWith: (process.env.MSG91_VERIFY_WITH ?? 'local').toLowerCase(),
        defaultCountryCode: process.env.DEFAULT_COUNTRY_CODE ?? '91',
        timeoutMs: Number(process.env.MSG91_TIMEOUT_MS ?? 10_000),
    },

    /**
     * Google Sign-In. `clientId` is the audience every id_token is checked
     * against — without it a token minted for any other Google app would be
     * accepted, so live mode refuses to verify when it is unset.
     */
    googleAuth: {
        clientId: process.env.GOOGLE_CLIENT_ID ?? '',
        clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? '',
        redirectUri: process.env.GOOGLE_REDIRECT_URI
            ?? `${process.env.API_URL ?? 'http://localhost:4000'}/api/auth/google/callback`,
    },

    integrationMode: (process.env.INTEGRATION_MODE ?? 'mock'),
    aiProvider: (process.env.AI_PROVIDER ?? 'live'),
    emailProvider: process.env.EMAIL_PROVIDER ?? 'resend',
emailFrom: process.env.EMAIL_FROM ?? 'onboarding@resend.dev',
resendApiKey: process.env.RESEND_API_KEY ?? '',

    /**
     * Where a "Still have a question?" enquiry from the public FAQ is delivered.
     *
     * It defaults to the address the product already shows people rather than
     * to an empty string: an unset destination would make the contact form fail
     * on a setting nobody knew existed, and the failure would look like the
     * email provider being down.
     */
    supportEmail: process.env.SUPPORT_EMAIL ?? 'support@marqueiver.com',
    storageProvider: (process.env.STORAGE_PROVIDER ?? 'mock'),
    twilio: {
        sid: process.env.TWILIO_ACCOUNT_SID ?? '',
        token: process.env.TWILIO_AUTH_TOKEN ?? '',
        verifySid: process.env.TWILIO_VERIFY_SID ?? '',
        whatsappFrom: process.env.TWILIO_WHATSAPP_FROM ?? '',
        smsFrom: process.env.TWILIO_SMS_FROM ?? '',
    },
    cashfree: {
        clientId: process.env.CASHFREE_CLIENT_ID ?? '',
        clientSecret: process.env.CASHFREE_CLIENT_SECRET ?? '',
        apiVersion: process.env.CASHFREE_API_VERSION ?? '2023-08-01',
        mode: process.env.CASHFREE_MODE ?? 'sandbox', // sandbox | production
        webhookSecret: process.env.CASHFREE_WEBHOOK_SECRET ?? '',
        // Cashfree Payouts is a separate product/credential pair from the
        // Payment Gateway above — used for creator wallet withdrawals.
        payoutClientId: process.env.CASHFREE_PAYOUT_CLIENT_ID ?? '',
        payoutClientSecret: process.env.CASHFREE_PAYOUT_CLIENT_SECRET ?? '',
    },
    openaiKey: process.env.OPENAI_API_KEY ?? '',
    geminiKey: process.env.GEMINI_API_KEY ?? '',
  facebook: {
    appId: process.env.FACEBOOK_APP_ID ?? '',
    appSecret: process.env.FACEBOOK_APP_SECRET ?? '',
    graphVersion: process.env.FACEBOOK_GRAPH_VERSION ?? 'v23.0',
    redirectUri: process.env.FACEBOOK_REDIRECT_URI ?? '',

    /**
     * Facebook Login **for Business** configuration id.
     *
     * Set this only if the app uses Login for Business, where the dashboard
     * configuration carries the permission list and the OAuth dialog takes
     * `config_id` — `scope` is ignored in that flow, so sending it yields a
     * consent screen that grants nothing and Page calls that then fail with
     * "permission missing", which reads like a permissions bug rather than the
     * configuration mistake it is.
     *
     * Leave empty for classic Facebook Login and the scope list in
     * facebook.service.js is used instead.
     */
    configId: process.env.FACEBOOK_CONFIG_ID ?? '',
  },

  /**
   * Meta Graph credentials for `meta.service.js` (`fetchSocialStats`).
   *
   * This block did not exist, and `meta.service.js` line 9 read
   * `env.meta.appId` regardless — which is the Render boot crash:
   *
   *   if (env.integrationMode === 'mock' || !env.meta.appId)
   *
   * `||` short-circuits, so with INTEGRATION_MODE unset (it defaults to 'mock')
   * the left side is true and the right side is never evaluated. Every local run
   * and every test therefore passed over a line that could not work. Render sets
   * INTEGRATION_MODE=live, the left side became false, and reading `.appId` off
   * `undefined` threw before the HTTP server was ever created.
   *
   * No new Render variable is introduced here: `fetchSocialStats` talks to the
   * Meta Graph API, and the Meta app credentials this project already
   * configures are the Facebook ones. Deriving the value keeps one source of
   * truth rather than adding a second pair that could drift out of step with it.
   */
  get meta() {
    return { appId: this.facebook.appId, appSecret: this.facebook.appSecret };
  },
    instagram: {
        appId: process.env.INSTAGRAM_APP_ID ?? '',
  appSecret: process.env.INSTAGRAM_APP_SECRET ?? '',
        /**
         * Version prefix for graph.instagram.com, e.g. 'v23.0'.
         *
         * Defaults to a CURRENT version, and that default is the change.
         *
         * The history matters, because two failures were read as one. `/v22.0/me`
         * failed, so the version was removed; the unversioned `/me` then failed
         * too, and that was taken to mean "versioning is not the problem". It
         * does not mean that. v22.0 is old enough to have been retired, and a
         * retired version and an unroutable path return the *same* code-100
         * `Unsupported request - method type: get`. So "an old version fails"
         * plus "unversioned fails" says nothing at all about whether a current
         * version works — and a current one was never tried.
         *
         * `graphCandidates()` tries this version first and keeps the unversioned
         * path as a fallback, so the previously-tested behaviour is still
         * reachable: if v23.0 is wrong the request degrades to exactly what it
         * does today, with a logged warning naming the version that was
         * rejected. There is no path where this default makes things worse.
         *
         * Set INSTAGRAM_GRAPH_VERSION='' to force unversioned only.
         */
        graphVersion: (process.env.INSTAGRAM_GRAPH_VERSION ?? 'v23.0').trim().replace(/^\/+|\/+$/g, ''),
        redirectUri: process.env.INSTAGRAM_REDIRECT_URI
            ?? `${process.env.API_URL ?? 'http://localhost:4000'}/api/auth/instagram/callback`,

        /**
         * Run the token diagnostics when a profile read fails.
         *
         * **On by default**, deliberately. This was opt-in behind
         * INSTAGRAM_DIAGNOSTICS=1 for two releases, and in both the connect was
         * retried without the flag set — so the failure reproduced and produced
         * no evidence, and the next step was another guess. Diagnostics nobody
         * remembers to switch on are diagnostics that do not exist.
         *
         * The cost is bounded and paid only on a path that has already failed:
         * a handful of extra requests on a connect that was going to error
         * anyway. Set INSTAGRAM_DIAGNOSTICS=0 to silence it once the
         * integration is healthy.
         */
        diagnostics: bool(process.env.INSTAGRAM_DIAGNOSTICS, true),
    },
  
    google: {
       clientId: process.env.YOUTUBE_CLIENT_ID?? '',
  clientSecret: process.env.YOUTUBE_CLIENT_SECRET ?? '',
  redirectUri:
    process.env.YOUTUBE_REDIRECT_URI ??
    `${process.env.API_URL ?? 'http://localhost:4000'}/api/auth/youtube/callback`,
    },
};
/**
 * Proposal §4.1: "a region mismatch was the biggest performance incident in the
 * current system; we will not repeat it." We warn loudly rather than crash.
 */
export function assertRegionAlignment(logger) {
    if (env.atlasRegion !== env.appRegion) {
        logger.warn(`⚠  REGION MISMATCH: APP_REGION=${env.appRegion} but ATLAS_REGION=${env.atlasRegion}. ` +
            `Cross-region DB latency will hurt every request. Align these before production.`);
    }
}