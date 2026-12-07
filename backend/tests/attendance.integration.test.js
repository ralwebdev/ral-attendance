import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createHash, randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { User, RefreshSession } from '../src/modules/auth/models.js';
import { ClassSession, AttendanceRecord, schedulingModels } from '../src/modules/scheduling/models.js';
import { AuditHead, AuditLog, auditModels } from '../src/modules/audit/models.js';
import { appendAudit, canonicalJson, GENESIS_HASH, initializeAuditHead } from '../src/modules/audit/service.js';
import { transact } from '../src/modules/scheduling/service.js';
import { IdempotencyReceipt } from '../src/modules/attendance/models.js';
import { loadAttendancePolicy } from '../src/modules/attendance/policy.js';

const uri = process.env.TEST_MONGODB_REPLICA_URI;
describe.skipIf(!uri)('attendance with transactional audit', () => {
  const dbName = `ral_attendance_test_${randomUUID().replaceAll('-', '')}`;
  const config = { nodeEnv: 'test', appOrigin: 'http://localhost:5173' };
  const authConfig = { secret: 'test-secret-that-is-long-enough-for-jwt', accessSeconds: 300, refreshSeconds: 3600, resetSeconds: 300 };
  const attendancePolicy = { grace: 10, facultyOpen: 60, facultyClose: 60, studentOpen: 60, studentClose: 60, earlyCompletion: 5 };
  let app, staff, pupil, admin, outsider, teacher, student, student2, student3, classSession;
  const makeAgent = async identifier => { const agent = request.agent(app); const csrf = (await agent.get('/api/v1/auth/csrf')).body.data.csrfToken; const login = await agent.post('/api/v1/auth/login').set('Origin', config.appOrigin).set('X-CSRF-Token', csrf).send({ identifier, password: 'attendance-password' }); expect(login.status).toBe(200); return { agent, csrf }; };
  const post = (who, path, body, key = randomUUID()) => who.agent.post(`/api/v1${path}`).set('Origin', config.appOrigin).set('X-CSRF-Token', who.csrf).set('Idempotency-Key', key).send(body);
  beforeAll(async () => {
    await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 10000 });
    await Promise.all([User.createIndexes(), RefreshSession.createIndexes(), IdempotencyReceipt.createIndexes(), ...[...schedulingModels, ...auditModels].map(m => m.createIndexes())]);
    await initializeAuditHead();
    const passwordHash = await bcrypt.hash('attendance-password', 12);
    const users = await User.create(['ADMIN', 'FACULTY', 'STUDENT', 'STUDENT', 'STUDENT', 'FACULTY'].map((role, i) => ({ userId: `U${i}`, name: `User ${i}`, emailNormalized: `u${i}@example.test`, passwordHash, role })));
    [, teacher, student, student2, student3] = users;
    const now = Date.now();
    classSession = await ClassSession.create({ scheduleId: new mongoose.Types.ObjectId(), batchId: new mongoose.Types.ObjectId(), teacherId: teacher._id, rosterIds: [student._id, student2._id, student3._id], dateIST: '2026-12-07', mode: 'ONLINE', scheduledStartAt: new Date(now - 60000), scheduledEndAt: new Date(now + 3600000), locationOrLink: 'Room' });
    await AttendanceRecord.insertMany([{ userId: teacher._id, role: 'FACULTY' }, ...[student, student2, student3].map(u => ({ userId: u._id, role: 'STUDENT' }))].map(x => ({ ...x, sessionId: classSession._id })));
    app = createApp({ databaseReady: () => true, config, authConfig, attendancePolicy });
    admin = await makeAgent('U0'); staff = await makeAgent('U1'); pupil = await makeAgent('U2'); outsider = await makeAgent('U5');
  });
  afterAll(async () => { if (mongoose.connection.readyState === 1 && mongoose.connection.name === dbName) await mongoose.connection.dropDatabase(); await mongoose.disconnect(); });
  it('requires explicit valid policy settings', () => {
    expect(loadAttendancePolicy({})).toBeNull();
    expect(loadAttendancePolicy({ ATTENDANCE_GRACE_TIME_MINUIT: '0', FACULTY_CHECKIN_OPEN_BEFORE_MINUTES: '1', FACULTY_CHECKIN_CLOSE_AFTER_MINUTES: '2', STUDENT_CHECKIN_OPEN_BEFORE_MINUTES: '3', STUDENT_CHECKIN_CLOSE_AFTER_MINUTES: '4', EARLY_COMPLETION_THRESHOLD_MINUTES: '5' }).grace).toBe(0);
  });
  it('locks server-stamped punches and separates marks, self evidence and corrections', async () => {
    const base = `/sessions/${classSession._id}`;
    expect((await post(staff, `${base}/teacher/clock-out`, {})).status).toBe(409);
    expect((await post(outsider, `${base}/teacher/clock-in`, {})).status).toBe(404);
    expect((await post(pupil, `${base}/student/clock-in`, { clockInAt: '2020-01-01T00:00:00Z' })).status).toBe(400);
    const [one, two] = await Promise.all([post(staff, `${base}/teacher/clock-in`, {}, 'start-one'), post(staff, `${base}/teacher/clock-in`, {}, 'start-two')]);
    expect([one.status, two.status].sort()).toEqual([200, 409]);
    const accepted = one.status === 200 ? one : two;
    const acceptedKey = one.status === 200 ? 'start-one' : 'start-two';
    expect((await post(staff, `${base}/teacher/clock-in`, {}, acceptedKey)).body.data).toEqual(accepted.body.data);
    const mark = await post(staff, `${base}/attendance/mark`, { studentId: String(student._id), status: 'ABSENT', reason: 'Roster mark' }, 'mark-a');
    expect(mark.status).toBe(200);
    expect((await AttendanceRecord.findById(mark.body.data.recordId)).clockInAt).toBeUndefined();
    const punch = await post(pupil, `${base}/student/clock-in`, {}, 'punch-a').set('X-Client-Time', '1000000000000');
    expect(punch.status).toBe(200); expect(punch.body.data.selfStatus).toBe('PRESENT');
    expect((await AuditLog.findOne({ action: 'STUDENT_CLOCK_IN' }).lean()).payload.clockDriftDetected).toBe(true);
    const marked = await AttendanceRecord.findById(mark.body.data.recordId).lean();
    expect(marked.status).toBe('ABSENT'); expect(marked.facultyStatus).toBe('ABSENT'); expect(marked.selfStatus).toBe('PRESENT');
    expect(new Date(punch.body.data.clockInAt).getUTCFullYear()).toBeGreaterThan(2020);
    const bulk = await post(staff, `${base}/attendance/bulk`, { studentIds: [String(student._id), String(student2._id)], status: 'PRESENT' }, 'bulk-a');
    expect(bulk.status).toBe(200); expect(bulk.body.data.marked).toBe(1); expect(bulk.body.data.skipped).toBe(1);
    expect((await post(staff, `${base}/attendance/bulk`, { studentIds: [String(student._id), String(student2._id)], status: 'PRESENT' }, 'bulk-a')).body.data).toEqual(bulk.body.data);
    expect((await post(staff, `${base}/attendance/mark`, { studentId: String(student3._id), status: 'PRESENT' }, 'mark-a')).status).toBe(409);
    const correction = await post(admin, `/attendance/${marked._id}/correction`, { effectiveStatus: 'PRESENT', reason: 'Verified by admin' });
    expect(correction.status).toBe(200);
    const corrected = await AttendanceRecord.findById(marked._id).lean();
    expect(corrected.clockInAt.toISOString()).toBe(marked.clockInAt.toISOString());
    expect(corrected.facultyStatus).toBe('ABSENT'); expect(corrected.corrections).toHaveLength(1);
    expect((await post(pupil, `/attendance/${marked._id}/correction`, { effectiveStatus: 'LATE', reason: 'No' })).status).toBe(403);
    const clockout = await post(staff, `${base}/teacher/clock-out`, {}, 'end'); expect(clockout.status).toBe(200);
    expect((await ClassSession.findById(classSession._id)).classStatus).toBe('EARLY_COMPLETION');
    const logs = await AuditLog.find({}).sort({ sequence: 1 }).lean(); let prior = GENESIS_HASH;
    for (const log of logs) {
      expect(log.prevHash).toBe(prior);
      const canonical = { sequence: log.sequence, actorId: String(log.actorId), subjectId: String(log.subjectId), sessionId: String(log.sessionId), action: log.action, payload: log.payload, serverTimestamp: log.serverTimestamp.toISOString(), prevHash: log.prevHash, schemaVersion: log.schemaVersion, keyVersion: log.keyVersion };
      expect(createHash('sha256').update(canonicalJson(canonical)).digest('hex')).toBe(log.hash); prior = log.hash;
    }
    expect((await AuditHead.findOne({ key: 'audit_head' })).hash).toBe(prior);
  });
  it('rolls back a mark and the audit head when audit insertion fails', async () => {
    await ClassSession.updateOne({ _id: classSession._id }, { lifecycleStatus: 'IN_PROGRESS' });
    const before = await AuditHead.findOne({ key: 'audit_head' }).lean();
    const spy = vi.spyOn(AuditLog, 'create').mockRejectedValueOnce(new Error('injected audit failure'));
    const failed = await post(staff, `/sessions/${classSession._id}/attendance/mark`, { studentId: String(student3._id), status: 'PRESENT' });
    spy.mockRestore();
    expect(failed.status).toBe(500);
    expect((await AttendanceRecord.findOne({ sessionId: classSession._id, userId: student3._id })).status).toBe('PENDING');
    expect((await AuditHead.findOne({ key: 'audit_head' })).sequence).toBe(before.sequence);
  });
  it('fails closed without policy and rejects a punch outside its configured window', async () => {
    const noPolicyApp = createApp({ databaseReady: () => true, config, authConfig });
    const agent = request.agent(noPolicyApp); const csrf = (await agent.get('/api/v1/auth/csrf')).body.data.csrfToken;
    await agent.post('/api/v1/auth/login').set('Origin', config.appOrigin).set('X-CSRF-Token', csrf).send({ identifier: 'U1', password: 'attendance-password' });
    const missing = await agent.post(`/api/v1/sessions/${classSession._id}/teacher/clock-in`).set('Origin', config.appOrigin).set('X-CSRF-Token', csrf).set('Idempotency-Key', 'no-policy').send({});
    expect(missing.status).toBe(503); expect(missing.body.error.code).toBe('POLICY_UNAVAILABLE');
    const future = await ClassSession.create({ scheduleId: new mongoose.Types.ObjectId(), batchId: new mongoose.Types.ObjectId(), teacherId: teacher._id, rosterIds: [], dateIST: '2026-12-07', mode: 'ONLINE', scheduledStartAt: new Date(Date.now() + 120 * 60000), scheduledEndAt: new Date(Date.now() + 180 * 60000), locationOrLink: 'Room' });
    await AttendanceRecord.create({ sessionId: future._id, userId: teacher._id, role: 'FACULTY' });
    const outside = await post(staff, `/sessions/${future._id}/teacher/clock-in`, {});
    expect(outside.status).toBe(422); expect(outside.body.error.code).toBe('OUTSIDE_WINDOW');
    expect((await AttendanceRecord.findOne({ sessionId: future._id })).clockInAt).toBeUndefined();
  });
  it('serializes concurrent audit appends into a continuous chain', async () => {
    const before = await AuditHead.findOne({ key: 'audit_head' }).lean();
    const write = i => transact(session => appendAudit({ actorId: teacher._id, subjectId: student._id, sessionId: classSession._id, action: 'TEST_CONCURRENCY', payload: { i }, serverTimestamp: new Date() }, session));
    const records = await Promise.all([write(1), write(2), write(3)]);
    expect(new Set(records.map(r => r.sequence)).size).toBe(3);
    const appended = await AuditLog.find({ sequence: { $gt: before.sequence } }).sort({ sequence: 1 }).lean();
    expect(appended[0].prevHash).toBe(before.hash);
    for (let i = 1; i < appended.length; i++) expect(appended[i].prevHash).toBe(appended[i - 1].hash);
    expect((await AuditHead.findOne({ key: 'audit_head' })).sequence).toBe(before.sequence + 3);
  });
  it('preserves a previously confirmed class exception when faculty clock in', async () => {
    const row = await ClassSession.create({ scheduleId: new mongoose.Types.ObjectId(), batchId: new mongoose.Types.ObjectId(), teacherId: teacher._id, rosterIds: [], dateIST: '2026-12-07', mode: 'ONLINE', scheduledStartAt: new Date(Date.now() - 60000), scheduledEndAt: new Date(Date.now() + 3600000), locationOrLink: 'Room', classStatus: 'TEACHER_ABSENT' });
    await AttendanceRecord.create({ sessionId: row._id, userId: teacher._id, role: 'FACULTY' });
    expect((await post(staff, `/sessions/${row._id}/teacher/clock-in`, {})).status).toBe(200);
    expect((await ClassSession.findById(row._id)).classStatus).toBe('TEACHER_ABSENT');
  });
});
