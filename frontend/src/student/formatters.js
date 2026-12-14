const IST = 'Asia/Kolkata';

export function istDateString(offsetDays = 0, baseDate = new Date()) {
  const shifted = new Date(baseDate.getTime() + offsetDays * 86400000);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: IST,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(shifted);
}

export function istMonthStartString(baseDate = new Date()) {
  const today = istDateString(0, baseDate);
  return `${today.slice(0, 7)}-01`;
}

export function formatIstTime(value) {
  if (!value) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: IST,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true
  }).format(new Date(value));
}

export function formatIstDateTime(value) {
  if (!value) return 'Not recorded';
  return (
    new Intl.DateTimeFormat('en-IN', {
      timeZone: IST,
      dateStyle: 'medium',
      timeStyle: 'short'
    }).format(new Date(value)) + ' IST'
  );
}

export function formatIstFullDate(baseDate = new Date()) {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: IST,
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  }).format(baseDate);
}

export function formatIstLiveClock(baseDate = new Date()) {
  return (
    new Intl.DateTimeFormat('en-IN', {
      timeZone: IST,
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    }).format(baseDate) + ' IST'
  );
}

export function istGreeting(baseDate = new Date()) {
  const hour = Number(
    new Intl.DateTimeFormat('en-US', {
      timeZone: IST,
      hour: '2-digit',
      hourCycle: 'h23'
    }).format(baseDate)
  );
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export function formatDuration(startAt, endAt) {
  if (!startAt || !endAt) return '';
  const mins = Math.round((new Date(endAt).getTime() - new Date(startAt).getTime()) / 60000);
  if (!Number.isFinite(mins) || mins <= 0) return '';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h && m) return `${h}h ${m}m`;
  return h ? `${h}h` : `${m}m`;
}

export function isHttpUrl(value) {
  return typeof value === 'string' && /^https?:\/\/\S+$/i.test(value.trim());
}

export function humanizeToken(value) {
  if (!value) return '';
  return String(value)
    .toLowerCase()
    .split('_')
    .map(part => (part ? part[0].toUpperCase() + part.slice(1) : ''))
    .join(' ');
}

export function statusTone(status) {
  switch (status) {
    case 'PRESENT':
    case 'ON_TIME':
    case 'IN_PROGRESS':
    case 'CONFIRMED':
    case 'RESOLVED':
    case 'COMPLETED':
      return 'is-emerald';
    case 'LATE':
    case 'DELAYED':
    case 'OPEN':
    case 'EARLY_COMPLETION':
      return 'is-amber';
    case 'ABSENT':
    case 'TEACHER_ABSENT':
    case 'POSTPONED':
    case 'CANCELLED':
    case 'REJECTED':
      return 'is-red';
    default:
      return 'is-slate';
  }
}

export function lifecycleLabel(status) {
  switch (status) {
    case 'IN_PROGRESS':
      return 'Live now';
    case 'SCHEDULED':
      return 'Upcoming';
    case 'COMPLETED':
      return 'Completed';
    case 'POSTPONED':
      return 'Postponed';
    case 'CANCELLED':
      return 'Cancelled';
    default:
      return humanizeToken(status);
  }
}

export function sourceLabel(source) {
  switch (source) {
    case 'SELF':
      return 'Self check-in';
    case 'FACULTY':
      return 'Faculty mark';
    case 'SYSTEM':
      return 'System';
    case 'ADMIN_CORRECTION':
      return 'Admin correction';
    default:
      return source ? humanizeToken(source) : 'Pending';
  }
}

export function computeAttendanceStats(records = []) {
  const counts = { PRESENT: 0, LATE: 0, ABSENT: 0, PENDING: 0 };
  for (const r of records) {
    if (counts[r.status] !== undefined) counts[r.status] += 1;
  }
  const decided = counts.PRESENT + counts.LATE + counts.ABSENT;
  const attended = counts.PRESENT + counts.LATE;
  const rate = decided > 0 ? Math.round((attended / decided) * 100) : null;
  return { ...counts, total: records.length, decided, attended, rate };
}
