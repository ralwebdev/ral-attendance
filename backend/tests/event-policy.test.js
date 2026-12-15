import { describe, expect, it } from 'vitest';
import { eventOverlaps } from '../src/modules/scheduling/service.js';

describe('institution event overlap', () => {
  it('blocks every class for an all-day event', () => {
    expect(eventOverlaps({ allDay: true }, '10:00', '11:00')).toBe(true);
  });
  it('blocks partial and complete overlaps but allows touching boundaries', () => {
    const event = { allDay: false, startLocal: '10:00', endLocal: '11:00' };
    expect(eventOverlaps(event, '09:30', '10:30')).toBe(true);
    expect(eventOverlaps(event, '09:00', '12:00')).toBe(true);
    expect(eventOverlaps(event, '10:30', '11:30')).toBe(true);
    expect(eventOverlaps(event, '09:00', '10:00')).toBe(false);
    expect(eventOverlaps(event, '11:00', '12:00')).toBe(false);
  });
});
