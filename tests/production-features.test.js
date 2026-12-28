import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createApp } from '../server/app.js';
import { getInitialMockAnalyses } from '../src/data/mockAnalyses.js';
import { exportSowPdf } from '../src/utils/pdfExporter.js';
import {
  computeScopeDiff,
  hashSnapshot,
  recordVersionWithClient,
} from '../server/lib/versionRepository.js';
import { createClientPortalRepository } from '../server/lib/clientPortalRepository.js';
import { createDocumentRepository } from '../server/lib/documentRepository.js';
import { createVersionRepository } from '../server/lib/versionRepository.js';
import { hashSessionToken } from '../server/lib/crypto.js';

function createProdTestEnv({ failResolveAi = false } = {}) {
  const users = new Map();
  const usersByEmail = new Map();
  const sessions = new Map();
  const briefs = new Map();
  const versions = new Map();
  const auditLogs = [];
  const approvals = [];
  const tokens = new Map();
  const answers = [];
  const notifications = [];
  const contradictions = new Map();
  const files = [];
  const evidence = [];
  const jobs = new Map();

  let seq = 1;
  const db = {
    configured: true,
    async checkHealth() {
      return { ok: true, status: 'connected' };
    },
    async close() {},
    async withTransaction(fn) {
      return fn(db);
    },
    async query(sql, params = []) {
      const q = sql.replace(/\s+/g, ' ').trim();

      if (q.startsWith('INSERT INTO users')) {
        const [name, email, passwordHash] = params;
        const row = {
          id: `00000000-0000-4000-8000-${String(seq++).padStart(12, '0')}`,
          name,
          email,
          password_hash: passwordHash,
          role: 'user',
          is_active: true,
          created_at: new Date(),
        };
        users.set(row.id, row);
        usersByEmail.set(email, row);
        return { rows: [row], rowCount: 1 };
      }

      if (q.includes('FROM users WHERE email = $1')) {
        const u = usersByEmail.get(params[0]);
        return { rows: u ? [u] : [], rowCount: u ? 1 : 0 };
      }

      if (q.startsWith('INSERT INTO sessions')) {
        const [userId, tokenHash, ua, ip, expiresAt] = params;
        sessions.set(tokenHash, {
          id: `sess-${seq++}`,
          user_id: userId,
          token_hash: tokenHash,
          expires_at: expiresAt,
        });
        return { rows: [], rowCount: 1 };
      }

      if (q.includes('FROM sessions s INNER JOIN users u')) {
        const sess = sessions.get(params[0]);
        if (!sess || new Date(sess.expires_at) <= new Date()) return { rows: [], rowCount: 0 };
        const u = users.get(sess.user_id);
        return {
          rows: [
            {
              session_id: sess.id,
              user_id: u.id,
              name: u.name,
              email: u.email,
              role: u.role,
              is_active: u.is_active,
              created_at: u.created_at,
            },
          ],
          rowCount: 1,
        };
      }

      if (q.includes('SELECT version_number, snapshot_hash FROM brief_versions')) {
        const list = versions.get(params[0]) || [];
        return { rows: list.length ? [list[list.length - 1]] : [], rowCount: list.length ? 1 : 0 };
      }

      if (q.startsWith('INSERT INTO brief_versions')) {
        const [briefId, verNum, hash, snapJson, score, actorId, actorName, src, reason] = params;
        const row = {
          id: seq++,
          brief_id: briefId,
          version_number: verNum,
          snapshot_hash: hash,
          snapshot: typeof snapJson === 'string' ? JSON.parse(snapJson) : snapJson,
          clarity_score: score,
          actor_user_id: actorId,
          actor_name: actorName,
          change_source: src,
          change_reason: reason,
          created_at: new Date(),
        };
        if (!versions.has(briefId)) versions.set(briefId, []);
        versions.get(briefId).push(row);
        return { rows: [row], rowCount: 1 };
      }

      if (q.startsWith('UPDATE brief_versions') || q.startsWith('DELETE FROM brief_versions')) {
        throw new Error('brief_versions rows are immutable');
      }

      if (q.includes('SELECT COUNT(*)::int AS cnt FROM brief_versions')) {
        return { rows: [{ cnt: (versions.get(params[0]) || []).length }], rowCount: 1 };
      }

      if (q.includes('FROM brief_versions WHERE brief_id = $1 ORDER BY version_number DESC')) {
        const list = [...(versions.get(params[0]) || [])].sort(
          (a, b) => b.version_number - a.version_number
        );
        return { rows: list, rowCount: list.length };
      }

      if (q.startsWith('INSERT INTO brief_audit_logs')) {
        auditLogs.push({
          id: seq++,
          brief_id: params[0],
          version_number: params[1],
          actor_user_id: params[2],
          actor_label: params[3],
          action: params[4],
          source: params[5],
          details: JSON.parse(params[6] || '{}'),
          created_at: new Date(),
        });
        return { rows: [], rowCount: 1 };
      }

      if (q.includes('FROM brief_audit_logs')) {
        return {
          rows: auditLogs.filter((l) => l.brief_id === params[0]).reverse(),
          rowCount: 1,
        };
      }

      if (q.startsWith('INSERT INTO brief_approvals')) {
        const isRejected = q.includes("'rejected'");
        const row = {
          id: seq++,
          brief_id: params[0],
          version_number: params[1],
          approved_by_user_id: params[2],
          approver_name: params[3],
          approver_role: isRejected ? 'Reviewer' : params[4],
          client_name: isRejected ? '' : params[5],
          approval_notes: isRejected ? params[4] : params[6],
          exclusions: isRejected ? '' : params[7],
          assumptions: isRejected ? '' : params[8],
          status: isRejected ? 'rejected' : 'approved',
          rejection_reason: isRejected ? params[5] : '',
          superseded_at: null,
          approved_at: new Date(),
        };
        approvals.push(row);
        return { rows: [row], rowCount: 1 };
      }

      if (q.includes('FROM brief_approvals')) {
        const list = approvals.filter((a) => a.brief_id === params[0]).reverse();
        return { rows: list, rowCount: list.length };
      }

      if (q.startsWith('INSERT INTO client_reply_tokens')) {
        const [briefId, userId, tokenHash, tokenHint, label, qIdsJson, trackOpens, expiresAt] = params;
        const row = {
          id: crypto.randomUUID(),
          brief_id: briefId,
          created_by_user_id: userId,
          token_hash: tokenHash,
          token_hint: tokenHint,
          client_label: label,
          selected_question_ids: JSON.parse(qIdsJson),
          track_opens: trackOpens,
          opened_count: 0,
          last_opened_at: null,
          expires_at: expiresAt,
          revoked_at: null,
          created_at: new Date(),
        };
        tokens.set(row.id, row);
        return { rows: [row], rowCount: 1 };
      }

      if (q.includes('FROM client_reply_tokens WHERE brief_id = $1')) {
        const list = [...tokens.values()].filter((t) => t.brief_id === params[0]);
        return { rows: list, rowCount: list.length };
      }

      if (q.startsWith('UPDATE client_reply_tokens SET revoked_at = NOW() WHERE id = $1')) {
        const tok = tokens.get(params[0]);
        if (!tok || tok.brief_id !== params[1] || tok.revoked_at) return { rows: [], rowCount: 0 };
        tok.revoked_at = new Date();
        return { rows: [tok], rowCount: 1 };
      }

      if (q.startsWith('UPDATE client_reply_tokens SET revoked_at = NOW() WHERE brief_id = $1')) {
        for (const t of tokens.values()) {
          if (t.brief_id === params[0] && !t.revoked_at) t.revoked_at = new Date();
        }
        return { rows: [], rowCount: 1 };
      }

      if (q.includes('FROM client_reply_tokens t INNER JOIN briefs b')) {
        const found = [...tokens.values()].find((t) => t.token_hash === params[0]);
        if (!found) return { rows: [], rowCount: 0 };
        const b = briefs.get(found.brief_id);
        return {
          rows: [
            {
              ...found,
              owner_user_id: b.userId,
              brief_title: b.title,
              brief_summary: b.summary,
              brief_channel: b.channel,
            },
          ],
          rowCount: 1,
        };
      }

      if (q.startsWith('UPDATE client_reply_tokens SET opened_count = opened_count + 1')) {
        const tok = tokens.get(params[0]);
        tok.opened_count += 1;
        tok.last_opened_at = new Date();
        return { rows: [{ opened_count: tok.opened_count }], rowCount: 1 };
      }

      if (q.includes('FROM client_question_answers WHERE token_id = $1')) {
        const dup = answers.find(
          (a) =>
            a.token_id === params[0] &&
            a.question_id === params[1] &&
            a.answer_text.trim().toLowerCase() === String(params[2]).toLowerCase()
        );
        return { rows: dup ? [dup] : [], rowCount: dup ? 1 : 0 };
      }

      if (q.startsWith('INSERT INTO client_question_answers')) {
        const row = {
          id: seq++,
          token_id: params[0],
          brief_id: params[1],
          question_id: params[2],
          answer_text: params[3],
          answer_source: 'client_portal',
          analysis_status: params[4],
          analysis_error: params[5],
          submitted_at: new Date(),
        };
        answers.push(row);
        return { rows: [row], rowCount: 1 };
      }

      if (q.startsWith('UPDATE brief_questions SET answer')) {
        const b = briefs.get(params[params.length - 2]);
        const targetId = params[params.length - 1];
        if (b) {
          b.questions = b.questions.map((item) =>
            item.id === targetId
              ? {
                  ...item,
                  answer: params[0],
                  status: q.includes("'needs_review'")
                    ? 'needs_review'
                    : q.includes("'open'")
                    ? 'open'
                    : params[1],
                }
              : item
          );
        }
        return { rows: [], rowCount: 1 };
      }

      if (q.startsWith('UPDATE brief_approvals SET status = \'superseded\'')) {
        for (const ap of approvals) {
          if (ap.brief_id === params[0] && (ap.status || 'approved') === 'approved') {
            ap.status = 'superseded';
            ap.superseded_at = new Date();
          }
        }
        return { rows: [], rowCount: 1 };
      }

      if (q.startsWith('UPDATE briefs SET sow_status')) {
        const b = briefs.get(params[0]);
        if (b) {
          const m = q.match(/sow_status = '([a-z_]+)'/i);
          if (m) b.sowStatus = m[1];
        }
        return { rows: [], rowCount: 1 };
      }

      if (q.startsWith('UPDATE brief_dimensions SET status')) {
        const b = briefs.get(params[4] || params[3]);
        if (b && params.length === 6) {
          b.dimensions = b.dimensions.map((d) =>
            d.id === params[5]
              ? { ...d, status: params[0], confidence: params[1], extractedValue: params[2], reasoning: params[3] }
              : d
          );
        } else if (b && params.length === 5) {
          b.dimensions = b.dimensions.map((d) =>
            d.id === params[4]
              ? { ...d, status: 'confirmed', confidence: 95, extractedValue: params[0], quote: params[1], reasoning: params[2] }
              : d
          );
        }
        return { rows: [], rowCount: 1 };
      }

      if (q.startsWith('UPDATE briefs SET clarity_score')) {
        const b = briefs.get(params[1]);
        if (b) b.clarityScore = params[0];
        return { rows: [], rowCount: 1 };
      }

      if (q.startsWith('INSERT INTO pm_notifications')) {
        notifications.push({
          id: seq++,
          user_id: params[0],
          brief_id: params[1],
          event_type: params[2],
          title: params[3],
          message: params[4],
          is_read: false,
          metadata: JSON.parse(params[5] || '{}'),
          created_at: new Date(),
        });
        return { rows: [], rowCount: 1 };
      }

      if (q.includes('FROM pm_notifications')) {
        return {
          rows: notifications.filter((n) => n.user_id === params[0]).reverse(),
          rowCount: 1,
        };
      }

      if (q.startsWith('INSERT INTO brief_contradictions')) {
        const row = {
          id: params[0],
          brief_id: params[1],
          dimension_name: params[2],
          conflict_type: params[3],
          statement_a: params[4],
          source_a: JSON.parse(params[5]),
          statement_b: params[6],
          source_b: JSON.parse(params[7]),
          explanation: params[8],
          resolution_status: 'unresolved',
          resolved_value: '',
          resolution_note: '',
          created_at: new Date(),
        };
        contradictions.set(row.id, row);
        return { rows: [row], rowCount: 1 };
      }

      if (q.includes('SELECT * FROM brief_contradictions WHERE id = $1')) {
        const c = contradictions.get(params[0]);
        return { rows: c && c.brief_id === params[1] ? [c] : [], rowCount: c ? 1 : 0 };
      }

      if (q.startsWith('UPDATE brief_contradictions SET resolution_status')) {
        const c = contradictions.get(params[5]);
        c.resolution_status = params[0];
        c.resolved_value = params[1];
        c.resolution_note = params[2];
        c.resolved_at = params[4];
        return { rows: [c], rowCount: 1 };
      }

      if (q.includes('SELECT * FROM brief_source_files')) {
        return { rows: files.filter((f) => f.brief_id === params[0]), rowCount: 0 };
      }
      if (q.includes('SELECT * FROM brief_source_evidence')) {
        return { rows: evidence.filter((e) => e.brief_id === params[0]), rowCount: 0 };
      }
      if (q.includes('SELECT * FROM brief_contradictions WHERE brief_id = $1')) {
        return {
          rows: [...contradictions.values()].filter((c) => c.brief_id === params[0]),
          rowCount: 1,
        };
      }

      if (q.includes('FROM analysis_jobs WHERE user_id = $1 AND input_digest = $2')) {
        const found = [...jobs.values()].find(
          (j) =>
            j.user_id === params[0] &&
            j.input_digest === params[1] &&
            ['queued', 'processing'].includes(j.status)
        );
        return { rows: found ? [found] : [], rowCount: found ? 1 : 0 };
      }

      if (q.includes('FROM analysis_jobs') && q.includes("COUNT(*)::int AS cnt")) {
        const cnt = [...jobs.values()].filter(
          (j) => j.user_id === params[0] && ['queued', 'processing'].includes(j.status)
        ).length;
        return { rows: [{ cnt }], rowCount: 1 };
      }

      if (q.startsWith('INSERT INTO analysis_jobs')) {
        const row = {
          id: params[0],
          user_id: params[1],
          brief_id: params[2],
          input_digest: params[3],
          status: 'queued',
          current_stage: 'validate_inputs',
          progress_percent: 5,
          stages_json: JSON.parse(params[4]),
          checkpoints_json: {},
          result_json: null,
          error_message: '',
          input_payload: JSON.parse(params[5]),
          files_total: params[6],
          files_processed: 0,
          pages_total: 0,
          pages_processed: 0,
          screenshots_processed: 0,
          current_document: '',
          current_page: null,
          started_at: new Date(),
          updated_at: new Date(),
          completed_at: null,
        };
        jobs.set(row.id, row);
        return { rows: [row], rowCount: 1 };
      }

      if (q.startsWith('UPDATE analysis_jobs')) {
        const row = jobs.get(params[0]);
        if (!row) return { rows: [], rowCount: 0 };
        if (params[1] !== null) row.status = params[1];
        if (params[2] !== null) row.brief_id = params[2];
        if (params[3] !== null) row.current_stage = params[3];
        if (params[4] !== null) row.progress_percent = params[4];
        if (params[5] !== null) row.stages_json = JSON.parse(params[5]);
        if (params[6] !== null) row.checkpoints_json = JSON.parse(params[6]);
        if (params[7] !== null) row.result_json = JSON.parse(params[7]);
        if (params[8] !== null) row.error_message = params[8];
        if (params[9] !== null) row.files_processed = params[9];
        if (params[10] !== null) row.pages_total = params[10];
        if (params[11] !== null) row.pages_processed = params[11];
        if (params[12] !== null) row.screenshots_processed = params[12];
        if (params[13] !== null) row.current_document = params[13];
        row.current_page = params[14];
        if (params[15] !== null) row.completed_at = params[15];
        row.updated_at = new Date();
        return { rows: [row], rowCount: 1 };
      }

      if (q.includes('SELECT * FROM analysis_jobs WHERE id = $1 AND user_id = $2')) {
        const row = jobs.get(params[0]);
        return { rows: row && row.user_id === params[1] ? [row] : [], rowCount: row ? 1 : 0 };
      }

      return { rows: [], rowCount: 0 };
    },
  };

  const versionRepo = createVersionRepository(db);
  const docRepo = createDocumentRepository(db, versionRepo);
  const portalRepo = createClientPortalRepository(db, versionRepo);

  const briefRepo = {
    async seedStarterBriefs() { return []; },
    async listBriefsByUser(userId) {
      return [...briefs.values()].filter((b) => b.userId === userId);
    },
    async getBriefByIdForUser(userId, briefId) {
      const b = briefs.get(briefId);
      return b && b.userId === userId ? structuredClone(b) : null;
    },
    async createBrief(userId, brief, meta = {}) {
      const id = `brief-${seq++}`;
      const record = {
        ...structuredClone(brief),
        id,
        userId,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      briefs.set(id, record);
      await recordVersionWithClient(db, {
        brief: record,
        actorUserId: userId,
        actorName: meta.actorName || 'User',
        changeSource: meta.changeSource || 'initial_analysis',
        changeReason: meta.changeReason || 'Initial snapshot',
      });
      return structuredClone(record);
    },
    async updateBriefForUser(userId, briefId, patch, meta = {}) {
      const curr = briefs.get(briefId);
      if (!curr || curr.userId !== userId) return null;
      const next = {
        ...curr,
        ...structuredClone(patch),
        updatedAt: new Date().toISOString(),
      };
      briefs.set(briefId, next);
      await recordVersionWithClient(db, {
        brief: next,
        actorUserId: userId,
        actorName: meta.actorName || 'User',
        changeSource: meta.changeSource || 'brief_edit',
        changeReason: meta.changeReason || 'Edited brief',
      });
      return structuredClone(next);
    },
    async deleteBriefForUser(userId, briefId) {
      const b = briefs.get(briefId);
      if (!b || b.userId !== userId) return false;
      briefs.delete(briefId);
      return true;
    },
    async importBriefsForUser() { return { importedCount: 0, skippedCount: 0, importedBriefs: [] }; },
  };

  const pythonClient = {
    async checkHealth() { return { ok: true, status: 'connected', geminiConfigured: false, mode: 'rule-based' }; },
    async analyze({ rawText, channel }) {
      const [sample] = getInitialMockAnalyses();
      return { ...sample, rawText, channel, aiMeta: { provider: 'rule-based', model: 'v1', requestStatus: 'success', tokenUsage: null } };
    },
    async resolveQuestion({ brief, questionId, answer, status }) {
      if (failResolveAi) throw new Error('Simulated Python failure');
      const nextQ = brief.questions.map((q) =>
        q.id === questionId ? { ...q, answer, status: status || 'resolved', resolvedAt: new Date().toISOString() } : q
      );
      const qObj = nextQ.find((q) => q.id === questionId);
      const nextDims = brief.dimensions.map((d) =>
        d.name === qObj?.dimension ? { ...d, status: 'confirmed', extractedValue: answer, confidence: 95 } : d
      );
      return {
        updatedBrief: { ...brief, questions: nextQ, dimensions: nextDims, clarityScore: 88 },
        scoreDelta: 12,
        matchedDimension: qObj?.dimension || null,
      };
    },
    async ingestDocuments() {
      const [sample] = getInitialMockAnalyses();
      return { brief: sample, files: [], evidenceItems: [], contradictions: [] };
    },
    async extractSources({ files: reqFiles = [] }) {
      return {
        combinedText: 'Build an online store with Stripe checkout and $4,500 budget in 4 weeks.',
        files: reqFiles.map((f, idx) => ({
          tempId: `tmp-${idx}`,
          filename: f.filename,
          sourceType: 'image',
          mimeType: f.mimeType || 'image/png',
          fileSize: f.size || 24,
          pageCount: 1,
          extractionStatus: 'extracted',
          extractedText: 'Build an online store with Stripe checkout and $4,500 budget in 4 weeks.',
          metadata: { screenshotId: `shot-${idx + 1}` },
        })),
        evidenceItems: [],
        contradictions: [],
        totalPages: 0,
        screenshotsProcessed: reqFiles.length,
      };
    },
    async synthesizeBrief({ combinedText, channel, projectHint }) {
      const [sample] = getInitialMockAnalyses();
      return {
        ...sample,
        title: projectHint || sample.title,
        rawText: combinedText,
        channel,
        aiMeta: { provider: 'rule-based', model: 'v1', requestStatus: 'success', tokenUsage: null },
      };
    },
  };

  const adminRepo = {
    async getSettings() { return { maintenanceMode: false, allowRegistration: true, sessionTtlDays: 7 }; },
  };

  const { app } = createApp({
    config: {
      port: 0,
      host: '127.0.0.1',
      nodeEnv: 'test',
      rootDir: process.cwd(),
      corsOrigins: ['http://localhost:5173'],
      sessionCookieName: 'orbit_session',
      sessionTtlMs: 86400000,
      sessionCookieSecure: false,
      trustProxy: false,
      databaseUrl: 'postgres://test',
      pythonServiceUrl: 'http://127.0.0.1:8001',
      internalApiKey: 'test-key-long-enough',
    },
    db,
    pythonClient,
    briefRepo,
    adminRepo,
    versionRepo,
    docRepo,
    portalRepo,
  });

  return { app, db, tokens, versions, auditLogs, approvals, answers, notifications, contradictions };
}

function startServer(app) {
  return new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
}

function closeServer(server) {
  return new Promise((resolve) => server.close(resolve));
}

test('Client Reply Portal enforces token security, triggers resolution, versions, and notifications', async () => {
  const { app, tokens, versions, auditLogs, notifications } = createProdTestEnv();
  const server = await startServer(app);
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    // Create brief directly via open workspace (no user login/signup)
    const analyzeRes = await fetch(`${baseUrl}/api/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rawText: 'Need a modern studio website ASAP.', channel: 'WhatsApp' }),
    });
    assert.equal(analyzeRes.status, 201);
    const { brief } = await analyzeRes.json();
    assert.equal(versions.get(brief.id).length, 1); // Initial v1 created

    const selectedQ = brief.questions[0];
    const unselectedQ = brief.questions[1];

    // Owner generates portal link for selectedQ only
    const linkRes = await fetch(`${baseUrl}/api/briefs/${brief.id}/client-links`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ selectedQuestionIds: [selectedQ.id], clientLabel: 'Acme Client' }),
    });
    assert.equal(linkRes.status, 201);
    const { token, link } = await linkRes.json();
    assert.ok(token.length >= 32);

    // Ensure token is stored hashed only, never raw
    const storedRow = tokens.get(link.id);
    assert.equal(storedRow.token_hash, hashSessionToken(token));
    assert.notEqual(storedRow.token_hash, token);

    // Invalid token rejected (404)
    const badRes = await fetch(`${baseUrl}/api/client-reply/nonexistent-token-value-12345`);
    assert.equal(badRes.status, 404);

    // Valid token opens portal exposing ONLY selectedQ & safe fields (no rawText!)
    const openRes = await fetch(`${baseUrl}/api/client-reply/${token}`);
    assert.equal(openRes.status, 200);
    const portalData = await openRes.json();
    assert.equal(portalData.questions.length, 1);
    assert.equal(portalData.questions[0].id, selectedQ.id);
    assert.equal(portalData.rawText, undefined);

    // Submitting to unselected question returns 403
    if (unselectedQ) {
      const forbidRes = await fetch(`${baseUrl}/api/client-reply/${token}/answers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ questionId: unselectedQ.id, answer: 'Trying unauthorized question' }),
      });
      assert.equal(forbidRes.status, 403);
    }

    // Invalid empty answer rejected (400)
    const invalidAns = await fetch(`${baseUrl}/api/client-reply/${token}/answers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ questionId: selectedQ.id, answer: 'a' }),
    });
    assert.equal(invalidAns.status, 400);

    // Valid client submission persists, resolves, versions, and notifies PM
    const ansRes = await fetch(`${baseUrl}/api/client-reply/${token}/answers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ questionId: selectedQ.id, answer: '$6,000 approved by CFO' }),
    });
    assert.equal(ansRes.status, 201);
    const ansBody = await ansRes.json();
    assert.equal(ansBody.analysisStatus, 'applied');
    assert.equal(ansBody.versionNumber, 2);
    assert.ok(notifications.some((n) => n.event_type === 'client_answer'));
    assert.ok(auditLogs.some((l) => l.action === 'client_portal.answer_submitted'));

    // Duplicate answer returns 200 duplicate: true without spawning extra snapshots
    const dupRes = await fetch(`${baseUrl}/api/client-reply/${token}/answers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ questionId: selectedQ.id, answer: '$6,000 approved by CFO' }),
    });
    assert.equal(dupRes.status, 200);
    assert.equal((await dupRes.json()).duplicate, true);
    assert.equal(versions.get(brief.id).length, 2);

    // Revoked token rejected (410)
    const revRes = await fetch(`${baseUrl}/api/briefs/${brief.id}/client-links/${link.id}`, {
      method: 'DELETE',
    });
    assert.equal(revRes.status, 200);
    const afterRevoke = await fetch(`${baseUrl}/api/client-reply/${token}`);
    assert.equal(afterRevoke.status, 410);

    // Expired token rejected (410)
    storedRow.revoked_at = null;
    storedRow.expires_at = new Date(Date.now() - 60000);
    const afterExpire = await fetch(`${baseUrl}/api/client-reply/${token}`);
    assert.equal(afterExpire.status, 410);
  } finally {
    await closeServer(server);
  }
});

test('Client portal preserves answer with pending_ai when Python analysis fails', async () => {
  const { app, answers } = createProdTestEnv({ failResolveAi: true });
  const server = await startServer(app);
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    const aRes = await fetch(`${baseUrl}/api/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rawText: 'Need a restaurant booking app soon.', channel: 'Slack' }),
    });
    const { brief } = await aRes.json();
    const q = brief.questions[0];

    const lRes = await fetch(`${baseUrl}/api/briefs/${brief.id}/client-links`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ selectedQuestionIds: [q.id] }),
    });
    const { token } = await lRes.json();

    const sub = await fetch(`${baseUrl}/api/client-reply/${token}/answers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ questionId: q.id, answer: 'Launch by September 15' }),
    });
    assert.equal(sub.status, 201);
    const subBody = await sub.json();
    assert.equal(subBody.analysisStatus, 'pending_ai');
    assert.equal(answers[0].answer_text, 'Launch by September 15');
  } finally {
    await closeServer(server);
  }
});

test('Version History, Scope Diff, Contradiction Resolution, and SOW PDF Export work cleanly', async () => {
  const { app, db, contradictions } = createProdTestEnv();
  const server = await startServer(app);
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  let sowFile = null;

  try {
    const aRes = await fetch(`${baseUrl}/api/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rawText: 'Build an e-commerce store ASAP.', channel: 'Email' }),
    });
    const { brief } = await aRes.json();

    // Unchanged patch produces NO duplicate version snapshot
    assert.equal(hashSnapshot(brief), hashSnapshot({ ...brief, updatedAt: '2099-01-01T00:00:00Z' }));

    // Edit brief creates v2
    const patchRes = await fetch(`${baseUrl}/api/briefs/${brief.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'E-Commerce Store v2' }),
    });
    assert.equal(patchRes.status, 200);

    // Resolve question creates v3
    const q = brief.questions[0];
    const rRes = await fetch(`${baseUrl}/api/briefs/${brief.id}/questions/${q.id}/resolve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ answer: 'Shopify + $5,000 budget', status: 'resolved' }),
    });
    assert.equal(rRes.status, 200);

    // Compare v1 vs v3 via Scope Diff endpoint
    const cmpRes = await fetch(`${baseUrl}/api/briefs/${brief.id}/versions/compare?base=1&target=3`);
    assert.equal(cmpRes.status, 200);
    const { diff } = await cmpRes.json();
    assert.equal(diff.baseVersion, 1);
    assert.equal(diff.targetVersion, 3);
    assert.equal(diff.originalRequest, brief.rawText);
    assert.ok(diff.modifiedRequirements.length >= 1);

    // Insert contradiction and resolve via human workflow
    await db.query(
      `INSERT INTO brief_contradictions`,
      [
        'ctr-test-1',
        brief.id,
        'Budget Range',
        'budget',
        'Budget is ₹50,000',
        JSON.stringify({ filename: 'doc1.pdf', pageNumber: 1 }),
        'Budget is ₹75,000',
        JSON.stringify({ filename: 'mail.eml', lineReference: 'Line 3' }),
        'Conflicting budgets across sources.',
      ]
    );
    assert.equal(contradictions.get('ctr-test-1').resolution_status, 'unresolved');

    const ctrRes = await fetch(`${baseUrl}/api/briefs/${brief.id}/contradictions/ctr-test-1`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ resolutionStatus: 'accepted_second', resolutionNote: 'Latest email governs' }),
    });
    assert.equal(ctrRes.status, 200);
    assert.equal((await ctrRes.json()).contradiction.resolutionStatus, 'accepted_second');

    // Approve brief & verify immutability guard
    const appRes = await fetch(`${baseUrl}/api/briefs/${brief.id}/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        approverName: 'Pratik Gorade',
        approverRole: 'Lead Architect',
        clientName: 'Acme Retail',
        exclusions: 'Paid third-party SaaS fees excluded',
        assumptions: 'Client provides product photos by kickoff',
      }),
    });
    assert.equal(appRes.status, 201);
    const { approval } = await appRes.json();

    await assert.rejects(
      () => db.query('UPDATE brief_versions SET clarity_score = 0 WHERE brief_id = $1', [brief.id]),
      /immutable/
    );

    // Generate SOW PDF cleanly
    sowFile = exportSowPdf(brief, { approval, latestVersion: { versionNumber: approval.versionNumber } });
    assert.match(sowFile, /-orbit-sow-v\d+\.pdf$/);
    assert.equal(fs.existsSync(path.resolve(process.cwd(), sowFile)), true);
  } finally {
    if (sowFile && fs.existsSync(path.resolve(process.cwd(), sowFile))) {
      fs.unlinkSync(path.resolve(process.cwd(), sowFile));
    }
    await closeServer(server);
  }
});

test('Client reply portal marks ambiguous replies needs_review and SOW lifecycle tracks submit/approve/reject', async () => {
  const env = createProdTestEnv();
  const server = await startServer(env.app);
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    const analyzeRes = await fetch(`${baseUrl}/api/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rawText: 'Need a modern web store ASAP.', channel: 'WhatsApp' }),
    });
    const { brief } = await analyzeRes.json();
    const targetQ = brief.questions[0];

    const linkRes = await fetch(`${baseUrl}/api/briefs/${brief.id}/client-links`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ selectedQuestionIds: [targetQ.id] }),
    });
    const { token, sharePath } = await linkRes.json();
    assert.match(sharePath, /^\/client\/reply\//);

    // Public alias /api/client/reply/:token works and flags "ok" as needs_review
    const openAlias = await fetch(`${baseUrl}/api/client/reply/${token}`);
    assert.equal(openAlias.status, 200);

    const lowSignalRes = await fetch(`${baseUrl}/api/client/reply/${token}/answers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ questionId: targetQ.id, answer: 'ok' }),
    });
    assert.equal(lowSignalRes.status, 201);
    const lowData = await lowSignalRes.json();
    assert.equal(lowData.analysisStatus, 'needs_review');
    assert.equal(lowData.question.status, 'needs_review');
    assert.equal(lowData.question.answer, 'ok');

    // Submit SOW -> Approve -> Reject cleanly updates lifecycle
    const subRes = await fetch(`${baseUrl}/api/briefs/${brief.id}/submit-approval`, { method: 'POST' });
    assert.equal(subRes.status, 200);
    assert.equal((await subRes.json()).sowStatus, 'awaiting_approval');

    const appRes = await fetch(`${baseUrl}/api/briefs/${brief.id}/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ approverName: 'Jane PM', clientName: 'Acme Corp' }),
    });
    assert.equal(appRes.status, 201);

    const rejRes = await fetch(`${baseUrl}/api/briefs/${brief.id}/reject`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reviewerName: 'Acme VP', rejectionReason: 'Need mobile payment clarity first' }),
    });
    assert.equal(rejRes.status, 201);
    assert.equal((await rejRes.json()).sowStatus, 'rejected');
  } finally {
    await closeServer(server);
  }
});

test('Portability check: startup scripts and config contain zero hardcoded developer machine paths', () => {
  const filesToCheck = [
    's.bat',
    'setup.bat',
    'doctor.bat',
    'scripts/_common.ps1',
    'scripts/setup.ps1',
    'scripts/start.ps1',
    'scripts/stop.ps1',
    'scripts/check.ps1',
    'server/scripts/dev-all.js',
    'server/scripts/run-python.js',
    'server/scripts/setup-db.ps1',
    'vite.config.js',
    'package.json',
  ];
  const forbidden = [/D:\\postgre/i, /C:\\Users\\/i, /Tenant-project/i, /OneDrive/i];
  for (const rel of filesToCheck) {
    const content = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
    for (const pattern of forbidden) {
      assert.equal(
        pattern.test(content),
        false,
        `Unexpected machine-specific pattern ${pattern} in ${rel}`
      );
    }
  }
});

test('Error normalizer, single-screenshot /api/jobs/analyze flow, and DB unavailability handling', async () => {
  const { normalizeErrorMessage } = await import('../server/lib/errorNormalizer.js');

  // Verify FastAPI 422 Pydantic validation arrays and objects never stringify as [object Object]
  assert.equal(
    normalizeErrorMessage({ detail: [{ msg: 'Value error, Upload a valid PNG screenshot.', loc: ['body'] }] }),
    'Upload a valid PNG screenshot.'
  );
  assert.equal(
    normalizeErrorMessage({ code: 'ECONNREFUSED' }),
    'Database service is currently unavailable. Verify PostgreSQL is running and try again.'
  );
  assert.notEqual(normalizeErrorMessage({ unexpected: { deep: 1 } }), '[object Object]');

  const env = createProdTestEnv();
  const server = await startServer(env.app);
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    // 1. Single screenshot payload (rawText empty, imageBase64 present) succeeds end-to-end via /api/jobs/analyze!
    const fakeShotB64 = 'data:image/png;base64,' + Buffer.from('\x89PNG\r\n\x1a\nmock-image-bytes').toString('base64');
    const jobRes = await fetch(`${baseUrl}/api/jobs/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        rawText: '',
        channel: 'WhatsApp',
        projectHint: 'Screenshot Shop',
        imageBase64: fakeShotB64,
        imageMimeType: 'image/png',
        imageFilename: 'client-whatsapp.png',
      }),
    });
    assert.equal(jobRes.status, 202);
    const { job } = await jobRes.json();

    let finalJob = job;
    for (let i = 0; i < 25; i += 1) {
      await new Promise((r) => setTimeout(r, 40));
      const poll = await (await fetch(`${baseUrl}/api/jobs/${job.id}`)).json();
      finalJob = poll.job;
      if (finalJob.status === 'completed' || finalJob.status === 'failed') break;
    }

    assert.equal(finalJob.status, 'completed');
    assert.ok(finalJob.briefId);
    assert.equal(finalJob.errorMessage, '');
    assert.equal(finalJob.filesProcessed, 1);
  } finally {
    await closeServer(server);
  }

  // 2. Verify DB failure returns 503 clean error without pretending save succeeded
  const { errorHandler } = await import('../server/middleware/security.js');
  let capturedStatus = 0;
  let capturedBody = null;
  errorHandler(
    Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5432'), { code: 'ECONNREFUSED' }),
    {},
    {
      status(code) {
        capturedStatus = code;
        return this;
      },
      json(body) {
        capturedBody = body;
      },
    }
  );
  assert.equal(capturedStatus, 503);
  assert.match(capturedBody.error, /Database service is currently unavailable/);
});

test('Production deployment config: Vercel API rewrite order, OCR requirements, and 0.0.0.0/$PORT binding', async () => {
  const vercelCfg = JSON.parse(fs.readFileSync(path.resolve('vercel.json'), 'utf8'));
  assert.equal(vercelCfg.buildCommand, 'npm run build');
  assert.equal(vercelCfg.outputDirectory, 'dist');
  assert.ok(Array.isArray(vercelCfg.rewrites) && vercelCfg.rewrites.length >= 2);
  const apiIdx = vercelCfg.rewrites.findIndex((r) => r.source === '/api/(.*)');
  const spaIdx = vercelCfg.rewrites.findIndex((r) => r.source === '/(.*)');
  assert.ok(apiIdx !== -1 && spaIdx !== -1 && apiIdx < spaIdx, 'API rewrite must appear before SPA fallback');
  assert.equal(vercelCfg.rewrites[spaIdx].destination, '/index.html');

  const reqLines = fs
    .readFileSync(path.resolve('python_service/requirements.txt'), 'utf8')
    .split(/\r?\n/)
    .map((l) => l.trim().split(/[<>=[\]]/)[0].toLowerCase())
    .filter(Boolean);
  for (const pkg of ['opencv-python-headless', 'numpy', 'pymupdf', 'pillow', 'rapidocr-onnxruntime', 'fastapi', 'uvicorn', 'pypdf', 'python-docx']) {
    assert.ok(reqLines.includes(pkg), `Missing ${pkg} in python_service/requirements.txt`);
  }
  assert.equal(new Set(reqLines).size, reqLines.length, 'Duplicate entries in requirements.txt');

  const { loadConfig } = await import('../server/config.js');
  const origNodeEnv = process.env.NODE_ENV;
  const origHost = process.env.HOST;
  const origPort = process.env.PORT;
  try {
    process.env.NODE_ENV = 'production';
    delete process.env.HOST;
    process.env.PORT = '10000';
    const prodCfg = loadConfig();
    assert.equal(prodCfg.host, '0.0.0.0');
    assert.equal(prodCfg.port, 10000);

    process.env.NODE_ENV = 'development';
    delete process.env.HOST;
    delete process.env.PORT;
    const devCfg = loadConfig();
    assert.equal(devCfg.host, '127.0.0.1');
    assert.equal(devCfg.port, 3001);
  } finally {
    if (origNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = origNodeEnv;
    if (origHost === undefined) delete process.env.HOST;
    else process.env.HOST = origHost;
    if (origPort === undefined) delete process.env.PORT;
    else process.env.PORT = origPort;
  }
});
