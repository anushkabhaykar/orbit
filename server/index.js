import { loadConfig, validateStartupConfig } from './config.js';
import { createApp } from './app.js';
import { runMigrations } from './lib/migrate.js';

async function start() {
  const config = loadConfig();
  const errors = validateStartupConfig(config);
  if (errors.length > 0) {
    console.error('[ORBIT-API] Configuration error:');
    for (const msg of errors) {
      console.error(`  - ${msg}`);
    }
    process.exit(1);
  }

  const { app, db } = createApp({ config });

  try {
    const applied = await runMigrations(db);
    if (applied.length > 0) {
      console.log(`[ORBIT-DB] Applied migrations: ${applied.join(', ')}`);
    } else {
      console.log('[ORBIT-DB] Schema is up to date.');
    }
  } catch (err) {
    console.error('[ORBIT-DB] Could not connect or migrate PostgreSQL:', err.code || err.message);
    await db.close().catch(() => {});
    process.exit(1);
  }

  const server = app.listen(config.port, config.host, () => {
    console.log(
      `[ORBIT-API] Listening on http://${config.host}:${config.port} (${config.nodeEnv})`
    );
  });

  let shuttingDown = false;
  async function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[ORBIT-API] Received ${signal}, shutting down cleanly...`);
    server.close(async () => {
      await db.close().catch(() => {});
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 5000).unref();
  }

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

start();
