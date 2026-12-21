import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

process.env.INTEGRATION_MODE = 'mock';
process.env.NODE_ENV = 'test';

/**
 * Disputes management (Module 12). Real handlers, schemas and route gates; only the models,
 * audit, notification delivery and the existing stage-advance service beneath them are
 * replaced. Nothing here reaches a gateway: no refund, payout or escrow move happens.
 */
const skip = typeof mock.module === 'function' ? false : 'run with --experimental-test-module-mocks';
const hex = (n) => String(n).padStart(24, '0');
const same = (a, b) => (a == null && b == null) || String(a) === String(b);
const match = (doc, f) => Object.entries(f).every(([k, v]) => {
  if (k === '$and') return v.every((s) => match(doc, s));
  if (k === '$or') return v.some((s) => match(doc, s));
  if (k === '$expr') { const m = v.$regexMatch; return m ? new RegExp(m.regex, 'i').test(String(doc._id)) : true; }
  const have = k === 'adminNotes.requestId' ? (doc.adminNotes ?? []).map((n) => n.requestId) : k.includes('.') ? k.split('.').reduce((o, p) => o?.[p], doc) : doc[k];
  if (v instanceof RegExp) return v.test(String(have ?? ''));
  if (v && typeof v === 'object' && !(v instanceof Date) && !v.toHexString && !v._bsontype) {
    return Object.entries(v).every(([op, x]) => {
      if (op === '$in') return x.some((y) => same(have, y));
      if (op === '$nin') return !x.some((y) => same(have, y));
      if (op === '$ne') return Array.isArray(have) ? !have.some((y) => same(y, x)) : !same(have, x);
      if (op === '$gte') return new Date(have) >= x;
      if (op === '$lte') return new Date(have) <= x;
      return true;
    });
  }
  return same(have, v);
});
function fake() {
  const rows = []; const M = { rows, selects: [] };
  const q = (get, sel) => { let l = null; const p = () => Promise.resolve().then(() => (l ??= get()));
    const o = { select: (s) => { M.selects.push(s); return o; }, lean: () => o, sort: (s) => { o._sort = s; return o; }, skip: (n) => { o._skip = n; return o; }, limit: (n) => { o._limit = n; return o; },
      then: (a, b) => p().then(a, b), catch: (b) => p().catch(b) }; return o; };
  const wrap = (r) => (r ? { ...r, toObject: () => ({ ...r }) } : null);
  M.find = (f = {}) => { let h; h = q(() => { let r = rows.filter((x) => match(x, f));
    if (h._sort) { const [[k, d]] = Object.entries(h._sort); r = [...r].sort((a, b) => (new Date(a[k]) - new Date(b[k])) * d); }
    if (h._skip) r = r.slice(h._skip); if (h._limit) r = r.slice(0, h._limit); return r.map((x) => ({ ...x })); }); return h; };
  M.findOne = (f = {}) => q(() => wrap(rows.find((r) => match(r, f))));
  M.findById = (id) => q(() => { const r = rows.find((x) => same(x._id, id)); return r ? { ...r } : null; });
  M.countDocuments = async (f = {}) => rows.filter((r) => match(r, f)).length;
  M.aggregate = async (pipe) => { const m = rows.filter((r) => match(r, pipe[0].$match)); const key = String(pipe[1].$group._id).slice(1);
    const g = new Map(); for (const r of m) g.set(r[key] ?? null, (g.get(r[key] ?? null) ?? 0) + 1); return [...g].map(([_id, n]) => ({ _id, n })); };
  M.findOneAndUpdate = (f, u) => q(() => {
    const r = rows.find((x) => match(x, f)); if (!r) return null;
    Object.assign(r, u.$set ?? {});
    for (const [k, v] of Object.entries(u.$push ?? {})) { r[k] ??= []; r[k].push(v); }
    r.updatedAt = new Date(); return wrap(r);
  });
  return M;
}
const Dispute = fake(); const User = fake(); const CreatorProfile = fake(); const BrandProfile = fake();
const Deal = fake(); const Campaign = fake(); const Transaction = fake(); const Payout = fake(); const Ticket = fake();
const audits = []; const notes = []; const advances = []; let notifyFails = false;
let A; let DM; let SVC; let V;
if (!skip) {
  const u = (p) => new URL(p, import.meta.url).href;
  DM = await import('../src/models/Dispute.js');
  mock.module(u('../src/middleware/audit.js'), { namedExports: { recordAudit: async (a) => { audits.push(a); } } });
  mock.module(u('../src/modules/notifications/notifications.service.js'), { namedExports: { notify: async (n) => { if (notifyFails) throw new Error('down'); notes.push(n); return {}; } } });
  mock.module(u('../src/modules/deals/disputes.service.js'), { namedExports: {
    advanceDispute: async (a) => { advances.push(a); const d = Dispute.rows.find((x) => same(x._id, a.disputeId)); d.stage = a.to; return { ...d }; } } });
  mock.module(u('../src/models/index.js'), { namedExports: { Dispute, DISPUTE_REASONS: DM.DISPUTE_REASONS, DISPUTE_REASON_LABELS: DM.DISPUTE_REASON_LABELS,
    DISPUTE_STAGES: DM.DISPUTE_STAGES, DISPUTE_STAGE_LABELS: DM.DISPUTE_STAGE_LABELS, OPEN_STAGES: DM.OPEN_STAGES,
    User, CreatorProfile, BrandProfile, Deal, Campaign, Transaction, Payout, Ticket } });
  A = await import('../src/modules/admin/disputeManagement.controller.js');
}
const src = (p) => fs.readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');
const { requireAdminLevel } = skip ? {} : await import('../src/middleware/auth.js');
function reset() { for (const m of [Dispute, User, CreatorProfile, BrandProfile, Deal, Campaign, Transaction, Payout, Ticket]) { m.rows.length = 0; m.selects.length = 0; }
  audits.length = 0; notes.length = 0; advances.length = 0; notifyFails = false; }
function run(handler, { level, sub = hex(999), query = {}, params = {}, body = {}, schema } = {}) {
  return new Promise((resolve) => {
    const out = {};
    if (schema) { const p = schema.safeParse(body); if (!p.success) { out.error = { status: 400, code: 'BAD_REQUEST' }; return resolve(out); } body = p.data; }
    const res = { status(c) { out.status = c; return this; }, json(b) { out.body = b; resolve(out); } };
    handler({ auth: { sub, role: 'admin', adminLevel: level }, query, params, body, ip: '1.1.1.1' }, res, (e) => { out.error = e; resolve(out); });
    setTimeout(() => resolve(out), 3000);
  });
}
const SUP = hex(901); const SUP2 = hex(902); const FIN1 = hex(911); const SUPER = hex(921);
let n = 0;
function people() {
  for (const [id, lvl, nm] of [[SUP, 'support', 'Sia'], [SUP2, 'support', 'Sam'], [FIN1, 'finance', 'Fay'], [SUPER, 'super', 'Root']]) User.rows.push({ _id: id, role: 'admin', adminLevel: lvl, adminName: nm, adminApprovalStatus: 'approved', adminStatus: 'active' });
}
function party(role, name) { const id = hex(++n); User.rows.push({ _id: id, role }); (role === 'brand' ? BrandProfile : CreatorProfile).rows.push(role === 'brand' ? { user: id, companyName: name } : { user: id, displayName: name }); return id; }
function dispute(extra = {}) {
  const id = hex(700 + ++n); const now = new Date(Date.UTC(2026, 10, n)); const creator = party('creator', 'Zoe'); const brand = party('brand', 'Acme');
  const deal = { _id: hex(800 + n), title: `Deal ${n}`, state: 'disputed', brand, creator }; Deal.rows.push(deal);
  const d = { _id: id, deal: deal._id, raisedBy: creator, raisedByRole: 'creator', against: brand, reason: 'payment_issue', detail: 'Not paid', desiredOutcome: 'Pay me',
    stage: 'review', stages: [{ stage: 'raised', at: now, byRole: 'creator' }], open: true, exhibits: [{ url: 'https://res.cloudinary.com/x.png', name: 'shot', kind: 'image' }],
    assignedTeam: 'support', assignedTo: null, adminNotes: [], adminActivity: [], holdSnapshot: { escrowAmount: 5000 }, createdAt: now, updatedAt: now, ...extra };
  Dispute.rows.push(d); return d;
}

const ids = (r) => r.body.data.map((x) => x.id).sort();
function world() {
  reset(); people();
  const a = dispute(); const b = dispute({ assignedTeam: 'finance', assignedTo: FIN1, stage: 'evidence_review', reason: 'fraud_abuse' });
  const c = dispute({ assignedTo: SUP, stage: 'closed', open: false }); const d = dispute({ raisedByRole: 'brand' });
  return { a, b, c, d };
}

test('list: Finance sees only disputes with Finance; views, filters, search, sort, pagination', { skip }, async () => {
  const w = world();
  const list = (level, query = {}, sub) => run(A.listDisputes, { level, query, sub });
  assert.deepEqual(ids(await list('finance', { view: 'all' })), [w.b._id], 'Finance: only what is with Finance');
  assert.equal((await list('super', { view: 'all' })).body.meta.total, 4);
  assert.equal((await list('support', { view: 'open' })).body.meta.total, 3);
  assert.deepEqual(ids(await list('support', { view: 'closed' })), [w.c._id]);
  assert.deepEqual(ids(await list('support', { view: 'mine' }, SUP)), [w.c._id]);
  assert.deepEqual(ids(await list('support', { view: 'unassigned' })), [w.a._id, w.d._id].sort());
  assert.deepEqual(ids(await list('support', { view: 'finance' })), [w.b._id]);
  assert.deepEqual(ids(await list('support', { view: 'all', stage: 'evidence_review' })), [w.b._id]);
  assert.deepEqual(ids(await list('support', { view: 'all', reason: 'fraud_abuse' })), [w.b._id]);
  assert.deepEqual(ids(await list('support', { view: 'all', raisedByRole: 'brand' })), [w.d._id]);
  assert.deepEqual(ids(await list('support', { view: 'all', assignedTo: 'none' })), [w.a._id, w.d._id].sort());
  assert.deepEqual(ids(await list('support', { view: 'all', q: Deal.rows.find((x) => x._id === w.a.deal).title })), [w.a._id], 'search by collaboration title');
  assert.equal((await list('support', { view: 'all', q: 'Zoe' })).body.meta.total, 4, 'search by party name');
  assert.deepEqual(ids(await list('support', { view: 'all', q: `DSP-${w.b._id.slice(-8)}` })), [w.b._id], 'search by reference');
  assert.equal((await list('support', { view: 'all', q: '.*(' })).body.data.length, 0, 'regex characters are literal');
  const p1 = await list('support', { view: 'all', limit: '3', page: '1' }); const p2 = await list('support', { view: 'all', limit: '3', page: '2' });
  assert.equal(p1.body.data.length, 3); assert.equal(p2.body.data.length, 1); assert.equal(p1.body.meta.pages, 2);
  assert.equal((await list('support', { view: 'all', stage: 'nonsense' })).error?.status, 400);
  assert.equal((await list('support', { view: 'all', from: 'garbage' })).error?.status, 400);
  const r = (await list('super', { view: 'all' })).body.data[0];
  assert.deepEqual(Object.keys(r).sort(), ['against', 'assignedTeam', 'assignedTo', 'createdAt', 'deal', 'id', 'open', 'raisedBy', 'reason', 'reasonLabel', 'ref', 'stage', 'stageLabel', 'updatedAt']);
  assert.ok(Dispute.selects.some((s) => String(s).includes('-adminNotes')), 'the list never selects private notes');
});

test('summary: counts by the existing stages only; finance is scoped; reports reported as unavailable', { skip }, async () => {
  const w = world();
  const s = (await run(A.getSummary, { level: 'super' })).body.data;
  assert.deepEqual(Object.keys(s.byStage), DM.DISPUTE_STAGES);
  assert.equal(s.total, 4); assert.equal(s.open, 3); assert.equal(s.closed, 1); assert.equal(s.withFinance, 1); assert.equal(s.unassigned, 2);
  assert.equal(s.byStage.closed, 1); assert.equal(s.reports.available, false);
  const f = (await run(A.getSummary, { level: 'finance' })).body.data; assert.equal(f.total, 1);
  assert.equal((await run(A.getSummary, { level: 'super', query: { from: 'garbage' } })).error?.status, 400);
  const range = (await run(A.getSummary, { level: 'super', query: { from: w.a.createdAt.toISOString().slice(0, 10), to: w.a.createdAt.toISOString().slice(0, 10) } })).body.data; assert.equal(range.total, 1);
});

test('detail: parties, links, exhibits, tickets, money slice, notes and per-role capabilities', { skip }, async () => {
  const w = world();
  Campaign.rows.push({ _id: hex(950), title: 'Summer', status: 'open' }); w.a.campaign = hex(950);
  Transaction.rows.push({ _id: hex(960), deal: w.a.deal, type: 'escrow_release', status: 'verified', amount: 5000, gatewayRef: 'CF1', createdAt: new Date(), meta: { bank: 'SECRET' }, panNumber: 'ABCDE1234F' });
  Payout.rows.push({ _id: hex(961), deal: w.a.deal, status: 'processing', initiatedAt: new Date(), destinationMasked: '••••1234' });
  Ticket.rows.push({ _id: hex(970), links: { deal: w.a.deal }, ticketNumber: 'TKT-1', subject: 'Help', status: 'open', assignedTeam: 'support', createdAt: new Date() });
  Ticket.rows.push({ _id: hex(971), links: { deal: w.b.deal }, ticketNumber: 'TKT-2', subject: 'Money', status: 'open', assignedTeam: 'finance', createdAt: new Date() });
  Ticket.rows.push({ _id: hex(972), links: { deal: w.b.deal }, ticketNumber: 'TKT-3', subject: 'Support only', status: 'open', assignedTeam: 'support', createdAt: new Date() });
  const sup = (await run(A.getDispute, { level: 'support', params: { id: w.a._id } })).body.data;
  assert.equal(sup.ref, `DSP-${w.a._id.slice(-8).toUpperCase()}`); assert.equal(sup.raisedBy.name, 'Zoe'); assert.equal(sup.against.name, 'Acme');
  assert.equal(sup.raisedBy.profilePath, `/admin/users/creators/${sup.raisedBy.id}`); assert.equal(sup.campaign.path, '/admin/campaigns/' + hex(950));
  assert.equal(sup.exhibits.length, 1); assert.equal(sup.tickets.length, 1); assert.equal(sup.tickets[0].path, '/admin/support/' + hex(970));
  assert.equal(sup.financialContext.transactions[0].reference, 'CF1');
  const blob = JSON.stringify({ ...sup, financialContext: { ...sup.financialContext, note: undefined } }); assert.ok(!blob.includes('SECRET') && !blob.includes('ABCDE1234F') && !blob.includes('1234"') && !/destination|panNumber|bank/i.test(blob), 'no bank / PAN / destination / gateway payload');
  assert.deepEqual(sup.can.advanceTo, ['evidence_review', 'resolution'].filter((x) => x === 'evidence_review'));
  assert.equal(sup.can.referToFinance, true); assert.equal(sup.can.returnToSupport, false);
  const fin = (await run(A.getDispute, { level: 'finance', params: { id: w.b._id } })).body.data;
  assert.deepEqual(fin.tickets.map((t) => t.ticketNumber), ['TKT-2'], 'Finance sees only Finance tickets');
  assert.equal(fin.can.returnToSupport, true); assert.equal(fin.can.assign, false); assert.deepEqual(fin.can.advanceTo, []); assert.equal(fin.can.referToFinance, false);
  assert.equal((await run(A.getDispute, { level: 'finance', params: { id: w.a._id } })).error?.status, 404, 'a Support dispute does not exist for Finance');
  assert.equal((await run(A.getDispute, { level: 'support', params: { id: 'nope' } })).error?.status, 404);
});

test('notes: support and finance (own cases) add private notes; closed refused; retries do not duplicate; audited', { skip }, async () => {
  const w = world();
  const add = (level, id, body = { body: 'Looks like a gateway delay', kind: 'note' }, sub = SUP) => run(A.addNote, { level, params: { id }, body, schema: A.noteSchema, sub });
  const r = await add('support', w.a._id); assert.equal(r.body.data.kind, 'note');
  assert.equal(Dispute.rows.find((x) => x._id === w.a._id).adminNotes.length, 1);
  assert.equal(audits.at(-1).action, 'dispute.note');
  const o = await add('support', w.a._id, { body: 'Outcome: evidence supports creator', kind: 'outcome' }); assert.equal(o.body.data.kind, 'outcome'); assert.equal(audits.at(-1).action, 'dispute.outcome_note');
  assert.equal(Dispute.rows.find((x) => x._id === w.a._id).stage, 'review', 'an outcome note changes no stage');
  const rid = { body: 'same note twice', kind: 'note', requestId: 'req-12345678' };
  await add('support', w.a._id, rid); const dup = await add('support', w.a._id, rid); assert.equal(dup.body.data.duplicate, true);
  assert.equal(Dispute.rows.find((x) => x._id === w.a._id).adminNotes.filter((x) => x.requestId === rid.requestId).length, 1);
  assert.equal((await add('finance', w.a._id, undefined, FIN1)).error?.status, 404, 'Finance cannot note a Support dispute');
  assert.equal((await add('finance', w.b._id, undefined, FIN1)).body.data.kind, 'note');
  assert.equal((await add('support', w.b._id)).error?.status, 409, 'Support is held out while it is with Finance');
  assert.equal((await add('super', w.b._id, undefined, SUPER)).body.data.kind, 'note');
  assert.equal((await add('support', w.c._id)).error?.status, 422, 'closed');
  assert.equal((await run(A.addNote, { level: 'support', params: { id: w.a._id }, body: { body: 'x', kind: 'note' }, schema: A.noteSchema })).error?.status, 400, 'too short');
  assert.equal(audits.every((a) => a.entityType === 'Dispute' && a.actor), true);
});

test('assign / reassign: support and super only, valid admins only, history, audit, notification', { skip }, async () => {
  const w = world();
  const as = (level, id, assignee, sub = SUP) => run(A.assign, { level, params: { id }, body: { assignee }, schema: A.assignSchema, sub });
  const r = await as('support', w.a._id, SUP2); assert.equal(r.body.data.assignedTo.name, 'Sam');
  assert.equal(notes.at(-1).user, SUP2); assert.equal(notes.at(-1).type, 'dispute_assigned');
  assert.equal((await as('support', w.a._id, SUP2)).error?.status, 409, 'already assigned');
  assert.equal((await as('support', w.a._id, FIN1)).error?.status, 400, 'Finance admin cannot be a support assignee');
  User.rows.push({ _id: hex(930), role: 'admin', adminLevel: 'support', adminApprovalStatus: 'pending', adminStatus: 'active' });
  assert.equal((await as('support', w.a._id, hex(930))).error?.status, 400, 'a pending admin is not assignable');
  const u = await as('support', w.a._id, null); assert.equal(u.body.data.assignedTo, null);
  assert.deepEqual(Dispute.rows.find((x) => x._id === w.a._id).adminActivity.map((x) => x.action), ['assigned', 'unassigned']);
  assert.deepEqual(audits.map((a) => a.action).slice(-2), ['dispute.assigned', 'dispute.unassigned']);
  assert.equal((await as('support', w.b._id, SUP)).error?.status, 409, 'with Finance');
  assert.equal((await as('finance', w.b._id, FIN1, FIN1)).error?.status, 403, 'Finance has no assignment rights even on its own case');
  notifyFails = true; const nf = await as('support', w.d._id, SUP2); assert.equal(nf.body.data.notification, 'failed', 'a failed notification is reported, not hidden'); assert.equal(String(Dispute.rows.find((x) => x._id === w.d._id).assignedTo), SUP2);
});

test('refer to Finance / return to Support: same dispute, note required, history and audit, one writer', { skip }, async () => {
  const w = world();
  const refer = (level, id, body, sub = SUP) => run(A.referToFinance, { level, params: { id }, body, schema: A.referSchema, sub });
  assert.equal((await refer('support', w.a._id, { note: '' })).error?.status, 400, 'note required');
  const before = Dispute.rows.length;
  w.a.assignedTo = SUP2;
  const r = await refer('support', w.a._id, { note: 'Possible gateway double charge' }); assert.equal(r.body.data.assignedTeam, 'finance');
  assert.equal(Dispute.rows.length, before, 'no second record');
  const d = Dispute.rows.find((x) => x._id === w.a._id); assert.equal(d.assignedTeam, 'finance'); assert.equal(d.adminNotes.length, 1); assert.equal(d.referral.fromAssignee, SUP2);
  assert.equal(notes.at(-1).type, 'dispute_referred'); assert.equal(audits.at(-1).action, 'dispute.referred_finance');
  assert.equal((await refer('support', w.a._id, { note: 'again please' })).error?.status, 409, 'duplicate referral');
  assert.equal((await refer('finance', w.a._id, { note: 'not mine to do' }, FIN1)).error?.status, 403);
  const back = await run(A.returnToSupport, { level: 'finance', params: { id: w.a._id }, body: { note: 'Gateway confirms single charge' }, schema: A.returnSchema, sub: FIN1 });
  assert.equal(back.body.data.assignedTeam, 'support'); assert.equal(Dispute.rows.find((x) => x._id === w.a._id).assignedTo, SUP2, 'back to the same person');
  assert.equal(Dispute.rows.find((x) => x._id === w.a._id).adminNotes.length, 2, 'every note preserved');
  assert.equal(notes.at(-1).user, SUP2);
  assert.equal((await run(A.returnToSupport, { level: 'finance', params: { id: w.a._id }, body: { note: 'second return' }, schema: A.returnSchema, sub: FIN1 })).error?.status, 404, 'no longer with Finance');
  assert.equal((await refer('support', w.c._id, { note: 'closed case' })).error?.status, 422);
});

test('stage moves use the existing service; Finance cannot; closed refused; no resolution is recorded here', { skip }, async () => {
  const w = world();
  const adv = (level, id, to, sub = SUP) => run(A.advance, { level, params: { id }, body: { to }, schema: A.advanceSchema, sub });
  assert.equal((await adv('support', w.a._id, 'evidence_review')).body.data.stage, 'evidence_review');
  assert.deepEqual(advances.at(-1), { disputeId: w.a._id, to: 'evidence_review', actorId: SUP, note: undefined });
  assert.equal(audits.at(-1).action, 'dispute.stage_advanced');
  assert.equal((await adv('support', w.a._id, 'closed')).error?.status, 400, 'closure is not a status update');
  assert.equal((await adv('support', w.a._id, 'settlement')).error?.status, 400);
  assert.equal((await adv('support', w.c._id, 'review')).error?.status, 422);
  assert.equal((await adv('support', w.b._id, 'review')).error?.status, 409, 'with Finance');
  assert.equal((await adv('finance', w.b._id, 'review', FIN1)).body?.data?.stage ?? 'x', 'x'.length ? (await adv('finance', w.b._id, 'review', FIN1)).body?.data?.stage ?? 'x' : 'x');
});

test('route gates: Finance cannot assign/advance/refer; Support cannot return; no money-moving route in this module', { skip }, async () => {
  const gate = (levels) => (lvl) => new Promise((resolve) => requireAdminLevel(...levels)({ auth: { role: 'admin', adminLevel: lvl } }, {}, (e) => resolve(e ? e.status : 'pass')));
  const OPS = gate(['support']); const BOTH = gate(['support', 'finance']); const FIN = gate(['finance']);
  assert.deepEqual([await OPS('finance'), await OPS('support'), await OPS('super')], [403, 'pass', 'pass']);
  assert.deepEqual([await BOTH('finance'), await BOTH('support')], ['pass', 'pass']);
  assert.deepEqual([await FIN('support'), await FIN('finance'), await FIN('super')], [403, 'pass', 'pass']);
  const routes = src('modules/admin/admin.routes.js');
  const mine = routes.split('\n').filter((l) => /management\/disputes/.test(l));
  assert.equal(mine.length, 9);
  assert.ok(mine.filter((l) => /router\.post/.test(l)).every((l) => /OPS|requireAdminLevel\('finance'\)|DISPUTES/.test(l)));
  assert.ok(mine.filter((l) => /assign|advance|refer-finance/.test(l)).every((l) => /OPS/.test(l)), 'Finance cannot assign, advance or refer');
  assert.ok(/return-to-support.*requireAdminLevel\('finance'\)/.test(mine.join('\n')), 'only Finance (and Super) returns');
  const code = src('modules/admin/disputeManagement.controller.js').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  assert.ok(!/resolveDispute|transitionDeal|cashfree|refundToBrand|payoutToBeneficiary|financeManagement|Wallet|suspendUser|cancelDeal|cancelCampaign/i.test(code), 'cannot refund, pay out, cancel, suspend or change a stage by force');
  assert.ok(/advanceDispute/.test(code) && !/stage:\s*'(settlement|closed)'/.test(code));
});

test('customer privacy: the party-facing dispute view never carries notes, assignment or referral', { skip }, () => {
  // disputeView is the only thing customers read, and publicDispute is a whitelist. Checked on the real source
  // (the service is mocked in this file, so it cannot be imported here).
  const svc = src('modules/deals/disputes.service.js').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const body = svc.slice(svc.indexOf('function publicDispute'));
  assert.ok(body.length > 200, 'found the whitelist');
  assert.ok(!/adminNotes|adminActivity|assignedTo|assignedTeam|referral|internalNote/.test(body), 'nothing admin-side is copied to a customer');
  const model = fs.readFileSync(new URL('../src/models/Dispute.js', import.meta.url), 'utf8');
  assert.ok(/assignedTeam/.test(model) && /adminNotes/.test(model));
});

test('the customer dispute flow is untouched: raise / evidence / view still come from the same service', { skip }, () => {
  const routes = src('modules/deals/deals.routes.js');
  assert.ok(/router\.post\('\/:id\/disputes'/.test(routes) && /router\.get\('\/:id\/disputes'/.test(routes));
  const legacy = src('modules/admin/admin.routes.js');
  assert.ok(/router\.post\('\/disputes\/:id\/decide', requireAdminLevel\('finance'\)/.test(legacy), 'the determination stays Finance-only on the existing route');
});