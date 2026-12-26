import { Router } from 'express';

export function createHealthRouter({ db, pythonClient }) {
  const router = Router();

  router.get('/', async (_req, res) => {
    const [dbStatus, pyStatus] = await Promise.all([
      db.checkHealth(),
      pythonClient.checkHealth(),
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
      mode: pyStatus.mode || 'rule-based',
    });
  });

  return router;
}
