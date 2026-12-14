import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { MOCK_ENABLED } from '../lib/mockSession';

/**
 * Marqueiver Admin sign-in.
 *
 * ── What is deliberately not on this page ───────────────────────────────────
 *
 * No Creator or Brand option, no signup link, and no admin type selector.
 *
 * The last one is worth stating because it was specified and then removed on
 * purpose. The backend resolves the level from the database and ignores
 * anything the client claims, so a selector could only ever be redundant — or,
 * when it disagreed with the account, produce a refusal that blames the person
 * for picking the wrong item from a list they should not have been shown. It
 * also advertises which levels exist to anyone who opens the page.
 *
 * The same rule the public product follows: sign-in never asks who you are.
 */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export default function LoginPage() {
  const { signIn, status } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showPw, setShowPw] = useState(false);

  // Already signed in — sending them back to the login form is a dead end.
  if (status === 'authenticated') {
    return <Navigate to={location.state?.from ?? '/admin/dashboard'} replace />;
  }

  function validate() {
    const next = {};
    if (!email.trim()) next.email = 'Enter your email address.';
    else if (!EMAIL_RE.test(email.trim())) next.email = 'That is not a valid email address.';
    if (!password) next.password = 'Enter your password.';
    setFieldErrors(next);
    return Object.keys(next).length === 0;
  }

  async function submit(e) {
    e.preventDefault();
    setFormError('');
    if (!validate()) return;

    setBusy(true);
    try {
      await signIn(email.trim().toLowerCase(), password);
      navigate(location.state?.from ?? '/admin/dashboard', { replace: true });
    } catch (err) {
      /*
        The server's message is shown as it comes. It says the same thing for an
        unknown address, a wrong password and a non-admin account, and that is
        the point — the page must not become a way to discover which email
        addresses belong to administrators.

        The password is cleared and the email is kept, because the email is
        almost never the thing that was wrong.
      */
      setFormError(err.message);
      setPassword('');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="min-h-dvh bg-ink flex items-center justify-center px-4 py-10
                     bg-[radial-gradient(1100px_520px_at_50%_-10%,#4C1D95_0%,transparent_60%)]">
      <div className="w-full flex flex-col items-center gap-7">
        <header className="text-center">
          <p className="font-display font-extrabold text-2xl tracking-tight text-white">
            <span className="admin-wordmark">marqueiver</span>
            <span className="ml-2 font-semibold text-white/70">Admin</span>
          </p>
          <p className="mt-1.5 text-[13px] text-white/55">
            Staff access only.
          </p>
        </header>

        <form onSubmit={submit} noValidate className="admin-card">
          <h1 className="font-display font-extrabold text-[1.6rem] tracking-tight text-ink">
            Sign in
          </h1>
          <p className="mt-1 text-[13.5px] text-muted">
            Use the email address your admin account was created with.
          </p>

          {/*
            Announces itself on purpose. If this banner is ever visible on a
            deployed admin panel, the mistake is obvious at a glance instead of
            waiting to be discovered — and it is stripped from a production
            build along with the credentials it refers to.
          */}
          {MOCK_ENABLED && (
            <div className="admin-notice mt-5">
              <strong className="font-semibold">Temporary mock sign-in.</strong>{' '}
              No backend, no database — this build accepts one hard-coded
              development account. Not for deployment.
            </div>
          )}

          {formError && (
            <div role="alert" className="admin-error mt-5">{formError}</div>
          )}

          <div className="mt-5 space-y-4">
            <div>
              <label htmlFor="admin-email" className="admin-label">Email address</label>
              <input
                id="admin-email"
                type="email"
                inputMode="email"
                autoComplete="username"
                autoFocus
                className="admin-input"
                placeholder="you@marqueiver.com"
                value={email}
                onChange={(e) => { setEmail(e.target.value); setFieldErrors((f) => ({ ...f, email: '' })); }}
                disabled={busy}
                aria-invalid={Boolean(fieldErrors.email)}
                aria-describedby={fieldErrors.email ? 'admin-email-error' : undefined}
              />
              {fieldErrors.email && (
                <p id="admin-email-error" className="admin-field-error">{fieldErrors.email}</p>
              )}
            </div>

            <div>
              <label htmlFor="admin-password" className="admin-label">Password</label>
              <div className="relative">
              <input
                id="admin-password"
                type={showPw ? 'text' : 'password'}
                autoComplete="current-password"
                className="admin-input"
                placeholder="••••••••••••"
                value={password}
                onChange={(e) => { setPassword(e.target.value); setFieldErrors((f) => ({ ...f, password: '' })); }}
                disabled={busy}
                aria-invalid={Boolean(fieldErrors.password)}
                aria-describedby={fieldErrors.password ? 'admin-password-error' : undefined}
                style={{ paddingRight: '4.5rem' }}
              />
              <button
                type="button"
                onClick={() => setShowPw((v) => !v)}
                aria-label={showPw ? 'Hide password' : 'Show password'}
                aria-pressed={showPw}
                className="absolute inset-y-0 right-3 text-xs font-semibold text-muted hover:text-ink"
              >
                {showPw ? 'Hide' : 'Show'}
              </button>
              </div>
              {fieldErrors.password && (
                <p id="admin-password-error" className="admin-field-error">{fieldErrors.password}</p>
              )}
            </div>

            <button type="submit" className="admin-btn" disabled={busy}>
              {busy ? (<><span className="admin-spinner" aria-hidden="true" /> Signing in…</>) : 'Sign in'}
            </button>
          </div>
        </form>

        {/*
          No "forgot password" link, because there is no reset flow yet and a
          link to nothing is worse than no link. When one exists it will be a
          super admin re-issuing an invite rather than a self-service email
          reset — a reset flow on accounts that can release escrow is an attack
          path, not a convenience.
        */}
        <p className="text-[12.5px] text-white/45 text-center max-w-xs leading-relaxed">
          Trouble signing in? Ask a super admin to reset your access.
        </p>
      </div>
    </main>
  );
}