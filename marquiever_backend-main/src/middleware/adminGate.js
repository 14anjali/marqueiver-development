import { ApiError } from '../utils/apiError.js';
import { User } from '../models/index.js';

/**
 * Admin account-state gates, applied after `authenticate`, `requireRole('admin')`
 * and `requireApprovedAdmin` (all unchanged).
 *
 * Two gates rather than one, because a first-login admin must still be able to
 * reach exactly two routes — "who am I" and "change my password" — while
 * everything else stays closed to them.
 *
 *   adminActive              the account is not deactivated; the level used for
 *                            every later check is the database's, not the token's
 *   requirePasswordChanged   a temporary password has been replaced
 */

/**
 * Refuses a deactivated admin on the very next request, and replaces whatever
 * level the token claims with the one stored — so a demotion applies at once
 * and a stale or forged claim is never what `requireAdminLevel` compares against.
 */
export const adminActive = async (req, _res, next) => {
  try {
    const user = await User.findById(req.auth.sub)
      .select('adminLevel adminStatus mustChangePassword tempPasswordExpiresAt').lean();
    if (!user) return next(ApiError.unauthorized('Account not found'));
    // Absent reads as active; anything else (inactive, suspended) is closed.
    if (user.adminStatus && user.adminStatus !== 'active') {
      return next(new ApiError(403, 'ADMIN_INACTIVE', 'This admin account is not active.'));
    }
    // A temporary password that was never replaced stops working when it lapses.
    if (user.mustChangePassword && user.tempPasswordExpiresAt
        && new Date(user.tempPasswordExpiresAt).getTime() <= Date.now()) {
      return next(new ApiError(403, 'ADMIN_TEMP_PASSWORD_EXPIRED',
        'Your temporary password has expired. Ask a Super Admin to send new credentials.'));
    }
    req.auth.adminLevel = user.adminLevel;
    req.adminState = { mustChangePassword: Boolean(user.mustChangePassword) };
    return next();
  } catch (err) {
    return next(err);
  }
};

/** A temporary password opens nothing but the screen that replaces it. */
export const requirePasswordChanged = (req, _res, next) => {
  if (req.adminState?.mustChangePassword) {
    return next(new ApiError(403, 'ADMIN_PASSWORD_CHANGE_REQUIRED',
      'Choose a new password before continuing.'));
  }
  return next();
};