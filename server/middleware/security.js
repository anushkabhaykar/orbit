import helmet from 'helmet';
import cors from 'cors';
import { rateLimit } from 'express-rate-limit';
import { hashSessionToken } from '../lib/crypto.js';
import { normalizeErrorMessage } from '../lib/errorNormalizer.js';

export function createHelmetMiddleware() {
  return helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        baseUri: ["'self'"],
        frameAncestors: ["'none'"],
        objectSrc: ["'none'"],
      },
    },
    crossOriginResourcePolicy: { policy: 'same-origin' },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  });
}

export function createCorsMiddleware(config) {
  const allowed = new Set(config.corsOrigins);
  return cors({
    origin(origin, callback) {
      // Allow non-browser requests (curl, server-to-server, same-origin proxy)
      if (!origin) return callback(null, true);
      if (allowed.has(origin)) return callback(null, true);
      return callback(null, false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Accept'],
  });
}

export function createCsrfOriginGuard(config) {
  const allowed = new Set(config.corsOrigins);
  const unsafeMethods = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

  return (req, res, next) => {
    if (!unsafeMethods.has(req.method)) return next();

    const origin = req.headers.origin;
    if (!origin) return next();

    // Allow explicit allowlisted origins
    if (allowed.has(origin)) return next();

    // Allow exact same-origin requests behind Vite dev proxy or reverse proxy
    const host = req.get('host');
    if (host) {
      try {
        const originUrl = new URL(origin);
        if (originUrl.host === host) return next();
      } catch {
        // Malformed origin rejected below
      }
    }

    return res.status(403).json({
      error: 'Cross-origin state-changing request rejected.',
    });
  };
}

export function createRateLimiters() {
  const common = {
    standardHeaders: 'draft-7',
    legacyHeaders: false,
  };

  return {
    apiLimiter: rateLimit({
      ...common,
      windowMs: 15 * 60 * 1000,
      max: 300,
      message: { error: 'Too many requests. Please slow down and try again shortly.' },
    }),
    authLimiter: rateLimit({
      ...common,
      windowMs: 15 * 60 * 1000,
      max: 20,
      message: { error: 'Too many authentication attempts. Please wait 15 minutes and try again.' },
    }),
    analyzeLimiter: rateLimit({
      ...common,
      windowMs: 15 * 60 * 1000,
      max: 30,
      message: { error: 'Analysis rate limit reached. Please wait a few minutes and try again.' },
    }),
    publicPortalLimiter: rateLimit({
      ...common,
      windowMs: 15 * 60 * 1000,
      max: 90,
      message: { error: 'Too many clarification portal requests. Please wait a few minutes and try again.' },
    }),
  };
}

export function createRequireAuth(db, config) {
  return async (req, res, next) => {
    try {
      const rawToken = req.cookies?.[config.sessionCookieName];
      if (!rawToken || typeof rawToken !== 'string' || rawToken.length < 20) {
        return res.status(401).json({ error: 'Authentication required. Please sign in.' });
      }

      const tokenHash = hashSessionToken(rawToken);
      const { rows } = await db.query(
        `SELECT s.id AS session_id, s.user_id, u.name, u.email, u.role, u.is_active, u.created_at
         FROM sessions s
         INNER JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = $1 AND s.expires_at > NOW()`,
        [tokenHash]
      );

      if (rows.length === 0) {
        res.clearCookie(config.sessionCookieName, {
          httpOnly: true,
          sameSite: 'lax',
          secure: config.sessionCookieSecure,
          path: '/',
        });
        return res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
      }

      const row = rows[0];
      if (row.is_active === false) {
        await db.query('DELETE FROM sessions WHERE id = $1', [row.session_id]).catch(() => {});
        res.clearCookie(config.sessionCookieName, {
          httpOnly: true,
          sameSite: 'lax',
          secure: config.sessionCookieSecure,
          path: '/',
        });
        return res.status(403).json({
          error: 'Your account has been suspended by an administrator.',
        });
      }

      req.sessionId = row.session_id;
      req.user = {
        id: row.user_id,
        name: row.name,
        email: row.email,
        role: row.role === 'admin' ? 'admin' : 'user',
        isActive: row.is_active !== false,
        createdAt: new Date(row.created_at).toISOString(),
      };

      // Best-effort sliding touch (non-blocking)
      db.query(
        'UPDATE sessions SET last_seen_at = NOW() WHERE id = $1 AND last_seen_at < NOW() - INTERVAL \'5 minutes\'',
        [row.session_id]
      ).catch(() => {});

      return next();
    } catch (err) {
      return next(err);
    }
  };
}

export function createRequireAdminAuth(db, config) {
  const cookieName = config.adminSessionCookieName || 'orbit_admin_session';

  return async (req, res, next) => {
    try {
      const rawToken = req.cookies?.[cookieName];
      if (!rawToken || typeof rawToken !== 'string' || rawToken.length < 20) {
        return res.status(401).json({
          error: 'Administrator authentication required.',
        });
      }

      const tokenHash = hashSessionToken(rawToken);
      const { rows } = await db.query(
        `SELECT s.id AS session_id, s.user_id, u.name, u.email, u.role, u.is_active, u.created_at
         FROM sessions s
         INNER JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = $1 AND s.expires_at > NOW()`,
        [tokenHash]
      );

      if (rows.length === 0) {
        res.clearCookie(cookieName, {
          httpOnly: true,
          sameSite: 'lax',
          secure: Boolean(config.sessionCookieSecure),
          path: '/',
        });
        return res.status(401).json({
          error: 'Administrator session expired or invalid. Please sign in.',
        });
      }

      const row = rows[0];
      if (row.is_active === false) {
        await db.query('DELETE FROM sessions WHERE id = $1', [row.session_id]).catch(() => {});
        res.clearCookie(cookieName, {
          httpOnly: true,
          sameSite: 'lax',
          secure: Boolean(config.sessionCookieSecure),
          path: '/',
        });
        return res.status(403).json({
          error: 'Your administrator account has been suspended.',
        });
      }

      if (row.role !== 'admin') {
        await db.query('DELETE FROM sessions WHERE id = $1', [row.session_id]).catch(() => {});
        res.clearCookie(cookieName, {
          httpOnly: true,
          sameSite: 'lax',
          secure: Boolean(config.sessionCookieSecure),
          path: '/',
        });
        return res.status(403).json({
          error: 'Administrator access required.',
        });
      }

      req.sessionId = row.session_id;
      req.user = {
        id: row.user_id,
        name: row.name,
        email: row.email,
        role: 'admin',
        isActive: true,
        createdAt: new Date(row.created_at).toISOString(),
      };

      db.query(
        'UPDATE sessions SET last_seen_at = NOW() WHERE id = $1 AND last_seen_at < NOW() - INTERVAL \'5 minutes\'',
        [row.session_id]
      ).catch(() => {});

      return next();
    } catch (err) {
      return next(err);
    }
  };
}

export function createResolveWorkspaceActor(workspaceOwnerResolver) {
  return async (req, res, next) => {
    try {
      // Normal workspace access operates without user login/signup and ALWAYS resolves a non-admin 'user' actor.
      const owner = workspaceOwnerResolver.resolveForRequest
        ? await workspaceOwnerResolver.resolveForRequest(req, res)
        : await workspaceOwnerResolver.getDefaultWorkspaceOwner();
      req.user = { ...owner, role: 'user' };
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

export function createRequireAdmin() {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required. Please sign in.' });
    }
    if (req.user.role !== 'admin' || !req.user.isActive) {
      return res.status(403).json({ error: 'Administrator access required.' });
    }
    return next();
  };
}

export function notFoundHandler(_req, res) {
  res.status(404).json({ error: 'API endpoint not found.' });
}

export function errorHandler(err, _req, res, _next) {
  // Handle malformed JSON body cleanly
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON request body.' });
  }
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request payload is too large.' });
  }

  const pgCode = String(err?.code || '').toUpperCase();
  const isDbUnavailable = ['ECONNREFUSED', '57P01', '57P03', '08001', '08006'].includes(pgCode);

  const statusCode = isDbUnavailable
    ? 503
    : Number.isInteger(err?.statusCode) && err.statusCode >= 400 && err.statusCode < 600
    ? err.statusCode
    : 500;

  if (statusCode >= 500) {
    console.error('[ORBIT-API]', err?.code || err?.name || 'Error', normalizeErrorMessage(err, ''));
  }

  const normalized = normalizeErrorMessage(err, 'An unexpected server error occurred. Please try again.');
  const message =
    statusCode < 500 || statusCode === 503 || statusCode === 504
      ? normalized
      : 'An unexpected server error occurred. Please try again.';

  return res.status(statusCode).json({ error: message });
}
