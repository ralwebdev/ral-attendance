import { createApp } from './app.js';
import { loadConfig } from './config/env.js';
import { connectDatabase, databaseReady } from './config/database.js';

try {
  const config = loadConfig();
  await connectDatabase(config.mongoUri);
  createApp({ databaseReady }).listen(config.port, () => console.log(JSON.stringify({ level: 'info', message: 'API listening', port: config.port })));
} catch {
  console.error(JSON.stringify({ level: 'error', message: 'Startup failed: check configuration and database connectivity' }));
  process.exitCode = 1;
}
