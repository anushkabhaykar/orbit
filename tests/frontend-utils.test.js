import test from 'node:test';
import assert from 'node:assert/strict';
import { getInitialMockAnalyses } from '../src/data/mockAnalyses.js';
import { resolveQuestionAnalysis, computeClarityScore } from '../src/utils/questionResolver.js';
import {
  formatClarityBand,
  formatConfidenceLabel,
  formatQuestionsForCopy,
  buildBriefMarkdown,
  slugify,
  stripMarkdown,
} from '../src/utils/formatters.js';
import { validateDocumentFile, validateImageFile, validateRequestInput, validateQuestionText } from '../src/utils/validators.js';
import { normalizeApiError } from '../src/services/apiClient.js';
import { runClientMockAnalysis } from '../src/utils/mockAnalyzer.js';
import { DEFAULT_THEME, STORAGE_KEYS } from '../src/data/constants.js';
import { applyTheme, getStartupTheme, resetStartupTheme } from '../src/utils/theme.js';

test('resolveQuestionAnalysis promotes dimension and boosts clarity score', () => {
  const [brief] = getInitialMockAnalyses();
  const initialScore = brief.clarityScore;
  const targetQ = brief.questions.find((q) => q.dimension === 'Budget Range');
  assert.ok(targetQ, 'Expected Budget Range question');

  const { updatedBrief, scoreDelta, matchedDimension } = resolveQuestionAnalysis(
    brief,
    targetQ.id,
    { answer: '$3,500–$5,000 approved', status: 'resolved' }
  );

  assert.equal(matchedDimension, 'Budget Range');
  assert.ok(scoreDelta > 0, `Expected positive score delta, got ${scoreDelta}`);
  assert.ok(updatedBrief.clarityScore > initialScore);

  const budgetDim = updatedBrief.dimensions.find((d) => d.name === 'Budget Range');
  assert.equal(budgetDim.status, 'confirmed');
  assert.equal(budgetDim.extractedValue, '$3,500–$5,000 approved');
  assert.ok(
    updatedBrief.briefSections.some((s) => s.id === 'sec-resolved-decisions'),
    'Expected resolved decisions brief section'
  );
});

test('resolveQuestionAnalysis reopens resolved question cleanly', () => {
  const [brief] = getInitialMockAnalyses();
  const q = brief.questions[0];
  const resolved = resolveQuestionAnalysis(brief, q.id, {
    answer: 'Home, Services, Contact',
    status: 'resolved',
  });
  const reopened = resolveQuestionAnalysis(resolved.updatedBrief, q.id, {
    answer: '',
    status: 'open',
  });
  const reopenedQ = reopened.updatedBrief.questions.find((item) => item.id === q.id);
  assert.equal(reopenedQ.status, 'open');
  assert.equal(reopenedQ.answer, '');
});

test('formatters produce consistent outputs', () => {
  assert.equal(formatConfidenceLabel(90), 'High');
  assert.equal(formatConfidenceLabel(55), 'Medium');
  assert.equal(formatConfidenceLabel(20), 'Low');
  assert.equal(formatClarityBand(85).tone, 'confirmed');
  assert.equal(formatClarityBand(60).tone, 'unclear');
  assert.equal(formatClarityBand(30).tone, 'missing');
  assert.equal(slugify('SpiceRoute Ordering Platform!'), 'spiceroute-ordering-platform');
  assert.equal(stripMarkdown('**Hello** *World*'), 'Hello World');

  const [brief] = getInitialMockAnalyses();
  const copyBlock = formatQuestionsForCopy(brief.title, brief.questions.slice(0, 2));
  assert.match(copyBlock, /\[P0\]/);
  const md = buildBriefMarkdown(brief);
  assert.match(md, /^# Consulting Studio Business Website/);
});

test('validators catch invalid inputs accurately', () => {
  assert.ok(validateRequestInput({ rawText: '' }));
  assert.ok(validateRequestInput({ rawText: 'hi' }));
  assert.equal(validateRequestInput({ rawText: 'Build a landing page' }), null);
  assert.equal(validateRequestInput({ rawText: '', imageBase64: 'data:image/png;base64,abc' }), null);
  assert.ok(validateQuestionText('No'));
  assert.equal(validateQuestionText('What is your target launch date?'), null);
});

test('runClientMockAnalysis handles custom unstructured text', () => {
  const result = runClientMockAnalysis({
    rawText: 'Need a modern web app with Stripe checkout and Vercel hosting ASAP. Budget around $5,000.',
    channel: 'Slack',
    projectHint: 'Custom Portal',
  });
  assert.equal(result.title, 'Custom Portal');
  assert.equal(result.dimensions.length, 10);
  assert.ok(result.vagueTerms.some((t) => t.phrase === 'modern'));
  assert.equal(result.clarityScore, computeClarityScore(result.dimensions, result.questions));
});

test('global theme defaults to light mode and clears stale dark settings on startup', () => {
  assert.equal(DEFAULT_THEME, 'light');
  assert.equal(getStartupTheme(), 'light');

  const classSet = new Set(['dark']);
  const mockDoc = {
    documentElement: {
      classList: {
        toggle: (cls, force) => {
          if (force) classSet.add(cls);
          else classSet.delete(cls);
        },
      },
      dataset: { theme: 'dark' },
      style: { colorScheme: 'dark' },
    },
  };
  const store = new Map([[STORAGE_KEYS.THEME, 'dark']]);
  const mockStorage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v),
  };

  const originalWindow = globalThis.window;
  globalThis.window = {
    matchMedia: () => ({ matches: true }),
  };

  try {
    const startup = resetStartupTheme(mockStorage, mockDoc);
    assert.equal(startup, 'light');
    assert.equal(classSet.has('dark'), false);
    assert.equal(mockDoc.documentElement.dataset.theme, 'light');
    assert.equal(mockDoc.documentElement.style.colorScheme, 'light');
    assert.equal(store.get(STORAGE_KEYS.THEME), 'light');

    // In-session toggle can temporarily apply dark and return to light cleanly
    assert.equal(applyTheme('dark', mockDoc), 'dark');
    assert.equal(classSet.has('dark'), true);
    assert.equal(mockDoc.documentElement.dataset.theme, 'dark');
    assert.equal(applyTheme('light', mockDoc), 'light');
    assert.equal(classSet.has('dark'), false);
  } finally {
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
  }
});

test('workspace opens without user login/signup while preserving protected Admin Portal & Admin button', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');

  // Obsolete normal-user auth files removed
  assert.equal(fs.existsSync(path.resolve('src/components/AuthGate.jsx')), false);
  assert.equal(fs.existsSync(path.resolve('server/routes/auth.js')), false);

  const appSrc = fs.readFileSync(path.resolve('src/App.jsx'), 'utf8');
  assert.equal(appSrc.includes('AuthGate'), false);
  assert.equal(appSrc.includes('RequireAuth'), false);
  assert.match(appSrc, /path="\/"\s+element=\{<WorkspaceView/);
  assert.match(appSrc, /path="\/workspace"\s+element=\{<WorkspaceView/);
  assert.match(appSrc, /<RequireAdmin>\s*<AdminLayout \/>\s*<\/RequireAdmin>/);

  const navSrc = fs.readFileSync(path.resolve('src/components/Navbar.jsx'), 'utf8');
  assert.match(navSrc, /aria-label="Admin Portal"/);
  assert.equal(navSrc.includes('user?.role === \'admin\''), false);

  const adminLoginSrc = fs.readFileSync(path.resolve('src/pages/admin/AdminLoginPage.jsx'), 'utf8');
  assert.match(adminLoginSrc, /Back to Workspace/);
  assert.equal(adminLoginSrc.includes('Create Account'), false);
});

test('normalizeApiError never returns [object Object] for arrays, Pydantic details, or nested errors', () => {
  assert.equal(
    normalizeApiError([
      { type: 'string_too_short', loc: ['body', 'combinedText'], msg: 'Value error, Minimum 5 chars required' },
    ]),
    'Minimum 5 chars required'
  );
  assert.equal(
    normalizeApiError({ detail: [{ msg: 'Unsupported image format. Upload PNG, JPG, or WEBP.' }] }),
    'Unsupported image format. Upload PNG, JPG, or WEBP.'
  );
  assert.equal(
    normalizeApiError({ error: { message: 'Gemini quota exceeded' } }),
    'Gemini quota exceeded'
  );
  assert.equal(normalizeApiError('[object Object]', 'Friendly fallback'), 'Friendly fallback');
  assert.equal(normalizeApiError({}, 'Friendly fallback'), 'Friendly fallback');
});

test('image and document validators support PNG, JPG, WEBP, GIF, SVG and reject empty/invalid/oversized files', () => {
  assert.equal(validateImageFile({ name: 'shot.png', type: 'image/png', size: 1024 }), null);
  assert.equal(validateImageFile({ name: 'shot.jpg', type: 'image/jpeg', size: 1024 }), null);
  assert.equal(validateImageFile({ name: 'shot.webp', type: 'image/webp', size: 1024 }), null);
  assert.equal(validateImageFile({ name: 'wireframe.svg', type: 'image/svg+xml', size: 1024 }), null);
  assert.match(validateImageFile({ name: 'empty.png', type: 'image/png', size: 0 }), /empty/i);
  assert.match(validateImageFile({ name: 'bad.bmp', type: 'image/bmp', size: 500 }), /Unsupported/);
  assert.match(validateImageFile({ name: 'huge.png', type: 'image/png', size: 6 * 1024 * 1024 }), /5 MB/);
  assert.equal(validateDocumentFile({ name: 'diagram.svg', type: 'image/svg+xml', size: 512 }), null);
});
