import { describe, expect, it } from 'vitest';
import express from 'express';
import request from 'supertest';
import { createAttendance } from '../src/modules/attendance/routes.js';
import { loadAttendancePolicy } from '../src/modules/attendance/policy.js';

const policy = loadAttendancePolicy({
  ATTENDANCE_GRACE_TIME_MINUIT: '0',
  FACULTY_CHECKIN_OPEN_BEFORE_MINUTES: '15',
  FACULTY_CHECKIN_CLOSE_AFTER_MINUTES: '20',
  STUDENT_CHECKIN_OPEN_BEFORE_MINUTES: '5',
  STUDENT_CHECKIN_CLOSE_AFTER_MINUTES: '10',
  EARLY_COMPLETION_THRESHOLD_MINUTES: '3'
});

function appFor(role, attendancePolicy = policy) {
  const app = express();
  const auth = {
    authenticate: (req, _res, next) => { req.user = { role }; next(); },
    authorize: (...roles) => (req, res, next) => roles.includes(req.user.role) ? next() : res.sendStatus(403),
    csrfProtection: (_req, _res, next) => next()
  };
  app.use(createAttendance(auth, { attendancePolicy }));
  return app;
}

describe('attendance policy instructions', () => {
  it('returns the configured faculty and student values for their respective roles', async () => {
    const faculty = await request(appFor('FACULTY')).get('/attendance/policy');
    expect(faculty.body.data).toEqual({ checkinOpenBeforeMinutes: 15, checkinCloseAfterMinutes: 20, graceMinutes: 0, earlyCompletionMinutes: 3 });
    expect(faculty.headers['cache-control']).toBe('no-store');
    const student = await request(appFor('STUDENT')).get('/attendance/policy');
    expect(student.body.data).toEqual({ checkinOpenBeforeMinutes: 5, checkinCloseAfterMinutes: 10, graceMinutes: 0 });
  });
  it('rejects other roles and reports an unavailable policy', async () => {
    expect((await request(appFor('ADMIN')).get('/attendance/policy')).status).toBe(403);
    const response = await request(appFor('STUDENT', null)).get('/attendance/policy');
    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe('POLICY_UNAVAILABLE');
  });
});
