import { loadConfig } from '../config/env.js';
import { connectDatabase } from '../config/database.js';
import { schedulingModels } from '../modules/scheduling/models.js';
import { runScheduler } from '../modules/scheduling/service.js';
import { validDate } from '../modules/scheduling/time.js';

try {
  const config = loadConfig();
  const startDate = process.env.SCHEDULER_START_DATE;
  if (!startDate || !validDate(startDate)) throw new Error('SCHEDULER_START_DATE is required');
  await connectDatabase(config.mongoUri);
  await Promise.all(schedulingModels.map(model => model.createIndexes()));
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
