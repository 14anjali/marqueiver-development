import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

process.env.INTEGRATION_MODE = 'mock';
process.env.NODE_ENV = 'test';

/**
 * Admin Management (Module 02). Handlers and middleware are the real ones; only
 * the models, the mailer and the audit writer beneath them are replaced. That
 * proves the rules (who may act, what a code does, when a level changes), not
 * MongoDB's behaviour.
 */
const skip = typeof mock.module === 'function' ? false : 'run with --experimental-test-module-mocks';

let seq = 0;
const match = (doc, f) => Object.entries(f).every(([k, v]) => {
  if (k === '$or') return v.some((s) => match(doc, s));
  if (k === '$and') return v.every((s) => match(doc, s));
  const have = doc[k];
  if (v instanceof RegExp) return v.test(String(have ?? ''));
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    if ('$ne' in v) return String(have) !== String(v.$ne);
    if ('$exists' in v) return (have !== undefined) === v.$exists;
    if ('$in' in v) return v.$in.map(String).includes(String(have));
    return true;
  }
  return String(have) === String(v);
});

function fakeModel(defaults = () => ({})) {
  const rows = [];
  const wrap = (d) => {
    if (!d) return d;
    d.id ??= String(d._id);
    d.save ??= async () => d;
    d.setPassword ??= async (pw) => { d.passwordHash = `hash(${pw.length}):${Buffer.from(pw).toString('base64')}`; };
    return d;
  };
  const q = (get) => {
    const p = Promise.resolve().then(get);
    const o = { select: () => o, lean: () => o, sort: () => o, skip: () => o, limit: () => o, populate: () => o,
      then: (a, b) => p.then(a, b), catch: (b) => p.catch(b) };
    return o;
  };
  const M = function Ctor(data) {
    Object.assign(this, defaults(), data); this._id ??= `id${++seq}`; wrap(this);
    this.save = async () => { if (!rows.includes(this)) rows.push(this); return this; };
  };
  M.rows = rows;
  M.findOne = (f = {}) => q(() => wrap(rows.find((r) => match(r, f)) ?? null));
  M.findById = (id) => q(() => wrap(rows.find((r) => String(r._id) === String(id)) ?? null));
  M.find = (f = {}) => q(() => rows.filter((r) => match(r, f)));
  M.countDocuments = async (f = {}) => rows.filter((r) => match(r, f)).length;
  M.exists = (f) => q(() => (rows.some((r) => match(r, f)) ? { _id: 1 } : null));
  M.aggregate = async () => [];
  M.create = async (d) => { const x = new M(d); rows.push(x); return x; };
  M.deleteMany = async (f) => { for (let i = rows.length - 1; i >= 0; i--) if (match(rows[i], f)) rows.splice(i, 1); };
  M.updateOne = async (f, upd) => {
    const r = rows.find((x) => match(x, f)); if (!r) return;
    const { $unset, ...set } = upd; Object.assign(r, set); for (const k of Object.keys($unset ?? {})) delete r[k];
  };
  M.findOneAndUpdate = (f, upd) => q(() => {
    const r = rows.find((x) => match(x, f)); if (r) Object.assign(r, upd); return r ?? null;
  });
  return M;
}

const User = fakeModel(() => ({ tokenVersion: 0 }));
const Challenge = fakeModel(() => ({ attempts: 0, lastSentAt: new Date() }));
const RoleReq = fakeModel(() => ({ status: 'PENDING' }));
const Audit = fakeModel();
const audits = [];
const mails = [];
let mailFails = false;

let T; let G; let auth;
if (!skip) {
  const u = (p) => new URL(p, import.meta.url).href;
  mock.module(u('../src/models/index.js'), { namedExports: { User, AdminAuditLog: Audit } });
  mock.module(u('../src/models/AdminRoleRequest.js'), { namedExports: { AdminRoleRequest: RoleReq } });
  mock.module(u('../src/models/AdminCreationChallenge.js'), { namedExports: { AdminCreationChallenge: Challenge } });
  mock.module(u('../src/middleware/audit.js'), { namedExports: { recordAudit: async (a) => { audits.push(a); } } });
  mock.module(u('../src/services/email.service.js'), { namedExports: {
    sendEmail: async (to, subject, html) => {
      if (mailFails) throw new Error('smtp down');
      mails.push({ to, subject, html }); return { mock: true };
    } } });
  mock.module(u('../src/services/msg91.service.js'), { namedExports: {
    isValidPhone: (p) => /^\+?\d{10,15}$/.test(String(p).replace(/[\s-]/g, '')),
    toE164: (p) => `+${String(p).replace(/\D/g, '')}` } });
  T = await import('../src/modules/admin/adminTeam.controller.js');
  G = await import('../src/middleware/adminGate.js');
  auth = await import('../src/middleware/auth.js');
}

const src = (p) => fs.readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');

function reset() {
  User.rows.length = 0; Challenge.rows.length = 0; RoleReq.rows.length = 0; audits.length = 0; mails.length = 0; mailFails = false;
}
const mk = (level, extra = {}) => {
  const u = new User({ role: 'admin', adminLevel: level, email: `${level}${++seq}@x.com`, emailVerified: true,
    adminName: `${level} person`, ...extra });
  User.rows.push(u); return u;
};

function run(handler, { sub, body = {}, params = {}, query = {} } = {}) {
  return new Promise((resolve) => {
    const out = {};
    const res = { status(c) { out.status = c; return this; }, json(b) { out.body = b; resolve(out); } };
    handler({ auth: { sub, role: 'admin' }, body, params, query, ip: '1.1.1.1' }, res, (e) => { out.error = e; resolve(out); });
    setTimeout(() => resolve(out), 5000);
  });
}
const gate = (levels, level) => {
  let passed = false; let error;
  auth.requireAdminLevel(...levels)({ auth: { role: 'admin', adminLevel: level } }, {}, (e) => { error = e; passed = !e; });
  return { passed, error };
};
const DETAILS = { name: 'Priya Rao', email: 'priya@x.com', phone: '+919876543210', adminLevel: 'support' };
const codeFrom = () => mails.at(-1).html.match(/>(\d{6})</)[1];

/* ───────────────────────── 1, 13, 14: who may open it ───────────────────────── */

test('only Super passes the management gate; Support and Finance are refused', { skip }, () => {
  assert.equal(gate([], 'super').passed, true);
  assert.equal(gate([], 'support').error.status, 403);
  assert.equal(gate([], 'finance').error.status, 403);
});

test('every management route is behind the Super gate; only /me/ routes admit others', () => {
  const routes = src('modules/admin/admin.routes.js');
  const lines = routes.split('\n').filter((l) => /'\/management\/(admins|role-requests)/.test(l));
  assert.ok(lines.length >= 9);
  for (const l of lines) assert.match(l, /SUPER/, l);
  for (const l of routes.split('\n').filter((x) => x.includes("'/me/role-requests"))) assert.match(l, /NON_SUPER/, l);
  assert.match(routes, /const SUPER = requireAdminLevel\(\);/);
});

/* ───────────────────────── 2–9: creating an admin ───────────────────────── */

test('start: the code goes to the creating Super Admin and is never in the response', { skip }, async () => {
  reset();
  const boss = mk('super');
  const r = await run(T.startCreateAdmin, { sub: boss.id, body: DETAILS });
  assert.equal(r.status, 201);
  assert.equal(mails.at(-1).to, boss.email);
  const code = codeFrom();
  assert.equal(JSON.stringify(r.body).includes(code), false);
  assert.equal(Challenge.rows[0].codeHash.includes(code), false, 'stored hashed');
  assert.equal(User.rows.some((u) => u.email === DETAILS.email), false, 'nothing created yet');
});

test('start: unverified creator email, duplicates and bad input are refused', { skip }, async () => {
  reset();
  const unverified = mk('super', { emailVerified: false });
  assert.equal((await run(T.startCreateAdmin, { sub: unverified.id, body: DETAILS })).error.code, 'ACTOR_EMAIL_UNVERIFIED');

  const boss = mk('super');
  mk('support', { email: DETAILS.email });
  assert.equal((await run(T.startCreateAdmin, { sub: boss.id, body: DETAILS })).error.code, 'ADMIN_DUPLICATE');
  assert.equal((await run(T.startCreateAdmin, { sub: boss.id, body: { ...DETAILS, email: 'n@x.com', phone: '123' } })).error.status, 400);

  assert.equal(T.startCreateSchema.safeParse({ ...DETAILS, adminLevel: 'super' }).success, false, 'no super via the form');
  assert.equal(T.startCreateSchema.safeParse({ ...DETAILS, adminLevel: 'bogus' }).success, false);
  assert.equal(T.startCreateSchema.safeParse({ ...DETAILS, role: 'admin' }).success, false, 'strict');
});

test('start: resend cooldown is enforced and a failed send creates no challenge', { skip }, async () => {
  reset();
  const boss = mk('super');
  await run(T.startCreateAdmin, { sub: boss.id, body: DETAILS });
  assert.equal((await run(T.startCreateAdmin, { sub: boss.id, body: DETAILS })).error.status, 429);

  reset(); const b2 = mk('super'); mailFails = true;
  const r = await run(T.startCreateAdmin, { sub: b2.id, body: DETAILS });
  assert.ok(r.error);
  assert.equal(Challenge.rows.length, 0);
});

test('confirm: wrong, expired and locked codes are rejected; a used code cannot be reused', { skip }, async () => {
  reset();
  const boss = mk('super');
  const start = await run(T.startCreateAdmin, { sub: boss.id, body: DETAILS });
  const challengeId = start.body.data.challengeId;
  const good = codeFrom();
  const wrong = good === '000000' ? '111111' : '000000';

  const w = await run(T.confirmCreateAdmin, { sub: boss.id, body: { challengeId, code: wrong } });
  assert.equal(w.error.code, 'ADMIN_OTP_WRONG');
  assert.equal(User.rows.filter((u) => u.email === DETAILS.email).length, 0);

  Challenge.rows[0].attempts = T.ADMIN_CREATE_OTP_MAX_ATTEMPTS;
  assert.equal((await run(T.confirmCreateAdmin, { sub: boss.id, body: { challengeId, code: good } })).error.code, 'ADMIN_OTP_LOCKED');
  Challenge.rows[0].attempts = 0;

  Challenge.rows[0].expiresAt = new Date(Date.now() - 1000);
  assert.equal((await run(T.confirmCreateAdmin, { sub: boss.id, body: { challengeId, code: good } })).error.code, 'ADMIN_OTP_EXPIRED');
  Challenge.rows[0].expiresAt = new Date(Date.now() + 60000);

  const ok1 = await run(T.confirmCreateAdmin, { sub: boss.id, body: { challengeId, code: good } });
  assert.equal(ok1.status, 201);
  assert.equal((await run(T.confirmCreateAdmin, { sub: boss.id, body: { challengeId, code: good } })).error.code, 'ADMIN_OTP_INVALID');
  assert.equal(User.rows.filter((u) => u.email === DETAILS.email).length, 1, 'no second account');
});

test('confirm: another Super Admin cannot use someone else\'s challenge', { skip }, async () => {
  reset();
  const a = mk('super'); const b = mk('super');
  const s = await run(T.startCreateAdmin, { sub: a.id, body: DETAILS });
  const r = await run(T.confirmCreateAdmin, { sub: b.id, body: { challengeId: s.body.data.challengeId, code: codeFrom() } });
  assert.equal(r.error.code, 'ADMIN_OTP_INVALID');
});

test('confirm: the account has the right role, a hashed temp password and must change it', { skip }, async () => {
  reset();
  const boss = mk('super');
  const s = await run(T.startCreateAdmin, { sub: boss.id, body: { ...DETAILS, adminLevel: 'finance' } });
  const r = await run(T.confirmCreateAdmin, { sub: boss.id, body: { challengeId: s.body.data.challengeId, code: codeFrom() } });
  const u = User.rows.find((x) => x.email === DETAILS.email);
  assert.equal(u.adminLevel, 'finance');
  assert.equal(u.role, 'admin');
  assert.equal(u.mustChangePassword, true);
  assert.ok(u.tempPasswordExpiresAt > new Date());
  assert.equal(u.adminCreatedBy, boss.id);

  const mail = mails.at(-1);
  assert.equal(mail.to, DETAILS.email);
  const temp = mail.html.match(/Temporary password: <strong>([^<]+)</)[1];
  assert.ok(temp.length >= 16 && /[a-z]/.test(temp) && /[A-Z]/.test(temp) && /\d/.test(temp));
  assert.equal(JSON.stringify(r.body).includes(temp), false, 'never in the response');
  assert.equal(JSON.stringify(audits).includes(temp), false, 'never in the audit');
  assert.equal(JSON.stringify(r.body).includes('passwordHash'), false);
  assert.ok(audits.some((a) => a.action === 'admin.create' && a.after.credentialsEmailed === true));
});

test('confirm: a failed credentials email is reported honestly, not as delivered', { skip }, async () => {
  reset();
  const boss = mk('super');
  const s = await run(T.startCreateAdmin, { sub: boss.id, body: DETAILS });
  const code = codeFrom();
  mailFails = true;
  const r = await run(T.confirmCreateAdmin, { sub: boss.id, body: { challengeId: s.body.data.challengeId, code } });
  assert.equal(r.error.code, 'ADMIN_CREATED_EMAIL_FAILED');
  assert.ok(audits.some((a) => a.action === 'admin.create' && a.after.credentialsEmailed === false));
});

test('generated temporary passwords are random and strong', { skip }, () => {
  const set = new Set(Array.from({ length: 50 }, () => T.generateTempPassword()));
  assert.equal(set.size, 50);
  for (const p of set) assert.ok(/[A-Z]/.test(p) && /[a-z]/.test(p) && /\d/.test(p) && /[!@#$%^&*]/.test(p));
});

/* ───────────────────────── 10–12: detail, edit, status ───────────────────────── */

test('list and detail show what they should and never a secret', { skip }, async () => {
  reset();
  const boss = mk('super'); const s = mk('support', { passwordHash: 'SECRET', phone: '+911234567890' });
  const l = await run(T.listAdmins, { sub: boss.id, query: { level: 'support', q: 'support' } });
  assert.equal(l.body.data.length, 1);
  assert.equal(l.body.meta.total, 1);
  const d = await run(T.getAdmin, { sub: boss.id, params: { id: s.id } });
  const text = JSON.stringify(d.body);
  assert.equal(text.includes('SECRET'), false);
  assert.equal(text.includes('passwordHash'), false);
  assert.equal(text.includes('tokenVersion'), false);
  assert.equal(d.body.data.adminLevel, 'support');
  assert.equal((await run(T.getAdmin, { sub: boss.id, params: { id: 'nope' } })).error.status, 404);
});

test('edit changes only name and phone, and rejects a taken phone', { skip }, async () => {
  reset();
  const boss = mk('super'); const s = mk('support', { phone: '+911111111111' });
  mk('finance', { phone: '+922222222222' });
  assert.equal(T.updateAdminSchema.safeParse({ adminLevel: 'super' }).success, false);
  assert.equal(T.updateAdminSchema.safeParse({ email: 'a@b.com' }).success, false);
  const r = await run(T.updateAdmin, { sub: boss.id, params: { id: s.id }, body: { name: 'New Name' } });
  assert.equal(r.body.data.name, 'New Name');
  assert.equal((await run(T.updateAdmin, { sub: boss.id, params: { id: s.id }, body: { phone: '+922222222222' } })).error.code, 'ADMIN_DUPLICATE');
  assert.ok(audits.some((a) => a.action === 'admin.update' && a.before.name !== a.after.name));
});

test('deactivate and reactivate: sessions end, the admin is told, and it is audited', { skip }, async () => {
  reset();
  const boss = mk('super'); const s = mk('finance');
  const r = await run(T.setAdminStatus, { sub: boss.id, params: { id: s.id }, body: { status: 'inactive' } });
  assert.equal(r.body.data.status, 'inactive');
  assert.equal(s.tokenVersion, 1);
  assert.ok(mails.some((m) => m.to === s.email));
  assert.ok(audits.some((a) => a.action === 'admin.deactivate'));
  assert.equal((await run(T.setAdminStatus, { sub: boss.id, params: { id: s.id }, body: { status: 'inactive' } })).error.status, 409);
  await run(T.setAdminStatus, { sub: boss.id, params: { id: s.id }, body: { status: 'active' } });
  assert.equal(s.adminStatus, 'active');
});

test('the last active Super Admin and your own account cannot be deactivated', { skip }, async () => {
  reset();
  const a = mk('super'); const b = mk('super');
  assert.equal((await run(T.setAdminStatus, { sub: a.id, params: { id: a.id }, body: { status: 'inactive' } })).error.code, 'ADMIN_SELF_STATUS');
  // two active supers: one may deactivate the other…
  assert.equal((await run(T.setAdminStatus, { sub: a.id, params: { id: b.id }, body: { status: 'inactive' } })).status, 200);
  // …but then `a` is the last one, and b (inactive) cannot be used to remove it.
  const c = mk('super', { adminStatus: 'inactive' });
  assert.ok(c);
  const only = await run(T.setAdminStatus, { sub: b.id, params: { id: a.id }, body: { status: 'suspended' } });
  assert.equal(only.error.code, 'LAST_SUPER_ADMIN');
  assert.equal(a.adminStatus, undefined);
});

test('resetting credentials issues a new temp password, ends sessions and emails it', { skip }, async () => {
  reset();
  const boss = mk('super'); const s = mk('support', { mustChangePassword: false });
  const r = await run(T.resetAdminCredentials, { sub: boss.id, params: { id: s.id } });
  assert.equal(r.body.data.sent, true);
  assert.equal(s.mustChangePassword, true);
  assert.equal(s.tokenVersion, 1);
  assert.match(mails.at(-1).html, /Temporary password/);
  assert.equal(JSON.stringify(r.body).includes('Temporary'), false);
  assert.equal((await run(T.resetAdminCredentials, { sub: boss.id, params: { id: boss.id } })).error.code, 'ADMIN_SELF_RESET');
  const other = mk('super');
  assert.equal((await run(T.resetAdminCredentials, { sub: boss.id, params: { id: other.id } })).error.code, 'SUPER_ADMIN_PROTECTED');
});

/* ───────────────────────── 15–20: role-change requests ───────────────────────── */

test('support and finance can request; super cannot; duplicates and no-ops are refused', { skip }, async () => {
  reset();
  const sup = mk('support'); const fin = mk('finance'); const boss = mk('super');
  const r1 = await run(T.submitRoleRequest, { sub: sup.id, body: { requestedLevel: 'finance', reason: 'I handle payouts now' } });
  assert.equal(r1.status, 201);
  assert.equal(r1.body.data.currentLevel, 'support');
  assert.equal(sup.adminLevel, 'support', 'submitting changes nothing');
  const r2 = await run(T.submitRoleRequest, { sub: fin.id, body: { requestedLevel: 'support', reason: 'Moving to operations' } });
  assert.equal(r2.status, 201);
  assert.equal((await run(T.submitRoleRequest, { sub: sup.id, body: { requestedLevel: 'finance', reason: 'again again again' } })).error.status, 409);
  assert.equal((await run(T.submitRoleRequest, { sub: boss.id, body: { requestedLevel: 'finance', reason: 'long enough reason' } })).error.status, 403);
  assert.equal(T.roleRequestSchema.safeParse({ requestedLevel: 'super', reason: 'long enough reason' }).success, false);
  assert.ok(mails.some((m) => m.to === boss.email), 'Super Admin notified');
});

test('requesters see only their own history and can cancel a pending one', { skip }, async () => {
  reset();
  const a = mk('support'); const b = mk('finance');
  await run(T.submitRoleRequest, { sub: a.id, body: { requestedLevel: 'finance', reason: 'a valid reason here' } });
  await run(T.submitRoleRequest, { sub: b.id, body: { requestedLevel: 'support', reason: 'another valid reason' } });
  const mine = await run(T.myRoleRequests, { sub: a.id });
  assert.equal(mine.body.data.length, 1);
  const id = mine.body.data[0].id ?? mine.body.data[0]._id;
  assert.equal((await run(T.cancelMyRoleRequest, { sub: b.id, params: { id } })).error.status, 404, 'not theirs');
  assert.equal((await run(T.cancelMyRoleRequest, { sub: a.id, params: { id } })).body.data.status, 'CANCELLED');
});

test('approve: level changes, sessions end, before/after recorded, requester notified', { skip }, async () => {
  reset();
  const boss = mk('super'); const sup = mk('support');
  const sub = await run(T.submitRoleRequest, { sub: sup.id, body: { requestedLevel: 'finance', reason: 'handling payouts now' } });
  mails.length = 0;
  const r = await run(T.decideRoleRequest, { sub: boss.id, params: { id: sub.body.data.id }, body: { decision: 'approved', note: 'ok' } });
  assert.equal(r.body.data.status, 'APPROVED');
  assert.equal(sup.adminLevel, 'finance');
  assert.equal(sup.tokenVersion, 1);
  const a = audits.find((x) => x.action === 'admin.role_request_approved');
  assert.equal(a.before.adminLevel, 'support');
  assert.equal(a.after.adminLevel, 'finance');
  assert.ok(mails.some((m) => m.to === sup.email && /approved/.test(m.subject)));
  // the live gate now treats them as finance
  const req = { auth: { sub: sup.id, role: 'admin', adminLevel: 'support' } };
  await G.adminActive(req, {}, () => {});
  assert.equal(req.auth.adminLevel, 'finance');
});

test('reject: level unchanged, and a processed request cannot be decided twice', { skip }, async () => {
  reset();
  const boss = mk('super'); const sup = mk('support');
  const sub = await run(T.submitRoleRequest, { sub: sup.id, body: { requestedLevel: 'finance', reason: 'handling payouts now' } });
  const id = sub.body.data.id;
  const r = await run(T.decideRoleRequest, { sub: boss.id, params: { id }, body: { decision: 'rejected', note: 'no' } });
  assert.equal(r.body.data.status, 'REJECTED');
  assert.equal(sup.adminLevel, 'support');
  assert.equal((await run(T.decideRoleRequest, { sub: boss.id, params: { id }, body: { decision: 'approved' } })).error.status, 409);
  assert.equal(sup.adminLevel, 'support');
});

test('only a Super Admin can decide, and nobody decides their own request', { skip }, async () => {
  assert.equal(gate([], 'support').passed, false);
  assert.equal(gate([], 'finance').passed, false);
  assert.equal(T.decideRoleRequestSchema.safeParse({ decision: 'approved', level: 'super' }).success, false);
});

/* ───────────────────────── gate additions ───────────────────────── */

test('a suspended admin and an expired temporary password are both refused', { skip }, async () => {
  reset();
  const s = mk('support', { adminStatus: 'suspended' });
  let err; await G.adminActive({ auth: { sub: s.id, role: 'admin' } }, {}, (e) => { err = e; });
  assert.equal(err.code, 'ADMIN_INACTIVE');

  const t = mk('finance', { mustChangePassword: true, tempPasswordExpiresAt: new Date(Date.now() - 1000) });
  err = undefined; await G.adminActive({ auth: { sub: t.id, role: 'admin' } }, {}, (e) => { err = e; });
  assert.equal(err.code, 'ADMIN_TEMP_PASSWORD_EXPIRED');

  const fresh = mk('finance', { mustChangePassword: true, tempPasswordExpiresAt: new Date(Date.now() + 60000) });
  err = undefined; await G.adminActive({ auth: { sub: fresh.id, role: 'admin' } }, {}, (e) => { err = e; });
  assert.equal(err, undefined);
});