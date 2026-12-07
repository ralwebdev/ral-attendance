import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import express from 'express';
import cookieParser from 'cookie-parser';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { createAuth } from '../src/modules/auth/routes.js';
import { User, RefreshSession } from '../src/modules/auth/models.js';

const uri = process.env.TEST_MONGODB_URI;
describe.skipIf(!uri)('authentication against MongoDB', () => {
  const config = { nodeEnv: 'test', appOrigin: 'http://localhost:5173' };
  const authConfig = { secret: 'test-secret-that-is-long-enough-for-jwt', accessSeconds: 300, refreshSeconds: 3600, resetSeconds: 300 };
  const dbName = `ral_auth_test_${randomUUID().replaceAll('-', '')}`;
  let app, resetUrl;
  const sendReset = async (_email, url) => { resetUrl = url; };
  const csrf = async agent => (await agent.get('/api/v1/auth/csrf')).body.data.csrfToken;
  const post = (agent, path, value, data) => agent.post(`/api/v1/auth/${path}`).set('Origin', config.appOrigin).set('X-CSRF-Token', value).send(data);
  beforeAll(async () => {
    await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 5000 });
    await Promise.all([User.createIndexes(), RefreshSession.createIndexes()]);
    await User.create({ userId: 'STU-1', name: 'Student', emailNormalized: 'student@example.org', passwordHash: await bcrypt.hash('correct-password-123', 12), role: 'STUDENT' });
    app = createApp({ databaseReady: () => true, config, authConfig, sendReset });
  });
  afterAll(async () => {
    if (mongoose.connection.readyState === 1 && mongoose.connection.name === dbName) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  it('rejects CSRF and invalid credentials, rotates refresh and revokes logout', async () => {
    const agent = request.agent(app);
    const value = await csrf(agent);
    expect((await agent.post('/api/v1/auth/login').send({ identifier: 'STU-1', password: 'wrong' })).status).toBe(403);
    expect((await post(agent, 'login', value, { identifier: 'STU-1', password: 'wrong' })).status).toBe(401);
    const login = await post(agent, 'login', value, { identifier: 'STU-1', password: 'correct-password-123' });
    expect(login.status).toBe(200);
    expect(login.body.data.user.role).toBe('STUDENT');
    const oldRefresh = login.headers['set-cookie'].find(c => c.startsWith('ral_refresh=')).split(';')[0];
    expect((await agent.get('/api/v1/auth/me')).status).toBe(200);
    expect((await post(agent, 'refresh', value, {})).status).toBe(200);
    const replay = await request(app).post('/api/v1/auth/refresh').set('Origin', config.appOrigin).set('X-CSRF-Token', value).set('Cookie', [oldRefresh, `ral_csrf=${value}`]).send({});
    expect(replay.status).toBe(401);
    expect((await agent.get('/api/v1/auth/me')).status).toBe(401);
    expect((await post(agent, 'logout', value, {})).status).toBe(200);
    expect((await agent.get('/api/v1/auth/me')).status).toBe(401);
  });
  it('uses one-use reset tokens and invalidates existing sessions', async () => {
    const agent = request.agent(app); const value = await csrf(agent);
    expect((await post(agent, 'login', value, { identifier: 'STU-1', password: 'correct-password-123' })).status).toBe(200);
    const known = await post(agent, 'forgot-password', value, { identifier: 'STU-1' });
    const unknown = await post(agent, 'forgot-password', value, { identifier: 'unknown' });
    expect(known.body).toEqual(unknown.body);
    const reset = new URL(resetUrl).searchParams.get('reset');
    expect((await post(agent, 'reset-password', value, { token: reset, newPassword: 'new-password-123' })).status).toBe(200);
    expect((await agent.get('/api/v1/auth/me')).status).toBe(401);
    expect((await post(agent, 'reset-password', value, { token: reset, newPassword: 'new-password-123' })).status).toBe(400);
    expect((await post(agent, 'login', value, { identifier: 'STU-1', password: 'new-password-123' })).status).toBe(200);
  });
  it('denies inactive users and enforces explicit role checks', async () => {
    const agent = request.agent(app); const value = await csrf(agent);
    expect((await post(agent, 'login', value, { identifier: 'STU-1', password: 'new-password-123' })).status).toBe(200);
    await User.updateOne({ userId: 'STU-1' }, { isActive: false });
    expect((await agent.get('/api/v1/auth/me')).status).toBe(401);
    expect((await post(agent, 'login', value, { identifier: 'STU-1', password: 'new-password-123' })).status).toBe(401);
    const auth = createAuth({ config, authConfig, sendReset });
    const probe = express(); probe.use(cookieParser());
    probe.use((req, _res, next) => { req.requestId = 'test'; req.user = { role: req.get('Test-Role') }; next(); });
    probe.get('/admin', auth.authorize('ADMIN'), (_req, res) => res.sendStatus(200));
    for (const role of ['CEO', 'FACULTY', 'STUDENT']) expect((await request(probe).get('/admin').set('Test-Role', role)).status).toBe(403);
    expect((await request(probe).get('/admin').set('Test-Role', 'ADMIN')).status).toBe(200);
  });
  it('authenticates each documented role and preserves its identity', async () => {
    const passwordHash = await bcrypt.hash('role-password-123', 12);
    for (const role of ['ADMIN', 'CEO', 'FACULTY', 'STUDENT']) {
      await User.create({ userId: `ROLE-${role}`, name: role, emailNormalized: `role-${role.toLowerCase()}@example.org`, passwordHash, role });
      const agent = request.agent(app); const value = await csrf(agent);
      const response = await post(agent, 'login', value, { identifier: `ROLE-${role}`, password: 'role-password-123' });
      expect(response.status).toBe(200);
      expect((await agent.get('/api/v1/auth/me')).body.data.user.role).toBe(role);
    }
  });
  it('revokes the refresh family when logout races a refresh', async () => {
    const agent = request.agent(app); const value = await csrf(agent);
    const login = await post(agent, 'login', value, { identifier: 'ROLE-ADMIN', password: 'role-password-123' });
    expect(login.status).toBe(200);
    const refreshCookie = login.headers['set-cookie'].find(c => c.startsWith('ral_refresh=')).split(';')[0];
    const make = path => request(app).post(`/api/v1/auth/${path}`).set('Origin', config.appOrigin).set('X-CSRF-Token', value).set('Cookie', [refreshCookie, `ral_csrf=${value}`]).send({});
    const [refresh, logout] = await Promise.all([make('refresh'), make('logout')]);
    expect(logout.status).toBe(200);
    if (refresh.status === 200) {
      const access = refresh.headers['set-cookie'].find(c => c.startsWith('ral_access=')).split(';')[0];
      expect((await request(app).get('/api/v1/auth/me').set('Cookie', access)).status).toBe(401);
    } else expect(refresh.status).toBe(401);
  });
});
