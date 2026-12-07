import nodemailer from 'nodemailer';
import { loadConfig } from '../config/env.js';
import { connectDatabase } from '../config/database.js';
import { issueModels } from '../modules/issues/models.js';
import { processOne } from '../modules/issues/worker.js';
import { ensureIndexes } from '../config/indexes.js';

try {
  const config = loadConfig();
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, EMAIL_FROM, EMAIL_INSTITUTION_CONTACT, EMAIL_MAX_ATTEMPTS, EMAIL_SEND_INTERVAL_MS } = process.env;
  const attempts = Number(EMAIL_MAX_ATTEMPTS), port = Number(SMTP_PORT), interval = Number(EMAIL_SEND_INTERVAL_MS);
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASSWORD || !EMAIL_FROM || !EMAIL_INSTITUTION_CONTACT?.trim() || !Number.isInteger(port) || port < 1 || port > 65535 || !Number.isInteger(attempts) || attempts < 1 || attempts > 20 || !/^\d+$/.test(EMAIL_SEND_INTERVAL_MS || '') || !Number.isInteger(interval) || interval < 1 || interval > 60000) throw new Error('Missing or invalid email configuration');
  await connectDatabase(config.mongoUri);
  const mode = process.env.DB_INDEX_MODE || (config.nodeEnv === 'production' ? 'verify' : 'create');
  if (config.nodeEnv === 'production' && mode !== 'verify') throw new Error('Production requires index verification mode');
  await ensureIndexes(issueModels, mode);
  const smtp = nodemailer.createTransport({ host: SMTP_HOST, port, secure: port === 465, requireTLS: true, auth: { user: SMTP_USER, pass: SMTP_PASSWORD }, connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 30000 });
  let lastSendStarted = 0;
  const transport = { async sendMail(message) { const wait = Math.max(0, lastSendStarted + interval - Date.now()); if (wait) await new Promise(resolve => setTimeout(resolve, wait)); lastSendStarted = Date.now(); return smtp.sendMail(message); } };
  let running = false;
  async function tick() { if (running) return; running = true; try { await processOne({ transport, from: EMAIL_FROM, contact: EMAIL_INSTITUTION_CONTACT.trim(), maxAttempts: attempts }); } catch { console.error(JSON.stringify({ level: 'error', message: 'Email worker failed; review queue' })); } finally { running = false; } }
  await tick(); setInterval(tick, 5000);
} catch { console.error(JSON.stringify({ level: 'error', message: 'Email worker startup failed: check configuration and database connectivity' })); process.exitCode = 1; }
