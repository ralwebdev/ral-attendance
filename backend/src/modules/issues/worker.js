import { randomUUID } from 'node:crypto';
import { OutboxEvent, EmailLog } from './models.js';

const formatTime = value => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
const safe = value => String(value ?? '').replace(/[\x00-\x1f\x7f]/g, ' ');
export function renderEmail(event, contact) {
  const p = event.payload;
  const label = p.issueType.replaceAll('_', ' ');
  const verified = event.type === 'CONFIRMED';
  return {
    subject: `[RAL] ${verified ? label : 'Issue reported'} — ${safe(p.batchCode)} — ${safe(p.dateIST)}`,
    text: [`Red Apple Learning class ${verified ? 'alert' : 'issue report (unverified)'}`, `Event: ${label}`, `Batch: ${safe(p.batchCode)}`, `Course: ${safe(p.course)}`, `Mode: ${safe(p.mode)}`, `Scheduled: ${formatTime(p.scheduledStartAt)} to ${formatTime(p.scheduledEndAt)} IST`, ...(p.subjectName ? [`Affected student: ${safe(p.subjectName)}`] : []), verified ? 'Please follow up with the institution for next steps.' : 'An authorized reviewer must assess this report.', `Contact: ${safe(contact)}`].join('\n')
  };
}

// Expired in-flight provider calls are ambiguous. Never silently resend them.
export async function recoverExpired(now = new Date()) {
  const expired = await OutboxEvent.find({ state: 'PROCESSING', leaseUntil: { $lte: now } }).select('_id leaseOwner').lean();
  for (const event of expired) {
    const locked = await OutboxEvent.findOneAndUpdate({ _id: event._id, state: 'PROCESSING', leaseOwner: event.leaseOwner, leaseUntil: { $lte: now } }, { $set: { state: 'REVIEW_REQUIRED' }, $unset: { leaseOwner: 1, leaseUntil: 1 } }, { new: true });
    if (locked) await EmailLog.updateMany({ outboxId: event._id, status: 'PROCESSING' }, { $set: { status: 'UNCERTAIN', lastErrorCode: 'LEASE_EXPIRED' }, $unset: { attemptOwner: 1 } });
  }
}

export async function processOne({ transport, from, contact, maxAttempts, sendIntervalMs = 0, now = () => new Date() }) {
  await recoverExpired(now());
  const owner = randomUUID();
  const event = await OutboxEvent.findOneAndUpdate({ state: 'PENDING', nextAttemptAt: { $lte: now() } }, { $set: { state: 'PROCESSING', leaseOwner: owner, leaseUntil: new Date(now().getTime() + 120000) } }, { sort: { nextAttemptAt: 1, _id: 1 }, new: true }).lean();
  if (!event) return false;
  const email = renderEmail(event, contact);
  let stopped = false, sentCount = 0;
  while (!stopped) {
    if (sentCount && sendIntervalMs) await new Promise(resolve => setTimeout(resolve, sendIntervalMs));
    const lease = await OutboxEvent.updateOne({ _id: event._id, state: 'PROCESSING', leaseOwner: owner, leaseUntil: { $gt: now() } }, { $set: { leaseUntil: new Date(now().getTime() + 120000) } });
    if (!lease.matchedCount) return true;
    const recipient = await EmailLog.findOneAndUpdate({ outboxId: event._id, status: 'PENDING', nextAttemptAt: { $lte: now() } }, { $set: { status: 'PROCESSING', attemptOwner: owner }, $inc: { attempts: 1 } }, { sort: { _id: 1 }, new: true }).lean();
    if (!recipient) break;
    sentCount++;
    if (!await OutboxEvent.exists({ _id: event._id, state: 'PROCESSING', leaseOwner: owner, leaseUntil: { $gt: now() } })) {
      await EmailLog.updateOne({ _id: recipient._id, status: 'PROCESSING', attemptOwner: owner }, { $set: { status: 'PENDING' }, $unset: { attemptOwner: 1 } });
      return true;
    }
    try {
      const response = await transport.sendMail({ from, to: recipient.recipient, ...email });
      const accepted = Array.isArray(response.accepted) && response.accepted.some(value => String(value).toLowerCase() === recipient.recipient);
      if (!accepted) {
        await EmailLog.updateOne({ _id: recipient._id, status: 'PROCESSING', attemptOwner: owner }, { $set: { status: 'FAILED', lastErrorCode: 'NOT_ACCEPTED' }, $unset: { attemptOwner: 1 } });
        stopped = true;
      } else await EmailLog.updateOne({ _id: recipient._id, status: 'PROCESSING', attemptOwner: owner }, { $set: { status: 'ACCEPTED', acceptedAt: now(), ...(response.messageId ? { providerMessageId: String(response.messageId).slice(0, 500) } : {}) }, $unset: { attemptOwner: 1, lastErrorCode: 1 } });
    } catch (error) {
      const code = Number(error?.responseCode);
      const transient = code >= 400 && code < 500;
      const permanent = code >= 500 && code < 600;
      const status = transient && recipient.attempts < maxAttempts ? 'PENDING' : permanent || transient ? 'FAILED' : 'UNCERTAIN';
      const backoff = Math.min(3600000, 60000 * 2 ** Math.min(recipient.attempts - 1, 6));
      await EmailLog.updateOne({ _id: recipient._id, status: 'PROCESSING', attemptOwner: owner }, { $set: { status, lastErrorCode: transient || permanent ? `SMTP_${code}` : 'UNCERTAIN_PROVIDER_OUTCOME', ...(status === 'PENDING' ? { nextAttemptAt: new Date(now().getTime() + backoff) } : {}) }, $unset: { attemptOwner: 1 } });
      if (status !== 'PENDING') stopped = true;
    }
  }
  const remaining = await EmailLog.find({ outboxId: event._id, status: { $in: ['PENDING', 'PROCESSING', 'UNCERTAIN', 'FAILED'] } }).lean();
  const attention = remaining.some(row => ['PROCESSING', 'UNCERTAIN', 'FAILED'].includes(row.status));
  const pending = remaining.filter(row => row.status === 'PENDING');
  const state = attention ? 'REVIEW_REQUIRED' : pending.length ? 'PENDING' : 'COMPLETE';
  const nextAttemptAt = pending.length ? new Date(Math.min(...pending.map(row => row.nextAttemptAt.getTime()))) : now();
  await OutboxEvent.updateOne({ _id: event._id, state: 'PROCESSING', leaseOwner: owner }, { $set: { state, nextAttemptAt }, $unset: { leaseOwner: 1, leaseUntil: 1 } });
  return true;
}
