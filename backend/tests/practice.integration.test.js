import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import express from 'express';
import mongoose from 'mongoose';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createPractice } from '../src/modules/practice/routes.js';
import { PracticeBooking, practiceModels } from '../src/modules/practice/models.js';
import { Holiday, InstitutionEvent } from '../src/modules/scheduling/models.js';
import { User } from '../src/modules/auth/models.js';
import { nextDate, todayIST } from '../src/modules/scheduling/time.js';

const uri = process.env.TEST_MONGODB_REPLICA_URI;
describe.skipIf(!uri)('practice booking', () => {
  const dbName = `ral_practice_test_${randomUUID().replaceAll('-', '')}`;
  const userA = new mongoose.Types.ObjectId(), userB = new mongoose.Types.ObjectId(), admin = new mongoose.Types.ObjectId();
  const date = nextDate(todayIST());
  let app;
  const as = (role, user) => ({ 'X-Test-Role': role, 'X-Test-User': String(user) });
  beforeAll(async () => {
    await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 10000 });
    await Promise.all(practiceModels.map(model => model.createIndexes()));
    await User.create([{ _id: userA, userId: 'S1', name: 'Student 1', emailNormalized: 's1@example.test', passwordHash: 'unused', role: 'STUDENT' }, { _id: userB, userId: 'S2', name: 'Student 2', emailNormalized: 's2@example.test', passwordHash: 'unused', role: 'STUDENT' }]);
    const auth = { authenticate: (req, _res, next) => { req.user = { role: req.get('X-Test-Role'), _id: new mongoose.Types.ObjectId(req.get('X-Test-User')) }; next(); }, authorize: (...roles) => (req, res, next) => roles.includes(req.user.role) ? next() : res.sendStatus(403), csrfProtection: (_req, _res, next) => next() };
    app = express(); app.use(express.json()); app.use(createPractice(auth, { open: '00:00', close: '23:59', closedWeekdays: [] }));
  });
  afterAll(async () => { if (mongoose.connection.readyState === 1 && mongoose.connection.name === dbName) await mongoose.connection.dropDatabase(); await mongoose.disconnect(); });
  it('serializes simultaneous bookings and keeps codes private', async () => {
    expect((await request(app).put(`/practice/days/${date}`).set(as('ADMIN', admin)).send({ capacity: 1 })).status).toBe(200);
    const slot = { dateIST: date, startLocal: '10:00', endLocal: '11:00' };
    const results = await Promise.all([request(app).post('/practice/bookings').set(as('STUDENT', userA)).send(slot), request(app).post('/practice/bookings').set(as('STUDENT', userB)).send(slot)]);
    expect(results.map(result => result.status).sort()).toEqual([201, 409]);
    const staff = await request(app).get('/practice').set(as('FACULTY', admin));
    expect(staff.body.data.bookings).toHaveLength(1);
    expect(staff.body.data.bookings[0].entryCode).toBeUndefined();
    expect(staff.body.data.bookings[0].exitCode).toBeUndefined();
    const owner = results[0].status === 201 ? userA : userB;
    const own = await request(app).get('/practice').set(as('STUDENT', owner));
    expect(own.body.data.bookings[0].entryCode).toMatch(/^\d{9}$/);
    expect(own.body.data.bookings[0].exitCode).toBeUndefined();
    const other = await request(app).get('/practice').set(as('STUDENT', owner === userA ? userB : userA));
    expect(other.body.data.bookings).toHaveLength(0);
    expect((await request(app).put(`/practice/days/${date}`).set(as('ADMIN', admin)).send({ capacity: 0 })).status).toBe(409);
  });
  it('requires the correct one-time entry and exit codes', async () => {
    const today = todayIST();
    expect((await request(app).put(`/practice/days/${today}`).set(as('ADMIN', admin)).send({ capacity: 2 })).status).toBe(200);
    const booking = await PracticeBooking.create({ dateIST: today, studentId: userA, startLocal: '00:00', endLocal: '23:59', entryCode: '123456789', exitCode: '987654321' });
    const path = `/practice/bookings/${booking._id}/verify`;
    expect((await request(app).post(path).set(as('FACULTY', admin)).send({ action: 'entry', code: '999999999' })).status).toBe(409);
    expect((await request(app).post(path).set(as('STUDENT', userA)).send({ action: 'entry', code: '123456789' })).status).toBe(403);
    expect((await request(app).post(path).set(as('FACULTY', admin)).send({ action: 'entry', code: '123456789' })).status).toBe(200);
    expect((await request(app).post(path).set(as('FACULTY', admin)).send({ action: 'entry', code: '123456789' })).status).toBe(409);
    const own = await request(app).get('/practice').set(as('STUDENT', userA));
    expect(own.body.data.bookings.find(item => item._id === String(booking._id)).exitCode).toBe('987654321');
    expect((await request(app).post(path).set(as('ADMIN', admin)).send({ action: 'exit', code: '987654321' })).status).toBe(200);
    expect((await request(app).post(path).set(as('ADMIN', admin)).send({ action: 'exit', code: '987654321' })).status).toBe(409);
  });
  it('blocks holidays and event overlaps while permitting adjacent time slots', async () => {
    const eventDate = nextDate(date);
    await request(app).put(`/practice/days/${eventDate}`).set(as('ADMIN', admin)).send({ capacity: 2 });
    await InstitutionEvent.create({ dateIST: eventDate, name: 'Assembly', allDay: false, startLocal: '11:00', endLocal: '12:00' });
    const booking = (startLocal, endLocal) => request(app).post('/practice/bookings').set(as('STUDENT', userB)).send({ dateIST: eventDate, startLocal, endLocal });
    expect((await booking('10:30', '11:30')).status).toBe(409);
    expect((await booking('10:00', '11:00')).status).toBe(201);
    await Holiday.create({ dateIST: eventDate, name: 'Holiday' });
    const blocked = await booking('12:00', '13:00');
    expect(blocked.status).toBe(409); expect(blocked.body.error.code).toBe('OFFICE_CLOSED');
    const availability = await request(app).get('/practice').set(as('STUDENT', userB));
    expect(availability.body.data.days.find(item => item.dateIST === eventDate).closedReason).toContain('Holiday');
  });
  it('blocks entry on a holiday but allows an already checked-in student to leave', async () => {
    const today = todayIST();
    await Holiday.create({ dateIST: today, name: 'Closed' });
    const pending = await PracticeBooking.create({ dateIST: today, studentId: userB, startLocal: '00:00', endLocal: '23:59', entryCode: '333333333', exitCode: '444444444' });
    const inside = await PracticeBooking.create({ dateIST: today, studentId: userA, startLocal: '00:00', endLocal: '23:59', status: 'CHECKED_IN', entryCode: '555555555', exitCode: '666666666' });
    expect((await request(app).post(`/practice/bookings/${pending._id}/verify`).set(as('FACULTY', admin)).send({ action: 'entry', code: '333333333' })).status).toBe(409);
    expect((await request(app).post(`/practice/bookings/${inside._id}/verify`).set(as('FACULTY', admin)).send({ action: 'exit', code: '666666666' })).status).toBe(200);
  });
});
