import { api, store } from './api';

/**
 * The real session provider — the backend at `POST /api/auth/admin/login`.
 *
 * ── Why this is a provider rather than logic inside the context ─────────────
 *
 * While the panel is being built there is a mock provider beside this one, so
 * the UI can be worked on without a database or a seeded admin. Both implement
 * the same three functions, and `auth.jsx` picks between them in one place.
 *
 * That shape exists so replacing the mock is deleting a flag, not unpicking
 * mock behaviour from real behaviour after they have grown together. Nothing in
 * this file knows the mock exists.
 */
export const realSession = {
  name: 'backend',

  /**
   * Is there something worth restoring? Synchronous, and only ever used to pick
   * the first render: "still checking" has to be distinguishable from "not
   * signed in", or the dashboard flashes the login page on every refresh.
   */
  maybeSignedIn() {
    return Boolean(store.access);
  },

  /**
   * Restore a session on page load, by asking the server who this is.
   *
   * Returns the admin, or null. It deliberately does not trust anything stored
   * beside the token: a cached user object is a second answer to "what level am
   * I", and it becomes the wrong answer the moment an admin is demoted.
   */
  async restore() {
    if (!store.access) return null;
    try {
      const data = await api.session();
      const user = data?.user ?? null;

      /*
        A token belonging to a creator or a brand must not open this app. The
        server would refuse every admin endpoint anyway — this stops the shell
        rendering around a session that can do nothing, which reads as a broken
        panel rather than as the wrong account.
      */
      if (!user || user.role !== 'admin') {
        store.clear();
        return null;
      }
      return user;
    } catch {
      // An expired or rejected token is simply not a session.
      store.clear();
      return null;
    }
  },

  async signIn(email, password) {
    const session = await api.adminLogin(email, password);
    store.save(session);
    /*
      Ask the admin endpoint straight away. It is where an inactive account is
      refused, and where mustChangePassword is read from the database. If it
      refuses, the tokens just issued are thrown away: a deactivated admin never
      ends up holding a stored session.
    */
    try {
      const data = await api.session();
      if (data?.user?.role !== 'admin') throw new Error('not an admin');
      return data.user;
    } catch (err) {
      store.clear();
      throw err;
    }
  },

  async signOut() {
    /*
      Tell the server first so the refresh token is actually revoked — it bumps
      `tokenVersion`, which invalidates it everywhere. But clear locally either
      way: a logout that fails because the network is down must still log the
      person out of the machine in front of them.
    */
    try { await api.logout(); } catch { /* revoked locally regardless */ }
    store.clear();
  },
};