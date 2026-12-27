import crypto from 'node:crypto';
import { hashPassword, hashSessionToken } from './crypto.js';

export const DEFAULT_WORKSPACE_EMAIL = 'workspace@orbit.local';

/**
 * Resolves a non-admin workspace owner in PostgreSQL without requiring Login/Signup.
 * Supports unguessable HttpOnly cookie tokens (`workspace_tokens`) so each browser
 * workspace stays private across refreshes/restarts while existing DB records stay intact.
 */
export function createWorkspaceOwnerResolver(db, briefRepo, config = {}) {
  let fallbackOwner = null;
  let pendingFallback = null;
  const cookieName = config.workspaceCookieName || 'orbit_workspace_token';

  async function resolveFallbackWorkspace() {
    if (fallbackOwner) return fallbackOwner;

    const existing = await db.query(
      `SELECT id, name, email, role, is_active, created_at
       FROM users
       WHERE email = $1`,
      [DEFAULT_WORKSPACE_EMAIL]
    );

    if (existing.rows.length > 0) {
      const row = existing.rows[0];
      fallbackOwner = {
        id: row.id,
        name: row.name,
        email: row.email,
        role: 'user',
        isActive: row.is_active !== false,
        createdAt: row.created_at
          ? new Date(row.created_at).toISOString()
          : new Date().toISOString(),
      };
      return fallbackOwner;
    }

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
      if (checkAgain.rows.length > 0) return checkAgain.rows[0];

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

    fallbackOwner = {
      id: created.id,
      name: created.name,
      email: created.email,
      role: 'user',
      isActive: created.is_active !== false,
      createdAt: created.created_at
        ? new Date(created.created_at).toISOString()
        : new Date().toISOString(),
    };
    return fallbackOwner;
  }

  async function resolveForRequest(req, res) {
    const rawCookie = req?.cookies?.[cookieName];

    // If a browser already carries an orbit_workspace_token cookie, look up its scoped workspace owner
    if (rawCookie && typeof rawCookie === 'string' && rawCookie.length >= 24) {
      const tokenHash = hashSessionToken(rawCookie);
      try {
        const resLookup = await db.query(
          `SELECT u.id, u.name, u.email, u.role, u.is_active, u.created_at
           FROM workspace_tokens wt
           INNER JOIN users u ON u.id = wt.user_id
           WHERE wt.token_hash = $1`,
          [tokenHash]
        );
        if (resLookup.rows.length > 0) {
          const row = resLookup.rows[0];
          db.query(
            `UPDATE workspace_tokens SET last_seen_at = NOW() WHERE token_hash = $1`,
            [tokenHash]
          ).catch(() => {});
          return {
            id: row.id,
            name: row.name,
            email: row.email,
            role: 'user',
            isActive: row.is_active !== false,
            createdAt: row.created_at
              ? new Date(row.created_at).toISOString()
              : new Date().toISOString(),
          };
        }
      } catch {
        // Mock DB test environments without workspace_tokens fall through cleanly
      }
    }

    // Only mint per-browser isolated workspace accounts when explicitly enabled via WORKSPACE_ISOLATION
    // or x-orbit-isolated header on a real PostgreSQL database (verified with to_regclass).
    const wantsIsolated =
      Boolean(config.workspaceIsolation) || req?.headers?.['x-orbit-isolated'] === 'true';

    if (wantsIsolated) {
      try {
        const checkTbl = await db.query(
          `SELECT to_regclass('public.workspace_tokens') AS tbl`
        );
        if (checkTbl?.rows?.[0]?.tbl === 'workspace_tokens') {
          const rawToken = crypto.randomBytes(32).toString('base64url');
          const tokenHash = hashSessionToken(rawToken);
          const wsTag = crypto.randomBytes(6).toString('hex');
          const wsEmail = `ws-${wsTag}@workspace.orbit.local`;
          const passwordHash = await hashPassword(crypto.randomBytes(24).toString('hex'));

          const created = await db.withTransaction(async (client) => {
            const uRes = await client.query(
              `INSERT INTO users (name, email, password_hash, role, is_active)
               VALUES ($1, $2, $3, 'user', TRUE)
               RETURNING id, name, email, role, is_active, created_at`,
              ['ORBIT Workspace', wsEmail, passwordHash]
            );
            if (!uRes.rows?.length) return null;
            const userRow = uRes.rows[0];
            const wtRes = await client.query(
              `INSERT INTO workspace_tokens (user_id, token_hash)
               VALUES ($1, $2)
               RETURNING id`,
              [userRow.id, tokenHash]
            );
            if (!wtRes.rows?.length) {
              return null;
            }
            if (briefRepo?.seedStarterBriefs) {
              await briefRepo.seedStarterBriefs(client, userRow.id);
            }
            return userRow;
          });

          if (created && res?.cookie) {
            res.cookie(cookieName, rawToken, {
              httpOnly: true,
              sameSite: 'lax',
              secure: Boolean(config.sessionCookieSecure),
              path: '/',
              maxAge: 90 * 24 * 60 * 60 * 1000,
            });
            return {
              id: created.id,
              name: created.name,
              email: created.email,
              role: 'user',
              isActive: true,
              createdAt: created.created_at
                ? new Date(created.created_at).toISOString()
                : new Date().toISOString(),
            };
          }
        }
      } catch {
        // Fallback safely to default workspace user
      }
    }

    return this.getDefaultWorkspaceOwner();
  }

  return {
    async getDefaultWorkspaceOwner() {
      if (fallbackOwner) return fallbackOwner;
      if (!pendingFallback) {
        pendingFallback = resolveFallbackWorkspace().finally(() => {
          pendingFallback = null;
        });
      }
      return pendingFallback;
    },
    resolveForRequest,
    clearCache() {
      fallbackOwner = null;
    },
  };
}
