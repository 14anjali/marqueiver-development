import { Router } from 'express';
import { authenticate } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import * as c from './reviews.controller.js';
const router = Router();
router.use(authenticate);
router.post('/deal/:dealId', validate(c.createReviewSchema), c.createReview);
/** What this party may do about reviewing this collaboration, and what exists. */
router.get('/deal/:dealId', c.getDealReviews);
router.get('/user/:userId', c.listForUser);
export default router;