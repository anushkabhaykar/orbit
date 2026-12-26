import { Router } from 'express';
import { logActivity, logAiUsage } from '../lib/auditLogger.js';
import {
  AnalyzeRequestSchema,
  BriefIdSchema,
  BriefPatchSchema,
  ImportBriefsRequestSchema,
  QuestionIdSchema,
  ResolveQuestionSchema,
} from '../lib/schemas.js';

export function createBriefsRouter({
  db,
  briefRepo,
  adminRepo,
  pythonClient,
  requireAuth,
  analyzeLimiter,
}) {
  const router = Router();

  // Require valid authenticated session on every brief endpoint
  router.use(requireAuth);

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

  router.get('/briefs', async (req, res, next) => {
    try {
      const items = await briefRepo.listBriefsByUser(req.user.id, req.query.limit);
      res.json({ items, storage: 'postgres' });
    } catch (err) {
      next(err);
    }
  });

  router.post('/briefs/import', async (req, res, next) => {
    if (await ensureNotInMaintenance(req, res)) return;

    const parsed = ImportBriefsRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid local brief import payload.',
      });
    }

    try {
      const result = await briefRepo.importBriefsForUser(
        req.user.id,
        parsed.data.briefs
      );
      await logActivity(db, {
        actorUserId: req.user.id,
        action: 'brief.imported',
        targetType: 'brief',
        targetId: result.importedBriefs[0]?.id || '',
        details: {
          importedCount: result.importedCount,
          skippedCount: result.skippedCount,
        },
      });
      return res.status(200).json({
        ...result,
        storage: 'postgres',
      });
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
      const item = await briefRepo.getBriefByIdForUser(req.user.id, idParsed.data);
      if (!item) {
        return res.status(404).json({ error: 'Brief not found.' });
      }
      return res.json({ data: item, storage: 'postgres' });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/analyze', analyzeLimiter, async (req, res, next) => {
    if (await ensureNotInMaintenance(req, res)) return;

    const parsed = AnalyzeRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid project request payload.',
      });
    }

    try {
      let analyzed;
      try {
        analyzed = await pythonClient.analyze(parsed.data);
      } catch (pyErr) {
        await logAiUsage(db, {
          userId: req.user.id,
          provider: parsed.data.imageBase64 ? 'gemini' : 'python-engine',
          model: '',
          requestStatus: 'failed',
          errorMessage: pyErr?.message || 'Analysis service error',
          tokenUsage: null,
        });
        await logActivity(db, {
          actorUserId: req.user.id,
          action: 'ai.failure',
          targetType: 'ai',
          targetId: '',
          details: { error: pyErr?.message || 'Analysis failed' },
        });
        throw pyErr;
      }

      const { aiMeta, ...briefPayload } = analyzed;
      const saved = await briefRepo.createBrief(req.user.id, briefPayload);

      await logAiUsage(db, {
        userId: req.user.id,
        provider: aiMeta?.provider || (saved.engineMode === 'gemini' ? 'gemini' : 'rule-based'),
        model: aiMeta?.model || '',
        requestStatus: aiMeta?.requestStatus || 'success',
        errorMessage: aiMeta?.errorMessage || null,
        tokenUsage: aiMeta?.tokenUsage ?? null,
      });

      if (aiMeta?.requestStatus === 'fallback') {
        await logActivity(db, {
          actorUserId: req.user.id,
          action: 'ai.failure',
          targetType: 'brief',
          targetId: saved.id,
          details: {
            provider: aiMeta.provider,
            model: aiMeta.model,
            fallbackToRuleEngine: true,
            error: aiMeta.errorMessage || 'Fallback triggered',
          },
        });
      }

      await logActivity(db, {
        actorUserId: req.user.id,
        action: 'brief.created',
        targetType: 'brief',
        targetId: saved.id,
        details: {
          title: saved.title,
          channel: saved.channel,
          engineMode: saved.engineMode,
        },
      });

      return res.status(201).json({
        brief: saved,
        storage: 'postgres',
        source: 'api',
      });
    } catch (err) {
      return next(err);
    }
  });

  router.patch('/briefs/:id', async (req, res, next) => {
    if (await ensureNotInMaintenance(req, res)) return;

    const idParsed = BriefIdSchema.safeParse(req.params.id);
    if (!idParsed.success) {
      return res.status(400).json({ error: 'Invalid brief identifier.' });
    }

    const bodyParsed = BriefPatchSchema.safeParse(req.body);
    if (!bodyParsed.success) {
      return res.status(400).json({
        error: bodyParsed.error.issues[0]?.message || 'Invalid brief update payload.',
      });
    }

    try {
      const updated = await briefRepo.updateBriefForUser(
        req.user.id,
        idParsed.data,
        bodyParsed.data
      );
      if (!updated) {
        return res.status(404).json({ error: 'Brief not found.' });
      }
      await logActivity(db, {
        actorUserId: req.user.id,
        action: 'brief.updated',
        targetType: 'brief',
        targetId: idParsed.data,
        details: { fields: Object.keys(bodyParsed.data) },
      });
      return res.json({ brief: updated, storage: 'postgres' });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/briefs/:id/questions/:questionId/resolve', async (req, res, next) => {
    if (await ensureNotInMaintenance(req, res)) return;

    const idParsed = BriefIdSchema.safeParse(req.params.id);
    const qIdParsed = QuestionIdSchema.safeParse(req.params.questionId);
    if (!idParsed.success || !qIdParsed.success) {
      return res.status(400).json({ error: 'Invalid brief or question identifier.' });
    }

    const bodyParsed = ResolveQuestionSchema.safeParse(req.body);
    if (!bodyParsed.success) {
      return res.status(400).json({
        error: bodyParsed.error.issues[0]?.message || 'Invalid question resolution payload.',
      });
    }

    try {
      const current = await briefRepo.getBriefByIdForUser(req.user.id, idParsed.data);
      if (!current) {
        return res.status(404).json({ error: 'Brief not found.' });
      }

      const resolved = await pythonClient.resolveQuestion({
        brief: current,
        questionId: qIdParsed.data,
        answer: bodyParsed.data.answer,
        status: bodyParsed.data.status,
      });

      const updated = await briefRepo.updateBriefForUser(req.user.id, idParsed.data, {
        dimensions: resolved.updatedBrief.dimensions,
        questions: resolved.updatedBrief.questions,
        briefSections: resolved.updatedBrief.briefSections,
        clarityScore: resolved.updatedBrief.clarityScore,
      });

      await logActivity(db, {
        actorUserId: req.user.id,
        action: 'brief.question_resolved',
        targetType: 'brief',
        targetId: idParsed.data,
        details: {
          questionId: qIdParsed.data,
          status: bodyParsed.data.status || 'resolved',
          scoreDelta: resolved.scoreDelta,
        },
      });

      return res.json({
        updatedBrief: updated,
        scoreDelta: resolved.scoreDelta,
        matchedDimension: resolved.matchedDimension,
        storage: 'postgres',
      });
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
      const deleted = await briefRepo.deleteBriefForUser(req.user.id, idParsed.data);
      if (!deleted) {
        return res.status(404).json({ error: 'Brief not found.' });
      }
      await logActivity(db, {
        actorUserId: req.user.id,
        action: 'brief.deleted',
        targetType: 'brief',
        targetId: idParsed.data,
        details: {},
      });
      return res.json({ deleted: true, storage: 'postgres' });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
