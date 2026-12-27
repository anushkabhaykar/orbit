import crypto from 'node:crypto';
import { recordBriefAudit, recordVersionWithClient } from './versionRepository.js';

export function createDocumentRepository(db, versionRepo) {
  function mapFileRow(r) {
    return {
      id: r.id,
      briefId: r.brief_id,
      filename: r.filename,
      sourceType: r.source_type,
      mimeType: r.mime_type,
      fileSize: Number(r.file_size || 0),
      pageCount: r.page_count !== null && r.page_count !== undefined ? Number(r.page_count) : null,
      extractionStatus: r.extraction_status,
      extractionError: r.extraction_error || '',
      extractedText: r.extracted_text || '',
      metadata: r.metadata || {},
      createdAt: new Date(r.created_at).toISOString(),
    };
  }

  function mapEvidenceRow(r) {
    return {
      id: r.id,
      briefId: r.brief_id,
      sourceFileId: r.source_file_id,
      dimensionName: r.dimension_name || '',
      requirementText: r.requirement_text || '',
      sourceQuote: r.source_quote || '',
      filename: r.filename || '',
      sourceType: r.source_type || 'text',
      pageNumber: r.page_number !== null && r.page_number !== undefined ? Number(r.page_number) : null,
      screenshotId: r.screenshot_id || null,
      lineReference: r.line_reference || null,
      boundingBox: r.bounding_box || null,
      confidence: Number(r.confidence || 0),
      duplicateOfId: r.duplicate_of_id || null,
      duplicateGroup: r.duplicate_group || null,
      similarityType: r.similarity_type || 'unique',
      extractedAt: new Date(r.extracted_at).toISOString(),
    };
  }

  function mapContradictionRow(r) {
    return {
      id: r.id,
      briefId: r.brief_id,
      dimensionName: r.dimension_name,
      conflictType: r.conflict_type,
      statementA: r.statement_a,
      sourceA: r.source_a || {},
      statementB: r.statement_b,
      sourceB: r.source_b || {},
      explanation: r.explanation,
      resolutionStatus: r.resolution_status,
      resolvedValue: r.resolved_value || '',
      resolutionNote: r.resolution_note || '',
      resolvedAt: r.resolved_at ? new Date(r.resolved_at).toISOString() : null,
      createdAt: new Date(r.created_at).toISOString(),
    };
  }

  return {
    async saveIngestionForBrief({
      userId,
      actorName,
      briefId,
      files = [],
      evidenceItems = [],
      contradictions = [],
      sourceAction = 'document.uploaded',
    }) {
      return db.withTransaction(async (client) => {
        const fileIdMap = new Map();

        for (const f of files) {
          const id = f.id || `src-${crypto.randomBytes(6).toString('hex')}`;
          fileIdMap.set(f.tempId || f.filename, id);
          await client.query(
            `INSERT INTO brief_source_files
              (id, brief_id, filename, source_type, mime_type, file_size, page_count,
               extraction_status, extraction_error, extracted_text, metadata)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb)`,
            [
              id,
              briefId,
              String(f.filename || 'untitled').slice(0, 260),
              f.sourceType || 'text',
              String(f.mimeType || '').slice(0, 120),
              Math.max(0, Number(f.fileSize || 0)),
              f.pageCount ?? null,
              f.extractionStatus || 'extracted',
              String(f.extractionError || '').slice(0, 500),
              String(f.extractedText || '').slice(0, 60000),
              JSON.stringify(f.metadata || {}),
            ]
          );
        }

        for (const ev of evidenceItems) {
          const evId = ev.id || `ev-${crypto.randomBytes(6).toString('hex')}`;
          const mappedFileId =
            ev.sourceFileId || fileIdMap.get(ev.sourceTempId || ev.filename) || null;
          await client.query(
            `INSERT INTO brief_source_evidence
              (id, brief_id, source_file_id, dimension_name, requirement_text, source_quote,
               filename, source_type, page_number, screenshot_id, line_reference, bounding_box,
               confidence, duplicate_of_id, duplicate_group, similarity_type)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13, $14, $15, $16)`,
            [
              evId,
              briefId,
              mappedFileId,
              String(ev.dimensionName || '').slice(0, 120),
              String(ev.requirementText || '').slice(0, 1000),
              String(ev.sourceQuote || '').slice(0, 500),
              String(ev.filename || '').slice(0, 260),
              String(ev.sourceType || 'text').slice(0, 40),
              ev.pageNumber ?? null,
              ev.screenshotId || null,
              ev.lineReference || null,
              ev.boundingBox ? JSON.stringify(ev.boundingBox) : null,
              Math.max(0, Math.min(100, Math.round(ev.confidence ?? 0))),
              ev.duplicateOfId || null,
              ev.duplicateGroup || null,
              ev.similarityType || 'unique',
            ]
          );
        }

        for (const c of contradictions) {
          const cId = c.id || `ctr-${crypto.randomBytes(6).toString('hex')}`;
          await client.query(
            `INSERT INTO brief_contradictions
              (id, brief_id, dimension_name, conflict_type, statement_a, source_a,
               statement_b, source_b, explanation, resolution_status)
             VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8::jsonb, $9, 'unresolved')`,
            [
              cId,
              briefId,
              String(c.dimensionName || 'General').slice(0, 120),
              String(c.conflictType || 'general').slice(0, 60),
              String(c.statementA || '').slice(0, 800),
              JSON.stringify(c.sourceA || {}),
              String(c.statementB || '').slice(0, 800),
              JSON.stringify(c.sourceB || {}),
              String(c.explanation || '').slice(0, 1000),
            ]
          );
        }

        await recordBriefAudit(client, {
          briefId,
          actorUserId: userId,
          actorLabel: actorName,
          action: sourceAction,
          source: 'document_ingestion',
          details: {
            fileCount: files.length,
            evidenceCount: evidenceItems.length,
            contradictionCount: contradictions.length,
          },
        });

        if (contradictions.length > 0 && versionRepo) {
          await versionRepo.addNotification(client, {
            userId,
            briefId,
            eventType: 'contradiction_detected',
            title: `${contradictions.length} scope contradiction(s) detected`,
            message: `Conflicting requirement statements were found across uploaded sources and require human review.`,
            metadata: { count: contradictions.length },
          });
        }
      });
    },

    async getSourcesForBrief(briefId) {
      const [filesRes, evRes, ctrRes] = await Promise.all([
        db.query(
          'SELECT * FROM brief_source_files WHERE brief_id = $1 ORDER BY created_at DESC',
          [briefId]
        ),
        db.query(
          'SELECT * FROM brief_source_evidence WHERE brief_id = $1 ORDER BY extracted_at ASC, id ASC',
          [briefId]
        ),
        db.query(
          'SELECT * FROM brief_contradictions WHERE brief_id = $1 ORDER BY created_at DESC, id ASC',
          [briefId]
        ),
      ]);

      return {
        files: filesRes.rows.map(mapFileRow),
        evidence: evRes.rows.map(mapEvidenceRow),
        contradictions: ctrRes.rows.map(mapContradictionRow),
      };
    },

    async resolveContradiction({
      userId,
      actorName,
      briefRepo,
      briefId,
      contradictionId,
      resolutionStatus,
      customClarification = '',
      resolutionNote = '',
    }) {
      return db.withTransaction(async (client) => {
        const existingRes = await client.query(
          'SELECT * FROM brief_contradictions WHERE id = $1 AND brief_id = $2 FOR UPDATE',
          [contradictionId, briefId]
        );
        if (existingRes.rows.length === 0) return null;
        const ctr = existingRes.rows[0];

        let resolvedValue = '';
        if (resolutionStatus === 'accepted_first') {
          resolvedValue = ctr.statement_a;
        } else if (resolutionStatus === 'accepted_second') {
          resolvedValue = ctr.statement_b;
        } else if (resolutionStatus === 'custom_clarification') {
          resolvedValue = String(customClarification || '').trim();
        }

        const isResolved = resolutionStatus !== 'unresolved';
        const updatedRes = await client.query(
          `UPDATE brief_contradictions
           SET resolution_status = $1,
               resolved_value = $2,
               resolution_note = $3,
               resolved_by_user_id = $4,
               resolved_at = $5
           WHERE id = $6 AND brief_id = $7
           RETURNING *`,
          [
            resolutionStatus,
            resolvedValue.slice(0, 800),
            String(resolutionNote || '').trim().slice(0, 800),
            isResolved ? userId : null,
            isResolved ? new Date() : null,
            contradictionId,
            briefId,
          ]
        );

        // If resolved and matching a dimension on the brief, update dimension cleanly & record snapshot
        let updatedBrief = await briefRepo.getBriefByIdForUser(userId, briefId);
        if (updatedBrief && isResolved && resolvedValue) {
          const targetDim = (updatedBrief.dimensions || []).find(
            (d) => d.name.toLowerCase() === String(ctr.dimension_name || '').toLowerCase()
          );
          if (targetDim) {
            await client.query(
              `UPDATE brief_dimensions
               SET status = 'confirmed',
                   confidence = GREATEST(confidence, 92),
                   extracted_value = $1,
                   quote = $2,
                   reasoning = $3
               WHERE brief_id = $4 AND id = $5`,
              [
                resolvedValue.slice(0, 500),
                resolvedValue.slice(0, 240),
                `Contradiction resolved (${resolutionStatus}) by ${actorName}.`,
                briefId,
                targetDim.id,
              ]
            );
            updatedBrief = await briefRepo.getBriefByIdForUser(userId, briefId);
          }

          await recordVersionWithClient(client, {
            brief: updatedBrief,
            actorUserId: userId,
            actorName,
            changeSource: 'contradiction_resolved',
            changeReason: `Resolved conflict on ${ctr.dimension_name}: ${resolutionStatus}`,
          });
        }

        await recordBriefAudit(client, {
          briefId,
          actorUserId: userId,
          actorLabel: actorName,
          action: 'contradiction.resolved',
          source: 'workspace',
          details: {
            contradictionId,
            dimensionName: ctr.dimension_name,
            resolutionStatus,
            resolvedValue: resolvedValue.slice(0, 180),
          },
        });

        return {
          contradiction: mapContradictionRow(updatedRes.rows[0]),
          brief: updatedBrief,
        };
      });
    },
  };
}
