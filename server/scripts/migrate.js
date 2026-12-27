import { loadConfig } from '../config.js';
import { createDatabase } from '../lib/db.js';
import { runMigrations } from '../lib/migrate.js';

async function main() {
  const config = loadConfig();
  if (!config.databaseUrl) {
    console.error('[ORBIT-MIGRATE] DATABASE_URL is not set in .env.');
    process.exit(1);
  }

  const db = createDatabase(config);
  try {
    const applied = await runMigrations(db);
    if (applied.length > 0) {
      console.log(`[ORBIT-MIGRATE] Applied: ${applied.join(', ')}`);
    } else {
      console.log('[ORBIT-MIGRATE] No pending migrations.');
    }
  } catch (err) {
    console.error('[ORBIT-MIGRATE] Failed:', err.code || err.message);
    process.exitCode = 1;
  } finally {
    await db.close().catch(() => {});
  }
}

main();
