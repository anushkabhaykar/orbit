import crypto from 'node:crypto';
import { hashPassword } from './crypto.js';

export const DEFAULT_WORKSPACE_EMAIL = 'workspace@orbit.local';

/**
 * Resolves (and lazily provisions once) the dedicated non-admin PostgreSQL user
 * that owns open workspace briefs when ORBIT operates without user login/signup.
 * Existing user accounts and their briefs remain intact and untouched.
 */
export function createWorkspaceOwnerResolver(db, briefRepo) {
  let cachedOwner = null;
  let pendingPromise = null;

  async function resolveInternal() {
    if (cachedOwner) return cachedOwner;

    const existing = await db.query(
      `SELECT id, name, email, role, is_active, created_at
       FROM users
       WHERE email = $1`,
      [DEFAULT_WORKSPACE_EMAIL]
    );

    if (existing.rows.length > 0) {
      const row = existing.rows[0];
      cachedOwner = {
        id: row.id,
        name: row.name,
        email: row.email,
        role: 'user',
        isActive: row.is_active !== false,
        createdAt: row.created_at
          ? new Date(row.created_at).toISOString()
          : new Date().toISOString(),
      };
      return cachedOwner;
    }

    // Generate an unusable high-entropy password hash — this service row cannot log into Admin Portal
    const unusableSecret = crypto.randomBytes(32).toString('hex');
    const passwordHash = await hashPassword(unusableSecret);

    const created = await db.withTransaction(async (client) => {
      const checkAgain = await client.query(
        `SELECT id, name, email, role, is_active, created_at
         FROM users
         WHERE email = $1
         FOR UPDATE`,
        [DEFAULT_WORKSPACE_EMAIL]
      );
      if (checkAgain.rows.length > 0) {
        return checkAgain.rows[0];
      }

      const inserted = await client.query(
        `INSERT INTO users (name, email, password_hash, role, is_active)
         VALUES ($1, $2, $3, 'user', TRUE)
         RETURNING id, name, email, role, is_active, created_at`,
        ['ORBIT Workspace', DEFAULT_WORKSPACE_EMAIL, passwordHash]
      );
      const userRow = inserted.rows[0];

      if (briefRepo?.seedStarterBriefs) {
        await briefRepo.seedStarterBriefs(client, userRow.id);
      }
      return userRow;
    });

    cachedOwner = {
      id: created.id,
      name: created.name,
      email: created.email,
      role: 'user',
      isActive: created.is_active !== false,
      createdAt: created.created_at
        ? new Date(created.created_at).toISOString()
        : new Date().toISOString(),
    };
    return cachedOwner;
  }

  return {
    async getDefaultWorkspaceOwner() {
      if (cachedOwner) return cachedOwner;
      if (!pendingPromise) {
        pendingPromise = resolveInternal().finally(() => {
          pendingPromise = null;
        });
      }
      return pendingPromise;
    },
    clearCache() {
      cachedOwner = null;
    },
  };
}
