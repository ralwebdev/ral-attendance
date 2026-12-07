import { User } from '../auth/models.js';
import { Batch, Course, StudentProfile } from '../directory/models.js';
import { OutboxEvent, EmailLog, Notification } from './models.js';

const normalize = value => typeof value === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()) ? value.trim().toLowerCase() : null;
export async function resolveRecipients(classSession, issue, type, session) {
  const adminRoles = type === 'UNVERIFIED' ? ['ADMIN'] : ['ADMIN', 'CEO'];
  const leaders = await User.find({ role: { $in: adminRoles }, isActive: true }).select('emailNormalized role').session(session).lean();
  const faculty = await User.findOne({ _id: classSession.teacherId, role: 'FACULTY', isActive: true }).select('emailNormalized').session(session).lean();
  const targetIds = type === 'UNVERIFIED' ? [] : issue.type === 'STUDENT_ABSENT' ? [issue.subjectId] : classSession.rosterIds;
  const students = targetIds.length ? await User.find({ _id: { $in: targetIds }, role: 'STUDENT', isActive: true }).select('emailNormalized').session(session).lean() : [];
  const profiles = targetIds.length ? await StudentProfile.find({ userId: { $in: targetIds } }).select('userId parentEmail').session(session).lean() : [];
  const recipientSet = new Set(); let missing = 0;
  const add = value => { const email = normalize(value); if (email) recipientSet.add(email); else missing++; };
  const admins = leaders.filter(user => user.role === 'ADMIN');
  if (!admins.length) missing++;
  if (type !== 'UNVERIFIED' && !leaders.some(user => user.role === 'CEO')) missing++;
  leaders.forEach(user => add(user.emailNormalized));
  if (!faculty) missing++; else add(faculty.emailNormalized);
  const studentMap = new Map(students.map(user => [String(user._id), user]));
  const profileMap = new Map(profiles.map(profile => [String(profile.userId), profile]));
  for (const targetId of targetIds) { add(studentMap.get(String(targetId))?.emailNormalized); add(profileMap.get(String(targetId))?.parentEmail); }
  return { recipients: [...recipientSet].sort(), missing };
}

export async function queueIssueEvent({ issue, classSession, type, session }) {
  const { recipients, missing } = await resolveRecipients(classSession, issue, type, session);
  const batch = await Batch.findById(classSession.batchId).session(session).lean();
  const course = batch ? await Course.findById(batch.courseId).session(session).lean() : null;
  const subject = type === 'CONFIRMED' && issue.type === 'STUDENT_ABSENT' ? await User.findById(issue.subjectId).select('name').session(session).lean() : null;
  const missingMetadata = !batch?.batchCode || !course?.name || (type === 'CONFIRMED' && issue.type === 'STUDENT_ABSENT' && !subject?.name);
  const [event] = await OutboxEvent.create([{ eventKey: `${issue._id}:${type}`, issueId: issue._id, sessionId: classSession._id, type, state: missing || !recipients.length || missingMetadata ? 'REVIEW_REQUIRED' : 'PENDING', payload: { issueType: issue.type, batchCode: batch?.batchCode || '', course: course?.name || '', mode: classSession.mode, dateIST: classSession.dateIST, scheduledStartAt: classSession.scheduledStartAt.toISOString(), scheduledEndAt: classSession.scheduledEndAt.toISOString(), ...(subject ? { subjectName: subject.name } : {}), missingContacts: missing, missingMetadata: Boolean(missingMetadata) } }], { session });
  if (recipients.length) await EmailLog.insertMany(recipients.map(recipient => ({ outboxId: event._id, recipient })), { session });
  return { event, recipientCount: recipients.length, missingContacts: missing };
}

export async function notifyUsers({ userIds, eventId, issueId, type, session }) {
  const unique = [...new Set(userIds.map(String))];
  if (unique.length) await Notification.insertMany(unique.map(userId => ({ userId, eventId, issueId, type })), { session });
}
