import mongoose from 'mongoose';
import { loadConfig } from '../src/config/env.js';
import { connectDatabase } from '../src/config/database.js';
import { ensureIndexes } from '../src/config/indexes.js';
import { User, RefreshSession } from '../src/modules/auth/models.js';
import { IdempotencyReceipt } from '../src/modules/attendance/models.js';
import { RateLimitCounter } from '../src/middlewares/rate-limit-store.js';
import { directoryModels } from '../src/modules/directory/models.js';
import { schedulingModels } from '../src/modules/scheduling/models.js';
import { auditModels } from '../src/modules/audit/models.js';
import { issueModels } from '../src/modules/issues/models.js';
import { practiceModels } from '../src/modules/practice/models.js';

try {
  const config = loadConfig(); await connectDatabase(config.mongoUri);
  await ensureIndexes([User, RefreshSession, IdempotencyReceipt, RateLimitCounter, ...directoryModels, ...schedulingModels, ...auditModels, ...issueModels, ...practiceModels], 'create');
  console.log('Indexes created; run the API with a separate least-privilege identity.');
} catch { console.error('Index creation failed; check privileges, connectivity, and duplicate data.'); process.exitCode = 1; }
finally { await mongoose.disconnect(); }
