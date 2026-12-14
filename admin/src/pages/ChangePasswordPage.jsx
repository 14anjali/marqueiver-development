import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, store } from '../lib/api';
import { useAuth } from '../lib/auth';

/**
 * Forced password change for admins holding a temporary password.
 * The server decides whether this is required (mustChangePassword) and refuses
 * every other admin API until it is done; this page only collects the new one.
 */
export default function ChangePasswordPage() {
  const { refresh, signOut } = useAuth();
  const navigate = useNavigate();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!current || !next) return setError('Fill in all the fields.');
    if (next !== again) return setError('The new passwords do not match.');
    setBusy(true);
    try {
      const data = await api.changePassword(current, next);
      store.save(data);          // the old session was ended; this is the fresh one
      await refresh();
      navigate('/admin/dashboard', { replace: true });
    } catch (err) {
      setError(err.details?.[0]?.message || err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="min-h-dvh bg-ink flex items-center justify-center px-4 py-10">
      <form onSubmit={submit} noValidate className="admin-card">
        <h1 className="font-display font-extrabold text-[1.6rem] tracking-tight text-ink">
          Choose a new password
        </h1>
        <p className="mt-1 text-[13.5px] text-muted">
          You are using a temporary password. Set your own to continue. Use at least
          10 characters with upper and lower case letters, a number and a symbol.
        </p>
        {error && <div role="alert" className="admin-error mt-5">{error}</div>}
        <div className="mt-5 space-y-4">
          <div>
            <label htmlFor="cp-current" className="admin-label">Current (temporary) password</label>
            <input id="cp-current" type="password" autoComplete="current-password" className="admin-input"
              value={current} onChange={(e) => setCurrent(e.target.value)} disabled={busy} />
          </div>
          <div>
            <label htmlFor="cp-new" className="admin-label">New password</label>
            <input id="cp-new" type="password" autoComplete="new-password" className="admin-input"
              value={next} onChange={(e) => setNext(e.target.value)} disabled={busy} />
          </div>
          <div>
            <label htmlFor="cp-again" className="admin-label">Repeat new password</label>
            <input id="cp-again" type="password" autoComplete="new-password" className="admin-input"
              value={again} onChange={(e) => setAgain(e.target.value)} disabled={busy} />
          </div>
          <button type="submit" className="admin-btn" disabled={busy}>
            {busy ? (<><span className="admin-spinner" aria-hidden="true" /> Saving…</>) : 'Save password'}
          </button>
          <button type="button" className="admin-btn-quiet w-full" onClick={signOut} disabled={busy}>
            Sign out
          </button>
        </div>
      </form>
    </main>
  );
}