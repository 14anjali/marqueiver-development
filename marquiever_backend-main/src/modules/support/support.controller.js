import { z } from 'zod';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { catchAsync, ApiError } from '../../utils/apiError.js';
import { ok } from '../../utils/respond.js';
import { sendEmail } from '../../services/email.service.js';

/**
 * "Still have a question?" — the contact enquiry from the public FAQ.
 *
 * One endpoint, one job: take a name, an email and a question from someone who
 * may not have an account, and put it in front of the support inbox using the
 * Resend integration that already delivers verification email. No new provider,
 * no second mail path.
 *
 * ── What this endpoint is, and what it is not ───────────────────────────────
 *
 * It is **not** a mailer. The recipient is `SUPPORT_EMAIL` from the
 * environment and nothing in the request can change it — not a field, not a
 * header, not a query parameter. A public endpoint that lets the caller choose
 * where an email goes, sent from a domain we have verified, is an open relay
 * with our reputation attached to it. The caller supplies the contents of one
 * message to one fixed address, and that is the whole of their influence.
 *
 * The enquiry is **not stored**. That is the trade this makes: no model, no
 * admin surface, no retention of an unauthenticated stranger's message — and,
 * in exchange, a Resend failure means the enquiry is gone. So a failure is
 * reported to the sender rather than swallowed, and the UI tells them to email
 * support directly. A silent 200 on a message that was never delivered is the
 * worst outcome available here: the person believes they have been heard.
 */

/**
 * `website` is a honeypot — a field the form renders hidden and no human fills.
 * It is accepted and ignored rather than rejected loudly, because a bot that
 * learns which field gave it away simply stops filling that one.
 */
export const contactSchema = z.object({
    name: z.string().trim().min(2, 'Please tell us your name').max(80),
    email: z.string().trim().toLowerCase().email('That email address does not look right').max(254),
    /*
      Ten characters is the floor at which a question is a question. Two
      thousand is the ceiling at which it belongs in an attachment; the limit is
      enforced here and mirrored in the field's counter so the sender sees it
      coming rather than being refused after writing.
    */
    message: z.string().trim().min(10, 'Please add a little more detail').max(2000),
    website: z.string().max(200).optional(),
});

/** Anything a person typed is untrusted markup by the time it reaches an inbox. */
const escapeHtml = (s) => String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

/**
 * A subject line is a header, and a newline inside one is header injection.
 * The name goes in the subject, so it is stripped of anything that could end
 * the line, and clipped — an inbox truncates a long subject anyway.
 */
const headerSafe = (s) => String(s).replace(/[\r\n]+/g, ' ').trim().slice(0, 60);

export const submitContact = catchAsync(async (req, res) => {
    const { name, email, message, website } = req.body;

    /*
      A filled honeypot is a bot. It gets the same answer a person gets and no
      email is sent — telling it apart from a success is exactly what it would
      need in order to get past this next time.
    */
    if (website) {
        logger.warn(`Contact form honeypot tripped from ${req.ip}`);
        return ok(res, { received: true });
    }

    const html = `
        <h2 style="font-family:system-ui,sans-serif;color:#1B1130;margin:0 0 16px">
          New enquiry from the Marqueiver FAQ
        </h2>
        <table style="font-family:system-ui,sans-serif;font-size:14px;color:#1B1130;border-collapse:collapse">
          <tr><td style="padding:4px 16px 4px 0;color:#6B7280">Name</td><td>${escapeHtml(name)}</td></tr>
          <tr><td style="padding:4px 16px 4px 0;color:#6B7280">Email</td><td>${escapeHtml(email)}</td></tr>
        </table>
        <p style="font-family:system-ui,sans-serif;font-size:14px;color:#1B1130;
                  white-space:pre-wrap;line-height:1.6;margin:20px 0 0">${escapeHtml(message)}</p>
    `;

    try {
        await sendEmail(
            env.supportEmail,
            `Marqueiver enquiry from ${headerSafe(name)}`,
            html,
            // So support can press Reply. The message is still sent from our own
            // verified sender — see the note in email.service.js.
            { replyTo: email },
        );
    } catch (err) {
        /*
          The provider's own explanation is already logged by the email service.
          What the sender is told is that it did not go through, with the
          address to use instead — because nothing here kept a copy.
        */
        logger.error(`Contact enquiry from ${email} was not delivered: ${err?.code ?? err?.message}`);
        throw new ApiError(502, 'CONTACT_DELIVERY_FAILED',
            `We could not send your message right now. Please email ${env.supportEmail} directly.`);
    }

    logger.info(`✉️  Contact enquiry from ${email} forwarded to support`);
    return ok(res, { received: true });
});