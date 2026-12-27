import fs from 'node:fs/promises';
import path from 'node:path';
import { newBriefId } from './crypto.js';
import { recordVersionWithClient } from './versionRepository.js';

let cachedSeeds = null;

async function loadStarterSeeds(rootDir) {
  if (cachedSeeds) return cachedSeeds;
  const seedPath = path.join(rootDir, 'src', 'data', 'mockAnalyses.json');
  const raw = await fs.readFile(seedPath, 'utf8');
  cachedSeeds = JSON.parse(raw);
  return cachedSeeds;
}

function dedupeById(items, prefix) {
  const seen = new Set();
  return items.map((item, idx) => {
    let id = String(item.id || `${prefix}-${idx + 1}`).trim();
    if (!id || seen.has(id)) {
      id = `${prefix}-${idx + 1}-${Math.random().toString(36).slice(2, 6)}`;
    }
    seen.add(id);
    return { ...item, id };
  });
}

function computeClarityScore(dimensions = [], questions = []) {
  if (!dimensions.length) return 0;
  const weights = { confirmed: 1, unclear: 0.5, missing: 0 };
  const dimScore =
    (dimensions.reduce((acc, d) => acc + (weights[d.status] ?? 0), 0) /
      dimensions.length) *
    90;
  const resolvedCount = questions.filter((q) => q.status === 'resolved').length;
  const resolutionBonus = questions.length
    ? (resolvedCount / questions.length) * 10
    : 10;
  return Math.max(0, Math.min(100, Math.round(dimScore + resolutionBonus)));
}

function mapBriefRows(briefRows, children) {
  const dimsByBrief = new Map();
  const secsByBrief = new Map();
  const delsByBrief = new Map();
  const qsByBrief = new Map();
  const vagueByBrief = new Map();
  const traceByBrief = new Map();

  const push = (map, key, value) => {
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(value);
  };

  for (const r of children.dimensions) {
    push(dimsByBrief, r.brief_id, {
      id: r.id,
      name: r.name,
      status: r.status,
      confidence: r.confidence,
      extractedValue: r.extracted_value,
      quote: r.quote,
      reasoning: r.reasoning,
    });
  }
  for (const r of children.sections) {
    push(secsByBrief, r.brief_id, {
      id: r.id,
      title: r.title,
      content: r.content,
    });
  }
  for (const r of children.deliverables) {
    push(delsByBrief, r.brief_id, {
      id: r.id,
      title: r.title,
      category: r.category,
      owner: r.owner,
      done: r.done,
      sourceQuote: r.source_quote,
    });
  }
  for (const r of children.questions) {
    const q = {
      id: r.id,
      priority: r.priority,
      dimension: r.dimension,
      text: r.text,
      whyItMatters: r.why_it_matters,
      answer: r.answer,
      status: r.status,
    };
    if (r.resolved_at) {
      q.resolvedAt = new Date(r.resolved_at).toISOString();
    }
    push(qsByBrief, r.brief_id, q);
  }
  for (const r of children.vagueTerms) {
    push(vagueByBrief, r.brief_id, {
      phrase: r.phrase,
      reason: r.reason,
      suggestion: r.suggestion,
    });
  }
  for (const r of children.pipelineTrace) {
    push(traceByBrief, r.brief_id, {
      step: r.step,
      status: r.status,
      detail: r.detail,
    });
  }

  return briefRows.map((b) => ({
    id: b.id,
    title: b.title,
    channel: b.channel,
    engineMode: b.engine_mode,
    clarityScore: b.clarity_score,
    createdAt: new Date(b.created_at).toISOString(),
    updatedAt: new Date(b.updated_at).toISOString(),
    rawText: b.raw_text,
    summary: b.summary,
    vagueTerms: vagueByBrief.get(b.id) || [],
    dimensions: dimsByBrief.get(b.id) || [],
    briefSections: secsByBrief.get(b.id) || [],
    deliverables: delsByBrief.get(b.id) || [],
    questions: qsByBrief.get(b.id) || [],
    pipelineTrace: traceByBrief.get(b.id) || [],
  }));
}

async function fetchChildren(queryable, briefIds) {
  if (briefIds.length === 0) {
    return {
      dimensions: [],
      sections: [],
      deliverables: [],
      questions: [],
      vagueTerms: [],
      pipelineTrace: [],
    };
  }

  // Run sequentially when called on a single transactional PoolClient to avoid overlapping queries.
  const dimensions = await queryable.query(
    'SELECT brief_id, id, name, status, confidence, extracted_value, quote, reasoning FROM brief_dimensions WHERE brief_id = ANY($1::text[]) ORDER BY sort_order ASC',
    [briefIds]
  );
  const sections = await queryable.query(
    'SELECT brief_id, id, title, content FROM brief_sections WHERE brief_id = ANY($1::text[]) ORDER BY sort_order ASC',
    [briefIds]
  );
  const deliverables = await queryable.query(
    'SELECT brief_id, id, title, category, owner, done, source_quote FROM brief_deliverables WHERE brief_id = ANY($1::text[]) ORDER BY sort_order ASC',
    [briefIds]
  );
  const questions = await queryable.query(
    'SELECT brief_id, id, priority, dimension, text, why_it_matters, answer, status, resolved_at FROM brief_questions WHERE brief_id = ANY($1::text[]) ORDER BY sort_order ASC',
    [briefIds]
  );
  const vagueTerms = await queryable.query(
    'SELECT brief_id, phrase, reason, suggestion FROM brief_vague_terms WHERE brief_id = ANY($1::text[]) ORDER BY sort_order ASC',
    [briefIds]
  );
  const pipelineTrace = await queryable.query(
    'SELECT brief_id, step, status, detail FROM brief_pipeline_trace WHERE brief_id = ANY($1::text[]) ORDER BY sort_order ASC',
    [briefIds]
  );

  return {
    dimensions: dimensions.rows,
    sections: sections.rows,
    deliverables: deliverables.rows,
    questions: questions.rows,
    vagueTerms: vagueTerms.rows,
    pipelineTrace: pipelineTrace.rows,
  };
}

async function replaceDimensions(client, briefId, dimensions) {
  await client.query('DELETE FROM brief_dimensions WHERE brief_id = $1', [briefId]);
  const clean = dedupeById(dimensions, 'dim');
  for (let i = 0; i < clean.length; i += 1) {
    const d = clean[i];
    await client.query(
      `INSERT INTO brief_dimensions
        (brief_id, id, sort_order, name, status, confidence, extracted_value, quote, reasoning)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        briefId,
        d.id,
        i,
        d.name,
        d.status,
        Math.round(d.confidence),
        d.extractedValue || '',
        d.quote || '',
        d.reasoning || '',
      ]
    );
  }
}

async function replaceSections(client, briefId, sections) {
  await client.query('DELETE FROM brief_sections WHERE brief_id = $1', [briefId]);
  const clean = dedupeById(sections, 'sec');
  for (let i = 0; i < clean.length; i += 1) {
    const s = clean[i];
    await client.query(
      `INSERT INTO brief_sections (brief_id, id, sort_order, title, content)
       VALUES ($1, $2, $3, $4, $5)`,
      [briefId, s.id, i, s.title, s.content || '']
    );
  }
}

async function replaceDeliverables(client, briefId, deliverables) {
  await client.query('DELETE FROM brief_deliverables WHERE brief_id = $1', [briefId]);
  const clean = dedupeById(deliverables, 'del');
  for (let i = 0; i < clean.length; i += 1) {
    const d = clean[i];
    await client.query(
      `INSERT INTO brief_deliverables
        (brief_id, id, sort_order, title, category, owner, done, source_quote)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        briefId,
        d.id,
        i,
        d.title,
        d.category || 'General',
        d.owner || 'PM + Client',
        Boolean(d.done),
        d.sourceQuote || '',
      ]
    );
  }
}

async function replaceQuestions(client, briefId, questions) {
  await client.query('DELETE FROM brief_questions WHERE brief_id = $1', [briefId]);
  const clean = dedupeById(questions, 'q');
  for (let i = 0; i < clean.length; i += 1) {
    const q = clean[i];
    await client.query(
      `INSERT INTO brief_questions
        (brief_id, id, sort_order, priority, dimension, text, why_it_matters, answer, status, resolved_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        briefId,
        q.id,
        i,
        q.priority,
        q.dimension || '',
        q.text,
        q.whyItMatters || '',
        q.answer || '',
        q.status || 'open',
        q.resolvedAt ? new Date(q.resolvedAt) : null,
      ]
    );
  }
}

async function insertFullBriefWithClient(client, userId, brief) {
  const id = newBriefId();
  const createdAt = brief.createdAt ? new Date(brief.createdAt) : new Date();
  const updatedAt = brief.updatedAt ? new Date(brief.updatedAt) : createdAt;

  await client.query(
    `INSERT INTO briefs
      (id, user_id, title, channel, engine_mode, clarity_score, raw_text, summary, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [
      id,
      userId,
      String(brief.title || 'Untitled Project Brief').slice(0, 200),
      String(brief.channel || 'WhatsApp').slice(0, 40),
      brief.engineMode === 'gemini' ? 'gemini' : 'rule-based',
      Math.max(0, Math.min(100, Math.round(brief.clarityScore ?? 0))),
      String(brief.rawText || ''),
      String(brief.summary || ''),
      createdAt,
      updatedAt,
    ]
  );

  await replaceDimensions(client, id, brief.dimensions || []);
  await replaceSections(client, id, brief.briefSections || []);
  await replaceDeliverables(client, id, brief.deliverables || []);
  await replaceQuestions(client, id, brief.questions || []);

  const vagueTerms = brief.vagueTerms || [];
  for (let i = 0; i < vagueTerms.length; i += 1) {
    const v = vagueTerms[i];
    await client.query(
      `INSERT INTO brief_vague_terms (brief_id, sort_order, phrase, reason, suggestion)
       VALUES ($1, $2, $3, $4, $5)`,
      [id, i, v.phrase || '', v.reason || '', v.suggestion || '']
    );
  }

  const trace = brief.pipelineTrace || [];
  for (let i = 0; i < trace.length; i += 1) {
    const step = trace[i];
    await client.query(
      `INSERT INTO brief_pipeline_trace (brief_id, sort_order, step, status, detail)
       VALUES ($1, $2, $3, $4, $5)`,
      [id, i, step.step || '', step.status || 'ok', step.detail || '']
    );
  }

  return {
    ...brief,
    id,
    createdAt: createdAt.toISOString(),
    updatedAt: updatedAt.toISOString(),
  };
}

export function createBriefRepository(db, config) {
  return {
    async createBrief(userId, brief, meta = {}) {
      return db.withTransaction(async (client) => {
        const created = await insertFullBriefWithClient(client, userId, brief);
        await recordVersionWithClient(client, {
          brief: created,
          actorUserId: userId,
          actorName: meta.actorName || 'Workspace User',
          changeSource: meta.changeSource || 'initial_analysis',
          changeReason: meta.changeReason || 'Initial brief analysis created',
        });
        return created;
      });
    },

    async seedStarterBriefs(client, userId) {
      const seeds = await loadStarterSeeds(config.rootDir);
      const inserted = [];
      for (const seed of seeds) {
        const created = await insertFullBriefWithClient(client, userId, seed);
        await recordVersionWithClient(client, {
          brief: created,
          actorUserId: userId,
          actorName: 'ORBIT Seed',
          changeSource: 'initial_analysis',
          changeReason: 'Starter example brief seeded',
        });
        inserted.push(created);
      }
      return inserted;
    },

    async listBriefsByUser(userId, limit = 30) {
      const safeLimit = Math.max(1, Math.min(50, Number.parseInt(limit, 10) || 30));
      const { rows } = await db.query(
        `SELECT id, title, channel, engine_mode, clarity_score, raw_text, summary, created_at, updated_at
         FROM briefs
         WHERE user_id = $1
         ORDER BY updated_at DESC
         LIMIT $2`,
        [userId, safeLimit]
      );
      const children = await fetchChildren(
        db,
        rows.map((r) => r.id)
      );
      return mapBriefRows(rows, children);
    },

    async getBriefByIdForUser(userId, briefId) {
      const { rows } = await db.query(
        `SELECT id, title, channel, engine_mode, clarity_score, raw_text, summary, created_at, updated_at
         FROM briefs
         WHERE id = $1 AND user_id = $2`,
        [briefId, userId]
      );
      if (rows.length === 0) return null;
      const children = await fetchChildren(db, [briefId]);
      return mapBriefRows(rows, children)[0] || null;
    },

    async updateBriefForUser(userId, briefId, patch, meta = {}) {
      return db.withTransaction(async (client) => {
        const { rows } = await client.query(
          `SELECT id, title, channel, engine_mode, clarity_score, raw_text, summary, created_at, updated_at
           FROM briefs
           WHERE id = $1 AND user_id = $2
           FOR UPDATE`,
          [briefId, userId]
        );
        if (rows.length === 0) return null;

        const current = rows[0];
        if (patch.dimensions !== undefined) {
          await replaceDimensions(client, briefId, patch.dimensions);
        }
        if (patch.briefSections !== undefined) {
          await replaceSections(client, briefId, patch.briefSections);
        }
        if (patch.deliverables !== undefined) {
          await replaceDeliverables(client, briefId, patch.deliverables);
        }
        if (patch.questions !== undefined) {
          await replaceQuestions(client, briefId, patch.questions);
        }

        let nextScore =
          patch.clarityScore !== undefined
            ? Math.max(0, Math.min(100, Math.round(patch.clarityScore)))
            : current.clarity_score;

        if (patch.dimensions !== undefined || patch.questions !== undefined) {
          const dimsRes = await client.query(
            'SELECT status FROM brief_dimensions WHERE brief_id = $1 ORDER BY sort_order ASC',
            [briefId]
          );
          const qsRes = await client.query(
            'SELECT status FROM brief_questions WHERE brief_id = $1 ORDER BY sort_order ASC',
            [briefId]
          );
          nextScore = computeClarityScore(dimsRes.rows, qsRes.rows);
        }

        const nextTitle = patch.title !== undefined ? patch.title : current.title;
        const nextSummary = patch.summary !== undefined ? patch.summary : current.summary;
        const updated = await client.query(
          `UPDATE briefs
           SET title = $1, summary = $2, clarity_score = $3, updated_at = NOW()
           WHERE id = $4 AND user_id = $5
           RETURNING id, title, channel, engine_mode, clarity_score, raw_text, summary, created_at, updated_at`,
          [nextTitle, nextSummary, nextScore, briefId, userId]
        );

        const children = await fetchChildren(client, [briefId]);
        const mapped = mapBriefRows(updated.rows, children)[0];
        if (mapped) {
          await recordVersionWithClient(client, {
            brief: mapped,
            actorUserId: userId,
            actorName: meta.actorName || 'Workspace User',
            changeSource: meta.changeSource || 'brief_edit',
            changeReason:
              meta.changeReason ||
              `Updated ${Object.keys(patch).join(', ') || 'brief'}`,
          });
        }
        return mapped;
      });
    },

    async deleteBriefForUser(userId, briefId) {
      const res = await db.query(
        'DELETE FROM briefs WHERE id = $1 AND user_id = $2',
        [briefId, userId]
      );
      return res.rowCount > 0;
    },

    async importBriefsForUser(userId, briefs, meta = {}) {
      return db.withTransaction(async (client) => {
        const existingRes = await client.query(
          'SELECT id, title, raw_text FROM briefs WHERE user_id = $1',
          [userId]
        );
        const existingSignatures = new Set(
          existingRes.rows.map(
            (r) => `${String(r.title).trim().toLowerCase()}::${String(r.raw_text).trim()}`
          )
        );
        const existingIds = new Set(existingRes.rows.map((r) => r.id));

        const importedBriefs = [];
        let skippedCount = 0;

        for (const item of briefs) {
          const sig = `${String(item.title || '').trim().toLowerCase()}::${String(
            item.rawText || ''
          ).trim()}`;
          if ((item.id && existingIds.has(item.id)) || existingSignatures.has(sig)) {
            skippedCount += 1;
            continue;
          }
          const created = await insertFullBriefWithClient(client, userId, item);
          await recordVersionWithClient(client, {
            brief: created,
            actorUserId: userId,
            actorName: meta.actorName || 'Local Import',
            changeSource: 'import',
            changeReason: 'Imported from local browser storage',
          });
          existingSignatures.add(sig);
          existingIds.add(created.id);
          importedBriefs.push(created);
        }

        return {
          importedCount: importedBriefs.length,
          skippedCount,
          importedBriefs,
        };
      });
    },
  };
}
