import { Router } from 'express';
import { authenticate, requireRole, requireAdminLevel, requireApprovedAdmin } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import * as c from './admin.controller.js';
import * as a from './adminAuth.controller.js';
import { adminActive, requirePasswordChanged } from '../../middleware/adminGate.js';
import * as um from './userManagement.controller.js';
import * as t from './adminTeam.controller.js';
import * as d from './dashboard.controller.js';
import * as cm from './creatorManagement.controller.js';
import * as bm from './brandManagement.controller.js';
import * as vr from './verificationReview.controller.js';
import * as cam from './campaignManagement.controller.js';
import * as col from './collaboration.controller.js';
import * as fin from './financeManagement.controller.js';
import * as sup from './supportManagement.controller.js';
import * as dsp from './disputeManagement.controller.js';
import rateLimit from 'express-rate-limit';
const router = Router();
// Bootstrap is intentionally public but self-locking (only works when no admin exists).
router.post('/bootstrap', c.bootstrapAdmin);
router.use(authenticate, requireRole('admin'), requireApprovedAdmin, adminActive);

/* Reachable while a temporary password is still in force — and nothing else is. */
const changePasswordLimiter = rateLimit({ windowMs: 60_000, max: 10, standardHeaders: true, legacyHeaders: false,
    keyGenerator: (req) => req.auth?.sub ?? req.ip });
router.get('/session', a.adminSession);
router.post('/change-password', changePasswordLimiter, validate(a.changePasswordSchema), a.adminChangePassword);

router.use(requirePasswordChanged);

/* ── Permission matrix (Admin requirements §3, §7) ───────────────────────────
 * Enforced here on the backend; hiding a menu item is not security. Super
 * passes every gate. Support: operations, no money. Finance: money, plus the
 * read-only records it needs.
 */
const OPS = requireAdminLevel('support');
const MONEY_READ = requireAdminLevel('support', 'finance');
/* Dashboard (Module 03): open to every admin level; the response is built for the caller's level. */
router.get('/dashboard', d.getDashboard);
router.get('/overview', c.overview);
router.get('/analytics', c.analytics);
router.get('/wallets', requireAdminLevel('finance'), c.walletsOverview);
router.get('/verifications', OPS, c.listVerificationQueue);
router.post('/verifications/:id', OPS, validate(c.decideVerificationSchema), c.decideVerification);
router.get('/users', MONEY_READ, c.listUsers);
router.get('/deals', MONEY_READ, c.listDeals);
router.post('/deals/:id/resolve', requireAdminLevel('finance'), validate(c.resolveDealSchema), c.resolveDeal);
router.post('/users/:id/suspend', requireAdminLevel('support', 'finance'), validate(c.suspendSchema), c.suspendUser);
router.get('/reviews', OPS, c.listReviews);
router.post('/reviews/:id/moderate', requireAdminLevel('support'), c.moderateReview);
router.post('/team/invite', requireAdminLevel(), validate(c.inviteAdminSchema), c.inviteAdmin);
router.get('/team/pending', requireAdminLevel(), c.listPendingAdmins);
router.post('/team/pending/:id/decide', requireAdminLevel(), validate(c.decideAdminApprovalSchema), c.decideAdminApproval);
// The legacy campaign approval queue. Brands publish their own campaigns, so
// nothing new arrives here; these clear the backlog that predates that change.
router.get('/campaigns', OPS, c.listCampaignReviewQueue);
router.post('/campaigns/:id/decide', requireAdminLevel('support'), validate(c.decideCampaignSchema), c.decideCampaign);
/* ── Disputes ─────────────────────────────────────────────────────────────
 *
 * Reading the queue is open to any admin; moving a case and deciding it are
 * support and finance respectively — a determination moves escrow.
 */
router.get('/disputes', MONEY_READ, c.listDisputes);
router.get('/disputes/:id', MONEY_READ, c.getDispute);
router.post('/disputes/:id/advance', requireAdminLevel('support'), validate(c.advanceDisputeSchema), c.advanceDisputeStage);
router.post('/disputes/:id/decide', requireAdminLevel('finance'), validate(c.resolveDisputeSchema), c.decideDispute);

/** Messages flagged for trying to take a collaboration off Marqueiver. */
router.get('/flagged-messages', OPS, c.listFlaggedMessages);

/* ── Admin Management (Module 02) ────────────────────────────────────────────
 * Super Admin only: `requireAdminLevel()` with no levels admits super and nobody else.
 * The "my role requests" routes are for Support and Finance and only ever act on
 * the caller's own records (the id comes from the verified token).
 */
const SUPER = requireAdminLevel();
const createLimiter = rateLimit({ windowMs: 60_000, max: 10, standardHeaders: true, legacyHeaders: false,
    keyGenerator: (req) => req.auth?.sub ?? req.ip });
router.get('/management/admins', SUPER, t.listAdmins);
router.post('/management/admins/start', SUPER, createLimiter, validate(t.startCreateSchema), t.startCreateAdmin);
router.post('/management/admins/confirm', SUPER, createLimiter, validate(t.confirmCreateSchema), t.confirmCreateAdmin);
router.get('/management/admins/:id', SUPER, t.getAdmin);
router.patch('/management/admins/:id', SUPER, validate(t.updateAdminSchema), t.updateAdmin);
router.post('/management/admins/:id/status', SUPER, validate(t.setStatusSchema), t.setAdminStatus);
router.post('/management/admins/:id/reset-credentials', SUPER, createLimiter, t.resetAdminCredentials);
router.get('/management/role-requests', SUPER, t.listRoleRequests);
router.post('/management/role-requests/:id/decide', SUPER, validate(t.decideRoleRequestSchema), t.decideRoleRequest);
const NON_SUPER = requireAdminLevel('support', 'finance');
router.get('/me/role-requests', NON_SUPER, t.myRoleRequests);
router.post('/me/role-requests', NON_SUPER, validate(t.roleRequestSchema), t.submitRoleRequest);
router.post('/me/role-requests/:id/cancel', NON_SUPER, t.cancelMyRoleRequest);

/* ── User Management (Module 04) ─────────────────────────────────────────────
 * Read: Support and Finance (Finance gets a reduced view; see the controller).
 * Status changes: Support only, plus Super who passes every gate. Finance is read-only.
 */
router.get('/management/users', MONEY_READ, um.listUsers);
router.get('/management/users/:id', MONEY_READ, um.getUser);
router.post('/management/users/:id/status', requireAdminLevel('support'), validate(um.setStatusSchema), um.setUserStatus);

/* ── Creator Management (Module 05) ──────────────────────────────────────────
 * Read: Support and Finance (Finance gets a reduced view). Status changes reuse the
 * Module 04 route above; there is no second write path.
 */
router.get('/management/creators', MONEY_READ, cm.listCreators);
router.get('/management/creators/:id', MONEY_READ, cm.getCreator);

/* ── Brand Management (Module 06) ────────────────────────────────────────────
 * Read: Support and Finance (Finance gets a reduced view). Status changes reuse the
 * Module 04 route above; there is no second write path.
 */
router.get('/management/brands', MONEY_READ, bm.listBrands);
router.get('/management/brands/:id', MONEY_READ, bm.getBrand);

/* ── Verification & Approval (Module 07) ─────────────────────────────────────
 * Support and Super only (approved matrix: Finance has no verification access). The legacy
 * `/verifications` queue above is kept untouched; this is the reviewed, atomic path.
 */
router.get('/management/verifications/summary', OPS, vr.getSummary);
router.get('/management/verifications', OPS, vr.listVerifications);
router.get('/management/verifications/:id', OPS, vr.getVerification);
router.get('/management/verifications/:id/documents/:index', OPS, vr.getDocument);
router.post('/management/verifications/:id/decision', OPS, validate(vr.decisionSchema), vr.decideVerification);

/* ── Campaign Management (Module 08) ─────────────────────────────────────────
 * Read-only, Support and Super (approved matrix: Finance has no campaign access; Support receives no money).
 * The one admin action, deciding a legacy `pending_review` campaign, stays on `/campaigns/:id/decide` above.
 */
router.get('/management/campaigns/summary', OPS, cam.getSummary);
router.get('/management/campaigns', OPS, cam.listCampaigns);
router.get('/management/campaigns/:id', OPS, cam.getCampaign);

/* ── Applications & Collaboration (Module 09) ────────────────────────────────
 * Read-only. Applications: Support and Super. Collaborations: Support, Finance and Super (money is removed for Support
 * inside the handler). No write route exists: accepting, reviewing, amending and cancelling stay with the brand and creator,
 * and the one admin deal action (`POST /deals/:id/resolve`) stays Finance's, above.
 */
router.get('/management/collaboration-summary', MONEY_READ, col.getSummary);
router.get('/management/applications', OPS, col.listApplications);
router.get('/management/applications/:id', OPS, col.getApplication);
router.get('/management/collaborations', MONEY_READ, col.listCollaborations);
router.get('/management/collaborations/:id', MONEY_READ, col.getCollaboration);

/* ── Finance & Payments (Module 10) ───────────────────────────────────────────
 * Finance and Super only: Support has no route here. Read-only, because the platform has no admin-initiated
 * refund or payout to expose. Gateway payloads are never returned and payout destinations are masked.
 */
const FIN = requireAdminLevel('finance');
router.get('/management/finance/overview', FIN, fin.getOverview);
router.get('/management/finance/revenue', FIN, fin.getRevenue);
router.get('/management/finance/transactions', FIN, fin.listTransactions);
router.get('/management/finance/transactions/:id', FIN, fin.getTransaction);
router.get('/management/finance/payouts', FIN, fin.listPayouts);
router.get('/management/finance/payouts/:id', FIN, fin.getPayout);

router.get('/audit', c.auditLog);
router.get('/export/:kind', requireAdminLevel('finance'), c.exportData);
/* ── Support & Ticket Management (Module 11) ─────────────────────────────────
 * Support and Finance both enter; what each may see and do is decided inside the
 * controller (Finance: only tickets currently with Finance, notes and return only).
 * Public replies, status, priority and assignment are Support/Super routes outright.
 */
const TICKETS = requireAdminLevel('support', 'finance');
router.get('/management/support/summary', TICKETS, sup.getSummary);
router.get('/management/support/tickets', TICKETS, sup.listTickets);
router.get('/management/support/assignable', OPS, sup.listAssignable);
router.get('/management/support/tickets/:id', TICKETS, sup.getTicket);
router.post('/management/support/tickets/:id/reply', OPS, validate(sup.replySchema), sup.reply);
router.post('/management/support/tickets/:id/notes', TICKETS, validate(sup.noteSchema), sup.addNote);
router.post('/management/support/tickets/:id/assign', OPS, validate(sup.assignSchema), sup.assign);
router.post('/management/support/tickets/:id/handoff-finance', OPS, validate(sup.handoffSchema), sup.handoffFinance);
router.post('/management/support/tickets/:id/return-to-support', requireAdminLevel('finance'), validate(sup.returnSchema), sup.returnToSupport);
router.post('/management/support/tickets/:id/status', OPS, validate(sup.statusSchema), sup.changeStatus);
router.post('/management/support/tickets/:id/priority', OPS, validate(sup.prioritySchema), sup.changePriority);

/* ── Disputes management (Module 12) ─────────────────────────────────────────
 * Support and Finance both enter; the controller scopes Finance to disputes currently
 * with Finance. Stage moves, assignment and referral are Support/Super routes outright.
 * Recording a determination (escrow) stays on the existing POST /disputes/:id/decide. */
const DISPUTES = requireAdminLevel('support', 'finance');
router.get('/management/disputes/summary', DISPUTES, dsp.getSummary);
router.get('/management/disputes/assignable', OPS, dsp.listAssignable);
router.get('/management/disputes', DISPUTES, dsp.listDisputes);
router.get('/management/disputes/:id', DISPUTES, dsp.getDispute);
router.post('/management/disputes/:id/notes', DISPUTES, validate(dsp.noteSchema), dsp.addNote);
router.post('/management/disputes/:id/assign', OPS, validate(dsp.assignSchema), dsp.assign);
router.post('/management/disputes/:id/refer-finance', OPS, validate(dsp.referSchema), dsp.referToFinance);
router.post('/management/disputes/:id/return-to-support', requireAdminLevel('finance'), validate(dsp.returnSchema), dsp.returnToSupport);
router.post('/management/disputes/:id/advance', OPS, validate(dsp.advanceSchema), dsp.advance);

export default router;