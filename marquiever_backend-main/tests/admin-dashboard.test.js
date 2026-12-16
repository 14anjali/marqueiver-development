import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

process.env.INTEGRATION_MODE = 'mock';
process.env.NODE_ENV = 'test';

/**
 * Dashboard (Module 03). The real controller runs against stand-in models that
 * return canned aggregation output and record which collections were touched.
 * That proves the things this module is responsible for: who is shown what, which
 * collections each role's branch is allowed to read, how the date filter is
 * resolved, and that raw rows are turned into the right numbers. It cannot prove
 * MongoDB's own $group arithmetic.
 */
const skip = typeof mock.module === 'function' ? false : 'run with --experimental-test-module-mocks';

const touched = new Set();
let canned = {};
const model = (name) => {
  const hit = () => touched.add(name);
  const q = (v) => { const o = { sort: () => o, limit: () => o, select: () => o, lean: () => o, then: (a, b) => Promise.resolve(v).then(a, b) }; return o; };
  return {
    aggregate: async (pipeline) => {
      hit();
      const key = pipeline.some((s) => s.$unwind) ? `${name}.unwind` : `${name}.aggregate`;
      const v = canned[key] ?? canned[`${name}.aggregate`] ?? [];
      return typeof v === 'function' ? v(pipeline) : v;
    },
    countDocuments: async (f) => { hit(); const v = canned[`${name}.count`] ?? 0; return typeof v === 'function' ? v(f) : v; },
    find: () => { hit(); return q(canned[`${name}.find`] ?? []); },
  };
};
const names = ['User', 'Campaign', 'Deal', 'Verification', 'Transaction', 'Message', 'ActivityLog', 'AdminAuditLog', 'Payout'];
const M = Object.fromEntries(names.map((n) => [n, model(n)]));
const Dispute = model('Dispute'); const RoleReq = model('AdminRoleRequest');

let D;
if (!skip) {
  const u = (p) => new URL(p, import.meta.url).href;
  mock.module(u('../src/models/index.js'), { namedExports: M });
  mock.module(u('../src/models/Dispute.js'), { namedExports: { Dispute, OPEN_STAGES: ['raised', 'hold', 'review', 'evidence_review', 'resolution', 'settlement'] } });
  mock.module(u('../src/models/AdminRoleRequest.js'), { namedExports: { AdminRoleRequest: RoleReq } });
  D = await import('../src/modules/admin/dashboard.controller.js');
}
const src = (p) => fs.readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');

function call(level, query = {}) {
  touched.clear();
  return new Promise((resolve) => {
    const out = {};
    const res = { status(c) { out.status = c; return this; }, json(b) { out.body = b; resolve(out); } };
    D.getDashboard({ auth: { sub: 'a1', role: 'admin', adminLevel: level }, query }, res, (e) => { out.error = e; resolve(out); });
    setTimeout(() => resolve(out), 5000);
  });
}
const MONEY_MODELS = ['Transaction', 'Payout'];

/* ───────────────────────── role isolation ───────────────────────── */

test('Support never reads a money collection and receives no money fields', { skip }, async () => {
  canned = { 'Verification.aggregate': [{ _id: 'creator', count: 3 }], 'Dispute.aggregate': [{ _id: 'review', count: 2 }], 'Message.count': 4 };
  const r = await call('support');
  assert.equal(r.status, 200);
  for (const m of MONEY_MODELS) assert.equal(touched.has(m), false, `${m} must not be read for Support`);
  const text = JSON.stringify(r.body.data);
  for (const k of ['payments', 'gmv', 'commission', 'payout', 'revenue', 'transactions']) {
    assert.equal(text.toLowerCase().includes(k), false, `Support response mentions ${k}`);
  }
  assert.equal(r.body.data.level, 'support');
  assert.equal(r.body.data.verifications.pending, 3);
  assert.equal(r.body.data.disputes.open, 2);
  assert.equal(r.body.data.queues.flaggedMessages, 4);
});

test('Finance receives money and finance cases, and no platform user or campaign totals', { skip }, async () => {
  canned = { 'Payout.aggregate': [{ _id: 'pending', count: 2, net: 500 }, { _id: 'failed', count: 1, net: 100 }], 'Deal.count': 3 };
  const r = await call('finance');
  assert.equal(r.status, 200);
  assert.equal(touched.has('User'), false);
  assert.equal(touched.has('Campaign'), false);
  assert.equal(touched.has('Verification'), false);
  assert.equal(r.body.data.payments.pendingPayouts.count, 2);
  assert.equal(r.body.data.payments.pendingPayouts.net, 500);
  assert.equal(r.body.data.cases.escrowNeedsReview, 3);
  assert.ok(r.body.data.alerts.some((a) => a.key === 'failedPayouts' && a.count === 1));
});

test('Super sees the platform overview and payments', { skip }, async () => {
  canned = {
    'User.aggregate': (p) => (p[0].$match.createdAt ? [{ _id: 'creator', count: 4 }, { _id: 'brand', count: 1 }]
      : p[1]?.$group?._id === '$accountStatus' ? [{ _id: 'active', count: 90 }, { _id: 'suspended', count: 5 }, { _id: 'restricted', count: 2 }]
        : [{ _id: 'creator', count: 80 }, { _id: 'brand', count: 20 }]),
    'Campaign.aggregate': [{ _id: 'open', count: 7 }, { _id: 'closed', count: 3 }],
    'Campaign.unwind': [{ _id: 'shortlisted', count: 6 }, { _id: 'applied', count: 4 }],
    'Deal.aggregate': [{ _id: 'in_progress', count: 5 }, { _id: 'submitted', count: 2 }, { _id: 'completed', count: 9 }],
    'Verification.aggregate': [{ _id: 'creator', count: 3 }, { _id: 'brand', count: 2 }],
    'Dispute.aggregate': [{ _id: 'review', count: 1 }],
    'Campaign.count': 6,
  };
  const r = await call('super', { range: '7d' });
  const d = r.body.data;
  assert.equal(d.users.total, 100);
  assert.equal(d.users.creators, 80);
  assert.equal(d.users.newInRange.creators, 4);
  assert.equal(d.users.active, 90);
  assert.equal(d.users.inactive, 7, 'everything that is not active');
  assert.equal(d.campaigns.total, 10);
  assert.equal(d.campaigns.byStatus.open, 7);
  assert.equal(d.applications.total, 10);
  assert.equal(d.collaborations.ongoing, 7);
  assert.equal(d.collaborations.completed, 9);
  assert.equal(d.verifications.pending, 5);
  assert.equal(d.disputes.open, 1);
  assert.ok(d.payments);
  assert.equal(d.growth.creators.length, 6, 'six months, zero-filled');
  assert.ok(Array.isArray(d.recentActivity));
  assert.deepEqual(d.unavailable, ['supportTickets']);
});

test('an empty database returns zeros and empty lists, not errors', { skip }, async () => {
  canned = {};
  for (const level of ['super', 'support', 'finance']) {
    const r = await call(level);
    assert.equal(r.status, 200, level);
    assert.deepEqual(r.body.data.alerts, []);
  }
});

test('an unknown level gets nothing', { skip }, async () => {
  assert.equal((await call('mystery')).error.status, 403);
  assert.equal((await call(undefined)).error.status, 403);
});

test('a role or level in the query string changes nothing', { skip }, async () => {
  canned = {};
  const r = await call('support', { level: 'super', adminLevel: 'finance', role: 'admin' });
  assert.equal(r.body.data.level, 'support');
  assert.equal(touched.has('Payout'), false);
});

/* ───────────────────────── date filter ───────────────────────── */

test('the date filter resolves to the right window', { skip }, () => {
  const now = new Date(2026, 11, 14, 15, 30);       // 14 Dec 2026, local
  const day = 86400000;
  const today = D.resolveRange({ range: 'today' }, now);
  assert.equal(today.from.getHours(), 0); assert.equal(today.from.getDate(), 14);
  assert.equal(D.resolveRange({ range: '7d' }, now).from.getTime(), now.getTime() - 7 * day);
  assert.equal(D.resolveRange({ range: '30d' }, now).from.getTime(), now.getTime() - 30 * day);
  const month = D.resolveRange({ range: 'month' }, now);
  assert.equal(month.from.getDate(), 1); assert.equal(month.from.getMonth(), 11);
  const c = D.resolveRange({ range: 'custom', from: '2026-12-01', to: '2026-12-05' }, now);
  assert.equal(c.to.getHours(), 23, 'end date is inclusive');
  const future = D.resolveRange({ range: 'custom', from: '2026-12-01', to: '2027-03-01' }, now);
  assert.ok(future.to <= now, 'never reaches past now');
});

test('invalid custom ranges are a 400, and the filter reaches the queries', { skip }, async () => {
  for (const q of [{ range: 'custom' }, { range: 'custom', from: 'x', to: 'y' }, { range: 'custom', from: '2026-12-05', to: '2026-12-01' },
    { range: 'custom', from: '2020-01-01', to: '2026-01-01' }, { range: 'forever' }]) {
    assert.equal((await call('super', q)).error.status, 400, JSON.stringify(q));
  }
  const seen = [];
  canned = { 'User.aggregate': (p) => { if (p[0].$match.createdAt) seen.push(p[0].$match.createdAt); return []; } };
  await call('super', { range: 'custom', from: '2026-11-01', to: '2026-11-10' });
  assert.equal(new Date(seen[0].$gte).getMonth(), 10);
  await call('super', { range: 'today' });
  assert.ok(seen.length >= 2 && seen[0].$gte.getTime() !== seen[1].$gte.getTime(), 'a different filter changes the query');
});

/* ───────────────────────── wiring ───────────────────────── */

test('the dashboard route is behind the admin wall and the password gate', () => {
  const routes = src('modules/admin/admin.routes.js');
  assert.ok(routes.indexOf("router.get('/dashboard'") > routes.indexOf('router.use(requirePasswordChanged)'));
  assert.ok(routes.indexOf("router.get('/dashboard'") > routes.indexOf('router.use(authenticate'));
});

test('the dashboard never selects bank, UPI or PAN fields', () => {
  const code = src('modules/admin/dashboard.controller.js');
  for (const word of ['bank', 'upi', 'pan', 'accountNumber', 'ifsc', 'payoutMethod']) {
    assert.equal(new RegExp(`['"$.]${word}\\b`, 'i').test(code), false, word);
  }
});

test('the Support branch contains no reference to money collections', () => {
  const code = src('modules/admin/dashboard.controller.js');
  const start = code.indexOf('async function supportView'); const end = code.indexOf('async function financeView');
  const body = code.slice(start, end);
  assert.doesNotMatch(body, /Transaction|Payout|moneyBlock/);
});