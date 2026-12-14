/**
 * A temporary, client-side sign-in so the admin panel's UI can be built without
 * a database, a seeded admin or a running backend.
 *
 * ── This is a credential in a JavaScript bundle ─────────────────────────────
 *
 * Anything written here is readable by anyone who opens the page. If this
 * reached admin.marqueiver.com it would not be a weak login — it would be a
 * published password for the entire admin panel, and no amount of care
 * elsewhere would matter.
 *
 * So it cannot be shipped by accident, and that is enforced three ways rather
 * than trusted:
 *
 *  1. **It is off unless explicitly turned on.** `MOCK_ENABLED` is
 *     `import.meta.env.DEV` — true only under `vite dev` — or an explicit
 *     `VITE_ADMIN_MOCK_AUTH=true`. Both are statically replaced at build time.
 *
 *  2. **The credentials live inside that condition.** Vite replaces
 *     `import.meta.env.DEV` with a literal, so in an ordinary production build
 *     the branch folds to `null` and the strings are removed by the minifier
 *     rather than merely being unreachable. A build of this app does not
 *     contain the password.
 *
 *  3. **The login page says so, loudly.** When the mock is active the form
 *     carries a banner naming it. If that banner is ever seen on a deployed
 *     admin panel, the problem announces itself instead of waiting to be found.
 *
 * ── Replacing it ────────────────────────────────────────────────────────────
 *
 * Delete `VITE_ADMIN_MOCK_AUTH` from the environment and this module stops
 * being used — `auth.jsx` selects `realSession` instead, which already talks to
 * `POST /api/auth/admin/login`. That endpoint is built, tested and unchanged by
 * any of this. Deleting this file is the last step, not the first.
 */

/** Only when someone deliberately sets VITE_ADMIN_MOCK_AUTH=true; `vite dev` alone uses the real backend. */
export const MOCK_ENABLED = import.meta.env.VITE_ADMIN_MOCK_AUTH === 'true';

/*
  Inside the condition on purpose — see (2) above. When `MOCK_ENABLED` folds to
  `false` at build time, so does this, and the literals go with it.
*/
const CREDENTIALS = MOCK_ENABLED
  ? {
    email: 'admin@marqueiver.com',
    password: 'Admin@123456',
  }
  : null;

/**
 * The account the mock signs you in as.
 *
 * `super` because the panel is being built and every screen needs to be
 * reachable. It is the stored spelling of the level — the same value the real
 * `User` model holds and every `requireAdminLevel` check compares against — so
 * the dashboard renders exactly what it will render against a real session.
 */
const MOCK_ADMIN = MOCK_ENABLED
  ? {
    id: 'mock-admin',
    email: 'admin@marqueiver.com',
    role: 'admin',
    adminLevel: 'super',
    adminApprovalStatus: 'approved',
    accountStatus: 'active',
  }
  : null;

/**
 * Where the mock session is remembered.
 *
 * A marker, not a token — there is nothing to authenticate with, because
 * nothing is being authenticated. It exists so that refreshing the dashboard
 * does not sign you out mid-build.
 *
 * A separate key from the real session's, so a mock session can never be
 * mistaken for a real one, and switching between the two does not leave one
 * app's leftovers pretending to be the other's.
 */
const MOCK_KEY = 'mq_admin_mock_session';

const marked = () => {
  try { return localStorage.getItem(MOCK_KEY) === '1'; } catch { return false; }
};

export const mockSession = {
  name: 'mock',

  /** Same purpose as the real provider's: pick the first render, nothing more. */
  maybeSignedIn() {
    return MOCK_ENABLED && marked();
  },

  async restore() {
    if (!MOCK_ENABLED) return null;
    // Private mode or disabled storage reads as false: not signed in, correct.
    return marked() ? MOCK_ADMIN : null;
  },

  async signIn(email, password) {
    /*
      One message for a wrong email and a wrong password alike, matching the
      real endpoint. The mock is what the UI is being built against, so its
      failures have to look like the ones the finished product will show —
      otherwise the error states get designed around a behaviour that will not
      exist.
    */
    const wrong = () => {
      const err = new Error('Invalid email or password');
      err.code = 'ADMIN_LOGIN_FAILED';
      return err;
    };

    if (!MOCK_ENABLED) throw wrong();

    const emailOk = String(email).trim().toLowerCase() === CREDENTIALS.email;
    // Compared exactly: a password is not normalised, and trimming one here
    // would accept something the real endpoint would reject.
    const passwordOk = password === CREDENTIALS.password;

    if (!emailOk || !passwordOk) throw wrong();

    try { localStorage.setItem(MOCK_KEY, '1'); } catch { /* the session just will not persist */ }
    return MOCK_ADMIN;
  },

  async signOut() {
    try { localStorage.removeItem(MOCK_KEY); } catch { /* nothing to clear */ }
  },
};