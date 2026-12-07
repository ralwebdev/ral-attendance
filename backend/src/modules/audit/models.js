import mongoose from 'mongoose';
const { Schema } = mongoose;

const headSchema = new Schema({ key: { type: String, required: true, unique: true }, sequence: { type: Number, required: true }, hash: { type: String, required: true } }, { collection: 'settings', versionKey: false });
const auditSchema = new Schema({
  sequence: { type: Number, required: true, unique: true },
  actorId: { type: Schema.Types.ObjectId, required: true },
  subjectId: { type: Schema.Types.ObjectId, required: true },
  sessionId: { type: Schema.Types.ObjectId, required: true },
  action: { type: String, required: true },
  payload: { type: Schema.Types.Mixed, required: true },
  serverTimestamp: { type: Date, required: true },
  prevHash: { type: String, required: true },
  hash: { type: String, required: true },
  schemaVersion: { type: Number, required: true },
  keyVersion: { type: Number, required: true }
}, { collection: 'audit_logs', versionKey: false, minimize: false });
auditSchema.pre('save', function () { if (!this.isNew) throw new Error('Audit logs are append-only'); });
for (const operation of ['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'deleteOne', 'deleteMany', 'findOneAndDelete', 'findOneAndReplace']) {
  auditSchema.pre(operation, function () { throw new Error('Audit logs are append-only'); });
}
auditSchema.index({ sessionId: 1, sequence: 1 });
export const AuditHead = mongoose.models.AuditHead || mongoose.model('AuditHead', headSchema);
export const AuditLog = mongoose.models.AuditLog || mongoose.model('AuditLog', auditSchema);
export const auditModels = [AuditHead, AuditLog];
