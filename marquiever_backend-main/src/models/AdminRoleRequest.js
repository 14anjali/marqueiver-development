import { Schema, model } from 'mongoose';

/**
 * A Support or Finance admin's request to change their own admin type
 * (Admin requirements §5). Submitting one changes nothing: the type changes only
 * when a Super Admin approves it, and every decision stays on the record.
 */
const schema = new Schema({
    requester: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    currentLevel: { type: String, enum: ['super', 'support', 'finance'], required: true },
    requestedLevel: { type: String, enum: ['support', 'finance'], required: true },
    reason: { type: String, required: true, maxlength: 1000 },
    status: { type: String, enum: ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'], default: 'PENDING', index: true },
    reviewer: { type: Schema.Types.ObjectId, ref: 'User' },
    reviewerNote: { type: String, maxlength: 1000 },
    decidedAt: Date,
}, { timestamps: true });

export const AdminRoleRequest = model('AdminRoleRequest', schema);