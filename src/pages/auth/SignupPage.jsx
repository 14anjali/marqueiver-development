import { useState, useEffect, useCallback, useMemo ,useRef} from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { api } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { Spinner } from '../../lib/ui-state.jsx';
import { AuthShell, AuthHeading, AuthSteps, BackButton } from '../../components/auth/AuthShell.jsx';
import {
  MethodButton, MethodUnavailable, AuthError, DevCodeNote, ReviewOtpNote, Field, OrDivider,
  WhatsAppMark, MailMark,
} from '../../components/auth/AuthBits.jsx';
import CustomDatePicker from "../../components/auth/CustomDatePicker.jsx";

import { OtpInput, ResendTimer, OtpAttempts } from '../../components/auth/OtpInput.jsx';
import { PolicyConsent, PolicyConsentSkeleton } from '../../components/auth/PolicyConsent.jsx';
import { useOtpFlow, useAuthConfig, useGoogle } from '../../components/auth/useAuthFlow.js';
import { Skeleton, SuccessMark } from '../../components/feedback.jsx';
import { Modal } from '../../components/overlay.jsx';
import { ChevRight } from '../../components/icons.jsx';
import { authStep, stagger, rise, withReducedMotion, usePrefersReducedMotion } from '../../lib/motion.js';

/**
 * Signup.
 *
 *   1  role      — Creator or Brand. Everything after this is role-specific.
 *   2  method    — Google, email, or WhatsApp.
 *   3  verify    — the code, or Google's own screen.
 *   4  details   — the role's own fields, and the 18+ declaration (Policy 1.3).
 *   5  policies  — the policies that bind *this* role (Policy 24), then create.
 *
 * The account does not exist until step 5 completes. That ordering is the whole
 * design: the server will not create an account without the required policy
 * acceptances, so there is no window in which a user exists without a consent
 * record, and no "accept this later" popup to chase.
 *
 * Role is chosen here because here is the only place it is chosen. It is sent
 * once, on account creation. Login has no equivalent and cannot be given one.
 *
 * ── What this pass fixed ────────────────────────────────────────────────────
 *
 *  1. **The method step guessed before the server answered.** Every
 *     availability check read `config?.methods?.x?.enabled !== false`, and
 *     `config` is null until `GET /auth/config` returns — so all three buttons
 *     appeared, and on an environment without MSG91 or Google credentials one
 *     of them then turned into "Not configured". A five-step signup is exactly
 *     where a dead button costs the most.
 *  2. **`useAuthConfig()`'s error was discarded**, so a failed config call left
 *     the page silently optimistic.
 *  3. **Steps had no exit animation.** The CSS class keyed on the step name
 *     replaced the card instantly, so "Change account type" read as a jump
 *     rather than as going back. Direction is the only signal a wizard gives
 *     about which way you moved, so it has to be visible.
 *  4. **A dead 220ms after the code verified.** `submitCode` verifies, then
 *     `setTimeout(… 220)` before advancing — during which `otp.verifying` was
 *     already false, so the form re-enabled and could be submitted a second
 *     time. `VerifyStep` now takes `busy` and holds through it.
 *  5. **The role cards were `<button>`s with no motion and no pressed state**
 *     on the one screen that is purely a choice.
 */

const ROLES = [
  {
    key: 'creator',
    label: 'Creator',
    tagline: 'I make content and want paid brand work.',
    points: [
      'Get discovered on verified audience data',
      'Receive briefs with the budget already attached',
      'Paid from escrow when your work is approved',
    ],
    accent: 'from-brand-500 to-pink-500',
  },
  {
    key: 'brand',
    label: 'Brand',
    tagline: 'I run campaigns and want to hire creators.',
    points: [
      'Search creators on verified metrics, not follower counts',
      'Send briefs with terms, deadlines and usage rights',
      'Fund escrow, release only on approval',
    ],
    accent: 'from-money-500 to-brand-600',
  },
];

/**
 * Five steps as far as the user is concerned. `phone` and `email` are the second
 * half of choosing a method, not steps of their own — the progress bar would
 * otherwise jump backwards for OTP users and not for Google users, which reads
 * as a bug rather than as a shorter path.
 */
const STEPS = ['role', 'method', 'verify', 'details', 'policies'];
const STEP_POSITION = {
  role: 1, method: 2, phone: 2, email: 2, verify: 3, details: 4, policies: 5,
};

export default function SignupPage() {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const { login } = useAuth();
  const { config, error: configError } = useAuthConfig();

  const presetRole = ROLES.some((r) => r.key === params.get('role')) ? params.get('role') : null;

  const [role, setRole] = useState(presetRole);
  const [step, setStep] = useState(presetRole ? 'method' : 'role');
  const [direction, setDirection] = useState('forward');

  // Set once an identity is verified, by OTP or by Google. Until then no account
  // can be created, because the server requires it.
  const [verification, setVerification] = useState(null);

  const [draftPhone, setDraftPhone] = useState('');
  const [draftEmail, setDraftEmail] = useState('');
  const [fieldError, setFieldError] = useState({});

  const [profile, setProfile] = useState({ displayName: '', website: '', city: '' });
  const [dob, setDob] = useState('');
  const [accepted, setAccepted] = useState(false);
  const [policies, setPolicies] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  // The signup response, held so the success dialog can show and the user
  // chooses when to move on. Null until the account genuinely exists.
  const [created, setCreated] = useState(null);
  const [advancing, setAdvancing] = useState(false);
  const [submitError, setSubmitError] = useState(null);

  const otp = useOtpFlow({ purpose: 'signup' });

  const go = useCallback((next, dir = 'forward') => {
    setDirection(dir);
    setStep(next);
    setSubmitError(null);
  }, []);

  /* Google can hand back an identity on this page (in-page flow) or via the
     callback route (redirect flow), which navigates here with state. */
  const onGoogleIdentity = useCallback((data) => {
    if (data.accountExists) {
      // Already registered — send them to login rather than through a signup
      // that is going to be refused at the last step.
      setSubmitError({
        message: 'You already have a Marqueiver account with that Google address.',
        detail: { code: 'EMAIL_ALREADY_REGISTERED' },
      });
      return;
    }
    setVerification(data.verificationToken);
    setProfile((p) => ({ ...p, displayName: p.displayName || (data.name ?? '') }));

    /**
     * A Google user who started from the *login* page has no role yet — nothing
     * in that flow ever asked. Sending them straight to `details` skipped role
     * selection entirely and then failed at account creation, because the server
     * requires a role. Land them on the role step instead; `chooseRole` sees the
     * verification already in hand and continues from there.
     */
    go(data.role || role ? 'details' : 'role');
  }, [go, role]);

  // `role` rides along in the signed OAuth state so the callback can bring it
  // back; the identity itself returns through /auth/google/callback.
  const google = useGoogle({ intent: 'signup', role });

  /* A returning redirect-flow user lands back here with an identity in hand. */
  useEffect(() => {
    const handoff = window.history.state?.usr?.googleIdentity;
    if (handoff) {
      if (handoff.role) setRole(handoff.role);
      onGoogleIdentity(handoff);
    }
  }, [onGoogleIdentity]);

  /* The policies that bind this role. Fetched as soon as the role is known so
     the consent step never shows an empty checkbox while it loads. */
  useEffect(() => {
    if (!role) return;
    let alive = true;
    setPolicies(null);
    api.signupRequirements(role)
      .then(({ data }) => alive && setPolicies(data.policies))
      .catch((err) => alive && setSubmitError(err));
    return () => { alive = false; };
  }, [role]);

  const isAdult = useMemo(() => {
    if (!dob) return null;
    const d = new Date(dob);
    if (Number.isNaN(d.getTime())) return null;
    const cutoff = new Date();
    cutoff.setFullYear(cutoff.getFullYear() - 18);
    return d <= cutoff;
  }, [dob]);

  const stepIndex = STEP_POSITION[step] ?? 1;
  const roleMeta = ROLES.find((r) => r.key === role);
  const reduced = usePrefersReducedMotion();
  const back = direction === 'back';

  // Until the server has said which methods exist, none are drawn.
  const configLoading = !config && !configError;
  const enabled = (name) => config?.methods?.[name]?.enabled !== false;

  /* ── sending a code ──────────────────────────────────────────────────────── */

  async function startPhone() {
    setFieldError({});
    if (draftPhone.replace(/\D/g, '').length < 10) {
      setFieldError({ phone: 'Enter a valid mobile number.' });
      return;
    }
    const sent = await otp.send('phone', draftPhone);
    if (!sent) return;
    if (sent.accountExists) {
      setSubmitError({
        message: 'That mobile number already has a Marqueiver account.',
        detail: { code: 'PHONE_ALREADY_REGISTERED' },
      });
      return;
    }
    go('verify');
  }

  async function startEmail() {
    setFieldError({});
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(draftEmail)) {
      setFieldError({ email: 'Enter a valid email address.' });
      return;
    }
    const sent = await otp.send('email', draftEmail);
    if (!sent) return;
    if (sent.accountExists) {
      setSubmitError({
        message: 'That email address already has a Marqueiver account.',
        detail: { code: 'EMAIL_ALREADY_REGISTERED' },
      });
      return;
    }
    go('verify');
  }

  async function submitCode(value) {
    const data = await otp.verify(value);
    if (!data) return;
    if (data.accountExists) {
      setSubmitError({
        message: 'You already have a Marqueiver account.',
        detail: { code: 'EMAIL_ALREADY_REGISTERED' },
      });
      return;
    }
    setVerification(data.verificationToken);
    // Hold the form through the pause that lets the success tick land, so the
    // OTP boxes and the Verify button do not become live again for a fifth of
    // a second between "verified" and the next step appearing.
    setAdvancing(true);
    setTimeout(() => { setAdvancing(false); go('details'); }, 220);
  }

  /* ── creating the account ────────────────────────────────────────────────── */

  async function createAccount() {
    if (!accepted || !policies) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const { data } = await api.signup({
  verificationToken: verification,
  role,
  ...(role === 'creator' && {
    dob,
    ageDeclared18Plus: true,
  }),
  acceptedPolicies: policies.map((p) => p.slug),
        profile: {
          ...(role === 'creator'
            ? { displayName: profile.displayName, city: profile.city }
            : { companyName: profile.displayName, website: profile.website }),
        },
      });
      /**
       * The account exists at this point, and only at this point.
       *
       * Worth being explicit about, because the requested flow is easy to build
       * backwards: the social connection step must never be what creates the
       * account. `POST /auth/signup` is the only call that does, it has already
       * returned, and `login(data)` puts a real session behind everything that
       * follows. Connecting Instagram or YouTube afterwards attaches a platform
       * to an account that is already there — so a creator who abandons the OAuth
       * screen still has an account to come back to, rather than having been
       * silently discarded halfway through a third party's consent page.
       */
      login(data);
      setCreated(data);
    } catch (err) {
      setSubmitError(err);
    } finally {
      setSubmitting(false);
    }
  }

  /* ── render ──────────────────────────────────────────────────────────────── */

  return (
    <AuthShell wide={step === 'role'} aside={roleMeta ? <RoleAside role={roleMeta} /> : undefined}>
      <div className="mb-5 flex items-center justify-between gap-4">
        <AuthSteps total={STEPS.length} current={stepIndex} />
        <p className="text-sm text-white/60 shrink-0">
          Have an account?{' '}
          <Link to="/login" className="font-semibold text-white hover:underline">Log in</Link>
        </p>
      </div>

      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={step}
          variants={withReducedMotion(authStep(back), reduced)}
          initial="hidden"
          animate="visible"
          exit="exit"
        >
        {step === 'role' && (
          <RoleStep
            onChoose={(key) => {
              setRole(key);
              // A Google user who arrived already verified picks a role and goes
              // straight on — re-asking them to choose a sign-in method they
              // have already completed would be a dead end.
              go(verification ? 'details' : 'method');
            }}
          />
        )}

        {step === 'method' && (
          <div className="auth-card">
            <BackButton onClick={() => go('role', 'back')} >Change account type</BackButton>
            <AuthHeading
              eyebrow={`${roleMeta.label} account`}
              title="How would you like to sign up?"
              sub="You can add the others later — Marqueiver needs both a mobile number and an email before you can start collaborating."
            />

            <AuthError error={submitError} />

            {/* A config call that failed left the page pretending everything
                worked. Said out loud now, with a way to retry. */}
            <AuthError error={configError} onRetry={() => window.location.reload()} />

            <div className="space-y-3 mt-4 stagger">
              {configLoading ? (
                <div aria-busy="true" aria-live="polite" aria-label="Checking which sign-up methods are available">
                  <Skeleton className="h-[3.25rem] w-full rounded-xl2" />
                  <Skeleton className="h-[3.25rem] w-full rounded-xl2 mt-3" />
                  <Skeleton className="h-[3.25rem] w-full rounded-xl2 mt-3" />
                </div>
              ) : (
                <>
                  {enabled('google') ? (
                    <MethodButton
                      method="google" label="Continue with Google" busy={google.busy}
                      onClick={google.start}
                    />
                  ) : (
                    <MethodUnavailable label="Continue with Google" reason="Not configured on this environment" />
                  )}

                  <OrDivider />

                  {enabled('email') ? (
                    <MethodButton
                      method="email" label="Continue with email"
                      hint="We'll send a 6-digit code"
                      onClick={() => go('email')}
                    />
                  ) : (
                    <MethodUnavailable label="Continue with email" reason="Not configured on this environment" />
                  )}

                  {enabled('phone') ? (
                    <MethodButton
                      method="whatsapp" label="Continue with WhatsApp"
                      hint="Code sent to your WhatsApp — no SMS"
                      onClick={() => go('phone')}
                    />
                  ) : (
                    <MethodUnavailable label="Continue with WhatsApp" reason="Not configured on this environment" />
                  )}
                </>
              )}
            </div>
          </div>
        )}

        {step === 'phone' && (
          <div className="auth-card">
            <BackButton onClick={() => go('method', 'back')} />
            <AuthHeading
              eyebrow="Step 2 of 5"
              title="What's your WhatsApp number?"
              sub="We'll send a 6-digit code to this number on WhatsApp."
            />
            <AuthError error={otp.error ?? submitError} />
            <div className="space-y-4 mt-4">
              <Field
                id="signup-phone" label="Mobile number" type="tel" inputMode="tel"
                autoComplete="tel" placeholder="90000 00000"
                icon={<WhatsAppMark className="w-[18px] h-[18px]" />}
                value={draftPhone}
                onChange={(e) => { setDraftPhone(e.target.value); setFieldError({}); }}
                onKeyDown={(e) => e.key === 'Enter' && startPhone()}
                error={fieldError.phone}
                hint="Include your country code, or we'll assume +91."
              />
              <button onClick={startPhone} disabled={otp.sending || otp.cooldown > 0} className="auth-btn-primary">
                {otp.sending
                  ? <Spinner className="w-5 h-5" />
                  : otp.cooldown > 0 ? `Send code on WhatsApp in ${otp.cooldown}s` : 'Send code on WhatsApp'}
              </button>
            </div>
          </div>
        )}

        {step === 'email' && (
          <div className="auth-card">
            <BackButton onClick={() => go('method', 'back')} />
            <AuthHeading
              eyebrow="Step 2 of 5"
              title="What's your email address?"
              sub="We'll send a 6-digit code to confirm it's yours."
            />
            <AuthError error={otp.error ?? submitError} />
            <div className="space-y-4 mt-4">
              <Field
                id="signup-email" label="Email address" type="email" inputMode="email"
                autoComplete="email" placeholder="you@company.com"
                icon={<MailMark className="w-[18px] h-[18px]" />}
                value={draftEmail}
                onChange={(e) => { setDraftEmail(e.target.value); setFieldError({}); }}
                onKeyDown={(e) => e.key === 'Enter' && startEmail()}
                error={fieldError.email}
              />
              {/* Same live-cooldown fix as LoginPage — see the note there. */}
              <button onClick={startEmail} disabled={otp.sending || otp.cooldown > 0} className="auth-btn-primary">
                {otp.sending
                  ? <Spinner className="w-5 h-5" />
                  : otp.cooldown > 0 ? `Send code in ${otp.cooldown}s` : 'Send code'}
              </button>
            </div>
          </div>
        )}

        {step === 'verify' && (
          <VerifyStep
            otp={otp}
            eyebrow="Step 3 of 5"
            onBack={() => { otp.reset(); go(otp.channel === 'phone' ? 'phone' : 'email', 'back'); }}
            onSubmit={submitCode}
            extraError={submitError}
            busy={advancing}
          />
        )}

        {step === 'details' && (
          <div className="auth-card">
            <AuthHeading
              eyebrow="Step 4 of 5"
              title={role === 'creator' ? 'Tell us who you are' : 'Tell us about your business'}
              sub={role === 'creator'
                ? 'This is the name brands will see. You can change it any time.'
                : 'This is the name creators will see on your briefs.'}
            />
            <AuthError error={submitError} />

            <div className="space-y-4 mt-4">
              <Field
                id="signup-name"
                label={role === 'creator' ? 'Your name or handle' : 'Company name'}
                placeholder={role === 'creator' ? ' Full Name' : ' Example Pvt. Ltd'}
                autoComplete={role === 'creator' ? 'name' : 'organization'}
                value={profile.displayName}
                onChange={(e) => setProfile((p) => ({ ...p, displayName: e.target.value }))}
              />

              {role === 'creator' ? (
                <Field
                  id="signup-city" label="City" placeholder="e.g. Mumbai"
                  autoComplete="address-level2"
                  value={profile.city}
                  onChange={(e) => setProfile((p) => ({ ...p, city: e.target.value }))}
                  hint="Optional — brands often filter by location."
                />
              ) : (
                <Field
                  id="signup-website" label="Website" placeholder="https://" type="url"
                  autoComplete="url"
                  value={profile.website}
                  onChange={(e) => setProfile((p) => ({ ...p, website: e.target.value }))}
                  hint="Optional — helps creators recognise you."
                />
              )}

              {/* Policy 1.3 — 18+ is a condition of using the Platform, so it is
                  asked before the account exists rather than checked afterwards. */}
{role === 'creator' && (
  <CustomDatePicker
    value={dob}
    onChange={setDob}
    error={
      isAdult === false
        ? 'You must be 18 or over to use Marqueiver.'
        : undefined
    }
    hint="Marqueiver is only available to people aged 18 or over."
  />
)}

            <button
  onClick={() => go('policies')}
  disabled={
    !profile.displayName.trim() ||
    (role === 'creator' && isAdult !== true)
  }
  className="auth-btn-primary"
>
                Continue
              </button>
            </div>
          </div>
        )}

        {step === 'policies' && (
          <div className="auth-card">
            <BackButton onClick={() => go('details', 'back')} />
            <AuthHeading
              eyebrow="Step 5 of 5"
              title="Almost there"
              sub={`These are the Marqueiver policies that apply to ${
                role === 'creator' ? 'creators' : 'brands'}. Open any of them to read the full text.`}
            />

            <AuthError error={submitError} />

            <div className="space-y-4 mt-4">
              {policies ? (
                <PolicyConsent
                  policies={policies}
                  role={role}
                  checked={accepted}
                  onChange={setAccepted}
                  invalid={submitError?.detail?.code === 'POLICY_ACCEPTANCE_REQUIRED'}
                />
              ) : (
                <PolicyConsentSkeleton />
              )}

             <button
  onClick={createAccount}
  disabled={!accepted || !policies || submitting}
  className="auth-btn-primary"
>
  {submitting ? (
    <>
      <Spinner className="w-5 h-5" />
      Creating your account…
    </>
  ) : (
    `Create ${role} account`
  )}
</button>

              <p className="text-xs text-muted text-center leading-relaxed">
                Your acceptance is recorded against the policy version currently in force,
                with the date and time.
              </p>
            </div>
          </div>
        )}
        </motion.div>
      </AnimatePresence>

      <SignupSuccess
        result={created}
        role={role}
        onContinue={() => nav(created?.next?.path ?? '/dashboard', { replace: true })}
      />
    </AuthShell>
  );
}

/**
 * The moment the account exists.
 *
 * Signup used to end with a silent `navigate(next.path)` — the form vanished and
 * an onboarding page appeared, with nothing anywhere confirming that an account
 * had been created. This says so, and names the one thing standing between a
 * creator and their dashboard.
 *
 * Not dismissible: there is exactly one thing to do from here, and the session
 * is already live, so an Escape that dropped the user back onto a signup form
 * they have already completed would be the worst of both.
 */
function SignupSuccess({ result, role, onContinue }) {
  const creator = role === 'creator';

  return (
    <Modal
      open={Boolean(result)}
      dismissible={false}
      size="sm"
      footer={
        <button type="button" onClick={onContinue} className="btn-brand w-full justify-center">
          {creator ? 'Connect Social Account' : 'Continue setup'}
          <ChevRight className="w-4 h-4" />
        </button>
      }
    >
      <div className="text-center">
        <SuccessMark className="w-14 h-14 mx-auto" />
        <h2 className="font-display font-extrabold text-xl text-ink mt-4">
          Account Created Successfully!
        </h2>
        <p className="text-sm text-ink-soft mt-2 leading-relaxed">
          {creator
            ? 'Your creator account has been created. Connect at least one social account to access your dashboard.'
            : 'Your brand account has been created. A few details about your company and you are ready to hire.'}
        </p>
        {creator && (
          /* Said plainly rather than discovered: the CTA opens onboarding, and
             onboarding asks for a short profile before the connect step. A
             button labelled "Connect Social Account" that lands on a bio field
             is a small lie, and small lies at this exact moment are the ones
             people remember. */
          <p className="text-xs text-muted mt-3 leading-relaxed">
            We ask for a short profile first — it takes about a minute, then you connect
            Instagram, Facebook or YouTube.
          </p>
        )}
      </div>
    </Modal>
  );
}

/* ─────────────────────────────── step 1: role ──────────────────────────────── */

/**
 * Step 1 — the only decision on this screen.
 *
 * The two cards were static `<button>`s with a hover colour. This is the single
 * highest-consequence click in the product — it decides which half of
 * Marqueiver you get, which policies bind you, and what onboarding asks for —
 * and it deserves to feel like picking something up rather than like following
 * a link. They lift on hover, press on tap, and arrive staggered so the eye is
 * taken to one and then the other rather than to both at once.
 */
function RoleStep({ onChoose }) {
  const reduced = usePrefersReducedMotion();

  return (
    <div>
      <div className="text-center mb-8">
        <h1 className="font-display font-extrabold text-[2rem] sm:text-[2.6rem] leading-[1.08] tracking-tight text-white">
          Join Marqueiver
        </h1>
        <p className="text-white/65 mt-3 max-w-md mx-auto leading-relaxed">
          Marqueiver works differently for creators and brands. This decides what you set up next —
          and which policies apply to you.
        </p>
      </div>

      <motion.div
        className="grid sm:grid-cols-2 gap-4"
        variants={withReducedMotion(stagger, reduced)}
        initial="hidden"
        animate="visible"
      >
        {ROLES.map((r) => (
          <motion.button
            key={r.key}
            variants={withReducedMotion(rise, reduced)}
            whileHover={reduced ? undefined : { y: -4 }}
            whileTap={reduced ? undefined : { scale: 0.985 }}
            transition={{ duration: 0.2 }}
            onClick={() => onChoose(r.key)}
            className="auth-tile group flex flex-col text-left"
          >
            <span className={`inline-flex w-11 h-11 rounded-xl2 bg-gradient-to-br ${r.accent}
                              items-center justify-center mb-4 shadow-raised`}>
              <RoleGlyph role={r.key} />
            </span>

            <span className="font-display font-extrabold text-xl text-ink">Continue as {r.label}</span>
            <span className="text-sm text-muted mt-1.5">{r.tagline}</span>

            <ul className="mt-4 space-y-2 flex-1">
              {r.points.map((p) => (
                <li key={p} className="flex gap-2 text-[13px] text-ink-soft leading-snug">
                  <svg className="w-3.5 h-3.5 text-brand-500 shrink-0 mt-[3px]" viewBox="0 0 24 24"
                    fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round"
                    strokeLinejoin="round" aria-hidden="true">
                    <path d="M20 6 9 17l-5-5" />
                  </svg>
                  <span>{p}</span>
                </li>
              ))}
            </ul>

            <span className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-brand-700
                             group-hover:gap-2.5 transition-all">
              Get started
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M5 12h14M13 6l6 6-6 6" />
              </svg>
            </span>
          </motion.button>
        ))}
      </motion.div>
    </div>
  );
}

function RoleGlyph({ role }) {
  return role === 'creator' ? (
    <svg className="w-5 h-5 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M15 8a3 3 0 1 0-6 0 3 3 0 0 0 6 0z" />
      <path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1" />
    </svg>
  ) : (
    <svg className="w-5 h-5 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 21V8l9-5 9 5v13" /><path d="M9 21v-6h6v6" />
    </svg>
  );
}

function RoleAside({ role }) {
  return (
    <>
      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-white/50 mb-3">
        {role.label} account
      </p>
      <h2 className="font-display font-extrabold text-4xl xl:text-[2.9rem] leading-[1.1] tracking-tight">
        {role.key === 'creator'
          ? 'Your audience is the asset. Get paid like it.'
          : 'Brief, fund, approve. Nothing moves until you say so.'}
      </h2>
      <ul className="mt-8 space-y-3.5">
        {role.points.map((p) => (
          <li key={p} className="flex gap-3 text-white/70">
            <span className="w-5 h-5 rounded-full bg-white/10 flex items-center justify-center shrink-0 mt-0.5">
              <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M20 6 9 17l-5-5" />
              </svg>
            </span>
            <span className="leading-snug">{p}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

/* ───────────────────────── shared verification step ────────────────────────── */

export function VerifyStep({ otp, onBack, onSubmit, eyebrow, extraError, busy = false }) {
  const isPhone = otp.channel === 'phone';

  /*
    `busy` is the caller's work *after* the code verifies — logging in, or
    creating the account. Without it there was a visible gap: `otp.verifying`
    went false the instant the code came back, so the button re-enabled and the
    OTP boxes became editable again while the login request was still in
    flight. A second Enter in that window fired the whole submission twice.
  */
  const working = otp.verifying || busy;

  /**
   * How many digits the server is actually sending.
   *
   * `GET /auth/config` has always returned `otp.length` and the UI has always
   * ignored it, hardcoding 6 in three places: the boxes, the submit gate and
   * the sentence telling the user what to expect. Setting `OTP_LENGTH` to
   * anything else produced a form that could never be submitted — the button
   * stayed disabled at 4 digits, and at 8 there were too few boxes to type into.
   *
   * Read here rather than passed in, so both callers of this shared step
   * (signup and CompleteAccount) get it without either having to know.
   */
  const { config, error: configError } = useAuthConfig();
  const codeLength = config?.otp?.length ?? 6;

  return (
    <div className="auth-card">
      <BackButton onClick={onBack} disabled={working}>Change {isPhone ? 'number' : 'email'}</BackButton>

      <AuthHeading
        eyebrow={eyebrow}
        title="Enter your code"
        sub={
          <>
            We sent a {codeLength}-digit code {isPhone ? 'on WhatsApp' : 'by email'} to{' '}
            <span className="font-semibold text-ink">{otp.sentTo}</span>.
          </>
        }
      />

      <AuthError error={otp.error ?? extraError} />
      {/*
        The review notice takes precedence over the mock-mode hint, and the two
        are never shown together: two codes on one screen leaves the reader
        guessing which to type.

        This is the SHARED verify step — login and signup both render it — which
        is why the notice belongs here rather than in any one page. It was first
        added only to `ContactVerify.jsx`, which turned out to be the onboarding
        "add your missing channel" screen and not a sign-in screen at all, so the
        notice never appeared where anybody was actually testing.
      */}
      {otp.reviewNotice
        ? <ReviewOtpNote notice={otp.reviewNotice} />
        : <DevCodeNote code={otp.devCode} />}

      <div className="space-y-5 mt-5">
        <OtpInput
          value={otp.code}
          onChange={otp.setCode}
          onComplete={onSubmit}
          state={otp.codeState}
          disabled={working}
          length={codeLength}
        />

        <button
          onClick={() => onSubmit(otp.code)}
          disabled={otp.code.length < codeLength || working}
          className="auth-btn-primary"
        >
          {working
            ? (
              <>
                <Spinner className="w-5 h-5" />
                {otp.verifying ? 'Verifying…' : 'Signing you in…'}
              </>
            )
            : 'Verify and continue'}
        </button>

        <ResendTimer
          secondsLeft={otp.cooldown}
          busy={otp.sending || working}
          onResend={() => otp.send(otp.channel, otp.identifier, { resend: true })}
        />
        <OtpAttempts left={otp.attemptsLeft} />
      </div>
    </div>
  );
}