import { Router } from 'express';
import mongoose from 'mongoose';
import PDFDocument from 'pdfkit';
import { z } from 'zod';
import { ClassSession, AttendanceRecord } from '../scheduling/models.js';
import { AuditLog } from '../audit/models.js';
import { User } from '../auth/models.js';
import { Batch, Course } from '../directory/models.js';
import { todayIST, validDate, nextDate } from '../scheduling/time.js';
import rateLimit from 'express-rate-limit';
import { MongoRateLimitStore } from '../../middlewares/rate-limit-store.js';

const id = z.string().regex(/^[a-f\d]{24}$/i);
const date = z.string().refine(validDate);
const filters = { mode: z.enum(['ONLINE', 'OFFLINE']).optional(), status: z.enum(['SCHEDULED', 'ON_TIME', 'DELAYED', 'POSTPONED', 'EARLY_COMPLETION', 'TEACHER_ABSENT']).optional(), batchId: id.optional(), teacherId: id.optional() };
const liveSchema = z.object({ date: date.optional(), ...filters, search: z.string().trim().max(80).optional(), batch: z.string().trim().max(80).optional(), faculty: z.string().trim().max(80).optional(), limit: z.coerce.number().int().min(1).max(100).default(25), cursor: id.optional() }).strict();
const reportSchema = z.object({ from: date, to: date, ...filters }).strict().refine(v => v.from <= v.to && v.to < '9999-12-31' && Date.parse(`${v.to}T00:00:00Z`) - Date.parse(`${v.from}T00:00:00Z`) <= 365 * 86400000);
const fail = (req, res, status, code, message) => res.status(status).json({ error: { code, message, requestId: req.requestId } });
const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
const oid = value => new mongoose.Types.ObjectId(value);
const escapeRegex = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function csvCell(value) {
  let text = value == null ? '' : String(value);
  if (/^[\t\r\n]/.test(text) || /^[\s\u0000-\u001f]*[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}
const csvLine = fields => `${fields.map(csvCell).join(',')}\r\n`;
async function writeChunk(res, chunk) {
  if (res.destroyed) throw new Error('Report client disconnected');
  if (res.write(chunk)) return;
  await new Promise((resolve, reject) => {
    const cleanup = () => { res.off('drain', ready); res.off('close', closed); res.off('error', failed); };
    const ready = () => { cleanup(); resolve(); };
    const closed = () => { cleanup(); reject(new Error('Report client disconnected')); };
    const failed = error => { cleanup(); reject(error); };
    res.once('drain', ready); res.once('close', closed); res.once('error', failed);
    if (res.destroyed) closed();
  });
}
const fmt = value => value ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', dateStyle: 'short', timeStyle: 'medium', hourCycle: 'h23' }).format(new Date(value)) : '';
function sessionScope(user, query) {
  const match = {};
  if (user.role === 'FACULTY') match.teacherId = user._id;
  else if (user.role === 'STUDENT') match.rosterIds = user._id;
  if (query.batchId) match.batchId = oid(query.batchId);
  if (query.teacherId) {
    if (user.role === 'FACULTY' && String(user._id) !== query.teacherId.toLowerCase()) return { _id: null };
    match.teacherId = oid(query.teacherId);
  }
  if (query.mode) match.mode = query.mode;
  if (query.status) match.classStatus = query.status;
  return match;
}
function lookupPipeline(user, q) {
  const match = { ...sessionScope(user, q), dateIST: q.date || todayIST() };
  const pipeline = [
    { $match: match },
    { $lookup: { from: 'batches', localField: 'batchId', foreignField: '_id', as: 'batch' } }, { $unwind: { path: '$batch', preserveNullAndEmptyArrays: true } },
    { $lookup: { from: 'courses', localField: 'batch.courseId', foreignField: '_id', as: 'course' } }, { $unwind: { path: '$course', preserveNullAndEmptyArrays: true } },
    { $lookup: { from: 'users', localField: 'teacherId', foreignField: '_id', as: 'teacher' } }, { $unwind: { path: '$teacher', preserveNullAndEmptyArrays: true } }
  ];
  if (q.search) { const regex = escapeRegex(q.search); pipeline.push({ $match: { $or: [{ 'batch.batchCode': { $regex: regex, $options: 'i' } }, { 'course.name': { $regex: regex, $options: 'i' } }, { 'teacher.name': { $regex: regex, $options: 'i' } }] } }); }
  if (q.batch) pipeline.push({ $match: { 'batch.batchCode': { $regex: escapeRegex(q.batch), $options: 'i' } } });
  if (q.faculty) pipeline.push({ $match: { 'teacher.name': { $regex: escapeRegex(q.faculty), $options: 'i' } } });
  pipeline.push({ $lookup: { from: 'attendance_records', localField: '_id', foreignField: 'sessionId', as: 'records' } });
  pipeline.push({ $project: { _id: 1, dateIST: 1, batchId: 1, teacherId: 1, mode: 1, classStatus: 1, lifecycleStatus: 1, scheduledStartAt: 1, scheduledEndAt: 1, actualStartAt: 1, actualEndAt: 1, batchCode: '$batch.batchCode', courseName: '$course.name', facultyName: '$teacher.name', absences: { $size: { $filter: { input: '$records', as: 'r', cond: { $eq: ['$$r.status', 'ABSENT'] } } } }, punches: { $add: [{ $size: { $filter: { input: '$records', as: 'r', cond: { $ne: [{ $ifNull: ['$$r.clockInAt', null] }, null] } } } }, { $size: { $filter: { input: '$records', as: 'r', cond: { $ne: [{ $ifNull: ['$$r.clockOutAt', null] }, null] } } } }] } } });
  return pipeline;
}
export function createReports(auth) {
  const router = Router();
  const exportLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, store: new MongoRateLimitStore('reports'), standardHeaders: 'draft-7', legacyHeaders: false, handler: (req, res) => fail(req, res, 429, 'RATE_LIMITED', 'Too many requests') });
  const logExport = (req, res, next) => { res.on('finish', () => console.log(JSON.stringify({ level: 'info', message: 'Report export', actorId: String(req.user._id), requestId: req.requestId, operation: req.path, status: res.statusCode }))); next(); };
  router.get(['/sessions/live', '/dashboard/summary'], auth.authenticate, auth.authorize('ADMIN', 'CEO', 'FACULTY'), wrap(async (req, res) => {
    const parsed = liveSchema.safeParse(req.query); if (!parsed.success) return fail(req, res, 400, 'INVALID_REQUEST', 'Invalid dashboard filters');
    const q = { ...parsed.data, date: parsed.data.date || todayIST() };
    const pipeline = lookupPipeline(req.user, q);
    const dataStages = [...(q.cursor ? [{ $match: { _id: { $gt: oid(q.cursor) } } }] : []), { $sort: { _id: 1 } }, { $limit: q.limit + 1 }];
    pipeline.push({ $facet: { rows: dataStages, totals: [{ $group: { _id: null, scheduled: { $sum: 1 }, onTime: { $sum: { $cond: [{ $eq: ['$classStatus', 'ON_TIME'] }, 1, 0] } }, delayedPostponed: { $sum: { $cond: [{ $in: ['$classStatus', ['DELAYED', 'POSTPONED']] }, 1, 0] } }, absences: { $sum: '$absences' }, punches: { $sum: '$punches' } } }] } });
    const [result] = await ClassSession.aggregate(pipeline).allowDiskUse(true);
    const rows = result.rows, more = rows.length > q.limit; if (more) rows.pop();
    const total = result.totals[0] || { scheduled: 0, onTime: 0, delayedPostponed: 0, absences: 0, punches: 0 };
    delete total._id;
    res.set('Cache-Control', 'no-store').json({ data: { rows, summary: total, date: q.date }, meta: { nextCursor: more ? String(rows.at(-1)._id) : null } });
  }));
  async function* attendanceRows(user, q) {
    const from = new Date(`${q.from}T00:00:00+05:30`), to = new Date(`${nextDate(q.to)}T00:00:00+05:30`);
    const cursor = ClassSession.find({ ...sessionScope(user, q), scheduledStartAt: { $gte: from, $lt: to } }).sort({ scheduledStartAt: 1, _id: 1 }).lean().cursor();
    for await (const item of cursor) {
      const [batch, faculty] = await Promise.all([Batch.findById(item.batchId).lean(), User.findById(item.teacherId).select('name userId').lean()]);
      const course = batch ? await Course.findById(batch.courseId).lean() : null;
      const recordCursor = AttendanceRecord.find({ sessionId: item._id, ...(user.role === 'STUDENT' ? { userId: user._id, role: 'STUDENT' } : {}) }).sort({ _id: 1 }).lean().cursor();
      for await (const record of recordCursor) {
        const person = await User.findById(record.userId).select('name userId').lean();
        const audit = await AuditLog.findOne({ sessionId: item._id, 'payload.recordId': String(record._id) }).sort({ sequence: -1 }).select('hash').lean();
        yield [item.dateIST, batch?.batchCode || '', course?.name || '', item.mode, faculty?.name || '', fmt(item.scheduledStartAt), fmt(item.scheduledEndAt), fmt(item.actualStartAt), fmt(item.actualEndAt), item.classStatus, person?.userId || '', person?.name || '', record.role, record.status, fmt(record.clockInAt), fmt(record.clockOutAt), fmt(record.markedAt), record.source || '', audit?.hash || ''];
      }
    }
  }
  const columns = ['Date IST', 'Batch', 'Course', 'Mode', 'Faculty', 'Scheduled start IST', 'Scheduled end IST', 'Actual start IST', 'Actual end IST', 'Class status', 'User ID', 'Name', 'Role', 'Effective attendance status', 'Self clock-in IST', 'Self clock-out IST', 'Faculty mark IST', 'Effective source', 'Latest audit event hash'];
  router.get('/reports/attendance-csv', auth.authenticate, auth.authorize('ADMIN', 'CEO', 'FACULTY', 'STUDENT'), exportLimit, logExport, wrap(async (req, res) => {
    const parsed = reportSchema.safeParse(req.query); if (!parsed.success) return fail(req, res, 400, 'INVALID_REQUEST', 'Provide a valid date range of at most 366 days and valid filters');
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="attendance.csv"', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    await writeChunk(res, '\uFEFF' + csvLine(columns));
    for await (const row of attendanceRows(req.user, parsed.data)) await writeChunk(res, csvLine(row));
    res.end();
  }));
  router.get('/reports/attendance-pdf', auth.authenticate, auth.authorize('ADMIN', 'CEO', 'FACULTY', 'STUDENT'), exportLimit, logExport, wrap(async (req, res) => {
    const parsed = reportSchema.safeParse(req.query); if (!parsed.success) return fail(req, res, 400, 'INVALID_REQUEST', 'Provide a valid date range of at most 366 days and valid filters');
    const fontPath = process.env.REPORT_PDF_FONT_PATH;
    if (!fontPath) return fail(req, res, 503, 'REPORT_FONT_UNAVAILABLE', 'A report font must be configured');
    const doc = new PDFDocument({ size: 'A4', margin: 36, autoFirstPage: false, bufferPages: false });
    try { doc.font(fontPath); } catch { return fail(req, res, 503, 'REPORT_FONT_UNAVAILABLE', 'Configured report font is unavailable'); }
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="attendance.pdf"', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    doc.pipe(res); doc.addPage();
    doc.fontSize(15).text('RAL Attendance Report'); doc.fontSize(9).text(`IST dates: ${parsed.data.from} to ${parsed.data.to}`); doc.moveDown();
    let count = 0;
    for await (const row of attendanceRows(req.user, parsed.data)) {
      doc.fontSize(9).text(`${row[0]} | ${row[1]} | ${row[3]} | ${row[10]} ${row[11]} (${row[12]})`, { continued: false });
      doc.fontSize(8).text(`Course: ${row[2]} | Faculty: ${row[4]} | Class status: ${row[9]}`);
      doc.text(`Scheduled: ${row[5]} – ${row[6]} IST | Actual: ${row[7] || '—'} – ${row[8] || '—'} IST`);
      doc.text(`Status: ${row[13]} | Self check-in: ${row[14] || '—'} | Self check-out: ${row[15] || '—'} | Faculty mark: ${row[16] || '—'}`);
      doc.text(`Latest audit event hash: ${row[18] || 'None'}`); doc.moveDown(0.5); count++;
    }
    if (!count) doc.text('No attendance records match the selected filters.');
    doc.end();
  }));
  router.get('/reports/audit-csv', auth.authenticate, auth.authorize('ADMIN', 'CEO'), exportLimit, logExport, wrap(async (req, res) => {
    const query = z.object({ from: date, to: date }).strict().refine(v => v.from <= v.to && v.to < '9999-12-31' && Date.parse(`${v.to}T00:00:00Z`) - Date.parse(`${v.from}T00:00:00Z`) <= 365 * 86400000).safeParse(req.query);
    if (!query.success) return fail(req, res, 400, 'INVALID_REQUEST', 'Provide a valid date range of at most 366 days');
    const { from, to } = query.data;
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="audit.csv"', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    await writeChunk(res, '\uFEFF' + csvLine(['Sequence', 'Server time UTC', 'Server time IST', 'Actor ID', 'Subject ID', 'Session ID', 'Action', 'Payload JSON', 'Previous hash', 'Hash', 'Schema version', 'Key version']));
    const cursor = AuditLog.find({ serverTimestamp: { $gte: new Date(`${from}T00:00:00+05:30`), $lt: new Date(`${nextDate(to)}T00:00:00+05:30`) } }).sort({ sequence: 1 }).lean().cursor();
    for await (const row of cursor) await writeChunk(res, csvLine([row.sequence, row.serverTimestamp.toISOString(), fmt(row.serverTimestamp), row.actorId, row.subjectId, row.sessionId, row.action, JSON.stringify(row.payload), row.prevHash, row.hash, row.schemaVersion, row.keyVersion]));
    res.end();
  }));
  return router;
}
