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
  const [channel, setChannel] = useState(null); // 'phone' | 'email'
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
  const [codeState, setCodeState] = useState('idle'); // idle | error | ok
  const [attemptsLeft, setAttemptsLeft] = useState(null);

  /*
    Keep the original lock error separately from the visible error.

    `error` contains the message currently shown to the user.
    `lockError` keeps the original server error so every countdown tick can
    generate a fresh message from the original text instead of trying to
    modify an already-counted-down message.
  */
  const [lockError, setLockError] = useState(null);

  /**
   * Countdown runs from an absolute deadline.
   *
   * The deadline comes from the server response:
   * - resendAvailableInSeconds for a normal resend cooldown
   * - retryAfterSeconds for an OTP lock
   *
   * The client never invents the lock duration.
   */
  const [cooldownUntil, setCooldownUntil] = useState(0);

  /**
   * Convert the server's lock error into a user-facing message.
   *
   * Examples:
   *
   *   Too many attempts. Try again after 15 minutes.
   *
   *   Too many attempts. Try again after 14 minutes 13 seconds.
   *
   * The original server error is always used as the source, so an already
   * generated countdown is never used to calculate the next countdown.
   */
  const formatOtpLockError = useCallback((err, ch, remainingSeconds) => {
    if (!err) return err;

    const seconds = Math.max(
      0,
      Math.ceil(Number(remainingSeconds) || 0)
    );

    const details = err.detail?.details || {};

    /*
     * This formatter is only used when the backend has returned a temporary
     * OTP lock / retry-after period.
     *
     * The backend may only return "Too many attempts" or "Please try again
     * later". The user should still understand WHY they have to wait.
     */
    let reason =
      details.reason ||
      details.reasonMessage ||
      err.detail?.reason ||
      '';

    const errorCode = String(
      err.detail?.code ||
      details.code ||
      err.code ||
      ''
    ).toUpperCase();

    /*
     * For a temporary OTP lock, always give the user a clear explanation.
     */
    const isAttemptLock =
      errorCode.includes('TOO_MANY_ATTEMPTS') ||
      errorCode.includes('ATTEMPTS_EXCEEDED') ||
      errorCode.includes('OTP_LOCKED') ||
      errorCode.includes('OTP_ATTEMPT') ||
      /too many attempts/i.test(err.message || '') ||
      /try again later/i.test(err.message || '');

    if (isAttemptLock) {
      reason =
        'Too many attempts. For security reasons, login has been temporarily blocked.';
    }

    /*
     * If this is some other backend error, preserve its useful message.
     */
    if (!reason) {
      reason = err.message || 'Please try again later.';

      reason = reason
        .replace(
          /\s*Try again after\s+\d+\s+(?:second|seconds|minute|minutes)(?:\s+\d+\s+(?:second|seconds))?\.?/gi,
          ''
        )
        .replace(
          /\s*Try again later\.?/gi,
          ''
        )
        .trim();
    }

    /*
     * Keep channel-specific wording correct.
     */
    const unit = ch === 'email'
      ? 'email address'
      : 'mobile number';

    reason = reason
      .replace(/\bphone number\b/gi, unit)
      .replace(/\bmobile number\b/gi, unit);

    /*
     * Build the live remaining-time text.
     */
    if (seconds > 0) {
      const minutes = Math.floor(seconds / 60);
      const secs = seconds % 60;

      let remaining = '';

      if (minutes > 0) {
        remaining = `${minutes} ${
          minutes === 1 ? 'minute' : 'minutes'
        }`;

        if (secs > 0) {
          remaining += ` ${secs} ${
            secs === 1 ? 'second' : 'seconds'
          }`;
        }
      } else {
        remaining = `${secs} ${
          secs === 1 ? 'second' : 'seconds'
        }`;
      }

      return {
        ...err,

        message: `${reason} Try again after ${remaining}.`,

        detail: {
          ...err.detail,

          details: {
            ...details,
            otpChannel: ch,
            retryAfterSeconds: seconds,
          },
        },
      };
    }

    return {
      ...err,
      message: reason || 'Please try again later.',

      detail: {
        ...err.detail,

        details: {
          ...details,
          otpChannel: ch,
          retryAfterSeconds: 0,
        },
      },
    };
  }, []);

  /**
   * Start or clear the server-provided cooldown.
   */
  const startCooldown = useCallback((seconds) => {
    const s = Math.max(
      0,
      Math.ceil(Number(seconds) || 0)
    );

    setCooldownUntil(
      s > 0 ? Date.now() + s * 1000 : 0
    );

    setCooldown(s);
  }, []);

  /**
   * Countdown timer.
   *
   * Important:
   * `lockError` is the ORIGINAL error.
   * `error` is regenerated from it on every tick.
   *
   * This is what makes:
   *
   * 14 minutes 13 seconds
   * 14 minutes 12 seconds
   * 14 minutes 11 seconds
   *
   * actually update in the UI.
   */
  useEffect(() => {
    if (!cooldownUntil) {
      setCooldown(0);
      return undefined;
    }

    const tick = () => {
      const left = Math.max(
        0,
        Math.ceil((cooldownUntil - Date.now()) / 1000)
      );

      setCooldown(left);

      /*
        Only update the visible error when this is an actual OTP lock.

        A normal successful OTP send also has a cooldown, but it should NOT
        display the previous lock message.
      */
      if (lockError) {
        const lockChannel =
          lockError.detail?.details?.otpChannel;

        if (left > 0 && lockChannel) {
          const updatedError = formatOtpLockError(
            lockError,
            lockChannel,
            left
          );

          setError(updatedError);
        }

        if (left === 0) {
          setError(null);
          setLockError(null);
          setCooldownUntil(0);
        }
      }

      if (left === 0) {
        setCooldownUntil(0);
      }
    };

    tick();

    /*
      250ms keeps the displayed value accurate even when a browser timer
      has been delayed while the tab was backgrounded.
    */
    const id = setInterval(tick, 250);

    return () => clearInterval(id);
  }, [cooldownUntil, lockError, formatOtpLockError]);

  /**
   * Send or resend an OTP.
   */
  const send = useCallback(async (
    ch,
    value,
    { resend = false } = {}
  ) => {
    setSending(true);
    setError(null);
    setLockError(null);
    setAttemptsLeft(null);

    if (resend) {
      setCode('');
      setCodeState('idle');
    }

    try {
      const fn = ch === 'phone'
        ? (
            resend
              ? api.resendWhatsappOtp
              : api.sendWhatsappOtp
          )
        : (
            resend
              ? api.resendEmailOtp
              : api.sendEmailOtp
          );

      const { data } = await fn(value, purpose);

      setChannel(ch);
      setIdentifier(value);
      setSentTo(data.sentTo);
      setAccountExists(data.accountExists);
      setDevCode(data.devCode ?? '');
      setReviewNotice(data.reviewNotice ?? '');

      /*
        Successful send = normal resend cooldown.
        Make sure there is no previous lock error left on screen.
      */
      setLockError(null);
      setError(null);

      startCooldown(
        data.resendAvailableInSeconds ?? 30
      );

      return data;
    } catch (err) {
      // Signup: existing account means DO NOT send/retry OTP.
      // Backend rejects this with 409 before OTP dispatch.
      if (
        purpose === 'signup' &&
        err.detail?.code === 'ACCOUNT_ALREADY_EXISTS'
      ) {
        const message =
          ch === 'phone'
            ? 'An account already exists with this mobile number. Please log in instead.'
            : 'An account already exists with this email. Please log in instead.';

        const duplicateError = {
          ...err,
          message,
          detail: {
            ...err.detail,
            code: ch === 'phone'
              ? 'PHONE_ALREADY_REGISTERED'
              : 'EMAIL_ALREADY_REGISTERED',
          },
        };

        setLockError(null);
        setError(duplicateError);
        setAccountExists(true);

        return {
          accountExists: true,
          channel: ch,
          identifier: value,
        };
      }

      const retryAfter =
        Number(
          err.detail?.details?.retryAfterSeconds
        ) || 0;

      /*
        Every other send/resend failure (invalid number, cooldown, resend cap,
        OTP lock, rate limit, network error) must be shown, not swallowed.
        Previously this block computed `retryAfter` and then did nothing, so
        `send` returned undefined and the page silently did nothing.
      */
      if (retryAfter > 0) {
        const originalLockError = {
          ...err,
          detail: {
            ...err.detail,
            details: {
              ...err.detail?.details,
              otpChannel: ch,
              retryAfterSeconds: retryAfter,
            },
          },
        };

        setLockError(originalLockError);
        setError(formatOtpLockError(originalLockError, ch, retryAfter));
        startCooldown(retryAfter);
      } else {
        setLockError(null);
        setError(err);
      }

      return null;
    } finally {
      setSending(false);
    }
  }, [
    purpose,
    startCooldown,
    formatOtpLockError,
  ]);

  /**
   * Verify the OTP.
   */
  const verify = useCallback(async (
    value = code
  ) => {
    setVerifying(true);
    setError(null);
    setLockError(null);

    try {
      const { data } = await api.verifyOtp(
        channel,
        identifier,
        value
      );

      setCodeState('ok');
      setAttemptsLeft(null);

      return data;
    } catch (err) {
      const retryAfter =
        Number(
          err.detail?.details?.retryAfterSeconds
        ) || 0;

      /*
        A verification lock is also a real OTP lock, so use the same
        countdown/error handling as send/resend.
      */
      if (retryAfter > 0) {
        const originalLockError = {
          ...err,
          detail: {
            ...err.detail,
            details: {
              ...err.detail?.details,
              otpChannel: channel,
              retryAfterSeconds: retryAfter,
            },
          },
        };

        const displayError = formatOtpLockError(
          originalLockError,
          channel,
          retryAfter
        );

        setLockError(originalLockError);
        setError(displayError);

        startCooldown(retryAfter);
      } else {
        setLockError(null);
        setError(err);
      }

      setCodeState('error');

      const failure = err.detail?.code;

      /*
        "That code is not correct" carries how many tries are left.
      */
      setAttemptsLeft(
        err.detail?.details?.attemptsRemaining ?? null
      );

      /*
        An expired or exhausted code cannot work anymore.
        Clear the six digits.
      */
      if (
        [
          'OTP_EXPIRED',
          'OTP_NOT_FOUND',
          'OTP_TOO_MANY_ATTEMPTS',
          'OTP_LOCKED',
        ].includes(failure)
      ) {
        setCode('');
      }

      /*
        Expired/missing OTP should immediately allow requesting a new one.
      */
      if (
        ['OTP_EXPIRED', 'OTP_NOT_FOUND'].includes(failure)
      ) {
        startCooldown(0);
      }

      return null;
    } finally {
      setVerifying(false);
    }
  }, [
    channel,
    identifier,
    code,
    startCooldown,
    formatOtpLockError,
  ]);

  /**
   * Reset the complete OTP flow.
   */
  const reset = useCallback(() => {
    setChannel(null);
    setIdentifier('');
    setSentTo('');
    setDevCode('');
    setReviewNotice('');

    setCode('');
    setAccountExists(null);

    setCooldownUntil(0);
    setCooldown(0);

    setError(null);
    setLockError(null);

    setCodeState('idle');
    setAttemptsLeft(null);
  }, []);

  /**
   * Typing again after a rejection clears the red state, so the boxes are not
   * still shouting at a code the user has already started fixing.
   */
  const updateCode = useCallback((next) => {
    setCode(next);
    setCodeState((s) => (
      s === 'error' ? 'idle' : s
    ));
  }, []);

  return {
    channel,
    identifier,
    sentTo,
    devCode,
    reviewNotice,
    code,
    accountExists,
    cooldown,
    sending,
    verifying,
    error,
    codeState,
    attemptsLeft,

    send,
    verify,
    reset,
    setCode: updateCode,
    setError,
    startCooldown,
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
          way to sign in.
        */
        if (!data || typeof data !== 'object') {
          setError(
            new Error(
              'The server did not return a usable sign-in configuration.'
            )
          );
          return;
        }

        setConfig(data);
      })
      .catch((err) => {
        if (alive) setError(err);
      });

    return () => {
      alive = false;
    };
  }, []);

  return { config, error };
}

/**
 * Google, both ways.
 *
 * The redirect flow is used because it does not depend on Google One Tap,
 * third-party cookies, or FedCM behavior.
 */
export function useGoogle({ intent, role }) {
  const [busy, setBusy] = useState(false);

  /**
   * "Continue with Google" starts the server-side authorization-code flow.
   *
   * The client secret stays on the server. The browser only navigates to the
   * backend's Google start endpoint.
   */
  const start = useCallback(() => {
    setBusy(true);
    window.location.href = api.googleStartUrl(
      intent,
      role
    );
  }, [intent, role]);

  return { start, busy };
}