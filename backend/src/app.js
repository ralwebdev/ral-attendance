import express from 'express';
import helmet from 'helmet';
import { randomUUID } from 'node:crypto';
import cookieParser from 'cookie-parser';
import { createAuth } from './modules/auth/routes.js';
import { createDirectory } from './modules/directory/routes.js';
import { createScheduling } from './modules/scheduling/routes.js';
import { createAttendance } from './modules/attendance/routes.js';
import { createIssues } from './modules/issues/routes.js';
import { createReports } from './modules/reports/routes.js';
import { createAudit } from './modules/audit/routes.js';
import { createPractice } from './modules/practice/routes.js';

export function createApp({ databaseReady, config, authConfig, sendReset, attendancePolicy, clockHealth, officePolicy }) {
  const app = express();
  app.disable('x-powered-by');
  if (config?.trustProxyHops) app.set('trust proxy', config.trustProxyHops);
  app.use(helmet());
  app.use((req, res, next) => {
    req.requestId = randomUUID();
    res.set('X-Request-Id', req.requestId);
    next();
  });
  app.use(express.json({ limit: '32kb', strict: true }));
  app.use(cookieParser());
  if (config && authConfig) {
    const auth = createAuth({ config, authConfig, sendReset });
    app.use('/api/v1/auth', auth.router);
    app.use('/api/v1', createAudit(auth));
    app.use('/api/v1', createReports(auth));
    app.use('/api/v1', createIssues(auth));
    app.use('/api/v1', createAttendance(auth, { attendancePolicy, clockHealth }));
    app.use('/api/v1', createScheduling(auth));
    app.use('/api/v1', createPractice(auth, officePolicy));
    app.use('/api/v1', createDirectory(auth));
  }
  app.get('/health', (_req, res) => res.json({ data: { status: 'ok' }, meta: {} }));
  app.get('/ready', (_req, res) => {
    const ready = databaseReady();
    res.status(ready ? 200 : 503).json({ data: { status: ready ? 'ready' : 'not_ready' }, meta: {} });
  });
  app.use((req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Resource not found', requestId: req.requestId } }));
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const status = err.type === 'entity.parse.failed' ? 400 : err.type === 'entity.too.large' ? 413 : err.code === 11000 ? 409 : 500;
    const code = status === 400 ? 'INVALID_JSON' : status === 413 ? 'PAYLOAD_TOO_LARGE' : status === 409 ? 'CONFLICT' : 'INTERNAL_ERROR';
    if (status === 500) console.error(JSON.stringify({ level: 'error', requestId: req.requestId, code }));
    res.status(status).json({ error: { code, message: status === 500 ? 'Internal server error' : status === 409 ? 'Resource already exists' : 'Invalid request body', requestId: req.requestId } });
  });
  return app;
}
