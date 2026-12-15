import { Router } from 'express';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { ClassSession, AttendanceRecord } from '../scheduling/models.js';
import { transact } from '../scheduling/service.js';
import { appendAudit, canonicalJson } from '../audit/service.js';
import { IdempotencyReceipt } from './models.js';
import { User } from '../auth/models.js';

const id = z.string().regex(/^[a-f\d]{24}$/i);
const markSchema = z.object({ studentId: id, status: z.enum(['PRESENT', 'LATE', 'ABSENT']), reason: z.string().trim().max(500).optional() }).strict();
const fail = (req, res, status, code, message) => res.status(status).json({ error: { code, message, requestId: req.requestId } });
const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
const requestHash = request => createHash('sha256').update(canonicalJson(request)).digest('hex');

export function createAttendance(auth, { attendancePolicy, clockHealth } = {}) {
  const router = Router();
  async function mutate(req, res, operation, payload, callback) {
    const key = req.get('Idempotency-Key') || '';
    if (!/^[A-Za-z0-9._:-]{1,128}$/.test(key)) return fail(req, res, 400, 'INVALID_REQUEST', 'Valid idempotency key required');
    const actorId = req.user._id;
    const fingerprint = requestHash({ operation, ...payload });
    const serverTimestamp = new Date();
    let result;
    try {
      result = await transact(async session => {
        const receipt = await IdempotencyReceipt.findOne({ actorId, key }).session(session).lean();
        if (receipt) return receipt.requestHash === fingerprint ? { response: receipt.response } : { conflict: true };
        const next = await callback({ session, actorId, serverTimestamp });
        if (!next.response) return next;
        await IdempotencyReceipt.create([{ actorId, key, requestHash: fingerprint, response: next.response }], { session });
        return next;
      });
    } catch (error) {
      if (error.code !== 11000) throw error;
      const receipt = await IdempotencyReceipt.findOne({ actorId, key }).lean();
      result = receipt?.requestHash === fingerprint ? { response: receipt.response } : { conflict: true };
    }
    if (result.notFound) return fail(req, res, 404, 'NOT_FOUND', 'Resource unavailable');
    if (result.policy) return fail(req, res, 503, 'POLICY_UNAVAILABLE', 'Attendance policy is not configured');
    if (result.window) return fail(req, res, 422, 'OUTSIDE_WINDOW', 'Check-in is outside the configured window');
    if (result.conflict) return fail(req, res, 409, 'CONFLICT', 'Request conflicts with an existing record or session state');
    res.set('Cache-Control', 'no-store').json({ data: result.response, meta: {} });
  }
  const empty = z.object({}).strict();
  router.get('/system/time', auth.authenticate, (_req, res) => res.set('Cache-Control', 'no-store').json({ data: { serverIsoTime: new Date().toISOString(), timezone: 'Asia/Kolkata', clockHealth: clockHealth?.get() || { status: 'UNKNOWN', checkedAt: null } }, meta: {} }));
  router.get('/attendance/policy', auth.authenticate, auth.authorize('FACULTY', 'STUDENT'), (req, res) => {
    if (!attendancePolicy) return fail(req, res, 503, 'POLICY_UNAVAILABLE', 'Attendance policy is not configured');
    const faculty = req.user.role === 'FACULTY';
    return res.set('Cache-Control', 'no-store').json({ data: {
      checkinOpenBeforeMinutes: faculty ? attendancePolicy.facultyOpen : attendancePolicy.studentOpen,
      checkinCloseAfterMinutes: faculty ? attendancePolicy.facultyClose : attendancePolicy.studentClose,
      graceMinutes: attendancePolicy.grace,
      ...(faculty ? { earlyCompletionMinutes: attendancePolicy.earlyCompletion } : {})
    }, meta: {} });
  });
  router.get('/attendance/me', auth.authenticate, wrap(async (req, res) => {
    const query = z.object({ limit: z.coerce.number().int().min(1).max(100).default(25), cursor: id.optional() }).strict().safeParse(req.query);
    if (!query.success) return fail(req, res, 400, 'INVALID_REQUEST', 'Invalid pagination');
    const { limit, cursor } = query.data;
    const records = await AttendanceRecord.find({ userId: req.user._id, ...(cursor ? { _id: { $gt: cursor } } : {}) }).sort({ _id: 1 }).limit(limit + 1).lean();
    const more = records.length > limit; if (more) records.pop();
    const visible = records.map(({ corrections: _corrections, markedBy: _markedBy, ...record }) => record);
    res.set('Cache-Control', 'no-store').json({ data: visible, meta: { nextCursor: more ? String(records.at(-1)._id) : null } });
  }));
  for (const [path, role, operation] of [['teacher/clock-in', 'FACULTY', 'FACULTY_CLOCK_IN'], ['teacher/clock-out', 'FACULTY', 'FACULTY_CLOCK_OUT'], ['student/clock-in', 'STUDENT', 'STUDENT_CLOCK_IN']]) {
    router.post(`/sessions/:id/${path}`, auth.authenticate, auth.authorize(role), auth.csrfProtection, wrap(async (req, res) => {
      if (!id.safeParse(req.params.id).success || !empty.safeParse(req.body).success) return fail(req, res, 400, 'INVALID_REQUEST', 'Invalid request');
      const sessionId = req.params.id.toLowerCase();
      return mutate(req, res, operation, { sessionId }, async ({ session, actorId, serverTimestamp }) => {
        if (!attendancePolicy) return { policy: true };
        const isFaculty = role === 'FACULTY';
        const classSession = await ClassSession.findOne({ _id: sessionId, ...(isFaculty ? { teacherId: actorId } : { rosterIds: actorId }) }).session(session).lean();
        if (!classSession) return { notFound: true };
        const clockOut = operation === 'FACULTY_CLOCK_OUT';
        const expected = clockOut ? ['IN_PROGRESS'] : isFaculty ? ['SCHEDULED'] : ['SCHEDULED', 'IN_PROGRESS'];
        if (!expected.includes(classSession.lifecycleStatus)) return { conflict: true };
        if (!clockOut) {
          const before = isFaculty ? attendancePolicy.facultyOpen : attendancePolicy.studentOpen;
          const after = isFaculty ? attendancePolicy.facultyClose : attendancePolicy.studentClose;
          const delta = serverTimestamp.getTime() - classSession.scheduledStartAt.getTime();
          if (delta < -before * 60000 || delta > after * 60000) return { window: true };
        }
        const record = await AttendanceRecord.findOne({ sessionId, userId: actorId, role }).session(session);
        if (!record || (clockOut ? !record.clockInAt || record.clockOutAt : record.clockInAt)) return { conflict: true };
        const status = !clockOut && serverTimestamp.getTime() > classSession.scheduledStartAt.getTime() + attendancePolicy.grace * 60000 ? 'LATE' : 'PRESENT';
        const sessionChanges = {};
        if (operation === 'FACULTY_CLOCK_IN') Object.assign(sessionChanges, { lifecycleStatus: 'IN_PROGRESS', actualStartAt: serverTimestamp, ...(classSession.classStatus === 'SCHEDULED' ? { classStatus: status === 'LATE' ? 'DELAYED' : 'ON_TIME' } : {}) });
        if (clockOut) Object.assign(sessionChanges, { lifecycleStatus: 'COMPLETED', actualEndAt: serverTimestamp, ...(serverTimestamp.getTime() < classSession.scheduledEndAt.getTime() - attendancePolicy.earlyCompletion * 60000 ? { classStatus: 'EARLY_COMPLETION' } : {}) });
        const updatedSession = await ClassSession.updateOne({ _id: sessionId, version: classSession.version, lifecycleStatus: classSession.lifecycleStatus }, { ...(Object.keys(sessionChanges).length ? { $set: sessionChanges } : {}), $inc: { version: 1 } }, { session });
        if (!updatedSession.modifiedCount) return { conflict: true };
        const recordChanges = clockOut ? { clockOutAt: serverTimestamp } : { clockInAt: serverTimestamp, selfStatus: status, ...(record.status === 'PENDING' ? { status, source: 'SELF' } : {}) };
        const updatedRecord = await AttendanceRecord.updateOne({ _id: record._id, version: record.version, ...(clockOut ? { clockOutAt: null } : { clockInAt: null }) }, { $set: recordChanges, $inc: { version: 1 } }, { session, runValidators: true });
        if (!updatedRecord.modifiedCount) throw new Error('Concurrent attendance record change');
        const clientTime = req.get('X-Client-Time');
        const parsedClient = /^\d{1,16}$/.test(clientTime || '') ? Number(clientTime) : null;
        const drift = parsedClient === null ? {} : { clockDriftDetected: Math.abs(serverTimestamp.getTime() - parsedClient) > 60000, clientDriftSeconds: Math.round((parsedClient - serverTimestamp.getTime()) / 1000) };
        const clock = clockHealth?.get() || { status: 'UNKNOWN', checkedAt: null };
        const audit = await appendAudit({ actorId, subjectId: actorId, sessionId, action: operation, payload: { recordId: String(record._id), ...(clockOut ? {} : { selfStatus: status }), policy: attendancePolicy, clockHealth: clock, ...drift }, serverTimestamp }, session);
        return { response: { recordId: String(record._id), status: clockOut ? record.status : record.status === 'PENDING' ? status : record.status, ...(clockOut ? { clockOutAt: serverTimestamp.toISOString() } : { clockInAt: serverTimestamp.toISOString(), selfStatus: status }), source: clockOut ? record.source : 'SELF', auditHash: audit.hash, clockHealth: clock.status } };
      });
    }));
  }
  router.get('/sessions/:id/attendance', auth.authenticate, wrap(async (req, res) => {
    if (!id.safeParse(req.params.id).success) return fail(req, res, 400, 'INVALID_REQUEST', 'Invalid identifier');
    if (!['ADMIN', 'CEO', 'FACULTY'].includes(req.user.role)) return fail(req, res, 403, 'FORBIDDEN', 'Access denied');
    const scope = req.user.role === 'FACULTY' ? { teacherId: req.user._id } : {};
    if (!await ClassSession.exists({ _id: req.params.id, ...scope })) return fail(req, res, 404, 'NOT_FOUND', 'Resource not found');
    const query = z.object({ limit: z.coerce.number().int().min(1).max(100).default(25), cursor: id.optional() }).strict().safeParse(req.query);
    if (!query.success) return fail(req, res, 400, 'INVALID_REQUEST', 'Invalid pagination');
    const { limit, cursor } = query.data;
    const records = await AttendanceRecord.find({ sessionId: req.params.id, ...(cursor ? { _id: { $gt: cursor } } : {}) }).sort({ _id: 1 }).limit(limit + 1).lean();
    const more = records.length > limit; if (more) records.pop();
    const users = await User.find({ _id: { $in: records.map(record => record.userId) } }).select('name userId').lean();
    const names = new Map(users.map(user => [String(user._id), { name: user.name, userId: user.userId }]));
    const data = records.map(record => ({ ...record, identity: names.get(String(record.userId)) || null }));
    res.set('Cache-Control', 'no-store').json({ data, meta: { nextCursor: more ? String(records.at(-1)._id) : null } });
  }));
  router.post('/sessions/:id/attendance/mark', auth.authenticate, auth.authorize('FACULTY'), auth.csrfProtection, wrap(async (req, res) => {
    const input = markSchema.safeParse(req.body); const key = req.get('Idempotency-Key') || '';
    if (!id.safeParse(req.params.id).success || !input.success || !/^[A-Za-z0-9._:-]{1,128}$/.test(key)) return fail(req, res, 400, 'INVALID_REQUEST', 'Valid mark and idempotency key required');
    const data = input.data; const serverTimestamp = new Date();
    const fingerprint = requestHash({ operation: 'FACULTY_MARK', sessionId: req.params.id.toLowerCase(), studentId: data.studentId.toLowerCase(), status: data.status, reason: data.reason || '' });
    const actorId = req.user._id;
    let result;
    try {
      result = await transact(async session => {
        const receipt = await IdempotencyReceipt.findOne({ actorId, key }).session(session).lean();
        if (receipt) return receipt.requestHash === fingerprint ? { response: receipt.response } : { conflict: true };
        const classSession = await ClassSession.findOne({ _id: req.params.id, teacherId: actorId, lifecycleStatus: 'IN_PROGRESS', rosterIds: data.studentId }).session(session).lean();
        if (!classSession) return { notFound: true };
        if (!await AttendanceRecord.exists({ sessionId: classSession._id, userId: data.studentId, role: 'STUDENT', status: 'PENDING', clockInAt: null, markedAt: null }).session(session)) return { conflict: true };
        const guard = await ClassSession.updateOne({ _id: classSession._id, version: classSession.version, lifecycleStatus: 'IN_PROGRESS' }, { $inc: { version: 1 } }, { session });
        if (!guard.modifiedCount) return { conflict: true };
        const record = await AttendanceRecord.findOneAndUpdate({ sessionId: classSession._id, userId: data.studentId, role: 'STUDENT', status: 'PENDING', clockInAt: null, markedAt: null }, { $set: { status: data.status, facultyStatus: data.status, markedAt: serverTimestamp, markedBy: actorId, source: 'FACULTY' }, $inc: { version: 1 } }, { new: true, session, runValidators: true });
        if (!record) throw new Error('Concurrent attendance record change');
        const audit = await appendAudit({ actorId, subjectId: record.userId, sessionId: classSession._id, action: 'FACULTY_MARK', payload: { status: data.status, reason: data.reason || '', recordId: String(record._id) }, serverTimestamp }, session);
        const response = { recordId: String(record._id), status: record.status, markedAt: serverTimestamp.toISOString(), source: record.source, auditHash: audit.hash };
        await IdempotencyReceipt.create([{ actorId, key, requestHash: fingerprint, response }], { session });
        return { response };
      });
    } catch (error) {
      if (error.code !== 11000) throw error;
      const receipt = await IdempotencyReceipt.findOne({ actorId, key }).lean();
      result = receipt?.requestHash === fingerprint ? { response: receipt.response } : { conflict: true };
    }
    if (result.notFound) return fail(req, res, 404, 'NOT_FOUND', 'Class or student unavailable');
    if (result.conflict) return fail(req, res, 409, 'CONFLICT', 'Request conflicts with an existing record');
    res.set('Cache-Control', 'no-store').json({ data: result.response, meta: {} });
  }));
  router.post('/sessions/:id/attendance/bulk', auth.authenticate, auth.authorize('FACULTY'), auth.csrfProtection, wrap(async (req, res) => {
    const schema = z.object({ studentIds: z.array(id).min(1).max(100).refine(a => new Set(a.map(v => v.toLowerCase())).size === a.length), status: z.enum(['PRESENT', 'LATE', 'ABSENT']) }).strict();
    const input = schema.safeParse(req.body);
    if (!id.safeParse(req.params.id).success || !input.success) return fail(req, res, 400, 'INVALID_REQUEST', 'Invalid request');
    const sessionId = req.params.id.toLowerCase(), studentIds = input.data.studentIds.map(v => v.toLowerCase()).sort(), { status } = input.data;
    return mutate(req, res, 'FACULTY_BULK_MARK', { sessionId, studentIds, status }, async ({ session, actorId, serverTimestamp }) => {
      const classSession = await ClassSession.findOne({ _id: sessionId, teacherId: actorId, lifecycleStatus: 'IN_PROGRESS' }).session(session).lean();
      if (!classSession || studentIds.some(v => !classSession.rosterIds.some(i => String(i) === v))) return { notFound: true };
      const total = await AttendanceRecord.countDocuments({ sessionId, userId: { $in: studentIds }, role: 'STUDENT' }).session(session);
      if (total !== studentIds.length) throw new Error('Missing attendance record for a roster member');
      const records = await AttendanceRecord.find({ sessionId, userId: { $in: studentIds }, role: 'STUDENT', status: 'PENDING', clockInAt: null, markedAt: null }).sort({ _id: 1 }).session(session);
      if (records.length) {
        const guard = await ClassSession.updateOne({ _id: sessionId, version: classSession.version, lifecycleStatus: 'IN_PROGRESS' }, { $inc: { version: 1 } }, { session });
        if (!guard.modifiedCount) return { conflict: true };
      }
      for (const record of records) {
        const updated = await AttendanceRecord.updateOne({ _id: record._id, version: record.version, status: 'PENDING', clockInAt: null, markedAt: null }, { $set: { status, facultyStatus: status, markedAt: serverTimestamp, markedBy: actorId, source: 'FACULTY' }, $inc: { version: 1 } }, { session });
        if (!updated.modifiedCount) throw new Error('Concurrent attendance record change');
        await appendAudit({ actorId, subjectId: record.userId, sessionId, action: 'FACULTY_MARK', payload: { status, recordId: String(record._id), bulk: true }, serverTimestamp }, session);
      }
      return { response: { marked: records.length, skipped: studentIds.length - records.length, ...(records.length ? { markedAt: serverTimestamp.toISOString() } : {}) } };
    });
  }));
  router.post('/attendance/:id/correction', auth.authenticate, auth.authorize('ADMIN'), auth.csrfProtection, wrap(async (req, res) => {
    const schema = z.object({ effectiveStatus: z.enum(['PRESENT', 'LATE', 'ABSENT']), reason: z.string().trim().min(1).max(500) }).strict();
    const input = schema.safeParse(req.body);
    if (!id.safeParse(req.params.id).success || !input.success) return fail(req, res, 400, 'INVALID_REQUEST', 'Invalid request');
    const recordId = req.params.id.toLowerCase(), { effectiveStatus, reason } = input.data;
    return mutate(req, res, 'ADMIN_CORRECTION', { recordId, effectiveStatus, reason }, async ({ session, actorId, serverTimestamp }) => {
      const record = await AttendanceRecord.findById(recordId).session(session);
      if (!record) return { notFound: true };
      const audit = await appendAudit({ actorId, subjectId: record.userId, sessionId: record.sessionId, action: 'ADMIN_CORRECTION', payload: { recordId, priorStatus: record.status, effectiveStatus, reason }, serverTimestamp }, session);
      const change = { priorStatus: record.status, effectiveStatus, reason, actorId: String(actorId), at: serverTimestamp.toISOString(), auditHash: audit.hash };
      const updated = await AttendanceRecord.updateOne({ _id: record._id, version: record.version }, { $set: { status: effectiveStatus, source: 'ADMIN_CORRECTION' }, $push: { corrections: change }, $inc: { version: 1 } }, { session });
      if (!updated.modifiedCount) throw new Error('Concurrent attendance correction');
      return { response: { recordId, status: effectiveStatus, correctedAt: serverTimestamp.toISOString(), auditHash: audit.hash } };
    });
  }));
  return router;
}
