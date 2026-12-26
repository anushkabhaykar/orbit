import { Router } from 'express';
import {
  AnalyzeRequestSchema,
  BriefIdSchema,
  BriefPatchSchema,
  QuestionIdSchema,
  ResolveQuestionSchema,
} from '../lib/schemas.js';

export function createBriefsRouter({
  briefRepo,
  pythonClient,
  requireAuth,
  analyzeLimiter,
}) {
  const router = Router();

  // Require valid authenticated session on every brief endpoint
  router.use(requireAuth);

  router.get('/briefs', async (req, res, next) => {
    try {
      const items = await briefRepo.listBriefsByUser(req.user.id, req.query.limit);
      res.json({ items, storage: 'postgres' });
    } catch (err) {
      next(err);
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
    const parsed = AnalyzeRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid project request payload.',
      });
    }

    try {
      const analyzed = await pythonClient.analyze(parsed.data);
      const saved = await briefRepo.createBrief(req.user.id, analyzed);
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
      return res.json({ brief: updated, storage: 'postgres' });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/briefs/:id/questions/:questionId/resolve', async (req, res, next) => {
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
      return res.json({ deleted: true, storage: 'postgres' });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
