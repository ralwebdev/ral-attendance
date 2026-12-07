import mongoose from 'mongoose';
const schema = new mongoose.Schema({
  actorId: { type: mongoose.Schema.Types.ObjectId, required: true },
  key: { type: String, required: true },
  requestHash: { type: String, required: true },
  response: { type: mongoose.Schema.Types.Mixed, required: true }
}, { collection: 'idempotency_receipts', timestamps: true });
schema.index({ actorId: 1, key: 1 }, { unique: true });
export const IdempotencyReceipt = mongoose.models.IdempotencyReceipt || mongoose.model('IdempotencyReceipt', schema);
