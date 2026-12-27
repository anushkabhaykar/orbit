import crypto from 'node:crypto';
import { hashSessionToken } from './crypto.js';
import { recordBriefAudit, recordVersionWithClient } from './versionRepository.js';

export function generatePortalToken() {
  return crypto.randomBytes(32).toString('base64url');
}

export function createClientPortalRepository(db, versionRepo) {
  function mapTokenRow(r) {
    const now = Date.now();
    const expired = new Date(r.expires_at).getTime() <= now;
    const status = r.revoked_at ? 'revoked' : expired ? 'expired' : 'active';
    return {
      id: r.id,
      briefId: r.brief_id,
      tokenHint: r.token_hint,
      clientLabel: r.client_label,
      selectedQuestionIds: Array.isArray(r.selected_question_ids)
        ? r.selected_question_ids
        : [],
      trackOpens: Boolean(r.track_opens),
      openedCount: Number(r.opened_count || 0),
      lastOpenedAt: r.last_opened_at ? new Date(r.last_opened_at).toISOString() : null,
      expiresAt: new Date(r.expires_at).toISOString(),
      revokedAt: r.revoked_at ? new Date(r.revoked_at).toISOString() : null,
      createdAt: new Date(r.created_at).toISOString(),
      status,
    };
  }

  return {
    async listLinksForBrief(briefId) {
      const { rows } = await db.query(
        `SELECT id, brief_id, token_hint, client_label, selected_question_ids,
                track_opens, opened_count, last_opened_at, expires_at, revoked_at, created_at
         FROM client_reply_tokens
         WHERE brief_id = $1
         ORDER BY created_at DESC`,
        [briefId]
      );
      let answersByToken = new Map();
      try {
        const ansRes = await db.query(
          `SELECT id, token_id, question_id, answer_text, analysis_status, analysis_error, submitted_at
           FROM client_question_answers
           WHERE brief_id = $1
           ORDER BY submitted_at DESC, id DESC`,
          [briefId]
        );
        for (const a of ansRes.rows) {
          if (!answersByToken.has(a.token_id)) answersByToken.set(a.token_id, []);
          answersByToken.get(a.token_id).push({
            id: Number(a.id),
            questionId: a.question_id,
            answer: a.answer_text,
            analysisStatus: a.analysis_status,
            analysisError: a.analysis_error || null,
            submittedAt: new Date(a.submitted_at).toISOString(),
          });
        }
      } catch {
        // Compatible with simplified mock DBs
      }
      return rows.map((r) => ({
        ...mapTokenRow(r),
        answers: answersByToken.get(r.id) || [],
      }));
    },

    async createOrRegenerateLink({
      userId,
      actorName,
      brief,
      selectedQuestionIds,
      clientLabel = '',
      expiresInDays = 7,
      trackOpens = true,
      revokePrevious = false,
    }) {
      const rawToken = generatePortalToken();
      const tokenHash = hashSessionToken(rawToken);
      const tokenHint = rawToken.slice(0, 6);
      const expiresAt = new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000);

      // Keep only valid question IDs belonging to this brief
      const validSet = new Set((brief.questions || []).map((q) => q.id));
      const cleanIds = selectedQuestionIds.filter((id) => validSet.has(id));
      if (cleanIds.length === 0) {
        const err = new Error('Select at least one valid clarification question from this brief.');
        err.statusCode = 400;
        throw err;
      }

      const link = await db.withTransaction(async (client) => {
        if (revokePrevious) {
          await client.query(
            `UPDATE client_reply_tokens
             SET revoked_at = NOW()
             WHERE brief_id = $1 AND revoked_at IS NULL`,
            [brief.id]
          );
        }

        const inserted = await client.query(
          `INSERT INTO client_reply_tokens
            (brief_id, created_by_user_id, token_hash, token_hint, client_label,
             selected_question_ids, track_opens, expires_at)
           VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8)
           RETURNING *`,
          [
            brief.id,
            userId,
            tokenHash,
            tokenHint,
            String(clientLabel || '').trim().slice(0, 120),
            JSON.stringify(cleanIds),
            Boolean(trackOpens),
            expiresAt,
          ]
        );

        await recordBriefAudit(client, {
          briefId: brief.id,
          actorUserId: userId,
          actorLabel: actorName,
          action: revokePrevious ? 'client_portal.link_regenerated' : 'client_portal.link_created',
          source: 'client_portal',
          details: {
            tokenId: inserted.rows[0].id,
            tokenHint,
            questionCount: cleanIds.length,
            expiresAt: expiresAt.toISOString(),
          },
        });

        return mapTokenRow(inserted.rows[0]);
      });

      // Return raw token strictly once at creation time
      return { link, token: rawToken };
    },

    async revokeLink({ userId, actorName, briefId, tokenId }) {
      return db.withTransaction(async (client) => {
        const res = await client.query(
          `UPDATE client_reply_tokens
           SET revoked_at = NOW()
           WHERE id = $1 AND brief_id = $2 AND revoked_at IS NULL
           RETURNING *`,
          [tokenId, briefId]
        );
        if (res.rows.length === 0) return null;

        await recordBriefAudit(client, {
          briefId,
          actorUserId: userId,
          actorLabel: actorName,
          action: 'client_portal.link_revoked',
          source: 'client_portal',
          details: { tokenId, tokenHint: res.rows[0].token_hint },
        });
        await versionRepo.addNotification(client, {
          userId,
          briefId,
          eventType: 'link_revoked',
          title: 'Client clarification link revoked',
          message: `Shared clarification link (${res.rows[0].token_hint}...) was revoked.`,
          metadata: { tokenId, tokenHint: res.rows[0].token_hint },
        });
        return mapTokenRow(res.rows[0]);
      });
    },

    async lookupToken(rawToken) {
      if (!rawToken || typeof rawToken !== 'string' || rawToken.length < 16) {
        return { error: 'invalid' };
      }
      const tokenHash = hashSessionToken(rawToken.trim());
      const { rows } = await db.query(
        `SELECT t.*, b.user_id AS owner_user_id, b.title AS brief_title,
                b.summary AS brief_summary, b.channel AS brief_channel
         FROM client_reply_tokens t
         INNER JOIN briefs b ON b.id = t.brief_id
         WHERE t.token_hash = $1`,
        [tokenHash]
      );
      if (rows.length === 0) return { error: 'invalid' };
      const row = rows[0];
      if (row.revoked_at) return { error: 'revoked', row };
      if (new Date(row.expires_at).getTime() <= Date.now()) {
        await versionRepo.addNotification(db, {
          userId: row.owner_user_id,
          briefId: row.brief_id,
          eventType: 'link_expired',
          title: 'Client clarification link expired',
          message: `Shared clarification link (${row.token_hint}...) expired on ${new Date(row.expires_at).toLocaleDateString()}.`,
          metadata: { tokenId: row.id, tokenHint: row.token_hint },
        });
        return { error: 'expired', row };
      }
      return { row };
    },

    async openPublicPortal(rawToken, briefRepo) {
      const looked = await this.lookupToken(rawToken);
      if (looked.error) return looked;

      const tokenRow = looked.row;
      const selectedIds = new Set(
        Array.isArray(tokenRow.selected_question_ids)
          ? tokenRow.selected_question_ids
          : []
      );

      // Track open count & notify PM when enabled
      if (tokenRow.track_opens) {
        const updated = await db.query(
          `UPDATE client_reply_tokens
           SET opened_count = opened_count + 1, last_opened_at = NOW()
           WHERE id = $1
           RETURNING opened_count`,
          [tokenRow.id]
        );
        const openedCount = updated.rows[0]?.opened_count || 1;
        await recordBriefAudit(db, {
          briefId: tokenRow.brief_id,
          actorLabel: `Client (${tokenRow.token_hint}...)`,
          action: 'client_portal.link_opened',
          source: 'client_portal',
          details: { tokenId: tokenRow.id, openedCount },
        });
        if (openedCount === 1) {
          await versionRepo.addNotification(db, {
            userId: tokenRow.owner_user_id,
            briefId: tokenRow.brief_id,
            eventType: 'link_opened',
            title: 'Client opened clarification link',
            message: `${tokenRow.client_label || 'A client'} opened the clarification portal for "${tokenRow.brief_title}".`,
            metadata: { tokenId: tokenRow.id, tokenHint: tokenRow.token_hint },
          });
        }
      }

      const fullBrief = await briefRepo.getBriefByIdForUser(
        tokenRow.owner_user_id,
        tokenRow.brief_id
      );
      if (!fullBrief) return { error: 'invalid' };

      // Strictly expose only selected questions & safe project context (no rawText, evidence, internal IDs, or private notes)
      const safeQuestions = (fullBrief.questions || [])
        .filter((q) => selectedIds.has(q.id))
        .map((q) => ({
          id: q.id,
          priority: q.priority,
          dimension: q.dimension,
          text: q.text,
          whyItMatters: q.whyItMatters,
          answer: q.answer || '',
          status: q.status,
          resolvedAt: q.resolvedAt || null,
        }));

      return {
        portal: {
          projectName: fullBrief.title,
          briefContext: fullBrief.summary,
          clientLabel: tokenRow.client_label || '',
          expiresAt: new Date(tokenRow.expires_at).toISOString(),
          questions: safeQuestions,
        },
      };
    },

    async submitClientAnswer({
      rawToken,
      questionId,
      answer,
      idempotencyKey = '',
      briefRepo,
      pythonClient,
    }) {
      const looked = await this.lookupToken(rawToken);
      if (looked.error) return looked;

      const tokenRow = looked.row;
      const selectedIds = Array.isArray(tokenRow.selected_question_ids)
        ? tokenRow.selected_question_ids
        : [];
      if (!selectedIds.includes(questionId)) {
        return { error: 'forbidden_question' };
      }

      const fullBrief = await briefRepo.getBriefByIdForUser(
        tokenRow.owner_user_id,
        tokenRow.brief_id
      );
      if (!fullBrief) return { error: 'invalid' };

      const targetQ = (fullBrief.questions || []).find((q) => q.id === questionId);
      if (!targetQ) return { error: 'forbidden_question' };

      const cleanedAnswer = String(answer || '').trim();
      const cleanIdempotency = String(idempotencyKey || '').trim().slice(0, 120);

      if (cleanIdempotency) {
        try {
          const idemCheck = await db.query(
            `SELECT id, analysis_status
             FROM client_question_answers
             WHERE token_id = $1 AND idempotency_key = $2
             LIMIT 1`,
            [tokenRow.id, cleanIdempotency]
          );
          if (idemCheck.rows.length > 0) {
            return {
              duplicate: true,
              question: {
                id: targetQ.id,
                priority: targetQ.priority,
                dimension: targetQ.dimension,
                text: targetQ.text,
                answer: targetQ.answer,
                status: targetQ.status,
              },
              analysisStatus: idemCheck.rows[0].analysis_status || 'applied',
            };
          }
        } catch {
          // Safe fallback on simplified mock DBs
        }
      }

      // Check for duplicate submission of the exact same answer
      const dupCheck = await db.query(
        `SELECT id, submitted_at, analysis_status
         FROM client_question_answers
         WHERE token_id = $1 AND question_id = $2 AND lower(trim(answer_text)) = lower($3)
         ORDER BY submitted_at DESC
         LIMIT 1`,
        [tokenRow.id, questionId, cleanedAnswer]
      );
      if (
        dupCheck.rows.length > 0 &&
        (targetQ.status === 'resolved' || targetQ.status === 'needs_review') &&
        targetQ.answer === cleanedAnswer
      ) {
        return {
          duplicate: true,
          question: {
            id: targetQ.id,
            priority: targetQ.priority,
            dimension: targetQ.dimension,
            text: targetQ.text,
            answer: targetQ.answer,
            status: targetQ.status,
          },
          analysisStatus: dupCheck.rows[0].analysis_status || 'applied',
        };
      }

      // Assess if clarification is too vague/insufficient — do NOT falsely mark CONFIRMED/resolved
      const lowSignal =
        cleanedAnswer.length < 4 ||
        /^(ok|okay|yes|yeah|yep|no|nope|tbd|later|idk|n\/a|na|maybe|sure|fine|not sure|will share|ask later|check later|dont know|don't know)$/i.test(
          cleanedAnswer
        );

      let resolvedResult = null;
      let analysisStatus = lowSignal ? 'needs_review' : 'applied';
      let analysisError = lowSignal
        ? 'Client reply is too brief or ambiguous for automatic scope confirmation and requires manual review.'
        : '';

      if (!lowSignal) {
        try {
          resolvedResult = await pythonClient.resolveQuestion({
            brief: fullBrief,
            questionId,
            answer: cleanedAnswer,
            status: 'resolved',
          });
        } catch (pyErr) {
          analysisStatus = 'pending_ai';
          analysisError = String(pyErr?.message || 'Analysis engine unavailable');
        }
      }

      const persisted = await db.withTransaction(async (client) => {
        await client.query(
          `INSERT INTO client_question_answers
            (token_id, brief_id, question_id, answer_text, answer_source, analysis_status, analysis_error, idempotency_key)
           VALUES ($1, $2, $3, $4, 'client_portal', $5, $6, $7)`,
          [
            tokenRow.id,
            tokenRow.brief_id,
            questionId,
            cleanedAnswer,
            analysisStatus,
            analysisError.slice(0, 300),
            cleanIdempotency || null,
          ]
        );

        let updatedBrief = fullBrief;
        if (lowSignal) {
          const nowIso = new Date().toISOString();
          await client.query(
            `UPDATE brief_questions
             SET answer = $1, status = 'needs_review', resolved_at = NULL
             WHERE brief_id = $2 AND id = $3`,
            [cleanedAnswer, tokenRow.brief_id, questionId]
          );
          updatedBrief = {
            ...fullBrief,
            updatedAt: nowIso,
            questions: (fullBrief.questions || []).map((q) =>
              q.id === questionId
                ? { ...q, answer: cleanedAnswer, status: 'needs_review', resolvedAt: null }
                : q
            ),
          };
        } else if (resolvedResult?.updatedBrief) {
          await client.query(
            `UPDATE briefs
             SET clarity_score = $1, updated_at = NOW()
             WHERE id = $2`,
            [
              Math.max(0, Math.min(100, Math.round(resolvedResult.updatedBrief.clarityScore ?? fullBrief.clarityScore))),
              tokenRow.brief_id,
            ]
          );

          // Update affected questions, dimensions, and sections in PostgreSQL
          for (const d of resolvedResult.updatedBrief.dimensions || []) {
            await client.query(
              `UPDATE brief_dimensions
               SET status = $1, confidence = $2, extracted_value = $3, reasoning = $4
               WHERE brief_id = $5 AND id = $6`,
              [d.status, Math.round(d.confidence), d.extractedValue || '', d.reasoning || '', tokenRow.brief_id, d.id]
            );
          }

          for (const q of resolvedResult.updatedBrief.questions || []) {
            if (q.id === questionId) {
              await client.query(
                `UPDATE brief_questions
                 SET answer = $1, status = $2, resolved_at = $3
                 WHERE brief_id = $4 AND id = $5`,
                [
                  q.answer || cleanedAnswer,
                  q.status || 'resolved',
                  q.resolvedAt ? new Date(q.resolvedAt) : new Date(),
                  tokenRow.brief_id,
                  questionId,
                ]
              );
            }
          }

          await client.query('DELETE FROM brief_sections WHERE brief_id = $1', [tokenRow.brief_id]);
          const secs = resolvedResult.updatedBrief.briefSections || [];
          for (let i = 0; i < secs.length; i += 1) {
            const s = secs[i];
            await client.query(
              `INSERT INTO brief_sections (brief_id, id, sort_order, title, content)
               VALUES ($1, $2, $3, $4, $5)`,
              [tokenRow.brief_id, s.id, i, s.title, s.content || '']
            );
          }

          updatedBrief = resolvedResult.updatedBrief;
        } else {
          // Preserve submitted answer directly on the question even if AI resolution failed!
          const nowIso = new Date().toISOString();
          await client.query(
            `UPDATE brief_questions
             SET answer = $1, status = 'open', resolved_at = NULL
             WHERE brief_id = $2 AND id = $3`,
            [cleanedAnswer, tokenRow.brief_id, questionId]
          );
          updatedBrief = {
            ...fullBrief,
            updatedAt: nowIso,
            questions: (fullBrief.questions || []).map((q) =>
              q.id === questionId ? { ...q, answer: cleanedAnswer } : q
            ),
          };
        }

        const actorLabel = tokenRow.client_label
          ? `Client: ${tokenRow.client_label}`
          : `Client Portal (${tokenRow.token_hint}...)`;

        const ver = await recordVersionWithClient(client, {
          brief: updatedBrief,
          actorUserId: null,
          actorName: actorLabel,
          changeSource: 'client_portal',
          changeReason:
            analysisStatus === 'applied'
              ? `Client clarified "${targetQ.dimension || 'Question'}" via portal`
              : analysisStatus === 'needs_review'
              ? `Client reply needs manual review: "${targetQ.dimension || 'Question'}"`
              : `Client reply recorded (analysis pending): "${targetQ.dimension || 'Question'}"`,
          force: true,
        });

        await recordBriefAudit(client, {
          briefId: tokenRow.brief_id,
          versionNumber: ver.versionNumber,
          actorUserId: null,
          actorLabel,
          action: lowSignal
            ? 'client_portal.answer_needs_review'
            : 'client_portal.answer_submitted',
          source: 'client_portal',
          details: {
            questionId,
            dimension: targetQ.dimension,
            analysisStatus,
            scoreDelta: resolvedResult?.scoreDelta ?? 0,
            lowSignal,
          },
        });

        await versionRepo.addNotification(client, {
          userId: tokenRow.owner_user_id,
          briefId: tokenRow.brief_id,
          eventType: lowSignal ? 'clarification_insufficient' : 'client_answer',
          title: lowSignal
            ? 'Client reply may need follow-up'
            : 'Client submitted clarification',
          message: lowSignal
            ? `${actorLabel} replied "${cleanedAnswer}" to "${targetQ.dimension}" on "${fullBrief.title}" — may need further detail.`
            : `${actorLabel} clarified "${targetQ.dimension}" on "${fullBrief.title}" (${analysisStatus === 'applied' ? 'brief & score updated' : 'saved, analysis pending'}).`,
          metadata: {
            questionId,
            analysisStatus,
            versionNumber: ver.versionNumber,
          },
        });

        if (analysisStatus === 'applied' && !lowSignal) {
          await versionRepo.addNotification(client, {
            userId: tokenRow.owner_user_id,
            briefId: tokenRow.brief_id,
            eventType: 'question_resolved',
            title: 'Clarification question resolved',
            message: `"${targetQ.dimension || 'Requirement'}" resolved via Client Portal on "${fullBrief.title}".`,
            metadata: {
              questionId,
              scoreDelta: resolvedResult?.scoreDelta ?? 0,
              versionNumber: ver.versionNumber,
            },
          });
        }

        return {
          updatedBrief,
          versionNumber: ver.versionNumber,
          scoreDelta: resolvedResult?.scoreDelta ?? 0,
        };
      });

      const updatedQ = (persisted.updatedBrief.questions || []).find(
        (q) => q.id === questionId
      );

      return {
        duplicate: false,
        analysisStatus,
        analysisError: analysisError || null,
        versionNumber: persisted.versionNumber,
        question: updatedQ
          ? {
            id: updatedQ.id,
            priority: updatedQ.priority,
            dimension: updatedQ.dimension,
            text: updatedQ.text,
            whyItMatters: updatedQ.whyItMatters,
            answer: updatedQ.answer,
            status: updatedQ.status,
            resolvedAt: updatedQ.resolvedAt || null,
          }
          : null,
      };
    },
  };
}
