export function peakOccupancy(bookings) {
  const points = bookings.flatMap(({ startLocal, endLocal }) => [[startLocal, 1], [endLocal, -1]]).sort((a, b) => a[0].localeCompare(b[0]) || a[1] - b[1]);
  let current = 0, peak = 0;
  for (const [, change] of points) { current += change; peak = Math.max(peak, current); }
  return peak;
}
