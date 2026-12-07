import mongoose from 'mongoose';
import { createHash } from 'node:crypto';

const schema = new mongoose.Schema({ _id: String, totalHits: { type: Number, required: true }, resetTime: { type: Date, required: true } }, { collection: 'rate_limit_counters', versionKey: false });
schema.index({ resetTime: 1 }, { expireAfterSeconds: 0 });
export const RateLimitCounter = mongoose.models.RateLimitCounter || mongoose.model('RateLimitCounter', schema);

// Database-backed fixed windows. MongoDB failures are intentionally not bypassed.
export class MongoRateLimitStore {
  constructor(namespace) { this.namespace = namespace; this.localKeys = false; }
  init(options) { this.windowMs = options.windowMs; }
  key(value) { return createHash('sha256').update(`${this.namespace}:${value}`).digest('hex'); }
  async increment(value) {
    const _id = this.key(value);
    for (let attempt = 0; attempt < 5; attempt++) {
      const now = new Date();
      const current = await RateLimitCounter.findOneAndUpdate({ _id, resetTime: { $gt: now } }, { $inc: { totalHits: 1 } }, { new: true }).lean();
      if (current) return { totalHits: current.totalHits, resetTime: current.resetTime };
      const resetTime = new Date(now.getTime() + this.windowMs);
      const renewed = await RateLimitCounter.findOneAndUpdate({ _id, resetTime: { $lte: now } }, { $set: { totalHits: 1, resetTime } }, { new: true }).lean();
      if (renewed) return { totalHits: renewed.totalHits, resetTime: renewed.resetTime };
      try { const created = await RateLimitCounter.create({ _id, totalHits: 1, resetTime }); return { totalHits: created.totalHits, resetTime: created.resetTime }; }
      catch (error) { if (error.code !== 11000) throw error; }
    }
    throw new Error('Rate limit counter contention');
  }
  async decrement(value) { await RateLimitCounter.updateOne({ _id: this.key(value), totalHits: { $gt: 0 } }, { $inc: { totalHits: -1 } }); }
  async resetKey(value) { await RateLimitCounter.deleteOne({ _id: this.key(value) }); }
}
