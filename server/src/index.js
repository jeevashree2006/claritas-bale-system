import app from './app.js';
import { env } from './config/env.js';
import { pingDatabase } from './config/db.js';
import { startScheduler } from './modules/system/daily-cycle.service.js';

app.listen(env.port, async () => {
  console.log(`[api] Claritas API running on http://localhost:${env.port}/api (${env.nodeEnv})`);
  try {
    await pingDatabase();
    console.log(`[db] Connected to MySQL ${env.db.host}:${env.db.port}/${env.db.database}`);
    startScheduler();
  } catch (err) {
    console.error(`[db] Cannot reach MySQL at ${env.db.host}:${env.db.port}/${env.db.database} – ${err.message}`);
    console.error('[db] Check server/.env, then run "npm run db:setup" in /server.');
  }
});
