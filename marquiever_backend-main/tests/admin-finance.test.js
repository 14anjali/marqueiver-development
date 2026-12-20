import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

process.env.INTEGRATION_MODE = 'mock';
process.env.NODE_ENV = 'test';

/** Finance & Payments (Module 10): real handlers over fake models. Proves the money vocabulary, snapshots, masking, config warnings and access. */
const skip = typeof mock.module === 'function' ? false : 'run with --experimental-test-module-mocks';
const hex = (n) => String(n).padStart(24, '0');
const same = (a, b) => String(a) === String(b);
const get = (doc, k) => k.split('.').reduce((o, p) => o?.[p], doc);
const match = (doc, f) => Object.entries(f).every(([k, v]) => {
  if (k === '$and') return v.every((s) => match(doc, s));
  if (k === '$or') return v.some((s) => match(doc, s));
  const have = get(doc, k);
  if (v instanceof RegExp) return v.test(String(have ?? ''));
  if (v && typeof v === 'object' && !(v instanceof Date) && !v.toHexString) {
    return Object.entries(v).every(([op, x]) => {
      if (op === '$in') return x.some((y) => same(have, y));
      if (op === '$ne') return !same(have, x);
      if (op === '$gte') return new Date(have) >= x;
      if (op === '$lte') return new Date(have) <= x;
      if (op === '$lt') return new Date(have) < x;
      return true;
    });
  }
  return same(have, v);
});
const sorter = (so) => { const [[k, d]] = Object.entries(so); return (x, y) => (get(x, k) > get(y, k) ? 1 : get(x, k) < get(y, k) ? -1 : 0) * d; };
const expr = (e, d) => {
  if (e === null) return null;
  if (typeof e === 'string') return get(d, e.slice(1));
  if (e.$year) return new Date(get(d, e.$year.slice(1))).getUTCFullYear() ;
  if (e.$month) return new Date(get(d, e.$month.slice(1))).getUTCMonth() + 1;
  return Object.fromEntries(Object.entries(e).map(([k, v]) => [k, expr(v, d)]));
};
function fake() {
  const rows = []; const M = { rows, writes: 0 };
  const q = (g) => { let l = null; const p = () => Promise.resolve().then(() => (l ??= g()));
    const o = { select: () => o, lean: () => o, populate: () => o, skip: (n) => { o.sk = n; return o; }, limit: (n) => { o.lm = n; return o; }, sort: (s) => { o.so = s; return o; },
      then: (a, b) => p().then(() => { let r = l; if (Array.isArray(r)) { if (o.so) r = [...r].sort(sorter(o.so)); if (o.sk != null) r = r.slice(o.sk, o.sk + (o.lm ?? 1e9)); else if (o.lm) r = r.slice(0, o.lm); } return r; }).then(a, b) };
    return o; };
  M.find = (f = {}) => q(() => rows.filter((r) => match(r, f)));
  M.findById = (id) => q(() => { const r = rows.find((x) => same(x._id, id)); return r ? { ...r } : null; });
  M.countDocuments = async (f = {}) => rows.filter((r) => match(r, f)).length;
  M.aggregate = async (pipe) => {
    let docs = rows;
    for (const st of pipe) {
      if (st.$match) docs = docs.filter((d) => match(d, st.$match));
      else if (st.$group) {
        const g = new Map();
        for (const d of docs) {
          const key = JSON.stringify(expr(st.$group._id, d)); const acc = g.get(key) ?? { _id: expr(st.$group._id, d) };
          for (const [name, op] of Object.entries(st.$group)) { if (name === '_id') continue; const v = op.$sum === 1 ? 1 : Number(expr(op.$sum, d) ?? 0); acc[name] = (acc[name] ?? 0) + v; }
          g.set(key, acc);
        }
        docs = [...g.values()];
      } else throw new Error('unsupported stage');
    }
    return docs;
  };
  return M;
}
const User = fake(); const BrandProfile = fake(); const CreatorProfile = fake(); const Campaign = fake(); const Deal = fake(); const Transaction = fake(); const Payout = fake(); const CommissionRecord = fake();
let C; let auth;
if (!skip) {
  const u = (p) => new URL(p, import.meta.url).href;
  mock.module(u('../src/models/index.js'), { namedExports: { User, BrandProfile, CreatorProfile, Campaign, Deal, Transaction, Payout, CommissionRecord } });
  C = await import('../src/modules/admin/financeManagement.controller.js');
  auth = await import('../src/middleware/auth.js').catch(() => null);
}
const src = (p) => fs.readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');
const reset = () => [User, BrandProfile, CreatorProfile, Campaign, Deal, Transaction, Payout, CommissionRecord].forEach((m) => { m.rows.length = 0; });
function run(handler, level, { query = {}, params = {} } = {}) {
  return new Promise((resolve) => {
    const out = {}; const res = { status(c) { out.status = c; return this; }, json(b) { out.body = b; resolve(out); } };
    handler({ auth: { sub: hex(999), role: 'admin', adminLevel: level }, query, params, body: {}, ip: '1.1.1.1' }, res, (e) => { out.error = e; resolve(out); });
    setTimeout(() => resolve(out), 3000);
  });
}
const now = new Date();
const ago = (days) => new Date(now.getTime() - days * 86400000);
let n = 0;
function world() {
  reset();
  const b = hex(1); const c = hex(2);
  BrandProfile.rows.push({ user: b, companyName: 'Acme', logo: 'l.png' }); CreatorProfile.rows.push({ user: c, displayName: 'Zoe', avatarUrl: 'a.png' });
  const camp = hex(50); Campaign.rows.push({ _id: camp, title: 'Summer' });
  const deal = hex(60);
  Deal.rows.push({ _id: deal, title: 'Reel deal', state: 'completed', brand: b, creator: c, campaign: camp, terms: { amount: 80000 },
    commission: { ratePct: 12.5, snapshotAt: ago(40), amount: 10000, creatorNet: 70000 },
    escrow: { schedule: { commissionPct: 12.5, commission: 10000, creatorNet: 70000, advance: { amount: 35000, funded: true }, balance: { amount: 35000, funded: true } }, settlement: { creatorPayout: 70000, brandRefund: 0 } } });
  const T = (type, status, amount, extra = {}) => { const id = hex(100 + ++n); Transaction.rows.push({ _id: id, deal, fromUser: b, type, status, amount, gateway: 'cashfree', gatewayRef: `ref_${n}`, createdAt: ago(1), meta: { card: '4111' }, history: [{ status, at: ago(1), by: 'gateway' }], ...extra }); return id; };
  const ids = {
    fund: T('escrow_fund', 'verified', 80000, { tranche: 'advance' }), legacy: T('escrow_fund', 'success', 20000), pend: T('escrow_fund', 'initiated', 5000), fail: T('escrow_fund', 'failed', 7000),
    rel: T('escrow_release', 'verified', 70000), ref: T('refund', 'verified', 3000), refPend: T('refund', 'processing', 1000), wd: T('payout', 'verified', 2000), old: T('escrow_fund', 'verified', 99999, { createdAt: ago(90) }),
  };
  Payout.rows.push({ _id: hex(200), deal, creator: c, grossAmount: 70000, commission: 8750, tdsAmount: 700, otherDeductions: 0, netAmount: 60550, status: 'paid', payoutMethod: 'bank', destinationMasked: 'XXXXXX123456', providerReference: 'prov_1', providerResponse: { secret: 'S3CR3T' }, initiatedAt: ago(2), completedAt: ago(1), commissionRecord: hex(300) },
    { _id: hex(201), deal, creator: c, grossAmount: 1000, commission: 125, tdsAmount: 0, otherDeductions: 0, netAmount: 875, status: 'pending', payoutMethod: 'upi', destinationMasked: 'zoe@upi', initiatedAt: ago(1) },
    { _id: hex(202), deal, creator: c, grossAmount: 500, commission: 0, netAmount: 500, status: 'failed', payoutMethod: 'upi', failureReason: 'Invalid VPA', initiatedAt: ago(1) });
  CommissionRecord.rows.push({ _id: hex(300), deal, creator: c, agreedValue: 70000, ratePct: 12.5, amount: 8750, chargedOn: 70000, releaseReason: 'brand_approval', gstAmount: 0, recordedAt: ago(1) },
    { _id: hex(301), deal, creator: c, agreedValue: 10000, ratePct: 10, amount: 1000, chargedOn: 10000, releaseReason: 'resolution', gstAmount: 180, gstRatePct: 18, recordedAt: ago(2) },
    { _id: hex(302), deal, creator: c, agreedValue: 5000, ratePct: 12.5, amount: 625, chargedOn: 5000, releaseReason: 'brand_approval', recordedAt: ago(120) });
  return { b, c, deal, ids };
}

test('named ranges use India day boundaries', { skip }, () => {
  const at = new Date('2026-12-18T20:00:00Z');      // 01:30 on the 19th in India
  const w = C.windowFor({ range: 'today' }, at);
  assert.equal(w.from.toISOString(), '2026-12-18T18:30:00.000Z'); assert.equal(w.to.toISOString(), '2026-12-19T18:30:00.000Z');
  assert.equal(C.windowFor({ range: '7d' }, at).from.toISOString(), '2026-12-12T18:30:00.000Z');
  assert.equal(C.windowFor({ range: 'month' }, at).from.toISOString(), '2026-11-30T18:30:00.000Z');
  const c = C.windowFor({ range: 'custom', from: '2026-12-01', to: '2026-12-02' });
  assert.equal(c.from.toISOString(), '2026-11-30T18:30:00.000Z'); assert.equal(c.to.toISOString(), '2026-12-02T18:30:00.000Z');
});

test('overview keeps volume, refunds, payouts and revenue apart, and merges the legacy success spelling', { skip }, async () => {
  world();
  const o = (await run(C.getOverview, 'finance', { query: { range: '30d' } })).body.data;
  assert.deepEqual(o.payments.volume, { total: 100000, count: 2 }, 'verified + legacy success; the 90-day-old one is outside the window');
  assert.deepEqual(o.payments.pending, { total: 5000, count: 1 }); assert.deepEqual(o.payments.failed, { total: 7000, count: 1 });
  assert.deepEqual(o.released, { total: 70000, count: 1 });
  assert.deepEqual(o.refunds.completed, { total: 3000, count: 1 }); assert.deepEqual(o.refunds.pending, { total: 1000, count: 1 });
  assert.deepEqual(o.withdrawals.completed, { total: 2000, count: 1 });
  assert.equal(o.payouts.paid.total, 60550); assert.equal(o.payouts.pending.total, 875); assert.equal(o.payouts.failed.count, 1);
  assert.equal(o.payouts.deductions.commission, 8875); assert.equal(o.payouts.deductions.tds, 700);
  assert.equal(o.revenue.commission, 9750, 'commission records in the window, old one excluded'); assert.equal(o.revenue.gstOnCommission, 180);
  assert.deepEqual(o.revenue.rates.map((r) => r.ratePct), [10, 12.5], 'historical rates are reported as recorded');
  const wide = (await run(C.getOverview, 'super', { query: { range: 'custom', from: '2025-01-01', to: '2026-12-31' } })).body.data;
  assert.equal(wide.payments.volume.total, 199999); assert.equal(wide.revenue.commission, 10375);
});

test('overview validates its range', { skip }, async () => {
  world();
  for (const query of [{ range: 'forever' }, { range: 'custom' }, { range: 'custom', from: '2026-02-02', to: '2026-02-01' }, { range: 'custom', from: 'x', to: 'y' }]) {
    assert.equal((await run(C.getOverview, 'finance', { query })).error?.status, 400, JSON.stringify(query));
  }
});

test('fee configuration: policy default is disclosed, unused platform fees are never silently 0%, bad values warn', { skip }, () => {
  let f = C.feeConfiguration({});
  assert.equal(f.commission.pct, 12.5); assert.equal(f.commission.source, 'policy_default');
  assert.ok(f.warnings.some((w) => w.code === 'commission_default'));
  const unused = f.warnings.find((w) => w.code === 'platform_fee_unused');
  assert.match(unused.message, /not set/); assert.match(unused.message, /0% does not mean/); assert.equal(f.platformFee.applied, false);
  f = C.feeConfiguration({ PLATFORM_FEE_BRAND_PCT: '5', PLATFORM_FEE_CREATOR_PCT: '2', GST_REGISTERED: 'true' });
  assert.match(f.warnings.find((w) => w.code === 'platform_fee_unused').message, /\(5\)/);
  assert.equal(f.platformFee.brandPct, '5'); assert.equal(f.platformFee.applied, false);
});

test('fee configuration reads the live process configuration and reports invalid values instead of throwing', { skip }, () => {
  const keep = { ...process.env };
  try {
    process.env.PLATFORM_COMMISSION_PCT = '15'; delete process.env.GSTIN; process.env.GST_REGISTERED = 'true';
    let f = C.feeConfiguration(process.env);
    assert.equal(f.commission.pct, 15); assert.equal(f.commission.source, 'environment'); assert.ok(f.warnings.some((w) => w.code === 'gstin_missing'));
    process.env.PLATFORM_COMMISSION_PCT = 'abc';
    f = C.feeConfiguration(process.env);
    assert.equal(f.commission.pct, null); assert.ok(f.warnings.some((w) => w.code === 'commission_invalid'));
  } finally { for (const k of ['PLATFORM_COMMISSION_PCT', 'GSTIN', 'GST_REGISTERED']) { if (keep[k] === undefined) delete process.env[k]; else process.env[k] = keep[k]; } }
});

test('transaction list: relationships, both status spellings, filters, search, and no gateway payload', { skip }, async () => {
  const w = world();
  const r = (await run(C.listTransactions, 'finance', { query: { limit: '50' } })).body;
  assert.equal(r.meta.total, 9);
  const row = r.data.find((x) => x.id === w.ids.legacy);
  assert.equal(row.status, 'verified', 'legacy success reads as verified'); assert.equal(row.brand.name, 'Acme'); assert.equal(row.creator.name, 'Zoe'); assert.equal(row.deal.title, 'Reel deal');
  assert.equal(JSON.stringify(r).includes('4111'), false, 'meta never leaves the API');
  const ids = async (query) => (await run(C.listTransactions, 'super', { query })).body.data.map((x) => x.id).sort();
  assert.equal((await ids({ status: 'verified' })).length, 6, 'verified includes success');
  assert.deepEqual(await ids({ type: 'refund' }), [w.ids.ref, w.ids.refPend].sort());
  const pendRef = Transaction.rows.find((r) => r._id === w.ids.pend).gatewayRef;
  assert.deepEqual(await ids({ q: pendRef }), [w.ids.pend].sort(), 'by gateway reference');
  assert.equal((await ids({ q: 'zoe' })).length, 9, 'search by creator name');
  assert.deepEqual(await ids({ q: w.ids.rel }), [w.ids.rel]);
  assert.equal((await ids({ from: new Date(now.getTime() - 3 * 86400000).toISOString().slice(0, 10) })).includes(w.ids.old), false);
  assert.equal((await run(C.listTransactions, 'super', { query: { limit: '2', page: '2' } })).body.meta.pages, 5);
});

test('transaction detail uses the deal snapshot, never today\'s rate, and shows refund and history', { skip }, async () => {
  const w = world(); const keep = process.env.PLATFORM_COMMISSION_PCT;
  try {
    process.env.PLATFORM_COMMISSION_PCT = '30';
    const d = (await run(C.getTransaction, 'finance', { params: { id: w.ids.fund } })).body.data;
    assert.equal(d.breakdown.commissionRatePct, 12.5); assert.equal(d.breakdown.commissionAmount, 10000);
    assert.deepEqual(d.breakdown.records.map((x) => x.ratePct).sort(), [10, 12.5, 12.5]);
    assert.equal(d.campaign.title, 'Summer'); assert.equal(d.history[0].by, 'gateway'); assert.equal(d.reference, Transaction.rows.find((r) => r._id === w.ids.fund).gatewayRef);
    assert.equal(d.related.length, 8);
    assert.equal(JSON.stringify(d).includes('4111'), false);
    const r = (await run(C.getTransaction, 'finance', { params: { id: w.ids.ref } })).body.data;
    assert.equal(r.refund.amount, 3000); assert.equal(r.refund.status, 'verified');
  } finally { if (keep === undefined) delete process.env.PLATFORM_COMMISSION_PCT; else process.env.PLATFORM_COMMISSION_PCT = keep; }
  assert.equal((await run(C.getTransaction, 'finance', { params: { id: 'zz' } })).error?.status, 400);
  assert.equal((await run(C.getTransaction, 'finance', { params: { id: hex(7) } })).error?.status, 404);
});

test('payouts: statuses as stored, destinations masked, gateway response never returned', { skip }, async () => {
  world();
  const r = (await run(C.listPayouts, 'finance')).body;
  assert.equal(r.meta.total, 3);
  const paid = r.data.find((x) => x.status === 'paid');
  assert.equal(paid.destination, '••••3456'); assert.equal(paid.net, 60550); assert.equal(paid.creator.name, 'Zoe'); assert.equal(paid.reference, 'prov_1');
  const text = JSON.stringify(r) + JSON.stringify((await run(C.getPayout, 'finance', { params: { id: hex(200) } })).body);
  for (const secret of ['S3CR3T', 'XXXXXX123456', 'zoe@upi']) assert.equal(text.includes(secret), false, secret);
  const d = (await run(C.getPayout, 'finance', { params: { id: hex(200) } })).body.data;
  assert.equal(d.breakdown.tds, 700); assert.equal(d.breakdown.commissionRecord.ratePct, 12.5); assert.equal(d.deal.title, 'Reel deal');
  const only = async (query) => (await run(C.listPayouts, 'finance', { query })).body.data.length;
  assert.equal(await only({ status: 'failed' }), 1); assert.equal(await only({ method: 'upi' }), 2); assert.equal(await only({ q: 'prov_1' }), 1); assert.equal(await only({ q: 'zoe' }), 3);
  assert.equal((await run(C.listPayouts, 'finance', { query: { status: 'paused' } })).error?.status, 400);
});

test('revenue groups recorded commission by month and reason', { skip }, async () => {
  world();
  const r = (await run(C.getRevenue, 'finance', { query: { from: '2025-01-01', to: '2026-12-31' } })).body.data;
  assert.equal(r.totals.commission, 10375); assert.equal(r.totals.records, 3);
  assert.equal(r.byReason.find((x) => x.reason === 'resolution').commission, 1000);
  assert.ok(r.months.length >= 1); assert.ok(r.config.warnings.length >= 1);
  assert.equal((await run(C.getRevenue, 'finance', { query: { from: '2026-02-02', to: '2026-02-01' } })).error?.status, 400);
});

test('access: Support is refused by the route gate, Finance and Super pass, and no route writes', { skip }, async () => {
  const { requireAdminLevel } = await import('../src/middleware/auth.js');
  const gate = requireAdminLevel('finance');
  const pass = (level) => new Promise((resolve) => gate({ auth: { role: 'admin', adminLevel: level } }, {}, (e) => resolve(!e)));
  assert.equal(await pass('support'), false); assert.equal(await pass('finance'), true); assert.equal(await pass('super'), true);
  const lines = src('modules/admin/admin.routes.js').split('\n').filter((l) => /^router\./.test(l) && l.includes('management/finance'));
  assert.equal(lines.length, 6);
  for (const l of lines) assert.match(l, /^router\.get\(.*\bFIN\b/, l);
  assert.match(src('modules/admin/admin.routes.js'), /router\.use\(requirePasswordChanged\)[\s\S]*management\/finance/);
  const c = src('modules/admin/financeManagement.controller.js');
  assert.equal(/\.(save|create|insertMany|updateOne|updateMany|findOneAndUpdate|deleteOne|bulkWrite)\(/.test(c), false);
  assert.equal(/\bmodel\(|new Schema|cashfree\.service|refundToBrand\(|payoutToBeneficiary\(/i.test(c.replace(/\/\*[\s\S]*?\*\//g, '')), false, 'never touches the gateway');
});