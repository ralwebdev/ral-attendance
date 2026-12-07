import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { mkdtemp, writeFile, unlink, rmdir } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';

const uri = process.env.TEST_MONGODB_URI;
describe.skipIf(!uri)('admin bootstrap command', () => {
  const dbName = `ral_bootstrap_test_${randomUUID().replaceAll('-', '')}`;
  const root = fileURLToPath(new URL('../..', import.meta.url));
  let env;
  beforeAll(async () => {
    const dbUrl = new URL(uri); dbUrl.pathname = `/${dbName}`;
    await mongoose.connect(dbUrl.toString(), { serverSelectionTimeoutMS: 5000 });
    env = { ...process.env, NODE_ENV: 'test', MONGODB_URI: dbUrl.toString(), APP_ORIGIN: 'http://localhost:5173', RAL_BOOTSTRAP_USER_ID: 'TEST-ADMIN', RAL_BOOTSTRAP_NAME: 'Test Admin', RAL_BOOTSTRAP_EMAIL: ' ADMIN@EXAMPLE.TEST ', RAL_BOOTSTRAP_PASSWORD: 'test-password-only-123' };
  });
  afterAll(async () => {
    if (mongoose.connection.readyState === 1 && mongoose.connection.name === dbName) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  it('seeds the configured admin once with a bcrypt hash and refuses subsequent runs', async () => {
    const npmCli = process.env.npm_execpath;
    expect(npmCli).toBeTruthy();
    const run = overrides => promisify(execFile)(process.execPath, [npmCli, 'run', 'seedAdmin'], { cwd: root, env: { ...env, ...overrides }, timeout: 30000, windowsHide: true });
    const result = await run({});
    expect(result.stdout).toContain('Admin created');
    expect(result.stdout).not.toContain(env.RAL_BOOTSTRAP_PASSWORD);
    const account = await mongoose.connection.db.collection('users').findOne({ userId: 'TEST-ADMIN' });
    expect(account.role).toBe('ADMIN');
    expect(account.name).toBe('Test Admin');
    expect(account.emailNormalized).toBe('admin@example.test');
    expect(account.passwordHash).not.toBe(env.RAL_BOOTSTRAP_PASSWORD);
    expect(await bcrypt.compare(env.RAL_BOOTSTRAP_PASSWORD, account.passwordHash)).toBe(true);
    await expect(run({ RAL_BOOTSTRAP_PASSWORD: 'different-password-123' })).rejects.toThrow();
    await expect(run({ RAL_BOOTSTRAP_PASSWORD: '' })).rejects.toThrow();
    expect(await mongoose.connection.db.collection('users').countDocuments()).toBe(1);
    expect((await mongoose.connection.db.collection('users').findOne({ userId: 'TEST-ADMIN' })).passwordHash).toBe(account.passwordHash);
  }, 30000);
  it('loads bootstrap values from a .env file when they are not inherited from the process', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'ral-bootstrap-test-'));
    const envFile = join(folder, '.env');
    const fileDbName = `${dbName}_dotenv`;
    const dbUrl = new URL(uri); dbUrl.pathname = `/${fileDbName}`;
    const childEnv = { ...process.env };
    for (const key of ['NODE_ENV', 'MONGODB_URI', 'APP_ORIGIN', 'RAL_BOOTSTRAP_USER_ID', 'RAL_BOOTSTRAP_NAME', 'RAL_BOOTSTRAP_EMAIL', 'RAL_BOOTSTRAP_PASSWORD']) delete childEnv[key];
    await writeFile(envFile, `NODE_ENV=test\nMONGODB_URI=${dbUrl}\nAPP_ORIGIN=http://localhost:5173\nRAL_BOOTSTRAP_USER_ID=FILE-ADMIN\nRAL_BOOTSTRAP_NAME=File Admin\nRAL_BOOTSTRAP_EMAIL=file-admin@example.test\nRAL_BOOTSTRAP_PASSWORD=test-file-password-123\n`);
    try {
      const script = fileURLToPath(new URL('../scripts/create-admin.js', import.meta.url));
      await promisify(execFile)(process.execPath, [script], { cwd: folder, env: childEnv, timeout: 30000, windowsHide: true });
      const fileDb = mongoose.connection.useDb(fileDbName);
      expect((await fileDb.collection('users').findOne({ userId: 'FILE-ADMIN' })).role).toBe('ADMIN');
    } finally {
      const fileDb = mongoose.connection.useDb(fileDbName);
      if (fileDb.name === fileDbName) await fileDb.dropDatabase();
      await unlink(envFile); await rmdir(folder);
    }
  }, 30000);
});
