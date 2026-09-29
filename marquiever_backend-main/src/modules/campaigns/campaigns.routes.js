import { Router } from 'express';
import { authenticate } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import * as c from './campaigns.controller.js';

const router = Router();
router.use(authenticate);

router.post('/', validate(c.createCampaignSchema), c.createCampaign);
router.get('/', c.listCampaigns);
// Must be declared before '/:id' or "applied" is captured as an id.
router.get('/applied', c.listMyApplications);
router.get('/:id', c.getCampaign);
// What is still missing before this campaign can be published. Owner-only, and
// declared before the PATCH so the wizard's review step has one source of truth.
router.get('/:id/readiness', c.getPublishReadiness);
/** The other end of the same question: can this campaign close yet? */
router.get('/:id/closure', c.getClosureReadiness);
router.patch('/:id', validate(c.updateCampaignSchema), c.updateCampaign);
// Draft → live. Distinct from PATCH so that the wizard's autosave cannot
// publish a campaign as a side effect of typing, and so the readiness gate has
// exactly one place to stand.
router.post('/:id/submit', c.publishCampaign);
// The application itself is validated here; the checks that need the campaign
// (required questions, choice options, whether a price may be proposed) run in
// the handler, which is the only place that holds it.
router.post('/:id/apply', validate(c.applicationSchema), c.applyToCampaign);
router.post('/:id/withdraw', validate(c.withdrawApplicationSchema), c.withdrawApplication);
router.get('/:id/applicants', c.listApplicants);
router.patch('/:id/applicants/:creatorId', validate(c.decideApplicantSchema), c.decideApplicant);

export default router;