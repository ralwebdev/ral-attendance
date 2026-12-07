import { createHash, createPublicKey, verify as verifySignature } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import mongoose from 'mongoose';
import { z } from 'zod';
import { AuditHead, AuditLog } from './models.js';
import { canonicalJson, GENESIS_HASH } from './service.js';

const payloadSchema = z.object({ version: z.literal(1), algorithm: z.literal('Ed25519'), sequence: z.number().int().nonnegative().safe(), hash: z.string().regex(/^[a-f0-9]{64}$/), createdAt: z.iso.datetime(), keyId: z.string().regex(/^[A-Za-z0-9._-]{1,80}$/) }).strict();
const checkpointSchema = z.object({ payload: payloadSchema, signature: z.string().regex(/^[A-Za-z0-9+/]{86}==$/) }).strict();
async function limitedFile(path) { const info = await stat(path); if (!info.isFile() || info.size > 16384) throw new Error('Invalid external file'); return readFile(path, 'utf8'); }
export async function readCheckpoint(env = process.env) {
  const file = env.AUDIT_CHECKPOINT_PATH, publicKeyFile = env.AUDIT_CHECKPOINT_PUBLIC_KEY_PATH;
  if (!file && !publicKeyFile) return { status: 'UNCONFIGURED' };
  if (!file || !publicKeyFile || !/^\d+$/.test(env.AUDIT_CHECKPOINT_MIN_SEQUENCE || '')) return { status: 'UNAVAILABLE' };
  const minSequence = Number(env.AUDIT_CHECKPOINT_MIN_SEQUENCE);
  if (!Number.isSafeInteger(minSequence) || minSequence < 0) return { status: 'UNAVAILABLE' };
  let json, keyText;
  try { [json, keyText] = await Promise.all([limitedFile(file), limitedFile(publicKeyFile)]); } catch { return { status: 'UNAVAILABLE' }; }
  let checkpoint;
  try { checkpoint = checkpointSchema.parse(JSON.parse(json)); } catch { return { status: 'INVALID_CHECKPOINT' }; }
  try {
    const key = createPublicKey(keyText);
    if (key.asymmetricKeyType !== 'ed25519') return { status: 'INVALID_SIGNATURE' };
    const signature = Buffer.from(checkpoint.signature, 'base64');
    if (!verifySignature(null, Buffer.from(canonicalJson(checkpoint.payload), 'utf8'), key, signature)) return { status: 'INVALID_SIGNATURE' };
    if (checkpoint.payload.sequence < minSequence) return { status: 'ROLLBACK_DETECTED', sequence: checkpoint.payload.sequence };
    return { status: 'SIGNED', ...checkpoint.payload };
  } catch { return { status: 'UNAVAILABLE' }; }
}

// Snapshot isolation ensures the head and records are read at the same database point in time.
export async function verifyAuditChain(checkpoint = { status: 'UNCONFIGURED' }) {
  const dbSession = await mongoose.startSession();
  try {
    let result;
    await dbSession.withTransaction(async () => {
      const head = await AuditHead.findOne({ key: 'audit_head' }).session(dbSession).lean();
      if (!head || !Number.isSafeInteger(head.sequence) || head.sequence < 0 || !/^[a-f0-9]{64}$/.test(head.hash)) { result = { valid: false, status: 'INVALID_HEAD', verifiedThrough: 0 }; return; }
      let expected = 1, prior = GENESIS_HASH, anchorHash = checkpoint.sequence === 0 ? GENESIS_HASH : null;
      const rows = AuditLog.find({}).sort({ sequence: 1 }).session(dbSession).lean().cursor();
      for await (const row of rows) {
        if (!Number.isSafeInteger(row.sequence) || row.sequence !== expected) { result = { valid: false, status: 'SEQUENCE_GAP', verifiedThrough: expected - 1, failingSequence: row.sequence }; return; }
        if (row.prevHash !== prior) { result = { valid: false, status: 'LINK_MISMATCH', verifiedThrough: expected - 1, failingSequence: row.sequence }; return; }
        if (row.schemaVersion !== 1 || row.keyVersion !== 0 || !(row.serverTimestamp instanceof Date) || Number.isNaN(row.serverTimestamp.valueOf()) || !row.actorId || !row.subjectId || !row.sessionId || typeof row.action !== 'string' || !row.action) { result = { valid: false, status: 'INVALID_RECORD', verifiedThrough: expected - 1, failingSequence: row.sequence }; return; }
        let digest;
        try {
          const entry = { sequence: row.sequence, actorId: String(row.actorId), subjectId: String(row.subjectId), sessionId: String(row.sessionId), action: row.action, payload: row.payload, serverTimestamp: row.serverTimestamp.toISOString(), prevHash: row.prevHash, schemaVersion: row.schemaVersion, keyVersion: row.keyVersion };
          digest = createHash('sha256').update(canonicalJson(entry), 'utf8').digest('hex');
        } catch { result = { valid: false, status: 'INVALID_RECORD', verifiedThrough: expected - 1, failingSequence: row.sequence }; return; }
        if (digest !== row.hash) { result = { valid: false, status: 'HASH_MISMATCH', verifiedThrough: expected - 1, failingSequence: row.sequence }; return; }
        prior = row.hash; if (row.sequence === checkpoint.sequence) anchorHash = row.hash; expected++;
      }
      const verifiedThrough = expected - 1;
      if (head.sequence !== verifiedThrough || head.hash !== prior) { result = { valid: false, status: 'HEAD_MISMATCH', verifiedThrough, headSequence: head.sequence }; return; }
      if (['INVALID_SIGNATURE', 'INVALID_CHECKPOINT', 'ROLLBACK_DETECTED'].includes(checkpoint.status)) { result = { valid: false, status: checkpoint.status, verifiedThrough, headSequence: head.sequence }; return; }
      if (checkpoint.status === 'UNAVAILABLE') { result = { valid: null, status: 'CHECKPOINT_UNAVAILABLE', chainValid: true, verifiedThrough, headSequence: head.sequence }; return; }
      if (checkpoint.status === 'UNCONFIGURED') { result = { valid: null, status: 'UNANCHORED', chainValid: true, verifiedThrough, headSequence: head.sequence, headHash: head.hash }; return; }
      if (checkpoint.status !== 'SIGNED' || checkpoint.sequence > head.sequence || checkpoint.hash !== anchorHash) { result = { valid: false, status: 'CHECKPOINT_MISMATCH', verifiedThrough, headSequence: head.sequence, checkpointSequence: checkpoint.sequence }; return; }
      const tail = head.sequence - checkpoint.sequence;
      result = { valid: tail === 0 ? true : null, status: tail === 0 ? 'VERIFIED' : 'UNANCHORED_TAIL', chainValid: true, verifiedThrough, headSequence: head.sequence, headHash: head.hash, checkpointSequence: checkpoint.sequence, unanchoredEvents: tail, checkpointKeyId: checkpoint.keyId };
    }, { readConcern: { level: 'snapshot' }, readPreference: 'primary' });
    return result;
  } finally { await dbSession.endSession(); }
}
