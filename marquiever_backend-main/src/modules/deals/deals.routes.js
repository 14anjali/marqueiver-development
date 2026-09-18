import { Router } from 'express';
import { authenticate, requireRole } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import * as c from './deals.controller.js';
import { requireCompliance } from '../../middleware/policyGate.js';
const router = Router();
router.use(authenticate);
/**
 * Policy 1.3, 13.1, 1.14 — starting or progressing a Collaboration requires an
 * 18+ declaration, verified mobile and email, and acceptance of the current
 * policies. Reads stay open so a blocked user can see why.
 */
router.post('/', requireRole('brand'), requireCompliance, validate(c.createDealSchema), c.createDeal);
router.get('/', c.listMyDeals);
router.get('/:id', c.getDeal);
router.post('/:id/payment-session', requireRole('brand'), requireCompliance, c.startPaymentSession);
// Client-reported checkout open. Verifies nothing; the webhook does that.
router.post('/:id/payment-initiated', requireRole('brand'), c.paymentInitiated);
// The payment record, readable by both parties.
router.get('/:id/payments', c.listDealPayments);
router.post('/:id/transition', requireCompliance, validate(c.transitionSchema), c.transition);
router.post('/:id/submit', requireRole('creator'), validate(c.submitWorkSchema), c.submitWork);
// Policy 15 — disclosure must be confirmed before submission is permitted.
router.post('/:id/disclosure', requireRole('creator'), validate(c.confirmDisclosureSchema), c.confirmDisclosure);
// Policy 28 — the consequence must be shown before the user confirms.
router.get('/:id/cancellation-preview', c.previewCancellation);
router.post('/:id/cancel', validate(c.cancelDealSchema), c.cancelDeal);
// Policy 5.4 — revision requests, capped at the agreed rounds.
router.post('/:id/request-revision', requireRole('brand'), c.requestRevision);
// The agreed deliverables and everything submitted against each — both parties.
router.get('/:id/deliverables', c.listDeliverables);
// The brand's decision on one submission. Nothing else writes `approved`.
router.post('/:id/submissions/:submissionId/review', requireRole('brand'),
    validate(c.reviewSubmissionSchema), c.reviewSubmission);

/* Policy 5.5 option B — a fourth revision is paid scope, not free work.
 * Propose (brand) → respond (creator) → pay (brand) → rounds exist. */
router.post('/:id/additional-terms', requireRole('brand'), requireCompliance, validate(c.proposeAdditionalTermsSchema), c.proposeAdditionalTerms);
router.post('/:id/additional-terms/respond', requireRole('creator'), validate(c.respondAdditionalTermsSchema), c.respondToAdditionalTerms);
router.post('/:id/additional-terms/payment-session', requireRole('brand'), requireCompliance, c.startAdditionalTermsPayment);

// Negotiation (scope §11, §12) — both parties, state checked in the service.
// The proposal history is a read: it opens no thread and changes nothing.
router.get('/:id/negotiation', c.getNegotiation);
router.post('/:id/offers', validate(c.offerSchema), c.createOffer);
router.post('/:id/offers/:offerId/accept', c.acceptOfferHandler);
router.post('/:id/offers/:offerId/reject', validate(c.rejectOfferSchema), c.rejectOfferHandler);
// Offers cannot be withdrawn (§4) — the endpoint was removed deliberately.
router.post('/:id/confirm-terms', c.confirmTermsHandler);
router.post('/:id/reject', validate(c.rejectDealSchema), c.rejectDealHandler);

/* ── Change Requests — the only way locked terms may change ────────────────
 * Reads are open to both parties; proposing and answering require compliance,
 * like every other act that binds someone (Policy 1.3, 13.1, 1.14).
 */
router.get('/:id/terms-history', c.getTermsHistory);
router.post('/:id/change-requests', requireCompliance, validate(c.changeRequestSchema), c.proposeChangeRequest);
router.post('/:id/change-requests/:requestId/respond', requireCompliance, validate(c.respondChangeRequestSchema), c.respondChangeRequest);
router.post('/:id/change-requests/:requestId/withdraw', c.withdrawChangeRequest);
// The additional fee for an accepted change — brand-only, its own order.
router.post('/:id/change-requests/:requestId/payment-session',
    requireRole('brand'), requireCompliance, c.startChangeRequestPayment);

/* ── Collaboration timeline ────────────────────────────────────────────────
 * The read is open to both parties and to admin. Reporting a delay is the
 * creator's; answering one is the brand's, or an admin's when it was disputed.
 *
 * There is deliberately no route here that sets a deadline. After the
 * collaboration starts the date moves only through an accepted change request —
 * the routes for that are directly above, and `timeline.service.js` holds the
 * guard that makes them the only way.
 */
router.get('/:id/timeline', c.getTimeline);
router.post('/:id/delays', requireRole('creator'), requireCompliance, validate(c.delayClaimSchema), c.reportDelay);
router.post('/:id/delays/:claimId/respond', requireCompliance, validate(c.reviewDelaySchema), c.respondToDelay);

/* ── Completion payment and creator payout ─────────────────────────────────
 * The read is open to both parties. Paying the balance is the brand's; the
 * payout retry is open to both, because it is the creator's money and a brand
 * watching a collaboration hang on a failed transfer has cause to nudge it.
 *
 * There is no route that marks a payment verified or a payout paid. Both are
 * the provider's word, arriving on the signature-verified webhook.
 */
router.get('/:id/completion', c.getCompletion);
router.post('/:id/balance-payment-session',
    requireRole('brand'), requireCompliance, c.startBalancePayment);
router.post('/:id/payout/retry', requireCompliance, c.retryPayout);


/* ── Disputes and evidence ──────────────────────────────────────────────────
 *
 * Raising one is not behind `requireCompliance`. Every other write on a
 * collaboration is, and should be — but a party whose account is mid-review is
 * exactly the party most likely to need to report something, and a compliance
 * gate on the complaint channel is a way for a problem to go unreported.
 */
router.get('/:id/disputes', c.getDisputes);
router.post('/:id/disputes', validate(c.raiseDisputeSchema), c.openDispute);
router.get('/:id/evidence', c.getEvidence);

/** The recorded history of this collaboration. */
router.get('/:id/activity', c.getActivity);

export default router;