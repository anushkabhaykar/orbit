import { Router } from 'express';
import {
  equalizePasswordTiming,
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  verifyPassword,
} from '../lib/crypto.js';
import { LoginSchema, RegisterSchema } from '../lib/schemas.js';

function setSessionCookie(res, config, token) {
  res.cookie(config.sessionCookieName, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.sessionCookieSecure,
    path: '/',
    maxAge: config.sessionTtlMs,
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
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export function createAuthRouter({
  db,
  config,
  briefRepo,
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
      const passwordHash = await hashPassword(password);
      const rawToken = generateSessionToken();
      const tokenHash = hashSessionToken(rawToken);
      const expiresAt = new Date(Date.now() + config.sessionTtlMs);
      const userAgent = String(req.headers['user-agent'] || '').slice(0, 300);
      const ipAddress = String(req.ip || '').slice(0, 64);

      const user = await db.withTransaction(async (client) => {
        const created = await client.query(
          `INSERT INTO users (name, email, password_hash)
           VALUES ($1, $2, $3)
           RETURNING id, name, email, created_at`,
          [name, email, passwordHash]
        );
        const newUser = created.rows[0];

        await client.query(
          `INSERT INTO sessions (user_id, token_hash, user_agent, ip_address, expires_at)
           VALUES ($1, $2, $3, $4, $5)`,
          [newUser.id, tokenHash, userAgent, ipAddress, expiresAt]
        );

        await briefRepo.seedStarterBriefs(client, newUser.id);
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
        'SELECT id, name, email, password_hash, created_at FROM users WHERE email = $1',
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

      const rawToken = generateSessionToken();
      const tokenHash = hashSessionToken(rawToken);
      const expiresAt = new Date(Date.now() + config.sessionTtlMs);
      const userAgent = String(req.headers['user-agent'] || '').slice(0, 300);
      const ipAddress = String(req.ip || '').slice(0, 64);

      await db.query(
        `INSERT INTO sessions (user_id, token_hash, user_agent, ip_address, expires_at)
         VALUES ($1, $2, $3, $4, $5)`,
        [account.id, tokenHash, userAgent, ipAddress, expiresAt]
      );

      // Periodic opportunistic cleanup of expired sessions
      db.query('DELETE FROM sessions WHERE expires_at <= NOW()').catch(() => {});

      setSessionCookie(res, config, rawToken);
      return res.json({ user: sanitizeUser(account) });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/logout', async (req, res, next) => {
    try {
      const rawToken = req.cookies?.[config.sessionCookieName];
      if (rawToken && typeof rawToken === 'string') {
        await db.query('DELETE FROM sessions WHERE token_hash = $1', [
          hashSessionToken(rawToken),
        ]);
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
