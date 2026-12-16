import { z } from 'zod';
import { catchAsync, ApiError } from '../../utils/apiError.js';
import { ok } from '../../utils/respond.js';
import { User, CreatorProfile, BrandProfile, AdminAuditLog } from '../../models/index.js';
import { recordAudit } from '../../middleware/audit.js';

/**
 * User Management (Module 04): creators and brands as stored on `User`.
 *
 * ── Status ───────────────────────────────────────────────────────────────
 * Authentication and the request middleware decide access from `accountStatus`
 * (the Policy 12 ladder), and ALSO refuse a legacy `status === 'suspended'`.
 * `effectiveStatus` mirrors that exactly, so the screen shows what the platform
 * actually enforces. Status changes write both fields so the two cannot disagree.
 *
 * ── Who sees what ────────────────────────────────────────────────────────
 * Super and Support get the full account view. Finance gets a reduced one:
 * name, type, status, verification flags and registration date — no email,
 * phone, login times or onboarding detail — and cannot search by contact. The
 * reduction happens here, in what is selected and returned, not in the UI.
 *
 * Nothing sensitive is ever selected: no password hash, token counter, date of
 * birth, payout method, billing or tax details.
 */

const OBJECT_ID = /^[a-f0-9]{24}$/i;
const PEOPLE = ['creator', 'brand'];
const escapeRx = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** What the platform actually enforces for this account. */
export function effectiveStatus(u) {
    if (u.deletedAt) return 'deleted';
    if (u.accountStatus === 'terminated') return 'terminated';
    if (u.accountStatus === 'suspended' || u.status === 'suspended') return 'suspended';
    if (u.accountStatus === 'restricted') return 'restricted';
    return 'active';
}

const suspendedClause = { $or: [{ accountStatus: 'suspended' }, { status: 'suspended' }] };
export function statusClause(status) {
    switch (status) {
        case 'deleted': return { deletedAt: { $exists: true } };
        case 'terminated': return { deletedAt: { $exists: false }, accountStatus: 'terminated' };
        case 'suspended': return { deletedAt: { $exists: false }, ...suspendedClause };
        case 'restricted': return { deletedAt: { $exists: false }, accountStatus: 'restricted', status: { $ne: 'suspended' } };
        default: return { deletedAt: { $exists: false }, status: { $ne: 'suspended' },
            accountStatus: { $nin: ['restricted', 'suspended', 'terminated'] } };
    }
}

export const listQuerySchema = z.object({
    q: z.string().trim().max(100).optional(),
    type: z.enum(['creator', 'brand']).optional(),
    status: z.enum(['active', 'restricted', 'suspended', 'terminated', 'deleted']).optional(),
    verification: z.enum(['both', 'email_only', 'phone_only', 'none']).optional(),
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    sort: z.enum(['createdAt', 'lastLogin', 'email', 'type', 'status']).default('createdAt'),
    order: z.enum(['asc', 'desc']).default('desc'),
    page: z.coerce.number().int().min(1).max(100000).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
}).strip();

const SORT_FIELD = { createdAt: 'createdAt', lastLogin: 'lastLoginAt', email: 'email', type: 'role', status: 'accountStatus' };
const VERIFICATION = {
    both: { emailVerified: true, phoneVerified: true },
    email_only: { emailVerified: true, phoneVerified: { $ne: true } },
    phone_only: { phoneVerified: true, emailVerified: { $ne: true } },
    none: { emailVerified: { $ne: true }, phoneVerified: { $ne: true } },
};

const isFinance = (req) => req.auth.adminLevel === 'finance';

async function namesFor(rows) {
    const ids = rows.map((r) => r._id);
    if (!ids.length) return new Map();
    const [creators, brands] = await Promise.all([
        CreatorProfile.find({ user: { $in: ids } }).select('user displayName').lean(),
        BrandProfile.find({ user: { $in: ids } }).select('user companyName').lean(),
    ]);
    const m = new Map();
    for (const c of creators) m.set(String(c.user), c.displayName);
    for (const b of brands) m.set(String(b.user), b.companyName);
    return m;
}

const baseView = (u, names) => ({
    id: String(u._id), name: names.get(String(u._id)) ?? null, type: u.role,
    status: effectiveStatus(u), emailVerified: Boolean(u.emailVerified), phoneVerified: Boolean(u.phoneVerified),
    createdAt: u.createdAt,
});

export const listUsers = catchAsync(async (req, res) => {
    const parsed = listQuerySchema.safeParse(req.query);
    if (!parsed.success) throw ApiError.badRequest('Check the search and filter values.', parsed.error.flatten());
    const f = parsed.data;
    const finance = isFinance(req);

    const and = [{ role: f.type ?? { $in: PEOPLE } }];
    and.push(f.status ? statusClause(f.status) : { deletedAt: { $exists: false } });
    if (f.verification) and.push(VERIFICATION[f.verification]);
    if (f.from || f.to) {
        const r = {};
        if (f.from) r.$gte = new Date(`${f.from}T00:00:00.000Z`);
        if (f.to) r.$lte = new Date(`${f.to}T23:59:59.999Z`);
        if (f.from && f.to && r.$gte > r.$lte) throw ApiError.badRequest('The start date must be before the end date.');
        and.push({ createdAt: r });
    }
    if (f.q) {
        const rx = new RegExp(escapeRx(f.q), 'i');
        const [c, b] = await Promise.all([
            CreatorProfile.find({ displayName: rx }).select('user').limit(500).lean(),
            BrandProfile.find({ companyName: rx }).select('user').limit(500).lean(),
        ]);
        const byName = [...c, ...b].map((p) => p.user);
        // Finance may find people by name only: searching contact fields would let it probe data it is not shown.
        and.push({ $or: [{ _id: { $in: byName } }, ...(finance ? [] : [{ email: rx }, { phone: rx }])] });
    }
    const filter = { $and: and };
    const dir = f.order === 'asc' ? 1 : -1;

    const [rows, total] = await Promise.all([
        User.find(filter).sort({ [SORT_FIELD[f.sort]]: dir, _id: 1 }).skip((f.page - 1) * f.limit).limit(f.limit)
            .select('role email phone accountStatus status emailVerified phoneVerified createdAt lastLoginAt deletedAt').lean(),
        User.countDocuments(filter),
    ]);
    const names = await namesFor(rows);
    ok(res, rows.map((u) => (finance ? baseView(u, names)
        : { ...baseView(u, names), email: u.email ?? null, phone: u.phone ?? null, lastLoginAt: u.lastLoginAt ?? null })),
    { page: f.page, limit: f.limit, total, pages: Math.max(1, Math.ceil(total / f.limit)) });
});

const has = (v) => Boolean(v && String(v).trim());

export const getUser = catchAsync(async (req, res) => {
    const { id } = req.params;
    if (!OBJECT_ID.test(id)) throw ApiError.badRequest('That is not a valid user id.');
    const u = await User.findOne({ _id: id, role: { $in: PEOPLE } })
        .select('role email phone accountStatus status enforcementLevel emailVerified phoneVerified authProviders createdAt lastLoginAt deletedAt onboardingComplete onboardingStage connectedAccounts')
        .lean();
    if (!u) throw ApiError.notFound('User not found');

    const profile = u.role === 'creator'
        ? await CreatorProfile.findOne({ user: u._id }).select('displayName avatarUrl bio categories contactEmail contactPhone').lean()
        : await BrandProfile.findOne({ user: u._id }).select('companyName logo about industry contactEmail contactPhone').lean();
    const names = new Map([[String(u._id), profile?.displayName ?? profile?.companyName ?? null]]);
    const base = baseView(u, names);

    if (isFinance(req)) return ok(res, base);

    const completion = u.role === 'creator' ? [
        ['Profile photo', has(profile?.avatarUrl)], ['Bio', has(profile?.bio)],
        ['At least 3 categories', (profile?.categories?.length ?? 0) >= 3],
        ['Contact details', has(profile?.contactEmail) || has(profile?.contactPhone)],
        ['A connected social account', (u.connectedAccounts?.length ?? 0) > 0],
    ] : [
        ['Logo', has(profile?.logo)], ['About', has(profile?.about)], ['Industry', has(profile?.industry)],
        ['Contact details', has(profile?.contactEmail) || has(profile?.contactPhone)],
        ['A connected social account', (u.connectedAccounts?.length ?? 0) > 0],
    ];

    // Status changes recorded by admins, newest first. Who and why come from the audit record.
    const history = await AdminAuditLog.find({ entityType: 'User', entityId: u._id, action: { $in: ['user.suspend', 'user.reactivate'] } })
        .sort({ createdAt: -1 }).limit(20).populate('actor', 'adminName email').lean();

    ok(res, {
        ...base,
        email: u.email ?? null, phone: u.phone ?? null,
        authProviders: u.authProviders ?? [], enforcementLevel: u.enforcementLevel ?? 'none',
        lastLoginAt: u.lastLoginAt ?? null,
        onboardingComplete: Boolean(u.onboardingComplete), onboardingStage: u.onboardingStage ?? null,
        connectedAccounts: u.connectedAccounts ?? [],
        profileCompletion: completion.map(([label, done]) => ({ label, done })),
        // The Creator / Brand management record. Those modules own the detail; this is only its address.
        profileRecord: profile ? { type: u.role, id: String(profile._id) } : null,
        statusHistory: history.map((h) => ({
            id: String(h._id), at: h.createdAt, action: h.action,
            by: h.actor?.adminName ?? h.actor?.email ?? 'Admin',
            from: h.before?.status ?? null, to: h.after?.status ?? null, reason: h.after?.reason ?? null,
        })),
    });
});

export const setStatusSchema = z.object({
    status: z.enum(['active', 'suspended']),
    reason: z.string().trim().max(500).optional(),
}).strict();

/**
 * Suspend or reactivate. Allowed: active/restricted → suspended; suspended/restricted → active.
 * Terminated and deleted accounts are not changed here: there is no approved
 * appeal or restoration rule to implement, so the API refuses rather than guesses.
 */
export const setUserStatus = catchAsync(async (req, res) => {
    const { id } = req.params;
    if (!OBJECT_ID.test(id)) throw ApiError.badRequest('That is not a valid user id.');
    const user = await User.findOne({ _id: id, role: { $in: PEOPLE } });
    if (!user) throw ApiError.notFound('User not found');

    const current = effectiveStatus(user);
    if (current === 'terminated' || current === 'deleted') {
        throw new ApiError(409, 'USER_STATUS_LOCKED', `A ${current} account cannot be changed here.`);
    }
    const next = req.body.status;
    if (current === next) throw ApiError.conflict(`This account is already ${next}.`);

    const before = { status: current, accountStatus: user.accountStatus, enforcementLevel: user.enforcementLevel ?? 'none' };
    user.accountStatus = next;
    user.status = next;                                  // the legacy field the middleware also reads
    user.enforcementLevel = next === 'suspended' ? 'suspension' : 'none';
    await user.save();

    await recordAudit({
        actor: req.auth.sub, action: next === 'suspended' ? 'user.suspend' : 'user.reactivate',
        entityType: 'User', entityId: user._id, before,
        after: { status: next, accountStatus: next, enforcementLevel: user.enforcementLevel, ...(req.body.reason ? { reason: req.body.reason } : {}) },
        ip: req.ip,
    });
    ok(res, { id: String(user._id), status: effectiveStatus(user) });
});