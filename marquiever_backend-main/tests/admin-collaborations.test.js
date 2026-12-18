import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

process.env.INTEGRATION_MODE = 'mock';
process.env.NODE_ENV = 'test';

/** Applications & Collaboration (Module 09): real handlers over fake models, including a small interpreter for the aggregation stages used. */
const skip = typeof mock.module === 'function' ? false : 'run with --experimental-test-module-mocks';
const hex = (n) => String(n).padStart(24, '0');
const same = (a, b) => String(a) === String(b);
const get = (doc, k) => k.split('.').reduce((o, p) => (Array.isArray(o) ? o.map((x) => x?.[p]) : o?.[p]), doc);
const isOp = (v) => v && typeof v === 'object' && !(v instanceof Date) && !(v instanceof RegExp) && !v.toHexString && !Array.isArray(v);
const match = (doc, f) => Object.entries(f).every(([k, v]) => {
  if (k === '$and') return v.every((s) => match(doc, s));
  if (k === '$or') return v.some((s) => match(doc, s));
  const have = get(doc, k); const any = (fn) => (Array.isArray(have) ? have.some(fn) : fn(have));
  if (v instanceof RegExp) return any((h) => v.test(String(h ?? '')));
  if (isOp(v)) return Object.entries(v).every(([op, x]) => {
    if (op === '$in') return any((h) => x.some((y) => same(h, y)));
    if (op === '$gte') return any((h) => new Date(h) >= x);
    if (op === '$lte') return any((h) => new Date(h) <= x);
    return true;
  });
  return any((h) => same(h, v));
});
const cmp = (a, b) => (a > b ? 1 : a < b ? -1 : 0);
function agg(rows, pipe) {
  let cur = rows;
  for (const st of pipe) {
    const [[op, a]] = Object.entries(st);
    if (op === '$match') cur = cur.filter((r) => match(r, a));
    else if (op === '$unwind') { const f = a.slice(1); cur = cur.flatMap((r) => (r[f] ?? []).map((x) => ({ ...r, [f]: x }))); }
    else if (op === '$group') { const m = new Map(); cur.forEach((r) => { const k = get(r, a._id.slice(1)); m.set(k, (m.get(k) ?? 0) + 1); }); cur = [...m].map(([_id, n]) => ({ _id, n })); }
    else if (op === '$sort') { const ks = Object.entries(a); cur = [...cur].sort((x, y) => { for (const [k, d] of ks) { const c = cmp(get(x, k), get(y, k)); if (c) return c * d; } return 0; }); }
    else if (op === '$facet') cur = [Object.fromEntries(Object.entries(a).map(([k, p]) => [k, agg(cur, p)]))];
    else if (op === '$skip') cur = cur.slice(a);
    else if (op === '$limit') cur = cur.slice(0, a);
    else if (op === '$count') cur = cur.length ? [{ [a]: cur.length }] : [];
  }
  return cur;
}
function fake() {
  const rows = []; const M = { rows, writes: 0, pipes: [] };
  const q = (g) => { let l = null; const p = () => Promise.resolve().then(() => (l ??= g()));
    const o = { select: () => o, lean: () => o, skip: (n) => { o.sk = n; return o; }, limit: (n) => { o.lm = n; return o; }, sort: (s) => { o.so = s; return o; },
      then: (a, b) => p().then(() => { let r = l; if (Array.isArray(r) && o.so) { const ks = Object.entries(o.so); r = [...r].sort((x, y) => { for (const [k, d] of ks) { const c = cmp(get(x, k), get(y, k)); if (c) return c * d; } return 0; }); } if (Array.isArray(r) && o.sk != null) r = r.slice(o.sk, o.sk + (o.lm ?? 1e9)); return r; }).then(a, b) };
    return o; };
  M.find = (f = {}) => q(() => rows.filter((r) => match(r, f)));
  M.findOne = (f = {}) => q(() => rows.find((r) => match(r, f)) ?? null);
  M.findById = (id) => q(() => rows.find((r) => same(r._id, id)) ?? null);
  M.countDocuments = async (f = {}) => rows.filter((r) => match(r, f)).length;
  M.aggregate = async (p) => { M.pipes.push(p); return agg(rows, p); };
  for (const w of ['create', 'updateOne', 'updateMany', 'findOneAndUpdate', 'save']) M[w] = async () => { M.writes++; };
  return M;
}
const User = fake(); const BrandProfile = fake(); const CreatorProfile = fake(); const Campaign = fake(); const Deal = fake();
let C;
if (!skip) {
  const u = (p) => new URL(p, import.meta.url).href;
  mock.module(u('../src/models/index.js'), { namedExports: { User, BrandProfile, CreatorProfile, Campaign, Deal } });
  C = await import('../src/modules/admin/collaboration.controller.js');
}
const src = (p) => fs.readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');
const reset = () => { for (const m of [User, BrandProfile, CreatorProfile, Campaign, Deal]) { m.rows.length = 0; m.writes = 0; m.pipes.length = 0; } };
function run(handler, level, { query = {}, params = {} } = {}) {
  return new Promise((resolve) => {
    const out = {}; const res = { status(c) { out.status = c; return this; }, json(b) { out.body = b; resolve(out); } };
    handler({ auth: { sub: hex(999), role: 'admin', adminLevel: level }, query, params, body: {}, ip: '1.1.1.1' }, res, (e) => { out.error = e; resolve(out); });
    setTimeout(() => resolve(out), 3000);
  });
}
let n = 0;
const brand = (name) => { const id = hex(++n); BrandProfile.rows.push({ user: id, companyName: name, logo: `l/${name}` }); return id; };
const creator = (name) => { const id = hex(++n); CreatorProfile.rows.push({ user: id, displayName: name, avatarUrl: `a/${name}`, bio: 'bio', categories: ['Fashion'] }); User.rows.push({ _id: id, email: `${name}@x.com`, connectedAccounts: ['instagram'] }); return id; };
const campaign = (b, title, applicants) => { const id = hex(300 + ++n); Campaign.rows.push({ _id: id, brand: b, title, status: 'open', brief: 'b', applicants, extras: { questions: [{ key: 'q1', prompt: 'Why?' }] } }); return id; };
const deal = (b, c, camp, state, extra = {}) => { const id = hex(700 + ++n); Deal.rows.push({ _id: id, brand: b, creator: c, campaign: camp, title: 'Deal', state, createdAt: new Date(Date.UTC(2026, 1, n)), updatedAt: new Date(), terms: { amount: 88888, deadline: new Date('2026-09-01') }, timeline: [{ from: 'negotiation', to: 'accepted', at: new Date('2026-03-01'), byRole: 'creator' }], commission: { ratePct: 12, creatorNet: 77777 }, escrow: { funded: true, amount: 88888 }, ...extra }); return id; };

test('applications list: real rows, composite id, legacy statuses normalised, creator/brand/campaign names', { skip }, async () => {
  reset();
  const b = brand('Acme'); const z = creator('Zoe'); const y = creator('Yan');
  const k = campaign(b, 'Summer', [{ creator: z, status: 'pending', appliedAt: new Date('2026-02-01') }, { creator: y, status: 'accepted', appliedAt: new Date('2026-02-02'), decidedAt: new Date('2026-02-05') }]);
  const r = (await run(C.listApplications, 'support')).body;
  assert.equal(r.meta.total, 2);
  const zoe = r.data.find((x) => x.creator.name === 'Zoe');
  assert.equal(zoe.id, `${k}-${z}`); assert.equal(zoe.status, 'applied');
  assert.equal(r.data.find((x) => x.creator.name === 'Yan').status, 'selected');
  assert.equal(zoe.brand.name, 'Acme'); assert.equal(zoe.campaign.title, 'Summer'); assert.equal(zoe.creator.picture, 'a/Zoe');
});

test('applications: search, filters, sort and pagination all happen in the pipeline', { skip }, async () => {
  reset();
  const a = brand('Acme'); const z = brand('Zed'); const c1 = creator('Zoe'); const c2 = creator('Yan');
  const k1 = campaign(a, 'Summer', [{ creator: c1, status: 'applied', appliedAt: new Date('2026-02-01') }, { creator: c2, status: 'rejected', appliedAt: new Date('2026-02-03') }]);
  campaign(z, 'Winter', [{ creator: c1, status: 'shortlisted', appliedAt: new Date('2026-02-10') }]);
  const names = async (query) => (await run(C.listApplications, 'super', { query })).body.data.map((x) => `${x.campaign.title}/${x.creator.name}`).sort();
  assert.deepEqual(await names({ status: 'rejected' }), ['Summer/Yan']);
  assert.deepEqual(await names({ status: 'applied' }), ['Summer/Zoe']);
  assert.deepEqual(await names({ creator: 'zoe' }), ['Summer/Zoe', 'Winter/Zoe']);
  assert.deepEqual(await names({ brand: 'zed' }), ['Winter/Zoe']);
  assert.deepEqual(await names({ campaign: 'summ' }), ['Summer/Yan', 'Summer/Zoe']);
  assert.deepEqual(await names({ q: 'yan' }), ['Summer/Yan'], 'search by creator');
  assert.deepEqual(await names({ q: 'winter' }), ['Winter/Zoe'], 'search by campaign');
  assert.deepEqual(await names({ q: 'zed' }), ['Winter/Zoe'], 'search by brand');
  assert.deepEqual(await names({ q: `${k1}-${c2}` }), ['Summer/Yan'], 'search by application id');
  assert.deepEqual(await names({ from: '2026-02-05', to: '2026-02-28' }), ['Winter/Zoe']);
  assert.deepEqual(await names({ creatorId: c2 }), ['Summer/Yan']);
  const p1 = (await run(C.listApplications, 'super', { query: { limit: '2', sort: 'appliedAt', order: 'asc' } })).body;
  assert.equal(p1.meta.total, 3); assert.equal(p1.meta.pages, 2); assert.equal(p1.data.length, 2);
  const p2 = (await run(C.listApplications, 'super', { query: { limit: '2', page: '2', order: 'asc' } })).body;
  assert.equal(p2.data.length, 1);
});

test('bad parameters are 400 for both lists; Support cannot sort collaborations by amount', { skip }, async () => {
  reset();
  for (const [h, lvl, query] of [[C.listApplications, 'super', { status: 'accepted' }], [C.listApplications, 'super', { creatorId: 'x' }], [C.listApplications, 'super', { limit: '999' }],
    [C.listApplications, 'super', { from: '2026-02-02', to: '2026-02-01' }], [C.listCollaborations, 'super', { state: 'overdue' }], [C.listCollaborations, 'super', { page: '0' }],
    [C.listCollaborations, 'super', { attention: 'yes' }], [C.listCollaborations, 'support', { sort: 'amount' }], [C.listCollaborations, 'super', { sort: 'password' }]]) {
    assert.equal((await run(h, lvl, { query })).error?.status, 400, JSON.stringify(query));
  }
  assert.equal((await run(C.listApplications, 'super', { query: { q: '.*(' } })).body.data.length, 0);
});

test('application detail: campaign, creator, answers, history; proposed price only for Super', { skip }, async () => {
  reset();
  const b = brand('Acme'); const z = creator('Zoe');
  const dl = deal(b, z, null, 'accepted');
  const k = campaign(b, 'Summer', [{ creator: z, status: 'selected', appliedAt: new Date(), deal: dl,
    submission: { pitch: 'Pick me', proposedPrice: 31337, portfolioLinks: ['https://p.com'], attachments: [{ url: 'https://secret/x.pdf', name: 'cv.pdf', kind: 'file' }], answers: [{ key: 'q1', value: 'because' }] },
    history: [{ status: 'applied', at: new Date(), byRole: 'creator' }, { status: 'selected', at: new Date(), byRole: 'brand' }] }]);
  const id = `${k}-${z}`;
  const sup = (await run(C.getApplication, 'support', { params: { id } })).body.data;
  assert.equal(sup.submission.pitch, 'Pick me'); assert.equal(sup.submission.answers[0].question, 'Why?');
  assert.equal(sup.creator.connectedPlatforms[0], 'instagram'); assert.equal(sup.history.length, 2); assert.equal(sup.collaboration.state, 'accepted');
  const t = JSON.stringify(sup);
  assert.equal(t.includes('31337'), false, 'no proposed price for Support'); assert.equal(t.includes('secret/x.pdf'), false, 'no attachment address');
  assert.equal((await run(C.getApplication, 'super', { params: { id } })).body.data.submission.proposedPrice, 31337);
  assert.equal((await run(C.getApplication, 'support', { params: { id: 'bad' } })).error?.status, 400);
  assert.equal((await run(C.getApplication, 'support', { params: { id: `${k}-${hex(1)}` } })).error?.status, 404);
});

test('collaborations list: names, acceptance date, attention flag, filters, and money only where allowed', { skip }, async () => {
  reset();
  const a = brand('Acme'); const z = brand('Zed'); const c1 = creator('Zoe'); const c2 = creator('Yan');
  const k = campaign(a, 'Summer', []);
  deal(a, c1, k, 'in_progress', { delivery: { status: 'overdue' } }); deal(z, c2, null, 'completed'); deal(a, c2, k, 'cancelled');
  const sup = (await run(C.listCollaborations, 'support')).body;
  assert.equal(sup.meta.total, 3); assert.equal('amount' in sup.data[0], false); assert.equal(JSON.stringify(sup).includes('88888'), false);
  const row = sup.data.find((x) => x.state === 'in_progress');
  assert.equal(row.brand.name, 'Acme'); assert.equal(row.campaign.title, 'Summer'); assert.equal(row.needsAttention, true); assert.ok(row.acceptedAt);
  assert.equal((await run(C.listCollaborations, 'finance')).body.data[0].amount, 88888);
  const ids = async (query) => (await run(C.listCollaborations, 'super', { query })).body.data.map((x) => x.state).sort();
  assert.deepEqual(await ids({ state: 'completed' }), ['completed']);
  assert.deepEqual(await ids({ attention: '1' }), ['in_progress']);
  assert.deepEqual(await ids({ brand: 'zed' }), ['completed']);
  assert.deepEqual(await ids({ creator: 'yan' }), ['cancelled', 'completed']);
  assert.deepEqual(await ids({ campaign: 'summer' }), ['cancelled', 'in_progress']);
  assert.deepEqual(await ids({ q: Deal.rows[1]._id }), ['completed'], 'by collaboration id');
  assert.deepEqual(await ids({ q: 'zoe' }), ['in_progress']);
});

test('collaboration detail: stages, submissions, revisions, outcome and activity come from stored records', { skip }, async () => {
  reset();
  const b = brand('Acme'); const c = creator('Zoe'); const k = campaign(b, 'Summer', []);
  const id = deal(b, c, k, 'cancelled', {
    timeline: [{ from: 'negotiation', to: 'accepted', at: new Date('2026-03-01'), byRole: 'creator' }, { from: 'accepted', to: 'in_progress', at: new Date('2026-03-05'), byRole: 'brand' },
      { from: 'in_progress', to: 'cancelled', at: new Date('2026-03-09'), byRole: 'admin', note: 'resolved' }],
    cancellation: { stage: 'in_progress', byRole: 'admin', reason: 'Dispute outcome', at: new Date('2026-03-09') },
    workSubmissions: [{ _id: hex(1), deliverable: { label: 'Reel 1' }, submittedAt: new Date(), late: true, reviewStatus: 'rejected', review: { decision: 'revision', feedback: 'fix' }, urls: ['https://post'], files: [{ url: 'https://secret/raw.mp4', name: 'raw.mp4', kind: 'video' }] }],
    revisionCount: 1, revisions: [{ round: 1, reason: 'logo', requestedAt: new Date(), requestedByRole: 'brand' }],
    escrow: { funded: true, amount: 88888, settlement: { creatorPayout: 100, brandRefund: 200 }, schedule: { advance: { amount: 44444, funded: true } } },
  });
  const d = (await run(C.getCollaboration, 'super', { params: { id } })).body.data;
  assert.equal(d.participants.brand.name, 'Acme'); assert.equal(d.participants.campaign.title, 'Summer');
  const st = Object.fromEntries(d.stages.map((s) => [s.state, s]));
  assert.equal(st.cancelled.current, true); assert.ok(st.accepted.at); assert.equal(st.escrow_pending.reached, false, 'unreached stages are shown as such');
  assert.equal(st.revision, undefined, 'branches never reached are not shown');
  assert.equal(d.outcome.cancellation.reason, 'Dispute outcome'); assert.equal(d.outcome.cancellation.stage, 'in_progress');
  assert.equal(d.submissions[0].late, true); assert.equal(d.submissions[0].files[0].name, 'raw.mp4');
  assert.equal(JSON.stringify(d).includes('secret/raw.mp4'), false, 'no stored file address');
  assert.equal(d.revisions.rounds[0].reason, 'logo');
  assert.equal(d.activity[0].to, 'cancelled'); assert.equal(d.activity.length, 3);
  assert.equal(d.money.agreedAmount, 88888); assert.equal(d.money.commissionRatePct, 12); assert.equal(d.money.escrow.settlement.brandRefund, 200);
  const sup = (await run(C.getCollaboration, 'support', { params: { id } })).body.data;
  const text = JSON.stringify(sup);
  for (const s of ['88888', '77777', '44444', '"brandRefund"', 'commission']) assert.equal(text.includes(s), false, `Support must not see ${s}`);
  assert.deepEqual(sup.money, { escrowFunded: true });
  assert.equal((await run(C.getCollaboration, 'finance', { params: { id } })).body.data.money.agreedAmount, 88888);
  assert.equal((await run(C.getCollaboration, 'super', { params: { id: 'x' } })).error?.status, 400);
  assert.equal((await run(C.getCollaboration, 'super', { params: { id: hex(5) } })).error?.status, 404);
});

test('the summary counts real applications and deal states, and Finance gets collaborations only', { skip }, async () => {
  reset();
  const b = brand('Acme'); const c = creator('Zoe');
  campaign(b, 'S', [{ creator: c, status: 'applied' }, { creator: hex(1), status: 'pending' }, { creator: hex(2), status: 'under_review' }, { creator: hex(3), status: 'selected' }, { creator: hex(4), status: 'rejected' }]);
  deal(b, c, null, 'in_progress'); deal(b, c, null, 'completed'); deal(b, c, null, 'cancelled'); deal(b, c, null, 'negotiation', { delivery: { status: 'overdue' } });
  const s = (await run(C.getSummary, 'support')).body.data;
  assert.deepEqual(s.applications, { total: 5, pending: 3, selected: 1, rejected: 1, withdrawn: 0 });
  assert.deepEqual([s.collaborations.total, s.collaborations.active, s.collaborations.completed, s.collaborations.cancelled, s.collaborations.attention], [4, 1, 1, 1, 1]);
  assert.equal('applications' in (await run(C.getSummary, 'finance')).body.data, false);
  reset(); assert.equal((await run(C.getSummary, 'super')).body.data.collaborations.total, 0);
});

test('the module is read-only, adds no model, and every route is gated as documented', { skip }, async () => {
  const c = src('modules/admin/collaboration.controller.js');
  assert.equal(/\.(save|create|updateOne|updateMany|findOneAndUpdate|deleteOne|deleteMany)\(|transitionDeal/.test(c), false);
  assert.equal(/\bmodel\(|new Schema/.test(c), false);
  const r = src('modules/admin/admin.routes.js').split('\n');
  const line = (p) => r.find((l) => l.includes(p));
  assert.equal(r.filter((l) => /management\/(applications|collaborations|collaboration-summary)/.test(l)).length, 5);
  assert.match(line("'/management/applications'"), /OPS/); assert.match(line("'/management/applications/:id'"), /OPS/);
  assert.match(line("'/management/collaborations'"), /MONEY_READ/); assert.match(line("'/management/collaborations/:id'"), /MONEY_READ/);
  assert.equal(r.filter((l) => /management\/(applications|collaborations)/.test(l)).every((l) => l.includes('router.get')), true);
  reset(); const b = brand('A'); const cr = creator('Z'); const k = campaign(b, 'S', [{ creator: cr, status: 'applied' }]); const dl = deal(b, cr, k, 'in_progress');
  await run(C.listApplications, 'super'); await run(C.getApplication, 'super', { params: { id: `${k}-${cr}` } }); await run(C.listCollaborations, 'super'); await run(C.getCollaboration, 'super', { params: { id: dl } });
  assert.equal(Campaign.writes + Deal.writes + User.writes, 0);
});