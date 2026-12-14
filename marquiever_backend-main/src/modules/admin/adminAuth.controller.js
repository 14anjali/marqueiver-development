import { z } from 'zod';
import { catchAsync, ApiError } from '../../utils/apiError.js';
import { ok } from '../../utils/respond.js';
import { User } from '../../models/index.js';
import { recordAudit } from '../../middleware/audit.js';
import { issueTokens } from '../auth/auth.service.js';

/**
 * Admin session endpoints (Module 01). Both sit behind `adminActive` but not
 * behind `requirePasswordChanged`: they are how a first-login admin learns they
 * must change their password, and how they do it.
 */

/** Who the server says this admin is. The client asserts nothing. */
export const adminSession = catchAsync(async (req, res) => {
  const user = await User.findById(req.auth.sub);
  if (!user) throw ApiError.unauthorized('Account not found');
  ok(res, {
    user: {
      id: user.id,
      role: user.role,
      email: user.email ?? null,
      adminLevel: user.adminLevel,
      adminStatus: user.adminStatus ?? 'active',
      mustChangePassword: Boolean(user.mustChangePassword),
    },
  });
});

/** One rule for a password an admin chooses. */
export const passwordPolicy = z.string().min(10).max(128)
  .refine((v) => /[a-z]/.test(v) && /[A-Z]/.test(v) && /\d/.test(v) && /[^A-Za-z0-9]/.test(v),
    'Use upper and lower case letters, a number and a symbol.');

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: passwordPolicy,
}).strict();

/**
 * Replace the password, clear the forced-change flag, end every other session
 * (the existing `tokenVersion` mechanism) and return a fresh pair so the browser
 * that made the change stays signed in.
 */
export const adminChangePassword = catchAsync(async (req, res) => {
  const user = await User.findById(req.auth.sub);
  if (!user || user.role !== 'admin') throw ApiError.forbidden();

  if (!(await user.checkPassword(req.body.currentPassword))) {
    throw new ApiError(400, 'CURRENT_PASSWORD_WRONG', 'Your current password is not correct.');
  }
  if (await user.checkPassword(req.body.newPassword)) {
    throw ApiError.badRequest('Choose a password different from the current one.');
  }

  await user.setPassword(req.body.newPassword);
  user.mustChangePassword = false;
  user.tempPasswordExpiresAt = undefined;
  user.tokenVersion = (user.tokenVersion ?? 0) + 1;
  await user.save();

  await recordAudit({
    actor: user._id, action: 'admin.password_changed',
    entityType: 'User', entityId: user._id, ip: req.ip,
  });

  ok(res, {
    user: {
      id: user.id, role: user.role, email: user.email ?? null,
      adminLevel: user.adminLevel, adminStatus: user.adminStatus ?? 'active',
      mustChangePassword: false,
    },
    ...issueTokens(user),
  });
});