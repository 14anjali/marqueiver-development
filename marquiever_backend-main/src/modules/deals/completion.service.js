import { Types } from 'mongoose';
import {
    Campaign, CreatorProfile, Deal, Payout, Transaction, Wallet,
} from '../../models/index.js';
import { ApiError } from '../../utils/apiError.js';
import * as cashfree from '../../services/cashfree.service.js';
import { notify } from '../notifications/notifications.service.js';
import { settleRelease, transitionDeal } from './deals.service.js';
import { allDeliverablesApproved, outstandingDeliverables } from './deliverables.service.js';
import { assertNoPaymentHold } from './disputeHold.js';
import { recordAsync } from '../activity/activity.service.js';

/**
 * Completion: the remaining payment, and getting the creator actually paid.
 *
 * ── What this closes ────────────────────────────────────────────────────────
 *
 * A Marqueiver collaboration is funded 50% up front and 50% on completion. The
 * advance half has been charged for real since the escrow work; the balance was
 * modelled but never collected, and `release_escrow` refused to pay out against
 * a half-funded escrow. That refusal was correct and it was also a dead end: a
 * 50/50 collaboration could be delivered, approved, and then not finish. This
 * file is the other half.
 *
 * ── The order of events, and why it is this order ───────────────────────────
 *
 *   brand approves every deliverable
 *     → the balance becomes payable          (nothing is owed before approval)
 *     → brand pays                            → Cashfree
 *     → signature-verified webhook            → the balance tranche is funded
 *     → escrow is settled                     → commission, wallet, payout row
 *     → the transfer to the creator's bank is initiated
 *     → the provider confirms it              → the deal completes
 *
 * Two things about that order are deliberate.
 *
 * **The balance is not payable before approval.** Charging it earlier would make
 * the second half an advance too, and the whole point of holding it is that the
 * brand pays it having seen the work.
 *
 * **The collaboration completes when the money reaches the creator's bank, not
 * when it leaves escrow.** Those are different moments — a transfer can sit in
 * `processing` for a day, or fail — and a deal marked Completed while the
 * creator has nothing in their account is the single most damaging lie this
 * system could tell. So `completed` is set by the payout confirmation, and only
 * by it.
 *
 * ── The wallet is still the ledger ──────────────────────────────────────────
 *
 * Release credits the creator's wallet, as it always has; the payout then debits
 * it and sends the money on. That keeps one ledger rather than two money paths:
 * a cancellation or a dispute split still lands in the wallet for the creator to
 * withdraw when they choose, and a completion simply withdraws automatically. A
 * failed transfer credits the wallet back, so the money is never in limbo — it
 * is either in the bank or on the balance the creator can see.
 */

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/** Payment states, as the brief names them. They are the Transaction's own. */
export const PAYMENT_STATES = ['pending', 'initiated', 'processing', 'verified', 'failed'];

/** Payout states. `paid` means the provider confirmed the transfer. */
export const PAYOUT_STATES = ['pending', 'processing', 'paid', 'failed'];

/* ════════════════════════════ what is owed, and to whom ═══════════════════ */

/**
 * The completion summary: total, what the advance covered, what is left.
 *
 * Read from the schedule frozen at acceptance rather than recomputed. The rate
 * and the split both snapshot at acceptance (Policy 14.7/14.8), so recomputing
 * here would eventually disagree with what the two parties actually agreed —
 * the same drift the commission snapshot exists to prevent.
 */
export function completionSummary(deal) {
    const sched = deal.escrow?.schedule ?? {};
    const total = round2(deal.escrow?.amount ?? deal.terms?.amount ?? 0);

    const advance = round2(sched.advance?.amount ?? 0);
    const balance = round2(sched.balance?.amount ?? 0);

    // A deal agreed before the split has no tranches: its single payment was the
    // whole value, and there is no remaining half to ask for.
    const split = balance > 0;

    const approved = allDeliverablesApproved(deal);
    const payable = split && approved && !sched.balance?.funded;

    return {
        total,
        advance: {
            amount: split ? advance : total,
            paid: Boolean(sched.advance?.funded ?? deal.escrow?.funded),
            paidAt: sched.advance?.fundedAt ?? deal.escrow?.fundedAt ?? null,
            pct: sched.advancePct ?? 50,
        },
        balance: {
            amount: balance,
            paid: Boolean(sched.balance?.funded),
            paidAt: sched.balance?.fundedAt ?? null,
            pct: split ? round2(100 - (sched.advancePct ?? 50)) : 0,
            /** Payable only once every agreed deliverable carries an approval. */
            payable,
            blockedBy: split && !approved ? outstandingDeliverables(deal) : [],
        },
        split,
        creator: {
            /** Both sides of the figure, frozen at acceptance. */
            net: round2(sched.creatorNet ?? deal.commission?.creatorNet ?? 0),
            commission: round2(sched.commission ?? deal.commission?.amount ?? 0),
            commissionPct: sched.commissionPct ?? deal.commission?.ratePct ?? null,
        },
        releasedAt: deal.escrow?.releasedAt ?? null,
    };
}

/* ═════════════════════════════ the balance payment ════════════════════════ */

/**
 * Raise the Cashfree order for the remaining half.
 *
 * Mirrors `createPaymentSession` for the advance rather than inventing a second
 * mechanism — same idempotency shape, same attempt counter for retries, same
 * rule that the deal is not marked anything here. Only the signature-verified
 * webhook moves money's state.
 */
export async function createBalancePaymentSession(dealId, actorId) {
    const deal = await Deal.findById(dealId);
    if (!deal) throw ApiError.notFound('Collaboration not found');
    if (String(deal.brand) !== String(actorId))
        throw ApiError.forbidden('Only the brand on this collaboration can pay');

    /*
      An open dispute holds the balance.

      Before the approval checks, deliberately: "approve the deliverables first"
      would be the wrong sentence to show a brand who is disputing those very
      deliverables.
    */
    await assertNoPaymentHold(String(deal._id), { what: 'The remaining payment' });

    const summary = completionSummary(deal);

    if (!summary.split)
        throw ApiError.unprocessable('This collaboration was funded in a single payment — there is no balance to pay');
    if (summary.balance.paid)
        throw ApiError.unprocessable('The remaining payment has already been made');

    /*
      Approval first, and the refusal names what is missing.

      The balance is the payment for work the brand has seen. Allowing it before
      approval would turn it into a second advance and remove the only leverage
      the schedule gives the brand.
    */
    if (!summary.balance.payable) {
        const left = summary.balance.blockedBy;
        throw ApiError.unprocessable(
            left.length
                ? `Approve the deliverables first — ${left.join(', ')} ${left.length === 1 ? 'is' : 'are'} not approved yet.`
                : 'Approve the submitted work before making the final payment.',
        );
    }

    const amount = summary.balance.amount;
    const idempotencyKey = `balance_${deal.id}`;

    /*
      A still-open session from a page refresh is handed back as-is. `initiated`
      counts as open: the brand opened checkout and came back, and a second live
      order against the same collaboration is how a brand pays twice.

      A `failed` row is never reused and never deleted — it is the record of the
      attempt, and a retry supersedes it with a fresh order below.
    */
    const existing = await Transaction.findOne({
        idempotencyKey,
        status: { $in: ['pending', 'initiated'] },
    });
    if (existing && existing.meta?.paymentSessionId
        && existing.amount === amount
        && Date.now() - existing.createdAt.getTime() < 15 * 60 * 1000) {
        return {
            paymentSessionId: existing.meta.paymentSessionId,
            orderRef: existing.gatewayRef,
            gateway: existing.gateway,
            amount: existing.amount,
            status: existing.status,
        };
    }
    if (existing) await Transaction.deleteOne({ _id: existing._id });

    // Its own attempt series, so a retried balance never collides with the
    // advance's order ids at the gateway.
    const attempt = await Transaction.countDocuments({
        deal: deal._id, type: 'escrow_fund', tranche: 'balance',
    });
    const orderKey = `${deal.id}_b${attempt + 1}`;

    const order = await cashfree.createEscrowOrder(orderKey, amount);
    const txn = new Transaction({
        deal: deal._id,
        fromUser: deal.brand,
        type: 'escrow_fund',
        tranche: 'balance',
        amount,
        gateway: order.gateway,
        gatewayRef: order.orderRef,
        idempotencyKey,
        meta: { paymentSessionId: order.paymentSessionId, attempt: attempt + 1, tranche: 'balance' },
    });
    txn.moveTo('pending', {
        by: 'brand',
        note: attempt > 0 ? `Balance retry ${attempt + 1}` : 'Final payment created',
    });
    await txn.save();

    return {
        paymentSessionId: order.paymentSessionId,
        orderRef: order.orderRef,
        gateway: order.gateway,
        amount,
        status: 'pending',
    };
}

/**
 * The balance has arrived. Called only from the signature-verified webhook.
 *
 * Idempotent on `balance.funded` — Cashfree retries webhooks, and a second run
 * must not settle the escrow twice.
 */
export async function confirmBalanceFunded(dealId, transactionId) {
    const deal = await Deal.findById(dealId);
    if (!deal) throw ApiError.notFound('Collaboration not found');

    const sched = deal.escrow?.schedule;
    if (!sched?.balance?.amount) throw ApiError.unprocessable('This collaboration has no balance tranche');
    if (sched.balance.funded) return deal;   // already handled

    deal.escrow.schedule.balance = {
        ...(sched.balance.toObject?.() ?? sched.balance),
        funded: true,
        fundedAt: new Date(),
        transactionRef: transactionId ? new Types.ObjectId(transactionId) : undefined,
    };

    deal.timeline.push({
        from: deal.state, to: deal.state,
        byRole: 'system',
        note: `Final payment received — ₹${sched.balance.amount}`,
        at: new Date(),
    });

    recordAsync({
        dealId: String(deal._id),
        campaignId: deal.campaign ? String(deal.campaign) : undefined,
        action: 'payment.verified',
        actorRole: 'system',
        entity: { kind: 'transaction', id: transactionId || undefined, label: 'Final payment' },
        summary: `Final payment received — ₹${sched.balance.amount}`,
        meta: { tranche: 'balance', amount: sched.balance.amount },
    });
    await deal.save();

    await notify({
        user: String(deal.creator),
        type: 'deal.balance_funded',
        title: `Final payment received on "${deal.title}"`,
        body: 'The brand has paid the remaining amount. Your payout is on its way.',
        data: { dealId: String(deal._id) },
    }).catch(() => void 0);

    // Settle and pay out in the same breath. A brand who has paid should not
    // have to press anything else, and a creator should not wait on a click.
    return settleAndPayout(deal._id);
}

/* ══════════════════════════════ the creator payout ════════════════════════ */

/**
 * Settle the escrow, then send the money to the creator's bank.
 *
 * `settleRelease` is imported rather than reimplemented: it writes the
 * commission record, credits the wallet and creates the Payout row, and a second
 * copy of that arithmetic is a second answer to "what was the creator owed".
 * It is idempotent on `escrow.releasedAt`, so this is safe to re-enter.
 */
export async function settleAndPayout(dealId) {
    const deal = await Deal.findById(dealId);
    if (!deal) throw ApiError.notFound('Collaboration not found');

    if (!deal.escrow?.releasedAt) {
        await settleRelease(deal, {
            creatorShare: deal.escrow.amount,
            brandRefund: 0,
            reason: 'brand_approval',
        });
        await deal.save();
    }

    return initiateCreatorPayout({ dealId: String(deal._id) });
}

/**
 * Move the released money out to the creator's bank.
 *
 * The wallet is debited first and re-credited on failure, so at every instant
 * the money is in exactly one place the creator can point at: their Marqueiver
 * balance, or their bank. Nothing sits nowhere.
 */
export async function initiateCreatorPayout({ dealId, actorId = null }) {
    const deal = await Deal.findById(dealId);
    if (!deal) throw ApiError.notFound('Collaboration not found');
    if (actorId && ![String(deal.creator), String(deal.brand)].includes(String(actorId)))
        throw ApiError.forbidden('Not a party to this collaboration');

    // The open payout for this deal — the latest attempt, whatever its state.
    /*
      And the payout. This is the one that matters most: money leaving for a
      creator's bank while the brand is disputing it cannot be pulled back.
    */
    await assertNoPaymentHold(String(deal._id), { what: 'The creator payout' });

    const payout = await Payout.findOne({ deal: deal._id }).sort({ attempt: -1, createdAt: -1 });
    if (!payout) throw ApiError.unprocessable('There is nothing to pay out on this collaboration yet');
    if (payout.status === 'paid') return { payout, deal };
    if (payout.status === 'processing')
        throw ApiError.unprocessable('That payout is already on its way — it is with the bank now');

    const profile = await CreatorProfile.findOne({ user: deal.creator }).lean();
    const method = profile?.payoutMethod;

    /*
      No payout method is a real, common, fixable state — not an error.

      The brand has paid and the escrow is settled; the money is the creator's
      and is sitting in their wallet. What is missing is where to send it. So the
      payout waits at `pending` with the reason on the record, the creator is
      told, and nothing is lost. Failing the payout here would put a red mark on
      a creator for not having filled in a form.
    */
    if (!method?.type) {
        payout.status = 'pending';
        payout.failureReason = 'No payout method on file';
        await payout.save();

        await notify({
            user: String(deal.creator),
            type: 'deal.payout_needs_method',
            title: 'Add a payout method to receive your payment',
            body: `Your payment for "${deal.title}" is ready. Add your bank or UPI details and it goes out straight away.`,
            data: { dealId: String(deal._id) },
        }).catch(() => void 0);

        return { payout, deal, awaiting: 'payout_method' };
    }

    const transferId = `payout_${deal.id}_a${payout.attempt}`;

    // Debit before transferring, and only if the balance is actually there.
    const debited = await Wallet.findOneAndUpdate(
        { user: deal.creator, balance: { $gte: payout.netAmount } },
        { $inc: { balance: -payout.netAmount, lifetimeWithdrawn: payout.netAmount } },
        { new: true },
    );
    if (!debited)
        throw ApiError.unprocessable('The released amount is no longer on the wallet balance — this needs an admin');

    payout.status = 'processing';
    payout.payoutMethod = method.type === 'upi' ? 'upi' : 'bank';
    payout.destinationMasked = maskDestination(method);
    payout.initiatedAt = new Date();
    payout.failureReason = undefined;
    await payout.save();

    await notify({
        user: String(deal.creator),
        type: 'deal.payout_initiated',
        title: `Payout on its way for "${deal.title}"`,
        body: `₹${payout.netAmount} is being sent to ${payout.destinationMasked}.`,
        data: { dealId: String(deal._id), payoutId: String(payout._id) },
    }).catch(() => void 0);

    let result;
    try {
        result = await cashfree.payoutToBeneficiary({
            transferId,
            amount: payout.netAmount,
            name: method.accountHolderName,
            phone: '9999999999',
            bankAccount: method.bankAccount,
            ifsc: method.ifsc,
            vpa: method.vpa,
        });
    } catch (err) {
        await failPayout(payout, deal, err.message);
        return { payout, deal, failed: true };
    }

    payout.providerReference = result.payoutRef;
    await payout.save();

    await Transaction.create({
        deal: deal._id,
        toUser: deal.creator,
        type: 'payout',
        status: result.status === 'success' ? 'verified' : 'processing',
        amount: payout.netAmount,
        gateway: 'cashfree',
        gatewayRef: result.payoutRef,
        idempotencyKey: transferId,
    });

    /*
      `pending` from the provider is not a failure and not a success — the
      transfer was accepted and is in flight. The payout stays `processing`
      until the transfer webhook says otherwise, which is the whole reason the
      collaboration does not complete on the strength of an API call returning.
    */
    if (result.status === 'success') return confirmPayout({ transferId, status: 'paid' });

    return { payout, deal, processing: true };
}

/**
 * The provider's word on whether the money arrived.
 *
 * This is what completes the collaboration. Called from the transfer webhook,
 * and from `initiateCreatorPayout` when the provider settles synchronously.
 */
export async function confirmPayout({ transferId, status, reason }) {
    const txn = await Transaction.findOne({ idempotencyKey: transferId });
    const dealId = txn?.deal;
    if (!dealId) throw ApiError.notFound('No payout matches that transfer');

    const deal = await Deal.findById(dealId);
    const payout = await Payout.findOne({ deal: dealId }).sort({ attempt: -1, createdAt: -1 });
    if (!deal || !payout) throw ApiError.notFound('No payout matches that transfer');

    if (status !== 'paid') {
        await failPayout(payout, deal, reason ?? 'The bank declined the transfer');
        if (txn) { txn.moveTo('failed', { by: 'gateway', note: reason ?? 'Transfer failed' }); await txn.save(); }
        return { payout, deal, failed: true };
    }

    // Idempotent — the transfer webhook retries like any other.
    if (payout.status !== 'paid') {
        payout.status = 'paid';
        payout.completedAt = new Date();
        payout.failureReason = undefined;
        await payout.save();
    }
    if (txn && txn.status !== 'verified') {
        txn.moveTo('verified', { by: 'gateway', note: 'TRANSFER_SUCCESS' });
        await txn.save();
    }

    recordAsync({
        dealId: String(deal._id),
        campaignId: deal.campaign ? String(deal.campaign) : undefined,
        action: 'payout.paid',
        actorRole: 'system',
        entity: { kind: 'payout', id: payout._id, label: payout.destinationMasked ?? '' },
        summary: `₹${payout.netAmount} reached ${payout.destinationMasked ?? 'the creator'}`,
        meta: { amount: payout.netAmount, attempt: payout.attempt },
    });

    await notify({
        user: String(deal.creator),
        type: 'deal.payout_paid',
        title: `You have been paid for "${deal.title}"`,
        body: `₹${payout.netAmount} has reached ${payout.destinationMasked ?? 'your account'}.`,
        data: { dealId: String(deal._id), payoutId: String(payout._id) },
    }).catch(() => void 0);

    /*
      And only now is the collaboration complete.

      The state moves on the provider's confirmation, not on approval and not on
      the balance arriving. `settleRelease` is idempotent, so the `release_escrow`
      effect this transition carries finds the escrow already settled and does
      nothing a second time.
    */
    let completed = deal;
    if (deal.state !== 'completed') {
        completed = await transitionDeal({
            dealId: String(deal._id),
            to: 'completed',
            actor: 'system',
            actorId: null,
            note: 'Final payment received and the creator has been paid',
        });
    }

    const campaign = await closeCampaignIfFinished(completed);
    return { payout, deal: completed, campaign };
}

/** A failed transfer returns the money to the wallet and keeps the record. */
async function failPayout(payout, deal, reason) {
    payout.status = 'failed';
    payout.failureReason = reason;
    await payout.save();

    recordAsync({
        dealId: String(deal._id),
        campaignId: deal.campaign ? String(deal.campaign) : undefined,
        action: 'payout.failed',
        actorRole: 'system',
        fromState: 'processing',
        toState: 'failed',
        entity: { kind: 'payout', id: payout._id },
        summary: `Payout failed — ${reason}`,
        meta: { amount: payout.netAmount, attempt: payout.attempt },
    });

    // The money is the creator's either way. Back on the balance it is visible,
    // withdrawable and impossible to mistake for lost.
    await Wallet.findOneAndUpdate(
        { user: deal.creator },
        { $inc: { balance: payout.netAmount, lifetimeWithdrawn: -payout.netAmount } },
        { upsert: true },
    );

    for (const [user, body] of [
        [deal.creator, `The transfer of ₹${payout.netAmount} did not go through — ${reason}. `
            + 'The money is back on your Marqueiver balance. Check your payout details and try again.'],
        [deal.brand, `The creator payout on "${deal.title}" did not go through. `
            + 'Your payment is safe and the collaboration stays open until it does.'],
    ]) {
        await notify({
            user: String(user),
            type: 'deal.payout_failed',
            title: `Payout failed on "${deal.title}"`,
            body,
            data: { dealId: String(deal._id), payoutId: String(payout._id) },
        }).catch(() => void 0);
    }
}

/**
 * Try again after a failure, as a new attempt rather than a rewrite.
 *
 * Policy 24 makes money records immutable: the failed attempt stays exactly as
 * it was, and the retry is a new row pointing back at it. "It failed twice on
 * the same account" is a question the support conversation actually asks.
 */
export async function retryCreatorPayout({ dealId, actorId }) {
    const deal = await Deal.findById(dealId);
    if (!deal) throw ApiError.notFound('Collaboration not found');
    if (![String(deal.creator), String(deal.brand)].includes(String(actorId)))
        throw ApiError.forbidden('Not a party to this collaboration');

    const last = await Payout.findOne({ deal: deal._id }).sort({ attempt: -1, createdAt: -1 });
    if (!last) throw ApiError.unprocessable('There is nothing to pay out on this collaboration');
    if (last.status === 'paid') throw ApiError.unprocessable('That payout has already been paid');
    if (last.status === 'processing')
        throw ApiError.unprocessable('That payout is already on its way — it is with the bank now');

    // A `pending` payout was never attempted (usually: no payout method yet), so
    // it is retried in place. Only a genuine failure earns a new attempt row.
    if (last.status === 'failed') {
        await Payout.create({
            deal: deal._id,
            creator: deal.creator,
            grossAmount: last.grossAmount,
            commission: last.commission,
            commissionRecord: last.commissionRecord,
            tdsAmount: last.tdsAmount,
            netAmount: last.netAmount,
            status: 'pending',
            payoutMethod: last.payoutMethod,
            supersedes: last._id,
            attempt: (last.attempt ?? 1) + 1,
        });
    }

    return initiateCreatorPayout({ dealId: String(deal._id), actorId });
}

function maskDestination(method) {
    if (method.vpa) {
        const [name, host] = String(method.vpa).split('@');
        return `${name.slice(0, 2)}${'•'.repeat(Math.max(2, name.length - 2))}@${host ?? ''}`;
    }
    const acct = String(method.bankAccount ?? '');
    return acct ? `account ending ${acct.slice(-4)}` : 'your account';
}

/* ═══════════════════════════════ campaign closure ═════════════════════════ */

/** Deals that are finished and can never move again. */
const TERMINAL = ['completed', 'cancelled', 'declined'];

/** A collaboration that never started owes nothing and delivered nothing. */
const ABANDONED = ['cancelled', 'declined'];

/**
 * The four things that have to be true before a campaign closes.
 *
 * One creator finishing does not end a campaign that hired five, and "the last
 * deal reached a terminal state" is not the same as "this campaign is finished"
 * either. A collaboration can be marked `completed` by an admin resolving a
 * dispute while the creator has not been paid; a deliverable can sit unapproved
 * on a deal whose deadline swept it closed. Closing on the state alone would
 * tell a brand the work was over in both cases.
 *
 * So each condition is checked on its own and each one names what is blocking
 * it, because "this campaign will not close" with no reason is a support ticket.
 *
 *   collaborations  nothing on the campaign is still running
 *   payments        nothing is funded-but-unsettled, and every creator is paid
 *   disputes        no open dispute, and nothing waiting on an admin
 *   deliverables    every agreed deliverable on a finished deal was approved
 *
 * Deliberately NOT a condition: the number of creators the brand originally
 * asked for. A campaign that wanted three and hired two is finished when those
 * two are; holding it open for a slot the brand chose not to fill would mean it
 * never closes on its own.
 *
 * Reviews are not a condition either. A review is written after the fact and
 * either party may decline to write one, so waiting on reviews would leave a
 * campaign open on the strength of somebody's silence.
 */
export async function campaignClosureReadiness(campaignId) {
    const deals = await Deal.find({ campaign: campaignId })
        .select('state escrow.funded escrow.amount escrow.releasedAt escrow.schedule '
            + 'escrow.needsAdminReview dispute terms workSubmissions agreedTerms creator title')
        .lean();

    /* 1 — still running. */
    const running = deals.filter((d) => !TERMINAL.includes(d.state));

    /* 2 — money that was taken and has not landed anywhere final. */
    const settled = deals.filter((d) => !ABANDONED.includes(d.state));

    const unsettled = deals.filter((d) => {
        // Funded and never released: the brand's money is still held, whether
        // this deal completed or was cancelled with a refund outstanding.
        if (d.escrow?.funded && !d.escrow?.releasedAt) return true;
        // A 50/50 deal whose second half was never collected.
        const bal = d.escrow?.schedule?.balance;
        if (d.state === 'completed' && bal?.amount > 0 && !bal.funded) return true;
        return false;
    });

    /*
      And the creators themselves. Released escrow means the money left the
      brand; only a confirmed payout means it reached the creator, and the whole
      point of the completion work was that those are different moments.
    */
    const payouts = await Payout.find({ deal: { $in: settled.map((d) => d._id) } })
        .select('deal status attempt').sort({ attempt: 1, createdAt: 1 }).lean();

    const latestPayout = new Map();
    for (const p of payouts) latestPayout.set(String(p.deal), p);

    const unpaidCreators = settled.filter((d) => {
        const p = latestPayout.get(String(d._id));
        // No payout row at all means nothing was ever released on this deal —
        // covered by `unsettled` above if money was taken, and nothing owed if
        // it was not.
        return p && p.status !== 'paid';
    });

    /* 3 — disputes, open or waiting on an admin. */
    const disputed = deals.filter((d) => d.state === 'disputed'
        || (d.dispute?.raisedAt && !d.dispute?.resolvedAt)
        || d.escrow?.needsAdminReview);

    /*
      4 — deliverables that were agreed and never approved.

      `outstandingDeliverables` rather than `allDeliverablesApproved`: the
      latter answers false for a deal that has no agreed deliverables at all,
      and a collaboration nobody itemised has nothing pending. What blocks a
      closure is a deliverable that was asked for and not signed off.
    */
    const undelivered = settled.filter((d) => outstandingDeliverables(d).length > 0);

    const blockers = [];
    if (running.length) {
        blockers.push({
            key: 'collaborations',
            count: running.length,
            reason: running.length === 1
                ? 'One collaboration is still running.'
                : `${running.length} collaborations are still running.`,
        });
    }
    if (unsettled.length || unpaidCreators.length) {
        const n = new Set([...unsettled, ...unpaidCreators].map((d) => String(d._id))).size;
        blockers.push({
            key: 'payments',
            count: n,
            reason: unpaidCreators.length && !unsettled.length
                ? `${n === 1 ? 'A creator has' : `${n} creators have`} not been paid yet.`
                : `${n === 1 ? 'A payment is' : `${n} payments are`} not settled yet.`,
        });
    }
    if (disputed.length) {
        blockers.push({
            key: 'disputes',
            count: disputed.length,
            reason: disputed.length === 1
                ? 'A dispute is open on one collaboration.'
                : `Disputes are open on ${disputed.length} collaborations.`,
        });
    }
    if (undelivered.length) {
        blockers.push({
            key: 'deliverables',
            count: undelivered.length,
            reason: undelivered.length === 1
                ? 'One collaboration still has a deliverable waiting for approval.'
                : `${undelivered.length} collaborations still have deliverables waiting for approval.`,
        });
    }

    return {
        ready: blockers.length === 0,
        blockers,
        collaborations: {
            total: deals.length,
            completed: deals.filter((d) => d.state === 'completed').length,
            running: running.length,
            abandoned: deals.filter((d) => ABANDONED.includes(d.state)).length,
        },
    };
}

/**
 * Close the campaign, if all four conditions hold.
 *
 * A campaign the brand closed by hand is not reopened, and a campaign still
 * taking applications is not closed out from under them either — only `open` is
 * touched. When something is blocking, the campaign is left exactly as it was
 * and the blockers come back so the workspace can say which.
 */
export async function closeCampaignIfFinished(deal) {
    if (!deal?.campaign) return null;

    const campaign = await Campaign.findById(deal.campaign);
    if (!campaign) return null;

    const readiness = await campaignClosureReadiness(campaign._id);

    if (!readiness.ready) {
        return { closed: false, status: campaign.status, ...readiness };
    }

    if (campaign.status !== 'open') {
        return { closed: false, status: campaign.status, ...readiness };
    }

    campaign.status = 'closed';
    campaign.closedAt = new Date();
    await campaign.save();

    await notify({
        user: String(campaign.brand),
        type: 'campaign.closed',
        title: `"${campaign.title}" is complete`,
        body: `Every collaboration on this campaign has finished and everyone has been paid, `
            + 'so it is now closed.',
        data: { campaignId: String(campaign._id) },
    }).catch(() => void 0);

    return { closed: true, status: 'closed', ...readiness };
}

/* ═════════════════════════════════ the read model ═════════════════════════ */

/** Everything the completion panel renders, in one response. */
export async function completionView(deal) {
    const summary = completionSummary(deal);

    const payouts = await Payout.find({ deal: deal._id })
        .sort({ attempt: 1, createdAt: 1 })
        .select('status netAmount grossAmount commission destinationMasked failureReason '
            + 'attempt initiatedAt completedAt providerReference')
        .lean();

    const latest = payouts.at(-1) ?? null;

    const payments = await Transaction.find({ deal: deal._id, type: 'escrow_fund' })
        .sort({ createdAt: 1 })
        .select('tranche amount status createdAt meta')
        .lean();

    return {
        ...summary,
        payments: payments.map((t) => ({
            tranche: t.tranche ?? 'advance',
            amount: t.amount,
            // The five states the brief names are the Transaction's own; nothing
            // is translated, so what the panel shows is what the record says.
            status: t.status,
            attempt: t.meta?.attempt ?? 1,
            at: t.createdAt,
        })),
        payout: latest && {
            status: latest.status,
            net: latest.netAmount,
            gross: latest.grossAmount,
            commission: latest.commission,
            destination: latest.destinationMasked ?? null,
            failureReason: latest.failureReason ?? null,
            attempt: latest.attempt,
            initiatedAt: latest.initiatedAt,
            completedAt: latest.completedAt ?? null,
        },
        payoutAttempts: payouts.length,
    };
}