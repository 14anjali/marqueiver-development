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
export default function Protected({ children }) {
  const { status } = useAuth();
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

  return children;
}
