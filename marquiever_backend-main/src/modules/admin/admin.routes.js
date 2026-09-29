import { Router } from 'express';
import { authenticate, requireRole, requireAdminLevel, requireApprovedAdmin } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import * as c from './admin.controller.js';
const router = Router();
// Bootstrap is intentionally public but self-locking (only works when no admin exists).
router.post('/bootstrap', c.bootstrapAdmin);
router.use(authenticate, requireRole('admin'), requireApprovedAdmin);
router.get('/overview', c.overview);
router.get('/analytics', c.analytics);
router.get('/wallets', requireAdminLevel('finance'), c.walletsOverview);
router.get('/verifications', c.listVerificationQueue);
router.post('/verifications/:id', validate(c.decideVerificationSchema), c.decideVerification);
router.get('/users', c.listUsers);
router.get('/deals', c.listDeals);
router.post('/deals/:id/resolve', requireAdminLevel('finance'), validate(c.resolveDealSchema), c.resolveDeal);
router.post('/users/:id/suspend', requireAdminLevel('support', 'finance'), validate(c.suspendSchema), c.suspendUser);
router.get('/reviews', c.listReviews);
router.post('/reviews/:id/moderate', requireAdminLevel('support'), c.moderateReview);
router.post('/team/invite', requireAdminLevel(), validate(c.inviteAdminSchema), c.inviteAdmin);
router.get('/team/pending', requireAdminLevel(), c.listPendingAdmins);
router.post('/team/pending/:id/decide', requireAdminLevel(), validate(c.decideAdminApprovalSchema), c.decideAdminApproval);
// The legacy campaign approval queue. Brands publish their own campaigns, so
// nothing new arrives here; these clear the backlog that predates that change.
router.get('/campaigns', c.listCampaignReviewQueue);
router.post('/campaigns/:id/decide', requireAdminLevel('support'), validate(c.decideCampaignSchema), c.decideCampaign);
/* ── Disputes ─────────────────────────────────────────────────────────────
 *
 * Reading the queue is open to any admin; moving a case and deciding it are
 * support and finance respectively — a determination moves escrow.
 */
router.get('/disputes', c.listDisputes);
router.get('/disputes/:id', c.getDispute);
router.post('/disputes/:id/advance', requireAdminLevel('support'), validate(c.advanceDisputeSchema), c.advanceDisputeStage);
router.post('/disputes/:id/decide', requireAdminLevel('finance'), validate(c.resolveDisputeSchema), c.decideDispute);

/** Messages flagged for trying to take a collaboration off Marqueiver. */
router.get('/flagged-messages', c.listFlaggedMessages);

router.get('/audit', c.auditLog);
router.get('/export/:kind', requireAdminLevel('finance'), c.exportData);
export default router;