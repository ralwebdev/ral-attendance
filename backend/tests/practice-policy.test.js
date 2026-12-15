import { describe, expect, it } from 'vitest';
import { peakOccupancy } from '../src/modules/practice/policy.js';

describe('practice capacity', () => {
  it('counts simultaneous bookings and allows adjacent slots to share a seat', () => {
    expect(peakOccupancy([])).toBe(0);
    expect(peakOccupancy([{ startLocal: '09:00', endLocal: '10:00' }, { startLocal: '10:00', endLocal: '11:00' }])).toBe(1);
    expect(peakOccupancy([{ startLocal: '09:00', endLocal: '11:00' }, { startLocal: '10:00', endLocal: '12:00' }, { startLocal: '11:00', endLocal: '12:00' }])).toBe(2);
  });
});
