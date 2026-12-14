import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { catchAsync, ApiError } from '../../utils/apiError.js';
import { ok } from '../../utils/respond.js';
import { logger } from '../../config/logger.js';
import { User, AdminAuditLog } from '../../models/index.js';
import { AdminRoleRequest } from '../../models/AdminRoleRequest.js';
import { AdminCreationChallenge } from '../../models/AdminCreationChallenge.js';
import { recordAudit } from '../../middleware/audit.js';
import { sendEmail } from '../../services/email.service.js';
import { toE164, isValidPhone } from '../../services/msg91.service.js';

/**
 * Admin User & Role Management (Module 02).
 *
 * Every handler here sits behind `requireAdminLevel()` (Super only) except the
 * three "my own role request" handlers, which any non-super admin may call and
 * which only ever touch the caller's own records. The caller's id comes from the
 * verified token, never from the body or the URL.
 *
 * The numbers below are the proposals from the Open Decisions document that were
 * confirmed. They are constants so a policy change is one line.
 */
export const ADMIN_CREATE_OTP_TTL_MS = 5 * 60 * 1000;
export const ADMIN_CREATE_OTP_MAX_ATTEMPTS = 5;
export const ADMIN_CREATE_OTP_RESEND_COOLDOWN_MS = 30 * 1000;
export const TEMP_PASSWORD_TTL_MS =
    Number(process.env.ADMIN_TEMP_PASSWORD_TTL_HOURS || 24) * 60 * 60 * 1000;

const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const LABEL = { super: 'Super Admin', support: 'Support Admin', finance: 'Finance Admin' };
const escapeRx = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Strong random temporary password. Never stored or returned in plaintext. */
export function generateTempPassword() {
    const sets = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnopqrstuvwxyz', '23456789', '!@#$%^&*'];
    const all = sets.join('');
    const chars = sets.map((set) => set[crypto.randomInt(set.length)]);
    while (chars.length < 16) chars.push(all[crypto.randomInt(all.length)]);
    for (let i = chars.length - 1; i > 0; i -= 1) {
        const j = crypto.randomInt(i + 1);
        [chars[i], chars[j]] = [chars[j], chars[i]];
    }
    return chars.join('');
}

const sixDigits = () => String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');

/** What a list row or detail page may show. No hash, token, OTP or password field. */
const adminView = (u) => ({
    id: u.id ?? String(u._id),
    name: u.adminName ?? null,
    email: u.email ?? null,
    phone: u.phone ?? null,
    adminLevel: u.adminLevel,
    status: u.adminStatus ?? 'active',
    mustChangePassword: Boolean(u.mustChangePassword),
    tempPasswordExpiresAt: u.mustChangePassword ? (u.tempPasswordExpiresAt ?? null) : null,
    createdBy: u.adminCreatedBy ? String(u.adminCreatedBy) : null,
    createdAt: u.createdAt,
    lastLoginAt: u.lastLoginAt ?? null,
});

/** Notifications are best-effort: a mail failure must not undo an audited change. */
async function notify(to, subject, html) {
    if (!to) return false;
    try { await sendEmail(to, subject, html); return true; }
    catch (err) { logger.warn('Admin notification email failed', { subject, message: err?.message }); return false; }
}

const activeSupers = () => User.find({ role: 'admin', adminLevel: 'super',
    $or: [{ adminStatus: { $exists: false } }, { adminStatus: 'active' }] });

/* ───────────────────────────── list + detail ───────────────────────────── */

const SORTS = { createdAt: 'createdAt', name: 'adminName', email: 'email', level: 'adminLevel', lastLogin: 'lastLoginAt' };

export const listAdmins = catchAsync(async (req, res) => {
    const filter = { role: 'admin' };
    if (['super', 'support', 'finance'].includes(req.query.level)) filter.adminLevel = req.query.level;
    if (req.query.status === 'active') filter.$and = [{ $or: [{ adminStatus: { $exists: false } }, { adminStatus: 'active' }] }];
    else if (['inactive', 'suspended'].includes(req.query.status)) filter.adminStatus = req.query.status;
    if (req.query.q) {
        const rx = new RegExp(escapeRx(String(req.query.q).slice(0, 100)), 'i');
        filter.$or = [{ adminName: rx }, { email: rx }];
    }
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
    const sortKey = SORTS[req.query.sort] ?? 'createdAt';
    const dir = req.query.order === 'desc' ? -1 : 1;

    const [rows, total] = await Promise.all([
        User.find(filter).sort({ [sortKey]: dir, _id: 1 }).skip((page - 1) * limit).limit(limit).lean(),
        User.countDocuments(filter),
    ]);

    // "Relevant activity": the latest recorded action each admin took.
    const ids = rows.map((r) => r._id);
    const latest = ids.length
        ? await AdminAuditLog.aggregate([
            { $match: { actor: { $in: ids } } },
            { $sort: { createdAt: -1 } },
            { $group: { _id: '$actor', action: { $first: '$action' }, at: { $first: '$createdAt' } } },
        ])
        : [];
    const byActor = new Map(latest.map((l) => [String(l._id), { action: l.action, at: l.at }]));

    ok(res, rows.map((r) => ({ ...adminView(r), lastActivity: byActor.get(String(r._id)) ?? null })),
        { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) });
});

export const getAdmin = catchAsync(async (req, res) => {
    const target = await User.findOne({ _id: req.params.id, role: 'admin' }).lean();
    if (!target) throw ApiError.notFound('Admin not found');
    const [activity, roleRequests] = await Promise.all([
        // Their own actions, and actions taken on their account. Focused, not the full audit module.
        AdminAuditLog.find({ $or: [{ actor: target._id }, { entityId: target._id }] })
            .sort({ createdAt: -1 }).limit(20).lean(),
        AdminRoleRequest.find({ requester: target._id }).sort({ createdAt: -1 }).limit(20).lean(),
    ]);
    ok(res, {
        ...adminView(target),
        activity: activity.map((a) => ({ id: String(a._id), action: a.action, at: a.createdAt,
            byThisAdmin: String(a.actor) === String(target._id), before: a.before ?? null, after: a.after ?? null })),
        roleRequests,
    });
});

/* ───────────────────────────── edit + status ───────────────────────────── */

export const updateAdminSchema = z.object({
    name: z.string().trim().min(2).max(100).optional(),
    phone: z.string().trim().max(20).optional(),
}).strict().refine((b) => b.name !== undefined || b.phone !== undefined, { message: 'Nothing to update' });

/** Only name and phone. Email, level and status have their own controlled paths. */
export const updateAdmin = catchAsync(async (req, res) => {
    const target = await User.findOne({ _id: req.params.id, role: 'admin' });
    if (!target) throw ApiError.notFound('Admin not found');
    const before = { name: target.adminName ?? null, phone: target.phone ?? null };

    if (req.body.name !== undefined) target.adminName = req.body.name;
    if (req.body.phone !== undefined) {
        if (!isValidPhone(req.body.phone)) throw ApiError.badRequest('Enter a valid phone number.');
        const phone = toE164(req.body.phone);
        const dup = await User.findOne({ phone, _id: { $ne: target._id } }).select('_id').lean();
        if (dup) throw new ApiError(409, 'ADMIN_DUPLICATE', 'That phone number is already registered.');
        target.phone = phone;
    }
    await target.save();
    await recordAudit({ actor: req.auth.sub, action: 'admin.update', entityType: 'User', entityId: target._id,
        before, after: { name: target.adminName ?? null, phone: target.phone ?? null }, ip: req.ip });
    ok(res, adminView(target));
});

export const setStatusSchema = z.object({
    status: z.enum(['active', 'inactive', 'suspended']),
}).strict();

export const setAdminStatus = catchAsync(async (req, res) => {
    const target = await User.findOne({ _id: req.params.id, role: 'admin' });
    if (!target) throw ApiError.notFound('Admin not found');
    if (String(target._id) === String(req.auth.sub)) {
        throw new ApiError(403, 'ADMIN_SELF_STATUS', 'You cannot change the status of your own account.');
    }
    const next = req.body.status;
    const was = target.adminStatus ?? 'active';
    if (was === next) throw ApiError.conflict(`This admin is already ${next}.`);

    // Never leave the platform without a Super Admin who can sign in.
    if (target.adminLevel === 'super' && next !== 'active' && was === 'active') {
        const supers = await activeSupers();
        const others = supers.filter((s) => String(s._id) !== String(target._id));
        if (others.length === 0) {
            throw new ApiError(409, 'LAST_SUPER_ADMIN', 'This is the last active Super Admin and cannot be deactivated.');
        }
    }

    target.adminStatus = next;
    // Ending sessions: refresh tokens of a closed account stop working at once.
    if (next !== 'active') target.tokenVersion = (target.tokenVersion ?? 0) + 1;
    await target.save();
    await recordAudit({ actor: req.auth.sub,
        action: next === 'active' ? 'admin.activate' : next === 'suspended' ? 'admin.suspend' : 'admin.deactivate',
        entityType: 'User', entityId: target._id, before: { status: was }, after: { status: next }, ip: req.ip });
    await notify(target.email, `Your Marqueiver admin account is now ${next}`,
        `<p>Hello ${esc(target.adminName ?? '')},</p><p>Your admin account status was changed to <b>${esc(next)}</b> by a Super Admin.</p>`);
    ok(res, adminView(target));
});

/* ───────────────────────────── create admin ────────────────────────────── */

export const startCreateSchema = z.object({
    name: z.string().trim().min(2).max(100),
    email: z.string().trim().toLowerCase().email().max(200),
    phone: z.string().trim().min(6).max(20),
    // Super Admin is deliberately not creatable here.
    adminLevel: z.enum(['support', 'finance']),
}).strict();

/**
 * Step 1: validate, then email a code to the *creating* Super Admin's verified
 * address. Nothing is created yet. The code is never returned to the client.
 */
export const startCreateAdmin = catchAsync(async (req, res) => {
    const b = req.body;
    if (!isValidPhone(b.phone)) throw ApiError.badRequest('Enter a valid phone number.');
    const phone = toE164(b.phone);

    const dup = await User.findOne({ $or: [{ email: b.email }, { phone }] }).select('email phone').lean();
    if (dup) {
        throw new ApiError(409, 'ADMIN_DUPLICATE',
            dup.email === b.email ? 'That email is already registered.' : 'That phone number is already registered.');
    }

    const actor = await User.findById(req.auth.sub).select('email emailVerified').lean();
    if (!actor?.email || !actor.emailVerified) {
        throw new ApiError(409, 'ACTOR_EMAIL_UNVERIFIED',
            'Your own account needs a verified email address to receive the confirmation code.');
    }

    const existing = await AdminCreationChallenge.findOne({ actor: req.auth.sub, usedAt: { $exists: false } });
    if (existing) {
        const since = Date.now() - existing.lastSentAt.getTime();
        if (since < ADMIN_CREATE_OTP_RESEND_COOLDOWN_MS) {
            const wait = Math.ceil((ADMIN_CREATE_OTP_RESEND_COOLDOWN_MS - since) / 1000);
            throw new ApiError(429, 'ADMIN_OTP_COOLDOWN', `Please wait ${wait}s before requesting another code.`,
                { retryAfterSeconds: wait });
        }
    }

    const code = sixDigits();
    // Send first: a code that was never delivered must not become a live challenge.
    await sendEmail(actor.email, 'Confirm creating an admin account',
        `<p>Your Marqueiver admin verification code is <strong style="font-size:20px;letter-spacing:3px">${code}</strong>.</p>`
        + `<p>It expires in 5 minutes and confirms creating a <b>${esc(LABEL[b.adminLevel])}</b> account for ${esc(b.name)}. `
        + 'If this was not you, ignore this email and tell the team.</p>');

    await AdminCreationChallenge.deleteMany({ actor: req.auth.sub });
    const challenge = await AdminCreationChallenge.create({
        actor: req.auth.sub,
        payload: { name: b.name, email: b.email, phone, adminLevel: b.adminLevel },
        codeHash: await bcrypt.hash(code, 8),
        expiresAt: new Date(Date.now() + ADMIN_CREATE_OTP_TTL_MS),
    });

    await recordAudit({ actor: req.auth.sub, action: 'admin.create_otp_sent', entityType: 'User',
        entityId: req.auth.sub, after: { forEmail: b.email, adminLevel: b.adminLevel }, ip: req.ip });

    ok(res, { challengeId: challenge.id, expiresAt: challenge.expiresAt,
        resendAfterSeconds: ADMIN_CREATE_OTP_RESEND_COOLDOWN_MS / 1000 }, undefined, 201);
});

export const confirmCreateSchema = z.object({
    challengeId: z.string().min(8).max(40),
    code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code'),
}).strict();

/** Step 2: verify the code, create the account, email a temporary password. */
export const confirmCreateAdmin = catchAsync(async (req, res) => {
    const ch = await AdminCreationChallenge.findOne({ _id: req.body.challengeId, actor: req.auth.sub });
    if (!ch || ch.usedAt) throw new ApiError(400, 'ADMIN_OTP_INVALID', 'This verification is no longer valid. Start again.');
    if (ch.expiresAt.getTime() <= Date.now()) {
        throw new ApiError(400, 'ADMIN_OTP_EXPIRED', 'That code has expired. Request a new one.');
    }
    if (ch.attempts >= ADMIN_CREATE_OTP_MAX_ATTEMPTS) {
        throw new ApiError(429, 'ADMIN_OTP_LOCKED', 'Too many incorrect attempts. Start again.');
    }

    if (!(await bcrypt.compare(req.body.code, ch.codeHash))) {
        ch.attempts += 1;
        await ch.save();
        throw new ApiError(400, 'ADMIN_OTP_WRONG', 'That code is not correct.',
            { attemptsLeft: Math.max(0, ADMIN_CREATE_OTP_MAX_ATTEMPTS - ch.attempts) });
    }

    // Burn the challenge before creating anything: a double submit must not
    // create two accounts or reuse a code.
    const claimed = await AdminCreationChallenge.findOneAndUpdate(
        { _id: ch._id, usedAt: { $exists: false } }, { usedAt: new Date() }, { new: true });
    if (!claimed) throw new ApiError(409, 'ADMIN_OTP_USED', 'This verification was already used.');

    const p = ch.payload;
    const dup = await User.findOne({ $or: [{ email: p.email }, { phone: p.phone }] }).select('_id').lean();
    if (dup) throw new ApiError(409, 'ADMIN_DUPLICATE', 'That email or phone was registered in the meantime.');

    const temp = generateTempPassword();
    const user = new User({
        role: 'admin', adminLevel: p.adminLevel, adminName: p.name, email: p.email, phone: p.phone,
        emailVerified: true, emailVerifiedAt: new Date(), authProviders: ['email'],
        adminApprovalStatus: 'approved', adminStatus: 'active', adminCreatedBy: req.auth.sub,
        mustChangePassword: true, tempPasswordExpiresAt: new Date(Date.now() + TEMP_PASSWORD_TTL_MS),
    });
    await user.setPassword(temp);
    await user.save();

    try {
        await sendCredentials(user, temp);
    } catch (err) {
        // The account exists but its owner cannot sign in. Say so plainly and let
        // a Super Admin send new credentials, instead of claiming delivery.
        logger.warn('Admin created but credentials email failed', { adminId: user.id });
        await recordAudit({ actor: req.auth.sub, action: 'admin.create', entityType: 'User', entityId: user._id,
            after: { adminLevel: user.adminLevel, credentialsEmailed: false }, ip: req.ip });
        throw new ApiError(502, 'ADMIN_CREATED_EMAIL_FAILED',
            'The admin was created, but the sign-in email could not be sent. Use "Send new credentials" to try again.',
            { adminId: user.id });
    }

    await recordAudit({ actor: req.auth.sub, action: 'admin.create', entityType: 'User', entityId: user._id,
        after: { adminLevel: user.adminLevel, credentialsEmailed: true }, ip: req.ip });
    ok(res, adminView(user), undefined, 201);
});

async function sendCredentials(user, temp) {
    const hours = Math.round(TEMP_PASSWORD_TTL_MS / 3_600_000);
    await sendEmail(user.email, 'Your Marqueiver admin account',
        `<p>Hello ${esc(user.adminName ?? '')},</p>`
        + `<p>A <b>${esc(LABEL[user.adminLevel])}</b> account was created for you.</p>`
        + `<p>Email: ${esc(user.email)}<br/>Temporary password: <strong>${esc(temp)}</strong></p>`
        + `<p>It is valid for ${hours} hours. You will be asked to choose your own password the first time you sign in.</p>`);
}

/** Super Admin regenerates a lost or expired temporary password. */
export const resetAdminCredentials = catchAsync(async (req, res) => {
    const target = await User.findOne({ _id: req.params.id, role: 'admin' });
    if (!target) throw ApiError.notFound('Admin not found');
    if (String(target._id) === String(req.auth.sub)) {
        throw new ApiError(403, 'ADMIN_SELF_RESET', 'Change your own password from your account instead.');
    }
    if (target.adminLevel === 'super') {
        throw new ApiError(403, 'SUPER_ADMIN_PROTECTED', 'Super Admin credentials use the protected recovery procedure.');
    }
    const temp = generateTempPassword();
    await target.setPassword(temp);
    target.mustChangePassword = true;
    target.tempPasswordExpiresAt = new Date(Date.now() + TEMP_PASSWORD_TTL_MS);
    target.tokenVersion = (target.tokenVersion ?? 0) + 1;   // their old sessions end
    await target.save();
    await recordAudit({ actor: req.auth.sub, action: 'admin.reset_credentials', entityType: 'User',
        entityId: target._id, ip: req.ip });
    try {
        await sendCredentials(target, temp);
    } catch {
        throw new ApiError(502, 'ADMIN_CREDENTIALS_EMAIL_FAILED',
            'New credentials were generated, but the email could not be sent. Try again.');
    }
    ok(res, { sent: true });
});

/* ──────────────────────────── role-change requests ─────────────────────── */

export const roleRequestSchema = z.object({
    requestedLevel: z.enum(['support', 'finance']),
    reason: z.string().trim().min(10).max(1000),
}).strict();

/** The caller is always the requester. Super Admins have nothing to request. */
export const submitRoleRequest = catchAsync(async (req, res) => {
    const me = await User.findById(req.auth.sub).select('adminLevel adminName email').lean();
    if (!me || me.adminLevel === 'super') throw ApiError.forbidden('Super Admins cannot request a role change.');
    if (me.adminLevel === req.body.requestedLevel) throw ApiError.badRequest('You already have that admin type.');
    if (await AdminRoleRequest.exists({ requester: req.auth.sub, status: 'PENDING' })) {
        throw ApiError.conflict('You already have a pending role-change request.');
    }
    const doc = await AdminRoleRequest.create({ requester: req.auth.sub, currentLevel: me.adminLevel,
        requestedLevel: req.body.requestedLevel, reason: req.body.reason });
    await recordAudit({ actor: req.auth.sub, action: 'admin.role_request', entityType: 'User',
        entityId: req.auth.sub, before: { adminLevel: me.adminLevel }, after: { requestedLevel: doc.requestedLevel }, ip: req.ip });

    for (const s of await activeSupers()) {
        await notify(s.email, 'A role-change request needs review',
            `<p>${esc(me.adminName ?? me.email)} asked to move from <b>${esc(LABEL[me.adminLevel])}</b> to `
            + `<b>${esc(LABEL[doc.requestedLevel])}</b>. Review it in Admin Management.</p>`);
    }
    await notify(me.email, 'Your role-change request was submitted',
        '<p>Your request was submitted and is waiting for a Super Admin. Your current access is unchanged.</p>');
    ok(res, doc, undefined, 201);
});

export const myRoleRequests = catchAsync(async (req, res) => {
    ok(res, await AdminRoleRequest.find({ requester: req.auth.sub }).sort({ createdAt: -1 }).limit(50).lean());
});

export const cancelMyRoleRequest = catchAsync(async (req, res) => {
    const doc = await AdminRoleRequest.findOneAndUpdate(
        { _id: req.params.id, requester: req.auth.sub, status: 'PENDING' },
        { status: 'CANCELLED', decidedAt: new Date() }, { new: true });
    if (!doc) throw ApiError.notFound('No pending request of yours with that id.');
    await recordAudit({ actor: req.auth.sub, action: 'admin.role_request_cancelled', entityType: 'User',
        entityId: req.auth.sub, ip: req.ip });
    ok(res, doc);
});

export const listRoleRequests = catchAsync(async (req, res) => {
    const filter = ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'].includes(String(req.query.status).toUpperCase())
        ? { status: String(req.query.status).toUpperCase() } : {};
    const rows = await AdminRoleRequest.find(filter).sort({ createdAt: -1 }).limit(200)
        .populate('requester', 'adminName email adminLevel').populate('reviewer', 'adminName email').lean();
    ok(res, rows);
});

export const decideRoleRequestSchema = z.object({
    decision: z.enum(['approved', 'rejected']),
    note: z.string().trim().max(1000).optional(),
}).strict();

export const decideRoleRequest = catchAsync(async (req, res) => {
    const found = await AdminRoleRequest.findById(req.params.id);
    if (!found) throw ApiError.notFound('Request not found');
    if (found.status !== 'PENDING') throw ApiError.conflict('This request has already been processed.');
    if (String(found.requester) === String(req.auth.sub)) throw ApiError.forbidden('You cannot decide your own request.');

    const status = req.body.decision === 'approved' ? 'APPROVED' : 'REJECTED';
    // Claim it atomically so two Super Admins cannot both decide.
    const doc = await AdminRoleRequest.findOneAndUpdate(
        { _id: found._id, status: 'PENDING' },
        { status, reviewer: req.auth.sub, reviewerNote: req.body.note, decidedAt: new Date() }, { new: true });
    if (!doc) throw ApiError.conflict('This request has already been processed.');

    const target = await User.findOne({ _id: doc.requester, role: 'admin' });
    let before = doc.currentLevel;
    if (status === 'APPROVED') {
        if (!target || target.adminLevel === 'super') {
            await AdminRoleRequest.updateOne({ _id: doc._id }, { status: 'PENDING', $unset: { reviewer: 1, decidedAt: 1 } });
            throw ApiError.conflict('The requesting admin cannot be moved.');
        }
        before = target.adminLevel;
        target.adminLevel = doc.requestedLevel;
        // Their next request reads the new level live; this also retires old refresh tokens.
        target.tokenVersion = (target.tokenVersion ?? 0) + 1;
        await target.save();
    }
    await recordAudit({ actor: req.auth.sub, action: `admin.role_request_${req.body.decision}`,
        entityType: 'User', entityId: doc.requester, before: { adminLevel: before },
        after: { adminLevel: status === 'APPROVED' ? doc.requestedLevel : before }, ip: req.ip });
    await notify(target?.email, `Your role-change request was ${req.body.decision}`,
        `<p>Your request to become <b>${esc(LABEL[doc.requestedLevel])}</b> was <b>${esc(req.body.decision)}</b>.</p>`
        + (req.body.note ? `<p>Note: ${esc(req.body.note)}</p>` : '')
        + (status === 'APPROVED' ? '<p>Your new access applies the next time you sign in.</p>' : '<p>Your access is unchanged.</p>'));
    ok(res, doc);
});