import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';

process.env.INTEGRATION_MODE = 'mock';
process.env.NODE_ENV = 'test';

/**
 * Module 01 — admin authentication and access control.
 *
 * The handlers and middleware are the real ones. Only the User model and the
 * audit writer beneath them are replaced, so this proves the rules (who gets a
 * session, what the gates refuse, what a password change does) and not MongoDB.
 */
const MODULE_MOCKS = typeof mock.module === 'function';
const skip = MODULE_MOCKS ? false : 'run with --experimental-test-module-mocks';

const rows = [];
let seq = 0;
const matches = (doc, f) => Object.entries(f).every(([k, v]) => {
  if (v && typeof v === 'object' && '$exists' in v) return (doc[k] !== undefined) === v.$exists;
  return String(doc[k]) === String(v);
});
const mkDoc = (d) => {
  const doc = {
    _id: `u${++seq}`, tokenVersion: 0, ...d,
    async save() { if (!rows.includes(doc)) rows.push(doc); return doc; },
    async setPassword(pw) { doc.passwordHash = await bcrypt.hash(pw, 4); },
    async checkPassword(pw) { return doc.passwordHash ? bcrypt.compare(pw, doc.passwordHash) : false; },
  };
  doc.id = doc._id;
  return doc;
};
const q = (get) => { const p = Promise.resolve().then(get);
  const o = { select: () => o, lean: () => o, then: (a, b) => p.then(a, b) }; return o; };
const User = {
  findOne: (f) => q(() => rows.find((r) => matches(r, f)) ?? null),
  findById: (id) => q(() => rows.find((r) => r._id === id) ?? null),
  async updateOne(f, upd) {
    const r = rows.find((x) => matches(x, f));
    if (r && upd.$inc) for (const [k, v] of Object.entries(upd.$inc)) r[k] = (r[k] ?? 0) + v;
  },
};
const stub = new Proxy({}, { get: () => ({}) });
const audits = [];

let C; let A; let T; let G; let AA;
if (MODULE_MOCKS) {
  const u = (p) => new URL(p, import.meta.url).href;
  mock.module(u('../src/models/index.js'), { namedExports: {
    User, CreatorProfile: stub, BrandProfile: stub, Policy: stub, PolicyAcceptance: stub, Otp: stub,
  } });
  mock.module(u('../src/middleware/audit.js'), { namedExports: { recordAudit: async (a) => { audits.push(a); } } });
  C = await import('../src/modules/auth/auth.controller.js');
  A = await import('../src/middleware/auth.js');
  T = await import('../src/utils/tokens.js');
  G = await import('../src/middleware/adminGate.js');
  AA = await import('../src/modules/admin/adminAuth.controller.js');
}

const run = async (handler, { body = {}, sub, role = 'admin' } = {}) => {
  const out = {};
  const res = { status(c) { out.status = c; return res; }, json(b) { out.body = b; return res; } };
  let done; const settled = new Promise((r) => { done = r; });
  const origJson = res.json; res.json = (b) => { origJson(b); done(); return res; };
  const req = { body, auth: sub ? { sub, role } : undefined, ip: '9.9.9.9', headers: {} };
  const next = (e) => { out.error = e; done(); };
  try { await handler(req, res, next); } catch (e) { out.error = e; done(); }
  await Promise.race([settled, new Promise((r) => setTimeout(r, 5000))]);
  return out;
};

const PW = 'Correct-Horse-9!';
const mkAdmin = async (level, extra = {}) => {
  const d = mkDoc({ role: 'admin', adminLevel: level, email: `${level}@x.com`, adminApprovalStatus: 'approved', ...extra });
  await d.setPassword(PW); rows.push(d); return d;
};
const reset = () => { rows.length = 0; audits.length = 0; };
const login = (email, password) => run(C.adminLogin, { body: { email, password } });

/* ───────────────────────────── 1–3. each level signs in ─────────────────── */

test('super, support and finance admins can sign in; the level comes from the database', { skip }, async () => {
  reset();
  for (const level of ['super', 'support', 'finance']) await mkAdmin(level);
  for (const level of ['super', 'support', 'finance']) {
    const r = await login(`${level}@x.com`, PW);
    assert.equal(r.error, undefined, level);
    assert.equal(r.body.data.user.adminLevel, level);
    assert.equal(r.body.data.user.role, 'admin');
    const claims = T.verifyAccess(r.body.data.accessToken);
    assert.equal(claims.adminLevel, level);
    assert.equal(r.body.data.user.passwordHash, undefined, 'no hash in the response');
    assert.equal(JSON.stringify(r.body).includes(PW), false);
  }
});

test('the login schema is strict: there is no field for a role to arrive in', { skip }, () => {
  assert.equal(C.adminLoginSchema.safeParse({ email: 'a@x.com', password: 'p', adminLevel: 'super' }).success, false);
  assert.equal(C.adminLoginSchema.safeParse({ email: 'a@x.com', password: 'p', role: 'admin' }).success, false);
});

/* ───────────────────────── 4–5. refusals read identically ───────────────── */

test('wrong password, unknown email and a creator account all fail with the same answer', { skip }, async () => {
  reset();
  await mkAdmin('support');
  const creator = mkDoc({ role: 'creator', email: 'c@x.com' }); await creator.setPassword(PW); rows.push(creator);

  const wrong = await login('support@x.com', 'nope');
  const none = await login('ghost@x.com', PW);
  const notAdmin = await login('c@x.com', PW);
  for (const r of [wrong, none, notAdmin]) {
    assert.equal(r.error.status, 401);
    assert.equal(r.error.code, 'ADMIN_LOGIN_FAILED');
  }
  assert.equal(wrong.error.message, none.error.message);
  assert.equal(none.error.message, notAdmin.error.message, 'nothing says which one it was');
});

/* ───────────────────────────── 6. inactive ──────────────────────────────── */

test('an inactive admin is refused on every admin request', { skip }, async () => {
  reset();
  const a = await mkAdmin('support', { adminStatus: 'inactive' });
  let err; await G.adminActive({ auth: { sub: a.id, role: 'admin' } }, {}, (e) => { err = e; });
  assert.equal(err.code, 'ADMIN_INACTIVE');
  assert.equal(err.status, 403);
});

test('pending or rejected self-signup admins are refused like any other bad credential', { skip }, async () => {
  reset();
  await mkAdmin('support', { adminApprovalStatus: 'pending' });
  assert.equal((await login('support@x.com', PW)).error.code, 'ADMIN_LOGIN_FAILED');
});

/* ───────────────────────── 8–9. backend gates ───────────────────────────── */

const gate = (levels, level) => {
  let err; let passed = false;
  A.requireAdminLevel(...levels)({ auth: { role: 'admin', adminLevel: level } }, {}, (e) => { err = e; passed = !e; });
  return { passed, err };
};

test('support never passes a finance gate; finance never passes an operations gate', { skip }, () => {
  assert.equal(gate(['finance'], 'support').passed, false);
  assert.equal(gate(['finance'], 'support').err.status, 403);
  assert.equal(gate(['support'], 'finance').passed, false);
  assert.equal(gate(['support'], 'finance').err.status, 403);
  assert.equal(gate([], 'support').passed, false, 'Super-only gates refuse both');
  assert.equal(gate([], 'finance').passed, false);
  assert.equal(gate(['finance'], 'super').passed, true);
  assert.equal(gate(['support'], 'super').passed, true);
});

test('a creator or brand token is refused by the admin gate', { skip }, () => {
  for (const role of ['creator', 'brand']) {
    let err;
    A.requireRole('admin')({ auth: { role } }, {}, (e) => { err = e; });
    assert.equal(err.status, 403);
  }
  let err; A.requireRole('admin')({}, {}, (e) => { err = e; });
  assert.equal(err.status, 401, 'no session at all is a 401, not a 403');
});

test('the gate reads the level from the database, not from the token', { skip }, async () => {
  reset();
  const a = await mkAdmin('support');
  const req = { auth: { sub: a.id, role: 'admin', adminLevel: 'super' } };   // a forged/stale claim
  let err; await G.adminActive(req, {}, (e) => { err = e; });
  assert.equal(err, undefined);
  assert.equal(req.auth.adminLevel, 'support');
  assert.equal(gate(['finance'], req.auth.adminLevel).passed, false);
});

test('a deactivation takes effect on the very next request', { skip }, async () => {
  reset();
  const a = await mkAdmin('finance');
  const ok1 = {}; await G.adminActive({ auth: { sub: a.id, role: 'admin' } }, {}, (e) => { ok1.e = e; });
  assert.equal(ok1.e, undefined);
  a.adminStatus = 'inactive';
  let err; await G.adminActive({ auth: { sub: a.id, role: 'admin' } }, {}, (e) => { err = e; });
  assert.equal(err.code, 'ADMIN_INACTIVE');
});

/* ───────────────────────── 13. forced password change ───────────────────── */

test('must-change-password: the session says so, and every other admin request is refused', { skip }, async () => {
  reset();
  const a = await mkAdmin('support', { mustChangePassword: true });
  const req = { auth: { sub: a.id, role: 'admin' } };
  await G.adminActive(req, {}, () => {});
  let err; G.requirePasswordChanged(req, {}, (e) => { err = e; });
  assert.equal(err.code, 'ADMIN_PASSWORD_CHANGE_REQUIRED');
  assert.equal(err.status, 403);

  const s = await run(AA.adminSession, { sub: a.id });
  assert.equal(s.body.data.user.mustChangePassword, true);
  assert.equal(s.body.data.user.adminLevel, 'support');
  assert.equal(JSON.stringify(s.body).includes('passwordHash'), false);
});

test('changing the password clears the flag, ends old sessions and returns a fresh one', { skip }, async () => {
  reset();
  const a = await mkAdmin('finance', { mustChangePassword: true, tempPasswordExpiresAt: new Date(Date.now() + 3600_000) });
  const oldRefresh = T.signRefresh(a.id, a.tokenVersion);
  const NEW = 'Brand-New-Pass-77!';

  const bad = await run(AA.adminChangePassword, { sub: a.id, body: { currentPassword: 'wrong', newPassword: NEW } });
  assert.equal(bad.error.code, 'CURRENT_PASSWORD_WRONG');
  const same = await run(AA.adminChangePassword, { sub: a.id, body: { currentPassword: PW, newPassword: PW } });
  assert.equal(same.error.status, 400);

  const ok = await run(AA.adminChangePassword, { sub: a.id, body: { currentPassword: PW, newPassword: NEW } });
  assert.equal(ok.error, undefined);
  assert.equal(a.mustChangePassword, false);
  assert.equal(a.tempPasswordExpiresAt, undefined);
  assert.ok(ok.body.data.accessToken && ok.body.data.refreshToken);
  assert.equal(ok.body.data.user.mustChangePassword, false);
  assert.equal(JSON.stringify(ok.body).includes(NEW), false);
  assert.ok(audits.some((x) => x.action === 'admin.password_changed'));

  assert.equal((await login('finance@x.com', PW)).error.code, 'ADMIN_LOGIN_FAILED');
  assert.equal((await run(C.refresh, { body: { refreshToken: oldRefresh } })).error.status, 401);
  assert.equal((await login('finance@x.com', NEW)).error, undefined);

  const req = { auth: { sub: a.id, role: 'admin' } };
  await G.adminActive(req, {}, () => {});
  let err; G.requirePasswordChanged(req, {}, (e) => { err = e; });
  assert.equal(err, undefined);
});

test('the new password must meet the policy', { skip }, () => {
  for (const weak of ['short1A!', 'alllowercase123!', 'NoSymbolsHere123', 'NOLOWER123!!']) {
    assert.equal(AA.changePasswordSchema.safeParse({ currentPassword: 'x', newPassword: weak }).success, false, weak);
  }
  assert.equal(AA.changePasswordSchema.safeParse({ currentPassword: 'x', newPassword: 'Str0ng-enough!' }).success, true);
});

test('only an admin can use the admin change-password endpoint', { skip }, async () => {
  reset();
  const c = mkDoc({ role: 'creator', email: 'c@x.com' }); await c.setPassword(PW); rows.push(c);
  const r = await run(AA.adminChangePassword, { sub: c.id, role: 'creator', body: { currentPassword: PW, newPassword: 'Another-Good-1!' } });
  assert.equal(r.error.status, 403);
});

/* ───────────────────────────── 12. logout ───────────────────────────────── */

test('logout revokes the refresh token', { skip }, async () => {
  reset();
  const a = await mkAdmin('support');
  const refreshToken = T.signRefresh(a.id, a.tokenVersion);
  assert.equal((await run(C.refresh, { body: { refreshToken } })).error, undefined);

  const out = await run(C.logout, { sub: a.id });
  assert.equal(out.error, undefined);
  assert.equal(a.tokenVersion, 1);
  assert.equal((await run(C.refresh, { body: { refreshToken } })).error.status, 401, 'stale credentials stop working');
});

/* ───────────────────────── structure: the wall and the routes ───────────── */

import { readFileSync } from 'node:fs';
const src = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');

test('the admin wall holds, and the gates are in the right order', () => {
  const routes = src('modules/admin/admin.routes.js');
  const wall = routes.indexOf('router.use(authenticate');
  assert.ok(wall > -1);
  // Only the pre-existing, self-locking bootstrap sits above it; nothing new does.
  const above = routes.slice(0, wall).match(/router\.(get|post|put|patch|delete)\(/g) ?? [];
  assert.ok(above.length <= 1, `unauthenticated admin routes: ${above.length}`);
  assert.match(routes, /router\.use\(authenticate, requireRole\('admin'\), requireApprovedAdmin, adminActive\)/);
  assert.ok(routes.indexOf("'/change-password'") < routes.indexOf('router.use(requirePasswordChanged)'),
    'change-password must be reachable before the must-change gate');
  assert.ok(routes.indexOf("router.get('/overview'") > routes.indexOf('router.use(requirePasswordChanged)'),
    'every other admin route sits behind the must-change gate');
});

test('admin is not a signup role, and the login route is rate limited', () => {
  assert.doesNotMatch(src('modules/auth/auth.controller.js').match(/ROLES[\s\S]{0,200}/)?.[0] ?? '', /admin/);
  assert.match(src('modules/auth/auth.routes.js'), /'\/admin\/login',\s*adminLoginIpLimiter,\s*adminLoginEmailLimiter/);
});

test('the permission matrix is in the routes', () => {
  const routes = src('modules/admin/admin.routes.js');
  const line = (frag) => routes.split('\n').find((l) => l.includes(frag));
  for (const frag of ["'/wallets'", "'/export/:kind'", "'/deals/:id/resolve'", "'/disputes/:id/decide'"]) {
    assert.match(line(frag), /requireAdminLevel\('finance'\)/, `${frag} must be finance-gated`);
  }
  for (const frag of ["'/verifications'", "'/reviews'", "'/campaigns'", "'/flagged-messages'"]) {
    assert.match(line(`router.get(${frag}`), /OPS/, `${frag} is operations only`);
  }
  for (const frag of ["'/users'", "'/deals'", "'/disputes'"]) {
    assert.match(line(`router.get(${frag}`), /MONEY_READ/, `${frag} is support + finance`);
  }
});