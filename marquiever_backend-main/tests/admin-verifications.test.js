import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

process.env.INTEGRATION_MODE = 'mock';
process.env.NODE_ENV = 'test';

/**
 * Verification & Approval (Module 07). Real handlers; only the models, audit, notifications and
 * `fetch` beneath them are replaced. These prove the decision rules, concurrency, the document
 * proxy's safety and who may do what, not MongoDB.
 */
const skip = typeof mock.module === 'function' ? false : 'run with --experimental-test-module-mocks';
const hex = (n) => String(n).padStart(24, '0');
const same = (a, b) => String(a) === String(b);
const match = (doc, f) => Object.entries(f).every(([k, v]) => {
  if (k === '$and') return v.every((s) => match(doc, s));
  if (k === '$or') return v.some((s) => match(doc, s));
  const have = doc[k];
  if (v instanceof RegExp) return v.test(String(have ?? ''));
  if (v && typeof v === 'object' && !(v instanceof Date) && !v.toHexString) {
    return Object.entries(v).every(([op, x]) => {
      if (op === '$in') return x.some((y) => same(have, y));
      if (op === '$ne') return !same(have, x);
      if (op === '$gte') return new Date(have) >= x;
      if (op === '$lte') return new Date(have) <= x;
      return true;
    });
  }
  return same(have, v);
});
function fake() {
  const rows = []; const M = { rows };
  const q = (get) => { let l = null; const p = () => Promise.resolve().then(() => (l ??= get()));
    const o = { select: () => o, lean: () => o, sort: () => o, skip: () => o, limit: () => o, populate: () => o, then: (a, b) => p().then(a, b), catch: (b) => p().catch(b) }; return o; };
  M.find = (f = {}) => q(() => rows.filter((r) => match(r, f)));
  M.findOne = (f = {}) => q(() => rows.find((r) => match(r, f)) ?? null);
  M.findById = (id) => q(() => { const r = rows.find((x) => same(x._id, id)); return r ? { ...r } : null; });
  M.countDocuments = async (f = {}) => rows.filter((r) => match(r, f)).length;
  M.aggregate = async () => M.agg ?? [];
  M.updates = [];
  M.updateOne = async (f, u) => { M.updates.push([f, u]); return { modifiedCount: 1 }; };
  M.findOneAndUpdate = (f, u) => q(() => {
    const r = rows.find((x) => match(x, f)); if (!r) return null;
    Object.assign(r, u.$set ?? {}); r.updatedAt = new Date();
    for (const k of Object.keys(u.$unset ?? {})) delete r[k];
    return { ...r };
  });
  return M;
}
const User = fake(); const CreatorProfile = fake(); const BrandProfile = fake(); const Verification = fake(); const AdminAuditLog = fake();
const audits = []; const notes = []; let notifyFails = false;
let C;
if (!skip) {
  const u = (p) => new URL(p, import.meta.url).href;
  mock.module(u('../src/middleware/audit.js'), { namedExports: { recordAudit: async (a) => { audits.push(a); } } });
  mock.module(u('../src/modules/notifications/notifications.service.js'), { namedExports: {
    notify: async (n) => { if (notifyFails) throw new Error('down'); notes.push(n); } } });
  mock.module(u('../src/models/index.js'), { namedExports: { User, CreatorProfile, BrandProfile, Verification, AdminAuditLog,
    Deal: fake(), Campaign: fake(), Transaction: fake(), InstagramAccount: fake(), FacebookPage: fake(), YouTubeChannel: fake(), Payout: fake() } });
  C = await import('../src/modules/admin/verificationReview.controller.js');
}
const src = (p) => fs.readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');
function reset() { for (const m of [User, CreatorProfile, BrandProfile, Verification, AdminAuditLog]) { m.rows.length = 0; m.updates.length = 0; m.agg = undefined; } audits.length = 0; notes.length = 0; notifyFails = false; }
function run(handler, level, { query = {}, params = {}, body = {} } = {}) {
  return new Promise((resolve) => {
    const out = { headers: {}, chunks: [] };
    const res = { status(c) { out.status = c; return this; }, json(b) { out.body = b; resolve(out); },
      set(h) { Object.assign(out.headers, h); return this; }, on() { return this; }, once() { return this; }, emit() { return true; },
      write(c) { out.chunks.push(c); return true; }, end() { resolve(out); }, destroy() { resolve(out); } };
    handler({ auth: { sub: hex(999), role: 'admin', adminLevel: level }, query, params, body, ip: '1.1.1.1' }, res, (e) => { out.error = e; resolve(out); });
    setTimeout(() => resolve(out), 3000);
  });
}
let n = 0;
function applicant(role, name, vExtra = {}, docs = []) {
  const id = hex(++n);
  User.rows.push({ _id: id, role, email: `${name.toLowerCase()}@x.com`, phone: `+9180${n}`, emailVerified: true, createdAt: new Date(Date.UTC(2026, 0, n)) });
  (role === 'brand' ? BrandProfile : CreatorProfile).rows.push(role === 'brand' ? { _id: hex(100 + n), user: id, companyName: name, website: 'https://b.com', verifications: {} } : { _id: hex(100 + n), user: id, displayName: name });
  const vid = hex(200 + n);
  Verification.rows.push({ _id: vid, subject: id, subjectRole: role, kind: 'business', status: 'pending', documents: docs, createdAt: new Date(Date.UTC(2026, 1, n)), updatedAt: new Date(Date.UTC(2026, 1, n)), ...vExtra });
  return { id, vid };
}

test('the list returns real requests with names, and filters by type, status, search and date', { skip }, async () => {
  reset();
  applicant('brand', 'Acme'); applicant('creator', 'Zoe', { status: 'approved', kind: 'social' }); applicant('creator', 'Yan', { status: 'rejected' });
  const names = async (query) => (await run(C.listVerifications, 'support', { query })).body.data.map((x) => x.name).sort();
  assert.deepEqual(await names({}), ['Acme', 'Yan', 'Zoe']);
  assert.deepEqual(await names({ type: 'creator' }), ['Yan', 'Zoe']);
  assert.deepEqual(await names({ status: 'pending' }), ['Acme']);
  assert.deepEqual(await names({ q: 'zoe@x' }), ['Zoe'], 'by email');
  assert.deepEqual(await names({ q: 'acme' }), ['Acme'], 'by name');
  assert.deepEqual(await names({ kind: 'social' }), ['Zoe']);
  assert.deepEqual(await names({ from: '2026-02-01', to: '2026-02-01' }), ['Acme']);
  assert.deepEqual(await names({ q: Verification.rows[0]._id }), ['Acme'], 'by request id');
  const r = await run(C.listVerifications, 'support');
  assert.equal(r.body.meta.total, 3);
  assert.equal(r.body.data[0].documentCount, 0);
  assert.equal(JSON.stringify(r.body).includes('http'), false, 'the list carries no document address');
});

test('bad query values are 400 and a regex search cannot break the query', { skip }, async () => {
  reset(); applicant('brand', 'Acme');
  for (const query of [{ status: 'banana' }, { type: 'admin' }, { page: '0' }, { limit: '999' }, { from: 'x' }, { sort: 'password' }, { from: '2026-02-02', to: '2026-02-01' }]) {
    assert.equal((await run(C.listVerifications, 'support', { query })).error?.status, 400, JSON.stringify(query));
  }
  assert.equal((await run(C.listVerifications, 'support', { query: { q: '.*(' } })).body.data.length, 0);
});

test('the summary comes from aggregates, with no hardcoded figures', { skip }, async () => {
  reset();
  applicant('brand', 'A'); applicant('creator', 'B', { status: 'approved' });
  Verification.agg = [{ _id: 'pending', count: 3 }, { _id: 'approved', count: 2 }, { _id: 'rejected', count: 1 }];
  const r = await run(C.getSummary, 'support');
  assert.equal(r.body.data.total, 6); assert.equal(r.body.data.pending, 3); assert.equal(r.body.data.rejected, 1);
  assert.equal(typeof r.body.data.submittedLast7Days, 'number');
  reset();
  const z = (await run(C.getSummary, 'support')).body.data;
  assert.equal(z.total, 0);
});

test('detail shows the applicant, document names without addresses, siblings and decision history', { skip }, async () => {
  reset();
  const { id, vid } = applicant('brand', 'Acme', {}, ['https://res.cloudinary.com/x/raw/upload/v1/verif/reg-cert.pdf']);
  Verification.rows.push({ _id: hex(900), subject: id, subjectRole: 'brand', kind: 'gst', status: 'approved', updatedAt: new Date() });
  AdminAuditLog.rows.push({ _id: hex(950), entityType: 'Verification', entityId: vid, action: 'verification.rejected', createdAt: new Date(), before: { status: 'pending' }, after: { decisionNote: 'blurry' }, actor: { adminName: 'Sam' } });
  const r = await run(C.getVerification, 'support', { params: { id: vid } });
  const d = r.body.data;
  assert.equal(d.applicant.name, 'Acme');
  assert.deepEqual(d.documents, [{ index: 0, name: 'reg-cert.pdf', type: 'pdf' }]);
  assert.equal(JSON.stringify(d).includes('cloudinary'), false);
  assert.equal(d.otherRequests.length, 1);
  assert.equal(d.history[0].reason, 'blurry'); assert.equal(d.history[0].by, 'Sam');
  assert.equal(d.resubmissionTracked, false);
  assert.equal((await run(C.getVerification, 'support', { params: { id: 'nope' } })).error?.status, 400);
  assert.equal((await run(C.getVerification, 'support', { params: { id: hex(777) } })).error?.status, 404);
});

test('approval updates the record, the brand flag, the audit trail and notifies the applicant', { skip }, async () => {
  reset();
  const { id, vid } = applicant('brand', 'Acme');
  const r = await run(C.decideVerification, 'support', { params: { id: vid }, body: { decision: 'approved' } });
  assert.equal(r.body.data.status, 'approved');
  const v = Verification.rows[0];
  assert.equal(v.status, 'approved'); assert.equal(String(v.decidedBy), hex(999));
  assert.deepEqual(BrandProfile.updates[0], [{ user: id }, { 'verifications.business': true }]);
  assert.equal(audits[0].action, 'verification.approved'); assert.equal(audits[0].before.status, 'pending');
  assert.equal(notes[0].title, 'Verification approved'); assert.equal(String(notes[0].user), id);
});

test('rejection needs a reason, stores it, clears the brand flag and tells the applicant why', { skip }, async () => {
  reset();
  const { id, vid } = applicant('brand', 'Acme');
  const bad = await run(C.decideVerification, 'support', { params: { id: vid }, body: { decision: 'rejected' } });
  assert.equal(bad.error?.status, 400);
  assert.equal(Verification.rows[0].status, 'pending', 'nothing changed');
  const r = await run(C.decideVerification, 'support', { params: { id: vid }, body: { decision: 'rejected', reason: 'Document unreadable' } });
  assert.equal(r.body.data.status, 'rejected');
  assert.equal(Verification.rows[0].decisionNote, 'Document unreadable');
  assert.deepEqual(BrandProfile.updates[0][1], { 'verifications.business': false });
  assert.match(notes[0].body, /Document unreadable/);
});

test('a creator decision touches no profile and still audits', { skip }, async () => {
  reset();
  const { vid } = applicant('creator', 'Zoe', { kind: 'social' });
  await run(C.decideVerification, 'support', { params: { id: vid }, body: { decision: 'approved' } });
  assert.equal(BrandProfile.updates.length, 0); assert.equal(CreatorProfile.updates.length, 0);
  assert.equal(audits.length, 1);
});

test('a second decision is refused with 409, including a racing one, and nothing is written twice', { skip }, async () => {
  reset();
  const { vid } = applicant('brand', 'Acme');
  const [a, b] = await Promise.all([
    run(C.decideVerification, 'support', { params: { id: vid }, body: { decision: 'approved' } }),
    run(C.decideVerification, 'super', { params: { id: vid }, body: { decision: 'rejected', reason: 'no' } }),
  ]);
  const wins = [a, b].filter((x) => x.body?.data);
  assert.equal(wins.length, 1, 'exactly one decision wins');
  assert.equal([a, b].filter((x) => x.error?.status === 409).length, 1);
  assert.equal(audits.length, 1); assert.equal(notes.length, 1);
  const again = await run(C.decideVerification, 'support', { params: { id: vid }, body: { decision: 'approved' } });
  assert.equal(again.error?.status, 409);
});

test('a notification failure does not undo the decision and is reported honestly', { skip }, async () => {
  reset(); notifyFails = true;
  const { vid } = applicant('creator', 'Zoe');
  const r = await run(C.decideVerification, 'support', { params: { id: vid }, body: { decision: 'approved' } });
  assert.equal(r.body.data.status, 'approved'); assert.equal(r.body.data.notification, 'failed');
});

test('decision input is validated, and unknown ids are 400/404', { skip }, async () => {
  assert.equal(C.decisionSchema.safeParse({ decision: 'maybe' }).success, false);
  assert.equal(C.decisionSchema.safeParse({ decision: 'approved', reason: 'x'.repeat(501) }).success, false);
  reset();
  assert.equal((await run(C.decideVerification, 'support', { params: { id: 'zzz' }, body: { decision: 'approved' } })).error?.status, 400);
  assert.equal((await run(C.decideVerification, 'support', { params: { id: hex(5) }, body: { decision: 'approved' } })).error?.status, 404);
});

test('the document proxy only opens https storage addresses, streams with private headers and audits the view', { skip }, async () => {
  reset();
  const ok1 = applicant('brand', 'A', {}, ['https://res.cloudinary.com/x/raw/upload/doc.pdf']);
  const ssrf = applicant('brand', 'B', {}, ['http://169.254.169.254/latest/meta-data', 'https://evil.example.com/a.pdf', 'not a url']);
  const real = globalThis.fetch;
  let fetched = 0;
  globalThis.fetch = async () => { fetched++; return new Response('PDFDATA', { status: 200, headers: { 'content-type': 'application/pdf', 'content-length': '7' } }); };
  try {
    for (let i = 0; i < 3; i++) {
      const r = await run(C.getDocument, 'support', { params: { id: ssrf.vid, index: String(i) } });
      assert.ok([400, 404].includes(r.error?.status), `ssrf case ${i}`);
    }
    assert.equal(fetched, 0, 'nothing outside the storage host was fetched');
    const r = await run(C.getDocument, 'support', { params: { id: ok1.vid, index: '0' } });
    assert.equal(r.headers['Content-Type'], 'application/pdf');
    assert.equal(r.headers['Cache-Control'], 'private, no-store');
    assert.equal(r.headers['X-Content-Type-Options'], 'nosniff');
    assert.equal(audits.at(-1).action, 'verification.document_viewed');
    assert.equal((await run(C.getDocument, 'support', { params: { id: ok1.vid, index: '5' } })).error?.status, 404);
    globalThis.fetch = async () => new Response('<html>', { status: 200, headers: { 'content-type': 'text/html' } });
    const h = await run(C.getDocument, 'support', { params: { id: ok1.vid, index: '0' } });
    assert.equal(h.headers['Content-Type'], 'application/octet-stream', 'html is never rendered inline');
    assert.match(h.headers['Content-Disposition'], /^attachment/);
  } finally { globalThis.fetch = real; }
});

test('routes: every verification route is Support/Super only, with the decision body validated', { skip }, () => {
  const r = src('modules/admin/admin.routes.js');
  const lines = r.split('\n').filter((l) => l.includes('/management/verifications'));
  assert.equal(lines.length, 5);
  for (const l of lines) assert.match(l, /OPS/, l);
  assert.match(lines.find((l) => l.includes('decision')), /validate\(vr\.decisionSchema\)/);
  assert.match(r, /router\.use\(requirePasswordChanged\)[\s\S]*management\/verifications/);
});

test('the module adds no model and leaves the submission API alone', { skip }, () => {
  const c = src('modules/admin/verificationReview.controller.js');
  assert.equal(/\bmodel\(|new Schema/.test(c), false);
  assert.match(src('modules/verifications/verifications.controller.js'), /findOneAndUpdate/);
});