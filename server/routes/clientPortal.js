import { Router } from 'express';
import { ClientReplyAnswerSchema } from '../lib/schemas.js';

export function createClientPortalRouter({
  briefRepo,
  portalRepo,
  pythonClient,
  publicPortalLimiter,
}) {
  const router = Router();

  router.get('/:token', publicPortalLimiter, async (req, res, next) => {
    try {
      const result = await portalRepo.openPublicPortal(req.params.token, briefRepo);
      if (result.error === 'invalid') {
        return res.status(404).json({ error: 'Clarification link is invalid or unavailable.' });
      }
      if (result.error === 'expired') {
        return res.status(410).json({ error: 'This clarification link has expired.' });
      }
      if (result.error === 'revoked') {
        return res.status(410).json({ error: 'This clarification link has been revoked by the project manager.' });
      }
      return res.json(result.portal);
    } catch (err) {
      return next(err);
    }
  });

  router.post('/:token/answers', publicPortalLimiter, async (req, res, next) => {
    const parsed = ClientReplyAnswerSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid clarification reply.',
      });
    }

    try {
      const result = await portalRepo.submitClientAnswer({
        rawToken: req.params.token,
        questionId: parsed.data.questionId,
        answer: parsed.data.answer,
        idempotencyKey: parsed.data.idempotencyKey || req.get('x-idempotency-key') || '',
        briefRepo,
        pythonClient,
      });

      if (result.error === 'invalid') {
        return res.status(404).json({ error: 'Clarification link is invalid or unavailable.' });
      }
      if (result.error === 'expired') {
        return res.status(410).json({ error: 'This clarification link has expired.' });
      }
      if (result.error === 'revoked') {
        return res.status(410).json({ error: 'This clarification link has been revoked by the project manager.' });
      }
      if (result.error === 'forbidden_question') {
        return res.status(403).json({
          error: 'This question is not included in the shared clarification link.',
        });
      }

      return res.status(result.duplicate ? 200 : 201).json(result);
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
