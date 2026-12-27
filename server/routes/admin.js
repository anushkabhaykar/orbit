import { Router } from 'express';
import {
  AdminSettingsPatchSchema,
  AdminUserPatchSchema,
  BriefIdSchema,
  UserIdSchema,
} from '../lib/schemas.js';

export function createAdminRouter({
  db,
  config,
  pythonClient,
  briefRepo,
  adminRepo,
  requireAdminAuth,
  requireAdmin,
}) {
  const router = Router();

  // Strictly protect every admin endpoint with dedicated admin session authentication
  router.use(requireAdminAuth, requireAdmin);

  router.get('/overview', async (_req, res, next) => {
    try {
      const [overview, pyStatus, dbStatus, settings] = await Promise.all([
        adminRepo.getOverviewStats(),
        pythonClient.checkHealth(),
        db.checkHealth(),
        adminRepo.getSettings(),
      ]);

      return res.json({
        ...overview,
        systemStatus: {
          postgres: dbStatus.status,
          node: 'connected',
          python: pyStatus.status,
          geminiConfigured: Boolean(pyStatus.geminiConfigured),
          mode: pyStatus.mode || 'rule-based',
          maintenanceMode: Boolean(settings.maintenanceMode),
        },
      });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/users', async (req, res, next) => {
    try {
      const result = await adminRepo.listUsers({
        search: req.query.search,
        role: req.query.role,
        status: req.query.status,
        page: req.query.page,
        limit: req.query.limit,
      });
      return res.json(result);
    } catch (err) {
      return next(err);
    }
  });

  router.get('/users/:id', async (req, res, next) => {
    const idParsed = UserIdSchema.safeParse(req.params.id);
    if (!idParsed.success) {
      return res.status(400).json({ error: 'Invalid user identifier.' });
    }
    try {
      const detail = await adminRepo.getUserById(idParsed.data);
      if (!detail) {
        return res.status(404).json({ error: 'User not found.' });
      }
      return res.json(detail);
    } catch (err) {
      return next(err);
    }
  });

  router.patch('/users/:id', async (req, res, next) => {
    const idParsed = UserIdSchema.safeParse(req.params.id);
    if (!idParsed.success) {
      return res.status(400).json({ error: 'Invalid user identifier.' });
    }
    const bodyParsed = AdminUserPatchSchema.safeParse(req.body);
    if (!bodyParsed.success) {
      return res.status(400).json({
        error: bodyParsed.error.issues[0]?.message || 'Invalid user update payload.',
      });
    }

    try {
      const result = await adminRepo.updateUser(
        req.user.id,
        idParsed.data,
        bodyParsed.data
      );
      if (result.notFound) {
        return res.status(404).json({ error: 'User not found.' });
      }
      return res.json({ user: result.user });
    } catch (err) {
      return next(err);
    }
  });

  router.delete('/users/:id', async (req, res, next) => {
    const idParsed = UserIdSchema.safeParse(req.params.id);
    if (!idParsed.success) {
      return res.status(400).json({ error: 'Invalid user identifier.' });
    }
    try {
      const result = await adminRepo.deleteUser(req.user.id, idParsed.data);
      if (!result.deleted) {
        return res.status(404).json({ error: 'User not found.' });
      }
      return res.json({ deleted: true });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/briefs', async (req, res, next) => {
    try {
      const result = await adminRepo.listAllBriefs({
        search: req.query.search,
        channel: req.query.channel,
        engineMode: req.query.engineMode,
        page: req.query.page,
        limit: req.query.limit,
      });
      return res.json(result);
    } catch (err) {
      return next(err);
    }
  });

  router.get('/briefs/:id', async (req, res, next) => {
    const idParsed = BriefIdSchema.safeParse(req.params.id);
    if (!idParsed.success) {
      return res.status(400).json({ error: 'Invalid brief identifier.' });
    }
    try {
      const brief = await adminRepo.getBriefByIdAdmin(idParsed.data, briefRepo);
      if (!brief) {
        return res.status(404).json({ error: 'Brief not found.' });
      }
      return res.json({ brief });
    } catch (err) {
      return next(err);
    }
  });

  router.delete('/briefs/:id', async (req, res, next) => {
    const idParsed = BriefIdSchema.safeParse(req.params.id);
    if (!idParsed.success) {
      return res.status(400).json({ error: 'Invalid brief identifier.' });
    }
    try {
      const deleted = await adminRepo.deleteBriefAdmin(req.user.id, idParsed.data);
      if (!deleted) {
        return res.status(404).json({ error: 'Brief not found.' });
      }
      return res.json({ deleted: true });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/ai-usage', async (req, res, next) => {
    try {
      const report = await adminRepo.getAiUsageReport({
        days: req.query.days,
        status: req.query.status,
        provider: req.query.provider,
      });
      return res.json(report);
    } catch (err) {
      return next(err);
    }
  });

  router.get('/activity-logs', async (req, res, next) => {
    try {
      const result = await adminRepo.listActivityLogs({
        action: req.query.action,
        userId: req.query.userId,
        from: req.query.from,
        to: req.query.to,
        search: req.query.search,
        page: req.query.page,
        limit: req.query.limit,
      });
      return res.json(result);
    } catch (err) {
      return next(err);
    }
  });

  router.get('/system-health', async (_req, res, next) => {
    try {
      const dbStart = Date.now();
      const dbStatus = await db.checkHealth();
      const dbLatencyMs = Date.now() - dbStart;

      const pyStart = Date.now();
      const pyStatus = await pythonClient.checkHealth();
      const pyLatencyMs = Date.now() - pyStart;

      const checkedAt = new Date().toISOString();
      const overallHealthy = Boolean(dbStatus.ok && pyStatus.ok);

      return res.json({
        checkedAt,
        overallStatus: overallHealthy ? 'healthy' : 'degraded',
        services: {
          postgres: {
            status: dbStatus.status,
            ok: Boolean(dbStatus.ok),
            latencyMs: dbLatencyMs,
          },
          node: {
            status: 'connected',
            ok: true,
            uptimeSeconds: Math.round(process.uptime()),
            nodeVersion: process.version,
          },
          python: {
            status: pyStatus.status,
            ok: Boolean(pyStatus.ok),
            latencyMs: pyLatencyMs,
          },
          gemini: {
            configured: Boolean(pyStatus.geminiConfigured),
            mode: pyStatus.mode || 'rule-based',
            model: pyStatus.geminiModel || 'Unavailable',
            status: pyStatus.geminiConfigured
              ? pyStatus.ok
                ? 'configured'
                : 'engine-offline'
              : 'fallback-rule-engine',
          },
        },
      });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/settings', async (_req, res, next) => {
    try {
      const [settings, pyStatus] = await Promise.all([
        adminRepo.getSettings(),
        pythonClient.checkHealth(),
      ]);

      return res.json({
        profile: {
          id: _req.user.id,
          name: _req.user.name,
          email: _req.user.email,
          role: _req.user.role,
          createdAt: _req.user.createdAt,
        },
        settings,
        security: {
          sessionCookieName: config.sessionCookieName,
          cookieHttpOnly: true,
          cookieSameSite: 'lax',
          cookieSecure: Boolean(config.sessionCookieSecure),
          passwordHashing: 'crypto.scrypt (N=16384, r=8, p=1)',
          csrfOriginGuard: true,
        },
        aiStatus: {
          geminiConfigured: Boolean(pyStatus.geminiConfigured),
          mode: pyStatus.mode || 'rule-based',
          model: pyStatus.geminiModel || 'Unavailable',
        },
      });
    } catch (err) {
      return next(err);
    }
  });

  router.patch('/settings', async (req, res, next) => {
    const parsed = AdminSettingsPatchSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid settings update payload.',
      });
    }

    try {
      const result = await adminRepo.updateSettingsAndProfile(
        req.user.id,
        parsed.data
      );
      return res.json(result);
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
