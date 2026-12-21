import express from 'express';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { AnalysisRequestSchema, BriefPatchSchema } from './lib/schemas.js';
import { runFallbackAnalysis } from './lib/fallbackAnalyzer.js';
import { runGeminiAnalysis } from './lib/geminiAnalyzer.js';
import {
  getStorageMode,
  isMongoConfigured,
  saveBrief,
  listBriefs,
  getBriefById,
  updateBrief,
  deleteBrief,
} from './lib/db.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function createApp() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));
  app.use(cors());

  app.get('/api/health', async (_req, res) => {
    const geminiConfigured = Boolean(process.env.GEMINI_API_KEY?.trim());
    const storage = await getStorageMode();
    res.json({
      ok: true,
      service: 'ORBIT API',
      version: '1.0.0',
      geminiConfigured,
      geminiModel: process.env.GEMINI_MODEL?.trim() || 'gemini-2.5-flash',
      mongoConfigured: isMongoConfigured(),
      storage,
      mode: geminiConfigured ? 'gemini' : 'rule-based',
    });
  });

  app.post('/api/analyze', async (req, res) => {
    const parsed = AnalysisRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid project request payload.',
        issues: parsed.error.issues,
      });
    }

    const { rawText, channel, projectHint, imageBase64, imageMimeType } = parsed.data;
    const hasGemini = Boolean(process.env.GEMINI_API_KEY?.trim());

    try {
      let analysis;

      if (hasGemini) {
        try {
          analysis = await runGeminiAnalysis({
            rawText,
            channel,
            projectHint,
            imageBase64,
            imageMimeType,
          });
        } catch (geminiErr) {
          console.warn('[ORBIT] Gemini failed, falling back cleanly:', geminiErr.message);
          if (!rawText || rawText.trim().length < 5) {
            return res.status(502).json({
              error: 'Screenshot extraction requires a working Gemini API key. Please check GEMINI_API_KEY or paste the request text directly.',
              detail: geminiErr.message,
            });
          }
          analysis = runFallbackAnalysis({ rawText, channel, projectHint });
          analysis.pipelineTrace.unshift({
            step: '00 Gemini Retry Fallback',
            status: 'adjusted',
            detail: `Live Gemini call did not succeed (${geminiErr.message.slice(0, 110)}). Fell back safely to Zero-Assumption Rule Engine.`,
          });
        }
      } else {
        if (imageBase64 && (!rawText || rawText.trim().length < 5)) {
          return res.status(400).json({
            error: 'Image screenshot OCR requires GEMINI_API_KEY to be set on the server. Paste the message text below to analyze instantly with the built-in Rule Engine.',
          });
        }
        analysis = runFallbackAnalysis({ rawText, channel, projectHint });
      }

      const { storage } = await saveBrief(analysis);
      return res.status(200).json({ data: analysis, storage });
    } catch (err) {
      console.error('[ORBIT /api/analyze]', err);
      return res.status(500).json({
        error: 'Failed to analyze the request. Please try again.',
      });
    }
  });

  app.get('/api/briefs', async (_req, res) => {
    try {
      const { items, storage } = await listBriefs(40);
      res.json({ items, storage });
    } catch (err) {
      console.error('[ORBIT GET /api/briefs]', err);
      res.status(500).json({ error: 'Could not load saved briefs.' });
    }
  });

  app.get('/api/briefs/:id', async (req, res) => {
    try {
      const { item, storage } = await getBriefById(req.params.id);
      if (!item) {
        return res.status(404).json({ error: 'Brief not found.' });
      }
      res.json({ data: item, storage });
    } catch (err) {
      console.error('[ORBIT GET /api/briefs/:id]', err);
      res.status(500).json({ error: 'Could not retrieve brief.' });
    }
  });

  app.patch('/api/briefs/:id', async (req, res) => {
    const parsed = BriefPatchSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid brief update payload.',
      });
    }

    try {
      const { item, storage } = await updateBrief(req.params.id, parsed.data);
      if (!item) {
        return res.status(404).json({ error: 'Brief not found in server store.' });
      }
      res.json({ data: item, storage });
    } catch (err) {
      console.error('[ORBIT PATCH /api/briefs/:id]', err);
      res.status(500).json({ error: 'Could not update brief.' });
    }
  });

  app.delete('/api/briefs/:id', async (req, res) => {
    try {
      const { deleted, storage } = await deleteBrief(req.params.id);
      res.json({ deleted, storage });
    } catch (err) {
      console.error('[ORBIT DELETE /api/briefs/:id]', err);
      res.status(500).json({ error: 'Could not delete brief.' });
    }
  });

  const distDir = path.resolve(__dirname, '../dist');
  if (fs.existsSync(distDir) && !process.env.VERCEL) {
    app.use(express.static(distDir));
    app.get(/^(?!\/api).*/, (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  return app;
}

export default createApp();
