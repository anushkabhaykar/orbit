import { Router } from 'express';
import { logActivity } from '../lib/auditLogger.js';
import {
  equalizePasswordTiming,
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  verifyPassword,
} from '../lib/crypto.js';
import { LoginSchema, RegisterSchema } from '../lib/schemas.js';

function setSessionCookie(res, config, token, ttlMs) {
  res.cookie(config.sessionCookieName, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.sessionCookieSecure,
    path: '/',
    maxAge: ttlMs || config.sessionTtlMs,
  });
}

function clearSessionCookie(res, config) {
  res.clearCookie(config.sessionCookieName, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.sessionCookieSecure,
    path: '/',
  });
}

function sanitizeUser(row) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role === 'admin' ? 'admin' : 'user',
    isActive: row.is_active !== false,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export function createAuthRouter({
  db,
  config,
  briefRepo,
  adminRepo,
  requireAuth,
  authLimiter,
}) {
  const router = Router();

  router.post('/register', authLimiter, async (req, res, next) => {
    const parsed = RegisterSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid registration details.',
      });
    }

    const { name, email, password } = parsed.data;

    try {
      if (adminRepo?.getSettings) {
        const settings = await adminRepo.getSettings();
        if (settings.allowRegistration === false) {
          return res.status(403).json({
            error: 'New account registrations are currently disabled by an administrator.',
          });
        }
      }

      const passwordHash = await hashPassword(password);
      const rawToken = generateSessionToken();
      const tokenHash = hashSessionToken(rawToken);
      const expiresAt = new Date(Date.now() + config.sessionTtlMs);
      const userAgent = String(req.headers['user-agent'] || '').slice(0, 300);
      const ipAddress = String(req.ip || '').slice(0, 64);

      const user = await db.withTransaction(async (client) => {
        // Public registration can NEVER assign 'admin' role
        const created = await client.query(
          `INSERT INTO users (name, email, password_hash, role, is_active)
           VALUES ($1, $2, $3, 'user', TRUE)
           RETURNING id, name, email, role, is_active, created_at`,
          [name, email, passwordHash]
        );
        const newUser = created.rows[0];

        await client.query(
          `INSERT INTO sessions (user_id, token_hash, user_agent, ip_address, expires_at)
           VALUES ($1, $2, $3, $4, $5)`,
          [newUser.id, tokenHash, userAgent, ipAddress, expiresAt]
        );

        await briefRepo.seedStarterBriefs(client, newUser.id);
        await logActivity(client, {
          actorUserId: newUser.id,
          action: 'auth.register',
          targetType: 'user',
          targetId: newUser.id,
          details: { email: newUser.email },
        });
        return sanitizeUser(newUser);
      });

      setSessionCookie(res, config, rawToken);
      return res.status(201).json({ user });
    } catch (err) {
      if (err?.code === '23505') {
        return res.status(409).json({
          error: 'An account with this email already exists. Please sign in instead.',
        });
      }
      return next(err);
    }
  });

  router.post('/login', authLimiter, async (req, res, next) => {
    const parsed = LoginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid email or password.',
      });
    }

    const { email, password } = parsed.data;

    try {
      const { rows } = await db.query(
        'SELECT id, name, email, password_hash, role, is_active, created_at FROM users WHERE email = $1',
        [email]
      );

      if (rows.length === 0) {
        await equalizePasswordTiming(password);
        return res.status(401).json({ error: 'Invalid email or password.' });
      }

      const account = rows[0];
      const valid = await verifyPassword(password, account.password_hash);
      if (!valid) {
        return res.status(401).json({ error: 'Invalid email or password.' });
      }

      if (account.is_active === false) {
        await logActivity(db, {
          actorUserId: account.id,
          action: 'auth.login_blocked_suspended',
          targetType: 'user',
          targetId: account.id,
          details: { email: account.email },
        });
        return res.status(403).json({
          error: 'Your account has been suspended by an administrator.',
        });
      }

      let ttlMs = config.sessionTtlMs;
      if (adminRepo?.getSettings) {
        const settings = await adminRepo.getSettings();
        if (Number.isInteger(settings.sessionTtlDays) && settings.sessionTtlDays >= 1) {
          ttlMs = settings.sessionTtlDays * 24 * 60 * 60 * 1000;
        }
      }

      const rawToken = generateSessionToken();
      const tokenHash = hashSessionToken(rawToken);
      const expiresAt = new Date(Date.now() + ttlMs);
      const userAgent = String(req.headers['user-agent'] || '').slice(0, 300);
      const ipAddress = String(req.ip || '').slice(0, 64);

      await db.query(
        `INSERT INTO sessions (user_id, token_hash, user_agent, ip_address, expires_at)
         VALUES ($1, $2, $3, $4, $5)`,
        [account.id, tokenHash, userAgent, ipAddress, expiresAt]
      );

      await logActivity(db, {
        actorUserId: account.id,
        action: 'auth.login',
        targetType: 'user',
        targetId: account.id,
        details: { role: account.role === 'admin' ? 'admin' : 'user' },
      });

      // Periodic opportunistic cleanup of expired sessions
      db.query('DELETE FROM sessions WHERE expires_at <= NOW()').catch(() => {});

      setSessionCookie(res, config, rawToken, ttlMs);
      return res.json({ user: sanitizeUser(account) });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/logout', async (req, res, next) => {
    try {
      const rawToken = req.cookies?.[config.sessionCookieName];
      if (rawToken && typeof rawToken === 'string') {
        const deletedRes = await db.query(
          'DELETE FROM sessions WHERE token_hash = $1 RETURNING user_id',
          [hashSessionToken(rawToken)]
        );
        const actorId = deletedRes.rows?.[0]?.user_id || null;
        if (actorId) {
          await logActivity(db, {
            actorUserId: actorId,
            action: 'auth.logout',
            targetType: 'user',
            targetId: actorId,
            details: {},
          });
        }
      }
      clearSessionCookie(res, config);
      return res.json({ ok: true });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/me', requireAuth, (req, res) => {
    res.json({ user: req.user });
  });

  return router;
}
