import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addMinutesToHhmm,
  buildPracticeSlots,
  computeAttendanceStats,
  formatDuration,
  formatHhmm12h,
  humanizeToken,
  isHttpUrl,
  isSlotFutureIst,
  istDateString,
  istMonthStartString,
  statusTone
} from './formatters.js';

test('istDateString and istMonthStartString compute IST dates accurately', () => {
  // 2026-12-14T20:00:00Z is 2026-12-15T01:30:00+05:30 in IST
  const utcEvening = new Date('2026-12-14T20:00:00Z');
  assert.equal(istDateString(0, utcEvening), '2026-12-15');
  assert.equal(istDateString(-1, utcEvening), '2026-12-14');
  assert.equal(istMonthStartString(utcEvening), '2026-12-01');
});

test('computeAttendanceStats computes counts and attendance rate', () => {
  const stats = computeAttendanceStats([
    { status: 'PRESENT' },
    { status: 'PRESENT' },
    { status: 'LATE' },
    { status: 'ABSENT' },
    { status: 'PENDING' }
  ]);
  assert.deepEqual(stats, {
    PRESENT: 2,
    LATE: 1,
    ABSENT: 1,
    PENDING: 1,
    total: 5,
    decided: 4,
    attended: 3,
    rate: 75
  });
  assert.equal(computeAttendanceStats([{ status: 'PENDING' }]).rate, null);
});

test('formatDuration, isHttpUrl, humanizeToken, and statusTone handle edge cases', () => {
  assert.equal(formatDuration('2026-12-14T04:30:00Z', '2026-12-14T06:00:00Z'), '1h 30m');
  assert.equal(formatDuration('2026-12-14T04:30:00Z', '2026-12-14T05:15:00Z'), '45m');
  assert.equal(isHttpUrl('https://meet.google.com/abc-defg-hij'), true);
  assert.equal(isHttpUrl('Room 204, Main Campus'), false);
  assert.equal(humanizeToken('TEACHER_ABSENT'), 'Teacher Absent');
  assert.equal(statusTone('PRESENT'), 'is-emerald');
  assert.equal(statusTone('BOOKED'), 'is-blue');
  assert.equal(statusTone('CHECKED_IN'), 'is-emerald');
  assert.equal(statusTone('LATE'), 'is-amber');
  assert.equal(statusTone('ABSENT'), 'is-red');
  assert.equal(statusTone('PENDING'), 'is-slate');
});

test('practice slot helpers format times, build slots, and check IST future window', () => {
  assert.equal(addMinutesToHhmm('09:00', 90), '10:30');
  assert.equal(addMinutesToHhmm('23:00', 90), null);
  assert.equal(formatHhmm12h('09:00'), '9:00 AM');
  assert.equal(formatHhmm12h('16:30'), '4:30 PM');
  const slots = buildPracticeSlots(60);
  assert.equal(slots[0].startLocal, '08:00');
  assert.equal(slots[0].endLocal, '09:00');
  assert.equal(slots.at(-1).endLocal, '22:00');
  const now = new Date('2026-12-15T09:00:00Z'); // 14:30 IST
  assert.equal(isSlotFutureIst('2026-12-15', '14:00', now), false);
  assert.equal(isSlotFutureIst('2026-12-15', '15:00', now), true);
  assert.equal(isSlotFutureIst('2026-12-16', '08:00', now), true);
});
