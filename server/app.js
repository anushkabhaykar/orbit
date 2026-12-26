import express from 'express';
import cookieParser from 'cookie-parser';
import { createAdminRepository } from './lib/adminRepository.js';
import { createBriefRepository } from './lib/briefRepository.js';
import { createDatabase } from './lib/db.js';
import { createPythonClient } from './lib/pythonClient.js';
import {
  createCorsMiddleware,
  createCsrfOriginGuard,
  createHelmetMiddleware,
  createRateLimiters,
  createRequireAdmin,
  createRequireAuth,
  errorHandler,
  notFoundHandler,
} from './middleware/security.js';
import { createAdminRouter } from './routes/admin.js';
import { createAuthRouter } from './routes/auth.js';
import { createBriefsRouter } from './routes/briefs.js';
import { createHealthRouter } from './routes/health.js';

export function createApp({
  config,
  db = createDatabase(config),
  pythonClient = createPythonClient(config),
  briefRepo = createBriefRepository(db, config),
  adminRepo = createAdminRepository(db),
} = {}) {
  const app = express();

  app.disable('x-powered-by');
  if (config.trustProxy) {
    app.set('trust proxy', 1);
  }

  app.use(createHelmetMiddleware());
  app.use(createCorsMiddleware(config));
  app.use(createCsrfOriginGuard(config));
  app.use(cookieParser());

  // Larger JSON body limit strictly scoped to /api/analyze (optional screenshot OCR)
  app.use('/api/analyze', express.json({ limit: '8mb' }));
  app.use(express.json({ limit: '2mb' }));

  const limiters = createRateLimiters();
  const requireAuth = createRequireAuth(db, config);
  const requireAdmin = createRequireAdmin();

  app.use('/api', limiters.apiLimiter);
  app.use('/api/health', createHealthRouter({ db, pythonClient, adminRepo }));
  app.use(
    '/api/auth',
    createAuthRouter({
      db,
      config,
      briefRepo,
      adminRepo,
      requireAuth,
      authLimiter: limiters.authLimiter,
    })
  );
  app.use(
    '/api/admin',
    createAdminRouter({
      db,
      config,
      pythonClient,
      briefRepo,
      adminRepo,
      requireAuth,
      requireAdmin,
    })
  );
  app.use(
    '/api',
    createBriefsRouter({
      db,
      briefRepo,
      adminRepo,
      pythonClient,
      requireAuth,
      analyzeLimiter: limiters.analyzeLimiter,
    })
  );

  app.use('/api', notFoundHandler);
  app.use(errorHandler);

  return { app, db, pythonClient, briefRepo, adminRepo };
}
