import { Router } from 'express';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import rateLimit from 'express-rate-limit';
import mongoose from 'mongoose';
import { User } from '../auth/models.js';
import { ClassSession } from '../scheduling/models.js';
import { transact } from '../scheduling/service.js';
import { appendAudit, canonicalJson } from '../audit/service.js';
import { IdempotencyReceipt } from '../attendance/models.js';
import { IssueReport, OutboxEvent, EmailLog, Notification } from './models.js';
import { queueIssueEvent, notifyUsers, resolveRecipients } from './service.js';
import { MongoRateLimitStore } from '../../middlewares/rate-limit-store.js';

const id = z.string().regex(/^[a-f\d]{24}$/i);
const fail = (req, res, status, code, message) => res.status(status).json({ error: { code, message, requestId: req.requestId } });
const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
const issueTypes = ['DELAYED', 'POSTPONED', 'TEACHER_ABSENT', 'EARLY_COMPLETION', 'STUDENT_ABSENT'];
const reportSchema = z.object({ type: z.enum(issueTypes), note: z.string().trim().max(500).optional(), studentId: id.optional() }).strict();
const reviewSchema = z.object({ decision: z.enum(['CONFIRMED', 'REJECTED', 'RESOLVED']), resolution: z.string().trim().min(1).max(500) }).strict();
const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, store: new MongoRateLimitStore('issues'), standardHeaders: 'draft-7', legacyHeaders: false, handler: (req, res) => fail(req, res, 429, 'RATE_LIMITED', 'Too many requests') });

export function createIssues(auth) {
  const router = Router();
  async function mutate(req, res, operation, payload, fn) {
    const key = req.get('Idempotency-Key') || '';
    if (!/^[A-Za-z0-9._:-]{1,128}$/.test(key)) return fail(req, res, 400, 'INVALID_REQUEST', 'Valid idempotency key required');
    const actorId = req.user._id, timestamp = new Date();
    const fingerprint = createHash('sha256').update(canonicalJson({ operation, ...payload })).digest('hex');
    let result;
    try {
      result = await transact(async session => {
        const saved = await IdempotencyReceipt.findOne({ actorId, key }).session(session).lean();
        if (saved) return saved.requestHash === fingerprint ? { response: saved.response } : { conflict: true };
        const output = await fn({ session, actorId, timestamp });
        if (output.response) await IdempotencyReceipt.create([{ actorId, key, requestHash: fingerprint, response: output.response }], { session });
        return output;
      });
    } catch (error) {
      if (error.code !== 11000) throw error;
      const saved = await IdempotencyReceipt.findOne({ actorId, key }).lean();
      result = saved?.requestHash === fingerprint ? { response: saved.response } : { conflict: true };
    }
    if (result.notFound) return fail(req, res, 404, 'NOT_FOUND', 'Resource unavailable');
    if (result.forbidden) return fail(req, res, 403, 'FORBIDDEN', 'Access denied');
    if (result.missingContacts) return fail(req, res, 422, 'MISSING_CONTACTS', 'Required recipient contacts are still missing');
    if (result.conflict) return fail(req, res, 409, 'CONFLICT', 'Issue or request conflicts with its current state');
    res.status(operation === 'ISSUE_REPORT' ? 201 : operation === 'BROADCAST_REQUEST' ? 202 : 200).set('Cache-Control', 'no-store').json({ data: result.response, meta: {} });
  }
  router.post('/sessions/:id/issues', auth.authenticate, auth.authorize('ADMIN', 'FACULTY', 'STUDENT'), auth.csrfProtection, limiter, wrap(async (req, res) => {
    const input = reportSchema.safeParse(req.body);
    if (!id.safeParse(req.params.id).success || !input.success) return fail(req, res, 400, 'INVALID_REQUEST', 'Invalid issue');
    const data = input.data, sessionId = req.params.id.toLowerCase();
    if ((req.user.role === 'STUDENT' && data.studentId) || (data.type !== 'STUDENT_ABSENT' && data.studentId) || (data.type === 'STUDENT_ABSENT' && req.user.role !== 'STUDENT' && !data.studentId)) return fail(req, res, 400, 'INVALID_REQUEST', 'Invalid subject');
    return mutate(req, res, 'ISSUE_REPORT', { sessionId, type: data.type, note: data.note || '', studentId: data.studentId || '' }, async ({ session, actorId, timestamp }) => {
      const scope = req.user.role === 'FACULTY' ? { teacherId: actorId } : req.user.role === 'STUDENT' ? { rosterIds: actorId } : {};
      const classSession = await ClassSession.findOne({ _id: sessionId, ...scope }).session(session).lean();
      if (!classSession) return { notFound: true };
      const subjectId = data.type === 'STUDENT_ABSENT' ? (req.user.role === 'STUDENT' ? actorId : data.studentId) : data.type === 'TEACHER_ABSENT' ? classSession.teacherId : actorId;
      if (data.type === 'STUDENT_ABSENT' && !classSession.rosterIds.some(value => String(value) === String(subjectId))) return { notFound: true };
      const [issue] = await IssueReport.create([{ sessionId, reporterId: actorId, subjectId, type: data.type, note: data.note || '' }], { session });
      await appendAudit({ actorId, subjectId, sessionId, action: 'ISSUE_REPORTED', payload: { issueId: String(issue._id), type: issue.type }, serverTimestamp: timestamp }, session);
      const queued = await queueIssueEvent({ issue, classSession, type: 'UNVERIFIED', session });
      const admins = await User.find({ role: 'ADMIN', isActive: true }).select('_id').session(session).lean();
      await notifyUsers({ userIds: [...admins.map(u => u._id), classSession.teacherId], eventId: queued.event._id, issueId: issue._id, type: 'ISSUE_REPORTED', session });
      return { response: { issueId: String(issue._id), status: issue.status, internalAlert: queued.event.state === 'PENDING' ? 'QUEUED' : 'REVIEW_REQUIRED' } };
    });
  }));
  router.get('/issues', auth.authenticate, wrap(async (req, res) => {
    const query = z.object({ limit: z.coerce.number().int().min(1).max(100).default(25), cursor: id.optional() }).strict().safeParse(req.query);
    if (!query.success) return fail(req, res, 400, 'INVALID_REQUEST', 'Invalid pagination');
    const role = req.user.role;
    let scope = {};
    if (role === 'STUDENT') scope.reporterId = req.user._id;
    else if (role === 'FACULTY') scope.sessionId = { $in: await ClassSession.find({ teacherId: req.user._id }).distinct('_id') };
    else if (!['ADMIN', 'CEO'].includes(role)) return fail(req, res, 403, 'FORBIDDEN', 'Access denied');
    const { limit, cursor } = query.data;
    const rows = await IssueReport.find({ ...scope, ...(cursor ? { _id: { $gt: cursor } } : {}) }).sort({ _id: 1 }).limit(limit + 1).lean();
    const more = rows.length > limit; if (more) rows.pop();
    res.set('Cache-Control', 'no-store').json({ data: rows, meta: { nextCursor: more ? String(rows.at(-1)._id) : null } });
  }));
  router.patch('/issues/:id/review', auth.authenticate, auth.authorize('ADMIN', 'FACULTY'), auth.csrfProtection, limiter, wrap(async (req, res) => {
    const input = reviewSchema.safeParse(req.body);
    if (!id.safeParse(req.params.id).success || !input.success) return fail(req, res, 400, 'INVALID_REQUEST', 'Invalid review');
    const issueId = req.params.id.toLowerCase(), { decision, resolution } = input.data;
    return mutate(req, res, 'ISSUE_REVIEW', { issueId, decision, resolution }, async ({ session, actorId, timestamp }) => {
      const issue = await IssueReport.findById(issueId).session(session);
      if (!issue) return { notFound: true };
      const classSession = await ClassSession.findById(issue.sessionId).session(session).lean();
      if (!classSession || (req.user.role === 'FACULTY' && String(classSession.teacherId) !== String(actorId))) return { notFound: true };
      if (decision === 'CONFIRMED' && issue.type === 'TEACHER_ABSENT' && String(classSession.teacherId) === String(actorId)) return { forbidden: true };
      if (decision === 'RESOLVED' ? !['CONFIRMED', 'REJECTED'].includes(issue.status) : issue.status !== 'OPEN') return { conflict: true };
      if (decision === 'CONFIRMED' && issue.type === 'TEACHER_ABSENT' && classSession.actualStartAt) return { conflict: true };
      if (decision === 'CONFIRMED' && ['DELAYED', 'TEACHER_ABSENT'].includes(issue.type) && !['SCHEDULED', 'IN_PROGRESS'].includes(classSession.lifecycleStatus)) return { conflict: true };
      if (decision === 'CONFIRMED' && issue.type === 'EARLY_COMPLETION' && classSession.lifecycleStatus !== 'COMPLETED') return { conflict: true };
      if (decision === 'CONFIRMED' && issue.type === 'POSTPONED' && !['SCHEDULED', 'IN_PROGRESS'].includes(classSession.lifecycleStatus)) return { conflict: true };
      if (decision === 'CONFIRMED' && issue.type !== 'STUDENT_ABSENT') {
        const change = { classStatus: issue.type, ...(issue.type === 'POSTPONED' ? { lifecycleStatus: 'POSTPONED' } : {}) };
        const guard = await ClassSession.updateOne({ _id: classSession._id, version: classSession.version }, { $set: change, $inc: { version: 1 } }, { session, runValidators: true });
        if (!guard.modifiedCount) throw new Error('Concurrent session change');
      }
      const updated = await IssueReport.updateOne({ _id: issue._id, version: issue.version, status: issue.status }, { $set: { status: decision, reviewerId: actorId, reviewedAt: timestamp, resolution }, $push: { reviewHistory: { decision, reviewerId: String(actorId), reviewedAt: timestamp.toISOString(), resolution } }, $inc: { version: 1 } }, { session });
      if (!updated.modifiedCount) throw new Error('Concurrent issue review');
      await appendAudit({ actorId, subjectId: issue.subjectId, sessionId: issue.sessionId, action: 'ISSUE_REVIEWED', payload: { issueId, type: issue.type, decision, resolutionHash: createHash('sha256').update(resolution).digest('hex') }, serverTimestamp: timestamp }, session);
      let alert;
      if (decision === 'CONFIRMED') alert = await queueIssueEvent({ issue, classSession, type: 'CONFIRMED', session });
      const notificationEventId = alert?.event._id || new mongoose.Types.ObjectId();
      await notifyUsers({ userIds: [issue.reporterId], eventId: notificationEventId, issueId: issue._id, type: `ISSUE_${decision}`, session });
      return { response: { issueId, status: decision, ...(alert ? { alert: alert.event.state === 'PENDING' ? 'QUEUED' : 'REVIEW_REQUIRED' } : {}) } };
    });
  }));
  router.get('/notifications/me', auth.authenticate, wrap(async (req, res) => {
    const query = z.object({ limit: z.coerce.number().int().min(1).max(100).default(25), cursor: id.optional() }).strict().safeParse(req.query);
    if (!query.success) return fail(req, res, 400, 'INVALID_REQUEST', 'Invalid pagination');
    const { limit, cursor } = query.data;
    const rows = await Notification.find({ userId: req.user._id, ...(cursor ? { _id: { $gt: cursor } } : {}) }).sort({ _id: 1 }).limit(limit + 1).lean();
    const more = rows.length > limit; if (more) rows.pop();
    res.set('Cache-Control', 'no-store').json({ data: rows, meta: { nextCursor: more ? String(rows.at(-1)._id) : null } });
  }));
  router.patch('/notifications/:id/read', auth.authenticate, auth.csrfProtection, wrap(async (req, res) => {
    if (!id.safeParse(req.params.id).success || !z.object({}).strict().safeParse(req.body).success) return fail(req, res, 400, 'INVALID_REQUEST', 'Invalid request');
    const row = await Notification.findOneAndUpdate({ _id: req.params.id, userId: req.user._id, readAt: null }, { readAt: new Date() }, { new: true });
    if (!row && !await Notification.exists({ _id: req.params.id, userId: req.user._id })) return fail(req, res, 404, 'NOT_FOUND', 'Resource unavailable');
    res.json({ data: { read: true }, meta: {} });
  }));
  router.get('/alerts/logs', auth.authenticate, auth.authorize('ADMIN', 'CEO'), wrap(async (req, res) => {
    const query = z.object({ limit: z.coerce.number().int().min(1).max(100).default(25), cursor: id.optional() }).strict().safeParse(req.query);
    if (!query.success) return fail(req, res, 400, 'INVALID_REQUEST', 'Invalid pagination');
    const { limit, cursor } = query.data;
    const events = await OutboxEvent.find({ ...(cursor ? { _id: { $gt: cursor } } : {}) }).sort({ _id: 1 }).limit(limit + 1).lean();
    const more = events.length > limit; if (more) events.pop();
    const data = await Promise.all(events.map(async event => { const counts = await EmailLog.aggregate([{ $match: { outboxId: event._id } }, { $group: { _id: '$status', count: { $sum: 1 } } }]); return { id: event._id, issueId: event.issueId, sessionId: event.sessionId, type: event.type, state: event.state, missingContacts: event.payload.missingContacts, missingMetadata: Boolean(event.payload.missingMetadata), counts: Object.fromEntries(counts.map(row => [row._id, row.count])) }; }));
    res.set('Cache-Control', 'no-store').json({ data, meta: { nextCursor: more ? String(events.at(-1)._id) : null } });
  }));
  router.post('/alerts/preview', auth.authenticate, auth.authorize('ADMIN', 'CEO', 'FACULTY'), auth.csrfProtection, wrap(async (req, res) => {
    const input = z.object({ issueId: id }).strict().safeParse(req.body);
    if (!input.success) return fail(req, res, 400, 'INVALID_REQUEST', 'Invalid request');
    const issue = await IssueReport.findById(input.data.issueId).lean();
    if (!issue || !['CONFIRMED', 'RESOLVED'].includes(issue.status)) return fail(req, res, 404, 'NOT_FOUND', 'Confirmed issue unavailable');
    const classSession = await ClassSession.findById(issue.sessionId).lean();
    if (!classSession || (req.user.role === 'FACULTY' && String(classSession.teacherId) !== String(req.user._id))) return fail(req, res, 404, 'NOT_FOUND', 'Confirmed issue unavailable');
    const event = await OutboxEvent.findOne({ issueId: issue._id, type: 'CONFIRMED' }).lean();
    if (!event) return fail(req, res, 404, 'NOT_FOUND', 'Confirmed alert unavailable');
    const recipientCount = await EmailLog.countDocuments({ outboxId: event._id });
    res.set('Cache-Control', 'no-store').json({ data: { issueId: String(issue._id), eventId: String(event._id), eventType: issue.type, state: event.state, recipientCount, missingContacts: event.payload.missingContacts, missingMetadata: Boolean(event.payload.missingMetadata) }, meta: {} });
  }));
  router.post('/alerts/broadcast', auth.authenticate, auth.authorize('ADMIN', 'CEO', 'FACULTY'), auth.csrfProtection, limiter, wrap(async (req, res) => {
    const input = z.object({ issueId: id }).strict().safeParse(req.body);
    if (!input.success) return fail(req, res, 400, 'INVALID_REQUEST', 'Invalid request');
    const issueId = input.data.issueId.toLowerCase();
    return mutate(req, res, 'BROADCAST_REQUEST', { issueId }, async ({ session, actorId, timestamp }) => {
      const issue = await IssueReport.findById(issueId).session(session).lean();
      if (!issue || !['CONFIRMED', 'RESOLVED'].includes(issue.status)) return { notFound: true };
      const classSession = await ClassSession.findById(issue.sessionId).session(session).lean();
      if (!classSession || (req.user.role === 'FACULTY' && String(classSession.teacherId) !== String(actorId))) return { notFound: true };
      const event = await OutboxEvent.findOne({ issueId, type: 'CONFIRMED' }).session(session).lean();
      if (!event) return { notFound: true };
      await appendAudit({ actorId, subjectId: issue.subjectId, sessionId: issue.sessionId, action: 'BROADCAST_REQUESTED', payload: { issueId, eventId: String(event._id), state: event.state }, serverTimestamp: timestamp }, session);
      return { response: { eventId: String(event._id), state: event.state, message: 'Confirmation already created this alert; no duplicate was queued.' } };
    });
  }));
  router.post('/alerts/:id/retry', auth.authenticate, auth.authorize('ADMIN'), auth.csrfProtection, limiter, wrap(async (req, res) => {
    if (!id.safeParse(req.params.id).success || !z.object({}).strict().safeParse(req.body).success) return fail(req, res, 400, 'INVALID_REQUEST', 'Invalid request');
    const eventId = req.params.id.toLowerCase();
    return mutate(req, res, 'ALERT_RETRY', { eventId }, async ({ session, actorId, timestamp }) => {
      const event = await OutboxEvent.findOne({ _id: eventId, state: 'REVIEW_REQUIRED' }).session(session).lean();
      if (!event) return { notFound: true };
      if (event.payload.missingContacts || event.payload.missingMetadata || await EmailLog.exists({ outboxId: eventId, status: { $in: ['PROCESSING', 'UNCERTAIN'] } }).session(session)) return { conflict: true };
      const update = await EmailLog.updateMany({ outboxId: eventId, status: 'FAILED' }, { $set: { status: 'PENDING', nextAttemptAt: timestamp }, $unset: { lastErrorCode: 1 } }, { session });
      if (!update.modifiedCount) return { conflict: true };
      const moved = await OutboxEvent.updateOne({ _id: eventId, state: 'REVIEW_REQUIRED' }, { $set: { state: 'PENDING', nextAttemptAt: timestamp } }, { session });
      if (!moved.modifiedCount) throw new Error('Concurrent alert change');
      const issue = await IssueReport.findById(event.issueId).session(session).lean();
      if (!issue) throw new Error('Issue missing for alert');
      await appendAudit({ actorId, subjectId: issue.subjectId, sessionId: issue.sessionId, action: 'ALERT_RETRY', payload: { eventId, recipients: update.modifiedCount }, serverTimestamp: timestamp }, session);
      return { response: { eventId, state: 'PENDING', recipients: update.modifiedCount } };
    });
  }));
  router.post('/alerts/:id/reconcile-contacts', auth.authenticate, auth.authorize('ADMIN'), auth.csrfProtection, limiter, wrap(async (req, res) => {
    if (!id.safeParse(req.params.id).success || !z.object({}).strict().safeParse(req.body).success) return fail(req, res, 400, 'INVALID_REQUEST', 'Invalid request');
    const eventId = req.params.id.toLowerCase();
    return mutate(req, res, 'ALERT_CONTACT_RECONCILIATION', { eventId }, async ({ session, actorId, timestamp }) => {
      const event = await OutboxEvent.findOne({ _id: eventId, state: 'REVIEW_REQUIRED', 'payload.missingContacts': { $gt: 0 } }).session(session).lean();
      if (!event) return { notFound: true };
      if (event.payload.missingMetadata) return { conflict: true };
      if (await EmailLog.exists({ outboxId: eventId, status: { $ne: 'PENDING' } }).session(session)) return { conflict: true };
      const issue = await IssueReport.findById(event.issueId).session(session).lean();
      const classSession = issue && await ClassSession.findById(issue.sessionId).session(session).lean();
      if (!issue || !classSession) throw new Error('Issue or session missing for alert');
      const { recipients, missing } = await resolveRecipients(classSession, issue, event.type, session);
      if (missing || !recipients.length) return { missingContacts: true };
      await EmailLog.deleteMany({ outboxId: eventId, status: 'PENDING' }, { session });
      await EmailLog.insertMany(recipients.map(recipient => ({ outboxId: eventId, recipient })), { session });
      const moved = await OutboxEvent.updateOne({ _id: eventId, state: 'REVIEW_REQUIRED', 'payload.missingContacts': { $gt: 0 } }, { $set: { state: 'PENDING', nextAttemptAt: timestamp, 'payload.missingContacts': 0 } }, { session });
      if (!moved.modifiedCount) throw new Error('Concurrent alert change');
      await appendAudit({ actorId, subjectId: issue.subjectId, sessionId: issue.sessionId, action: 'ALERT_CONTACTS_RECONCILED', payload: { eventId, recipientCount: recipients.length }, serverTimestamp: timestamp }, session);
      return { response: { eventId, state: 'PENDING', recipientCount: recipients.length } };
    });
  }));
  return router;
}
