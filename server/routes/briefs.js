import { Router } from 'express';
import { logActivity, logAiUsage } from '../lib/auditLogger.js';
import { subscribeUser } from '../lib/notificationHub.js';
import {
  AnalyzeRequestSchema,
  BriefApprovalSchema,
  BriefIdSchema,
  BriefPatchSchema,
  BriefRejectSchema,
  ClientReplyLinkCreateSchema,
  ContradictionResolveSchema,
  ImportBriefsRequestSchema,
  IngestDocumentsRequestSchema,
  QuestionIdSchema,
  ResolveQuestionSchema,
} from '../lib/schemas.js';
import { computeScopeDiff } from '../lib/versionRepository.js';

export function createBriefsRouter({
  db,
  briefRepo,
  adminRepo,
  versionRepo,
  docRepo,
  portalRepo,
  pythonClient,
  resolveWorkspaceActor,
  analyzeLimiter,
}) {
  const router = Router();

  // Resolve workspace owner transparently so workspace works directly without user login/signup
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
        parsed.data.briefs,
        { actorName: req.user.name || req.user.email }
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
      const saved = await briefRepo.createBrief(req.user.id, briefPayload, {
        actorName: req.user.name || req.user.email,
        changeSource: 'initial_analysis',
        changeReason: 'Initial AI/Rule Engine brief analysis',
      });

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
        bodyParsed.data,
        {
          actorName: req.user.name || req.user.email,
          changeSource: 'brief_edit',
          changeReason: `Edited ${Object.keys(bodyParsed.data).join(', ')}`,
        }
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

      const updated = await briefRepo.updateBriefForUser(
        req.user.id,
        idParsed.data,
        {
          dimensions: resolved.updatedBrief.dimensions,
          questions: resolved.updatedBrief.questions,
          briefSections: resolved.updatedBrief.briefSections,
          clarityScore: resolved.updatedBrief.clarityScore,
        },
        {
          actorName: req.user.name || req.user.email,
          changeSource:
            bodyParsed.data.status === 'open'
              ? 'question_reopened'
              : 'question_resolved',
          changeReason:
            bodyParsed.data.status === 'open'
              ? `Reopened question (${resolved.matchedDimension || qIdParsed.data})`
              : `Resolved question (${resolved.matchedDimension || qIdParsed.data})`,
        }
      );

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

  // ---------------------------------------------------------------------------
  // Version History, Scope Diff & Statement of Work Approvals
  // ---------------------------------------------------------------------------
  router.get('/briefs/:id/versions', async (req, res, next) => {
    const idParsed = BriefIdSchema.safeParse(req.params.id);
    if (!idParsed.success) {
      return res.status(400).json({ error: 'Invalid brief identifier.' });
    }
    try {
      const brief = await briefRepo.getBriefByIdForUser(req.user.id, idParsed.data);
      if (!brief) return res.status(404).json({ error: 'Brief not found.' });

      await versionRepo.ensureInitialVersion(
        brief,
        req.user.id,
        req.user.name || req.user.email
      );
      const [versions, auditLogs, approvals] = await Promise.all([
        versionRepo.listVersions(brief.id),
        versionRepo.listAuditLogs(brief.id),
        versionRepo.listApprovals(brief.id),
      ]);
      return res.json({ versions, auditLogs, approvals });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/briefs/:id/versions/compare', async (req, res, next) => {
    const idParsed = BriefIdSchema.safeParse(req.params.id);
    if (!idParsed.success) {
      return res.status(400).json({ error: 'Invalid brief identifier.' });
    }
    try {
      const brief = await briefRepo.getBriefByIdForUser(req.user.id, idParsed.data);
      if (!brief) return res.status(404).json({ error: 'Brief not found.' });

      await versionRepo.ensureInitialVersion(
        brief,
        req.user.id,
        req.user.name || req.user.email
      );
      const versions = await versionRepo.listVersions(brief.id);
      if (versions.length === 0) {
        return res.status(404).json({ error: 'No stored versions available for comparison.' });
      }

      const originalVersion = versions[versions.length - 1];
      const latestVersion = versions[0];
      const baseNum = Number.parseInt(String(req.query.base || ''), 10);
      const targetNum = Number.parseInt(String(req.query.target || ''), 10);

      const baseRow = Number.isInteger(baseNum)
        ? versions.find((v) => v.versionNumber === baseNum)
        : versions.length > 1
        ? versions[1]
        : originalVersion;
      const targetRow = Number.isInteger(targetNum)
        ? versions.find((v) => v.versionNumber === targetNum)
        : latestVersion;

      if (!baseRow || !targetRow) {
        return res.status(404).json({ error: 'Requested version numbers were not found.' });
      }

      return res.json({
        diff: computeScopeDiff(baseRow, targetRow, originalVersion),
      });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/briefs/:id/approve', async (req, res, next) => {
    if (await ensureNotInMaintenance(req, res)) return;
    const idParsed = BriefIdSchema.safeParse(req.params.id);
    if (!idParsed.success) {
      return res.status(400).json({ error: 'Invalid brief identifier.' });
    }
    const bodyParsed = BriefApprovalSchema.safeParse(req.body);
    if (!bodyParsed.success) {
      return res.status(400).json({
        error: bodyParsed.error.issues[0]?.message || 'Invalid approval payload.',
      });
    }
    try {
      const brief = await briefRepo.getBriefByIdForUser(req.user.id, idParsed.data);
      if (!brief) return res.status(404).json({ error: 'Brief not found.' });

      const approval = await versionRepo.approveBrief(
        req.user.id,
        req.user.name || req.user.email,
        brief,
        bodyParsed.data
      );
      await logActivity(db, {
        actorUserId: req.user.id,
        action: 'brief.approved',
        targetType: 'brief',
        targetId: brief.id,
        details: { versionNumber: approval.versionNumber, clientName: approval.clientName },
      });
      return res.status(201).json({ approval });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/briefs/:id/submit-approval', async (req, res, next) => {
    if (await ensureNotInMaintenance(req, res)) return;
    const idParsed = BriefIdSchema.safeParse(req.params.id);
    if (!idParsed.success) {
      return res.status(400).json({ error: 'Invalid brief identifier.' });
    }
    try {
      const brief = await briefRepo.getBriefByIdForUser(req.user.id, idParsed.data);
      if (!brief) return res.status(404).json({ error: 'Brief not found.' });

      const result = await versionRepo.submitForApproval(
        req.user.id,
        req.user.name || req.user.email,
        brief
      );
      await logActivity(db, {
        actorUserId: req.user.id,
        action: 'brief.submitted_for_approval',
        targetType: 'brief',
        targetId: brief.id,
        details: { versionNumber: result.versionNumber },
      });
      return res.json(result);
    } catch (err) {
      return next(err);
    }
  });

  router.post('/briefs/:id/reject', async (req, res, next) => {
    if (await ensureNotInMaintenance(req, res)) return;
    const idParsed = BriefIdSchema.safeParse(req.params.id);
    if (!idParsed.success) {
      return res.status(400).json({ error: 'Invalid brief identifier.' });
    }
    const bodyParsed = BriefRejectSchema.safeParse(req.body);
    if (!bodyParsed.success) {
      return res.status(400).json({
        error: bodyParsed.error.issues[0]?.message || 'Invalid rejection payload.',
      });
    }
    try {
      const brief = await briefRepo.getBriefByIdForUser(req.user.id, idParsed.data);
      if (!brief) return res.status(404).json({ error: 'Brief not found.' });

      const rejection = await versionRepo.rejectBrief(
        req.user.id,
        req.user.name || req.user.email,
        brief,
        bodyParsed.data
      );
      await logActivity(db, {
        actorUserId: req.user.id,
        action: 'brief.rejected',
        targetType: 'brief',
        targetId: brief.id,
        details: {
          versionNumber: rejection.versionNumber,
          reviewerName: rejection.approverName,
        },
      });
      return res.status(201).json({ rejection, sowStatus: 'rejected' });
    } catch (err) {
      return next(err);
    }
  });

  // ---------------------------------------------------------------------------
  // Multi-Modal Document & Screenshot Ingestion + Contradictions
  // ---------------------------------------------------------------------------
  router.post('/ingest', analyzeLimiter, async (req, res, next) => {
    if (await ensureNotInMaintenance(req, res)) return;
    const parsed = IngestDocumentsRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid document ingestion request.',
      });
    }

    try {
      let existingBrief = null;
      if (parsed.data.briefId) {
        existingBrief = await briefRepo.getBriefByIdForUser(req.user.id, parsed.data.briefId);
        if (!existingBrief) {
          return res.status(404).json({ error: 'Target brief not found.' });
        }
      }

      const combinedInputText = existingBrief
        ? [existingBrief.rawText, parsed.data.rawText].filter(Boolean).join('\n\n')
        : parsed.data.rawText;

      const ingested = await pythonClient.ingestDocuments({
        rawText: combinedInputText,
        channel: existingBrief ? existingBrief.channel : parsed.data.channel,
        projectHint: parsed.data.projectHint || existingBrief?.title || '',
        files: parsed.data.files,
      });

      const { aiMeta, ...briefPayload } = ingested.brief;
      let savedBrief;
      if (existingBrief) {
        savedBrief = await briefRepo.updateBriefForUser(
          req.user.id,
          existingBrief.id,
          {
            dimensions: briefPayload.dimensions,
            briefSections: briefPayload.briefSections,
            deliverables: briefPayload.deliverables,
            questions: briefPayload.questions,
            summary: briefPayload.summary,
            clarityScore: briefPayload.clarityScore,
          },
          {
            actorName: req.user.name || req.user.email,
            changeSource: 'document_ingested',
            changeReason: `Ingested ${ingested.files.length} source document(s)`,
          }
        );
      } else {
        savedBrief = await briefRepo.createBrief(req.user.id, briefPayload, {
          actorName: req.user.name || req.user.email,
          changeSource: 'document_ingested',
          changeReason: `Analyzed ${ingested.files.length} uploaded source(s)`,
        });
      }

      await docRepo.saveIngestionForBrief({
        userId: req.user.id,
        actorName: req.user.name || req.user.email,
        briefId: savedBrief.id,
        files: ingested.files,
        evidenceItems: ingested.evidenceItems,
        contradictions: ingested.contradictions,
      });

      await logAiUsage(db, {
        userId: req.user.id,
        provider: aiMeta?.provider || (savedBrief.engineMode === 'gemini' ? 'gemini' : 'rule-based'),
        model: aiMeta?.model || '',
        requestStatus: aiMeta?.requestStatus || 'success',
        errorMessage: aiMeta?.errorMessage || null,
        tokenUsage: aiMeta?.tokenUsage ?? null,
      });

      const sources = await docRepo.getSourcesForBrief(savedBrief.id);
      return res.status(existingBrief ? 200 : 201).json({
        brief: savedBrief,
        files: sources.files,
        evidence: sources.evidence,
        contradictions: sources.contradictions,
        storage: 'postgres',
      });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/briefs/:id/sources', async (req, res, next) => {
    const idParsed = BriefIdSchema.safeParse(req.params.id);
    if (!idParsed.success) {
      return res.status(400).json({ error: 'Invalid brief identifier.' });
    }
    try {
      const brief = await briefRepo.getBriefByIdForUser(req.user.id, idParsed.data);
      if (!brief) return res.status(404).json({ error: 'Brief not found.' });
      const sources = await docRepo.getSourcesForBrief(brief.id);
      return res.json(sources);
    } catch (err) {
      return next(err);
    }
  });

  router.patch('/briefs/:id/contradictions/:contradictionId', async (req, res, next) => {
    if (await ensureNotInMaintenance(req, res)) return;
    const idParsed = BriefIdSchema.safeParse(req.params.id);
    const ctrIdParsed = QuestionIdSchema.safeParse(req.params.contradictionId);
    if (!idParsed.success || !ctrIdParsed.success) {
      return res.status(400).json({ error: 'Invalid brief or contradiction identifier.' });
    }
    const bodyParsed = ContradictionResolveSchema.safeParse(req.body);
    if (!bodyParsed.success) {
      return res.status(400).json({
        error: bodyParsed.error.issues[0]?.message || 'Invalid contradiction resolution.',
      });
    }
    try {
      const brief = await briefRepo.getBriefByIdForUser(req.user.id, idParsed.data);
      if (!brief) return res.status(404).json({ error: 'Brief not found.' });

      const result = await docRepo.resolveContradiction({
        userId: req.user.id,
        actorName: req.user.name || req.user.email,
        briefRepo,
        briefId: brief.id,
        contradictionId: ctrIdParsed.data,
        ...bodyParsed.data,
      });
      if (!result) return res.status(404).json({ error: 'Contradiction record not found.' });

      return res.json(result);
    } catch (err) {
      return next(err);
    }
  });

  // ---------------------------------------------------------------------------
  // Client Reply Portal Management (Authenticated Owners Only)
  // ---------------------------------------------------------------------------
  router.get('/briefs/:id/client-links', async (req, res, next) => {
    const idParsed = BriefIdSchema.safeParse(req.params.id);
    if (!idParsed.success) {
      return res.status(400).json({ error: 'Invalid brief identifier.' });
    }
    try {
      const brief = await briefRepo.getBriefByIdForUser(req.user.id, idParsed.data);
      if (!brief) return res.status(404).json({ error: 'Brief not found.' });
      const links = await portalRepo.listLinksForBrief(brief.id);
      return res.json({ links });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/briefs/:id/client-links', async (req, res, next) => {
    if (await ensureNotInMaintenance(req, res)) return;
    const idParsed = BriefIdSchema.safeParse(req.params.id);
    if (!idParsed.success) {
      return res.status(400).json({ error: 'Invalid brief identifier.' });
    }
    const bodyParsed = ClientReplyLinkCreateSchema.safeParse(req.body);
    if (!bodyParsed.success) {
      return res.status(400).json({
        error: bodyParsed.error.issues[0]?.message || 'Invalid clarification link payload.',
      });
    }
    try {
      const brief = await briefRepo.getBriefByIdForUser(req.user.id, idParsed.data);
      if (!brief) return res.status(404).json({ error: 'Brief not found.' });

      const { link, token } = await portalRepo.createOrRegenerateLink({
        userId: req.user.id,
        actorName: req.user.name || req.user.email,
        brief,
        selectedQuestionIds: bodyParsed.data.selectedQuestionIds,
        clientLabel: bodyParsed.data.clientLabel,
        expiresInDays: bodyParsed.data.expiresInDays,
        trackOpens: bodyParsed.data.trackOpens,
        revokePrevious: bodyParsed.data.regenerate,
      });

      return res.status(201).json({
        link,
        token,
        sharePath: `/client/reply/${token}`,
      });
    } catch (err) {
      return next(err);
    }
  });

  router.delete('/briefs/:id/client-links/:tokenId', async (req, res, next) => {
    const idParsed = BriefIdSchema.safeParse(req.params.id);
    if (!idParsed.success) {
      return res.status(400).json({ error: 'Invalid brief identifier.' });
    }
    try {
      const brief = await briefRepo.getBriefByIdForUser(req.user.id, idParsed.data);
      if (!brief) return res.status(404).json({ error: 'Brief not found.' });

      const revoked = await portalRepo.revokeLink({
        userId: req.user.id,
        actorName: req.user.name || req.user.email,
        briefId: brief.id,
        tokenId: req.params.tokenId,
      });
      if (!revoked) return res.status(404).json({ error: 'Active link not found.' });
      return res.json({ link: revoked });
    } catch (err) {
      return next(err);
    }
  });

  // ---------------------------------------------------------------------------
  // Project Manager Notifications
  // ---------------------------------------------------------------------------
  router.get('/notifications', async (req, res, next) => {
    try {
      const items = await versionRepo.listNotifications(req.user.id, req.query.limit);
      const unreadCount = items.filter((n) => !n.isRead).length;
      return res.json({ items, unreadCount });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/notifications/stream', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    if (typeof res.flushHeaders === 'function') res.flushHeaders();

    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);

    const unsubscribe = subscribeUser(req.user.id, (notification) => {
      res.write(`event: notification\n`);
      res.write(`data: ${JSON.stringify(notification)}\n\n`);
    });

    const heartbeat = setInterval(() => {
      res.write(': heartbeat\n\n');
    }, 20000);

    req.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
    });
  });

  router.post('/notifications/read', async (req, res, next) => {
    try {
      const id = req.body?.id ? Number(req.body.id) : null;
      await versionRepo.markNotificationsRead(req.user.id, Number.isInteger(id) ? id : null);
      return res.json({ ok: true });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
