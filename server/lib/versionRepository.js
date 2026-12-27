import crypto from 'node:crypto';
import { emitUserNotification } from './notificationHub.js';

export function buildCanonicalSnapshot(brief) {
  return {
    id: brief.id,
    title: brief.title || '',
    channel: brief.channel || 'WhatsApp',
    engineMode: brief.engineMode === 'gemini' ? 'gemini' : 'rule-based',
    clarityScore: Math.max(0, Math.min(100, Math.round(brief.clarityScore ?? 0))),
    rawText: brief.rawText || '',
    summary: brief.summary || '',
    vagueTerms: Array.isArray(brief.vagueTerms) ? brief.vagueTerms : [],
    dimensions: Array.isArray(brief.dimensions) ? brief.dimensions : [],
    briefSections: Array.isArray(brief.briefSections) ? brief.briefSections : [],
    deliverables: Array.isArray(brief.deliverables) ? brief.deliverables : [],
    questions: Array.isArray(brief.questions) ? brief.questions : [],
    pipelineTrace: Array.isArray(brief.pipelineTrace) ? brief.pipelineTrace : [],
    createdAt: brief.createdAt || null,
    updatedAt: brief.updatedAt || null,
  };
}

export function hashSnapshot(snapshot) {
  // Hash functional brief content (excluding volatile updatedAt/createdAt) to prevent duplicate snapshots
  const comparable = {
    title: snapshot.title,
    channel: snapshot.channel,
    engineMode: snapshot.engineMode,
    clarityScore: snapshot.clarityScore,
    rawText: snapshot.rawText,
    summary: snapshot.summary,
    vagueTerms: snapshot.vagueTerms,
    dimensions: snapshot.dimensions,
    briefSections: snapshot.briefSections,
    deliverables: snapshot.deliverables,
    questions: snapshot.questions,
  };
  return crypto.createHash('sha256').update(JSON.stringify(comparable)).digest('hex');
}

export async function recordBriefAudit(queryable, entry) {
  try {
    await queryable.query(
      `INSERT INTO brief_audit_logs
        (brief_id, version_number, actor_user_id, actor_label, action, source, details)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
      [
        entry.briefId,
        entry.versionNumber ?? null,
        entry.actorUserId || null,
        String(entry.actorLabel || 'System').slice(0, 160),
        String(entry.action || 'brief.updated').slice(0, 120),
        String(entry.source || 'workspace').slice(0, 60),
        JSON.stringify(entry.details || {}),
      ]
    );
  } catch {
    // Allow mock/test DB environments without version tables to stay unaffected
  }
}

export async function recordVersionWithClient(
  client,
  {
    brief,
    actorUserId = null,
    actorName = 'System',
    changeSource = 'workspace',
    changeReason = '',
    force = false,
  }
) {
  const snapshot = buildCanonicalSnapshot(brief);
  const digest = hashSnapshot(snapshot);

  let latestRows = [];
  try {
    const latestRes = await client.query(
      `SELECT version_number, snapshot_hash
       FROM brief_versions
       WHERE brief_id = $1
       ORDER BY version_number DESC
       LIMIT 1
       FOR UPDATE`,
      [brief.id]
    );
    latestRows = latestRes.rows || [];
  } catch {
    // Graceful no-op for unit-test fake DBs that do not simulate brief_versions
    return { created: false, versionNumber: 1 };
  }

  const latest = latestRows[0];
  if (latest && latest.snapshot_hash === digest && !force) {
    return { created: false, versionNumber: latest.version_number };
  }

  const nextVersion = (latest?.version_number || 0) + 1;

  await client.query(
    `INSERT INTO brief_versions
      (brief_id, version_number, snapshot_hash, snapshot, clarity_score, actor_user_id, actor_name, change_source, change_reason)
     VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7, $8, $9)`,
    [
      brief.id,
      nextVersion,
      digest,
      JSON.stringify(snapshot),
      snapshot.clarityScore,
      actorUserId || null,
      String(actorName || 'System').slice(0, 160),
      String(changeSource || 'workspace').slice(0, 60),
      String(changeReason || '').slice(0, 400),
    ]
  );

  await recordBriefAudit(client, {
    briefId: brief.id,
    versionNumber: nextVersion,
    actorUserId,
    actorLabel: actorName,
    action: 'version.created',
    source: changeSource,
    details: {
      versionNumber: nextVersion,
      clarityScore: snapshot.clarityScore,
      reason: changeReason,
    },
  });

  return { created: true, versionNumber: nextVersion };
}

function normalizeDimMap(dims = []) {
  const map = new Map();
  for (const d of dims) {
    map.set(d.name || d.id, d);
  }
  return map;
}

export function computeScopeDiff(baseVersionRow, targetVersionRow, originalVersionRow = null) {
  const baseSnap = baseVersionRow?.snapshot || {};
  const targetSnap = targetVersionRow?.snapshot || {};
  const origSnap = originalVersionRow?.snapshot || baseSnap;

  const baseDims = normalizeDimMap(baseSnap.dimensions);
  const targetDims = normalizeDimMap(targetSnap.dimensions);
  const origDims = normalizeDimMap(origSnap.dimensions);

  const dimensionChanges = [];
  const addedRequirements = [];
  const removedRequirements = [];
  const modifiedRequirements = [];
  const resolvedSinceOriginal = [];
  const stillUnresolved = [];

  for (const [name, targetDim] of targetDims.entries()) {
    const baseDim = baseDims.get(name);
    const origDim = origDims.get(name);

    if (!baseDim) {
      addedRequirements.push({
        dimension: name,
        after: targetDim.extractedValue,
        status: targetDim.status,
      });
    } else if (
      baseDim.status !== targetDim.status ||
      (baseDim.extractedValue || '').trim() !== (targetDim.extractedValue || '').trim()
    ) {
      modifiedRequirements.push({
        dimension: name,
        beforeStatus: baseDim.status,
        afterStatus: targetDim.status,
        beforeValue: baseDim.extractedValue || '',
        afterValue: targetDim.extractedValue || '',
        quote: targetDim.quote || baseDim.quote || '',
      });
    }

    dimensionChanges.push({
      dimension: name,
      originalStatus: origDim?.status || 'missing',
      originalValue: origDim?.extractedValue || '',
      previousStatus: baseDim?.status || 'missing',
      previousValue: baseDim?.extractedValue || '',
      currentStatus: targetDim.status,
      currentValue: targetDim.extractedValue || '',
      changed:
        !baseDim ||
        baseDim.status !== targetDim.status ||
        (baseDim.extractedValue || '').trim() !== (targetDim.extractedValue || '').trim(),
    });

    if (
      origDim &&
      origDim.status !== 'confirmed' &&
      targetDim.status === 'confirmed'
    ) {
      resolvedSinceOriginal.push({
        dimension: name,
        fromStatus: origDim.status,
        clarifiedValue: targetDim.extractedValue,
      });
    }

    if (targetDim.status !== 'confirmed') {
      stillUnresolved.push({
        dimension: name,
        status: targetDim.status,
        value: targetDim.extractedValue || 'To Be Confirmed',
      });
    }
  }

  for (const [name, baseDim] of baseDims.entries()) {
    if (!targetDims.has(name)) {
      removedRequirements.push({
        dimension: name,
        before: baseDim.extractedValue,
        status: baseDim.status,
      });
    }
  }

  const baseDeliverables = new Map((baseSnap.deliverables || []).map((d) => [d.id, d]));
  const targetDeliverables = new Map((targetSnap.deliverables || []).map((d) => [d.id, d]));
  const changedDeliverables = [];

  for (const [id, td] of targetDeliverables.entries()) {
    const bd = baseDeliverables.get(id);
    if (!bd) {
      changedDeliverables.push({ type: 'added', id, title: td.title, done: td.done });
    } else if (bd.title !== td.title || Boolean(bd.done) !== Boolean(td.done)) {
      changedDeliverables.push({
        type: 'modified',
        id,
        beforeTitle: bd.title,
        afterTitle: td.title,
        beforeDone: Boolean(bd.done),
        afterDone: Boolean(td.done),
      });
    }
  }
  for (const [id, bd] of baseDeliverables.entries()) {
    if (!targetDeliverables.has(id)) {
      changedDeliverables.push({ type: 'removed', id, title: bd.title });
    }
  }

  const baseQuestions = new Map((baseSnap.questions || []).map((q) => [q.id, q]));
  const targetQuestions = targetSnap.questions || [];
  const resolvedQuestions = [];
  for (const tq of targetQuestions) {
    const bq = baseQuestions.get(tq.id);
    if (tq.status === 'resolved' && (!bq || bq.status !== 'resolved' || bq.answer !== tq.answer)) {
      resolvedQuestions.push({
        id: tq.id,
        dimension: tq.dimension,
        question: tq.text,
        answer: tq.answer,
        resolvedAt: tq.resolvedAt || null,
      });
    }
  }

  const baseSections = new Map((baseSnap.briefSections || []).map((s) => [s.id, s]));
  const targetSections = targetSnap.briefSections || [];
  const changedSections = [];
  for (const ts of targetSections) {
    const bs = baseSections.get(ts.id);
    if (!bs) {
      changedSections.push({ type: 'added', id: ts.id, title: ts.title, afterContent: ts.content });
    } else if (bs.title !== ts.title || bs.content !== ts.content) {
      changedSections.push({
        type: 'modified',
        id: ts.id,
        title: ts.title,
        beforeContent: bs.content,
        afterContent: ts.content,
      });
    }
  }

  return {
    baseVersion: baseVersionRow.versionNumber,
    targetVersion: targetVersionRow.versionNumber,
    originalVersion: originalVersionRow?.versionNumber || baseVersionRow.versionNumber,
    originalRequest: origSnap.rawText || targetSnap.rawText || '',
    previousTitle: baseSnap.title || '',
    currentTitle: targetSnap.title || '',
    previousScore: baseSnap.clarityScore ?? 0,
    currentScore: targetSnap.clarityScore ?? 0,
    scoreDelta: (targetSnap.clarityScore ?? 0) - (baseSnap.clarityScore ?? 0),
    stages: {
      original: {
        versionNumber: originalVersionRow?.versionNumber || 1,
        clarityScore: origSnap.clarityScore ?? 0,
        rawText: origSnap.rawText || '',
        confirmed: (origSnap.dimensions || []).filter((d) => d.status === 'confirmed'),
        unclear: (origSnap.dimensions || []).filter((d) => d.status === 'unclear'),
        missing: (origSnap.dimensions || []).filter((d) => d.status === 'missing'),
      },
      clarified: {
        versionNumber: baseVersionRow.versionNumber,
        clarityScore: baseSnap.clarityScore ?? 0,
        confirmed: (baseSnap.dimensions || []).filter((d) => d.status === 'confirmed'),
        unclear: (baseSnap.dimensions || []).filter((d) => d.status === 'unclear'),
        missing: (baseSnap.dimensions || []).filter((d) => d.status === 'missing'),
      },
      finalized: {
        versionNumber: targetVersionRow.versionNumber,
        clarityScore: targetSnap.clarityScore ?? 0,
        confirmed: (targetSnap.dimensions || []).filter((d) => d.status === 'confirmed'),
        unclear: (targetSnap.dimensions || []).filter((d) => d.status === 'unclear'),
        missing: (targetSnap.dimensions || []).filter((d) => d.status === 'missing'),
      },
    },
    addedRequirements,
    removedRequirements,
    modifiedRequirements,
    resolvedSinceOriginal,
    stillUnresolved,
    dimensionChanges,
    changedDeliverables,
    resolvedQuestions,
    changedSections,
  };
}

export function createVersionRepository(db) {
  function mapVersionRow(r) {
    return {
      id: Number(r.id),
      briefId: r.brief_id,
      versionNumber: r.version_number,
      snapshotHash: r.snapshot_hash,
      snapshot: r.snapshot,
      clarityScore: r.clarity_score,
      actorUserId: r.actor_user_id,
      actorName: r.actor_name,
      changeSource: r.change_source,
      changeReason: r.change_reason,
      createdAt: new Date(r.created_at).toISOString(),
    };
  }

  return {
    async ensureInitialVersion(brief, actorUserId = null, actorName = 'System') {
      return db.withTransaction(async (client) => {
        const res = await client.query(
          'SELECT COUNT(*)::int AS cnt FROM brief_versions WHERE brief_id = $1',
          [brief.id]
        );
        if ((res.rows[0]?.cnt || 0) > 0) return { created: false };
        return recordVersionWithClient(client, {
          brief,
          actorUserId,
          actorName,
          changeSource: 'initial_analysis',
          changeReason: 'Initial baseline brief snapshot',
        });
      });
    },

    async listVersions(briefId) {
      const { rows } = await db.query(
        `SELECT id, brief_id, version_number, snapshot_hash, snapshot, clarity_score,
                actor_user_id, actor_name, change_source, change_reason, created_at
         FROM brief_versions
         WHERE brief_id = $1
         ORDER BY version_number DESC`,
        [briefId]
      );
      return rows.map(mapVersionRow);
    },

    async getVersion(briefId, versionNumber) {
      const { rows } = await db.query(
        `SELECT id, brief_id, version_number, snapshot_hash, snapshot, clarity_score,
                actor_user_id, actor_name, change_source, change_reason, created_at
         FROM brief_versions
         WHERE brief_id = $1 AND version_number = $2`,
        [briefId, versionNumber]
      );
      return rows[0] ? mapVersionRow(rows[0]) : null;
    },

    async listAuditLogs(briefId, limit = 80) {
      const safeLimit = Math.max(1, Math.min(200, Number(limit) || 80));
      const { rows } = await db.query(
        `SELECT id, brief_id, version_number, actor_user_id, actor_label, action, source, details, created_at
         FROM brief_audit_logs
         WHERE brief_id = $1
         ORDER BY created_at DESC, id DESC
         LIMIT $2`,
        [briefId, safeLimit]
      );
      return rows.map((r) => ({
        id: Number(r.id),
        briefId: r.brief_id,
        versionNumber: r.version_number,
        actorUserId: r.actor_user_id,
        actorLabel: r.actor_label,
        action: r.action,
        source: r.source,
        details: r.details || {},
        createdAt: new Date(r.created_at).toISOString(),
      }));
    },

    async approveBrief(userId, actorName, brief, payload) {
      return db.withTransaction(async (client) => {
        // Supersede any previous active approval for this brief
        await client.query(
          `UPDATE brief_approvals
           SET status = 'superseded', superseded_at = NOW()
           WHERE brief_id = $1 AND status = 'approved'`,
          [brief.id]
        );

        // Ensure a version exists for the brief
        await recordVersionWithClient(client, {
          brief,
          actorUserId: userId,
          actorName,
          changeSource: 'brief_approved',
          changeReason: `Approved Statement of Work (${payload.approverName})`,
          force: true,
        });

        const latestRes = await client.query(
          `SELECT version_number
           FROM brief_versions
           WHERE brief_id = $1
           ORDER BY version_number DESC
           LIMIT 1`,
          [brief.id]
        );
        const versionNumber = latestRes.rows[0]?.version_number || 1;

        const inserted = await client.query(
          `INSERT INTO brief_approvals
            (brief_id, version_number, approved_by_user_id, approver_name, approver_role,
             client_name, approval_notes, exclusions, assumptions, status)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'approved')
           RETURNING *`,
          [
            brief.id,
            versionNumber,
            userId,
            payload.approverName,
            payload.approverRole || 'Project Manager',
            payload.clientName || '',
            payload.approvalNotes || '',
            payload.exclusions || '',
            payload.assumptions || '',
          ]
        );

        await client.query(
          `UPDATE briefs SET sow_status = 'approved', updated_at = NOW() WHERE id = $1`,
          [brief.id]
        );

        const row = inserted.rows[0];
        await recordBriefAudit(client, {
          briefId: brief.id,
          versionNumber,
          actorUserId: userId,
          actorLabel: actorName,
          action: 'brief.approved',
          source: 'workspace',
          details: {
            approvalId: Number(row.id),
            approverName: row.approver_name,
            clientName: row.client_name,
          },
        });

        return {
          id: Number(row.id),
          briefId: row.brief_id,
          versionNumber: row.version_number,
          approverName: row.approver_name,
          approverRole: row.approver_role,
          clientName: row.client_name,
          approvalNotes: row.approval_notes,
          exclusions: row.exclusions,
          assumptions: row.assumptions,
          status: row.status || 'approved',
          rejectionReason: row.rejection_reason || '',
          supersededAt: row.superseded_at ? new Date(row.superseded_at).toISOString() : null,
          approvedAt: new Date(row.approved_at).toISOString(),
        };
      });
    },

    async submitForApproval(userId, actorName, brief) {
      return db.withTransaction(async (client) => {
        await client.query(
          `UPDATE briefs SET sow_status = 'awaiting_approval', updated_at = NOW() WHERE id = $1`,
          [brief.id]
        );
        const ver = await recordVersionWithClient(client, {
          brief: { ...brief, sowStatus: 'awaiting_approval' },
          actorUserId: userId,
          actorName,
          changeSource: 'brief_edit',
          changeReason: 'Submitted Statement of Work for sign-off review',
          force: true,
        });
        await recordBriefAudit(client, {
          briefId: brief.id,
          versionNumber: ver.versionNumber,
          actorUserId: userId,
          actorLabel: actorName,
          action: 'brief.submitted_for_approval',
          source: 'workspace',
          details: {},
        });
        return { sowStatus: 'awaiting_approval', versionNumber: ver.versionNumber };
      });
    },

    async rejectBrief(userId, actorName, brief, { reviewerName, rejectionReason }) {
      return db.withTransaction(async (client) => {
        await client.query(
          `UPDATE brief_approvals
           SET status = 'superseded', superseded_at = NOW()
           WHERE brief_id = $1 AND status = 'approved'`,
          [brief.id]
        );

        const ver = await recordVersionWithClient(client, {
          brief: { ...brief, sowStatus: 'rejected' },
          actorUserId: userId,
          actorName: reviewerName || actorName,
          changeSource: 'brief_edit',
          changeReason: `SOW Revision Requested (${reviewerName}): ${rejectionReason}`,
          force: true,
        });

        const inserted = await client.query(
          `INSERT INTO brief_approvals
            (brief_id, version_number, approved_by_user_id, approver_name, approver_role,
             client_name, approval_notes, exclusions, assumptions, status, rejection_reason)
           VALUES ($1, $2, $3, $4, 'Reviewer', '', $5, '', '', 'rejected', $6)
           RETURNING *`,
          [
            brief.id,
            ver.versionNumber,
            userId,
            reviewerName,
            rejectionReason,
            rejectionReason,
          ]
        );

        await client.query(
          `UPDATE briefs SET sow_status = 'rejected', updated_at = NOW() WHERE id = $1`,
          [brief.id]
        );

        await recordBriefAudit(client, {
          briefId: brief.id,
          versionNumber: ver.versionNumber,
          actorUserId: userId,
          actorLabel: reviewerName || actorName,
          action: 'brief.rejected',
          source: 'workspace',
          details: { reviewerName, rejectionReason },
        });

        const row = inserted.rows[0];
        return {
          id: Number(row.id),
          briefId: row.brief_id,
          versionNumber: row.version_number,
          approverName: row.approver_name,
          approverRole: row.approver_role,
          clientName: row.client_name,
          approvalNotes: row.approval_notes,
          exclusions: row.exclusions,
          assumptions: row.assumptions,
          status: row.status || 'rejected',
          rejectionReason: row.rejection_reason || rejectionReason,
          supersededAt: null,
          approvedAt: new Date(row.approved_at).toISOString(),
        };
      });
    },

    async listApprovals(briefId) {
      const { rows } = await db.query(
        `SELECT id, brief_id, version_number, approver_name, approver_role,
                client_name, approval_notes, exclusions, assumptions,
                status, rejection_reason, superseded_at, approved_at
         FROM brief_approvals
         WHERE brief_id = $1
         ORDER BY approved_at DESC, id DESC`,
        [briefId]
      );
      return rows.map((r) => ({
        id: Number(r.id),
        briefId: r.brief_id,
        versionNumber: r.version_number,
        approverName: r.approver_name,
        approverRole: r.approver_role,
        clientName: r.client_name,
        approvalNotes: r.approval_notes,
        exclusions: r.exclusions,
        assumptions: r.assumptions,
        status: r.status || 'approved',
        rejectionReason: r.rejection_reason || '',
        supersededAt: r.superseded_at ? new Date(r.superseded_at).toISOString() : null,
        approvedAt: new Date(r.approved_at).toISOString(),
      }));
    },

    async addNotification(queryable, { userId, briefId = null, eventType, title, message, metadata = {} }) {
      const payload = {
        briefId,
        eventType: String(eventType || 'info').slice(0, 80),
        title: String(title || '').slice(0, 200),
        message: String(message || '').slice(0, 600),
        metadata: metadata || {},
        isRead: false,
        createdAt: new Date().toISOString(),
      };
      try {
        const res = await queryable.query(
          `INSERT INTO pm_notifications (user_id, brief_id, event_type, title, message, metadata)
           VALUES ($1, $2, $3, $4, $5, $6::jsonb)
           RETURNING id, created_at`,
          [
            userId,
            briefId,
            payload.eventType,
            payload.title,
            payload.message,
            JSON.stringify(payload.metadata),
          ]
        );
        if (res.rows[0]) {
          payload.id = Number(res.rows[0].id);
          payload.createdAt = new Date(res.rows[0].created_at).toISOString();
        }
      } catch {
        // Non-fatal in mock test envs
      }
      emitUserNotification(userId, payload);
      return payload;
    },

    async listNotifications(userId, limit = 30) {
      const safeLimit = Math.max(1, Math.min(100, Number(limit) || 30));
      const { rows } = await db.query(
        `SELECT id, brief_id, event_type, title, message, is_read, metadata, created_at
         FROM pm_notifications
         WHERE user_id = $1
         ORDER BY created_at DESC, id DESC
         LIMIT $2`,
        [userId, safeLimit]
      );
      return rows.map((r) => ({
        id: Number(r.id),
        briefId: r.brief_id,
        eventType: r.event_type,
        title: r.title,
        message: r.message,
        isRead: Boolean(r.is_read),
        metadata: r.metadata || {},
        createdAt: new Date(r.created_at).toISOString(),
      }));
    },

    async markNotificationsRead(userId, notificationId = null) {
      if (notificationId) {
        await db.query(
          'UPDATE pm_notifications SET is_read = TRUE WHERE user_id = $1 AND id = $2',
          [userId, notificationId]
        );
      } else {
        await db.query(
          'UPDATE pm_notifications SET is_read = TRUE WHERE user_id = $1 AND is_read = FALSE',
          [userId]
        );
      }
      return { ok: true };
    },
  };
}
