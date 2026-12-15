import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import { Batch, Enrollment } from '../directory/models.js';
import { User } from '../auth/models.js';
import { Schedule, ClassSession, AttendanceRecord, Holiday, InstitutionEvent, SchedulerState } from './models.js';
import { istToUtc, nextDate, timeIST, todayIST, validDate, weekday } from './time.js';

export async function transact(fn) { const session = await mongoose.startSession(); try { let output; await session.withTransaction(async () => { output = await fn(session); }); return output; } finally { await session.endSession(); } }
export async function createRecords(sessionDoc, dbSession) {
  const users = [{ userId: sessionDoc.teacherId, role: 'FACULTY' }, ...sessionDoc.rosterIds.map(userId => ({ userId, role: 'STUDENT' }))];
  await AttendanceRecord.insertMany(users.map(value => ({ sessionId: sessionDoc._id, ...value })), { session: dbSession });
}

export const eventOverlaps = (event, start, end) => event.allDay || (start < event.endLocal && end > event.startLocal);

export async function generateDay(date) {
  if (!validDate(date)) throw new Error('Invalid date');
  if (await Holiday.exists({ dateIST: date })) return { holiday: true, created: 0 };
  const events = await InstitutionEvent.find({ dateIST: date }).lean();
  const schedules = await Schedule.find({ active: true, weekdays: weekday(date), effectiveFrom: { $lte: date }, $or: [{ effectiveTo: null }, { effectiveTo: { $gte: date } }] }).lean();
  let created = 0;
  for (const schedule of schedules) {
    if (events.some(event => eventOverlaps(event, schedule.startLocal, schedule.endLocal))) continue;
    const start = istToUtc(date, schedule.startLocal); const end = istToUtc(date, schedule.endLocal);
    try {
      const inserted = await transact(async session => {
        const existing = await ClassSession.findOne({ scheduleId: schedule._id, scheduledStartAt: start }).select('replacesSessionId').session(session).lean();
        if (existing?.replacesSessionId) throw new Error('Replacement conflicts with a scheduled occurrence');
        if (existing) return false;
        const batch = await Batch.findOne({ _id: schedule.batchId, active: true }).session(session).lean();
        if (!batch || !await User.exists({ _id: batch.teacherId, role: 'FACULTY', isActive: true }).session(session)) throw new Error('Active batch and assigned faculty required');
        const enrollments = await Enrollment.find({ batchId: batch._id, active: true }).session(session).lean();
        const roster = await User.find({ _id: { $in: enrollments.map(e => e.studentId) }, role: 'STUDENT', isActive: true }).select('_id').session(session).lean();
        const [row] = await ClassSession.create([{ scheduleId: schedule._id, batchId: batch._id, teacherId: batch.teacherId, rosterIds: roster.map(r => r._id), dateIST: date, mode: batch.mode, scheduledStartAt: start, scheduledEndAt: end, locationOrLink: batch.locationOrLink }], { session });
        await createRecords(row, session); return true;
      });
      if (inserted) created++;
    } catch (error) {
      if (error.code !== 11000) throw error;
      const existing = await ClassSession.findOne({ scheduleId: schedule._id, scheduledStartAt: start }).select('replacesSessionId').lean();
      if (!existing || existing.replacesSessionId) throw error;
    }
  }
  return { holiday: false, created };
}

// Lease and watermark are intentionally persisted; missed dates are flagged, not reconstructed.
export async function runScheduler({ startDate, now = new Date() }) {
  const today = todayIST(now);
  if (!validDate(startDate) || startDate > today) throw new Error('SCHEDULER_START_DATE must be a valid IST date on or before today');
  if (timeIST(now) < '00:05') return { acquired: false, notDue: true };
  await SchedulerState.updateOne({ key: 'daily' }, { $setOnInsert: { lastProcessedDate: null, missedDates: [] } }, { upsert: true });
  const owner = randomUUID(); const leaseUntil = new Date(Date.now() + 5 * 60 * 1000);
  const state = await SchedulerState.findOneAndUpdate({ key: 'daily', $or: [{ leaseUntil: { $exists: false } }, { leaseUntil: null }, { leaseUntil: { $lt: new Date() } }] }, { $set: { leaseOwner: owner, leaseUntil } }, { new: true });
  if (!state) return { acquired: false };
  try {
    if (state.lastProcessedDate > today) throw new Error('Scheduler watermark is in the future');
    const begin = state.lastProcessedDate ? nextDate(state.lastProcessedDate) : startDate;
    const missed = []; for (let date = begin; date < today; date = nextDate(date)) { missed.push(date); if (missed.length > 3660) throw new Error('Scheduler recovery range exceeds 10 years'); }
    const result = state.lastProcessedDate === today ? { created: 0, holiday: false } : await generateDay(today);
    const updated = await SchedulerState.updateOne({ _id: state._id, leaseOwner: owner, leaseUntil: { $gt: new Date() } }, { $set: { lastProcessedDate: today }, $addToSet: { missedDates: { $each: missed } } });
    if (!updated.modifiedCount && state.lastProcessedDate !== today) throw new Error('Scheduler lease lost before watermark update');
    return { acquired: true, missed, ...result };
  } finally { await SchedulerState.updateOne({ _id: state._id, leaseOwner: owner }, { $unset: { leaseOwner: 1, leaseUntil: 1 } }); }
}
