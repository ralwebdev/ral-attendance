import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { z } from 'zod';
import { loadConfig } from '../src/config/env.js';
import { connectDatabase } from '../src/config/database.js';
import { User } from '../src/modules/auth/models.js';

// Operator-only bootstrap; never expose this script over HTTP.
try {
  const config = loadConfig();
  const parsed = z.object({
    RAL_BOOTSTRAP_USER_ID: z.string().trim().min(1).max(120),
    RAL_BOOTSTRAP_NAME: z.string().trim().min(1).max(120),
    RAL_BOOTSTRAP_EMAIL: z.string().trim().pipe(z.email().max(254)).transform(value => value.toLowerCase()),
    RAL_BOOTSTRAP_PASSWORD: z.string().min(12).refine(value => Buffer.byteLength(value, 'utf8') <= 72)
  }).safeParse(process.env);
  if (!parsed.success) throw new Error('Set valid RAL_BOOTSTRAP_USER_ID, RAL_BOOTSTRAP_NAME, RAL_BOOTSTRAP_EMAIL and RAL_BOOTSTRAP_PASSWORD in backend/.env. Password must be at least 12 characters and at most 72 UTF-8 bytes.');
  const { RAL_BOOTSTRAP_USER_ID: userId, RAL_BOOTSTRAP_NAME: name, RAL_BOOTSTRAP_EMAIL: emailNormalized, RAL_BOOTSTRAP_PASSWORD: password } = parsed.data;
  await connectDatabase(config.mongoUri);
  await User.createIndexes();
  if (await User.exists({})) throw new Error('Bootstrap is only allowed on an empty user collection');
  await User.create({ userId, name, emailNormalized, passwordHash: await bcrypt.hash(password, 12), role: 'ADMIN' });
  console.log('Admin created. Remove bootstrap credentials from backend/.env and your environment.');
} catch (error) { console.error(error.message); process.exitCode = 1; }
finally { await mongoose.disconnect(); }
