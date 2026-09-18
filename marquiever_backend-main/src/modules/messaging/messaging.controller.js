import { z } from 'zod';
import { catchAsync, ApiError } from '../../utils/apiError.js';
import { ok, created } from '../../utils/respond.js';
import { Deal, Message, BrandProfile, CreatorProfile } from '../../models/index.js';
import { emitToDeal } from './messaging.gateway.js';
import { MESSAGING_ALLOWED_STATES } from './messaging.policy.js';
import { MESSAGE_REFERENCE_KINDS, toAttachment } from '../../models/Message.js';
import { inspectMessage, protectionWarning } from './platformProtection.js';
import { notify } from '../notifications/notifications.service.js';

/**
 * Party check + state check. Enforced on every messaging route, so calling the
 * API directly does not bypass it (scope §13: "A user must not be able to
 * bypass the restriction by manually calling the message API").
 */
async function assertParty(dealId, userId, role, { enforceState = true } = {}) {
    const deal = await Deal.findById(dealId).select('brand creator state').lean();
    if (!deal)
        throw ApiError.notFound('Deal not found');
    const isParty = [deal.brand.toString(), deal.creator.toString()].includes(userId);
    if (!isParty && role !== 'admin')
        throw ApiError.forbidden();

    // Admins can read any thread (support/dispute handling) regardless of state.
    if (enforceState && role !== 'admin' && !MESSAGING_ALLOWED_STATES.has(deal.state)) {
        throw new ApiError(
            403,
            'MESSAGING_LOCKED',
            'Messaging opens once this campaign is funded and active. Until then, use offers and counter-offers on the deal.',
        );
    }
    return deal;
}
export const listMessages = catchAsync(async (req, res) => {
    await assertParty(req.params.dealId, req.auth.sub, req.auth.role);
    const messages = await Message.find({ deal: req.params.dealId }).sort({ createdAt: 1 }).limit(200).lean();
    ok(res, messages);
});
/**
 * A message: text, attachments, references — at least one of them.
 *
 * `body` was `min(1)`, so an image could not be sent on its own and the sender
 * had to type something next to it. `.refine` below states the real rule.
 *
 * Attachments arrive as objects rather than bare URLs so an image can render as
 * an image and a file as a named chip. `contentType` comes from the sender's
 * own file, which is also what the signed-upload endpoint was given.
 */
export const sendSchema = z.object({
    body: z.string().max(4000).default(''),
    attachments: z.array(z.object({
        url: z.string().url(),
        name: z.string().max(200).optional(),
        contentType: z.string().max(120).optional(),
        size: z.number().int().min(0).optional(),
    })).max(10).optional(),
    references: z.array(z.object({
        kind: z.enum(MESSAGE_REFERENCE_KINDS),
        ref: z.string().optional(),
        seq: z.number().int().min(1).optional(),
        label: z.string().max(200).optional(),
    })).max(5).optional(),
}).strict().refine(
    (m) => Boolean(m.body?.trim()) || m.attachments?.length || m.references?.length,
    { message: 'A message needs text, an attachment or a reference' },
);
export const sendMessage = catchAsync(async (req, res) => {
    await assertParty(req.params.dealId, req.auth.sub, req.auth.role);
    const b = req.body;

    /*
      Platform protection: flag, deliver, tell both people.

      The message is not blocked and not edited. Blocking "send it to my UPI"
      does not stop the payment — it moves the conversation to WhatsApp, where
      the platform cannot warn anyone and a later dispute has nothing to read.
      Flagged and delivered is worth more than silenced.
    */
    const flags = inspectMessage(b.body);

    const msg = await Message.create({
        deal: req.params.dealId,
        sender: req.auth.sub,
        senderRole: req.auth.role,
        body: b.body ?? '',
        // `toAttachment` decides image-vs-file from the content type, in one
        // place, rather than each renderer guessing from the URL.
        attachments: (b.attachments ?? []).map(toAttachment),
        references: b.references ?? [],
        flags: flags.map((f) => ({ key: f.key, label: f.label, match: f.match })),
        readBy: [req.auth.sub],
    });
    emitToDeal(req.params.dealId, 'message:new', msg); // realtime fan-out

    if (flags.length) await warnBothParties(req.params.dealId, flags);

    // The warning goes back with the message so the sender sees it immediately,
    // rather than finding out from a notification after they have moved on.
    created(res, { ...msg.toObject(), warning: protectionWarning(flags) });
});

/**
 * Both parties are told, not just the sender.
 *
 * The person being *asked* to pay off-platform is the one carrying the risk,
 * and a warning only the proposer sees protects nobody.
 */
async function warnBothParties(dealId, flags) {
    const deal = await Deal.findById(dealId).select('brand creator title').lean();
    if (!deal) return;

    const warning = protectionWarning(flags);
    for (const user of [deal.brand, deal.creator]) {
        await notify({
            user: String(user),
            type: 'protection.off_platform',
            title: warning.title,
            body: `On "${deal.title}": ${warning.body}`,
            data: { dealId: String(deal._id), flags: warning.flags },
        }).catch(() => void 0);
    }
}
export const markRead = catchAsync(async (req, res) => {
    // Previously unguarded — any authenticated user could mark another deal's
    // messages as read. Party check runs, state check does not (marking read
    // is harmless once a thread has become visible).
    await assertParty(req.params.dealId, req.auth.sub, req.auth.role, { enforceState: false });
    await Message.updateMany({ deal: req.params.dealId, readBy: { $ne: req.auth.sub } }, { $addToSet: { readBy: req.auth.sub } });
    ok(res, { ok: true });
});

/**
 * List conversation threads for the current user — one per deal they're a
 * party to, with the latest message and unread count. Messaging is deal-scoped
 * (there's no standalone chat), so a "threads" view groups by deal rather than
 * by counterpart. Needed because the frontend previously showed a hardcoded
 * list of fake brand names instead of real conversations.
 */
export const listThreads = catchAsync(async (req, res) => {
    const role = req.auth.role === 'creator' ? 'creator' : 'brand';
    const deals = await Deal.find({ [role]: req.auth.sub }).select('title brand creator state').lean();
    if (!deals.length) return ok(res, []);

    const dealIds = deals.map((d) => d._id);
    const [latestByDeal, unreadCounts] = await Promise.all([
        Message.aggregate([
            { $match: { deal: { $in: dealIds } } },
            { $sort: { createdAt: -1 } },
            { $group: { _id: '$deal', body: { $first: '$body' }, createdAt: { $first: '$createdAt' }, senderRole: { $first: '$senderRole' } } },
        ]),
        Message.aggregate([
            { $match: { deal: { $in: dealIds }, readBy: { $ne: req.auth.sub } } },
            { $group: { _id: '$deal', count: { $sum: 1 } } },
        ]),
    ]);
    const latestMap = new Map(latestByDeal.map((m) => [String(m._id), m]));
    const unreadMap = new Map(unreadCounts.map((u) => [String(u._id), u.count]));

    // Resolve the counterpart's display name (brand company / creator display name).
    const counterpartIds = deals.map((d) => (role === 'creator' ? d.brand : d.creator).toString());
    const CounterpartModel = role === 'creator' ? BrandProfile : CreatorProfile;
    const nameField = role === 'creator' ? 'companyName' : 'displayName';
    const profiles = await CounterpartModel.find({ user: { $in: counterpartIds } }).select(`user ${nameField}`).lean();
    const nameMap = new Map(profiles.map((p) => [String(p.user), p[nameField]]));

    const threads = deals.map((d) => {
        const counterpartId = (role === 'creator' ? d.brand : d.creator).toString();
        const latest = latestMap.get(String(d._id));
        return {
            dealId: d._id,
            dealTitle: d.title,
            dealState: d.state,
            counterpartName: nameMap.get(counterpartId) || 'Unknown',
            lastMessage: latest?.body || null,
            lastMessageAt: latest?.createdAt || null,
            unreadCount: unreadMap.get(String(d._id)) || 0,
            // Lets the UI show a locked thread with an explanation instead of
            // discovering the 403 only after the user types a message.
            messagingUnlocked: MESSAGING_ALLOWED_STATES.has(d.state),
        };
    }).sort((a, b) => new Date(b.lastMessageAt || 0) - new Date(a.lastMessageAt || 0));

    ok(res, threads);
});