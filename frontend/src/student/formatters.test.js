import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAttendanceStats,
  formatDuration,
  humanizeToken,
  isHttpUrl,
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
  assert.equal(statusTone('LATE'), 'is-amber');
  assert.equal(statusTone('ABSENT'), 'is-red');
  assert.equal(statusTone('PENDING'), 'is-slate');
});
