import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { authenticate, requireRole } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import * as c from './tickets.controller.js';

const router = Router();
const createLimiter = rateLimit({
    windowMs: 60 * 60 * 1000, max: 10, standardHeaders: true, legacyHeaders: false,
    keyGenerator: (req) => req.auth?.sub ?? req.ip,
    message: { ok: false, error: { code: 'TICKET_RATE_LIMITED', message: 'You have raised several tickets already. Please give us a little time to reply.' } },
});
const replyLimiter = rateLimit({
    windowMs: 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false,
    keyGenerator: (req) => req.auth?.sub ?? req.ip,
});

/** Customers only. An admin has their own surface under /api/admin. */
router.use(authenticate, requireRole('creator', 'brand'));
router.post('/', createLimiter, validate(c.createSchema), c.createTicket);
router.get('/', c.listMine);
router.get('/:id', c.getMine);
router.post('/:id/reply', replyLimiter, validate(c.replySchema), c.replyMine);

export default router;