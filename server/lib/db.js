import pg from 'pg';

const { Pool } = pg;

export function createDatabase(config) {
  if (!config.databaseUrl) {
    return {
      pool: null,
      configured: false,
      query: async () => {
        const err = new Error('Database is not configured.');
        err.statusCode = 503;
        throw err;
      },
      withTransaction: async () => {
        const err = new Error('Database is not configured.');
        err.statusCode = 503;
        throw err;
      },
      checkHealth: async () => ({ ok: false, status: 'unconfigured' }),
      close: async () => {},
    };
  }

  const ssl = config.databaseSsl
    ? { rejectUnauthorized: config.databaseSslRejectUnauthorized }
    : false;

  const pool = new Pool({
    connectionString: config.databaseUrl,
    ssl,
    max: 15,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    statement_timeout: 10_000,
    application_name: 'orbit-api',
  });

  pool.on('error', (err) => {
    console.error('[ORBIT-DB] Unexpected idle client error:', err.code || err.message);
  });

  async function withTransaction(fn) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // Ignore rollback failure when connection dropped
      }
      throw err;
    } finally {
      client.release();
    }
  }

  async function checkHealth() {
    try {
      await pool.query('SELECT 1');
      return { ok: true, status: 'connected' };
    } catch {
      return { ok: false, status: 'unavailable' };
    }
  }

  async function close() {
    await pool.end();
  }

  return {
    pool,
    configured: true,
    query: (text, params) => pool.query(text, params),
    withTransaction,
    checkHealth,
    close,
  };
}
