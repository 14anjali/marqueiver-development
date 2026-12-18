import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

process.env.INTEGRATION_MODE = 'mock';
process.env.NODE_ENV = 'test';

/** Campaign Management (Module 08): real handlers, fake models. Proves who sees money, what counts, and that nothing is written. */
const skip = typeof mock.module === 'function' ? false : 'run with --experimental-test-module-mocks';
const hex = (n) => String(n).padStart(24, '0');
const same = (a, b) => String(a) === String(b);
const get = (doc, k) => k.split('.').reduce((o, p) => o?.[p], doc);
const match = (doc, f) => Object.entries(f).every(([k, v]) => {
  if (k === '$and') return v.every((s) => match(doc, s));
  if (k === '$or') return v.some((s) => match(doc, s));
  const have = get(doc, k);
  if (v instanceof RegExp) return Array.isArray(have) ? have.some((h) => v.test(String(h))) : v.test(String(have ?? ''));
  if (v && typeof v === 'object' && !(v instanceof Date) && !v.toHexString) {
    return Object.entries(v).every(([op, x]) => {
      if (op === '$in') return x.some((y) => same(have, y));
      if (op === '$gte') return new Date(have) >= x;
      if (op === '$lte') return new Date(have) <= x;
      return true;
    });
  }
  return same(have, v);
});
function fake() {
  const rows = []; const M = { rows, writes: 0 };
  const q = (g) => { let l = null; const p = () => Promise.resolve().then(() => (l ??= g()));
    const o = { select: () => o, lean: () => o, populate: () => o, skip: (n) => { o.sk = n; return o; }, limit: (n) => { o.lm = n; return o; },
      sort: (s) => { o.so = s; return o; }, then: (a, b) => p().then(() => { let r = l; if (o.so) { const [[k, d]] = Object.entries(o.so); r = [...r].sort((x, y) => (get(x, k) > get(y, k) ? 1 : get(x, k) < get(y, k) ? -1 : 0) * d); } if (o.sk != null) r = r.slice(o.sk, o.sk + (o.lm ?? 1e9)); return r; }).then(a, b) };
    return o; };
  M.find = (f = {}) => q(() => rows.filter((r) => match(r, f)));
  M.findById = (id) => q(() => { const r = rows.find((x) => same(x._id, id)); return r ? { ...r } : null; });
  M.countDocuments = async (f = {}) => rows.filter((r) => match(r, f)).length;
  M.aggregate = async () => { const by = {}; rows.forEach((r) => { by[r.status] = (by[r.status] ?? 0) + 1; }); return Object.entries(by).map(([_id, count]) => ({ _id, count })); };
  for (const w of ['create', 'updateOne', 'findOneAndUpdate', 'save']) M[w] = async () => { M.writes++; };
  return M;
}
const User = fake(); const BrandProfile = fake(); const CreatorProfile = fake(); const Campaign = fake(); const Deal = fake(); const AdminAuditLog = fake();
let C;
if (!skip) {
  const u = (p) => new URL(p, import.meta.url).href;
  mock.module(u('../src/models/index.js'), { namedExports: { User, BrandProfile, CreatorProfile, Campaign, Deal, AdminAuditLog } });
  C = await import('../src/modules/admin/campaignManagement.controller.js');
}
const src = (p) => fs.readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');
const reset = () => { for (const m of [User, BrandProfile, CreatorProfile, Campaign, Deal, AdminAuditLog]) { m.rows.length = 0; m.writes = 0; } };
function run(handler, level, { query = {}, params = {} } = {}) {
  return new Promise((resolve) => {
    const out = {}; const res = { status(c) { out.status = c; return this; }, json(b) { out.body = b; resolve(out); } };
    handler({ auth: { sub: hex(999), role: 'admin', adminLevel: level }, query, params, body: {}, ip: '1.1.1.1' }, res, (e) => { out.error = e; resolve(out); });
    setTimeout(() => resolve(out), 3000);
  });
}
let n = 0;
function brand(name) {
  const id = hex(++n);
  User.rows.push({ _id: id, role: 'brand', email: `${name.toLowerCase()}@x.com` });
  BrandProfile.rows.push({ _id: hex(100 + n), user: id, companyName: name, logo: `http://l/${name}.png` });
  return id;
}
function camp(b, title, extra = {}) {
  const id = hex(300 + ++n);
  Campaign.rows.push({ _id: id, brand: b, title, status: 'open', category: 'Fashion', platforms: ['instagram'], budget: 50000, createdAt: new Date(Date.UTC(2026, 0, n)), updatedAt: new Date(),
    commercials: { creatorCount: 2, paymentModel: 'fixed', product: { offered: true, value: 9999 }, travel: { offered: true, cap: 7777 } }, applicants: [], ...extra });
  return id;
}

test('the list returns real campaigns with brand, counts, and budget only for Super', { skip }, async () => {
  reset();
  const a = brand('Acme');
  camp(a, 'Summer', { applicants: [{ creator: hex(1), status: 'applied' }, { creator: hex(2), status: 'selected' }, { creator: hex(3), status: 'accepted' }] });
  const sup = (await run(C.listCampaigns, 'support')).body;
  assert.equal(sup.data[0].brand.name, 'Acme');
  assert.equal(sup.data[0].applications, 3); assert.equal(sup.data[0].selected, 2, 'legacy accepted counts as selected');
  assert.equal('budget' in sup.data[0], false);
  assert.equal(JSON.stringify(sup).includes('50000'), false);
  assert.equal((await run(C.listCampaigns, 'super')).body.data[0].budget, 50000);
  assert.equal(sup.meta.total, 1);
});

test('search, brand, status, category, platform and date filters compose', { skip }, async () => {
  reset();
  const a = brand('Acme'); const z = brand('Zed');
  camp(a, 'Summer'); camp(z, 'Winter', { status: 'draft', category: 'Tech', platforms: ['youtube'] }); camp(a, 'Autumn', { status: 'closed' });
  const t = async (query) => (await run(C.listCampaigns, 'super', { query })).body.data.map((x) => x.title).sort();
  assert.deepEqual(await t({ q: 'winter' }), ['Winter']);
  assert.deepEqual(await t({ q: 'acme' }), ['Autumn', 'Summer'], 'search matches the brand name');
  assert.deepEqual(await t({ brand: 'zed' }), ['Winter']);
  assert.deepEqual(await t({ brandId: a }), ['Autumn', 'Summer']);
  assert.deepEqual(await t({ status: 'draft' }), ['Winter']);
  assert.deepEqual(await t({ category: 'tech' }), ['Winter']);
  assert.deepEqual(await t({ platform: 'YouTube' }), ['Winter']);
  assert.deepEqual(await t({ brand: 'nobody' }), []);
  const day = Campaign.rows[0].createdAt.toISOString().slice(0, 10);
  assert.deepEqual(await t({ from: day, to: day }), ['Summer']);
});

test('bad parameters are 400; Support cannot sort by money; a regex cannot break search', { skip }, async () => {
  reset(); brand('Acme');
  for (const [lvl, query] of [['super', { status: 'paused' }], ['super', { page: '0' }], ['super', { limit: '999' }], ['super', { brandId: 'x' }],
    ['super', { sort: 'password' }], ['support', { sort: 'budget' }], ['super', { from: '2026-02-02', to: '2026-02-01' }]]) {
    assert.equal((await run(C.listCampaigns, lvl, { query })).error?.status, 400, JSON.stringify(query));
  }
  assert.equal((await run(C.listCampaigns, 'super', { query: { q: '.*(' } })).body.data.length, 0);
});

test('the summary counts real statuses and invents none', { skip }, async () => {
  reset(); const a = brand('Acme');
  camp(a, 'a'); camp(a, 'b', { status: 'pending_review' }); camp(a, 'c', { status: 'closed' }); camp(a, 'd', { status: 'draft' });
  const s = (await run(C.getSummary, 'support')).body.data;
  assert.deepEqual([s.total, s.open, s.draft, s.closed, s.awaitingApproval, s.rejected], [4, 1, 1, 1, 1, 0]);
  assert.equal('paused' in s || 'cancelled' in s, false);
  reset(); assert.equal((await run(C.getSummary, 'support')).body.data.total, 0);
});

test('detail: participation, collaborations, activity from recorded data; money hidden from Support', { skip }, async () => {
  reset();
  const a = brand('Acme');
  const c1 = hex(11); const c2 = hex(12);
  CreatorProfile.rows.push({ user: c1, displayName: 'Zoe' });
  const id = camp(a, 'Summer', { publishedAt: new Date('2026-02-01'), applicants: [
    { creator: c1, status: 'selected', appliedAt: new Date(), submission: { proposedPrice: 12345 }, history: [{ status: 'applied', at: new Date('2026-02-02'), byRole: 'creator' }, { status: 'selected', at: new Date('2026-02-03'), byRole: 'brand' }] },
    { creator: c2, status: 'pending', history: [] }] });
  Deal.rows.push({ _id: hex(500), campaign: id, creator: c1, state: 'in_progress' });
  AdminAuditLog.rows.push({ _id: hex(600), entityType: 'Campaign', entityId: id, action: 'campaign.approved', createdAt: new Date(), actor: { adminName: 'Sam' } });
  const sup = (await run(C.getCampaign, 'support', { params: { id } })).body.data;
  assert.equal(sup.participation.total, 2);
  assert.deepEqual(sup.participation.byStatus, { selected: 1, applied: 1 });
  assert.deepEqual(sup.participation.collaborations.byState, { in_progress: 1 });
  assert.equal(sup.participation.applicants[0].name, 'Zoe'); assert.equal(sup.participation.applicants[0].dealState, 'in_progress');
  assert.equal(sup.activity.participation[0].status, 'selected'); assert.equal(sup.activity.admin[0].by, 'Sam');
  assert.ok(sup.timeline.events.some((e) => e.label === 'Published to creators'));
  const text = JSON.stringify(sup);
  for (const secret of ['50000', '9999', '7777', '12345']) assert.equal(text.includes(secret), false, `Support must not see ${secret}`);
  const sup2 = (await run(C.getCampaign, 'super', { params: { id } })).body.data;
  assert.equal(sup2.commercials.budget, 50000); assert.equal(sup2.commercials.productValue, 9999); assert.equal(sup2.participation.applicants[0].proposedPrice, 12345);
  assert.equal(sup2.actions.canDecide, false); assert.equal(sup2.supportTickets, null);
});

test('only a pending_review campaign offers the existing decision', { skip }, async () => {
  reset(); const a = brand('Acme'); const id = camp(a, 'Q', { status: 'pending_review', review: { submittedAt: new Date() } });
  assert.equal((await run(C.getCampaign, 'support', { params: { id } })).body.data.actions.canDecide, true);
});

test('detail ids are validated and unknown campaigns are 404', { skip }, async () => {
  reset();
  assert.equal((await run(C.getCampaign, 'support', { params: { id: 'zz' } })).error?.status, 400);
  assert.equal((await run(C.getCampaign, 'support', { params: { id: hex(9) } })).error?.status, 404);
});

test('the module is read-only, Support/Super only, and adds no model', { skip }, async () => {
  const c = src('modules/admin/campaignManagement.controller.js');
  assert.equal(/\.(save|create|updateOne|findOneAndUpdate|deleteOne|updateMany)\(/.test(c), false);
  assert.equal(/\bmodel\(|new Schema/.test(c), false);
  const lines = src('modules/admin/admin.routes.js').split('\n').filter((l) => l.includes('/management/campaigns'));
  assert.equal(lines.length, 3);
  for (const l of lines) assert.match(l, /router\.get\(.*OPS/, l);
  reset(); brand('Acme'); camp(Object.values(User.rows)[0]._id, 'x');
  await run(C.listCampaigns, 'super'); await run(C.getCampaign, 'super', { params: { id: Campaign.rows[0]._id } });
  assert.equal(Campaign.writes + Deal.writes + AdminAuditLog.writes, 0);
});