import { createApp } from './app.js';
import { loadConfig } from './config/env.js';
import { connectDatabase, databaseReady } from './config/database.js';
import { loadAuthConfig } from './modules/auth/config.js';
import { User, RefreshSession } from './modules/auth/models.js';
import { directoryModels } from './modules/directory/models.js';
import { schedulingModels } from './modules/scheduling/models.js';
import { auditModels } from './modules/audit/models.js';
import { initializeAuditHead } from './modules/audit/service.js';
import { IdempotencyReceipt } from './modules/attendance/models.js';
import { loadAttendancePolicy } from './modules/attendance/policy.js';
import { issueModels } from './modules/issues/models.js';
import nodemailer from 'nodemailer';

try {
  const config = loadConfig();
  const authConfig = loadAuthConfig();
  await connectDatabase(config.mongoUri);
  await Promise.all([User.createIndexes(), RefreshSession.createIndexes(), IdempotencyReceipt.createIndexes(), ...[...directoryModels, ...schedulingModels, ...auditModels, ...issueModels].map(model => model.createIndexes())]);
  await initializeAuditHead();
  let sendReset;
  if (process.env.SMTP_HOST && process.env.SMTP_PORT && process.env.SMTP_USER && process.env.SMTP_PASSWORD && process.env.EMAIL_FROM) {
    const transport = nodemailer.createTransport({ host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT), secure: Number(process.env.SMTP_PORT) === 465, requireTLS: true, auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD } });
    sendReset = (to, url) => transport.sendMail({ from: process.env.EMAIL_FROM, to, subject: 'RAL password reset', text: `Use this link to reset your password: ${url}\nIf you did not request this, ignore this message.` });
  }
  const attendancePolicy = loadAttendancePolicy();
  if (!attendancePolicy) console.warn(JSON.stringify({ level: 'warn', message: 'Attendance punches unavailable: policy configuration is incomplete or invalid' }));
  createApp({ databaseReady, config, authConfig, sendReset, attendancePolicy }).listen(config.port, () => console.log(JSON.stringify({ level: 'info', message: 'API listening', port: config.port })));
} catch {
  console.error(JSON.stringify({ level: 'error', message: 'Startup failed: check configuration and database connectivity' }));
  process.exitCode = 1;
}
