import { describe, expect, it } from 'vitest';
import { peakOccupancy, loadOfficePolicy, officeClosure } from '../src/modules/practice/policy.js';

describe('practice capacity', () => {
  it('counts simultaneous bookings and allows adjacent slots to share a seat', () => {
    expect(peakOccupancy([])).toBe(0);
    expect(peakOccupancy([{ startLocal: '09:00', endLocal: '10:00' }, { startLocal: '10:00', endLocal: '11:00' }])).toBe(1);
    expect(peakOccupancy([{ startLocal: '09:00', endLocal: '11:00' }, { startLocal: '10:00', endLocal: '12:00' }, { startLocal: '11:00', endLocal: '12:00' }])).toBe(2);
  });
});

describe('office opening policy', () => {
  it('requires valid configured office times and closed weekdays', () => {
    expect(loadOfficePolicy({})).toBeNull();
    expect(loadOfficePolicy({ OFFICE_OPEN_TIME: '09:00', OFFICE_CLOSE_TIME: '08:00', OFFICE_CLOSED_WEEKDAYS: '' })).toBeNull();
    expect(loadOfficePolicy({ OFFICE_OPEN_TIME: '09:00', OFFICE_CLOSE_TIME: '18:00', OFFICE_CLOSED_WEEKDAYS: 'SAT,SUN' })).toEqual({ open: '09:00', close: '18:00', closedWeekdays: ['SAT', 'SUN'] });
  });
  it('blocks closed days, holidays, office hours and event overlaps', () => {
    const policy = { open: '09:00', close: '18:00', closedWeekdays: ['SUN'] };
    const check = (day, holiday, events, start, end) => officeClosure(policy, '2026-12-20', day, holiday, events, start, end);
    expect(check(7, null, [])).toMatch(/closed/);
    expect(check(1, { name: 'Holiday' }, [])).toMatch(/Holiday/);
    expect(check(1, null, [{ allDay: true }])).toMatch(/event/);
    const events = [{ allDay: false, startLocal: '12:00', endLocal: '13:00' }];
    expect(check(1, null, events, '11:00', '12:00')).toBeNull();
    expect(check(1, null, events, '11:30', '12:30')).toMatch(/event/);
    expect(check(1, null, [], '08:00', '10:00')).toMatch(/office hours/);
    expect(check(1, null, [], '17:00', '18:01')).toMatch(/office hours/);
  });
  it('applies Saturday hours independently of the regular hours', () => {
    const policy = loadOfficePolicy({ OFFICE_OPEN_TIME: '11:00', OFFICE_CLOSE_TIME: '19:00', OFFICE_CLOSED_WEEKDAYS: 'SUN', OFFICE_SATURDAY_OPEN_TIME: '11:00', OFFICE_SATURDAY_CLOSE_TIME: '15:00' });
    expect(policy.saturday).toEqual({ open: '11:00', close: '15:00' });
    expect(officeClosure(policy, '2026-12-19', 6, null, [], '11:00', '15:00')).toBeNull();
    expect(officeClosure(policy, '2026-12-19', 6, null, [], '14:00', '15:01')).toMatch(/office hours/);
    expect(officeClosure(policy, '2026-12-18', 5, null, [], '15:00', '19:00')).toBeNull();
    expect(officeClosure(policy, '2026-12-20', 7, null, [], '11:00', '12:00')).toMatch(/closed/);
    expect(loadOfficePolicy({ OFFICE_OPEN_TIME: '11:00', OFFICE_CLOSE_TIME: '19:00', OFFICE_CLOSED_WEEKDAYS: 'SUN', OFFICE_SATURDAY_OPEN_TIME: '11:00' })).toBeNull();
  });
});
