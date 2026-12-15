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
import { RateLimitCounter } from './middlewares/rate-limit-store.js';
import { createClockHealth } from './config/clock-health.js';
import { readCheckpoint, verifyAuditChain } from './modules/audit/verification.js';
import { ensureIndexes } from './config/indexes.js';
import { practiceModels } from './modules/practice/models.js';
import { loadOfficePolicy } from './modules/practice/policy.js';
import nodemailer from 'nodemailer';
import mongoose from 'mongoose';

let startupStage = 'application configuration';
try {
  const config = loadConfig();
  startupStage = 'authentication configuration';
  const authConfig = loadAuthConfig();
  startupStage = 'database connection';
  await connectDatabase(config.mongoUri);
  startupStage = 'database indexes';
  const indexMode = process.env.DB_INDEX_MODE || (config.nodeEnv === 'production' ? 'verify' : 'create');
  if (config.nodeEnv === 'production' && indexMode !== 'verify') throw new Error('Production requires index verification mode');
  await ensureIndexes([User, RefreshSession, IdempotencyReceipt, RateLimitCounter, ...directoryModels, ...schedulingModels, ...auditModels, ...issueModels, ...practiceModels], indexMode);
  startupStage = 'audit verification';
  await initializeAuditHead();
  const auditCheck = await verifyAuditChain(await readCheckpoint());
  if (auditCheck.valid === false || (config.nodeEnv === 'production' && !['VERIFIED', 'UNANCHORED_TAIL'].includes(auditCheck.status))) throw new Error('Audit verification failed or trusted checkpoint is unavailable');
  if (auditCheck.valid !== true) console.warn(JSON.stringify({ level: 'warn', message: 'Audit chain is not fully covered by an external checkpoint', status: auditCheck.status }));
  let sendReset;
  if (process.env.SMTP_HOST && process.env.SMTP_PORT && process.env.SMTP_USER && process.env.SMTP_PASSWORD && process.env.EMAIL_FROM) {
    const transport = nodemailer.createTransport({ host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT), secure: Number(process.env.SMTP_PORT) === 465, requireTLS: true, auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD } });
    sendReset = (to, url) => transport.sendMail({ from: process.env.EMAIL_FROM, to, subject: 'RAL password reset', text: `Use this link to reset your password: ${url}\nIf you did not request this, ignore this message.` });
  }
  const attendancePolicy = loadAttendancePolicy();
  if (!attendancePolicy) console.warn(JSON.stringify({ level: 'warn', message: 'Attendance punches unavailable: policy configuration is incomplete or invalid' }));
  const officePolicy = loadOfficePolicy();
  if (!officePolicy) console.warn(JSON.stringify({ level: 'warn', message: 'Seat booking unavailable: office hours configuration is incomplete or invalid' }));
  const clockHealth = createClockHealth();
  let lastClockStatus;
  async function refreshClock() {
    await clockHealth.refresh();
    const status = clockHealth.get().status;
    if (status !== lastClockStatus) console.log(JSON.stringify({ level: status === 'SYNCHRONIZED' ? 'info' : 'warn', message: 'Server clock health changed', status }));
    lastClockStatus = status;
  }
  await refreshClock();
  setInterval(() => { refreshClock().catch(() => {}); }, 30000).unref();
  startupStage = 'API listener';
  const server = createApp({ databaseReady, config, authConfig, sendReset, attendancePolicy, clockHealth, officePolicy }).listen(config.port, () => console.log(JSON.stringify({ level: 'info', message: 'API listening', port: config.port })));
  server.on('error', async error => {
    console.error(JSON.stringify({ level: 'error', message: 'Startup failed', stage: 'API listener', detail: error.code || error.name }));
    process.exitCode = 1;
    await mongoose.disconnect();
  });
} catch (error) {
  const safeDetail = startupStage.endsWith('configuration') ? error.message : error.codeName || error.name || 'Error';
  console.error(JSON.stringify({ level: 'error', message: 'Startup failed', stage: startupStage, detail: safeDetail }));
  process.exitCode = 1;
}
