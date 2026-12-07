import { createHash } from 'node:crypto';
import { AuditHead, AuditLog } from './models.js';

export const GENESIS_HASH = '0'.repeat(64);

// Only JSON-safe values are accepted. Sorting keys recursively makes byte serialization stable.
export function canonicalJson(value) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number' && Number.isFinite(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`;
  throw new Error('Audit payload must contain only JSON-safe values');
}

export async function initializeAuditHead() {
  if (!await AuditHead.exists({ key: 'audit_head' }) && await AuditLog.exists({})) throw new Error('Audit head missing for existing audit records');
  await AuditHead.updateOne({ key: 'audit_head' }, { $setOnInsert: { sequence: 0, hash: GENESIS_HASH } }, { upsert: true });
}

// Must run inside the same MongoDB transaction as the change being audited.
export async function appendAudit({ actorId, subjectId, sessionId, action, payload, serverTimestamp }, session) {
  if (!session?.inTransaction()) throw new Error('Audit append requires a transaction');
  if (!actorId || !subjectId || !sessionId || typeof action !== 'string' || !action || !(serverTimestamp instanceof Date) || Number.isNaN(serverTimestamp.valueOf())) throw new Error('Invalid audit event');
  const head = await AuditHead.findOne({ key: 'audit_head' }).session(session).lean();
  if (!head || !Number.isSafeInteger(head.sequence) || !/^[a-f0-9]{64}$/.test(head.hash)) throw new Error('Audit head is missing or invalid');
  const entry = { sequence: head.sequence + 1, actorId: String(actorId), subjectId: String(subjectId), sessionId: String(sessionId), action, payload, serverTimestamp: serverTimestamp.toISOString(), prevHash: head.hash, schemaVersion: 1, keyVersion: 0 };
  const hash = createHash('sha256').update(canonicalJson(entry), 'utf8').digest('hex');
  const update = await AuditHead.updateOne({ _id: head._id, sequence: head.sequence, hash: head.hash }, { $set: { sequence: entry.sequence, hash } }, { session });
  if (update.modifiedCount !== 1) throw new Error('Audit head changed concurrently');
  const [record] = await AuditLog.create([{ ...entry, serverTimestamp, hash }], { session });
  return { sequence: record.sequence, hash };
}
