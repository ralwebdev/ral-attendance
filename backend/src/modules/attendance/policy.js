const fields = {
  grace: 'ATTENDANCE_GRACE_TIME_MINUIT',
  facultyOpen: 'FACULTY_CHECKIN_OPEN_BEFORE_MINUTES',
  facultyClose: 'FACULTY_CHECKIN_CLOSE_AFTER_MINUTES',
  studentOpen: 'STUDENT_CHECKIN_OPEN_BEFORE_MINUTES',
  studentClose: 'STUDENT_CHECKIN_CLOSE_AFTER_MINUTES',
  earlyCompletion: 'EARLY_COMPLETION_THRESHOLD_MINUTES'
};
export function loadAttendancePolicy(env = process.env) {
  const values = {};
  for (const [key, name] of Object.entries(fields)) {
    if (typeof env[name] !== 'string' || !/^\d+$/.test(env[name])) return null;
    const minutes = Number(env[name]);
    if (!Number.isSafeInteger(minutes) || minutes > 10080) return null;
    values[key] = minutes;
  }
  return values;
}
