import { Router } from 'express';

export function createHealthRouter({ db, pythonClient, adminRepo }) {
  const router = Router();

  router.get('/', async (_req, res) => {
    const [dbStatus, pyStatus, settings] = await Promise.all([
      db.checkHealth(),
      pythonClient.checkHealth(),
      adminRepo?.getSettings
        ? adminRepo.getSettings().catch(() => ({ maintenanceMode: false, allowRegistration: true }))
        : Promise.resolve({ maintenanceMode: false, allowRegistration: true }),
    ]);

    const online = Boolean(dbStatus.ok && pyStatus.ok);
    res.status(online ? 200 : 503).json({
      ok: online,
      online,
      service: 'ORBIT API',
      version: '2.0.0',
      storage: 'postgres',
      postgres: dbStatus.status,
      python: pyStatus.status,
      geminiConfigured: Boolean(pyStatus.geminiConfigured),
      geminiModel: pyStatus.geminiModel || '',
      mode: pyStatus.mode || 'rule-based',
      maintenanceMode: Boolean(settings.maintenanceMode),
      allowRegistration: settings.allowRegistration !== false,
    });
  });

  return router;
}
