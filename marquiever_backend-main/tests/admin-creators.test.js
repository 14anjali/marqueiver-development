import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

process.env.INTEGRATION_MODE = 'mock';
process.env.NODE_ENV = 'test';

/**
 * Creator Management (Module 05). Handlers are the real ones; only the models
 * beneath them are replaced, so these tests prove who sees what, that no token
 * leaves the API, and how each connection state is described — not MongoDB.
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
const User = fake(); const CreatorProfile = fake(); const BrandProfile = fake(); const Verification = fake();
const AdminAuditLog = fake(); const InstagramAccount = fake(); const FacebookPage = fake(); const YouTubeChannel = fake();
const Deal = fake(); const Campaign = fake(); const Payout = fake();

let C;
if (!skip) {
  const u = (p) => new URL(p, import.meta.url).href;
  mock.module(u('../src/models/index.js'), { namedExports: { User, CreatorProfile, BrandProfile, Verification, AdminAuditLog,
    InstagramAccount, FacebookPage, YouTubeChannel, Deal, Campaign, Payout } });
  mock.module(u('../src/middleware/audit.js'), { namedExports: { recordAudit: async () => {} } });
  C = await import('../src/modules/admin/creatorManagement.controller.js');
}
const src = (p) => fs.readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');

function reset() {
  for (const m of [User, CreatorProfile, BrandProfile, Verification, AdminAuditLog, InstagramAccount, FacebookPage, YouTubeChannel, Deal, Campaign, Payout]) {
    m.rows.length = 0; m.calls.length = 0; m.agg = undefined;
  }
}
let n = 0;
function creator(name, extra = {}, profile = {}) {
  const id = hex(++n);
  User.rows.push({ _id: id, role: 'creator', email: `${name.toLowerCase()}@x.com`, phone: `+91900000${String(n).padStart(4, '0')}`, emailVerified: true,
    phoneVerified: false, connectedAccounts: [], createdAt: new Date(Date.UTC(2026, 0, n)), ...extra });
  CreatorProfile.rows.push({ _id: hex(100 + n), user: id, displayName: name, avatarUrl: 'http://img/a.png', bio: 'bio', categories: ['a', 'b', 'c'],
    contactEmail: `${name}@c.com`, headline: 'h', location: { city: 'Pune' }, ...profile });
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

test('the list returns real creators with names, handles and platforms, and never a secret', { skip }, async () => {
  reset();
  const a = creator('Asha', { connectedAccounts: ['instagram'] });
  creator('Bela');
  User.rows.push({ _id: hex(900), role: 'brand', email: 'b@x.com', createdAt: new Date() });
  InstagramAccount.rows.push({ user: a, username: 'asha_ig', accessToken: 'TOKEN-SECRET' });
  const r = await run(C.listCreators, 'support');
  assert.equal(r.body.data.length, 2, 'brands are not creators');
  const asha = r.body.data.find((x) => x.name === 'Asha');
  assert.equal(asha.username, 'asha_ig');
  assert.deepEqual(asha.platforms, ['instagram']);
  assert.equal(asha.email, 'asha@x.com');
  assert.equal(JSON.stringify(r.body).includes('TOKEN-SECRET'), false);
  assert.equal(r.body.meta.total, 2);
});

test('search, platform, status, verification and date filters compose', { skip }, async () => {
  reset();
  const a = creator('Asha', { connectedAccounts: ['youtube'] });
  const b = creator('Bela', { accountStatus: 'suspended' });
  creator('Chitra');
  Verification.rows.push({ subject: a, subjectRole: 'creator', status: 'approved', kind: 'social' });
  Verification.rows.push({ subject: b, subjectRole: 'creator', status: 'pending', kind: 'email' });
  const names = async (query) => (await run(C.listCreators, 'super', { query })).body.data.map((x) => x.name).sort();
  assert.deepEqual(await names({ q: 'asha' }), ['Asha']);
  assert.deepEqual(await names({ q: 'chitra@x' }), ['Chitra'], 'by email');
  assert.deepEqual(await names({ platform: 'youtube' }), ['Asha']);
  assert.deepEqual(await names({ status: 'suspended' }), ['Bela']);
  assert.deepEqual(await names({ verification: 'approved' }), ['Asha']);
  assert.deepEqual(await names({ verification: 'pending' }), ['Bela']);
  assert.deepEqual(await names({ verification: 'none' }), ['Chitra']);
  const day = User.rows.find((x) => x._id === a).createdAt.toISOString().slice(0, 10);
  assert.deepEqual(await names({ from: day, to: day }), ['Asha']);
});

test('bad parameters are a 400 and a regex search cannot break the query', { skip }, async () => {
  reset(); creator('Asha');
  for (const query of [{ status: 'banana' }, { platform: 'tiktok' }, { page: '0' }, { limit: '999' }, { from: 'yesterday' }, { from: '2026-02-01', to: '2026-01-01' }]) {
    assert.equal((await run(C.listCreators, 'support', { query })).error?.status, 400, JSON.stringify(query));
  }
  assert.equal((await run(C.listCreators, 'support', { query: { q: '.*(' } })).body.data.length, 0);
});

test('an empty database is an empty list, not an error', { skip }, async () => {
  reset();
  const r = await run(C.listCreators, 'support');
  assert.deepEqual(r.body.data, []);
  assert.equal(r.body.meta.pages, 1);
});

test('Finance gets a reduced list: no contact data, no photo, no contact search', { skip }, async () => {
  reset(); creator('Asha');
  const r = await run(C.listCreators, 'finance');
  const row = r.body.data[0];
  for (const k of ['email', 'phone', 'avatarUrl', 'lastLoginAt', 'username']) assert.equal(k in row, false, k);
  assert.equal(row.name, 'Asha');
  assert.equal((await run(C.listCreators, 'finance', { query: { q: 'asha@x' } })).body.data.length, 0, 'contact search does nothing');
});

const detailFixtures = () => {
  reset();
  const id = creator('Asha', { connectedAccounts: ['instagram', 'facebook', 'youtube'] });
  InstagramAccount.rows.push({ user: id, username: 'asha_ig', followers: 10, status: 'connected', accessToken: 'IG-SECRET',
    insights: { reach: 5, accessToken: 'NESTED-SECRET' }, createdAt: new Date(2026, 1, 1) });
  FacebookPage.rows.push(
    { user: id, name: 'Page A', isPrimary: true, status: 'connected', pageAccessToken: 'FB-SECRET', recentPosts: [1, 2, 3, 4, 5, 6, 7].map((i) => ({ id: i, access_token: 'POST-SECRET' })), createdAt: new Date(2026, 1, 2) },
    { user: id, name: 'Page B', status: 'expired', createdAt: new Date(2026, 1, 3) });
  YouTubeChannel.rows.push({ user: id, title: 'Chan', status: 'connected', refreshToken: 'YT-SECRET', tokenExpiresAt: new Date(Date.now() - 1000), createdAt: new Date(2026, 1, 4) });
  Verification.rows.push({ subject: id, subjectRole: 'creator', status: 'approved', kind: 'social', documents: ['http://private/doc.pdf'], updatedAt: new Date() });
  return id;
};

test('detail: real profile, three platforms, completion, activity; no token anywhere', { skip }, async () => {
  const id = detailFixtures();
  const r = await run(C.getCreator, 'support', { params: { id } });
  const d = r.body.data;
  assert.equal(d.name, 'Asha');
  assert.equal(d.profile.bio, 'bio');
  assert.equal(d.social.instagram.state, 'connected');
  assert.equal(d.social.facebook.pages.length, 2);
  assert.equal(d.social.facebook.pages[0].recentPosts.length, 5, 'posts are capped');
  assert.ok(d.completion.percent > 0);
  assert.ok(d.activity.some((a) => a.label === 'Account registered'));
  const text = JSON.stringify(r.body);
  for (const secret of ['IG-SECRET', 'NESTED-SECRET', 'FB-SECRET', 'POST-SECRET', 'YT-SECRET', 'private/doc.pdf']) {
    assert.equal(text.includes(secret), false, secret);
  }
  assert.equal(/accessToken|refreshToken|pageAccessToken/i.test(text), false);
});

test('connection states: connected, expired, disconnected, passed expiry, and not connected', { skip }, async () => {
  const id = detailFixtures();
  const d = (await run(C.getCreator, 'support', { params: { id } })).body.data;
  const [a, b] = d.social.facebook.pages;
  assert.equal(a.connection.state, 'connected');
  assert.equal(b.connection.state, 'expired');
  assert.match(b.connection.note, /reconnect/);
  assert.equal(d.social.youtube.state, 'attention', 'status connected but expiry has passed');

  reset(); const lone = creator('Lone');
  const e = (await run(C.getCreator, 'support', { params: { id: lone } })).body.data;
  assert.equal(e.social.instagram.state, 'not_connected');
  assert.equal(e.social.instagram.account, null);
  assert.deepEqual(e.social.facebook.pages, []);
  InstagramAccount.rows.push({ user: lone, status: 'revoked' });
  assert.equal((await run(C.getCreator, 'support', { params: { id: lone } })).body.data.social.instagram.state, 'revoked');
});

test('Support gets no money; Finance and Super get payout status; Finance gets no profile or social', { skip }, async () => {
  const id = detailFixtures();
  Payout.agg = [{ _id: 'paid', count: 2, net: 500 }];
  Deal.agg = [{ _id: 'completed', count: 3 }];
  Campaign.agg = [{ _id: 'selected', count: 1 }];

  const sup = await run(C.getCreator, 'support', { params: { id } });
  assert.equal('payouts' in sup.body.data.context, false);
  assert.equal(Payout.calls.length, 0, 'Support never queries payouts');
  assert.deepEqual(sup.body.data.context.applications, { selected: 1 });

  const fin = await run(C.getCreator, 'finance', { params: { id } });
  assert.deepEqual(fin.body.data.context.payouts, { paid: { count: 2, net: 500 } });
  for (const k of ['email', 'phone', 'profile', 'social', 'activity', 'completion']) assert.equal(k in fin.body.data, false, k);
  assert.equal('applications' in fin.body.data.context, false);
  assert.equal(JSON.stringify(fin.body).includes('asha@x.com'), false);

  const sup2 = await run(C.getCreator, 'super', { params: { id } });
  assert.ok(sup2.body.data.context.payouts.paid);
  assert.equal(sup2.body.data.context.supportTickets, null, 'no ticket model, so not invented');
});

test('detail: invalid id, unknown id and a non-creator are refused', { skip }, async () => {
  reset(); creator('Asha');
  assert.equal((await run(C.getCreator, 'support', { params: { id: 'nope' } })).error.status, 400);
  assert.equal((await run(C.getCreator, 'support', { params: { id: hex(777) } })).error.status, 404);
  User.rows.push({ _id: hex(800), role: 'brand' });
  assert.equal((await run(C.getCreator, 'support', { params: { id: hex(800) } })).error.status, 404);
});

test('scrub removes credential-looking keys at any depth', { skip }, () => {
  const out = C.scrub({ a: 1, access_token: 'x', n: { refreshToken: 'y', ok: [{ client_secret: 'z', v: 2 }] } });
  assert.deepEqual(out, { a: 1, n: { ok: [{ v: 2 }] } });
});

test('the routes sit behind the admin wall, read-only, and the controller never selects a credential', () => {
  const routes = src('modules/admin/admin.routes.js');
  const wall = routes.indexOf('router.use(authenticate');
  const lines = routes.split('\n').filter((l) => l.includes("'/management/creators"));
  assert.equal(lines.length, 2);
  for (const l of lines) { assert.match(l, /router\.get\(/); assert.match(l, /MONEY_READ/); assert.ok(routes.indexOf(l) > wall); }
  const code = src('modules/admin/creatorManagement.controller.js').split('\n').filter((l) => !l.trim().startsWith('*') && !l.trim().startsWith('/*')).join('\n');
  assert.doesNotMatch(code, /\+accessToken|\+refreshToken|\+pageAccessToken|\+userAccessToken/);
  assert.doesNotMatch(code, /\.(save|updateOne|updateMany|deleteOne|findOneAndUpdate|create)\(/, 'read-only');
});