import { Router } from 'express';
import { subscribeJob } from '../lib/notificationHub.js';
import { AnalyzeRequestSchema, IngestDocumentsRequestSchema } from '../lib/schemas.js';

export function createJobsRouter({
  jobRunner,
  adminRepo,
  resolveWorkspaceActor,
  analyzeLimiter,
}) {
  const router = Router();
  router.use(resolveWorkspaceActor);

  async function ensureNotInMaintenance(req, res) {
    if (req.user?.role === 'admin' || !adminRepo?.getSettings) {
      return false;
    }
    const settings = await adminRepo.getSettings();
    if (settings.maintenanceMode) {
      res.status(503).json({
        error:
          settings.maintenanceMessage ||
          'ORBIT is temporarily in maintenance mode. Please try again shortly.',
      });
      return true;
    }
    return false;
  }

  router.post('/analyze', analyzeLimiter, async (req, res, next) => {
    if (await ensureNotInMaintenance(req, res)) return;

    const hasFiles = Array.isArray(req.body?.files) && req.body.files.length > 0;
    const schema = hasFiles ? IngestDocumentsRequestSchema : AnalyzeRequestSchema;
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid analysis job payload.',
      });
    }

    try {
      const { job, deduplicated } = await jobRunner.enqueueJob(req.user, parsed.data);
      return res.status(202).json({ job, deduplicated });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/:jobId', async (req, res, next) => {
    try {
      const job = await jobRunner.getJobForUser(req.user.id, req.params.jobId);
      if (!job) {
        return res.status(404).json({ error: 'Analysis job not found.' });
      }
      return res.json({ job });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/:jobId/stream', async (req, res, next) => {
    try {
      const job = await jobRunner.getJobForUser(req.user.id, req.params.jobId);
      if (!job) {
        return res.status(404).json({ error: 'Analysis job not found.' });
      }

      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      if (typeof res.flushHeaders === 'function') res.flushHeaders();

      const writeEvent = (eventName, data) => {
        res.write(`event: ${eventName}\n`);
        res.write(`data: ${JSON.stringify(data)}\n\n`);
      };

      writeEvent('job', job);
      if (job.status === 'completed' || job.status === 'failed') {
        res.end();
        return undefined;
      }

      const unsubscribe = subscribeJob(job.id, (snapshot) => {
        writeEvent('job', snapshot);
        if (snapshot.status === 'completed' || snapshot.status === 'failed') {
          clearInterval(heartbeat);
          unsubscribe();
          res.end();
        }
      });

      const heartbeat = setInterval(() => {
        res.write(': heartbeat\n\n');
      }, 15000);

      req.on('close', () => {
        clearInterval(heartbeat);
        unsubscribe();
      });

      return undefined;
    } catch (err) {
      return next(err);
    }
  });

  router.post('/:jobId/retry', async (req, res, next) => {
    if (await ensureNotInMaintenance(req, res)) return;
    try {
      const job = await jobRunner.retryJobForUser(req.user, req.params.jobId);
      if (!job) {
        return res.status(404).json({ error: 'Analysis job not found.' });
      }
      if (job.status === 'completed') {
        return res.status(409).json({
          error: 'This analysis job already completed.',
          job,
        });
      }
      return res.status(202).json({ job });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
