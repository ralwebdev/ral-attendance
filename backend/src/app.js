import express from 'express';
import helmet from 'helmet';
import { randomUUID } from 'node:crypto';
import cookieParser from 'cookie-parser';
import { createAuth } from './modules/auth/routes.js';

export function createApp({ databaseReady, config, authConfig, sendReset }) {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use((req, res, next) => {
    req.requestId = randomUUID();
    res.set('X-Request-Id', req.requestId);
    next();
  });
  app.use(express.json({ limit: '32kb', strict: true }));
  app.use(cookieParser());
  if (config && authConfig) app.use('/api/v1/auth', createAuth({ config, authConfig, sendReset }).router);
  app.get('/health', (_req, res) => res.json({ data: { status: 'ok' }, meta: {} }));
  app.get('/ready', (_req, res) => {
    const ready = databaseReady();
    res.status(ready ? 200 : 503).json({ data: { status: ready ? 'ready' : 'not_ready' }, meta: {} });
  });
  app.use((req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Resource not found', requestId: req.requestId } }));
  app.use((err, req, res, _next) => {
    const status = err.type === 'entity.parse.failed' ? 400 : err.type === 'entity.too.large' ? 413 : 500;
    const code = status === 400 ? 'INVALID_JSON' : status === 413 ? 'PAYLOAD_TOO_LARGE' : 'INTERNAL_ERROR';
    if (status === 500) console.error(JSON.stringify({ level: 'error', requestId: req.requestId, code }));
    res.status(status).json({ error: { code, message: status === 500 ? 'Internal server error' : 'Invalid request body', requestId: req.requestId } });
  });
  return app;
}
