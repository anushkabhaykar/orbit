import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  CHANNELS,
  CORE_DIMENSIONS,
  DIMENSION_KEYS,
  DimensionKeySchema,
  RequirementStatusSchema,
  PrioritySchema,
  AnalysisRequestSchema,
  AnalysisResultSchema,
  BriefPatchSchema,
  GeminiRawOutputSchema,
} from '../server/lib/schemas.js';

import {
  normalizeTextInput,
  detectVagueTerms,
  verifyVerbatimQuote,
  enforceEvidenceVerification,
  computeReadinessScore,
} from '../server/lib/evidence.js';

import {
  saveBrief,
  listBriefs,
  getBriefById,
  updateBrief,
  deleteBrief,
} from '../server/lib/db.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const VAGUE_REQUEST =
  'Hi! We need to build a modern website quickly for our consulting studio. Something simple, professional, and affordable with a few pages, etc.';

const DETAILED_REQUEST =
  'We need an e-commerce store on Shopify with 5 core pages: Home, Shop, Product Detail, About, and Contact. ' +
  'Key features include search & filters, wishlist, discount coupons, Stripe checkout, and newsletter signup. ' +
  'Brand guidelines and Figma mockups are ready. Client will provide product photography and copy by June 10. ' +
  'Approved budget: $4,500-$6,000. Target launch date is July 20, 2027. ' +
  'Hosted on Shopify Plus with our existing domain aureliahome.com. ' +
  'Includes 2 rounds of revisions and QA tested on Chrome, Safari, and mobile iOS/Android with Lighthouse 90+ before sign-off.';

describe('ORBIT Schemas & Contract Validation', () => {
  it('defines all 10 canonical dimensions with weights summing to 100', () => {
    assert.equal(CORE_DIMENSIONS.length, 10);
    assert.equal(DIMENSION_KEYS.length, 10);
    const totalWeight = CORE_DIMENSIONS.reduce((sum, d) => sum + d.weight, 0);
    assert.equal(totalWeight, 100);
    for (const key of DIMENSION_KEYS) {
      assert.equal(DimensionKeySchema.safeParse(key).success, true);
    }
    assert.equal(CHANNELS.includes('WhatsApp'), true);
    assert.equal(RequirementStatusSchema.safeParse('CONFIRMED').success, true);
    assert.equal(RequirementStatusSchema.safeParse('UNCLEAR').success, true);
    assert.equal(RequirementStatusSchema.safeParse('MISSING').success, true);
    assert.equal(PrioritySchema.safeParse('HIGH').success, true);
  });

  it('validates Gemini raw output contract flexibly', () => {
    const raw = {
      title: 'Aurelia Storefront',
      dimensions: [
        {
          key: 'budgetRange',
          status: 'CONFIRMED',
          summary: 'Budget is $4,500-$6,000',
          evidence: 'Approved budget: $4,500-$6,000',
        },
      ],
    };
    const parsed = GeminiRawOutputSchema.safeParse(raw);
    assert.equal(parsed.success, true);
  });
});

describe('1 & 6. Vague Client Request & Vague-Term Detection', () => {
  it('detects all standard vague terms with risk level and clarifications', () => {
    const sample =
      'We need a modern, simple, affordable, user-friendly, professional site quickly or ASAP, with a few or several pages similar to Notion.';
    const terms = detectVagueTerms(sample);
    const names = terms.map((t) => t.term.toLowerCase());

    for (const expected of [
      'modern',
      'simple',
      'quickly',
      'asap',
      'affordable',
      'user-friendly',
      'professional',
      'a few',
      'several',
      'similar to',
    ]) {
      assert.equal(
        names.includes(expected),
        true,
        `Expected vague term "${expected}" to be detected`
      );
    }

    for (const item of terms) {
      assert.ok(['HIGH', 'MEDIUM', 'LOW'].includes(item.riskLevel));
      assert.ok(item.explanation.length > 10);
      assert.ok(item.suggestedClarification.length > 10);
    }
  });

  it('scores a vague request as High Risk / Incomplete', () => {
    const vagueTerms = detectVagueTerms(VAGUE_REQUEST);
    assert.ok(vagueTerms.length >= 4);

    const { dimensions } = enforceEvidenceVerification(
      [
        { key: 'channel', status: 'CONFIRMED', summary: 'WhatsApp', evidence: 'Hi!' },
        {
          key: 'designExpectations',
          status: 'UNCLEAR',
          summary: 'Wants modern professional site',
          evidence: 'modern website',
        },
      ],
      VAGUE_REQUEST
    );

    const readiness = computeReadinessScore(dimensions, vagueTerms);
    assert.ok(readiness.score < 45);
    assert.equal(readiness.label, 'High Risk / Incomplete');
    assert.equal(readiness.missingCount, 8);
  });
});

describe('2 & 7. Detailed Client Request & Readiness Scoring', () => {
  it('evaluates a detailed 10-dimension request as Ready to Quote and passes AnalysisResultSchema', () => {
    const rawDimensions = [
      { key: 'channel', status: 'CONFIRMED', summary: 'Teams request', evidence: 'We need an e-commerce store' },
      { key: 'pagesScreens', status: 'CONFIRMED', summary: '5 core pages', evidence: '5 core pages: Home, Shop, Product Detail, About, and Contact' },
      { key: 'requiredFeatures', status: 'CONFIRMED', summary: 'Search, wishlist, coupons, Stripe, newsletter', evidence: 'search & filters, wishlist, discount coupons, Stripe checkout, and newsletter signup' },
      { key: 'designExpectations', status: 'CONFIRMED', summary: 'Figma mockups ready', evidence: 'Brand guidelines and Figma mockups are ready' },
      { key: 'contentProvider', status: 'CONFIRMED', summary: 'Client provides photos & copy', evidence: 'Client will provide product photography and copy by June 10' },
      { key: 'budgetRange', status: 'CONFIRMED', summary: '$4,500-$6,000', evidence: 'Approved budget: $4,500-$6,000' },
      { key: 'deadlineTimeline', status: 'CONFIRMED', summary: 'July 20, 2027', evidence: 'Target launch date is July 20, 2027' },
      { key: 'hostingDomain', status: 'CONFIRMED', summary: 'Shopify Plus + aureliahome.com', evidence: 'Hosted on Shopify Plus with our existing domain aureliahome.com' },
      { key: 'revisions', status: 'CONFIRMED', summary: '2 rounds', evidence: 'Includes 2 rounds of revisions' },
      { key: 'acceptanceCriteria', status: 'CONFIRMED', summary: 'Cross-browser + Lighthouse 90+', evidence: 'Lighthouse 90+ before sign-off' },
    ];

    const vagueTerms = detectVagueTerms(DETAILED_REQUEST);
    const { dimensions, verificationLog, stats } = enforceEvidenceVerification(
      rawDimensions,
      DETAILED_REQUEST
    );

    assert.equal(stats.verifiedCount, 10);
    assert.equal(stats.downgradedCount, 0);

    const readiness = computeReadinessScore(dimensions, vagueTerms);
    assert.ok(readiness.score >= 95);
    assert.equal(readiness.label, 'Ready to Quote');

    const now = new Date().toISOString();
    const fullResult = {
      id: 'brief-detailed-001',
      title: 'Aurelia Home Storefront',
      channel: 'Teams',
      projectHint: 'Aurelia Home Storefront',
      rawText: DETAILED_REQUEST,
      normalizedText: normalizeTextInput(DETAILED_REQUEST).normalizedText,
      engine: 'rule-based',
      createdAt: now,
      updatedAt: now,
      readinessScore: readiness.score,
      readinessBreakdown: readiness,
      dimensions,
      vagueTerms,
      questions: [],
      deliverables: [
        { id: 'del-1', title: 'Shopify Storefront (5 pages)', status: 'CONFIRMED' },
      ],
      brief: {
        title: 'Aurelia Home Storefront',
        overview: 'Shopify e-commerce build with 5 core pages and Stripe checkout.',
        confirmedScope: ['5 core pages', 'Stripe checkout', '2 rounds of revisions'],
      },
      verificationLog,
      pipelineTrace: [{ step: '01 Verify', status: 'completed', detail: 'All 10 dimensions verified' }],
    };

    const validated = AnalysisResultSchema.safeParse(fullResult);
    assert.equal(validated.success, true);
  });

  it('keeps readiness score deterministic and bounded within 0–100', () => {
    const emptyScore = computeReadinessScore([], detectVagueTerms('modern simple quickly asap affordable'));
    assert.equal(emptyScore.score, 0);

    const allConfirmed = DIMENSION_KEYS.map((key) => ({ key, status: 'CONFIRMED' }));
    const maxScore = computeReadinessScore(allConfirmed, []);
    assert.equal(maxScore.score, 100);
  });
});

describe('3, 4 & 5. Verbatim Quotation Verification & Downgrade Logic', () => {
  it('verifies valid verbatim quotes and records start/end indices', () => {
    const match = verifyVerbatimQuote('Approved budget: $4,500-$6,000', DETAILED_REQUEST);
    assert.equal(match.verified, true);
    assert.equal(typeof match.startIndex, 'number');
    assert.equal(typeof match.endIndex, 'number');
  });

  it('detects fabricated quotations and downgrades CONFIRMED claims', () => {
    const { dimensions, verificationLog, stats } = enforceEvidenceVerification(
      [
        {
          key: 'budgetRange',
          status: 'CONFIRMED',
          summary: 'Budget is $10,000',
          evidence: 'Our budget is $10,000 USD', // Fabricated! Not in VAGUE_REQUEST
        },
        {
          key: 'deadlineTimeline',
          status: 'CONFIRMED',
          summary: 'Launch next Friday',
          evidence: '', // Missing quote!
        },
        {
          key: 'designExpectations',
          status: 'UNCLEAR',
          summary: 'Wants modern site',
          evidence: 'Invented quote about Bauhaus', // Fabricated on UNCLEAR
        },
      ],
      VAGUE_REQUEST
    );

    assert.equal(stats.downgradedCount, 3);

    const budgetDim = dimensions.find((d) => d.key === 'budgetRange');
    assert.equal(budgetDim.status, 'UNCLEAR');
    assert.equal(budgetDim.evidenceVerified, false);
    assert.equal(budgetDim.evidence, '');
    assert.equal(budgetDim.downgradedFrom, 'CONFIRMED');

    const deadlineDim = dimensions.find((d) => d.key === 'deadlineTimeline');
    assert.equal(deadlineDim.status, 'MISSING');
    assert.equal(deadlineDim.evidenceVerified, false);

    const designDim = dimensions.find((d) => d.key === 'designExpectations');
    assert.equal(designDim.status, 'UNCLEAR');
    assert.equal(designDim.evidence, '');
    assert.equal(designDim.evidenceVerified, false);

    const downgradedLogs = verificationLog.filter((l) => l.action === 'DOWNGRADED');
    assert.equal(downgradedLogs.length, 3);
  });
});

describe('8. Empty Input & Malformed Data Handling', () => {
  it('handles empty, null, and malformed inputs gracefully', () => {
    assert.equal(normalizeTextInput(null).isEmpty, true);
    assert.equal(normalizeTextInput(undefined).isEmpty, true);
    assert.equal(normalizeTextInput('   \n\t  ').isEmpty, true);
    assert.deepEqual(detectVagueTerms(''), []);
    assert.deepEqual(detectVagueTerms(12345), []);

    const verified = enforceEvidenceVerification(null, null);
    assert.equal(verified.dimensions.length, 10);
    assert.equal(verified.stats.missingCount, 10);

    const tooShort = AnalysisRequestSchema.safeParse({ rawText: 'hi', channel: 'WhatsApp' });
    assert.equal(tooShort.success, false);

    const emptyPatch = BriefPatchSchema.safeParse({});
    assert.equal(emptyPatch.success, false);
  });
});

describe('9. Analysis Title Regression', () => {
  it('preserves and updates brief title cleanly via BriefPatchSchema', () => {
    const patch = BriefPatchSchema.safeParse({
      title: 'SpiceRoute Ordering Platform',
      brief: { title: 'SpiceRoute Ordering Platform', notes: 'Confirmed 2 outlets' },
    });
    assert.equal(patch.success, true);
    assert.equal(patch.data.title, 'SpiceRoute Ordering Platform');
    assert.equal(patch.data.brief.title, 'SpiceRoute Ordering Platform');

    const emptyTitlePatch = BriefPatchSchema.safeParse({ title: '' });
    assert.equal(emptyTitlePatch.success, false);
  });
});

describe('10. Persistence & REST API Integration', () => {
  it('supports full CRUD lifecycle via db.js in-memory store without MongoDB', async () => {
    const sampleId = 'test-brief-crud-001';
    const now = new Date().toISOString();
    const record = {
      id: sampleId,
      title: 'CRUD Test Brief',
      channel: 'Email',
      rawText: DETAILED_REQUEST,
      readinessScore: 88,
      createdAt: now,
      updatedAt: now,
    };

    const saved = await saveBrief(record);
    assert.equal(saved.storage, 'memory');
    assert.equal(saved.record.id, sampleId);

    const listed = await listBriefs(20);
    assert.ok(listed.items.some((b) => b.id === sampleId));

    const fetched = await getBriefById(sampleId);
    assert.equal(fetched.item?.title, 'CRUD Test Brief');

    const updated = await updateBrief(sampleId, { title: 'CRUD Test Brief Updated' });
    assert.equal(updated.item?.title, 'CRUD Test Brief Updated');

    const removed = await deleteBrief(sampleId);
    assert.equal(removed.deleted, true);

    const afterDelete = await getBriefById(sampleId);
    assert.equal(afterDelete.item, null);
  });

  it('runs Express REST API integration when analyzer modules are present', async (t) => {
    const fallbackPath = path.resolve(__dirname, '../server/lib/fallbackAnalyzer.js');
    const geminiPath = path.resolve(__dirname, '../server/lib/geminiAnalyzer.js');

    if (!fs.existsSync(fallbackPath) || !fs.existsSync(geminiPath)) {
      t.skip('M3 analyzer modules (fallbackAnalyzer.js / geminiAnalyzer.js) not yet merged in this branch.');
      return;
    }

    const { createApp } = await import('../server/app.js');
    const app = createApp();
    const server = app.listen(0);
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      const healthRes = await fetch(`${baseUrl}/api/health`);
      assert.equal(healthRes.status, 200);
      const health = await healthRes.json();
      assert.equal(health.ok, true);

      const analyzeRes = await fetch(`${baseUrl}/api/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rawText: DETAILED_REQUEST, channel: 'Teams' }),
      });
      assert.equal(analyzeRes.status, 200);
      const analyzed = await analyzeRes.json();
      assert.ok(analyzed.data?.id);

      const id = analyzed.data.id;
      const patchRes = await fetch(`${baseUrl}/api/briefs/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Updated API Brief Title' }),
      });
      assert.equal(patchRes.status, 200);

      const delRes = await fetch(`${baseUrl}/api/briefs/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      assert.equal(delRes.status, 200);
    } finally {
      server.close();
    }
  });
});
