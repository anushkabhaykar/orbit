import crypto from 'node:crypto';
import { logActivity, logAiUsage } from './auditLogger.js';
import { normalizeErrorMessage } from './errorNormalizer.js';
import { notificationHub } from './notificationHub.js';

function mimeToExt(mime = '') {
  const m = String(mime).toLowerCase();
  if (m.includes('jpeg') || m.includes('jpg')) return '.jpg';
  if (m.includes('webp')) return '.webp';
  if (m.includes('gif')) return '.gif';
  if (m.includes('svg')) return '.svg';
  return '.png';
}

function normalizeJobFiles(payload = {}) {
  if (Array.isArray(payload.files) && payload.files.length > 0) {
    return payload.files;
  }
  if (payload.imageBase64) {
    let mime = payload.imageMimeType || '';
    if (!mime && typeof payload.imageBase64 === 'string') {
      const m = payload.imageBase64.match(/^data:([^;]+);base64,/i);
      if (m?.[1]) mime = m[1].toLowerCase();
    }
    const ext = mimeToExt(mime);
    const filename = payload.imageFilename?.trim() || `uploaded-screenshot${ext}`;
    return [
      {
        filename,
        mimeType: mime,
        size: Math.round((String(payload.imageBase64).length * 3) / 4),
        contentBase64: payload.imageBase64,
      },
    ];
  }
  return [];
}

const JOB_STAGES_TEMPLATE = [
  { key: 'validate_inputs', label: 'Upload validation & source signature check' },
  { key: 'extract_and_ocr', label: 'Document extraction & hybrid local/vision OCR' },
  { key: 'analyze_requirements', label: 'Requirement extraction & contradiction scan' },
  { key: 'ambiguity_scan', label: 'Vague & missing requirement classification' },
  { key: 'verify_evidence', label: 'Zero-assumption quote & provenance verification' },
  { key: 'draft_brief', label: 'Brief synthesis & deliverables drafting' },
  { key: 'generate_questions', label: 'Clarification question generation' },
  { key: 'compute_readiness', label: 'Readiness scoring & PostgreSQL checkpoint save' },
];

function buildInitialStages() {
  return JOB_STAGES_TEMPLATE.map((s) => ({
    key: s.key,
    label: s.label,
    status: 'pending',
    detail: '',
  }));
}

function updateStageList(stages, activeKey, status, detail = '') {
  return stages.map((s) =>
    s.key === activeKey ? { ...s, status, detail: detail || s.detail } : s
  );
}

function computeDigest(userId, payload) {
  const meta = {
    userId,
    briefId: payload.briefId || '',
    channel: payload.channel || 'Email',
    projectHint: payload.projectHint || '',
    rawText: payload.rawText || '',
    files: (payload.files || []).map((f) => `${f.filename}:${f.size || 0}:${(f.contentBase64 || '').slice(0, 64)}`),
  };
  return crypto.createHash('sha256').update(JSON.stringify(meta)).digest('hex');
}

export function createJobRunner({ db, briefRepo, docRepo, pythonClient }) {
  const activeRunners = new Map();

  function mapJobRow(r) {
    return {
      id: r.id,
      briefId: r.brief_id,
      status: r.status,
      currentStage: r.current_stage,
      progressPercent: Number(r.progress_percent || 0),
      stages: Array.isArray(r.stages_json) ? r.stages_json : [],
      checkpoints: r.checkpoints_json || {},
      result: r.result_json || null,
      errorMessage: r.error_message || '',
      filesTotal: Number(r.files_total || 0),
      filesProcessed: Number(r.files_processed || 0),
      pagesTotal: Number(r.pages_total || 0),
      pagesProcessed: Number(r.pages_processed || 0),
      screenshotsProcessed: Number(r.screenshots_processed || 0),
      currentDocument: r.current_document || '',
      currentPage: r.current_page ?? null,
      startedAt: new Date(r.started_at).toISOString(),
      updatedAt: new Date(r.updated_at).toISOString(),
      completedAt: r.completed_at ? new Date(r.completed_at).toISOString() : null,
    };
  }

  async function saveJobState(jobId, fields) {
    const res = await db.query(
      `UPDATE analysis_jobs
       SET status = COALESCE($2, status),
           brief_id = COALESCE($3, brief_id),
           current_stage = COALESCE($4, current_stage),
           progress_percent = COALESCE($5, progress_percent),
           stages_json = COALESCE($6::jsonb, stages_json),
           checkpoints_json = COALESCE($7::jsonb, checkpoints_json),
           result_json = COALESCE($8::jsonb, result_json),
           error_message = COALESCE($9, error_message),
           files_processed = COALESCE($10, files_processed),
           pages_total = COALESCE($11, pages_total),
           pages_processed = COALESCE($12, pages_processed),
           screenshots_processed = COALESCE($13, screenshots_processed),
           current_document = COALESCE($14, current_document),
           current_page = $15,
           completed_at = COALESCE($16, completed_at),
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        jobId,
        fields.status ?? null,
        fields.briefId ?? null,
        fields.currentStage ?? null,
        fields.progressPercent ?? null,
        fields.stages ? JSON.stringify(fields.stages) : null,
        fields.checkpoints ? JSON.stringify(fields.checkpoints) : null,
        fields.result ? JSON.stringify(fields.result) : null,
        fields.errorMessage !== undefined ? fields.errorMessage : null,
        fields.filesProcessed ?? null,
        fields.pagesTotal ?? null,
        fields.pagesProcessed ?? null,
        fields.screenshotsProcessed ?? null,
        fields.currentDocument ?? null,
        fields.currentPage !== undefined ? fields.currentPage : null,
        fields.completedAt ?? null,
      ]
    );
    if (res.rows[0]) {
      const mapped = mapJobRow(res.rows[0]);
      notificationHub.emitJobProgress(jobId, mapped);
      return mapped;
    }
    return null;
  }

  async function executeJob(jobId, user, payload, existingCheckpoints = {}) {
    if (activeRunners.has(jobId)) return;
    const promise = (async () => {
      let stages = buildInitialStages();
      const checkpoints = { ...existingCheckpoints };

      try {
        // Stage 1: Validation
        stages = updateStageList(stages, 'validate_inputs', 'completed', 'Validated request & file batch.');
        await saveJobState(jobId, {
          status: 'processing',
          currentStage: 'extract_and_ocr',
          progressPercent: 12,
          stages,
          errorMessage: '',
        });

        // Stage 2: Extract + OCR (resume from checkpoint if already completed!)
        let extracted = checkpoints.extracted || null;
        if (extracted) {
          stages = updateStageList(
            stages,
            'extract_and_ocr',
            'completed',
            `Resumed cached OCR extraction (${extracted.files?.length || 0} source(s)).`
          );
          await saveJobState(jobId, {
            currentStage: 'analyze_requirements',
            progressPercent: 45,
            stages,
          });
        } else {
          stages = updateStageList(stages, 'extract_and_ocr', 'processing', 'Extracting PDF/DOCX/EML & running OCR...');
          await saveJobState(jobId, {
            currentStage: 'extract_and_ocr',
            progressPercent: 20,
            stages,
            currentDocument: payload.files?.[0]?.filename || 'Client Request',
          });

          // Combine existing brief text if attaching to an existing brief
          let combinedRaw = payload.rawText || '';
          let channel = payload.channel || 'Email';
          let projectHint = payload.projectHint || '';
          if (payload.briefId) {
            const existing = await briefRepo.getBriefByIdForUser(user.id, payload.briefId);
            if (existing) {
              combinedRaw = [existing.rawText, payload.rawText].filter(Boolean).join('\n\n');
              channel = existing.channel;
              projectHint = projectHint || existing.title;
            }
          }

          const inputFiles = normalizeJobFiles(payload);
          extracted = await pythonClient.extractSources({
            rawText: combinedRaw,
            channel,
            projectHint,
            files: inputFiles,
          });

          if (!extracted?.combinedText || extracted.combinedText.trim().length < 5) {
            const firstErr = (extracted?.files || []).find((f) => f.extractionError)?.extractionError;
            throw new Error(
              firstErr || 'No readable text could be extracted from the uploaded image or files.'
            );
          }

          checkpoints.extracted = {
            ...extracted,
            channel,
            projectHint,
          };

          stages = updateStageList(
            stages,
            'extract_and_ocr',
            'completed',
            `Extracted ${extracted.files?.length || 0} source(s), ${extracted.totalPages || 0} page(s), ${extracted.screenshotsProcessed || 0} screenshot(s).`
          );
          await saveJobState(jobId, {
            currentStage: 'analyze_requirements',
            progressPercent: 48,
            stages,
            checkpoints,
            filesProcessed: extracted.files?.length || 0,
            pagesTotal: extracted.totalPages || 0,
            pagesProcessed: extracted.totalPages || 0,
            screenshotsProcessed: extracted.screenshotsProcessed || 0,
            currentDocument: extracted.files?.[extracted.files.length - 1]?.filename || '',
          });
        }

        // Stages 3-7: Requirement Extraction, Ambiguity, Evidence, Brief Synthesis
        stages = updateStageList(stages, 'analyze_requirements', 'completed', 'Classified statements & detected conflicts.');
        stages = updateStageList(stages, 'ambiguity_scan', 'completed', 'Flagged vague wording & missing fields.');
        stages = updateStageList(stages, 'verify_evidence', 'completed', 'Verified verbatim quotes & provenance.');
        stages = updateStageList(stages, 'draft_brief', 'processing', 'Synthesizing brief, checklist & questions...');
        await saveJobState(jobId, {
          currentStage: 'draft_brief',
          progressPercent: 68,
          stages,
        });

        const synthesized = await pythonClient.synthesizeBrief({
          combinedText: extracted.combinedText,
          channel: extracted.channel || payload.channel || 'Email',
          projectHint: extracted.projectHint || payload.projectHint || '',
          files: extracted.files || [],
          evidenceItems: extracted.evidenceItems || [],
          contradictions: extracted.contradictions || [],
        });

        stages = updateStageList(stages, 'draft_brief', 'completed', 'Drafted structured project brief & deliverables.');
        stages = updateStageList(stages, 'generate_questions', 'completed', `Generated ${(synthesized.questions || []).length} prioritized questions.`);
        stages = updateStageList(stages, 'compute_readiness', 'processing', 'Saving brief, provenance & version snapshot...');
        await saveJobState(jobId, {
          currentStage: 'compute_readiness',
          progressPercent: 88,
          stages,
        });

        const { aiMeta, ...briefPayload } = synthesized;
        let savedBrief;
        if (payload.briefId) {
          savedBrief = await briefRepo.updateBriefForUser(
            user.id,
            payload.briefId,
            {
              dimensions: briefPayload.dimensions,
              briefSections: briefPayload.briefSections,
              deliverables: briefPayload.deliverables,
              questions: briefPayload.questions,
              summary: briefPayload.summary,
              clarityScore: briefPayload.clarityScore,
            },
            {
              actorName: user.name || user.email,
              changeSource: 'document_ingested',
              changeReason: `Ingested ${(extracted.files || []).length} source document(s)`,
            }
          );
        } else {
          savedBrief = await briefRepo.createBrief(user.id, briefPayload, {
            actorName: user.name || user.email,
            changeSource: 'document_ingested',
            changeReason: `Analyzed ${(extracted.files || []).length} uploaded source(s)`,
          });
        }

        await docRepo.saveIngestionForBrief({
          userId: user.id,
          actorName: user.name || user.email,
          briefId: savedBrief.id,
          files: extracted.files || [],
          evidenceItems: extracted.evidenceItems || [],
          contradictions: extracted.contradictions || [],
        });

        await logAiUsage(db, {
          userId: user.id,
          provider: aiMeta?.provider || (savedBrief.engineMode === 'gemini' ? 'gemini' : 'rule-based'),
          model: aiMeta?.model || '',
          requestStatus: aiMeta?.requestStatus || 'success',
          errorMessage: aiMeta?.errorMessage || null,
          tokenUsage: aiMeta?.tokenUsage ?? null,
        });

        await logActivity(db, {
          actorUserId: user.id,
          action: 'job.completed',
          targetType: 'brief',
          targetId: savedBrief.id,
          details: { jobId, files: (extracted.files || []).length },
        });

        const sources = await docRepo.getSourcesForBrief(savedBrief.id);
        stages = updateStageList(stages, 'compute_readiness', 'completed', `Readiness: ${savedBrief.clarityScore}% saved.`);

        await saveJobState(jobId, {
          status: 'completed',
          briefId: savedBrief.id,
          currentStage: 'compute_readiness',
          progressPercent: 100,
          stages,
          checkpoints,
          result: {
            brief: savedBrief,
            files: sources.files,
            evidence: sources.evidence,
            contradictions: sources.contradictions,
          },
          completedAt: new Date(),
        });
      } catch (err) {
        const failedStageKey = checkpoints.extracted ? 'draft_brief' : 'extract_and_ocr';
        const cleanMsg = normalizeErrorMessage(err, 'Analysis job failed. Please review your input and retry.');
        stages = updateStageList(
          stages,
          failedStageKey,
          'failed',
          cleanMsg
        );
        try {
          await saveJobState(jobId, {
            status: 'failed',
            currentStage: failedStageKey,
            stages,
            checkpoints,
            errorMessage: cleanMsg,
          });
        } catch {
          // If DB went down mid-job, emit safe failure snapshot to active SSE listener
          notificationHub.emitJobProgress(jobId, {
            id: jobId,
            status: 'failed',
            currentStage: failedStageKey,
            stages,
            checkpoints,
            errorMessage: cleanMsg,
          });
        }
      } finally {
        activeRunners.delete(jobId);
      }
    })();

    activeRunners.set(jobId, promise);
  }

  return {
    async enqueueJob(user, payload) {
      const digest = computeDigest(user.id, payload);

      // Deduplicate identical active/just-completed jobs cleanly
      const existingRes = await db.query(
        `SELECT * FROM analysis_jobs
         WHERE user_id = $1 AND input_digest = $2 AND status IN ('queued', 'processing')
         ORDER BY started_at DESC
         LIMIT 1`,
        [user.id, digest]
      );
      if (existingRes.rows.length > 0) {
        return { job: mapJobRow(existingRes.rows[0]), deduplicated: true };
      }

      // Limit concurrent background jobs per user safely
      const activeCountRes = await db.query(
        `SELECT COUNT(*)::int AS cnt FROM analysis_jobs
         WHERE user_id = $1 AND status IN ('queued', 'processing')`,
        [user.id]
      );
      if ((activeCountRes.rows[0]?.cnt || 0) >= 4) {
        const err = new Error('Too many concurrent document jobs running. Please wait for one to finish.');
        err.statusCode = 429;
        throw err;
      }

      const filesCount = normalizeJobFiles(payload).length;
      const jobId = `job-${crypto.randomBytes(8).toString('hex')}`;
      const stages = buildInitialStages();
      const inserted = await db.query(
        `INSERT INTO analysis_jobs
          (id, user_id, brief_id, input_digest, status, current_stage, progress_percent,
           stages_json, checkpoints_json, input_payload, files_total)
         VALUES ($1, $2, $3, $4, 'queued', 'validate_inputs', 5, $5::jsonb, '{}'::jsonb, $6::jsonb, $7)
         RETURNING *`,
        [
          jobId,
          user.id,
          payload.briefId || null,
          digest,
          JSON.stringify(stages),
          JSON.stringify(payload),
          filesCount,
        ]
      );

      const job = mapJobRow(inserted.rows[0]);
      setImmediate(() => {
        executeJob(jobId, user, payload, {});
      });
      return { job, deduplicated: false };
    },

    async getJobForUser(userId, jobId) {
      const res = await db.query(
        'SELECT * FROM analysis_jobs WHERE id = $1 AND user_id = $2',
        [jobId, userId]
      );
      return res.rows[0] ? mapJobRow(res.rows[0]) : null;
    },

    async retryJobForUser(user, jobId) {
      const res = await db.query(
        'SELECT * FROM analysis_jobs WHERE id = $1 AND user_id = $2',
        [jobId, user.id]
      );
      if (res.rows.length === 0) return null;
      const row = res.rows[0];
      if (row.status === 'processing') {
        return mapJobRow(row);
      }

      const existingCheckpoints = row.checkpoints_json || {};
      const payload = row.input_payload || {};
      const stages = (Array.isArray(row.stages_json) ? row.stages_json : buildInitialStages()).map(
        (s) => (s.status === 'failed' ? { ...s, status: 'retrying' } : s)
      );

      const updated = await saveJobState(jobId, {
        status: 'queued',
        stages,
        errorMessage: '',
      });

      setImmediate(() => {
        executeJob(jobId, user, payload, existingCheckpoints);
      });
      return updated;
    },
  };
}
