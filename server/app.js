import express from 'express';
import cookieParser from 'cookie-parser';
import { createBriefRepository } from './lib/briefRepository.js';
import { createDatabase } from './lib/db.js';
import { createPythonClient } from './lib/pythonClient.js';
import {
  createCorsMiddleware,
  createCsrfOriginGuard,
  createHelmetMiddleware,
  createRateLimiters,
  createRequireAuth,
  errorHandler,
  notFoundHandler,
} from './middleware/security.js';
import { createAuthRouter } from './routes/auth.js';
import { createBriefsRouter } from './routes/briefs.js';
import { createHealthRouter } from './routes/health.js';

export function createApp({
  config,
  db = createDatabase(config),
  pythonClient = createPythonClient(config),
  briefRepo = createBriefRepository(db, config),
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
  app.use(express.json({ limit: '1mb' }));

  const limiters = createRateLimiters();
  const requireAuth = createRequireAuth(db, config);

  app.use('/api', limiters.apiLimiter);
  app.use('/api/health', createHealthRouter({ db, pythonClient }));
  app.use(
    '/api/auth',
    createAuthRouter({
      db,
      config,
      briefRepo,
      requireAuth,
      authLimiter: limiters.authLimiter,
    })
  );
  app.use(
    '/api',
    createBriefsRouter({
      briefRepo,
      pythonClient,
      requireAuth,
      analyzeLimiter: limiters.analyzeLimiter,
    })
  );

  app.use('/api', notFoundHandler);
  app.use(errorHandler);

  return { app, db, pythonClient, briefRepo };
}
