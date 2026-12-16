import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

process.env.INTEGRATION_MODE = 'mock';
process.env.NODE_ENV = 'test';

/**
 * User Management (Module 04). The handlers and gates are the real ones; only the
 * models and the audit writer beneath them are replaced, so this proves who sees
 * what, what a status change does and refuses, and how filters compose, not
 * MongoDB itself.
 */
const skip = typeof mock.module === 'function' ? false : 'run with --experimental-test-module-mocks';

let seq = 0;
const eq = (a, b) => String(a) === String(b);
const match = (doc, f) => Object.entries(f).every(([k, v]) => {
  if (k === '$and') return v.every((s) => match(doc, s));
  if (k === '$or') return v.some((s) => match(doc, s));
  const have = doc[k];
  if (v instanceof RegExp) return v.test(String(have ?? ''));
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    return Object.entries(v).every(([op, x]) => {
      if (op === '$exists') return (have !== undefined) === x;
      if (op === '$ne') return !eq(have, x);
      if (op === '$in') return x.some((y) => eq(have, y));
      if (op === '$nin') return !x.some((y) => eq(have, y));
      if (op === '$gte') return have >= x;
      if (op === '$lte') return have <= x;
      return true;
    });
  }
  return eq(have, v);
});

function fakeModel() {
  const rows = [];
  const q = (get) => {
    let sortSpec; let skipN = 0; let limitN = Infinity;
    const run = () => {
      let r = get();
      if (Array.isArray(r)) {
        if (sortSpec) r = [...r].sort((a, b) => { for (const [k, d] of Object.entries(sortSpec)) { const x = a[k] ?? 0; const y = b[k] ?? 0; if (x < y) return -d; if (x > y) return d; } return 0; });
        r = r.slice(skipN, skipN + limitN);
      }
      return r;
    };
    const o = { select: () => o, lean: () => o, populate: () => o,
      sort: (s) => { sortSpec = s; return o; }, skip: (n) => { skipN = n; return o; }, limit: (n) => { limitN = n; return o; },
      then: (a, b) => Promise.resolve().then(run).then(a, b), catch: (b) => Promise.resolve().then(run).catch(b) };
    return o;
  };
  const M = function Ctor(d) { Object.assign(this, d); this._id ??= `${(++seq).toString(16).padStart(24, '0')}`; this.save = async () => this; };
  M.rows = rows;
  M.find = (f = {}) => q(() => rows.filter((r) => match(r, f)));
  M.findOne = (f = {}) => q(() => rows.find((r) => match(r, f)) ?? null);
  M.countDocuments = async (f = {}) => rows.filter((r) => match(r, f)).length;
  return M;
}

const User = fakeModel(); const CreatorProfile = fakeModel(); const BrandProfile = fakeModel(); const Audit = fakeModel();
const audits = [];
let U;
if (!skip) {
  const u = (p) => new URL(p, import.meta.url).href;
  mock.module(u('../src/models/index.js'), { namedExports: { User, CreatorProfile, BrandProfile, AdminAuditLog: Audit } });
  mock.module(u('../src/middleware/audit.js'), { namedExports: { recordAudit: async (a) => { audits.push(a); Audit.rows.push({ ...a, _id: `a${audits.length}`, createdAt: new Date(Date.now() + audits.length * 1000) }); } } });
  U = await import('../src/modules/admin/userManagement.controller.js');
}
const auth = await import('../src/middleware/auth.js');
const src = (p) => fs.readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');

function reset() { for (const m of [User, CreatorProfile, BrandProfile, Audit]) m.rows.length = 0; audits.length = 0; day = 0; }
let day = 0;
function person(role, name, extra = {}) {
  day += 1;
  const id = `${(++seq).toString(16).padStart(24, '0')}`;
  const u = new User({ _id: id, role, email: `${name.toLowerCase().replace(/\W/g, '')}@x.com`, phone: `+9198${String(1000000 + seq)}`,
    accountStatus: 'active', status: 'active', emailVerified: true, phoneVerified: false,
    createdAt: new Date(2026, 0, day), passwordHash: 'SECRETHASH', tokenVersion: 4, dob: new Date(1990, 1, 1), ...extra });
  User.rows.push(u);
  (role === 'creator' ? CreatorProfile : BrandProfile).rows.push(role === 'creator'
    ? { _id: `p${id}`, user: id, displayName: name, avatarUrl: '', bio: 'hi', categories: ['a', 'b', 'c'], contactEmail: 'c@x.com', payoutMethod: { upi: 'secret@upi' } }
    : { _id: `p${id}`, user: id, companyName: name, logo: 'l.png', about: 'x', industry: 'Retail', gstin: 'GSTSECRET' });
  return u;
}
const run = (handler, { level = 'super', sub = 'admin1', query = {}, params = {}, body = {} } = {}) => new Promise((resolve) => {
  const out = {};
  const res = { status(c) { out.status = c; return this; }, json(b) { out.body = b; resolve(out); } };
  handler({ auth: { sub, role: 'admin', adminLevel: level }, query, params, body, ip: '1.1.1.1' }, res, (e) => { out.error = e; resolve(out); });
  setTimeout(() => resolve(out), 5000);
});
const gate = (levels, level) => { let error; auth.requireAdminLevel(...levels)({ auth: { role: 'admin', adminLevel: level } }, {}, (e) => { error = e; }); return !error; };

/* ───────────────────────── listing ───────────────────────── */

test('the list returns real records with names, and never a secret', { skip }, async () => {
  reset();
  person('creator', 'Asha Rao'); person('brand', 'Zen Foods');
  const r = await run(U.listUsers);
  assert.equal(r.body.data.length, 2);
  assert.equal(r.body.meta.total, 2);
  const text = JSON.stringify(r.body);
  for (const bad of ['SECRETHASH', 'tokenVersion', 'passwordHash', 'dob', 'secret@upi', 'GSTSECRET']) assert.equal(text.includes(bad), false, bad);
  const asha = r.body.data.find((x) => x.name === 'Asha Rao');
  assert.equal(asha.type, 'creator');
  assert.equal(asha.status, 'active');
  assert.ok(asha.email && asha.phone);
});

test('admin accounts never appear in the user list', { skip }, async () => {
  reset();
  person('creator', 'Asha'); User.rows.push(new User({ role: 'admin', adminLevel: 'super', email: 'boss@x.com', createdAt: new Date() }));
  const r = await run(U.listUsers);
  assert.equal(r.body.data.length, 1);
});

test('search matches name, email and phone; type, status, verification and date filters compose', { skip }, async () => {
  reset();
  const a = person('creator', 'Asha Rao');
  const b = person('brand', 'Zen Foods', { accountStatus: 'suspended', status: 'suspended', phoneVerified: true });
  person('creator', 'Ravi Kumar', { emailVerified: false });
  const ids = (r) => r.body.data.map((x) => x.id);

  assert.deepEqual(ids(await run(U.listUsers, { query: { q: 'asha' } })), [String(a._id)]);          // name
  assert.deepEqual(ids(await run(U.listUsers, { query: { q: 'zenfoods@' } })), [String(b._id)]);      // email
  assert.deepEqual(ids(await run(U.listUsers, { query: { q: String(b.phone).slice(-6) } })), [String(b._id)]); // phone
  assert.equal((await run(U.listUsers, { query: { type: 'creator' } })).body.data.length, 2);
  assert.deepEqual(ids(await run(U.listUsers, { query: { status: 'suspended' } })), [String(b._id)]);
  assert.equal((await run(U.listUsers, { query: { status: 'active' } })).body.data.length, 2);
  assert.deepEqual(ids(await run(U.listUsers, { query: { verification: 'both' } })), [String(b._id)]);
  assert.equal((await run(U.listUsers, { query: { verification: 'none' } })).body.data.length, 1);
  const d = await run(U.listUsers, { query: { from: '2026-01-02', to: '2026-01-02' } });
  assert.equal(d.body.data.length, 1);
  assert.equal(d.body.data[0].id, String(b._id));
});

test('a legacy suspended flag is shown as suspended, matching what login enforces', { skip }, async () => {
  reset();
  person('creator', 'Old Flag', { status: 'suspended', accountStatus: 'active' });
  assert.equal((await run(U.listUsers)).body.data[0].status, 'suspended');
  assert.equal((await run(U.listUsers, { query: { status: 'suspended' } })).body.data.length, 1);
  assert.equal((await run(U.listUsers, { query: { status: 'active' } })).body.data.length, 0);
});

test('sorting and server-side pagination work', { skip }, async () => {
  reset();
  for (let i = 0; i < 5; i += 1) person('creator', `Person ${i}`);
  const p1 = await run(U.listUsers, { query: { limit: '2', page: '1', sort: 'createdAt', order: 'asc' } });
  const p3 = await run(U.listUsers, { query: { limit: '2', page: '3', sort: 'createdAt', order: 'asc' } });
  assert.deepEqual(p1.body.data.map((x) => x.name), ['Person 0', 'Person 1']);
  assert.deepEqual(p3.body.data.map((x) => x.name), ['Person 4']);
  assert.deepEqual(p1.body.meta, { page: 1, limit: 2, total: 5, pages: 3 });
  const desc = await run(U.listUsers, { query: { sort: 'createdAt', order: 'desc', limit: '1' } });
  assert.equal(desc.body.data[0].name, 'Person 4');
});

test('bad parameters are a 400, and a regex search string cannot break the query', { skip }, async () => {
  reset(); person('creator', 'Asha');
  for (const query of [{ limit: '500' }, { page: '0' }, { type: 'admin' }, { status: 'bogus' }, { sort: 'passwordHash' }, { from: 'yesterday' }]) {
    assert.equal((await run(U.listUsers, { query })).error.status, 400, JSON.stringify(query));
  }
  assert.equal((await run(U.listUsers, { query: { from: '2026-02-01', to: '2026-01-01' } })).error.status, 400);
  const r = await run(U.listUsers, { query: { q: '(.*)+$[' } });
  assert.equal(r.error, undefined);
  assert.equal(r.body.data.length, 0);
});

test('an empty database is an empty list, not an error', { skip }, async () => {
  reset();
  const r = await run(U.listUsers);
  assert.deepEqual(r.body.data, []);
  assert.equal(r.body.meta.total, 0);
  assert.equal(r.body.meta.pages, 1);
});

/* ───────────────────────── roles ───────────────────────── */

test('Finance gets a reduced view with no contact data, and cannot search by contact', { skip }, async () => {
  reset();
  const a = person('creator', 'Asha Rao');
  const r = await run(U.listUsers, { level: 'finance' });
  const row = r.body.data[0];
  assert.deepEqual(Object.keys(row).sort(), ['createdAt', 'emailVerified', 'id', 'name', 'phoneVerified', 'status', 'type']);
  assert.equal(JSON.stringify(r.body).includes(a.email), false);
  assert.equal((await run(U.listUsers, { level: 'finance', query: { q: a.email } })).body.data.length, 0, 'contact search disabled');
  assert.equal((await run(U.listUsers, { level: 'finance', query: { q: 'asha' } })).body.data.length, 1, 'name search still works');
  const d = await run(U.getUser, { level: 'finance', params: { id: String(a._id) } });
  assert.equal(JSON.stringify(d.body).includes(a.email), false);
  assert.equal(d.body.data.statusHistory, undefined);
});

test('the gates: Support and Finance may read, only Support (and Super) may act, nobody else gets in', () => {
  assert.equal(gate(['support', 'finance'], 'support'), true);
  assert.equal(gate(['support', 'finance'], 'finance'), true);
  assert.equal(gate(['support'], 'support'), true);
  assert.equal(gate(['support'], 'finance'), false, 'Finance is read-only');
  assert.equal(gate(['support'], 'super'), true);
  const routes = src('modules/admin/admin.routes.js');
  const line = (frag) => routes.split('\n').find((l) => l.includes(frag));
  assert.match(line("'/management/users'"), /MONEY_READ/);
  assert.match(line("'/management/users/:id'"), /MONEY_READ/);
  assert.match(line("'/management/users/:id/status'"), /requireAdminLevel\('support'\)/);
});

/* ───────────────────────── detail ───────────────────────── */

test('details: real profile data, completion from stored fields, no secrets, bad ids refused', { skip }, async () => {
  reset();
  const a = person('creator', 'Asha Rao', { connectedAccounts: ['instagram'], onboardingStage: 'profile_completed' });
  const d = await run(U.getUser, { params: { id: String(a._id) } });
  const x = d.body.data;
  assert.equal(x.name, 'Asha Rao');
  assert.equal(x.email, a.email);
  assert.equal(x.onboardingStage, 'profile_completed');
  assert.deepEqual(x.connectedAccounts, ['instagram']);
  assert.equal(x.profileCompletion.find((c) => c.label === 'Profile photo').done, false);
  assert.equal(x.profileCompletion.find((c) => c.label === 'Bio').done, true);
  assert.equal(x.profileRecord.type, 'creator');
  const text = JSON.stringify(d.body);
  for (const bad of ['SECRETHASH', 'tokenVersion', 'secret@upi', 'dob']) assert.equal(text.includes(bad), false, bad);

  assert.equal((await run(U.getUser, { params: { id: 'not-an-id' } })).error.status, 400);
  assert.equal((await run(U.getUser, { params: { id: '0'.repeat(24) } })).error.status, 404);
  const admin = new User({ role: 'admin', adminLevel: 'super' }); User.rows.push(admin);
  assert.equal((await run(U.getUser, { params: { id: String(admin._id) } })).error.status, 404, 'admins are not users here');
});

/* ───────────────────────── status changes ───────────────────────── */

test('suspend then reactivate: both status fields change, the audit has who and why, history shows it', { skip }, async () => {
  reset();
  const a = person('creator', 'Asha Rao');
  const s = await run(U.setUserStatus, { level: 'support', params: { id: String(a._id) }, body: { status: 'suspended', reason: 'Spam reports' } });
  assert.equal(s.body.data.status, 'suspended');
  assert.equal(a.accountStatus, 'suspended');
  assert.equal(a.status, 'suspended');
  assert.equal(a.enforcementLevel, 'suspension');
  const log = audits.at(-1);
  assert.equal(log.action, 'user.suspend');
  assert.equal(log.actor, 'admin1');
  assert.equal(log.after.reason, 'Spam reports');
  assert.equal(log.before.status, 'active');

  const again = await run(U.setUserStatus, { params: { id: String(a._id) }, body: { status: 'suspended' } });
  assert.equal(again.error.status, 409);

  const r = await run(U.setUserStatus, { params: { id: String(a._id) }, body: { status: 'active' } });
  assert.equal(r.body.data.status, 'active');
  assert.equal(a.status, 'active');
  assert.equal(a.enforcementLevel, 'none');
  assert.equal(audits.at(-1).action, 'user.reactivate');

  const detail = await run(U.getUser, { params: { id: String(a._id) } });
  assert.equal(detail.body.data.statusHistory.length, 2);
  assert.equal(detail.body.data.statusHistory[0].to, 'active');
});

test('restricted accounts can be suspended or activated; terminated, deleted and admin accounts cannot be changed', { skip }, async () => {
  reset();
  const r = person('creator', 'R', { accountStatus: 'restricted' });
  assert.equal((await run(U.setUserStatus, { params: { id: String(r._id) }, body: { status: 'active' } })).body.data.status, 'active');
  const r2 = person('creator', 'R2', { accountStatus: 'restricted' });
  assert.equal((await run(U.setUserStatus, { params: { id: String(r2._id) }, body: { status: 'suspended' } })).body.data.status, 'suspended');

  const t = person('brand', 'T', { accountStatus: 'terminated' });
  assert.equal((await run(U.setUserStatus, { params: { id: String(t._id) }, body: { status: 'active' } })).error.code, 'USER_STATUS_LOCKED');
  const d = person('brand', 'D', { deletedAt: new Date() });
  assert.equal((await run(U.setUserStatus, { params: { id: String(d._id) }, body: { status: 'active' } })).error.code, 'USER_STATUS_LOCKED');
  const admin = new User({ role: 'admin', adminLevel: 'super' }); User.rows.push(admin);
  assert.equal((await run(U.setUserStatus, { params: { id: String(admin._id) }, body: { status: 'suspended' } })).error.status, 404);
});

test('status input is validated: only active or suspended, strict, reason length capped', { skip }, () => {
  assert.equal(U.setStatusSchema.safeParse({ status: 'terminated' }).success, false);
  assert.equal(U.setStatusSchema.safeParse({ status: 'restricted' }).success, false);
  assert.equal(U.setStatusSchema.safeParse({ status: 'suspended', role: 'admin' }).success, false);
  assert.equal(U.setStatusSchema.safeParse({ status: 'suspended', reason: 'x'.repeat(501) }).success, false);
  assert.equal(U.setStatusSchema.safeParse({ status: 'suspended', reason: ' spam ' }).data.reason, 'spam');
});

test('invalid and unknown ids on the status route are 400 / 404, and change nothing', { skip }, async () => {
  reset();
  assert.equal((await run(U.setUserStatus, { params: { id: 'zzz' }, body: { status: 'suspended' } })).error.status, 400);
  assert.equal((await run(U.setUserStatus, { params: { id: '0'.repeat(24) }, body: { status: 'suspended' } })).error.status, 404);
  assert.equal(audits.length, 0);
});

test('the controller never selects secrets and the routes sit behind the admin wall', () => {
  const c = src('modules/admin/userManagement.controller.js');
  for (const bad of ['passwordHash', 'tokenVersion', 'payoutMethod', 'billing', 'gstin', 'dob']) {
    assert.equal(new RegExp(`select\\([^)]*${bad}`).test(c), false, `${bad} must not be selected`);
  }
  const routes = src('modules/admin/admin.routes.js');
  assert.ok(routes.indexOf("'/management/users'") > routes.indexOf('router.use(requirePasswordChanged)'));
});