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
import { validateRequestInput, validateQuestionText } from '../src/utils/validators.js';
import { runClientMockAnalysis } from '../src/utils/mockAnalyzer.js';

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
