import { loadConfig } from '../config/env.js';
import { connectDatabase } from '../config/database.js';
import { schedulingModels } from '../modules/scheduling/models.js';
import { runScheduler } from '../modules/scheduling/service.js';
import { validDate } from '../modules/scheduling/time.js';
import { ensureIndexes } from '../config/indexes.js';

try {
  const config = loadConfig();
  const startDate = process.env.SCHEDULER_START_DATE;
  if (!startDate || !validDate(startDate)) throw new Error('SCHEDULER_START_DATE is required');
  await connectDatabase(config.mongoUri);
  const mode = process.env.DB_INDEX_MODE || (config.nodeEnv === 'production' ? 'verify' : 'create');
  if (config.nodeEnv === 'production' && mode !== 'verify') throw new Error('Production requires index verification mode');
  await ensureIndexes(schedulingModels, mode);
  let running = false;
  async function tick() {
    if (running) return; running = true;
    try { const result = await runScheduler({ startDate }); if (result.acquired) console.log(JSON.stringify({ level: 'info', message: 'Scheduler run completed', ...result })); }
    catch (error) { console.error(JSON.stringify({ level: 'error', message: 'Scheduler run failed', reason: error.message })); }
    finally { running = false; }
  }
  await tick();
  setInterval(tick, 60_000);
} catch { console.error(JSON.stringify({ level: 'error', message: 'Scheduler startup failed: check configuration and database connectivity' })); process.exitCode = 1; }
