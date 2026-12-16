import { Router } from 'express';
import { z } from 'zod';
import { Batch, Course, Enrollment } from '../directory/models.js';
import { User } from '../auth/models.js';
import { Schedule, ClassSession, AttendanceRecord, Holiday, InstitutionEvent, SchedulerState } from './models.js';
import { transact, createRecords, eventOverlaps } from './service.js';
import { todayIST, previousDate, nextDate, weekday, istToUtc, validDate } from './time.js';

const id = z.string().regex(/^[a-f\d]{24}$/i);
const date = z.string().refine(validDate);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const weekdays = z.array(z.number().int().min(1).max(7)).min(1).max(7).refine(a => new Set(a).size === a.length);
const fields = { weekdays, startLocal: time, endLocal: time, effectiveFrom: date, effectiveTo: date.nullable().optional() };
const createSchema = z.object({ batchId: id, ...fields }).strict();
const changeSchema = z.object({ effectiveFrom: date, weekdays: weekdays.optional(), startLocal: time.optional(), endLocal: time.optional(), effectiveTo: date.nullable().optional(), active: z.boolean().optional() }).strict();
const fail = (req, res, status, code, message) => res.status(status).json({ error: { code, message, requestId: req.requestId } });
const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
const parse = (schema, data, req, res) => { const r = schema.safeParse(data); if (!r.success) { fail(req, res, 400, 'INVALID_REQUEST', 'Invalid request'); return null; } return r.data; };
const datesValid = obj => obj.endLocal > obj.startLocal && (!obj.effectiveTo || obj.effectiveTo >= obj.effectiveFrom);
async function page(req, res, model, filter = {}) {
  const parsed = z.object({ limit: z.coerce.number().int().min(1).max(100).default(25), cursor: id.optional() }).strict().safeParse(req.query);
  if (!parsed.success) return fail(req, res, 400, 'INVALID_REQUEST', 'Invalid pagination');
  const { limit, cursor } = parsed.data;
  const rows = await model.find({ ...filter, ...(cursor ? { _id: { $gt: cursor } } : {}) }).sort({ _id: 1 }).limit(limit + 1).lean();
  const more = rows.length > limit; if (more) rows.pop();
  if (model === ClassSession && req.user.role === 'STUDENT') for (const row of rows) delete row.rosterIds;
  res.set('Cache-Control', 'no-store').json({ data: rows, meta: { nextCursor: more ? String(rows.at(-1)._id) : null } });
}
export function createScheduling(auth) {
  const router = Router();
  router.get('/sessions/upcoming', auth.authenticate, auth.authorize('FACULTY', 'STUDENT'), wrap(async (req, res) => {
    const from = nextDate(todayIST());
    let until = from;
    for (let i = 1; i < 30; i++) until = nextDate(until);
    const isStudent = req.user.role === 'STUDENT';
    const studentEnrollments = isStudent ? await Enrollment.find({ studentId: req.user._id, active: true }).lean() : [];
    const studentSessions = isStudent ? await ClassSession.find({ rosterIds: req.user._id, dateIST: { $gte: from, $lte: until } }).lean() : [];
    const enrolledBatchIds = studentEnrollments.map(enrollment => enrollment.batchId);
    const batches = isStudent
      ? await Batch.find({ _id: { $in: [...enrolledBatchIds, ...studentSessions.map(session => session.batchId)] } }).lean()
      : await Batch.find({ teacherId: req.user._id, active: true }).lean();
    const batchIds = batches.map(batch => batch._id);
    const projectedBatchIds = isStudent ? batches.filter(batch => batch.active && enrolledBatchIds.some(id => String(id) === String(batch._id))).map(batch => batch._id) : batchIds;
    const [schedules, holidays, events, sessions, courses, enrollments] = await Promise.all([
      Schedule.find({ batchId: { $in: projectedBatchIds }, active: true, effectiveFrom: { $lte: until }, $or: [{ effectiveTo: null }, { effectiveTo: { $gte: from } }] }).lean(),
      Holiday.find({ dateIST: { $gte: `${from.slice(0, 7)}-01`, $lte: `${until.slice(0, 7)}-31` } }).lean(),
      InstitutionEvent.find({ dateIST: { $gte: `${from.slice(0, 7)}-01`, $lte: `${until.slice(0, 7)}-31` } }).lean(),
      ClassSession.find({ ...(isStudent ? { batchId: { $in: projectedBatchIds } } : { teacherId: req.user._id }), dateIST: { $gte: from, $lte: until } }).lean(),
      Course.find({ _id: { $in: batches.map(batch => batch.courseId) } }).lean(),
      isStudent ? Promise.resolve([]) : Enrollment.find({ batchId: { $in: batchIds }, active: true }).lean()
    ]);
    const students = isStudent ? [] : await User.find({ _id: { $in: [...enrollments.map(enrollment => enrollment.studentId), ...sessions.flatMap(session => session.rosterIds)] }, role: 'STUDENT' }).select('name isActive').lean();
    const studentById = new Map(students.map(student => [String(student._id), student]));
    const namesFor = ids => ids.map(id => studentById.get(String(id))?.name).filter(Boolean).sort((a, b) => a.localeCompare(b));
    const studentsByBatch = new Map();
    for (const enrollment of enrollments) {
      if (!studentById.get(String(enrollment.studentId))?.isActive) continue;
      const key = String(enrollment.batchId);
      if (!studentsByBatch.has(key)) studentsByBatch.set(key, []);
      studentsByBatch.get(key).push(enrollment.studentId);
    }
    const batchById = new Map(batches.map(batch => [String(batch._id), batch]));
    const courseById = new Map(courses.map(course => [String(course._id), course.name]));
    const holidayDates = new Set(holidays.map(holiday => holiday.dateIST));
    const existing = new Set(sessions.map(session => `${session.scheduleId}:${session.scheduledStartAt.toISOString()}`));
    const describe = batch => ({ batchCode: batch?.batchCode || 'Batch', courseName: courseById.get(String(batch?.courseId)) || '' });
    const visibleSessions = isStudent ? studentSessions : sessions;
    const rows = visibleSessions.map(session => ({ id: String(session._id), ...describe(batchById.get(String(session.batchId))), scheduledStartAt: session.scheduledStartAt, scheduledEndAt: session.scheduledEndAt, mode: session.mode, lifecycleStatus: session.lifecycleStatus, ...(isStudent ? {} : { studentNames: namesFor(session.rosterIds) }) }));
    for (let date = from; date <= until; date = nextDate(date)) {
      if (holidayDates.has(date)) continue;
      for (const schedule of schedules) {
        if (date < schedule.effectiveFrom || (schedule.effectiveTo && date > schedule.effectiveTo) || !schedule.weekdays.includes(weekday(date))) continue;
        if (events.some(event => event.dateIST === date && eventOverlaps(event, schedule.startLocal, schedule.endLocal))) continue;
        const start = istToUtc(date, schedule.startLocal);
        if (existing.has(`${schedule._id}:${start.toISOString()}`)) continue;
        const batch = batchById.get(String(schedule.batchId));
        rows.push({ id: `${schedule._id}:${date}`, ...describe(batch), scheduledStartAt: start, scheduledEndAt: istToUtc(date, schedule.endLocal), mode: batch.mode, lifecycleStatus: 'SCHEDULED', ...(isStudent ? {} : { studentNames: namesFor(studentsByBatch.get(String(batch._id)) || []) }) });
      }
    }
    rows.sort((a, b) => a.scheduledStartAt - b.scheduledStartAt);
    res.set('Cache-Control', 'no-store').json({ data: rows, meta: { from, until, holidays: holidays.map(({ dateIST, name }) => ({ dateIST, name })), events: events.map(({ dateIST, name, allDay, startLocal, endLocal }) => ({ dateIST, name, allDay, startLocal, endLocal })) } });
  }));
  router.get('/sessions/today', auth.authenticate, wrap((req, res) => {
    const scope = ['ADMIN', 'CEO'].includes(req.user.role) ? {} : req.user.role === 'FACULTY' ? { teacherId: req.user._id } : req.user.role === 'STUDENT' ? { rosterIds: req.user._id } : { _id: null };
    return page(req, res, ClassSession, { dateIST: todayIST(), ...scope });
  }));
  router.get('/sessions/:id', auth.authenticate, wrap(async (req, res) => {
    if (!id.safeParse(req.params.id).success) return fail(req, res, 400, 'INVALID_REQUEST', 'Invalid identifier');
    const scope = ['ADMIN', 'CEO'].includes(req.user.role) ? {} : req.user.role === 'FACULTY' ? { teacherId: req.user._id } : req.user.role === 'STUDENT' ? { rosterIds: req.user._id } : { _id: null };
    const row = await ClassSession.findOne({ _id: req.params.id, ...scope }).lean();
    if (!row) return fail(req, res, 404, 'NOT_FOUND', 'Resource not found');
    if (req.user.role === 'STUDENT') delete row.rosterIds;
    res.set('Cache-Control', 'no-store').json({ data: row, meta: {} });
  }));
  const admin = [auth.authenticate, auth.authorize('ADMIN'), auth.csrfProtection];
  router.get('/reschedulable-sessions', ...admin, wrap(async (req, res) => {
    const today = todayIST();
    let until = today;
    for (let i = 0; i < 7; i++) until = nextDate(until);
    const [sessions, schedules, holidays, events, batches] = await Promise.all([
      ClassSession.find({ dateIST: { $gte: today, $lte: until } }).lean(),
      Schedule.find({ active: true, effectiveFrom: { $lte: until }, $or: [{ effectiveTo: null }, { effectiveTo: { $gte: today } }] }).lean(),
      Holiday.find({ dateIST: { $gte: today, $lte: until } }).lean(),
      InstitutionEvent.find({ dateIST: { $gte: today, $lte: until } }).lean(),
      Batch.find({ active: true }).select('_id batchCode').lean()
    ]);
    const batchNames = new Map(batches.map(batch => [String(batch._id), batch.batchCode]));
    const existing = new Set(sessions.map(row => `${row.scheduleId}:${row.scheduledStartAt.toISOString()}`));
    const now = new Date();
    const rows = sessions.filter(row => row.lifecycleStatus === 'SCHEDULED' && row.scheduledStartAt > now).map(row => ({ id: String(row._id), batchId: String(row.batchId), batchCode: batchNames.get(String(row.batchId)), scheduledStartAt: row.scheduledStartAt }));
    for (let day = today; day <= until; day = nextDate(day)) {
      if (holidays.some(holiday => holiday.dateIST === day)) continue;
      for (const schedule of schedules) {
        if (!batchNames.has(String(schedule.batchId)) || day < schedule.effectiveFrom || (schedule.effectiveTo && day > schedule.effectiveTo) || !schedule.weekdays.includes(weekday(day))) continue;
        if (events.some(event => event.dateIST === day && eventOverlaps(event, schedule.startLocal, schedule.endLocal))) continue;
        const start = istToUtc(day, schedule.startLocal);
        if (start <= now || existing.has(`${schedule._id}:${start.toISOString()}`)) continue;
        rows.push({ id: `${schedule._id}:${day}`, scheduleId: String(schedule._id), dateIST: day, batchId: String(schedule.batchId), batchCode: batchNames.get(String(schedule.batchId)), scheduledStartAt: start });
      }
    }
    rows.sort((a, b) => a.scheduledStartAt - b.scheduledStartAt);
    res.set('Cache-Control', 'no-store').json({ data: rows, meta: { from: today, until } });
  }));
  router.get('/events', ...admin, wrap((req, res) => page(req, res, InstitutionEvent)));
  router.post('/events', ...admin, wrap(async (req, res) => {
    const schema = z.discriminatedUnion('allDay', [
      z.object({ dateIST: date, name: z.string().trim().min(1).max(120), allDay: z.literal(true) }).strict(),
      z.object({ dateIST: date, name: z.string().trim().min(1).max(120), allDay: z.literal(false), startLocal: time, endLocal: time }).strict()
    ]);
    const data = parse(schema, req.body, req, res); if (!data) return;
    if (data.dateIST <= todayIST() || (!data.allDay && data.endLocal <= data.startLocal)) return fail(req, res, 400, 'INVALID_REQUEST', 'Events must be on a future date and end after they start on the same day');
    const start = istToUtc(data.dateIST, data.allDay ? '00:00' : data.startLocal);
    const end = data.allDay ? istToUtc(nextDate(data.dateIST), '00:00') : istToUtc(data.dateIST, data.endLocal);
    if (await ClassSession.exists({ lifecycleStatus: { $in: ['SCHEDULED', 'IN_PROGRESS'] }, scheduledStartAt: { $lt: end }, scheduledEndAt: { $gt: start } })) return fail(req, res, 409, 'CONFLICT', 'An existing class overlaps this event; reschedule it first');
    const row = await InstitutionEvent.create(data); res.status(201).json({ data: row, meta: {} });
  }));
  router.delete('/events/:id', ...admin, wrap(async (req, res) => {
    if (!id.safeParse(req.params.id).success) return fail(req, res, 400, 'INVALID_REQUEST', 'Invalid identifier');
    const row = await InstitutionEvent.findOneAndDelete({ _id: req.params.id, dateIST: { $gt: todayIST() } });
    if (!row) return fail(req, res, 404, 'NOT_FOUND', 'Future event not found');
    res.json({ data: { deleted: true }, meta: {} });
  }));
  router.get('/schedules', ...admin, wrap((req, res) => page(req, res, Schedule)));
  router.post('/schedules', ...admin, wrap(async (req, res) => {
    const data = parse(createSchema, req.body, req, res); if (!data) return;
    if (!datesValid(data) || data.effectiveFrom <= todayIST()) return fail(req, res, 400, 'INVALID_REQUEST', 'Schedule must start after today and use valid same-day times');
    if (!await Batch.exists({ _id: data.batchId, active: true })) return fail(req, res, 400, 'INVALID_REFERENCE', 'Active batch required');
    const schedule = await Schedule.create(data); res.status(201).json({ data: schedule, meta: {} });
  }));
  router.patch('/schedules/:id', ...admin, wrap(async (req, res) => {
    if (!id.safeParse(req.params.id).success) return fail(req, res, 400, 'INVALID_REQUEST', 'Invalid identifier');
    const data = parse(changeSchema, req.body, req, res); if (!data) return;
    if (data.effectiveFrom <= todayIST()) return fail(req, res, 400, 'INVALID_REQUEST', 'Changes must take effect after today');
    const result = await transact(async session => {
      const current = await Schedule.findById(req.params.id).session(session);
      if (!current) return { missing: true };
      if (data.effectiveFrom <= current.effectiveFrom || (current.effectiveTo && data.effectiveFrom > current.effectiveTo)) return { invalid: true };
      const next = { batchId: current.batchId, weekdays: data.weekdays ?? current.weekdays, startLocal: data.startLocal ?? current.startLocal, endLocal: data.endLocal ?? current.endLocal, effectiveFrom: data.effectiveFrom, effectiveTo: data.effectiveTo === undefined ? current.effectiveTo : data.effectiveTo, active: data.active ?? current.active, previousScheduleId: current._id };
      if (!datesValid(next)) return { invalid: true };
      const updated = await Schedule.updateOne({ _id: current._id, version: current.version }, { $set: { effectiveTo: previousDate(data.effectiveFrom) }, $inc: { version: 1 } }, { session });
      if (!updated.modifiedCount) throw new Error('Schedule changed concurrently');
      const [created] = await Schedule.create([next], { session }); return { created };
    });
    if (result.missing) return fail(req, res, 404, 'NOT_FOUND', 'Resource not found');
    if (result.invalid) return fail(req, res, 400, 'INVALID_REQUEST', 'Invalid effective date or class time');
    res.json({ data: result.created, meta: {} });
  }));
  router.get('/holidays', ...admin, wrap((req, res) => page(req, res, Holiday)));
  router.post('/holidays', ...admin, wrap(async (req, res) => {
    const data = parse(z.object({ dateIST: date, name: z.string().trim().min(1).max(120) }).strict(), req.body, req, res); if (!data) return;
    if (data.dateIST <= todayIST()) return fail(req, res, 400, 'INVALID_REQUEST', 'Holiday changes must be made before the date');
    const row = await Holiday.create(data); res.status(201).json({ data: row, meta: {} });
  }));
  router.delete('/holidays/:id', ...admin, wrap(async (req, res) => {
    if (!id.safeParse(req.params.id).success) return fail(req, res, 400, 'INVALID_REQUEST', 'Invalid identifier');
    const row = await Holiday.findOneAndDelete({ _id: req.params.id, dateIST: { $gt: todayIST() } }); if (!row) return fail(req, res, 404, 'NOT_FOUND', 'Future holiday not found'); res.json({ data: { deleted: true }, meta: {} });
  }));
  router.get('/scheduler/review', ...admin, wrap(async (req, res) => {
    const state = await SchedulerState.findOne({ key: 'daily' }).lean(); res.set('Cache-Control', 'no-store').json({ data: { lastProcessedDate: state?.lastProcessedDate ?? null, missedDates: state?.missedDates ?? [] }, meta: {} });
  }));
  const reschedule = wrap(async (req, res) => {
    if (!id.safeParse(req.params.id).success) return fail(req, res, 400, 'INVALID_REQUEST', 'Invalid identifier');
    const occurrenceDate = req.params.date;
    if (occurrenceDate) {
      let limit = todayIST(); for (let i = 0; i < 7; i++) limit = nextDate(limit);
      if (!validDate(occurrenceDate) || occurrenceDate < todayIST() || occurrenceDate > limit) return fail(req, res, 400, 'INVALID_REQUEST', 'Class date must be within the next week');
    }
    const iso = z.iso.datetime();
    const data = parse(z.object({ scheduledStartAt: iso, scheduledEndAt: iso, reason: z.string().trim().min(1).max(500) }).strict(), req.body, req, res); if (!data) return;
    const start = new Date(data.scheduledStartAt), end = new Date(data.scheduledEndAt);
    if (start <= new Date() || end <= start) return fail(req, res, 400, 'INVALID_REQUEST', 'Replacement must have a valid future time');
    const conflicts = await InstitutionEvent.find({ dateIST: { $gte: todayIST(start), $lte: todayIST(end) } }).lean();
    if (conflicts.some(event => start < (event.allDay ? istToUtc(nextDate(event.dateIST), '00:00') : istToUtc(event.dateIST, event.endLocal)) && end > (event.allDay ? istToUtc(event.dateIST, '00:00') : istToUtc(event.dateIST, event.startLocal)))) return fail(req, res, 409, 'CONFLICT', 'Replacement overlaps an institution event');
    const result = await transact(async session => {
      let old;
      if (occurrenceDate) {
        const schedule = await Schedule.findOne({ _id: req.params.id, active: true, weekdays: weekday(occurrenceDate), effectiveFrom: { $lte: occurrenceDate }, $or: [{ effectiveTo: null }, { effectiveTo: { $gte: occurrenceDate } }] }).session(session).lean();
        if (!schedule || istToUtc(occurrenceDate, schedule.startLocal) <= new Date()) return null;
        if (await Holiday.exists({ dateIST: occurrenceDate }).session(session)) return null;
        const events = await InstitutionEvent.find({ dateIST: occurrenceDate }).session(session).lean();
        if (events.some(event => eventOverlaps(event, schedule.startLocal, schedule.endLocal))) return null;
        const originalStart = istToUtc(occurrenceDate, schedule.startLocal);
        old = await ClassSession.findOne({ scheduleId: schedule._id, scheduledStartAt: originalStart }).session(session);
        if (!old) {
          const batch = await Batch.findOne({ _id: schedule.batchId, active: true }).session(session).lean();
          if (!batch || !await User.exists({ _id: batch.teacherId, role: 'FACULTY', isActive: true }).session(session)) return null;
          const enrollments = await Enrollment.find({ batchId: batch._id, active: true }).session(session).lean();
          const roster = await User.find({ _id: { $in: enrollments.map(row => row.studentId) }, role: 'STUDENT', isActive: true }).select('_id').session(session).lean();
          [old] = await ClassSession.create([{ scheduleId: schedule._id, batchId: batch._id, teacherId: batch.teacherId, rosterIds: roster.map(row => row._id), dateIST: occurrenceDate, mode: batch.mode, scheduledStartAt: originalStart, scheduledEndAt: istToUtc(occurrenceDate, schedule.endLocal), locationOrLink: batch.locationOrLink }], { session });
          await createRecords(old, session);
        }
      } else old = await ClassSession.findOne({ _id: req.params.id }).session(session);
      if (!old || old.lifecycleStatus !== 'SCHEDULED' || old.scheduledStartAt <= new Date()) return null;
      if (!old || await AttendanceRecord.exists({ sessionId: old._id, status: { $ne: 'PENDING' } }).session(session)) return null;
      const changed = await ClassSession.updateOne({ _id: old._id, lifecycleStatus: 'SCHEDULED', version: old.version }, { $set: { lifecycleStatus: 'POSTPONED', classStatus: 'POSTPONED', remarks: data.reason }, $inc: { version: 1 } }, { session });
      if (!changed.modifiedCount) return null;
      const [replacement] = await ClassSession.create([{ scheduleId: old.scheduleId, batchId: old.batchId, teacherId: old.teacherId, rosterIds: old.rosterIds, dateIST: todayIST(start), mode: old.mode, scheduledStartAt: start, scheduledEndAt: end, locationOrLink: old.locationOrLink, replacesSessionId: old._id }], { session });
      await createRecords(replacement, session); return replacement;
    });
    if (!result) return fail(req, res, 409, 'CONFLICT', 'Session is unavailable for rescheduling');
    res.status(201).json({ data: result, meta: {} });
  });
  router.post('/sessions/:id/reschedule', ...admin, reschedule);
  router.post('/schedules/:id/occurrences/:date/reschedule', ...admin, reschedule);
  return router;
}
