/**
 * The admin app's API client.
 *
 * Deliberately small, and deliberately not a copy of the public app's client.
 * That one carries roughly a hundred product endpoints; this one needs three.
 * A copy would be a hundred functions nobody calls, and a standing invitation
 * to reach a creator-facing endpoint from an admin screen.
 */

const BASE = import.meta.env.VITE_API_URL || '';

/**
 * Storage keys are the admin app's own.
 *
 * The two apps are on different origins in production and on different ports in
 * development, so their storage is already separate — a browser scopes
 * `localStorage` by origin including the port. The distinct names are for the
 * person reading devtools, so an admin session is never mistaken for a creator
 * one while both are open on localhost.
 */
const ACCESS = 'mq_admin_access';
const REFRESH = 'mq_admin_refresh';

/*
  A note on where these live, because it is an open decision rather than a
  settled one: `localStorage` means any script running on this origin can read
  them. The admin origin is a small surface — no user-generated content, no
  third-party embeds, a handful of screens — but the loss is a finance admin's
  session. Moving the refresh token to an httpOnly cookie is the safer option
  and needs a backend change; it is recorded in the architecture note as a
  decision to take before this goes live.
*/
export const store = {
  get access() { try { return localStorage.getItem(ACCESS) || ''; } catch { return ''; } },
  get refresh() { try { return localStorage.getItem(REFRESH) || ''; } catch { return ''; } },
  save({ accessToken, refreshToken }) {
    try {
      if (accessToken) localStorage.setItem(ACCESS, accessToken);
      if (refreshToken) localStorage.setItem(REFRESH, refreshToken);
    } catch { /* private mode, or storage disabled — the session simply will not persist */ }
  },
  clear() {
    try { [ACCESS, REFRESH].forEach((k) => localStorage.removeItem(k)); } catch { /* as above */ }
  },
};

/** An error that carries the server's code, so callers can branch on it. */
export class ApiError extends Error {
  constructor(message, { code, status, details } = {}) {
    super(message);
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

/*
  Token renewal. One in-flight refresh is shared by every request that hits a
  401 at the same moment, so a burst of calls spends the refresh token once.
  Uses the existing POST /api/auth/refresh; nothing new on the server.
*/
let inFlight = null;
function renew() {
  if (!store.refresh) return Promise.resolve(false);
  if (!inFlight) {
    inFlight = (async () => {
      try {
        const res = await fetch(`${BASE}/api/auth/refresh`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken: store.refresh }),
        });
        const payload = await res.json().catch(() => null);
        if (!res.ok || !payload?.data?.accessToken) return false;
        store.save(payload.data);
        return true;
      } catch { return false; } finally { inFlight = null; }
    })();
  }
  return inFlight;
}

async function request(path, opts = {}) {
  const r = await rawRequest(path, opts);
  return r.data;
}

/** Same call, but keeps the response's `meta` (pagination) alongside the data. */
async function requestWithMeta(path, opts = {}) {
  return rawRequest(path, opts);
}

async function rawRequest(path, { method = 'GET', body, auth = true, _retried = false } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (auth && store.access) headers.Authorization = `Bearer ${store.access}`;

  let res;
  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      headers,
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    /*
      A network failure is not a credential failure, and must never be shown as
      one — "those details do not match" when the server is simply unreachable
      sends an operator hunting for a password problem that does not exist.
    */
    throw new ApiError('Could not reach the server. Check your connection and try again.', {
      code: 'NETWORK',
    });
  }

  let payload = null;
  try { payload = await res.json(); } catch { /* an empty or non-JSON body */ }

  // An expired access token: renew once, silently, and retry the call.
  if (res.status === 401 && auth && !_retried && (await renew())) {
    return rawRequest(path, { method, body, auth, _retried: true });
  }

  if (!res.ok || payload?.ok === false) {
    const err = payload?.error ?? {};
    throw new ApiError(err.message || 'Something went wrong. Please try again.', {
      code: err.code,
      status: res.status,
      details: err.details,
    });
  }

  return { data: payload?.data ?? null, meta: payload?.meta ?? null };
}

export const api = {
  /**
   * The admin sign-in. Sends exactly an email and a password — there is no role
   * field here and there is nowhere for one to go: the server's schema is
   * strict and rejects anything else, and the level is read from the database.
   */
  adminLogin: (email, password) =>
    request('/api/auth/admin/login', {
      method: 'POST',
      body: { email, password },
      auth: false,
    }),

  /** Who the server says this session belongs to. The client asserts nothing. */
  me: () => request('/api/auth/me'),

  /** The admin's own state — level, status, mustChangePassword — from the database. */
  session: () => request('/api/admin/session'),

  changePassword: (currentPassword, newPassword) =>
    request('/api/admin/change-password', {
      method: 'POST',
      body: { currentPassword, newPassword },
    }),

  /** The dashboard, built server-side for the caller's level. */
  dashboard: (params = {}) => {
    const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString();
    return request(`/api/admin/dashboard${q ? `?${q}` : ''}`);
  },

  /* ── Admin Management (Module 02). Super Admin only, except the /me routes. ── */
  listAdmins: (params = {}) => {
    const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString();
    return requestWithMeta(`/api/admin/management/admins${q ? `?${q}` : ''}`);
  },
  getAdmin: (id) => request(`/api/admin/management/admins/${id}`),
  startCreateAdmin: (body) => request('/api/admin/management/admins/start', { method: 'POST', body }),
  confirmCreateAdmin: (challengeId, code) =>
    request('/api/admin/management/admins/confirm', { method: 'POST', body: { challengeId, code } }),
  updateAdmin: (id, body) => request(`/api/admin/management/admins/${id}`, { method: 'PATCH', body }),
  setAdminStatus: (id, status) =>
    request(`/api/admin/management/admins/${id}/status`, { method: 'POST', body: { status } }),
  resetAdminCredentials: (id) =>
    request(`/api/admin/management/admins/${id}/reset-credentials`, { method: 'POST' }),
  listRoleRequests: (status) =>
    request(`/api/admin/management/role-requests${status ? `?status=${status}` : ''}`),
  decideRoleRequest: (id, decision, note) =>
    request(`/api/admin/management/role-requests/${id}/decide`, { method: 'POST', body: { decision, note: note || undefined } }),
  myRoleRequests: () => request('/api/admin/me/role-requests'),
  submitRoleRequest: (requestedLevel, reason) =>
    request('/api/admin/me/role-requests', { method: 'POST', body: { requestedLevel, reason } }),
  cancelRoleRequest: (id) => request(`/api/admin/me/role-requests/${id}/cancel`, { method: 'POST' }),

  /* ── User Management (Module 04). Creators and brands. ── */
  listUsers: (params = {}) => {
    const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString();
    return requestWithMeta(`/api/admin/management/users${q ? `?${q}` : ''}`);
  },
  getUser: (id) => request(`/api/admin/management/users/${id}`),
  setUserStatus: (id, status, reason) =>
    request(`/api/admin/management/users/${id}/status`, { method: 'POST', body: { status, reason: reason || undefined } }),

  /* ── Creator Management (Module 05). Status changes reuse setUserStatus above. ── */
  listCreators: (params = {}) => {
    const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString();
    return requestWithMeta(`/api/admin/management/creators${q ? `?${q}` : ''}`);
  },
  getCreator: (id) => request(`/api/admin/management/creators/${id}`),

  /* ── Brand Management (Module 06). Status changes reuse setUserStatus above. ── */
  listBrands: (params = {}) => {
    const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString();
    return requestWithMeta(`/api/admin/management/brands${q ? `?${q}` : ''}`);
  },
  getBrand: (id) => request(`/api/admin/management/brands/${id}`),

  /* ── Verification & Approval (Module 07) ── */
  verificationSummary: () => request('/api/admin/management/verifications/summary'),
  listVerifications: (params = {}) => {
    const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString();
    return requestWithMeta(`/api/admin/management/verifications${q ? `?${q}` : ''}`);
  },
  getVerification: (id) => request(`/api/admin/management/verifications/${id}`),
  decideVerification: (id, decision, reason) =>
    request(`/api/admin/management/verifications/${id}/decision`, { method: 'POST', body: { decision, reason: reason || undefined } }),
  /** A private document, fetched with the admin's token and returned as a Blob; the browser never gets a storage address. */
  fetchVerificationDocument: async (id, index, _retried = false) => {
    let res;
    try {
      res = await fetch(`${BASE}/api/admin/management/verifications/${id}/documents/${index}`, { headers: store.access ? { Authorization: `Bearer ${store.access}` } : {} });
    } catch { throw new ApiError('Could not reach the server. Check your connection and try again.', { code: 'NETWORK' }); }
    if (res.status === 401 && !_retried && (await renew())) return api.fetchVerificationDocument(id, index, true);
    if (!res.ok) {
      let msg = 'The document could not be opened.';
      try { msg = (await res.json())?.error?.message || msg; } catch { /* not JSON */ }
      throw new ApiError(msg, { status: res.status });
    }
    return { blob: await res.blob(), type: res.headers.get('content-type') || '' };
  },

  /* ── Campaign Management (Module 08). The decision is the platform's existing legacy approve/reject. ── */
  campaignSummary: () => request('/api/admin/management/campaigns/summary'),
  listCampaigns: (params = {}) => {
    const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString();
    return requestWithMeta(`/api/admin/management/campaigns${q ? `?${q}` : ''}`);
  },
  getCampaign: (id) => request(`/api/admin/management/campaigns/${id}`),
  decideCampaign: (id, decision, reason) =>
    request(`/api/admin/campaigns/${id}/decide`, { method: 'POST', body: { decision, reason: reason || undefined } }),

  /* ── Applications & Collaboration (Module 09), read-only ── */
  collaborationSummary: () => request('/api/admin/management/collaboration-summary'),
  listApplications: (params = {}) => {
    const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString();
    return requestWithMeta(`/api/admin/management/applications${q ? `?${q}` : ''}`);
  },
  getApplication: (id) => request(`/api/admin/management/applications/${id}`),
  listCollaborations: (params = {}) => {
    const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString();
    return requestWithMeta(`/api/admin/management/collaborations${q ? `?${q}` : ''}`);
  },
  getCollaboration: (id) => request(`/api/admin/management/collaborations/${id}`),

  /* ── Support & Ticket Management (Module 11) ── */
  supportSummary: (params = {}) => { const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString(); return request(`/api/admin/management/support/summary${q ? `?${q}` : ''}`); },
  listSupportTickets: (params = {}) => { const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString(); return requestWithMeta(`/api/admin/management/support/tickets${q ? `?${q}` : ''}`); },
  getSupportTicket: (id) => request(`/api/admin/management/support/tickets/${id}`),
  supportAssignable: () => request('/api/admin/management/support/assignable'),
  ticketAction: (id, action, body) => request(`/api/admin/management/support/tickets/${id}/${action}`, { method: 'POST', body }),

  /* ── Disputes management (Module 12) ── */
  disputeSummary: (params = {}) => { const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString(); return request(`/api/admin/management/disputes/summary${q ? `?${q}` : ''}`); },
  listDisputeCases: (params = {}) => { const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString(); return requestWithMeta(`/api/admin/management/disputes${q ? `?${q}` : ''}`); },
  getDisputeCase: (id) => request(`/api/admin/management/disputes/${id}`),
  disputeAssignable: () => request('/api/admin/management/disputes/assignable'),
  disputeAction: (id, action, body) => request(`/api/admin/management/disputes/${id}/${action}`, { method: 'POST', body }),

  /* ── Finance & Payments (Module 10), read-only ── */
  financeOverview: (params = {}) => { const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString(); return request(`/api/admin/management/finance/overview${q ? `?${q}` : ''}`); },
  financeRevenue: (params = {}) => { const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString(); return request(`/api/admin/management/finance/revenue${q ? `?${q}` : ''}`); },
  listTransactions: (params = {}) => { const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString(); return requestWithMeta(`/api/admin/management/finance/transactions${q ? `?${q}` : ''}`); },
  getTransaction: (id) => request(`/api/admin/management/finance/transactions/${id}`),
  listPayouts: (params = {}) => { const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString(); return requestWithMeta(`/api/admin/management/finance/payouts${q ? `?${q}` : ''}`); },
  getPayout: (id) => request(`/api/admin/management/finance/payouts/${id}`),

  logout: () => request('/api/auth/logout', { method: 'POST' }),
};