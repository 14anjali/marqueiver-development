import { z } from 'zod';
import bcrypt from 'bcryptjs';
import { catchAsync, ApiError } from '../../utils/apiError.js';
import { ok, created } from '../../utils/respond.js';
import { env } from '../../config/env.js';
import {
    sendPhoneOtp,
    sendEmailOtp,
    verifyChannelOtp,
    normaliseIdentifier,
    isValidEmail,
    OtpThrottle,
} from '../../services/otp.service.js';
import { isValidPhone, msg91ConfigStatus } from '../../services/msg91.service.js';
import { emailConfigStatus } from '../../services/email.service.js';
import {
    verifyIdToken, buildAuthUrl, exchangeCode, signState, verifyState, googleConfigStatus,
} from '../../services/googleAuth.service.js';
import {
    signVerification, verifyVerification, verifyRefresh, signAccess, signRefresh,
} from '../../utils/tokens.js';
import { User } from '../../models/index.js';
import {
    ROLES,
    findAccountFor,
    identifierTaken,
    assertCanAuthenticate,
    requiredPoliciesFor,
    outstandingPoliciesFor,
    recordPolicyAcceptances,
    assertPoliciesAccepted,
    createAccount,
    linkIdentity,
    buildSession,
    resolveNextStep,
    userView,
} from './auth.service.js';
import { policySummary, POLICY_BY_SLUG } from '../policies/policyCatalog.js';

/**
 * Authentication.
 *
 * The shape of this module is the point of the rebuild, so it is worth stating
 * plainly. Verification and account identity are separate steps:
 *
 *     verify an identity  ──►  verificationToken  ──►  /login   (role from DB)
 *                                                 └──►  /signup  (role + policies)
 *
 * The token proves "this server watched this identity get verified a moment
 * ago". It carries no role and no user id. Login therefore *cannot* be told a
 * role — it looks the account up and reads the stored one. Signup takes a role
 * because it is creating the account, and refuses to finish until the policies
 * required for that role have been accepted.
 *
 * The previous implementation took `role` on every verify call and did
 * find-or-create in one step, which meant a login request could create an
 * account, and the role on a returning user's session came from whatever the
 * login form happened to have selected.
 */

/* ─────────────────────────────── error mapping ─────────────────────────────── */

/** OTP failures, as things a person can act on. */
function otpFailure(result) {
    switch (result.reason) {
        case 'expired':
            return new ApiError(401, 'OTP_EXPIRED', 'That code has expired. Request a new one.');
        case 'too_many_attempts':
            return new ApiError(429, 'OTP_TOO_MANY_ATTEMPTS',
                'Too many incorrect codes. Try again in a few minutes.',
                { retryAfterSeconds: result.retryAfterSeconds });
        case 'locked':
            return new ApiError(429, 'OTP_LOCKED',
                'Verification is temporarily locked for this number. Try again later.',
                { retryAfterSeconds: result.retryAfterSeconds });
        case 'not_found':
            return new ApiError(401, 'OTP_NOT_FOUND', 'No code is waiting to be verified. Request a new one.');
        default:
            return new ApiError(401, 'OTP_INVALID', 'That code is not correct.',
                { attemptsRemaining: result.attemptsRemaining });
    }
}

/** Send-side throttling, as things a person can act on. */
function sendFailure(err) {
    if (!(err instanceof OtpThrottle)) return err;
    if (err.invalidIdentifier)
        return new ApiError(400, err.reason === 'invalid_email' ? 'INVALID_EMAIL' : 'INVALID_PHONE', err.message);
    if (err.reason === 'cooldown')
        return new ApiError(429, 'OTP_COOLDOWN', err.message, { retryAfterSeconds: err.retryAfterSeconds });
    if (err.reason === 'too_many_resends')
        return new ApiError(429, 'OTP_TOO_MANY_RESENDS', err.message, { retryAfterSeconds: err.retryAfterSeconds });
    return new ApiError(429, 'OTP_LOCKED', err.message, { retryAfterSeconds: err.retryAfterSeconds });
}

function readVerification(token) {
    try {
        return verifyVerification(token);
    } catch {
        throw new ApiError(401, 'VERIFICATION_EXPIRED',
            'Your verification has expired. Please verify again.');
    }
}

/* ──────────────────────────── step 1: send a code ──────────────────────────── */

const purpose = z.enum(['signup', 'login'])

export const sendPhoneOtpSchema = z.object({
    phone: z.string().min(6).max(20),
    purpose,
});

/**
 * WhatsApp OTP via MSG91. `purpose` shapes the copy the client shows; it does
 * not decide anything, because whether an account exists is a database question.
 * The answer is returned so the UI can say "welcome back" or "let's get you set
 * up" on the very next screen instead of after verification.
 */


export const requestPhoneOtp = catchAsync(async (req, res) => {
  const { phone } = req.body;

  if (!isValidPhone(phone)) {
    throw new ApiError(
      400,
      'INVALID_PHONE',
      'Enter a valid mobile number.'
    );
  }

  const identifier = normaliseIdentifier('phone', phone);

  // CHECK ACCOUNT FIRST
  const accountExists = await identifierTaken('phone', identifier);

  // SIGNUP + EXISTING ACCOUNT → STOP HERE
  if (req.body.purpose === 'signup' && accountExists) {
    throw new ApiError(
      409,
      'ACCOUNT_ALREADY_EXISTS',
      'An account already exists with this mobile number. Please log in instead.'
    );
  }

  // LOGIN + NON-EXISTING ACCOUNT
  if (req.body.purpose === 'login' && !accountExists) {
    throw new ApiError(
      404,
      'ACCOUNT_NOT_FOUND',
      'No Marqueiver account found with this phone number. Please sign up first.'
    );
  }

  // OTP IS SENT ONLY AFTER ALL CHECKS PASS
  let result;

  try {
    result = await sendPhoneOtp(phone, req.body.purpose);
  } catch (err) {
    throw sendFailure(err);
  }

  ok(res, {
    channel: 'phone',
    sentTo: maskPhone(identifier),
    accountExists,
    expiresInSeconds: result.expiresInSeconds,
    resendAvailableInSeconds: result.resendAvailableInSeconds,
    ...(result.devCode ? { devCode: result.devCode } : {}),
  });
});



export const sendEmailOtpSchema = z.object({
    email: z.string().min(3).max(200),
    purpose,
});


export const requestEmailOtp = catchAsync(async (req, res) => {
    const { email } = req.body;

    if (!isValidEmail(email)) {
        throw new ApiError(
            400,
            'INVALID_EMAIL',
            'Enter a valid email address.'
        );
    }

    // Normalize email and check account before sending OTP
    const identifier = normaliseIdentifier('email', email);
    const accountExists = await identifierTaken('email', identifier);

    // Login: account must already exist
    if (req.body.purpose === 'login' && !accountExists) {
        throw new ApiError(
            404,
            'ACCOUNT_NOT_FOUND',
            'No Marqueiver account found with this email. Please sign up first.'
        );
    }

    // Signup: account must not already exist
    if (req.body.purpose === 'signup' && accountExists) {
        throw new ApiError(
            409,
            'ACCOUNT_ALREADY_EXISTS',
            'An account already exists with this email. Please log in instead.'
        );
    }

    let result;

    try {
        result = await sendEmailOtp(email, req.body.purpose);
    } catch (err) {
        throw sendFailure(err);
    }

    ok(res, {
        channel: 'email',
        sentTo: maskEmail(identifier),
        accountExists,
        expiresInSeconds: result.expiresInSeconds,
        resendAvailableInSeconds: result.resendAvailableInSeconds,
        ...(result.devCode ? { devCode: result.devCode } : {}),

        /*
          Meta App Review only. A finished sentence, not the raw code in a field
          of its own — the client renders it and knows nothing else, so neither
          the review address nor the code lives in the frontend bundle. Absent
          from every other response, including this same endpoint called with any
          other email. See `isMetaReviewIdentifier` in services/otp.service.js.
        */
        ...(result.reviewNotice ? { reviewNotice: result.reviewNotice } : {}),
    });
});



/* ─────────────────────── step 2: verify → verification token ────────────────── */

export const verifyOtpSchema = z.object({
    channel: z.enum(['phone', 'email']),
    identifier: z.string().min(3).max(200),
    code: z.string().min(4).max(8),
});

/**
 * Verify a code and hand back a verification token.
 *
 * Note what is *not* here: no role, no account creation, no session. This
 * endpoint answers exactly one question — was this identity verified — and
 * reports whether an account already exists so the client knows whether to go on
 * to /login or /signup.
 */
export const verifyOtp = catchAsync(async (req, res) => {
    const { channel, identifier, code } = req.body;

    const result = await verifyChannelOtp(channel, identifier, code);
    if (!result.ok) throw otpFailure(result);

    const normalised = normaliseIdentifier(channel, identifier);
    const account = await findAccountFor({ channel, identifier: normalised });

    ok(res, {
        verificationToken: signVerification({ channel, identifier: normalised }),
        accountExists: Boolean(account),
        // The role is deliberately *not* returned for a non-existent account.
        // For an existing one it is a convenience for the UI's copy only; the
        // session that follows re-reads it from the database.
        role: account?.role ?? null,
        authProviders: account?.authProviders ?? [],
    });
});

/* ──────────────────────────────── Google ───────────────────────────────────── */

export const googleIdTokenSchema = z.object({ idToken: z.string().min(20) });

/** Google Identity Services in the browser: an id_token, verified server-side. */
export const googleVerify = catchAsync(async (req, res) => {
    const identity = await verifyIdToken(req.body.idToken);
    const account = await findAccountFor({
        channel: 'google', identifier: identity.email, googleId: identity.googleId,
    });

    ok(res, {
        verificationToken: signVerification({
            channel: 'google',
            identifier: identity.email,
            provider: 'google',
            googleId: identity.googleId,
            name: identity.name,
        }),
        accountExists: Boolean(account),
        role: account?.role ?? null,
        email: identity.email,
        name: identity.name,
    });
});

/**
 * Redirect flow. `intent` and `role` ride in a signed `state` so the callback
 * knows which flow it is completing without trusting a query parameter, and so a
 * replayed callback cannot be steered into a different one.
 */
export const googleStart = catchAsync(async (req, res) => {
    const intent = req.query.intent === 'signup' ? 'signup' : 'login';
    const role = ROLES.includes(req.query.role) ? req.query.role : null;
    res.redirect(buildAuthUrl(signState({ intent, role })));
});

/**
 * Google returns here. The result is handed to the frontend as a short-lived
 * verification token in the URL fragment — a fragment, not a query string, so it
 * never reaches the server logs or a Referer header of any page the user visits
 * next.
 */
export const googleCallback = catchAsync(async (req, res) => {
    const back = (params) => res.redirect(`${env.clientUrl}/auth/google/callback#${new URLSearchParams(params)}`);

    if (req.query.error) return back({ error: 'GOOGLE_CANCELLED' });
    if (!req.query.code) return back({ error: 'GOOGLE_NO_CODE' });

    let state;
    try {
        state = verifyState(req.query.state);
    } catch {
        return back({ error: 'GOOGLE_STATE_INVALID' });
    }

    let identity;
    try {
        identity = await exchangeCode(req.query.code);
    } catch (err) {
        return back({ error: err?.code ?? 'GOOGLE_FAILED', message: err?.message ?? '' });
    }

    const account = await findAccountFor({
        channel: 'google', identifier: identity.email, googleId: identity.googleId,
    });

    return back({
        verificationToken: signVerification({
            channel: 'google',
            identifier: identity.email,
            provider: 'google',
            googleId: identity.googleId,
            name: identity.name,
        }),
        accountExists: String(Boolean(account)),
        intent: state.intent,
        ...(state.role ? { role: state.role } : {}),
        email: identity.email,
        ...(identity.name ? { name: identity.name } : {}),
    });
});

/* ─────────────────────────────── step 3a: login ────────────────────────────── */

/**
 * `.strict()` matters here.
 *
 * Zod strips unknown keys by default, so without it a client could POST
 * `{ verificationToken, role: 'brand' }`, the role would be silently discarded,
 * and the client would have no way to know its intent was ignored. Strict turns
 * that into a 400: the request is refused outright, which is a much clearer
 * contract than "we quietly did something else". Either way no role can be
 * honoured — this makes the refusal visible rather than implicit.
 */
export const loginSchema = z.object({
    verificationToken: z.string().min(20),
}).strict();

/**
 * Log in with a verified identity.
 *
 * There is no `role` field on this request, and there is nowhere for one to be
 * accepted. The account is found, its enforcement state checked, its stored role
 * read, and the session is issued with a server-computed destination.
 */
export const login = catchAsync(async (req, res) => {
    const verification = readVerification(req.body.verificationToken);
    const user = await findAccountFor(verification);

    if (!user) {
        throw new ApiError(404, 'ACCOUNT_NOT_FOUND',
            'We could not find an account for that. Create one to get started.',
            { channel: verification.channel, identifier: verification.identifier });
    }

    assertCanAuthenticate(user);

    // A returning user who signed up by phone and is now signing in with Google
    // gets the identity linked, which is how an account reaches the mobile+email
    // verification Policy 13.1 requires.
    await linkIdentity(user, verification);

    ok(res, await buildSession(user));
});

/* ──────────────────────────── admin password login ─────────────────────────── */

/**
 * Sign in an administrator with an email and a password.
 *
 * ── Why this is a route of its own ──────────────────────────────────────────
 *
 * Everybody else on Marqueiver signs in by proving an identity — a WhatsApp
 * code, an email code, or Google — and exchanging that proof for a session.
 * There is no password anywhere in that flow, and there must not be one: a
 * password route reachable by a creator or a brand would be a second, weaker
 * way into every account on the platform, and it would be weaker precisely
 * because passwords are reused, phished and guessed in ways a one-time code is
 * not.
 *
 * So this is separate, and it refuses any account that is not an admin. That
 * refusal is the whole reason the route exists apart rather than as a branch
 * inside `login` with a role check bolted on — a check inside a shared handler
 * is one refactor away from being skipped.
 *
 * ── What is reused ──────────────────────────────────────────────────────────
 *
 * Everything after the credential is checked. `assertCanAuthenticate` applies
 * the same Policy 12 enforcement ladder, `buildSession` issues the same JWT
 * pair through the same `issueTokens`, and the response has the same shape as
 * every other session. This adds a way to prove who you are; it does not add a
 * second session system.
 *
 * ── Why every rejection reads the same ──────────────────────────────────────
 *
 * Unknown email, wrong password, not an admin, awaiting approval — one message
 * for all of them. Distinct errors here would turn the endpoint into an oracle:
 * "that address exists", "that address is an admin", "that admin is pending".
 * Admin addresses are the most valuable thing an attacker could enumerate on
 * this platform, so the endpoint answers nothing.
 *
 * The dummy hash comparison exists for the same reason. Returning early on an
 * unknown email would make the failure measurably faster than a wrong password,
 * and timing answers the question the message refuses to.
 */
export const adminLoginSchema = z.object({
    email: z.string().trim().toLowerCase().min(3).max(200),
    password: z.string().min(1).max(200),
}).strict();

/**
 * A real bcrypt hash of a value nobody has. Compared against when no account is
 * found so that the work done — and therefore the time taken — matches the
 * wrong-password path.
 */
const DUMMY_HASH = '$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy';

export const adminLogin = catchAsync(async (req, res) => {
    const { email, password } = req.body;

    const refuse = () => new ApiError(
        401,
        'ADMIN_LOGIN_FAILED',
        'Those details do not match an admin account.',
    );

    const user = await User.findOne({ email, deletedAt: { $exists: false } });

    if (!user) {
        await bcrypt.compare(password, DUMMY_HASH);
        throw refuse();
    }

    /*
      Checked before the password, and reported identically afterwards. Doing it
      in this order means a non-admin account's password is never even tested
      here, which keeps this route incapable of authenticating one.
    */
    const isAdmin = user.role === 'admin';
    const passwordOk = isAdmin
        ? await user.checkPassword(password)
        : (await bcrypt.compare(password, DUMMY_HASH), false);

    if (!isAdmin || !passwordOk) throw refuse();

    /*
      A self-signed-up admin awaiting a super admin's approval is refused a
      session, not merely refused the admin routes. `requireApprovedAdmin`
      already blocks every `/admin` route, so letting them in would only produce
      a signed-in account that can reach nothing.
    */
    if (user.adminApprovalStatus === 'pending' || user.adminApprovalStatus === 'rejected') {
        throw refuse();
    }

    // Policy 12 — the same enforcement ladder as every other sign-in. This one
    // does report its reason: the account is real, its holder knows the
    // password, and "suspended" is something they need to be told.
    assertCanAuthenticate(user);

    /*
      The level is read from the document that was just loaded. Nothing in the
      request influences it — the schema is `.strict()` and carries only an email
      and a password, so there is no field for a role to arrive in even by
      accident.
    */
    ok(res, await buildSession(user));
});

/* ────────────────────────────── step 3b: signup ────────────────────────────── */

export const signupRequirementsSchema = z.object({});

/**
 * What a given role has to accept, before the user has committed to anything.
 * The signup form renders exactly this list — so the Creator Policy is shown to
 * creators, the Brand Policy to brands, and neither to the other, because both
 * the form and the gate below read the same source.
 */
export const signupRequirements = catchAsync(async (req, res) => {
    const role = req.query.role;
    if (!ROLES.includes(role))
        throw ApiError.badRequest('role must be "creator" or "brand"');

    const required = await requiredPoliciesFor(role);
    ok(res, {
        role,
        policies: required.map((p) => {
            const doc = POLICY_BY_SLUG.get(p.slug);
            return { ...(doc ? policySummary(doc) : {}), ...p };
        }),
        primary: required.filter((p) => p.signupPrimary).map((p) => p.slug),
        minimumAge: 18,
    });
});

export const signupSchema = z.object({
    verificationToken: z.string().min(20),
    role: z.enum(['creator', 'brand']),
    /**
     * Policy 1.3 — 18+ is a condition of eligibility, declared here.
     *
     * Creators only. A brand account is a company, and the signup form has never
     * asked a company for a date of birth — but this schema required one from
     * both roles, and it is `.strict()`. So every brand signup was rejected with
     * a 422 naming a field that is not on the form and never was:
     *
     *     dob: Required
     *     ageDeclared18Plus: You must confirm you are 18 or over.
     *
     * Nothing on the brand path could satisfy it, so brand registration was
     * simply closed. Enforced per role below rather than on every request.
     */
    dob: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter your date of birth').optional(),
    ageDeclared18Plus: z.literal(true, {
        errorMap: () => ({ message: 'You must confirm you are 18 or over.' }),
    }).optional(),
    /** Policy 24 — the exact policy set the user was shown and accepted. */
    acceptedPolicies: z.array(z.string()).min(1),
    profile: z.object({
        displayName: z.string().max(120).optional(),
        companyName: z.string().max(120).optional(),
        website: z.string().max(200).optional(),
        industry: z.string().max(80).optional(),
        city: z.string().max(80).optional(),
        categories: z.array(z.string().max(40)).max(8).optional(),
    }).strict().optional(),
}).strict().superRefine((body, ctx) => {
    // The requirement is real, it is just role-specific. Raised as a field error
    // on `dob` so the creator form highlights the control rather than showing a
    // form-level message next to a field that looks fine.
    if (body.role !== 'creator') return;
    if (!body.dob) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['dob'], message: 'Enter your date of birth' });
    }
    if (body.ageDeclared18Plus !== true) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['ageDeclared18Plus'],
            message: 'You must confirm you are 18 or over.',
        });
    }
});

/**
 * Create the account.
 *
 * The order matters and is enforced, not merely intended:
 *   1. the identity must be verified (verification token),
 *   2. the user must be 18 or over (Policy 1.3),
 *   3. the policies required *for that role* must have been accepted (Policy 24),
 *   4. only then does the account exist,
 *   5. and the acceptance rows are written immediately, against the versions the
 *      server resolved — not the versions the client claimed.
 *
 * If step 5 fails the account is removed again, because an account that exists
 * with no consent record is precisely the state Policy 24 is meant to prevent.
 */
export const signup = catchAsync(async (req, res) => {
    const verification = readVerification(req.body.verificationToken);
    const { role, dob, acceptedPolicies, profile } = req.body;

    const existing = await findAccountFor(verification);
    if (existing) {
        throw new ApiError(409,
            verification.channel === 'phone' ? 'PHONE_ALREADY_REGISTERED' : 'EMAIL_ALREADY_REGISTERED',
            'You already have a Marqueiver account. Log in instead.',
            { role: existing.role });
    }

    // Only creators declare an age, so only creators are checked against one.
    // Running `isAdult(undefined)` for a brand returned false and threw UNDER_18
    // at a company.
    if (role === 'creator' && !isAdult(dob))
        throw new ApiError(422, 'UNDER_18', 'Marqueiver is only available to people aged 18 or over.');

    await assertPoliciesAccepted(role, acceptedPolicies);

    const user = await createAccount({
        verification, role, profile,
        // `createAccount` writes these only when a dob is present, so a brand
        // account is stored without either field rather than with a made-up one.
        ...(role === 'creator' ? { dob, ageDeclared18Plus: true } : {}),
    });

    try {
        await recordPolicyAcceptances(user._id, role, {
            context: 'registration',
            ip: req.ip,
            userAgent: req.get('user-agent'),
        });
    } catch (err) {
        await User.deleteOne({ _id: user._id });
        throw err;
    }

    created(res, await buildSession(user));
});

function isAdult(dob) {
    const d = new Date(dob);
    if (Number.isNaN(d.getTime())) return false;
    const cutoff = new Date();
    cutoff.setFullYear(cutoff.getFullYear() - 18);
    return d <= cutoff;
}

/* ─────────────────── linking a second identity to a session ─────────────────── */

export const linkSchema = z.object({ verificationToken: z.string().min(20) });

/**
 * Attach a verified email to a phone-registered account, or vice versa. This is
 * how a user satisfies Policy 13.1's mobile-and-email requirement after signing
 * up through a single channel.
 */
export const linkVerifiedIdentity = catchAsync(async (req, res) => {
    const verification = readVerification(req.body.verificationToken);

    const owner = await findAccountFor(verification);
    if (owner && String(owner._id) !== String(req.auth.sub))
        throw new ApiError(409,
            verification.channel === 'phone' ? 'PHONE_ALREADY_REGISTERED' : 'EMAIL_ALREADY_REGISTERED',
            'That is already linked to a different Marqueiver account.');

    const user = await User.findById(req.auth.sub);
    if (!user) throw ApiError.unauthorized();

    await linkIdentity(user, verification);
    ok(res, { user: userView(user), next: await resolveNextStep(user) });
});

/* ──────────────────────── policy acceptance for a session ──────────────────── */

export const acceptPoliciesSchema = z.object({
    acceptedPolicies: z.array(z.string()).min(1),
    context: z.string().max(64).optional(),
});

/**
 * Accept the policies outstanding for the signed-in account — the 1.14
 * re-consent path when a new version is published after registration.
 */
export const acceptOutstandingPolicies = catchAsync(async (req, res) => {
    const user = await User.findById(req.auth.sub);
    if (!user) throw ApiError.unauthorized();

    await assertPoliciesAccepted(user.role, req.body.acceptedPolicies);
    const accepted = await recordPolicyAcceptances(user._id, user.role, {
        context: req.body.context ?? 're-consent',
        ip: req.ip,
        userAgent: req.get('user-agent'),
    });

    ok(res, { accepted, next: await resolveNextStep(user) });
});

/* ──────────────────────────────── session ──────────────────────────────────── */

export const refreshSchema = z.object({ refreshToken: z.string() });

export const refresh = catchAsync(async (req, res) => {
    let sub;
    let tv;
    try {
        ({ sub, tv } = verifyRefresh(req.body.refreshToken));
    } catch {
        throw ApiError.unauthorized('Your session has expired. Please sign in again.');
    }

    const user = await User.findById(sub);
    if (!user) throw ApiError.unauthorized('Your session has expired. Please sign in again.');

    /**
     * Has this token been revoked by a logout?
     *
     * A signature check only proves the server issued the token, not that it is
     * still meant to work. `tv` is compared against the account's current
     * counter, which `POST /auth/logout` increments.
     *
     * `?? 0` covers refresh tokens minted before this field existed: they carry
     * no `tv`, and an account that has never logged out is still at 0, so they
     * keep working rather than signing everyone out on deploy. The first logout
     * on an account moves it to 1 and those legacy tokens stop being accepted.
     */
    if ((tv ?? 0) !== (user.tokenVersion ?? 0)) {
        throw ApiError.unauthorized('Your session has expired. Please sign in again.');
    }

    assertCanAuthenticate(user);

    // Re-read the role rather than carrying it over from the old token, so a
    // role or enforcement change takes effect on the next refresh.
    ok(res, {
        accessToken: signAccess({ sub: user.id, role: user.role, adminLevel: user.adminLevel }),
        refreshToken: signRefresh(user.id, user.tokenVersion ?? 0),
        user: userView(user),
        next: await resolveNextStep(user),
    });
});

/**
 * Sign out — the server side of it.
 *
 * Incrementing `tokenVersion` invalidates every refresh token issued to this
 * account. The access token the caller just used stays valid until it expires
 * (at most 15 minutes); versioning access tokens too would put a database read
 * in front of every authenticated request, and the short TTL is the bound that
 * buys instead.
 *
 * `$inc` is used rather than read-modify-write so two devices signing out at
 * the same moment cannot land on the same version and leave one of them valid.
 */
export const logout = catchAsync(async (req, res) => {
    await User.updateOne({ _id: req.auth.sub }, { $inc: { tokenVersion: 1 } });
    ok(res, { loggedOut: true });
});

/**
 * The authoritative answer to "who am I and where do I belong". The frontend
 * routes on this rather than on anything it has stored locally.
 */
export const me = catchAsync(async (req, res) => {
    const user = await User.findById(req.auth.sub);
    if (!user) throw ApiError.notFound();

    ok(res, {
        user: userView(user),
        next: await resolveNextStep(user),
        outstandingPolicies: await outstandingPoliciesFor(user._id, user.role),
    });
});

/**
 * Which sign-in methods this deployment can actually offer, and — for an
 * operator — which credentials are missing from the ones it cannot.
 *
 * `missing` is a list of environment variable *names*, never values, so this
 * stays safe to serve publicly: it says "MSG91_AUTH_KEY is unset", which any
 * operator can already see, and never what it would have been set to.
 *
 * This is also the answer to "is this server actually using real providers?" —
 * `integrationMode: "live"` with all three `configured: true` is the only state
 * in which real messages are sent, and it is checkable from the browser without
 * reading a log.
 */
export const authConfig = catchAsync(async (_req, res) => {
    const msg91 = msg91ConfigStatus();
    const google = googleConfigStatus();
    const email = emailConfigStatus();
    const live = env.integrationMode === 'live';

    ok(res, {
        integrationMode: env.integrationMode,
        live,
        methods: {
            email: {
                enabled: !live || (email.configured && email.supported),
                provider: email.provider,
                configured: email.configured,
                ...(live && !email.configured ? { missing: email.missing } : {}),
                // The single most common reason a real OTP email never arrives.
                ...(live && email.sandboxSender ? { warning: 'EMAIL_FROM_IS_RESEND_SANDBOX' } : {}),
            },
            phone: {
                enabled: !live || msg91.configured,
                channel: 'whatsapp',
                provider: 'msg91',
                configured: msg91.configured,
                ...(live && !msg91.configured ? { missing: msg91.missing } : {}),
            },
            google: {
                enabled: !live || google.configured,
                clientId: env.googleAuth.clientId || null,
                configured: google.configured,
                ...(live && !google.configured ? { missing: google.missing } : {}),
            },
        },
        otp: {
            length: env.otp.length,
            expiresInSeconds: env.otp.ttlSeconds,
            resendCooldownSeconds: env.otp.resendCooldownSeconds,
            maxAttempts: env.otp.maxAttempts,
        },

        /**
         * ── Whether the Meta App Review login is actually live ──────────────
         *
         * Present only when something was configured, so a deployment that has
         * never heard of it says nothing.
         *
         * This endpoint already exists to answer "why is my deployment not
         * behaving" — it reports missing credentials and the sandbox-sender
         * warning for exactly that reason. The review mode has the same failure
         * shape and a worse symptom: when it is misconfigured the OTP screen
         * looks completely normal, the reviewer is simply sent a code they
         * cannot receive, and the only signal is a line in the boot log that
         * nobody is watching. One GET turning that into an answer is worth more
         * than the little it discloses.
         *
         * It discloses the STATE, never the secret: no address, no code. An
         * observer learns that a fixed-code account exists somewhere and still
         * has to know which address it is, and the code is behind the same
         * five-attempt cap and fifteen-minute lockout as every other.
         */
        ...(env.metaReview.active || env.metaReview.misconfigured
            ? {
                metaReview: {
                    active: env.metaReview.active,
                    ...(env.metaReview.misconfigured ? { problem: env.metaReview.misconfigured } : {}),
                },
            }
            : {}),
    });
});

/* ─────────────────────────────────── helpers ───────────────────────────────── */

function maskPhone(phone) {
    if (!phone) return '';
    return phone.replace(/\d(?=\d{3})/g, '•');
}

function maskEmail(email) {
    const [name, domain] = String(email).split('@');
    if (!domain) return email;
    const head = name.slice(0, Math.min(2, name.length));
    return `${head}${'•'.repeat(Math.max(1, name.length - head.length))}@${domain}`;
}