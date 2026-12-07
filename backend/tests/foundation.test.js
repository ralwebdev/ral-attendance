import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config/env.js';

const env = { MONGODB_URI: 'mongodb://localhost:27017/ral', APP_ORIGIN: 'http://localhost:5173' };
describe('foundation', () => {
  it('validates required configuration and production origin', () => {
    expect(loadConfig(env).timezone).toBe('Asia/Kolkata');
    expect(() => loadConfig({})).toThrow();
    expect(() => loadConfig({ ...env, NODE_ENV: 'production' })).toThrow();
    expect(() => loadConfig({ ...env, PORT: '0' })).toThrow();
  });
  it('reports liveness and database readiness separately', async () => {
    const app = createApp({ databaseReady: () => false });
    expect((await request(app).get('/health')).status).toBe(200);
    expect((await request(app).get('/ready')).status).toBe(503);
    expect((await request(createApp({ databaseReady: () => true })).get('/ready')).status).toBe(200);
  });
  it('returns safe errors with request IDs and security headers', async () => {
    const app = createApp({ databaseReady: () => false });
    const missing = await request(app).get('/api/v1/unknown');
    expect(missing.status).toBe(404);
    expect(missing.body.error.requestId).toBe(missing.headers['x-request-id']);
    expect(missing.headers['x-content-type-options']).toBe('nosniff');
    const malformed = await request(app).post('/api/v1/unknown').set('Content-Type', 'application/json').send('{');
    expect(malformed.status).toBe(400);
    expect(malformed.body.error.code).toBe('INVALID_JSON');
  });
});
