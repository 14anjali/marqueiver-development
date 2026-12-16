import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

process.env.INTEGRATION_MODE = 'mock';
process.env.NODE_ENV = 'test';

/**
 * Brand Management (Module 06). Handlers are the real ones; only the models
 * beneath them are replaced, so these tests prove who sees what, that nothing sensitive
 * leaves the API, and how related context is limited — not MongoDB.
 */
const skip = typeof mock.module === 'function' ? false : 'run with --experimental-test-module-mocks';

const hex = (n) => String(n).padStart(24, '0');
const same = (a, b) => String(a) === String(b);
const match = (doc, f) => Object.entries(f).every(([k, v]) => {
  if (k === '$and') return v.every((s) => match(doc, s));
  if (k === '$or') return v.some((s) => match(doc, s));
  const have = doc[k];
  if (v instanceof RegExp) return v.test(String(have ?? ''));
  if (v && typeof v === 'object' && !(v instanceof Date) && !(v instanceof RegExp) && !v.toHexString) {
    return Object.entries(v).every(([op, x]) => {
      if (op === '$in') return x.some((y) => (Array.isArray(have) ? have.some((h) => same(h, y)) : same(have, y)));
      if (op === '$nin') return !x.some((y) => same(have, y));
      if (op === '$ne') return !same(have, x);
      if (op === '$exists') return (have !== undefined) === x;
      if (op === '$gte') return new Date(have) >= x;
      if (op === '$lte') return new Date(have) <= x;
      return true;
    });
  }
  if (Array.isArray(have)) return have.some((h) => same(h, v));
  return same(have, v);
});

function fake() {
  const rows = []; const M = { rows, calls: [] };
  const q = (get) => {
    let list = null;
    const p = () => Promise.resolve().then(() => { if (!list) list = get(); return list; });
    const o = { select: (s) => { o.sel = s; return o; }, lean: () => o, sort: () => o, skip: () => o, limit: () => o, populate: () => o,
      then: (a, b) => p().then(a, b), catch: (b) => p().catch(b) };
    return o;
  };
  M.find = (f = {}) => { M.calls.push('find'); return q(() => rows.filter((r) => match(r, f))); };
  M.findOne = (f = {}) => { M.calls.push('findOne'); return q(() => rows.find((r) => match(r, f)) ?? null); };
  M.countDocuments = async (f = {}) => rows.filter((r) => match(r, f)).length;
  M.distinct = async (field, f = {}) => [...new Set(rows.filter((r) => match(r, f)).map((r) => r[field]))];
  M.aggregate = async () => { M.calls.push('aggregate'); return M.agg ?? []; };
  return M;
}
const User = fake(); const BrandProfile = fake(); const Verification = fake(); const AdminAuditLog = fake();
const Deal = fake(); const Campaign = fake(); const Transaction = fake();

let C;
if (!skip) {
  const u = (p) => new URL(p, import.meta.url).href;
  mock.module(u('../src/middleware/audit.js'), { namedExports: { recordAudit: async () => {} } });
  // Module 05's controller is imported for `verificationSummary`; the mock names every model it imports.
  mock.module(u('../src/models/index.js'), { namedExports: { User, BrandProfile, CreatorProfile: fake(), Verification, AdminAuditLog, Deal, Campaign, Transaction,
    InstagramAccount: fake(), FacebookPage: fake(), YouTubeChannel: fake(), Payout: fake() } });
  C = await import('../src/modules/admin/brandManagement.controller.js');
}
const src = (p) => fs.readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');

function reset() {
  for (const m of [User, BrandProfile, Verification, AdminAuditLog, Deal, Campaign, Transaction]) { m.rows.length = 0; m.calls.length = 0; m.agg = undefined; }
}
let n = 0;
function brand(name, extra = {}, profile = {}) {
  const id = hex(++n);
  User.rows.push({ _id: id, role: 'brand', email: `${name.toLowerCase()}@x.com`, phone: `+91800000${String(n).padStart(4, '0')}`, emailVerified: true,
    phoneVerified: false, createdAt: new Date(Date.UTC(2026, 0, n)), ...extra });
  BrandProfile.rows.push({ _id: hex(100 + n), user: id, companyName: name, logo: 'http://img/l.png', contactPerson: `${name} Owner`, industry: 'Fashion',
    website: 'https://x.com', about: 'about', tagline: 't', location: { city: 'Pune' }, contactEmail: `${name}@c.com`,
    gstin: 'GSTIN-SECRET', billing: { legalName: 'Legal', addressLine1: '1 Main St', city: 'Pune', country: 'India' },
    socialAccounts: [{ platform: 'instagram', handle: 'b' }], ...profile });
  return id;
}
function run(handler, level, { query = {}, params = {} } = {}) {
  return new Promise((resolve) => {
    const out = {};
    const res = { status(c) { out.status = c; return this; }, json(b) { out.body = b; resolve(out); } };
    handler({ auth: { sub: 'admin1', role: 'admin', adminLevel: level }, query, params, body: {}, ip: '1.1.1.1' }, res, (e) => { out.error = e; resolve(out); });
    setTimeout(() => resolve(out), 5000);
  });
}

test('the list returns real brands with the stored profile fields, and never a secret', { skip }, async () => {
  reset();
  brand('Acme'); brand('Zed');
  User.rows.push({ _id: hex(900), role: 'creator', email: 'c@x.com', createdAt: new Date() });
  const r = await run(C.listBrands, 'support');
  assert.equal(r.body.data.length, 2, 'creators are not brands');
  const a = r.body.data.find((x) => x.name === 'Acme');
  assert.equal(a.contactPerson, 'Acme Owner');
  assert.equal(a.industry, 'Fashion');
  assert.equal(a.website, 'https://x.com');
  assert.equal(a.email, 'acme@x.com');
  assert.equal(JSON.stringify(r.body).includes('GSTIN-SECRET'), false);
  assert.equal(r.body.meta.total, 2);
});

test('search, industry, status, verification and date filters compose', { skip }, async () => {
  reset();
  const a = brand('Acme', {}, { industry: 'Fashion' });
  const b = brand('Bolt', { accountStatus: 'suspended' }, { industry: 'Tech' });
  brand('Cola', {}, { industry: 'Food and beverage', contactPerson: 'Priya' });
  Verification.rows.push({ subject: a, subjectRole: 'brand', status: 'approved', kind: 'business' });
  Verification.rows.push({ subject: b, subjectRole: 'brand', status: 'pending', kind: 'gst' });
  const names = async (query) => (await run(C.listBrands, 'super', { query })).body.data.map((x) => x.name).sort();
  assert.deepEqual(await names({ q: 'acme' }), ['Acme']);
  assert.deepEqual(await names({ q: 'priya' }), ['Cola'], 'by contact person');
  assert.deepEqual(await names({ q: 'bolt@x' }), ['Bolt'], 'by email');
  assert.deepEqual(await names({ industry: 'tech' }), ['Bolt']);
  assert.deepEqual(await names({ status: 'suspended' }), ['Bolt']);
  assert.deepEqual(await names({ verification: 'approved' }), ['Acme']);
  assert.deepEqual(await names({ verification: 'pending' }), ['Bolt']);
  assert.deepEqual(await names({ verification: 'none' }), ['Cola']);
  const day = User.rows.find((x) => x._id === a).createdAt.toISOString().slice(0, 10);
  assert.deepEqual(await names({ from: day, to: day }), ['Acme']);
});

test('bad parameters are a 400 and a regex search cannot break the query', { skip }, async () => {
  reset(); brand('Acme');
  for (const query of [{ status: 'banana' }, { page: '0' }, { limit: '999' }, { from: 'yesterday' }, { from: '2026-02-01', to: '2026-01-01' }, { sort: 'password' }]) {
    assert.equal((await run(C.listBrands, 'support', { query })).error?.status, 400, JSON.stringify(query));
  }
  assert.equal((await run(C.listBrands, 'support', { query: { q: '.*(', industry: '[' } })).body.data.length, 0);
});

test('an empty database is an empty list, not an error', { skip }, async () => {
  reset();
  const r = await run(C.listBrands, 'support');
  assert.deepEqual(r.body.data, []);
  assert.equal(r.body.meta.pages, 1);
});

test('Finance gets a reduced list: no contact data, no logo, no contact search', { skip }, async () => {
  reset(); brand('Acme');
  const row = (await run(C.listBrands, 'finance')).body.data[0];
  for (const k of ['email', 'phone', 'logo', 'contactPerson', 'website', 'lastLoginAt', 'industry']) assert.equal(k in row, false, k);
  assert.equal(row.name, 'Acme');
  const q = (query) => run(C.listBrands, 'finance', { query }).then((r) => r.body.data.length);
  assert.equal(await q({ q: 'acme@x' }), 0);
  assert.equal(await q({ q: 'Acme Owner' }), 0, 'contact person is not searchable either');
});

const fixtures = () => {
  reset();
  const id = brand('Acme');
  Verification.rows.push({ subject: id, subjectRole: 'brand', status: 'approved', kind: 'business', updatedAt: new Date() });
  Campaign.rows.push({ _id: hex(500), brand: id, title: 'Summer', status: 'open', budget: 90000, createdAt: new Date(2026, 5, 1) });
  Campaign.agg = [{ _id: 'open', count: 1 }];
  Deal.agg = [{ _id: 'completed', count: 2 }];
  Transaction.agg = [{ _id: 'success', count: 2, total: 5000 }];
  return id;
};

test('detail: real profile, verification, completion, campaigns and activity; no tax id or secret', { skip }, async () => {
  const id = fixtures();
  const d = (await run(C.getBrand, 'support', { params: { id } })).body.data;
  assert.equal(d.name, 'Acme');
  assert.equal(d.profile.contactPerson, 'Acme Owner');
  assert.equal(d.profile.address, '1 Main St, Pune, India');
  assert.equal(d.verification.overall, 'approved');
  assert.ok(d.completion.percent > 50);
  assert.ok(d.activity.some((a) => a.label === 'Account registered'));
  assert.ok(d.activity.some((a) => a.label === 'Campaign created: Summer'));
  assert.deepEqual(d.context.campaigns, { open: 1 });
  const text = JSON.stringify(d);
  assert.equal(text.includes('GSTIN-SECRET'), false);
  assert.equal(/gstin|passwordHash|accessToken/i.test(text), false);
});

test('Support gets no money; Finance and Super get escrow status; Finance gets no profile or campaigns', { skip }, async () => {
  const id = fixtures();
  const sup = (await run(C.getBrand, 'support', { params: { id } })).body.data;
  assert.equal('escrowPayments' in sup.context, false);
  assert.equal(Transaction.calls.length, 0, 'Support never queries transactions');
  assert.equal('budget' in sup.context.recentCampaigns[0], false, 'no budgets for Support');

  const fin = (await run(C.getBrand, 'finance', { params: { id } })).body.data;
  assert.deepEqual(fin.context.escrowPayments, { success: { count: 2, total: 5000 } });
  for (const k of ['email', 'phone', 'profile', 'activity', 'completion']) assert.equal(k in fin, false, k);
  for (const k of ['campaigns', 'recentCampaigns', 'applicationsReceived']) assert.equal(k in fin.context, false, k);
  assert.equal(JSON.stringify(fin).includes('acme@x.com'), false);

  const sup2 = (await run(C.getBrand, 'super', { params: { id } })).body.data;
  assert.ok(sup2.context.escrowPayments.success);
  assert.equal(sup2.context.recentCampaigns[0].budget, 90000);
  assert.equal(sup2.context.supportTickets, null, 'no ticket model, so not invented');
});

test('detail: invalid id, unknown id and a non-brand are refused', { skip }, async () => {
  reset(); brand('Acme');
  assert.equal((await run(C.getBrand, 'support', { params: { id: 'nope' } })).error.status, 400);
  assert.equal((await run(C.getBrand, 'support', { params: { id: hex(777) } })).error.status, 404);
  User.rows.push({ _id: hex(800), role: 'creator' });
  assert.equal((await run(C.getBrand, 'support', { params: { id: hex(800) } })).error.status, 404);
});

test('a brand with no profile still opens, with empty sections', { skip }, async () => {
  reset();
  const id = hex(++n); User.rows.push({ _id: id, role: 'brand', email: 'np@x.com', createdAt: new Date() });
  const d = (await run(C.getBrand, 'support', { params: { id } })).body.data;
  assert.equal(d.profile, null);
  assert.equal(d.name, null);
  assert.equal(d.completion.percent, 0);
});

test('the routes sit behind the admin wall, read-only, and the controller never selects a secret', () => {
  const routes = src('modules/admin/admin.routes.js');
  const wall = routes.indexOf('router.use(authenticate');
  const lines = routes.split('\n').filter((l) => l.includes("'/management/brands"));
  assert.equal(lines.length, 2);
  for (const l of lines) { assert.match(l, /router\.get\(/); assert.match(l, /MONEY_READ/); assert.ok(routes.indexOf(l) > wall); }
  const code = src('modules/admin/brandManagement.controller.js').split('\n').filter((l) => !l.trim().startsWith('*') && !l.trim().startsWith('/*')).join('\n');
  assert.doesNotMatch(code, /gstin|BrandPaymentMethod|passwordHash/i);
  assert.doesNotMatch(code, /\.(save|updateOne|updateMany|deleteOne|findOneAndUpdate|create)\(/, 'read-only');
});