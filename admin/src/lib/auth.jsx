import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { store } from './api';
import { realSession } from './session';
import { mockSession, MOCK_ENABLED } from './mockSession';

/**
 * Who is signed in.
 *
 * ── The client decides nothing ──────────────────────────────────────────────
 *
 * With the real provider, the admin, their level and whether they may be here at
 * all are read from `GET /auth/me` on every load, never from anything cached
 * alongside the token. A stored user object would be a second answer to "what
 * level am I", and the moment an admin is demoted the stored one becomes the
 * wrong answer that the UI happens to be holding.
 *
 * `authenticate` on the server re-reads the role and the level from the database
 * on every request, so the refusal is real regardless of what this app believes.
 * What this gives is a UI that agrees with it.
 *
 * ── The temporary mock ──────────────────────────────────────────────────────
 *
 * While the panel is being built there is no seeded admin to sign in as, so a
 * client-side mock provider stands in. The line below is the entire switch: both
 * providers implement the same `restore` / `signIn` / `signOut`, and nothing
 * else in the app knows which one it is talking to.
 *
 * Removing the mock is deleting `VITE_ADMIN_MOCK_AUTH` from the environment —
 * `realSession` already calls the built and tested `POST /api/auth/admin/login`.
 * See `mockSession.js` for why the credentials cannot reach a production build.
 */
export const session = MOCK_ENABLED ? mockSession : realSession;

const AuthContext = createContext(null);

/**
 * The levels as they are stored, mapped to what an operator reads.
 *
 * The stored values are `super`, `support` and `finance` — that is the enum on
 * the User model and what every `requireAdminLevel` check compares against.
 * This map exists so the dashboard can say "Super Admin" without a second set
 * of values ever being written to the database or sent over the wire.
 */
export const LEVEL_LABEL = {
  super: 'Super Admin',
  support: 'Support Admin',
  finance: 'Finance Admin',
};

export function AuthProvider({ children }) {
  const [admin, setAdmin] = useState(null);
  /*
    Three states, not two. "Still checking" has to be distinguishable from
    "not signed in", or the dashboard flashes the login page on every refresh
    while `/auth/me` is in flight.
  */
  const [status, setStatus] = useState(session.maybeSignedIn() ? 'checking' : 'anonymous');

  /** Restore whoever is signed in. The only place `admin` is ever set from. */
  const refresh = useCallback(async () => {
    const user = await session.restore();
    setAdmin(user);
    setStatus(user ? 'authenticated' : 'anonymous');
    return user;
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  const signIn = useCallback(async (email, password) => {
    const user = await session.signIn(email, password);
    setAdmin(user);
    setStatus('authenticated');
    return user;
  }, []);

  const signOut = useCallback(async () => {
    await session.signOut();
    /*
      Belt and braces: whichever provider is in use, nothing of a real session
      may be left behind on this machine after signing out.
    */
    store.clear();
    setAdmin(null);
    setStatus('anonymous');
  }, []);

  const value = useMemo(
    () => ({ admin, status, signIn, signOut, refresh }),
    [admin, status, signIn, signOut, refresh],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
