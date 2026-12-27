import { hashPassword } from './crypto.js';

/**
 * Lazily ensures a development-only demo administrator account exists when
 * DEMO_ADMIN_ENABLED=true and NODE_ENV !== 'production'.
 * Never overwrites an existing administrator's password or creates one in production.
 */
export async function ensureDemoAdminUser(db, config) {
  if (
    !config ||
    config.isProduction ||
    !config.demoAdminEnabled ||
    !config.demoAdminEmail ||
    !config.demoAdminPassword
  ) {
    return;
  }

  const email = String(config.demoAdminEmail).trim().toLowerCase();
  const { rows } = await db.query(
    'SELECT id FROM users WHERE email = $1',
    [email]
  );
  if (rows.length > 0) {
    // Preserve existing user/admin password untouched
    return;
  }

  const passwordHash = await hashPassword(config.demoAdminPassword);
  await db.query(
    `INSERT INTO users (name, email, password_hash, role, is_active)
     VALUES ($1, $2, $3, 'admin', TRUE)`,
    ['ORBIT Demo Admin', email, passwordHash]
  );
}

