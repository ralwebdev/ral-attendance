import { createInterface } from 'node:readline/promises';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { loadConfig } from '../src/config/env.js';
import { connectDatabase } from '../src/config/database.js';
import { User } from '../src/modules/auth/models.js';

// Operator-only bootstrap; never expose this script over HTTP.
const input = createInterface({ input: process.stdin, output: process.stdout });
try {
  const config = loadConfig();
  await connectDatabase(config.mongoUri);
  await User.createIndexes();
  if (await User.exists({})) throw new Error('Bootstrap is only allowed on an empty user collection');
  const userId = (await input.question('Admin ID: ')).trim();
  const name = (await input.question('Name: ')).trim();
  const emailNormalized = (await input.question('Email: ')).trim().toLowerCase();
  const password = process.env.RAL_BOOTSTRAP_PASSWORD;
  if (!userId || !name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailNormalized) || !password || password.length < 12 || Buffer.byteLength(password) > 72) throw new Error('Valid details and RAL_BOOTSTRAP_PASSWORD (12–72 UTF-8 bytes) are required');
  await User.create({ userId, name, emailNormalized, passwordHash: await bcrypt.hash(password, 12), role: 'ADMIN' });
  console.log('Admin created. Remove the bootstrap password from your environment.');
} catch (error) { console.error(error.message); process.exitCode = 1; }
finally { input.close(); await mongoose.disconnect(); }
