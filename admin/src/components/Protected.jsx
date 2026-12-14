import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../lib/auth';

/**
 * A route only an authenticated administrator may open.
 *
 * ── Why the loading state is its own branch ─────────────────────────────────
 *
 * On a page load the app has a token but does not yet know whether it is valid
 * — `GET /auth/me` is in flight. Treating that as "not signed in" would bounce
 * every refresh to the login screen for a moment and then bounce it back, which
 * reads as the session having been lost.
 *
 * ── What this is and is not ─────────────────────────────────────────────────
 *
 * This is a redirect, not a security boundary. The server refuses every admin
 * endpoint to a session that is not an approved admin, and that refusal is what
 * actually protects anything. What this does is make the app agree with the
 * server, so nobody is shown a shell around a session that can fetch nothing.
 */
export default function Protected({ children, allow, allowPendingPasswordChange = false }) {
  const { status, admin, signOut } = useAuth();
  const location = useLocation();

  if (status === 'checking') {
    return (
      <div className="min-h-dvh bg-bg grid place-items-center" aria-busy="true">
        <p className="text-sm text-muted">Checking your session…</p>
      </div>
    );
  }

  if (status !== 'authenticated') {
    /*
      Where they were going is carried along, so signing in returns them there
      rather than to a generic landing page.
    */
    return <Navigate to="/admin/login" replace state={{ from: location.pathname }} />;
  }

  // A temporary password must be replaced before anything else is reachable.
  // The server enforces the same rule on every admin API.
  if (admin?.mustChangePassword && !allowPendingPasswordChange) {
    return <Navigate to="/admin/change-password" replace />;
  }

  // Optional level restriction. Cosmetic on its own: the API refuses the data regardless.
  if (allow && admin?.adminLevel !== 'super' && !allow.includes(admin?.adminLevel)) {
    return (
      <main className="min-h-dvh bg-bg grid place-items-center px-4">
        <div className="admin-panel max-w-sm text-center" role="alert">
          <h1 className="font-display font-extrabold text-xl text-ink">Access denied</h1>
          <p className="mt-2 text-sm text-muted">
            Your admin level does not include this area.
          </p>
          <div className="mt-4 flex justify-center gap-2">
            <a href="/admin/dashboard" className="admin-btn-quiet">Back to dashboard</a>
            <button type="button" className="admin-btn-quiet" onClick={signOut}>Sign out</button>
          </div>
        </div>
      </main>
    );
  }

  return children;
}