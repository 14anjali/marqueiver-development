import { Schema, model } from 'mongoose';

/**
 * The pending half of "Add Admin" (Open Decisions §3). The new admin's details
 * wait here until the creating Super Admin proves control of their own email
 * with a code; only then is the account created.
 *
 * The code is stored hashed and is never logged. Attempts are capped per
 * challenge so a stolen session cannot guess its way through a six-digit space.
 */
const schema = new Schema({
    actor: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    payload: {
        name: { type: String, required: true },
        email: { type: String, required: true },
        phone: { type: String, required: true },
        adminLevel: { type: String, enum: ['support', 'finance'], required: true },
    },
    codeHash: { type: String, required: true },
    expiresAt: { type: Date, required: true },
    attempts: { type: Number, default: 0 },
    lastSentAt: { type: Date, default: Date.now },
    usedAt: Date,
}, { timestamps: true });

schema.index({ expiresAt: 1 }, { expireAfterSeconds: 3600 });

export const AdminCreationChallenge = model('AdminCreationChallenge', schema);