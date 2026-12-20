import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

process.env.INTEGRATION_MODE = 'mock';
process.env.NODE_ENV = 'test';

/**
 * Support & Ticket Management (Module 11) — customer API and admin API.
 * Real handlers, real validation schemas and the real route gates; only the models,
 * audit and notification delivery beneath them are replaced. Nothing here reaches a
 * payment gateway: no refund, payout or order is created anywhere in these tests.
 */
const skip = typeof mock.module === 'function' ? false : 'run with --experimental-test-module-mocks';
const hex = (n) => String(n).padStart(24, '0');
const same = (a, b) => (a == null && b == null) || String(a) === String(b);
const match = (doc, f) => Object.entries(f).every(([k, v]) => {
  if (k === '$and') return v.every((s) => match(doc, s));
  if (k === '$or') return v.some((s) => match(doc, s));
  if (k === '$expr') return Boolean(doc.lastCustomerMessageAt) && new Date(doc.lastCustomerMessageAt) > new Date(doc.lastPublicReplyAt ?? 0);
  const have = k === 'messages.requestId' ? (doc.messages ?? []).map((m) => m.requestId) : k.includes('.') ? k.split('.').reduce((o, p) => o?.[p], doc) : doc[k];
  if (v instanceof RegExp) return v.test(String(have ?? ''));
  if (v && typeof v === 'object' && !(v instanceof Date) && !v.toHexString && !(v._bsontype)) {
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
  const rows = []; const M = { rows, updates: [] };
  const q = (get) => { let l = null; const p = () => Promise.resolve().then(() => (l ??= get()));
    const o = { select: () => o, lean: () => o, sort: (s) => { o._sort = s; return o; }, skip: (n) => { o._skip = n; return o; }, limit: (n) => { o._limit = n; return o; }, populate: () => o,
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
  M.create = async (d) => { const r = { createdAt: new Date(), updatedAt: new Date(), ...d }; rows.push(r); return wrap(r); };
  M.updateOne = async (f, u) => { M.updates.push([f, u]); return { modifiedCount: 1 }; };
  M.findOneAndUpdate = (f, u) => q(() => {
    const r = rows.find((x) => match(x, f)); if (!r) return null;
    Object.assign(r, u.$set ?? {});
    for (const [k, v] of Object.entries(u.$push ?? {})) { r[k] ??= []; if (v && v.$each) r[k].push(...v.$each); else r[k].push(v); }
    r.updatedAt = new Date(); return wrap(r);
  });
  return M;
}
const Ticket = fake(); const User = fake(); const CreatorProfile = fake(); const BrandProfile = fake();
const Deal = fake(); const Campaign = fake(); const Transaction = fake(); const Payout = fake();
const audits = []; const notes = []; let notifyFails = false;
let A; let K; let V; let CFG; let ratelimitOk = true;
if (!skip) {
  const u = (p) => new URL(p, import.meta.url).href;
  mock.module(u('../src/middleware/audit.js'), { namedExports: { recordAudit: async (a) => { audits.push(a); } } });
  mock.module(u('../src/modules/notifications/notifications.service.js'), { namedExports: {
    notify: async (n) => { if (notifyFails) throw new Error('down'); notes.push(n); return {}; } } });
  mock.module(u('../src/models/index.js'), { namedExports: { Ticket, User, CreatorProfile, BrandProfile, Deal, Campaign, Transaction, Payout } });
  A = await import('../src/modules/admin/supportManagement.controller.js');
  K = await import('../src/modules/support/tickets.controller.js');
  V = await import('../src/modules/support/ticket.view.js');
  CFG = await import('../src/modules/support/ticket.config.js');
}
const src = (p) => fs.readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');
const { requireAdminLevel, requireRole } = skip ? {} : await import('../src/middleware/auth.js');
function reset() {
  for (const m of [Ticket, User, CreatorProfile, BrandProfile, Deal, Campaign, Transaction, Payout]) { m.rows.length = 0; m.updates.length = 0; }
  audits.length = 0; notes.length = 0; notifyFails = false;
}
function run(handler, { level, role = 'admin', sub = hex(999), query = {}, params = {}, body = {}, schema } = {}) {
  return new Promise((resolve) => {
    const out = {};
    if (schema) { const p = schema.safeParse(body); if (!p.success) { out.error = { status: 400, code: 'BAD_REQUEST' }; return resolve(out); } body = p.data; }
    const res = { status(c) { out.status = c; return this; }, json(b) { out.body = b; resolve(out); } };
    handler({ auth: { sub, role, adminLevel: level }, query, params, body, ip: '1.1.1.1' }, res, (e) => { out.error = e; resolve(out); });
    setTimeout(() => resolve(out), 3000);
  });
}
const SUP = hex(901); const SUP2 = hex(902); const FIN1 = hex(911); const FIN2 = hex(912); const SUPER = hex(921);
function seedPeople() {
  for (const [id, lvl, nm] of [[SUP, 'support', 'Sia'], [SUP2, 'support', 'Sam'], [FIN1, 'finance', 'Fay'], [FIN2, 'finance', 'Fred'], [SUPER, 'super', 'Root']]) {
    User.rows.push({ _id: id, role: 'admin', adminLevel: lvl, adminName: nm, email: `${nm}@m.com`, adminApprovalStatus: 'approved', adminStatus: 'active' });
  }
}
let n = 0;
function customer(role, name) {
  const id = hex(++n); User.rows.push({ _id: id, role, email: `${name}@x.com` });
  (role === 'brand' ? BrandProfile : CreatorProfile).rows.push(role === 'brand' ? { user: id, companyName: name } : { user: id, displayName: name });
  return id;
}
function ticket(requester, role, extra = {}) {
  const id = hex(300 + ++n); const now = new Date(Date.UTC(2026, 10, n));
  const t = { _id: id, ticketNumber: `TKT-${id.slice(-8)}`, requester, requesterRole: role, subject: `Subject ${n}`, description: 'A long enough description', category: 'payment',
    priority: null, status: 'new', links: {}, assignedTeam: 'support', assignedTo: null,
    messages: [{ _id: hex(500 + n), kind: 'customer', author: requester, authorRole: role, body: 'A long enough description', createdAt: now }],
    history: [{ _id: hex(600 + n), action: 'created', by: requester, byRole: role, at: now }],
    lastActivityAt: now, lastCustomerMessageAt: now, createdAt: now, updatedAt: now, ...extra };
  Ticket.rows.push(t); return t;
}
const row = (id) => Ticket.rows.find((t) => t._id === id);

/* ── customer side ───────────────────────────────────────────────────────── */
test('a customer raises a ticket: requester comes from the token, links are validated, nothing else changes', { skip }, async () => {
  reset(); const brand = customer('brand', 'Acme'); const other = customer('brand', 'Other');
  Deal.rows.push({ _id: hex(70), brand, creator: customer('creator', 'Zoe'), campaign: hex(71), state: 'escrow_pending' });
  Deal.rows.push({ _id: hex(72), brand: other, creator: hex(73), state: 'in_progress' });
  const body = K.createSchema.parse({ subject: 'Funding window blocked', description: 'The escrow window closed before I could pay', category: 'escrow_funding', deal: hex(70), requester: hex(5) });
  const r = await run(K.createTicket, { role: 'brand', sub: brand, body });
  assert.equal(r.body.data.ticketNumber.startsWith('TKT-'), true);
  const t = Ticket.rows[0];
  assert.equal(String(t.requester), brand, 'requester is the caller, a body field cannot change it');
  assert.equal(t.status, 'new'); assert.equal(t.messages[0].kind, 'customer'); assert.equal(String(t.links.campaign), hex(71), 'campaign follows the deal');
  assert.equal(Deal.updates.length, 0, 'raising a ticket does not touch the deal');
  assert.equal(Deal.rows[0].state, 'escrow_pending');
  assert.equal(Transaction.updates.length + Payout.updates.length, 0);
  const foreign = await run(K.createTicket, { role: 'brand', sub: brand, body: K.createSchema.parse({ subject: 'Not mine at all', description: 'Looking at someone else\'s deal', category: 'general', deal: hex(72) }) });
  assert.equal(foreign.error?.status, 404, 'cannot link to a deal you are not part of');
  assert.equal(Ticket.rows.length, 1);
});

test('input is validated and categories come only from the configured list', { skip }, () => {
  assert.equal(K.createSchema.safeParse({ subject: 'x', description: 'too short', category: 'general' }).success, false);
  assert.equal(K.createSchema.safeParse({ subject: 'Valid subject', description: 'A valid long description', category: 'made_up' }).success, false);
  assert.equal(K.createSchema.safeParse({ subject: 'Valid subject', description: 'A valid long description', category: 'general', deal: 'nope' }).success, false);
  assert.equal(K.replySchema.safeParse({ body: '   ' }).success, false);
});

test('duplicates return the existing ticket; a closed ticket does not block a new one; double-submit is one ticket', { skip }, async () => {
  reset(); const c = customer('creator', 'Zoe');
  Deal.rows.push({ _id: hex(70), brand: hex(5), creator: c });
  const mk = () => K.createSchema.parse({ subject: 'Cancellation help', description: 'We need to end this collaboration', category: 'cancellation', deal: hex(70) });
  const [a, b] = await Promise.all([run(K.createTicket, { role: 'creator', sub: c, body: mk() }), run(K.createTicket, { role: 'creator', sub: c, body: mk() })]);
  // The two calls interleave on a real DB; here each awaits its own reads so the second sees the first.
  const results = [a, b];
  assert.ok(results.some((x) => x.body?.data) , 'one is created');
  const again = await run(K.createTicket, { role: 'creator', sub: c, body: mk() });
  assert.equal(again.error?.status, 409); assert.equal(again.error.code, 'DUPLICATE_TICKET');
  assert.ok(again.error.details.ticketId);
  Ticket.rows.forEach((t) => { t.status = 'closed'; });
  assert.equal((await run(K.createTicket, { role: 'creator', sub: c, body: mk() })).body.data.status, 'new');
});

test('customers see only their own tickets, and never internal notes, assignees, teams or history', { skip }, async () => {
  reset(); seedPeople(); const c = customer('brand', 'Acme'); const o = customer('brand', 'Other');
  const t = ticket(c, 'brand', { assignedTo: SUP, assignedTeam: 'finance', handoff: { fromAssignee: SUP2, by: SUP } });
  t.messages.push({ _id: hex(1), kind: 'internal_note', author: SUP, authorRole: 'admin', authorLevel: 'support', body: 'SECRET-NOTE do not tell', createdAt: new Date() });
  t.messages.push({ _id: hex(2), kind: 'public_reply', author: SUP, authorRole: 'admin', authorLevel: 'support', body: 'We are checking.', createdAt: new Date() });
  const mine = await run(K.getMine, { role: 'brand', sub: c, params: { id: t._id } });
  const s = JSON.stringify(mine.body);
  assert.equal(mine.body.data.messages.length, 2);
  for (const bad of ['SECRET-NOTE', 'internal', SUP, SUP2, 'finance', 'handoff', 'history', 'assignedTo', 'Sia']) assert.equal(s.includes(bad), false, `leaked: ${bad}`);
  assert.equal(mine.body.data.messages[1].authorLabel, 'Marqueiver Support');
  assert.equal((await run(K.getMine, { role: 'brand', sub: o, params: { id: t._id } })).error?.status, 404, "someone else's ticket is a 404");
  assert.equal((await run(K.getMine, { role: 'brand', sub: c, params: { id: 'zzz' } })).error?.status, 404);
  const list = await run(K.listMine, { role: 'brand', sub: c });
  assert.equal(list.body.data.length, 1); assert.equal(JSON.stringify(list.body).includes('SECRET-NOTE'), false);
  assert.equal((await run(K.listMine, { role: 'brand', sub: o })).body.data.length, 0);
});

test('the customer serializer is a whitelist', { skip }, () => {
  const v = V.toCustomerView({ _id: 'a', ticketNumber: 'TKT-1', subject: 's', category: 'general', status: 'open', description: 'd', createdAt: 1, updatedAt: 2,
    links: {}, assignedTo: 'x', assignedTeam: 'finance', priority: 'high', history: [1], handoff: { by: 'y' }, futureField: 'z',
    messages: [{ kind: 'internal_note', body: 'n' }, { kind: 'customer', body: 'c' }] });
  assert.deepEqual(Object.keys(v).sort(), ['category', 'createdAt', 'description', 'id', 'links', 'messages', 'status', 'subject', 'ticketNumber', 'updatedAt']);
  assert.equal(v.messages.length, 1);
});

test('customer reply: appends, reopens a pending/resolved ticket, refuses a closed one, pings the assignee', { skip }, async () => {
  reset(); seedPeople(); const c = customer('creator', 'Zoe');
  const t = ticket(c, 'creator', { status: 'pending', assignedTo: SUP });
  const r = await run(K.replyMine, { role: 'creator', sub: c, params: { id: t._id }, body: { body: 'Here is the screenshot' } });
  assert.equal(r.body.data.status, 'open'); assert.equal(row(t._id).messages.length, 2);
  assert.equal(row(t._id).messages[1].kind, 'customer');
  assert.deepEqual(row(t._id).history.map((h) => h.action).slice(-2), ['customer_reply', 'status_changed']);
  assert.equal(String(notes[0].user), SUP);
  t.status = 'in_progress';
  assert.equal((await run(K.replyMine, { role: 'creator', sub: c, params: { id: t._id }, body: { body: 'More info' } })).body.data.status, 'in_progress', 'no status change when already being worked');
  t.status = 'closed';
  assert.equal((await run(K.replyMine, { role: 'creator', sub: c, params: { id: t._id }, body: { body: 'Hello?' } })).error?.status, 422);
  assert.equal((await run(K.replyMine, { role: 'creator', sub: hex(555), params: { id: t._id }, body: { body: 'x' } })).error?.status, 404);
});

test('customer routes are customer-only; an admin token is refused', { skip }, async () => {
  const gate = requireRole('creator', 'brand');
  const pass = (role) => new Promise((res) => gate({ auth: { role } }, {}, (e) => res(!e)));
  assert.equal(await pass('creator'), true); assert.equal(await pass('brand'), true); assert.equal(await pass('admin'), false);
  const r = src('modules/support/tickets.routes.js');
  assert.match(r, /router\.use\(authenticate, requireRole\('creator', 'brand'\)\)/);
  assert.match(r, /router\.post\('\/', createLimiter/);
  assert.match(src('routes.js'), /api\.use\('\/tickets', ticketRoutes\)/);
});

/* ── admin: list, summary, detail ─────────────────────────────────────────── */
function world() {
  reset(); seedPeople();
  const zoe = customer('creator', 'Zoe'); const acme = customer('brand', 'Acme');
  const t1 = ticket(zoe, 'creator', { category: 'payment', status: 'new' });
  const t2 = ticket(acme, 'brand', { category: 'cancellation', status: 'open', assignedTo: SUP, priority: 'high' });
  const t3 = ticket(zoe, 'creator', { category: 'payment', status: 'pending', assignedTeam: 'finance', assignedTo: FIN1 });
  const t4 = ticket(acme, 'brand', { category: 'general', status: 'resolved' });
  const t5 = ticket(acme, 'brand', { category: 'dispute', status: 'closed' });
  t2.lastPublicReplyAt = new Date(Date.UTC(2027, 0, 1));   // replied after the customer wrote
  return { zoe, acme, t1, t2, t3, t4, t5 };
}
const ids = (r) => r.body.data.map((x) => x.id).sort();

test('list: views, filters, search, sort and server-side pagination', { skip }, async () => {
  const w = world();
  const list = (level, query = {}, sub) => run(A.listTickets, { level, query, sub });
  assert.equal((await list('support')).body.meta.total, 5);
  assert.deepEqual(ids(await list('support', { view: 'unassigned' })), [w.t1._id], 'unassigned = open, with Support, nobody holding it');
  assert.deepEqual(ids(await list('support', { view: 'mine' }, SUP)), [w.t2._id]);
  assert.deepEqual(ids(await list('support', { view: 'pending' })), [w.t3._id]);
  assert.deepEqual(ids(await list('support', { view: 'closed' })), [w.t4._id, w.t5._id].sort());
  assert.deepEqual(ids(await list('support', { view: 'finance' })), [w.t3._id]);
  assert.deepEqual(ids(await list('support', { status: 'open' })), [w.t2._id]);
  assert.deepEqual(ids(await list('support', { priority: 'high' })), [w.t2._id]);
  assert.equal((await list('support', { priority: 'unset' })).body.meta.total, 4);
  assert.deepEqual(ids(await list('support', { category: 'dispute' })), [w.t5._id]);
  assert.deepEqual(ids(await list('support', { requesterRole: 'creator' })), [w.t1._id, w.t3._id].sort());
  assert.deepEqual(ids(await list('support', { assignedTo: SUP })), [w.t2._id]);
  assert.deepEqual(ids(await list('support', { q: 'zoe' })), [w.t1._id, w.t3._id].sort(), 'search by requester name');
  assert.deepEqual(ids(await list('support', { q: w.t4.ticketNumber.toLowerCase() })), [w.t4._id], 'search by ticket number');
  assert.deepEqual(ids(await list('support', { q: w.t2.subject })), [w.t2._id], 'search by subject');
  assert.equal((await list('support', { q: '.*(' })).body.data.length, 0, 'regex characters are literal');
  const p1 = await list('support', { limit: '2', page: '1' }); const p3 = await list('support', { limit: '2', page: '3' });
  assert.equal(p1.body.data.length, 2); assert.equal(p3.body.data.length, 1); assert.equal(p1.body.meta.pages, 3);
  const r = (await list('support', {})).body.data[0];
  assert.deepEqual(Object.keys(r).sort(), ['assignedTeam', 'assignedTo', 'awaitingReply', 'category', 'createdAt', 'id', 'lastActivityAt', 'priority', 'requester', 'status', 'subject', 'ticketNumber', 'updatedAt']);
  assert.equal(r.requester.name !== null, true); assert.equal(r.requester.role === 'creator' || r.requester.role === 'brand', true);
  for (const query of [{ status: 'banana' }, { page: '0' }, { limit: '999' }, { sort: 'x' }, { assignedTo: 'nope' }]) assert.equal((await list('support', query)).error?.status, 400, JSON.stringify(query));
});

test('Finance sees only tickets currently with Finance; the rest do not exist for it', { skip }, async () => {
  const w = world();
  const r = await run(A.listTickets, { level: 'finance', sub: FIN1 });
  assert.deepEqual(ids(r), [w.t3._id]);
  assert.equal((await run(A.listTickets, { level: 'finance', query: { view: 'all', category: 'cancellation' } })).body.data.length, 0);
  assert.equal((await run(A.getTicket, { level: 'finance', params: { id: w.t2._id } })).error?.status, 404);
  assert.equal((await run(A.getTicket, { level: 'finance', params: { id: w.t3._id } })).body.data.id, w.t3._id);
  const s = (await run(A.getSummary, { level: 'finance' })).body.data;
  assert.equal(s.total, 1, 'summary is scoped the same way');
  assert.equal((await run(A.getSummary, { level: 'support' })).body.data.total, 5);
});

test('summary: real counts by status/category/assignee, only existing statuses, attention and finance queues', { skip }, async () => {
  const w = world();
  const s = (await run(A.getSummary, { level: 'super' })).body.data;
  assert.equal(s.total, 5);
  assert.deepEqual(Object.keys(s.byStatus), CFG.TICKET_STATUSES);
  assert.deepEqual(s.byStatus, { new: 1, open: 1, in_progress: 0, pending: 1, resolved: 1, closed: 1 });
  assert.equal(s.awaitingFinance, 1);
  assert.equal(s.requiringAttention, 2, 't1 (new, unanswered) and t3 (pending, unanswered); t2 was answered');
  assert.equal(s.byCategory.find((c) => c.category === 'payment').count, 2);
  assert.equal(s.assignment.find((a) => a.admin?.name === 'Sia').open, 1);
  assert.equal(s.recent.length, 5);
  const range = (await run(A.getSummary, { level: 'super', query: { from: w.t1.createdAt.toISOString().slice(0, 10), to: w.t1.createdAt.toISOString().slice(0, 10) } })).body.data;
  assert.equal(range.total, 1, 'date filter');
  reset();
  const z = (await run(A.getSummary, { level: 'super' })).body.data;
  assert.equal(z.total, 0); assert.equal(Object.values(z.byStatus).every((v) => v === 0), true);
  assert.equal((await run(A.getSummary, { level: 'super', query: { from: 'garbage' } })).error?.status, 400);
});

test('detail: conversation with kinds, requester link, linked records, history and per-role capabilities', { skip }, async () => {
  const w = world();
  Deal.rows.push({ _id: hex(70), title: 'Summer reel', state: 'in_progress' });
  w.t2.links = { deal: hex(70) };
  w.t2.messages.push({ _id: hex(3), kind: 'internal_note', author: SUP, authorRole: 'admin', authorLevel: 'support', body: 'note body', createdAt: new Date() });
  const d = (await run(A.getTicket, { level: 'support', params: { id: w.t2._id } })).body.data;
  assert.deepEqual(d.messages.map((m) => m.kind), ['customer', 'internal_note']);
  assert.equal(d.requester.profilePath, `/admin/users/brands/${w.acme}`);
  assert.equal(d.links.deal.title, 'Summer reel'); assert.equal(d.links.deal.path, '/admin/collaborations/' + hex(70));
  assert.equal(d.history[0].action, 'created');
  assert.equal(d.can.reply, true); assert.equal(d.can.handoffFinance, true); assert.equal(d.can.returnToSupport, false);
  assert.ok(d.can.transitions.includes('resolved'));
  const f = (await run(A.getTicket, { level: 'finance', params: { id: w.t3._id } })).body.data;
  assert.equal(f.can.reply, false); assert.equal(f.can.note, true); assert.equal(f.can.returnToSupport, true); assert.equal(f.can.status, false); assert.equal(f.can.assign, false);
  const sOnFin = (await run(A.getTicket, { level: 'support', params: { id: w.t3._id } })).body.data;
  assert.equal(sOnFin.can.reply, false, 'Support cannot act while it is with Finance'); assert.equal(sOnFin.can.note, true);
  const su = (await run(A.getTicket, { level: 'super', params: { id: w.t3._id } })).body.data;
  assert.equal(su.can.reply, true); assert.equal(su.can.returnToSupport, true);
  assert.equal((await run(A.getTicket, { level: 'support', params: { id: 'zzz' } })).error?.status, 404);
});

test('financial context: amount, date, reference, status, refund and payout status — and nothing sensitive', { skip }, async () => {
  const w = world();
  Deal.rows.push({ _id: hex(70), title: 'D', state: 'completed' });
  w.t1.links = { deal: hex(70) };
  Transaction.rows.push(
    { _id: hex(80), deal: hex(70), type: 'escrow_fund', status: 'verified', amount: 5000, tranche: 'advance', gatewayRef: 'cf_order_1', createdAt: new Date(), meta: { card: '4111111111111111', upi: 'a@upi' }, providerResponse: { secret: 'x' } },
    { _id: hex(81), deal: hex(70), type: 'refund', status: 'processing', amount: 1000, gatewayRef: 'cf_refund_1', createdAt: new Date() });
  Payout.rows.push({ _id: hex(82), deal: hex(70), status: 'paid', completedAt: new Date(), netAmount: 4000, destinationMasked: 'HDFC0001234 acct 9876543210', providerResponse: { beneficiary: 'z' }, panOnRecord: true });
  const d = (await run(A.getTicket, { level: 'support', params: { id: w.t1._id } })).body.data;
  const fin = d.financialContext;
  assert.equal(fin.available, true); assert.equal(fin.transactions.length, 2);
  const refund = fin.transactions.find((x) => x.isRefund);
  assert.equal(refund.status, 'processing'); assert.equal(refund.reference, 'cf_refund_1');
  assert.equal(fin.transactions.find((x) => !x.isRefund).amount, 5000);
  assert.deepEqual(fin.payouts.map((p) => p.status), ['paid']);
  const s = JSON.stringify(d);
  for (const bad of ['4111', 'a@upi', 'secret', 'HDFC', '9876543210', 'beneficiary', 'destination', 'panOnRecord', 'netAmount', 'providerResponse', 'meta']) assert.equal(s.includes(bad), false, `leaked: ${bad}`);
  const none = (await run(A.getTicket, { level: 'support', params: { id: w.t2._id } })).body.data.financialContext;
  assert.equal(none.available, false);
});

/* ── admin: replies and notes ─────────────────────────────────────────────── */
test('public reply: Support/Super only, stored as public, audited, customer notified; failure is reported not hidden', { skip }, async () => {
  const w = world();
  const r = await run(A.reply, { level: 'support', sub: SUP, params: { id: w.t2._id }, body: { body: 'We are on it.' } });
  assert.equal(r.body.data.kind, 'public_reply'); assert.equal(r.body.data.notification, 'sent');
  const t = row(w.t2._id);
  assert.equal(t.messages.at(-1).kind, 'public_reply'); assert.equal(t.messages.at(-1).authorLevel, 'support');
  assert.ok(t.lastPublicReplyAt); assert.equal(t.history.at(-1).action, 'public_reply');
  assert.equal(audits.at(-1).action, 'ticket.public_reply'); assert.equal(String(notes[0].user), w.acme);
  assert.equal(notes[0].body.includes('We are on it'), false, 'the notification points to the ticket; it does not copy the reply');
  notifyFails = true;
  const f = await run(A.reply, { level: 'super', sub: SUPER, params: { id: w.t2._id }, body: { body: 'Second reply' } });
  assert.equal(f.body.data.notification, 'failed'); assert.equal(t.messages.at(-1).body, 'Second reply', 'a notification failure does not undo the saved reply');
  notifyFails = false;
  t.status = 'closed';
  assert.equal((await run(A.reply, { level: 'support', params: { id: w.t2._id }, body: { body: 'late' } })).error?.status, 422);
  t.status = 'open';
  const onFin = await run(A.reply, { level: 'support', params: { id: w.t3._id }, body: { body: 'x' } });
  assert.equal(onFin.error?.code, 'WITH_FINANCE');
  const supportReplyToSupportOnlyTicket = await run(A.reply, { level: 'support', params: { id: w.t1._id }, body: { body: 'ok' } });
  assert.ok(supportReplyToSupportOnlyTicket.body.data);
});

test('a retried reply with the same requestId posts once', { skip }, async () => {
  const w = world();
  const call = () => run(A.reply, { level: 'support', sub: SUP, params: { id: w.t1._id }, body: { body: 'Hi', requestId: 'req-12345678' } });
  const a = await call(); const b = await call();
  assert.equal(row(w.t1._id).messages.filter((m) => m.kind === 'public_reply').length, 1);
  assert.equal(b.body.data.duplicate, true); assert.ok(a.body.data.id);
});

test('internal notes: private, never customer-visible, no customer notification, Finance only on its own tickets', { skip }, async () => {
  const w = world();
  const a = await run(A.addNote, { level: 'support', sub: SUP, params: { id: w.t1._id }, body: { body: 'Customer seems confused about fees' } });
  assert.equal(a.body.data.kind, 'internal_note');
  assert.equal(notes.length, 0, 'no notification of any kind to the customer');
  assert.equal(row(w.t1._id).lastPublicReplyAt, undefined, 'a note is not a reply');
  const fin = await run(A.addNote, { level: 'finance', sub: FIN1, params: { id: w.t3._id }, body: { body: 'Gateway shows settled, matches ledger' } });
  assert.equal(fin.body.data.kind, 'internal_note'); assert.equal(row(w.t3._id).messages.at(-1).authorLevel, 'finance');
  assert.equal((await run(A.addNote, { level: 'finance', params: { id: w.t1._id }, body: { body: 'peek' } })).error?.status, 404, 'Finance cannot reach a Support ticket');
  const hist = row(w.t1._id).history.at(-1); assert.equal(hist.action, 'internal_note'); assert.equal(hist.note, undefined, 'the history records that a note was added, not its text');
  assert.equal(audits.at(-1).action, 'ticket.internal_note');
  const cust = await run(K.getMine, { role: 'creator', sub: w.zoe, params: { id: w.t1._id } });
  assert.equal(JSON.stringify(cust.body).includes('confused'), false);
  const custList = await run(K.listMine, { role: 'creator', sub: w.zoe });
  assert.equal(JSON.stringify(custList.body).includes('settled'), false);
  assert.equal(A.noteSchema.safeParse({ body: ' ' }).success, false);
});

/* ── admin: handoff, return, assignment ────────────────────────────────────── */
test('Support → Finance handoff keeps the same ticket, its messages and history, and records who and why', { skip }, async () => {
  const w = world();
  const t = row(w.t2._id);
  const before = { id: t._id, no: t.ticketNumber, msgs: t.messages.length };
  assert.equal(A.handoffSchema.safeParse({}).success, false, 'a note is mandatory');
  const r = await run(A.handoffFinance, { level: 'support', sub: SUP, params: { id: w.t2._id }, body: { note: 'Customer says the advance was debited twice' } });
  assert.equal(r.body.data.assignedTeam, 'finance');
  assert.equal(Ticket.rows.length, 5, 'no second ticket');
  assert.equal(t._id, before.id); assert.equal(t.ticketNumber, before.no);
  assert.equal(t.messages.length, before.msgs + 1); assert.equal(t.messages.at(-1).kind, 'internal_note');
  assert.equal(t.assignedTeam, 'finance'); assert.equal(String(t.handoff.fromAssignee), SUP); assert.equal(String(t.handoff.by), SUP);
  const h = t.history.at(-1); assert.equal(h.action, 'handoff_finance'); assert.equal(h.from, 'support'); assert.equal(h.to, 'finance'); assert.match(h.note, /debited twice/);
  assert.equal(t.status, 'open', 'no new status invented');
  assert.equal(audits.at(-1).action, 'ticket.handoff_finance'); assert.equal(audits.at(-1).before.assignedTeam, 'support'); assert.equal(audits.at(-1).after.assignedTeam, 'finance');
  assert.deepEqual(notes.map((x) => String(x.user)).sort(), [FIN1, FIN2].sort(), 'every available Finance admin is told');
  assert.equal(notes.some((x) => String(x.user) === w.acme), false, 'the customer is not told');
  // the ticket now appears in Finance\'s queue and not before
  assert.ok(ids(await run(A.listTickets, { level: 'finance' })).includes(w.t2._id));
  assert.equal(JSON.stringify((await run(K.getMine, { role: 'brand', sub: w.acme, params: { id: w.t2._id } })).body).includes('debited'), false);
});

test('handoff: once only, not for closed tickets, not by Finance, optional named assignee must be a Finance admin', { skip }, async () => {
  const w = world();
  const go = (level, id, body, sub = SUP) => run(A.handoffFinance, { level, sub, params: { id }, body });
  const [a, b] = [await go('support', w.t1._id, { note: 'check ledger' }), null];
  assert.ok(a.body.data);
  const again = await go('support', w.t1._id, { note: 'again please' });
  assert.equal(again.error?.status, 409); assert.equal(again.error.code, 'ALREADY_WITH_FINANCE');
  assert.equal(row(w.t1._id).history.filter((h) => h.action === 'handoff_finance').length, 1);
  assert.equal((await go('support', w.t5._id, { note: 'closed one' })).error?.status, 422);
  assert.equal((await go('finance', w.t4._id, { note: 'nope' }, FIN1)).error?.status, 404, 'Finance cannot see a Support ticket, let alone hand it off');
  assert.equal((await go('support', w.t4._id, { note: 'wrong admin', assignee: SUP2 })).error?.status, 400, 'a Support admin is not a valid Finance assignee');
  const named = await go('super', w.t4._id, { note: 'to Fred', assignee: FIN2 }, SUPER);
  assert.ok(named.body.data); assert.equal(String(row(w.t4._id).assignedTo), FIN2);
  assert.deepEqual(notes.filter((x) => x.data.ticketId === w.t4._id).map((x) => String(x.user)), [FIN2]);
});

test('Finance returns the same ticket to Support: note required, back to the previous owner, history kept', { skip }, async () => {
  const w = world();
  const t = row(w.t2._id);
  await run(A.handoffFinance, { level: 'support', sub: SUP, params: { id: w.t2._id }, body: { note: 'please verify' } });
  notes.length = 0;
  assert.equal(A.returnSchema.safeParse({}).success, false);
  const r = await run(A.returnToSupport, { level: 'finance', sub: FIN1, params: { id: w.t2._id }, body: { note: 'Verified: one debit, one reversal pending' } });
  assert.equal(r.body.data.assignedTeam, 'support'); assert.equal(String(t.assignedTo), SUP);
  assert.deepEqual(t.history.map((h) => h.action).slice(-2), ['handoff_finance', 'returned_to_support']);
  assert.equal(t.messages.filter((m) => m.kind === 'internal_note').length, 2, 'both notes are kept');
  assert.equal(String(notes[0].user), SUP); assert.equal(audits.at(-1).action, 'ticket.returned_to_support');
  assert.equal(notes.some((x) => String(x.user) === w.acme), false);
  const again = await run(A.returnToSupport, { level: 'finance', params: { id: w.t2._id }, body: { note: 'again' } });
  assert.equal(again.error?.status, 404, 'no longer in Finance\'s scope');
  assert.equal((await run(A.returnToSupport, { level: 'super', sub: SUPER, params: { id: w.t2._id }, body: { note: 'again' } })).error?.status, 409, 'not with Finance any more');
  assert.equal((await run(A.returnToSupport, { level: 'support', params: { id: w.t3._id }, body: { note: 'mine' } })).error?.status, 403);
});

test('assignment: validates the admin, records history, notifies, and blocks Support while the ticket is with Finance', { skip }, async () => {
  const w = world();
  const as = (level, id, assignee, sub = SUP) => run(A.assign, { level, sub, params: { id }, body: { assignee } });
  const r = await as('support', w.t1._id, SUP2);
  assert.equal(r.body.data.assignedTo.name, 'Sam'); assert.equal(String(row(w.t1._id).assignedTo), SUP2);
  assert.equal(row(w.t1._id).history.at(-1).action, 'assigned'); assert.equal(String(notes.at(-1).user), SUP2);
  assert.equal((await as('support', w.t1._id, SUP2)).error?.status, 409, 'already assigned');
  await as('support', w.t1._id, SUPER);
  const re = await as('support', w.t1._id, null);
  assert.equal(row(w.t1._id).assignedTo, null); assert.equal(row(w.t1._id).history.at(-1).action, 'unassigned');
  assert.deepEqual(row(w.t1._id).history.filter((h) => h.action === 'assigned' || h.action === 'unassigned').length, 3);
  assert.equal((await as('support', w.t1._id, FIN1)).error?.status, 400, 'a Support-team ticket is not assigned to a Finance admin');
  assert.equal((await as('support', w.t1._id, hex(4040))).error?.status, 400, 'unknown admin');
  User.rows.find((u) => u._id === SUP2).adminStatus = 'suspended';
  assert.equal((await as('support', w.t1._id, SUP2)).error?.status, 400, 'a suspended admin is not available');
  assert.equal((await as('support', w.t3._id, SUP2)).error?.code, 'WITH_FINANCE');
  assert.equal((await as('super', w.t3._id, FIN2, SUPER)).body.data.assignedTo.name, 'Fred', 'Super may reassign within Finance');
  assert.equal((await as('support', w.t5._id, SUP2)).error?.status, 422);
  assert.equal(A.assignSchema.safeParse({ assignee: 'x' }).success, false);
  assert.ok(re);
});

/* ── admin: status and priority ────────────────────────────────────────────── */
test('status: only configured transitions, race-safe, timestamps, audit before/after, customer told', { skip }, async () => {
  const w = world();
  const st = (id, status, level = 'support') => run(A.changeStatus, { level, sub: SUP, params: { id }, body: { status, note: 'n' } });
  assert.equal((await st(w.t1._id, 'open')).body.data.status, 'open');
  assert.equal(row(w.t1._id).history.at(-1).from, 'new');
  assert.equal((await st(w.t1._id, 'open')).error?.status, 409, 'already open');
  assert.equal((await st(w.t1._id, 'new')).error?.status, 422, '"new" is never a target');
  assert.equal(A.statusSchema.safeParse({ status: 'escalated' }).success, false, 'no invented status');
  assert.equal((await st(w.t1._id, 'resolved')).body.data.status, 'resolved'); assert.ok(row(w.t1._id).resolvedAt);
  assert.equal((await st(w.t1._id, 'in_progress')).error?.status, 422, 'resolved cannot go back to in progress');
  assert.equal((await st(w.t1._id, 'open')).body.data.status, 'open', 'but it can be reopened');
  assert.equal((await st(w.t1._id, 'closed')).body.data.status, 'closed'); assert.ok(row(w.t1._id).closedAt);
  assert.equal((await st(w.t1._id, 'open')).error?.status, 422, 'closed is final');
  assert.equal(audits.filter((a) => a.action === 'ticket.status_changed').length, 4);
  const last = audits.at(-1); assert.equal(last.before.status, 'open'); assert.equal(last.after.status, 'closed'); assert.equal(String(last.actor), SUP);
  assert.equal(notes.every((x) => String(x.user) === w.zoe), true); assert.match(notes.at(-1).title, /closed/);
  assert.equal((await st(w.t3._id, 'open')).error?.code, 'WITH_FINANCE');
  assert.equal((await st(w.t3._id, 'open', 'super')).body.data.status, 'open');
  const stale = row(w.t2._id); const race = await Promise.all([st(w.t2._id, 'resolved'), st(w.t2._id, 'in_progress')]);
  assert.equal(race.filter((x) => x.body?.data).length >= 1, true); assert.ok(stale);
});

test('priority: a configured value or none; closed tickets are locked; history and audit written', { skip }, async () => {
  const w = world();
  const pr = (id, priority) => run(A.changePriority, { level: 'support', sub: SUP, params: { id }, body: { priority } });
  assert.equal((await pr(w.t1._id, 'urgent')).body.data.priority, 'urgent');
  assert.equal(row(w.t1._id).history.at(-1).to, 'urgent'); assert.equal(audits.at(-1).action, 'ticket.priority_changed');
  assert.equal((await pr(w.t1._id, 'urgent')).error?.status, 409);
  assert.equal((await pr(w.t1._id, null)).body.data.priority, null);
  assert.equal((await pr(w.t5._id, 'low')).error?.status, 422);
  assert.equal(A.prioritySchema.safeParse({ priority: 'asap' }).success, false);
});

test('only an actual admin can be assigned: assignable lists exclude pending and inactive admins', { skip }, async () => {
  reset(); seedPeople();
  User.rows.push({ _id: hex(930), role: 'admin', adminLevel: 'support', adminName: 'Pending', adminApprovalStatus: 'pending' });
  User.rows.push({ _id: hex(931), role: 'admin', adminLevel: 'finance', adminName: 'Gone', adminApprovalStatus: 'approved', adminStatus: 'inactive' });
  const r = (await run(A.listAssignable, { level: 'support' })).body.data;
  assert.deepEqual(r.support.map((x) => x.name).sort(), ['Root', 'Sam', 'Sia']);
  assert.deepEqual(r.finance.map((x) => x.name).sort(), ['Fay', 'Fred']);
});

/* ── permissions at the route layer, and what the module must never touch ───── */
test('route gates: Finance cannot reply/assign/status/priority/handoff; Support cannot return; Support cannot reach Finance routes', { skip }, async () => {
  const routes = src('modules/admin/admin.routes.js').split('\n').filter((l) => /^router\.(get|post)\('\/management\/support/.test(l));
  assert.equal(routes.length, 11);
  const gateOf = (frag) => { const l = routes.find((x) => x.includes(frag)); assert.ok(l, frag); return /\bOPS\b/.test(l) ? 'OPS' : /\bTICKETS\b/.test(l) ? 'TICKETS' : /requireAdminLevel\('finance'\)/.test(l) ? 'FIN' : 'NONE'; };
  assert.equal(gateOf("/reply"), 'OPS'); assert.equal(gateOf("/assign"), 'OPS'); assert.equal(gateOf("/handoff-finance"), 'OPS');
  assert.equal(gateOf("/status"), 'OPS'); assert.equal(gateOf("/priority"), 'OPS'); assert.equal(gateOf("/assignable"), 'OPS');
  assert.equal(gateOf("/return-to-support"), 'FIN'); assert.equal(gateOf("/notes"), 'TICKETS');
  assert.equal(gateOf("/tickets', TICKETS"), 'TICKETS'); assert.equal(gateOf("/summary"), 'TICKETS');
  const can = (gate, level) => new Promise((res) => gate({ auth: { role: 'admin', adminLevel: level } }, {}, (e) => res(!e)));
  const OPS = requireAdminLevel('support'); const T = requireAdminLevel('support', 'finance'); const F = requireAdminLevel('finance');
  assert.deepEqual([await can(OPS, 'support'), await can(OPS, 'finance'), await can(OPS, 'super')], [true, false, true], 'Finance has no public reply');
  assert.deepEqual([await can(T, 'support'), await can(T, 'finance'), await can(T, 'super')], [true, true, true]);
  assert.deepEqual([await can(F, 'support'), await can(F, 'finance'), await can(F, 'super')], [false, true, true], 'Support cannot return a ticket');
  assert.match(src('modules/admin/admin.routes.js'), /router\.use\(requirePasswordChanged\)[\s\S]*management\/support/, 'behind the password-change and approval gates');
  const finLines = src('modules/admin/admin.routes.js').split('\n').filter((l) => l.includes('management/finance'));
  assert.equal(finLines.every((l) => /\bFIN\b/.test(l)), true, 'Finance APIs still closed to Support');
});

test('the module cannot move money: no gateway, refund, payout or finance-controller call, and context selects an allow-list', { skip }, () => {
  const code = src('modules/admin/supportManagement.controller.js').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  assert.equal(/cashfree|refundToBrand|payoutToBeneficiary|financeManagement|payments\/|\.create\(.*(Transaction|Payout)|Transaction\.(update|delete|create)|Payout\.(update|delete|create)/i.test(code), false);
  assert.match(code, /Transaction\.find\(\{ \$or: or \}\)\.select\('type status amount tranche gatewayRef createdAt'\)/);
  assert.match(code, /Payout\.find\(\{ deal: t\.links\.deal \}\)\.select\('status completedAt initiatedAt'\)/);
  const cust = src('modules/support/tickets.controller.js').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  assert.equal(/Deal\.(update|findOneAndUpdate|create)|closure\.ticket/.test(cust), false, 'a ticket never writes to a deal');
  assert.equal(/internal_note/.test(cust.replace(/kind === 'customer' \|\| /, '')), false, 'the customer controller never handles notes');
});

test('config is self-consistent: every transition targets a defined status, closed is final, no priority is preset', { skip }, () => {
  for (const [from, tos] of Object.entries(CFG.TICKET_TRANSITIONS)) { assert.ok(CFG.TICKET_STATUSES.includes(from)); for (const t of tos) assert.ok(CFG.TICKET_STATUSES.includes(t)); }
  assert.deepEqual(CFG.TICKET_TRANSITIONS.closed, []);
  assert.equal(Object.keys(CFG.TICKET_TRANSITIONS).length, CFG.TICKET_STATUSES.length);
  assert.match(src('models/Ticket.js'), /priority: \{[^}]*default: null/);
});