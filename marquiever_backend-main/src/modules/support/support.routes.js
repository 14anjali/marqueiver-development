import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { validate } from '../../middleware/validate.js';
import * as c from './support.controller.js';

const router = Router();

/**
 * Public contact enquiry from the FAQ page.
 *
 * Unauthenticated because the people most likely to have a question are the
 * ones who have not signed up yet — an enquiry form behind a login answers
 * nobody's first question.
 *
 * That makes the rate limit part of the feature rather than hardening added
 * afterwards. This endpoint causes an email to be sent from a domain we have
 * verified, so an unlimited version is a way to flood the support inbox and to
 * spend our sending reputation. Five an hour per address is generous for a
 * person — nobody writes to support six times in an hour — and useless to
 * anything automated. The global `/api` limiter in app.js is 300/minute, which
 * is the wrong order of magnitude for this one route.
 */
const contactLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    max: 5,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        ok: false,
        error: {
            code: 'CONTACT_RATE_LIMITED',
            message: 'You have sent a few messages already. Please give us a little time to reply.',
        },
    },
});

router.post('/contact', contactLimiter, validate(c.contactSchema), c.submitContact);

export default router;