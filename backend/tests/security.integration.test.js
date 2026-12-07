import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { generateKeyPairSync, sign, randomUUID, createHash } from 'node:crypto';
import { mkdtemp, writeFile, unlink, rmdir } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import express from 'express';
import rateLimit from 'express-rate-limit';
import { createApp } from '../src/app.js';
import { User, RefreshSession } from '../src/modules/auth/models.js';
import { auditModels, AuditLog, AuditHead } from '../src/modules/audit/models.js';
import { appendAudit, canonicalJson, initializeAuditHead } from '../src/modules/audit/service.js';
import { readCheckpoint, verifyAuditChain } from '../src/modules/audit/verification.js';
import { transact } from '../src/modules/scheduling/service.js';
import { MongoRateLimitStore, RateLimitCounter } from '../src/middlewares/rate-limit-store.js';
import { createClockHealth, parseChrony } from '../src/config/clock-health.js';
import { ensureIndexes } from '../src/config/indexes.js';
import { directoryModels } from '../src/modules/directory/models.js';
import { schedulingModels } from '../src/modules/scheduling/models.js';
import { issueModels } from '../src/modules/issues/models.js';
import { IdempotencyReceipt } from '../src/modules/attendance/models.js';

const uri = process.env.TEST_MONGODB_REPLICA_URI;
describe.skipIf(!uri)('audit verification and security', () => {
  const dbName = `ral_security_test_${randomUUID().replaceAll('-', '')}`;
  const config = { nodeEnv: 'test', appOrigin: 'http://localhost:5173' };
  const authConfig = { secret: 'test-secret-that-is-long-enough-for-jwt', accessSeconds: 300, refreshSeconds: 3600, resetSeconds: 300 };
  let directory, checkpointPath, publicPath, privateKey, payload, userId, sessionId, app;
  beforeAll(async () => {
    await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 10000 });
    await Promise.all([User.createIndexes(), RefreshSession.createIndexes(), RateLimitCounter.createIndexes(), ...auditModels.map(model => model.createIndexes())]); await initializeAuditHead();
    const passwordHash = await bcrypt.hash('security-password-123', 12);
    await User.create(['ADMIN', 'CEO', 'FACULTY', 'STUDENT'].map((role, i) => ({ userId: `U${i}`, name: `User ${i}`, emailNormalized: `u${i}@example.test`, passwordHash, role })));
    userId = new mongoose.Types.ObjectId(); sessionId = new mongoose.Types.ObjectId();
    for (const i of [1, 2]) await transact(session => appendAudit({ actorId: userId, subjectId: userId, sessionId, action: 'TEST', payload: { i }, serverTimestamp: new Date(`2026-12-07T00:00:0${i}.000Z`) }, session));
    const head = await AuditHead.findOne({ key: 'audit_head' }).lean();
    const keys = generateKeyPairSync('ed25519'); privateKey = keys.privateKey;
    directory = await mkdtemp(join(tmpdir(), 'ral-audit-test-')); checkpointPath = join(directory, 'checkpoint.json'); publicPath = join(directory, 'public.pem');
    await writeFile(publicPath, keys.publicKey.export({ type: 'spki', format: 'pem' }));
    payload = { version: 1, algorithm: 'Ed25519', sequence: head.sequence, hash: head.hash, createdAt: '2026-12-07T00:00:00.000Z', keyId: 'test-key' };
    await writeFile(checkpointPath, JSON.stringify({ payload, signature: sign(null, Buffer.from(canonicalJson(payload)), privateKey).toString('base64') }));
    app = createApp({ databaseReady: () => true, config, authConfig });
  });
  afterAll(async () => {
    if (mongoose.connection.readyState === 1 && mongoose.connection.name === dbName) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
    if (checkpointPath) await unlink(checkpointPath); if (publicPath) await unlink(publicPath); if (directory) await rmdir(directory);
  });
  const settings = () => ({ AUDIT_CHECKPOINT_PATH: checkpointPath, AUDIT_CHECKPOINT_PUBLIC_KEY_PATH: publicPath, AUDIT_CHECKPOINT_MIN_SEQUENCE: '2' });
  it('distinguishes unanchored, signed, and unanchored-tail states', async () => {
    const unanchored = await verifyAuditChain(); expect(unanchored.status).toBe('UNANCHORED'); expect(unanchored.valid).toBeNull();
    const checkpoint = await readCheckpoint(settings()); expect(checkpoint.status).toBe('SIGNED');
    expect((await verifyAuditChain(checkpoint)).status).toBe('VERIFIED');
    await transact(session => appendAudit({ actorId: userId, subjectId: userId, sessionId, action: 'NEW', payload: {}, serverTimestamp: new Date() }, session));
    const tail = await verifyAuditChain(checkpoint); expect(tail.status).toBe('UNANCHORED_TAIL'); expect(tail.valid).toBeNull(); expect(tail.unanchoredEvents).toBe(1);
  });
  it('detects changed records, deletions, changed heads, checkpoint signatures and rollback', async () => {
    const checkpoint = await readCheckpoint(settings());
    await expect(AuditLog.updateOne({ sequence: 2 }, { action: 'TAMPERED' })).rejects.toThrow('append-only');
    const original = await AuditLog.collection.findOne({ sequence: 2 });
    await AuditLog.collection.updateOne({ _id: original._id }, { $set: { action: 'TAMPERED' } });
    expect((await verifyAuditChain(checkpoint)).status).toBe('HASH_MISMATCH');
    await AuditLog.collection.updateOne({ _id: original._id }, { $set: { action: original.action } });
    await AuditLog.collection.deleteOne({ _id: original._id });
    expect((await verifyAuditChain(checkpoint)).status).toBe('SEQUENCE_GAP');
    await AuditLog.collection.insertOne(original);
    const head = await AuditHead.findOne({ key: 'audit_head' }).lean();
    await AuditHead.updateOne({ _id: head._id }, { hash: 'f'.repeat(64) });
    expect((await verifyAuditChain(checkpoint)).status).toBe('HEAD_MISMATCH');
    await AuditHead.updateOne({ _id: head._id }, { hash: head.hash });
    await writeFile(checkpointPath, JSON.stringify({ payload: { ...payload, hash: 'b'.repeat(64) }, signature: sign(null, Buffer.from(canonicalJson(payload)), privateKey).toString('base64') }));
    expect((await readCheckpoint(settings())).status).toBe('INVALID_SIGNATURE');
    await writeFile(checkpointPath, JSON.stringify({ payload, signature: sign(null, Buffer.from(canonicalJson(payload)), privateKey).toString('base64') }));
    expect((await readCheckpoint({ ...settings(), AUDIT_CHECKPOINT_MIN_SEQUENCE: '3' })).status).toBe('ROLLBACK_DETECTED');
  });
  it('detects a coherent database rewrite against the signed external checkpoint', async () => {
    const checkpoint = await readCheckpoint(settings());
    const second = await AuditLog.collection.findOne({ sequence: 2 }), third = await AuditLog.collection.findOne({ sequence: 3 });
    const head = await AuditHead.findOne({ key: 'audit_head' }).lean();
    const digest = row => createHash('sha256').update(canonicalJson({ sequence: row.sequence, actorId: String(row.actorId), subjectId: String(row.subjectId), sessionId: String(row.sessionId), action: row.action, payload: row.payload, serverTimestamp: row.serverTimestamp.toISOString(), prevHash: row.prevHash, schemaVersion: row.schemaVersion, keyVersion: row.keyVersion })).digest('hex');
    const forgedSecond = { ...second, action: 'FORGED' }; forgedSecond.hash = digest(forgedSecond);
    const forgedThird = { ...third, prevHash: forgedSecond.hash }; forgedThird.hash = digest(forgedThird);
    await AuditLog.collection.updateOne({ _id: second._id }, { $set: { action: forgedSecond.action, hash: forgedSecond.hash } });
    await AuditLog.collection.updateOne({ _id: third._id }, { $set: { prevHash: forgedThird.prevHash, hash: forgedThird.hash } });
    await AuditHead.updateOne({ _id: head._id }, { hash: forgedThird.hash });
    expect((await verifyAuditChain(checkpoint)).status).toBe('CHECKPOINT_MISMATCH');
    await AuditLog.collection.updateOne({ _id: second._id }, { $set: { action: second.action, hash: second.hash } });
    await AuditLog.collection.updateOne({ _id: third._id }, { $set: { prevHash: third.prevHash, hash: third.hash } });
    await AuditHead.updateOne({ _id: head._id }, { hash: head.hash });
  });
  it('creates a new signed checkpoint without overwriting an existing file', async () => {
    const keyPath = join(directory, 'private.pem'), outputPath = join(directory, 'new-checkpoint.json');
    await writeFile(keyPath, privateKey.export({ type: 'pkcs8', format: 'pem' }));
    const dbUrl = new URL(uri); dbUrl.pathname = `/${dbName}`;
    const env = { ...process.env, ...settings(), NODE_ENV: 'test', MONGODB_URI: dbUrl.toString(), APP_ORIGIN: config.appOrigin, AUDIT_SIGNING_PRIVATE_KEY_PATH: keyPath, AUDIT_CHECKPOINT_OUTPUT_PATH: outputPath, AUDIT_CHECKPOINT_KEY_ID: 'test-key' };
    const script = fileURLToPath(new URL('../scripts/create-audit-checkpoint.js', import.meta.url));
    try {
      await promisify(execFile)(process.execPath, [script], { env, timeout: 20000, windowsHide: true });
      const checkpoint = await readCheckpoint({ ...settings(), AUDIT_CHECKPOINT_PATH: outputPath, AUDIT_CHECKPOINT_MIN_SEQUENCE: '3' });
      expect((await verifyAuditChain(checkpoint)).status).toBe('VERIFIED');
      await expect(promisify(execFile)(process.execPath, [script], { env, timeout: 20000, windowsHide: true })).rejects.toThrow();
    } finally { await unlink(keyPath); await unlink(outputPath).catch(() => {}); }
  });
  it('restricts audit endpoints to leadership', async () => {
    for (const [role, expected] of [['U0', 200], ['U1', 200], ['U2', 403], ['U3', 403]]) {
      const agent = request.agent(app); const csrf = (await agent.get('/api/v1/auth/csrf')).body.data.csrfToken;
      await agent.post('/api/v1/auth/login').set('Origin', config.appOrigin).set('X-CSRF-Token', csrf).send({ identifier: role, password: 'security-password-123' });
      const result = await agent.get('/api/v1/audit/verify'); expect(result.status).toBe(expected);
      if (expected === 200) { expect(result.body.data.status).toBe('UNANCHORED'); expect(result.body.data.valid).toBeNull(); }
      expect((await agent.get('/api/v1/audit/logs?limit=1')).status).toBe(expected);
    }
  });
  it('shares rate limit state between app instances and fails closed on datastore errors', async () => {
    const make = () => { const testApp = express(); testApp.use(rateLimit({ windowMs: 60000, limit: 2, store: new MongoRateLimitStore('security-test'), legacyHeaders: false })); testApp.get('/', (_req, res) => res.sendStatus(200)); return testApp; };
    const first = make(), second = make();
    expect((await request(first).get('/')).status).toBe(200); expect((await request(second).get('/')).status).toBe(200); expect((await request(first).get('/')).status).toBe(429);
    const spy = vi.spyOn(RateLimitCounter, 'findOneAndUpdate').mockRejectedValueOnce(new Error('injected database failure'));
    expect((await request(second).get('/')).status).toBe(500);
    spy.mockRestore();
  });
  it('checks required indexes without creating them under the application identity', async () => {
    const models = [RateLimitCounter, User, RefreshSession, IdempotencyReceipt, ...auditModels, ...directoryModels, ...schedulingModels, ...issueModels];
    await ensureIndexes(models, 'create');
    await expect(ensureIndexes(models, 'verify')).resolves.toBeUndefined();
    await RateLimitCounter.collection.dropIndex('resetTime_1');
    await expect(ensureIndexes([RateLimitCounter], 'verify')).rejects.toThrow('Required index missing');
    await RateLimitCounter.createIndexes();
  });
  it('treats missing clock data as unknown and recognizes synchronized and unsynchronized readings', async () => {
    const sample = 'Leap status : Normal\nStratum : 2\nRef time (UTC) : Mon Dec 07 00:00:00 2026\nSystem time : 0.001 seconds fast of NTP time';
    const now = Date.parse('2026-12-07T00:00:10Z');
    expect(parseChrony(sample, 2, 60, now).status).toBe('SYNCHRONIZED');
    expect(parseChrony(sample.replace('Normal', 'Not synchronised'), 2, 60, now).status).toBe('UNSYNCHRONIZED');
    expect(parseChrony(sample, 2, 5, now).status).toBe('UNSYNCHRONIZED');
    const health = createClockHealth({ CLOCK_MAX_OFFSET_MS: '2', CLOCK_HEALTH_MAX_AGE_SECONDS: '60', CLOCK_REFERENCE_MAX_AGE_SECONDS: '60' }, async () => { throw new Error('missing'); });
    await health.refresh(); expect(health.get().status).toBe('UNKNOWN');
  });
});
