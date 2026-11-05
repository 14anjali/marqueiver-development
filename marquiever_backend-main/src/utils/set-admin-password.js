/**
 * Set an administrator's password.
 *
 * ── Why this exists ─────────────────────────────────────────────────────────
 *
 * Nothing in the product can currently produce an admin who has a password.
 * `POST /admin/team/invite` creates the account and sets none; `POST
 * /admin/bootstrap` creates the first super admin, also without one, and returns
 * 404 in production anyway. So the moment admin sign-in became email and
 * password, there was no way to obtain a usable admin account — the login flow
 * could not be tested, and on a production deployment nobody could get in at
 * all.
 *
 * This closes that. It is an operational script, not a product flow: there is no
 * route, no UI and no way to reach it from the internet. The invite and
 * set-password exchange that replaces it for day-to-day use is a separate piece
 * of work and is not started here.
 *
 * ── What it will not do ─────────────────────────────────────────────────────
 *
 * It refuses to touch an account that is not already an administrator. Giving a
 * creator or a brand a password would create exactly the thing the login route
 * is built to prevent — a password-authenticated account that is not an admin —
 * and a script that can do it by accident is how that happens.
 *
 * Creating a NEW admin is possible, and deliberately requires `--create` and an
 * explicit level, so that a typo in an email address produces a refusal rather
 * than a silent second super admin.
 *
 *   node src/utils/set-admin-password.js --email a@b.com --password '…'
 *   node src/utils/set-admin-password.js --email a@b.com --password '…' --create --level super
 *
 * The password is read from the argument list, so it will be in the shell
 * history of whoever runs it. That is acceptable for a one-off bootstrap on a
 * machine an operator controls, and it is a reason to change the password
 * through the product once the invite flow exists.
 */
import { connectDb, disconnectDb } from '../config/db.js';
import { logger } from '../config/logger.js';
import { User } from '../models/index.js';

const LEVELS = ['super', 'support', 'finance'];

/** Minimum length. A floor, not a complexity ritual — see the architecture note. */
const MIN_PASSWORD = 12;

function arg(name) {
    const i = process.argv.indexOf(`--${name}`);
    return i > -1 ? process.argv[i + 1] : undefined;
}
const has = (name) => process.argv.includes(`--${name}`);

async function main() {
    const email = String(arg('email') ?? '').trim().toLowerCase();
    const password = arg('password') ?? '';
    const create = has('create');
    const level = arg('level');

    if (!email || !password) {
        throw new Error(
            'Usage: --email <address> --password <password> [--create --level super|support|finance]',
        );
    }
    if (password.length < MIN_PASSWORD) {
        throw new Error(`The password must be at least ${MIN_PASSWORD} characters.`);
    }

    await connectDb();

    let user = await User.findOne({ email });

    if (!user) {
        if (!create) {
            throw new Error(
                `No account for ${email}. Pass --create --level <super|support|finance> to make one.`,
            );
        }
        if (!LEVELS.includes(level)) {
            throw new Error(`--level must be one of: ${LEVELS.join(', ')}`);
        }
        user = new User({
            email,
            emailVerified: true,
            emailVerifiedAt: new Date(),
            role: 'admin',
            adminLevel: level,
            adminApprovalStatus: 'approved',
        });
        logger.info(`Creating a new ${level} admin for ${email}`);
    } else {
        /*
          The refusal that matters. An existing creator or brand must never
          acquire a password: the login route is built so that no non-admin
          account can authenticate that way, and this script is the only thing
          that could undermine it.
        */
        if (user.role !== 'admin') {
            throw new Error(
                `${email} is a ${user.role} account, not an admin. Refusing — a password on a `
                + 'non-admin account would defeat the reason admin login is a separate route.',
            );
        }
        if (user.deletedAt) {
            throw new Error(`${email} has been deleted. Refusing.`);
        }
        if (level && level !== user.adminLevel) {
            if (!LEVELS.includes(level)) throw new Error(`--level must be one of: ${LEVELS.join(', ')}`);
            logger.warn(`Changing the level for ${email}: ${user.adminLevel} → ${level}`);
            user.adminLevel = level;
        }
        logger.info(`Setting the password for the existing ${user.adminLevel} admin ${email}`);
    }

    await user.setPassword(password);
    await user.save();

    logger.info('Done.');
    logger.info(`  email : ${user.email}`);
    logger.info(`  level : ${user.adminLevel}`);
    logger.info('  This account can now sign in at POST /api/auth/admin/login.');
}

/* Run directly, never on import. */
if (process.argv[1]?.endsWith('set-admin-password.js')) {
    try {
        await main();
    } catch (err) {
        logger.error(err.message);
        process.exitCode = 1;
    } finally {
        await disconnectDb().catch(() => {});
    }
}