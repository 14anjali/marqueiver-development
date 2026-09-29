import { useState } from 'react';
import { api } from '../../lib/api';
import { useOtpFlow } from './useAuthFlow';
import { OtpInput, ResendTimer, OtpAttempts } from './OtpInput';
import { AuthError, DevCodeNote, ReviewOtpNote } from './AuthBits';
import { Spinner } from '../../lib/ui-state';
import { Check } from '../icons';

/**
 * Verify the contact channel signup did *not* verify.
 *
 * Onboarding used to ask for the missing channel as a plain optional text field
 * and save it to the profile with the line *"To use it to sign in as well,
 * verify it later from Settings."* So a creator finished onboarding with one
 * verified identity and one typed string — a phone number nobody had proved,
 * sitting on the account that brands pay money into.
 *
 * ── It reuses the signup OTP chain exactly ──────────────────────────────────
 *
 * No new OTP system, no second WhatsApp integration, and nothing added to the
 * backend. This is the same three calls the signup screen makes, in the same
 * order:
 *
 *   POST /auth/otp/whatsapp/send   (MSG91 WhatsApp — the existing integration)
 *     or /auth/otp/email/send
 *   POST /auth/otp/verify          → verification token
 *   POST /auth/link                → links the verified identity to the session
 *
 * `purpose` is `'signup'` because that is what shapes the copy MSG91 sends for
 * a first-time verification; the server treats it as copy only — whether an
 * account exists is a database question it answers itself.
 *
 * `accountExists` is checked *before* the code is entered. A number that already
 * belongs to someone else can only fail at `/auth/link` with
 * PHONE_ALREADY_REGISTERED, and failing there means the user typed a six-digit
 * code from a WhatsApp message to be told the number was never usable. Caught at
 * the send step, they are told immediately and can correct it.
 */
export function ContactVerify({ channel, onVerified, title, hint }) {
  const isPhone = channel === 'phone';
  const otp = useOtpFlow({ purpose: 'signup' });

  const [value, setValue] = useState('');
  const [stage, setStage] = useState('enter');       // enter | code
  const [fieldError, setFieldError] = useState(null);
  const [linking, setLinking] = useState(false);
  const [linkError, setLinkError] = useState(null);

  const codeLength = 6;
  const working = otp.sending || otp.verifying || linking;

  const valid = isPhone
    ? value.replace(/\D/g, '').length >= 10
    : /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value.trim());

  async function sendCode() {
    setFieldError(null);
    setLinkError(null);
    if (!valid) {
      setFieldError(isPhone ? 'Enter a valid mobile number.' : 'Enter a valid email address.');
      return;
    }

    const sent = await otp.send(channel, value.trim());
    if (!sent) return;

    if (sent.accountExists) {
      setFieldError(isPhone
        ? 'That mobile number is already on another Marqueiver account.'
        : 'That email address is already on another Marqueiver account.');
      return;
    }
    setStage('code');
  }

  async function submitCode(code) {
    setLinkError(null);
    const verified = await otp.verify(code);
    if (!verified) return;

    // The code proved the identity; `/auth/link` is what puts it on the account.
    // A failure here leaves the user verified but unlinked, so it is shown with
    // its own retry rather than folded into the OTP error.
    setLinking(true);
    try {
      await api.linkIdentity(verified.verificationToken);
      await onVerified();
    } catch (err) {
      setLinkError(err);
    } finally {
      setLinking(false);
    }
  }

  return (
    <div className="rounded-xl2 border border-line bg-white p-4 sm:p-5">
      <p className="text-sm font-semibold text-ink">
        {title ?? (isPhone ? 'Verify your mobile number' : 'Verify your email address')}
      </p>
      <p className="text-xs text-muted mt-1 leading-relaxed">
        {hint ?? (isPhone
          ? 'We send a code on WhatsApp. Brands reach you here, and payouts are tied to a verified number.'
          : 'We send a code to your inbox. This is where deal and payment notices go.')}
      </p>

      {stage === 'enter' ? (
        <div className="mt-4">
          <label htmlFor="verify-contact" className="field-label">
            {isPhone ? 'Mobile number' : 'Email address'}
          </label>
          <input
            id="verify-contact"
            type={isPhone ? 'tel' : 'email'}
            inputMode={isPhone ? 'tel' : 'email'}
            autoComplete={isPhone ? 'tel' : 'email'}
            value={value}
            onChange={(e) => { setValue(e.target.value); setFieldError(null); }}
            aria-invalid={Boolean(fieldError)}
            className="field"
            placeholder={isPhone ? '+91 90000 00000' : 'you@example.com'}
          />
          {fieldError && <p className="field-error">{fieldError}</p>}

          {/* The send failure itself — MSG91 unreachable, a throttle, a network
              drop. `AuthError` carries the server's own wording and a retry. */}
          {!fieldError && <div className="mt-3"><AuthError error={otp.error} /></div>}

          <button
            type="button"
            onClick={sendCode}
            disabled={working || otp.cooldown > 0}
            className="btn-brand w-full justify-center mt-4"
          >
            {otp.sending
              ? <><Spinner className="w-5 h-5" /> Sending…</>
              : otp.cooldown > 0
                ? <span className="tnum">Try again in {otp.cooldown}s</span>
                : `Send ${isPhone ? 'WhatsApp' : 'email'} code`}
          </button>
        </div>
      ) : (
        <div className="mt-4 space-y-3">
          <p className="text-sm text-ink-soft">
            Code sent to <span className="font-semibold text-ink">{otp.sentTo}</span>.
          </p>

          {/*
            Meta App Review takes precedence over the mock-mode hint, and the two
            are never shown together: a reviewer facing both notes would have two
            codes on screen and no way to tell which one to type.
          */}
          {otp.reviewNotice
            ? <ReviewOtpNote notice={otp.reviewNotice} />
            : <DevCodeNote code={otp.devCode} />}

          <OtpInput
            value={otp.code}
            onChange={otp.setCode}
            onComplete={submitCode}
            state={otp.codeState}
            disabled={working}
            length={codeLength}
            label={`Code sent to your ${isPhone ? 'WhatsApp' : 'email'}`}
          />

          <AuthError error={linkError ?? otp.error} />
          <OtpAttempts left={otp.attemptsLeft} />

          <button
            type="button"
            onClick={() => submitCode(otp.code)}
            disabled={otp.code.length < codeLength || working}
            className="btn-brand w-full justify-center"
          >
            {working
              ? <><Spinner className="w-5 h-5" /> {linking ? 'Linking…' : 'Verifying…'}</>
              : <><Check className="w-4 h-4" /> Verify</>}
          </button>

          <ResendTimer
            secondsLeft={otp.cooldown}
            busy={otp.sending || working}
            onResend={() => otp.send(channel, otp.identifier, { resend: true })}
          />

          <button
            type="button"
            onClick={() => { otp.reset(); setStage('enter'); setLinkError(null); }}
            disabled={working}
            className="btn-ghost w-full justify-center !text-xs disabled:opacity-40"
          >
            Change {isPhone ? 'number' : 'email address'}
          </button>
        </div>
      )}
    </div>
  );
}