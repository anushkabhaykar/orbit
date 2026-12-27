import express from 'express';
import cookieParser from 'cookie-parser';
import { createAdminRepository } from './lib/adminRepository.js';
import { createBriefRepository } from './lib/briefRepository.js';
import { createClientPortalRepository } from './lib/clientPortalRepository.js';
import { createDatabase } from './lib/db.js';
import { createDocumentRepository } from './lib/documentRepository.js';
import { createJobRunner } from './lib/jobRunner.js';
import { createPythonClient } from './lib/pythonClient.js';
import { createVersionRepository } from './lib/versionRepository.js';
import { createWorkspaceOwnerResolver } from './lib/workspaceOwner.js';
import {
  createCorsMiddleware,
  createCsrfOriginGuard,
  createHelmetMiddleware,
  createRateLimiters,
  createRequireAdmin,
  createRequireAdminAuth,
  createResolveWorkspaceActor,
  errorHandler,
  notFoundHandler,
} from './middleware/security.js';
import { createAdminRouter } from './routes/admin.js';
import { createAdminAuthRouter } from './routes/adminAuth.js';
import { createBriefsRouter } from './routes/briefs.js';
import { createClientPortalRouter } from './routes/clientPortal.js';
import { createHealthRouter } from './routes/health.js';
import { createJobsRouter } from './routes/jobs.js';

export function createApp({
  config,
  db = createDatabase(config),
  pythonClient = createPythonClient(config),
  briefRepo = createBriefRepository(db, config),
  adminRepo = createAdminRepository(db),
  versionRepo = createVersionRepository(db),
  docRepo = createDocumentRepository(db, versionRepo),
  portalRepo = createClientPortalRepository(db, versionRepo),
  workspaceOwnerResolver = createWorkspaceOwnerResolver(db, briefRepo, config),
  jobRunner = createJobRunner({ db, briefRepo, docRepo, versionRepo, pythonClient }),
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

  // Larger JSON body limits strictly scoped to /api/analyze, /api/ingest, and /api/jobs/analyze
  app.use('/api/analyze', express.json({ limit: '8mb' }));
  app.use('/api/ingest', express.json({ limit: '25mb' }));
  app.use('/api/jobs/analyze', express.json({ limit: '25mb' }));
  app.use(express.json({ limit: '2mb' }));

  const limiters = createRateLimiters();
  const requireAdminAuth = createRequireAdminAuth(db, config);
  const requireAdmin = createRequireAdmin();
  const resolveWorkspaceActor = createResolveWorkspaceActor(workspaceOwnerResolver);

  app.use('/api', limiters.apiLimiter);
  app.use('/api/health', createHealthRouter({ db, pythonClient, adminRepo }));
  const clientPortalRouter = createClientPortalRouter({
    briefRepo,
    portalRepo,
    pythonClient,
    publicPortalLimiter: limiters.publicPortalLimiter,
  });
  app.use('/api/client-reply', clientPortalRouter);
  app.use('/api/client/reply', clientPortalRouter);
  app.use(
    '/api/jobs',
    createJobsRouter({
      jobRunner,
      adminRepo,
      resolveWorkspaceActor,
      analyzeLimiter: limiters.analyzeLimiter,
    })
  );
  app.use(
    '/api/admin/auth',
    createAdminAuthRouter({
      db,
      config,
      adminRepo,
      requireAdminAuth,
      requireAdmin,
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
      requireAdminAuth,
      requireAdmin,
    })
  );
  app.use(
    '/api',
    createBriefsRouter({
      db,
      briefRepo,
      adminRepo,
      versionRepo,
      docRepo,
      portalRepo,
      pythonClient,
      resolveWorkspaceActor,
      analyzeLimiter: limiters.analyzeLimiter,
    })
  );

  app.use('/api', notFoundHandler);
  app.use(errorHandler);

  return {
    app,
    db,
    pythonClient,
    briefRepo,
    adminRepo,
    versionRepo,
    docRepo,
    portalRepo,
    workspaceOwnerResolver,
  };
}
