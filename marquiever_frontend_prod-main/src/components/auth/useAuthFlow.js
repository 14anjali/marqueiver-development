import { useState, useEffect, useCallback } from 'react';
import { api } from '../../lib/api';

/**
 * The verification half of both auth flows.
 *
 * Signup and login differ in what happens *after* an identity is verified, not
 * in how it is verified — so send/verify/resend/countdown lives here once,
 * rather than being written twice and drifting.
 *
 * Everything about timing comes from the server response: how long the code
 * lasts, how long until a resend is allowed. Hardcoding 30 seconds here would
 * mean the button becomes clickable at a moment the API may still refuse.
 */
export function useOtpFlow({ purpose }) {
  const [channel, setChannel] = useState(null);      // 'phone' | 'email'
  const [identifier, setIdentifier] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [devCode, setDevCode] = useState('');
  /*
    Meta App Review only, and only ever a server-supplied sentence.

    Kept separate from `devCode` rather than reusing it: `devCode` means "this
    deployment is in mock mode and sent nothing to anybody", and its note says
    so. Conflating the two would put "Mock mode — no message was sent" in front
    of a reviewer on a live deployment, and would make the review notice appear
    for every user the day mock mode is switched on somewhere.

    Nothing here knows the review address or the code. The server decides whether
    to send this field at all; the client's only job is to render it.
  */
  const [reviewNotice, setReviewNotice] = useState('');
  const [code, setCode] = useState('');
  const [accountExists, setAccountExists] = useState(null);
  const [cooldown, setCooldown] = useState(0);
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState(null);
  const [codeState, setCodeState] = useState('idle');  // idle | error | ok

  const [attemptsLeft, setAttemptsLeft] = useState(null);

  /**
   * The countdown runs off a deadline, not off its own previous value.
   *
   * It used to be a `setTimeout` chain that decremented `cooldown`, with
   * `startCooldown` clearing that timer before setting the new value. Two things
   * went wrong with that, and together they are the "the timer just sits at 20"
   * report:
   *
   *  1. **Setting the same number froze it.** `startCooldown(20)` cleared the
   *     pending tick and then called `setCooldown(20)` while `cooldown` was
   *     already 20. React bails out of a re-render when the state is unchanged,
   *     so the effect never re-ran — the timer was dead and nothing restarted
   *     it. A double-tapped "Send code", or a throttled send answering with the
   *     same `retryAfterSeconds`, lands exactly there, and the user is left
   *     looking at a number that will never move and a Resend that never
   *     returns.
   *  2. **A backgrounded tab drifted.** Browsers clamp timers in hidden tabs to
   *     about once a minute, so a chain of one-second steps loses most of them;
   *     the user comes back to a countdown that is a minute behind the server's.
   *
   * A deadline plus a plain interval that recomputes the remainder has neither
   * property: nothing outside the effect touches the timer, so it cannot be left
   * cleared, and every tick reads the clock, so returning to the tab shows the
   * truth. The deadline itself still comes from the server's
   * `resendAvailableInSeconds` — the client never invents a cooldown.
   */
  const [cooldownUntil, setCooldownUntil] = useState(0);   // epoch ms, 0 = none

  const startCooldown = useCallback((seconds) => {
    const s = Math.max(0, Math.ceil(Number(seconds) || 0));
    setCooldownUntil(s > 0 ? Date.now() + s * 1000 : 0);
    setCooldown(s);
  }, []);

  useEffect(() => {
    if (!cooldownUntil) { setCooldown(0); return undefined; }

    const tick = () => {
      const left = Math.max(0, Math.ceil((cooldownUntil - Date.now()) / 1000));
      setCooldown(left);
      if (left === 0) setCooldownUntil(0);
    };

    tick();
    // Faster than one second on purpose: a quarter-second poll keeps the
    // displayed number within a tick of the real remainder after the tab has
    // been throttled, and it costs nothing — the work is one subtraction.
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, [cooldownUntil]);

  const send = useCallback(async (ch, value, { resend = false } = {}) => {
    setSending(true);
    setError(null);
    setAttemptsLeft(null);
    if (resend) { setCode(''); setCodeState('idle'); }
    try {
      const fn = ch === 'phone'
        ? (resend ? api.resendWhatsappOtp : api.sendWhatsappOtp)
        : (resend ? api.resendEmailOtp : api.sendEmailOtp);
      const { data } = await fn(value, purpose);

      setChannel(ch);
      setIdentifier(value);
      setSentTo(data.sentTo);
      setAccountExists(data.accountExists);
      setDevCode(data.devCode ?? '');
      setReviewNotice(data.reviewNotice ?? '');
      startCooldown(data.resendAvailableInSeconds ?? 30);
      return data;
    } catch (err) {
      setError(err);
      // A throttled request tells us exactly how long to wait — use it rather
      // than leaving the button live and inviting another refusal.
      //
      // Anything else (a network drop, a 500, an unreadable body) must NOT set
      // a cooldown: a failure that sent no message has to leave the button
      // pressable, or a flaky connection strands the user on a screen whose
      // only action is disabled.
      if (err.detail?.details?.retryAfterSeconds) startCooldown(err.detail.details.retryAfterSeconds);
      return null;
    } finally {
      setSending(false);
    }
  }, [purpose, startCooldown]);

  const verify = useCallback(async (value = code) => {
    setVerifying(true);
    setError(null);
    try {
      const { data } = await api.verifyOtp(channel, identifier, value);
      setCodeState('ok');
      setAttemptsLeft(null);
      return data;
    } catch (err) {
      setError(err);
      setCodeState('error');

      const failure = err.detail?.code;

      // "That code is not correct" carries how many tries are left. Showing it
      // is the difference between a user retyping calmly and a user burning the
      // last attempt on a guess.
      setAttemptsLeft(err.detail?.details?.attemptsRemaining ?? null);

      // An expired or exhausted code is not a typo — clear it so the user is not
      // staring at six digits that can never work.
      if (['OTP_EXPIRED', 'OTP_NOT_FOUND', 'OTP_TOO_MANY_ATTEMPTS', 'OTP_LOCKED'].includes(failure)) {
        setCode('');
      }

      /**
       * A dead code with a live cooldown is the one state with no way out.
       *
       * The code has expired (five minutes) or the challenge is gone, so the
       * only useful action is "send me another" — and that is precisely the
       * button a leftover resend countdown disables. The send cooldown is
       * shorter than the code's lifetime, so by the time a code can expire the
       * server will accept a resend anyway; holding the button shut is the
       * client being stricter than the API for no reason. Cleared, so the next
       * screen the user sees has something they can press.
       */
      if (['OTP_EXPIRED', 'OTP_NOT_FOUND'].includes(failure)) startCooldown(0);

      // A lockout says when it lifts. Honour it rather than offering a resend
      // that is going to be refused.
      if (err.detail?.details?.retryAfterSeconds) startCooldown(err.detail.details.retryAfterSeconds);

      return null;
    } finally {
      setVerifying(false);
    }
  }, [channel, identifier, code, startCooldown]);

  const reset = useCallback(() => {
    setChannel(null); setIdentifier(''); setSentTo(''); setDevCode(''); setReviewNotice('');
    setCode(''); setAccountExists(null);
    setCooldownUntil(0); setCooldown(0);
    setError(null); setCodeState('idle'); setAttemptsLeft(null);
  }, []);

  // Typing again after a rejection clears the red state, so the boxes are not
  // still shouting at a code the user has already started fixing.
  const updateCode = useCallback((next) => {
    setCode(next);
    setCodeState((s) => (s === 'error' ? 'idle' : s));
  }, []);

  return {
    channel, identifier, sentTo, devCode, reviewNotice, code, accountExists,
    cooldown, sending, verifying, error, codeState, attemptsLeft,
    send, verify, reset, setCode: updateCode, setError, startCooldown,
  };
}

/**
 * Which methods this deployment can actually offer.
 *
 * Read from the server rather than assumed, so an environment without MSG91 or
 * Google credentials shows an honest "not available here" instead of a button
 * that fails when pressed.
 */
export function useAuthConfig() {
  const [config, setConfig] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let alive = true;
    api.authConfig()
      .then(({ data }) => {
        if (!alive) return;
        /*
          A 2xx that carries no payload is a failure, not a slow success.

          `setConfig(undefined)` leaves `config` falsy forever, and the screens
          that read it treat "no config yet" as "still loading" — so the sign-in
          page sits on its skeleton indefinitely, with no error, no retry and no
          way to sign in. A misconfigured proxy answering /api/* with the SPA's
          own index.html produces exactly this: HTTP 200, a body that is not the
          expected JSON, and `data` undefined.

          Treating it as an error is what turns a silent hang into a screen that
          says what went wrong and offers a retry.
        */
        if (!data || typeof data !== 'object') {
          setError(new Error('The server did not return a usable sign-in configuration.'));
          return;
        }
        setConfig(data);
      })
      .catch((err) => alive && setError(err));
    return () => { alive = false; };
  }, []);

  return { config, error };
}

/**
 * Google, both ways.
 *
 * If Google Identity Services has loaded, the in-page flow is used — no page
 * navigation, no lost form state. Otherwise the redirect flow is used, which
 * needs no third-party script at all. Either way the token is verified on the
 * server; the browser never decides who signed in.
 */
export function useGoogle({ intent, role }) {
  const [busy, setBusy] = useState(false);

  /**
   * "Continue with Google" starts the server-side authorization-code flow.
   *
   * It previously called `google.accounts.id.prompt()` — Google **One Tap** —
   * and only fell back to this redirect when One Tap reported itself
   * suppressed. That was the bug behind "Google stopped working after I added
   * the real credentials", and it is worth spelling out because it is
   * counter-intuitive:
   *
   *   - With no `GOOGLE_CLIENT_ID`, `clientId` was null, the One Tap branch was
   *     skipped, and the redirect ran. Google sign-in worked.
   *   - The moment a real client id was configured, the One Tap branch became
   *     live — and One Tap is not a sign-in-button primitive. It is suppressed
   *     when the user is not already signed into Google in that browser, when
   *     third-party cookies are blocked (now Chrome's default), and after a
   *     couple of dismissals ("exponential cooldown").
   *   - The fallback was gated on `isNotDisplayed()` / `isSkippedMoment()`,
   *     which are deprecated and absent under FedCM. With `?.()` they evaluate
   *     to `undefined`, so the fallback never fired.
   *
   * Net effect: the button set `busy` and did nothing, with no error. Adding
   * the credentials is what activated the broken path.
   *
   * The redirect flow has none of that variability: no third-party script, no
   * cookie dependency, no FedCM surface, and the client secret stays on the
   * server. It is also exactly the flow the backend already implements at
   * `/auth/google/start` → Google → `/auth/google/callback`.
   */
  const start = useCallback(() => {
    setBusy(true);
    window.location.href = api.googleStartUrl(intent, role);
  }, [intent, role]);

  return { start, busy };
}