import { Router } from 'express';
import { randomInt } from 'node:crypto';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { PracticeDay, PracticeBooking } from './models.js';
import { peakOccupancy, officeClosure } from './policy.js';
import { transact } from '../scheduling/service.js';
import { todayIST, nextDate, validDate, istToUtc, timeIST, weekday } from '../scheduling/time.js';
import { Holiday, InstitutionEvent } from '../scheduling/models.js';
import { MongoRateLimitStore } from '../../middlewares/rate-limit-store.js';

const fail = (req, res, status, code, message) => res.status(status).json({ error: { code, message, requestId: req.requestId } });
const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
const date = z.string().refine(validDate), time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), id = z.string().regex(/^[a-f\d]{24}$/i);
const horizon = () => { const start = todayIST(); let end = start; for (let i = 0; i < 6; i++) end = nextDate(end); return { start, end }; };
const code = () => String(randomInt(100000000, 1000000000));
const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, store: new MongoRateLimitStore('practice-verification'), standardHeaders: 'draft-7', legacyHeaders: false, handler: (req, res) => fail(req, res, 429, 'RATE_LIMITED', 'Too many verification attempts') });

export function createPractice(auth, officePolicy = null) {
  const router = Router();
  const noStore = res => res.set('Cache-Control', 'no-store');
  router.get('/practice', auth.authenticate, auth.authorize('ADMIN', 'FACULTY', 'STUDENT'), wrap(async (req, res) => {
    const { start, end } = horizon();
    const [days, holidays, events] = await Promise.all([
      PracticeDay.find({ dateIST: { $gte: start, $lte: end } }).lean(),
      Holiday.find({ dateIST: { $gte: start, $lte: end } }).lean(),
      InstitutionEvent.find({ dateIST: { $gte: start, $lte: end } }).lean()
    ]);
    const student = req.user.role === 'STUDENT';
    const bookings = await PracticeBooking.find(student ? { studentId: req.user._id, $or: [{ dateIST: { $gte: start, $lte: end } }, { status: 'CHECKED_IN' }] } : { $or: [{ dateIST: { $gte: start, $lte: end } }, { status: 'CHECKED_IN' }] }).populate('studentId', 'name userId').sort({ dateIST: 1, startLocal: 1 }).lean();
    const all = await PracticeBooking.find({ dateIST: { $gte: start, $lte: end }, status: { $in: ['BOOKED', 'CHECKED_IN'] } }).select('dateIST startLocal endLocal').lean();
    const availability = [];
    for (let day = start; day <= end; day = nextDate(day)) {
      const configured = days.find(item => item.dateIST === day);
      const dayEvents = events.filter(item => item.dateIST === day);
      availability.push({ dateIST: day, capacity: configured?.capacity ?? null, peakBooked: peakOccupancy(all.filter(item => item.dateIST === day)), closedReason: officeClosure(officePolicy, day, weekday(day), holidays.find(item => item.dateIST === day), dayEvents), events: dayEvents.map(({ name, allDay, startLocal, endLocal }) => ({ name, allDay, startLocal, endLocal })) });
    }
    const visible = bookings.map(item => {
      const { entryCode, exitCode, ...rest } = item;
      const blockedReason = item.status === 'BOOKED' ? officeClosure(officePolicy, item.dateIST, weekday(item.dateIST), holidays.find(holiday => holiday.dateIST === item.dateIST), events.filter(event => event.dateIST === item.dateIST), item.startLocal, item.endLocal) : null;
      return { ...rest, blockedReason, ...(student && item.status === 'BOOKED' ? { entryCode } : {}), ...(student && item.status === 'CHECKED_IN' ? { exitCode } : {}) };
    });
    noStore(res).json({ data: { start, end, office: officePolicy, days: availability, bookings: visible }, meta: {} });
  }));
  router.put('/practice/days/:date', auth.authenticate, auth.authorize('ADMIN'), auth.csrfProtection, wrap(async (req, res) => {
    const input = z.object({ capacity: z.number().int().min(0).max(10000) }).strict().safeParse(req.body); const { start, end } = horizon();
    if (!date.safeParse(req.params.date).success || req.params.date < start || req.params.date > end || !input.success) return fail(req, res, 400, 'INVALID_REQUEST', 'Choose a date in the next seven days and a valid capacity');
    const day = await PracticeDay.findOneAndUpdate({ dateIST: req.params.date }, { $setOnInsert: { capacity: 0, version: 0 } }, { upsert: true, new: true }).lean();
    const result = await transact(async session => {
      const locked = await PracticeDay.findOneAndUpdate({ _id: day._id }, { $inc: { version: 1 } }, { new: true, session }).lean();
      const existing = await PracticeBooking.find({ dateIST: req.params.date, status: { $in: ['BOOKED', 'CHECKED_IN'] } }).session(session).lean();
      if (peakOccupancy(existing) > input.data.capacity) return false;
      await PracticeDay.updateOne({ _id: locked._id }, { $set: { capacity: input.data.capacity } }, { session }); return true;
    });
    if (!result) return fail(req, res, 409, 'CONFLICT', 'Capacity cannot be lower than existing overlapping bookings');
    noStore(res).json({ data: { dateIST: req.params.date, capacity: input.data.capacity }, meta: {} });
  }));
  router.post('/practice/bookings', auth.authenticate, auth.authorize('STUDENT'), auth.csrfProtection, wrap(async (req, res) => {
    const input = z.object({ dateIST: date, startLocal: time, endLocal: time }).strict().safeParse(req.body); const { start, end } = horizon();
    if (!input.success || input.data.dateIST < start || input.data.dateIST > end || input.data.startLocal >= input.data.endLocal || istToUtc(input.data.dateIST, input.data.startLocal) <= new Date()) return fail(req, res, 400, 'INVALID_REQUEST', 'Choose a future time slot within the next seven days');
    const data = input.data;
    const result = await transact(async session => {
      const holiday = await Holiday.findOne({ dateIST: data.dateIST }).session(session).lean();
      const events = await InstitutionEvent.find({ dateIST: data.dateIST }).session(session).lean();
      const closure = officeClosure(officePolicy, data.dateIST, weekday(data.dateIST), holiday, events, data.startLocal, data.endLocal);
      if (closure) return { closure };
      const day = await PracticeDay.findOneAndUpdate({ dateIST: data.dateIST }, { $inc: { version: 1 } }, { new: true, session }).lean();
      if (!day) return 'unavailable';
      const existing = await PracticeBooking.find({ dateIST: data.dateIST, status: { $in: ['BOOKED', 'CHECKED_IN'] } }).session(session).lean();
      if (existing.some(item => String(item.studentId) === String(req.user._id) && item.startLocal < data.endLocal && item.endLocal > data.startLocal)) return 'duplicate';
      if (peakOccupancy([...existing, data]) > day.capacity) return 'full';
      const entryCode = code(); let exitCode = code(); while (exitCode === entryCode) exitCode = code();
      const [booking] = await PracticeBooking.create([{ ...data, studentId: req.user._id, entryCode, exitCode }], { session });
      return booking;
    });
    if (result?.closure) return fail(req, res, 409, 'OFFICE_CLOSED', result.closure);
    if (typeof result === 'string') return fail(req, res, 409, 'CONFLICT', result === 'unavailable' ? 'Capacity has not been configured for this date' : result === 'duplicate' ? 'You already have an overlapping booking' : 'No seats are available for this time slot');
    noStore(res).status(201).json({ data: { id: result._id }, meta: {} });
  }));
  router.post('/practice/bookings/:id/cancel', auth.authenticate, auth.authorize('STUDENT'), auth.csrfProtection, wrap(async (req, res) => {
    if (!id.safeParse(req.params.id).success) return fail(req, res, 400, 'INVALID_REQUEST', 'Invalid booking');
    const result = await PracticeBooking.findOneAndUpdate({ _id: req.params.id, studentId: req.user._id, status: 'BOOKED' }, { $set: { status: 'CANCELLED' } }, { new: true });
    if (!result) return fail(req, res, 409, 'CONFLICT', 'Booking cannot be cancelled');
    noStore(res).json({ data: { status: result.status }, meta: {} });
  }));
  router.post('/practice/bookings/:id/verify', auth.authenticate, auth.authorize('ADMIN', 'FACULTY'), auth.csrfProtection, limiter, wrap(async (req, res) => {
    const input = z.object({ action: z.enum(['entry', 'exit']), code: z.string().regex(/^\d{9}$/) }).strict().safeParse(req.body);
    if (!id.safeParse(req.params.id).success || !input.success) return fail(req, res, 400, 'INVALID_REQUEST', 'Enter a valid verification code');
    const entry = input.data.action === 'entry', now = new Date();
    const match = { _id: req.params.id, status: entry ? 'BOOKED' : 'CHECKED_IN', [entry ? 'entryCode' : 'exitCode']: input.data.code, ...(entry ? { dateIST: todayIST(now) } : {}) };
    const change = entry ? { status: 'CHECKED_IN', checkedInAt: now, checkedInBy: req.user._id } : { status: 'COMPLETED', checkedOutAt: now, checkedOutBy: req.user._id };
    const booking = entry ? await transact(async session => {
      const candidate = await PracticeBooking.findOne(match).session(session).lean();
      if (!candidate || timeIST(now) < candidate.startLocal || timeIST(now) >= candidate.endLocal) return null;
      const holiday = await Holiday.findOne({ dateIST: candidate.dateIST }).session(session).lean();
      const events = await InstitutionEvent.find({ dateIST: candidate.dateIST }).session(session).lean();
      if (officeClosure(officePolicy, candidate.dateIST, weekday(candidate.dateIST), holiday, events, candidate.startLocal, candidate.endLocal)) return null;
      const day = await PracticeDay.findOneAndUpdate({ dateIST: candidate.dateIST }, { $inc: { version: 1 } }, { new: true, session }).lean();
      if (!day || await PracticeBooking.countDocuments({ status: 'CHECKED_IN' }).session(session) >= day.capacity) return null;
      return PracticeBooking.findOneAndUpdate(match, { $set: change }, { new: true, session }).lean();
    }) : await PracticeBooking.findOneAndUpdate(match, { $set: change }, { new: true }).lean();
    if (!booking) return fail(req, res, 409, 'CONFLICT', entry ? 'Invalid code, outside the booked time, or no seat is currently available' : 'Invalid code or booking is not checked in');
    noStore(res).json({ data: { status: booking.status, at: now }, meta: {} });
  }));
  return router;
}
