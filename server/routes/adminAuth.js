import { Router } from 'express';
import { logActivity } from '../lib/auditLogger.js';
import { ensureDemoAdminUser } from '../lib/demoAdmin.js';
import {
  equalizePasswordTiming,
  generateSessionToken,
  hashSessionToken,
  verifyPassword,
} from '../lib/crypto.js';
import { LoginSchema } from '../lib/schemas.js';

function cookieName(config) {
  return config.adminSessionCookieName || 'orbit_admin_session';
}

function setAdminSessionCookie(res, config, token, ttlMs) {
  res.cookie(cookieName(config), token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: Boolean(config.sessionCookieSecure),
    path: '/',
    maxAge: ttlMs || config.sessionTtlMs,
  });
}

function clearAdminSessionCookie(res, config) {
  res.clearCookie(cookieName(config), {
    httpOnly: true,
    sameSite: 'lax',
    secure: Boolean(config.sessionCookieSecure),
    path: '/',
  });
}

function sanitizeAdmin(row) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: 'admin',
    isActive: row.is_active !== false,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export function createAdminAuthRouter({
  db,
  config,
  adminRepo,
  requireAdminAuth,
  requireAdmin,
  authLimiter,
}) {
  const router = Router();

  function isDemoEnabled() {
    return Boolean(
      !config.isProduction &&
        config.demoAdminEnabled &&
        config.demoAdminEmail &&
        config.demoAdminPassword
    );
  }

  async function issueAdminSession(req, res, account, actionName = 'admin.login') {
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
      action: actionName,
      targetType: 'user',
      targetId: account.id,
      details: { email: account.email },
    });

    db.query('DELETE FROM sessions WHERE expires_at <= NOW()').catch(() => {});

    setAdminSessionCookie(res, config, rawToken, ttlMs);
    return sanitizeAdmin(account);
  }

  // Publicly reveals ONLY whether dev demo shortcut is enabled — never exposes email or password
  router.get('/demo', (_req, res) => {
    res.json({ demoEnabled: isDemoEnabled() });
  });

  // One-click demo admin login (STRICTLY disabled in production or when DEMO_ADMIN_ENABLED=false)
  router.post('/demo-login', authLimiter, async (req, res, next) => {
    if (!isDemoEnabled()) {
      return res.status(403).json({
        error: 'Demo administrator sign-in is disabled in production mode.',
      });
    }

    try {
      await ensureDemoAdminUser(db, config);
      const { rows } = await db.query(
        'SELECT id, name, email, password_hash, role, is_active, created_at FROM users WHERE email = $1',
        [config.demoAdminEmail]
      );
      if (rows.length === 0) {
        return res.status(401).json({ error: 'Demo administrator account is unavailable.' });
      }

      const account = rows[0];
      const valid = await verifyPassword(config.demoAdminPassword, account.password_hash);
      if (!valid) {
        return res.status(401).json({
          error: 'Demo administrator credentials do not match the configured account password.',
        });
      }
      if (account.is_active === false) {
        return res.status(403).json({ error: 'Demo administrator account is suspended.' });
      }
      if (account.role !== 'admin') {
        return res.status(403).json({ error: 'Administrator privileges are required.' });
      }

      const admin = await issueAdminSession(req, res, account, 'admin.demo_login');
      return res.json({ admin });
    } catch (err) {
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
      // Lazily provision demo admin on dev login attempt ONLY if missing (never overwrites existing password!)
      if (isDemoEnabled() && email === config.demoAdminEmail) {
        await ensureDemoAdminUser(db, config);
      }

      const { rows } = await db.query(
        'SELECT id, name, email, password_hash, role, is_active, created_at FROM users WHERE email = $1',
        [email]
      );

      if (rows.length === 0) {
        await equalizePasswordTiming(password);
        return res.status(401).json({ error: 'Invalid administrator credentials.' });
      }

      const account = rows[0];
      const valid = await verifyPassword(password, account.password_hash);
      if (!valid) {
        return res.status(401).json({ error: 'Invalid administrator credentials.' });
      }

      if (account.is_active === false) {
        await logActivity(db, {
          actorUserId: account.id,
          action: 'admin.login_blocked_suspended',
          targetType: 'user',
          targetId: account.id,
          details: { email: account.email },
        });
        return res.status(403).json({
          error: 'Your administrator account has been suspended.',
        });
      }

      if (account.role !== 'admin') {
        await logActivity(db, {
          actorUserId: account.id,
          action: 'admin.login_denied_non_admin',
          targetType: 'user',
          targetId: account.id,
          details: { email: account.email },
        });
        return res.status(403).json({
          error: 'Administrator privileges are required to access the Admin Portal.',
        });
      }

      const admin = await issueAdminSession(req, res, account, 'admin.login');
      return res.json({ admin });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/logout', async (req, res, next) => {
    try {
      const rawToken = req.cookies?.[cookieName(config)];
      if (rawToken && typeof rawToken === 'string') {
        const deletedRes = await db.query(
          'DELETE FROM sessions WHERE token_hash = $1 RETURNING user_id',
          [hashSessionToken(rawToken)]
        );
        const actorId = deletedRes.rows?.[0]?.user_id || null;
        if (actorId) {
          await logActivity(db, {
            actorUserId: actorId,
            action: 'admin.logout',
            targetType: 'user',
            targetId: actorId,
            details: {},
          });
        }
      }
      clearAdminSessionCookie(res, config);
      return res.json({ ok: true });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/me', requireAdminAuth, requireAdmin, (req, res) => {
    res.json({ admin: req.user });
  });

  return router;
}
