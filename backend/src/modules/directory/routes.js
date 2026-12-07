import { Router } from 'express';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { User, RefreshSession } from '../auth/models.js';
import { FacultyProfile, StudentProfile, Course, Batch, Enrollment } from './models.js';

const text = z.string().trim().min(1).max(120);
const email = z.email().max(254).transform(v => v.toLowerCase());
const id = z.string().regex(/^[a-f\d]{24}$/i);
const password = z.string().min(12).refine(v => Buffer.byteLength(v) <= 72);
const profileBase = { userId: text, name: text, emailNormalized: email, password };
const facultyCreate = z.object(profileBase).strict();
const studentCreate = facultyCreate.extend({ parentName: text, parentEmail: email });
const facultyPatch = z.object({ name: text.optional(), emailNormalized: email.optional(), isActive: z.boolean().optional() }).strict().refine(o => Object.keys(o).length > 0);
const studentPatch = z.object({ name: text.optional(), emailNormalized: email.optional(), isActive: z.boolean().optional(), parentName: text.optional(), parentEmail: email.optional() }).strict().refine(o => Object.keys(o).length > 0);
const courseCreate = z.object({ code: text, name: text }).strict();
const coursePatch = z.object({ name: text.optional(), active: z.boolean().optional() }).strict().refine(o => Object.keys(o).length > 0);
const batchCreate = z.object({ batchCode: text, courseId: id, teacherId: id, mode: z.enum(['ONLINE', 'OFFLINE']), locationOrLink: text }).strict();
const batchPatch = z.object({ courseId: id.optional(), mode: z.enum(['ONLINE', 'OFFLINE']).optional(), locationOrLink: text.optional(), active: z.boolean().optional() }).strict().refine(o => Object.keys(o).length > 0);
const fail = (req, res, status, code, message) => res.status(status).json({ error: { code, message, requestId: req.requestId } });
const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
const parse = (schema, input, req, res) => { const result = schema.safeParse(input); if (!result.success) { fail(req, res, 400, 'INVALID_REQUEST', 'Invalid request'); return null; } return result.data; };
const validId = req => id.safeParse(req.params.id).success;
const publicUser = u => ({ id: u._id, userId: u.userId, name: u.name, emailNormalized: u.emailNormalized, role: u.role, isActive: u.isActive });
async function transaction(fn) { const session = await mongoose.startSession(); try { let result; await session.withTransaction(async () => { result = await fn(session); }); return result; } finally { await session.endSession(); } }
async function list(req, res, model, filter = {}) {
  const query = z.object({ limit: z.coerce.number().int().min(1).max(100).default(25), cursor: id.optional() }).strict().safeParse(req.query);
  if (!query.success) return fail(req, res, 400, 'INVALID_REQUEST', 'Invalid pagination');
  const { limit, cursor } = query.data;
  const rows = await model.find({ ...filter, ...(cursor ? { _id: { $gt: cursor } } : {}) }).sort({ _id: 1 }).limit(limit + 1).lean();
  const more = rows.length > limit; if (more) rows.pop();
  let data = rows;
  if (model === User) {
    const profiles = filter.role === 'STUDENT' ? await StudentProfile.find({ userId: { $in: rows.map(row => row._id) } }).lean() : [];
    const byUser = new Map(profiles.map(profile => [String(profile.userId), profile]));
    data = rows.map(row => ({ ...publicUser(row), ...(filter.role === 'STUDENT' ? { parentName: byUser.get(String(row._id))?.parentName ?? null, parentEmail: byUser.get(String(row._id))?.parentEmail ?? null } : {}) }));
  }
  res.set('Cache-Control', 'no-store').json({ data, meta: { nextCursor: more ? String(rows.at(-1)._id) : null } });
}
export function createDirectory(auth) {
  const router = Router();
  router.use(auth.authenticate, (req, res, next) => {
    if (req.user.role !== 'ADMIN') console.warn(JSON.stringify({ level: 'warn', message: 'Directory access denied', requestId: req.requestId, actorId: String(req.user._id) }));
    next();
  }, auth.authorize('ADMIN'), auth.csrfProtection);
  router.use((req, res, next) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) res.on('finish', () => console.log(JSON.stringify({ level: 'info', message: 'Directory mutation', requestId: req.requestId, actorId: String(req.user._id), method: req.method, status: res.statusCode })));
    next();
  });
  for (const [path, role, Profile, createSchema, patchSchema] of [['faculty', 'FACULTY', FacultyProfile, facultyCreate, facultyPatch], ['students', 'STUDENT', StudentProfile, studentCreate, studentPatch]]) {
    router.get(`/${path}`, wrap((req, res) => list(req, res, User, { role })));
    router.post(`/${path}`, wrap(async (req, res) => {
      const data = parse(createSchema, req.body, req, res); if (!data) return;
      const passwordHash = await bcrypt.hash(data.password, 12);
      const user = await transaction(async session => {
        const [created] = await User.create([{ userId: data.userId, name: data.name, emailNormalized: data.emailNormalized, passwordHash, role }], { session });
        await Profile.create([{ userId: created._id, ...(role === 'STUDENT' ? { parentName: data.parentName, parentEmail: data.parentEmail } : {}) }], { session });
        return created;
      });
      res.status(201).json({ data: publicUser(user), meta: {} });
    }));
    router.patch(`/${path}/:id`, wrap(async (req, res) => {
      if (!validId(req)) return fail(req, res, 400, 'INVALID_REQUEST', 'Invalid identifier');
      const data = parse(patchSchema, req.body, req, res); if (!data) return;
      const result = await transaction(async session => {
        const changes = {}; for (const field of ['name', 'emailNormalized', 'isActive']) if (field in data) changes[field] = data[field];
        const user = await User.findOneAndUpdate({ _id: req.params.id, role }, { ...(Object.keys(changes).length ? { $set: changes } : {}), ...(data.isActive === false ? { $inc: { authVersion: 1 }, $unset: { resetHash: 1, resetExpiresAt: 1 } } : {}) }, { new: true, session, runValidators: true });
        if (!user) return null;
        if (data.isActive === false) await RefreshSession.updateMany({ userId: user._id, revokedAt: null }, { revokedAt: new Date() }, { session });
        if (role === 'STUDENT' && ('parentName' in data || 'parentEmail' in data)) {
          const fields = {}; for (const field of ['parentName', 'parentEmail']) if (field in data) fields[field] = data[field];
          const updated = await Profile.updateOne({ userId: user._id }, { $set: fields }, { session, runValidators: true });
          if (!updated.matchedCount) throw new Error('Missing student profile');
        }
        return user;
      });
      if (!result) return fail(req, res, 404, 'NOT_FOUND', 'Resource not found');
      res.json({ data: publicUser(result), meta: {} });
    }));
  }
  router.get('/courses', wrap((req, res) => list(req, res, Course)));
  router.post('/courses', wrap(async (req, res) => { const data = parse(courseCreate, req.body, req, res); if (!data) return; const course = await Course.create(data); res.status(201).json({ data: course, meta: {} }); }));
  router.patch('/courses/:id', wrap(async (req, res) => { if (!validId(req)) return fail(req, res, 400, 'INVALID_REQUEST', 'Invalid identifier'); const data = parse(coursePatch, req.body, req, res); if (!data) return; const course = await Course.findByIdAndUpdate(req.params.id, data, { new: true, runValidators: true }); if (!course) return fail(req, res, 404, 'NOT_FOUND', 'Resource not found'); res.json({ data: course, meta: {} }); }));
  router.get('/batches', wrap((req, res) => list(req, res, Batch)));
  router.post('/batches', wrap(async (req, res) => {
    const data = parse(batchCreate, req.body, req, res); if (!data) return;
    const [course, teacher] = await Promise.all([Course.exists({ _id: data.courseId, active: true }), User.exists({ _id: data.teacherId, role: 'FACULTY', isActive: true })]);
    if (!course || !teacher) return fail(req, res, 400, 'INVALID_REFERENCE', 'Active course and faculty required');
    const batch = await Batch.create(data); res.status(201).json({ data: batch, meta: {} });
  }));
  router.patch('/batches/:id', wrap(async (req, res) => {
    if (!validId(req)) return fail(req, res, 400, 'INVALID_REQUEST', 'Invalid identifier'); const data = parse(batchPatch, req.body, req, res); if (!data) return;
    if (data.courseId && !await Course.exists({ _id: data.courseId, active: true })) return fail(req, res, 400, 'INVALID_REFERENCE', 'Active course required');
    const batch = await Batch.findByIdAndUpdate(req.params.id, data, { new: true, runValidators: true }); if (!batch) return fail(req, res, 404, 'NOT_FOUND', 'Resource not found'); res.json({ data: batch, meta: {} });
  }));
  router.post('/batches/:id/assign-faculty', wrap(async (req, res) => {
    if (!validId(req)) return fail(req, res, 400, 'INVALID_REQUEST', 'Invalid identifier'); const data = parse(z.object({ teacherId: id }).strict(), req.body, req, res); if (!data) return;
    if (!await User.exists({ _id: data.teacherId, role: 'FACULTY', isActive: true })) return fail(req, res, 400, 'INVALID_REFERENCE', 'Active faculty required');
    const batch = await Batch.findByIdAndUpdate(req.params.id, { teacherId: data.teacherId }, { new: true }); if (!batch) return fail(req, res, 404, 'NOT_FOUND', 'Resource not found'); res.json({ data: batch, meta: {} });
  }));
  router.post('/batches/:id/enrollments', wrap(async (req, res) => {
    if (!validId(req)) return fail(req, res, 400, 'INVALID_REQUEST', 'Invalid identifier'); const data = parse(z.object({ studentIds: z.array(id).min(1).max(100).refine(v => new Set(v).size === v.length) }).strict(), req.body, req, res); if (!data) return;
    const outcome = await transaction(async session => {
      if (!await Batch.exists({ _id: req.params.id, active: true }).session(session)) return false;
      if (await User.countDocuments({ _id: { $in: data.studentIds }, role: 'STUDENT', isActive: true }).session(session) !== data.studentIds.length) return false;
      const now = new Date();
      await Enrollment.bulkWrite(data.studentIds.map(studentId => ({ updateOne: { filter: { batchId: req.params.id, studentId }, update: { $set: { active: true }, $setOnInsert: { enrolledAt: now } }, upsert: true } })), { session });
      return true;
    });
    if (!outcome) return fail(req, res, 400, 'INVALID_REFERENCE', 'Active batch and students required');
    res.json({ data: { enrolled: data.studentIds.length }, meta: {} });
  }));
  router.get('/batches/:id/enrollments', wrap(async (req, res) => {
    if (!validId(req)) return fail(req, res, 400, 'INVALID_REQUEST', 'Invalid identifier');
    if (!await Batch.exists({ _id: req.params.id })) return fail(req, res, 404, 'NOT_FOUND', 'Resource not found');
    return list(req, res, Enrollment, { batchId: req.params.id });
  }));
  router.patch('/batches/:id/enrollments/:studentId', wrap(async (req, res) => {
    if (!validId(req) || !id.safeParse(req.params.studentId).success) return fail(req, res, 400, 'INVALID_REQUEST', 'Invalid identifier');
    const data = parse(z.object({ active: z.literal(false) }).strict(), req.body, req, res); if (!data) return;
    const enrollment = await Enrollment.findOneAndUpdate({ batchId: req.params.id, studentId: req.params.studentId }, { active: false }, { new: true });
    if (!enrollment) return fail(req, res, 404, 'NOT_FOUND', 'Resource not found');
    res.json({ data: enrollment, meta: {} });
  }));
  return router;
}
