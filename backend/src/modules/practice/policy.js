export function peakOccupancy(bookings) {
  const points = bookings.flatMap(({ startLocal, endLocal }) => [[startLocal, 1], [endLocal, -1]]).sort((a, b) => a[0].localeCompare(b[0]) || a[1] - b[1]);
  let current = 0, peak = 0;
  for (const [, change] of points) { current += change; peak = Math.max(peak, current); }
  return peak;
}

const weekdays = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];
const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
export function loadOfficePolicy(env = process.env) {
  const open = env.OFFICE_OPEN_TIME, close = env.OFFICE_CLOSE_TIME, closed = env.OFFICE_CLOSED_WEEKDAYS;
  if (!timePattern.test(open || '') || !timePattern.test(close || '') || open >= close || typeof closed !== 'string') return null;
  const names = closed.trim() ? closed.split(',').map(value => value.trim().toUpperCase()) : [];
  if (names.some(value => !weekdays.includes(value)) || new Set(names).size !== names.length) return null;
  const saturdayOpen = env.OFFICE_SATURDAY_OPEN_TIME || '';
  const saturdayClose = env.OFFICE_SATURDAY_CLOSE_TIME || '';
  if ((saturdayOpen || saturdayClose) && (!timePattern.test(saturdayOpen) || !timePattern.test(saturdayClose) || saturdayOpen >= saturdayClose)) return null;
  return { open, close, closedWeekdays: names, ...(saturdayOpen ? { saturday: { open: saturdayOpen, close: saturdayClose } } : {}) };
}

export function officeClosure(policy, dateIST, weekday, holiday, events, start, end) {
  if (!policy) return 'Office hours are not configured';
  if (policy.closedWeekdays.includes(weekdays[weekday - 1])) return 'Office closed on this weekday';
  if (holiday) return `Holiday: ${holiday.name}`;
  if (events.some(event => event.allDay)) return 'Office unavailable for an all-day event';
  if (start && end) {
    const hours = weekday === 6 && policy.saturday ? policy.saturday : policy;
    if (start < hours.open || end > hours.close) return `Bookings must be within office hours (${hours.open}–${hours.close} IST)`;
    if (events.some(event => start < event.endLocal && end > event.startLocal)) return 'The selected time overlaps an institution event';
  }
  return null;
}
