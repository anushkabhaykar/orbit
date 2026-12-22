import { findMockAnalysisByTextOrHint } from '../data/mockAnalyses.js';
import { computeClarityScore } from './questionResolver.js';

const VAGUE_PATTERNS = [
  { term: 'modern', reason: 'Subjective aesthetic descriptor without concrete references.' },
  { term: 'clean', reason: 'Broad layout adjective open to multiple interpretations.' },
  { term: 'asap', reason: 'Unbounded urgency with no calendar deadline.' },
  { term: 'quickly', reason: 'Relative timeline phrase; anchor to a real launch date.' },
  { term: 'etc', reason: 'Open-ended scope tail that can conceal extra features.' },
  { term: 'user-friendly', reason: 'Unmeasurable UX goal without user flow benchmarks.' },
  { term: 'scalable', reason: 'Requires concrete concurrency or data-volume targets.' },
  { term: 'bug-free', reason: 'Define supported browsers and severity-1 QA criteria instead.' },
  { term: 'cheap', reason: 'No numerical budget range defined.' },
  { term: 'simple', reason: 'Often masks hidden complexity unless features are enumerated.' },
];

function extractSentenceContaining(text, regex) {
  const parts = String(text).split(/(?<=[.!?])\s+|\n+/);
  const match = parts.find((p) => regex.test(p));
  return match ? match.trim().slice(0, 140) : '';
}

/**
 * Deterministic client-side Zero-Assumption Rule Engine.
 * Used as a seamless offline/demo fallback when the backend API is unreachable.
 */
export function runClientMockAnalysis({ rawText = '', channel = 'WhatsApp', projectHint = '' }) {
  const existing = findMockAnalysisByTextOrHint(rawText, projectHint);
  if (existing) {
    const now = new Date().toISOString();
    return {
      ...existing,
      id: `brief-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      channel: channel || existing.channel,
      title: projectHint?.trim() || existing.title,
      createdAt: now,
      updatedAt: now,
    };
  }

  const text = String(rawText || '').trim();
  const lower = text.toLowerCase();
  const now = new Date().toISOString();

  const hasBudget = /[$₹€£]\s?[\d,]+|budget/i.test(text);
  const hasDeadline = /\b(week|weeks|month|months|day|days|deadline|launch|june|july|aug|sept|oct|nov|dec|jan|feb|mar|apr|may|202\d)\b/i.test(text);
  const hasPages = /\b(page|pages|screen|screens|home|about|contact|dashboard|menu|checkout|login|admin)\b/i.test(text);
  const hasFeatures = /\b(form|payment|stripe|razorpay|upi|auth|login|search|filter|export|api|chat|booking|notification|cart|wishlist)\b/i.test(text);
  const hasDesign = /\b(figma|logo|brand|theme|modern|clean|minimal|dark mode|mobile-friendly|responsive)\b/i.test(text);
  const hasContent = /\b(copy|photo|photos|photography|content|text|images|provide|assets)\b/i.test(text);
  const hasHosting = /\b(vercel|netlify|aws|shopify|wordpress|domain|dns|host|hosted|hosting)\b/i.test(text);
  const hasRevisions = /\b(revision|revisions|round|rounds|feedback|iterations)\b/i.test(text);
  const hasAcceptance = /\b(lighthouse|qa|test|tested|sign-off|browser|safari|chrome|criteria|wcag)\b/i.test(text);

  const vagueTerms = VAGUE_PATTERNS.filter((p) => lower.includes(p.term)).map((p) => ({
    phrase: p.term,
    reason: p.reason,
    suggestion: `Clarify "${p.term}" with measurable examples or concrete acceptance criteria.`,
  }));

  const makeDim = (id, name, found, quoteRegex, valueIfFound, missingReason, uncertain = false) => {
    const quote = found ? extractSentenceContaining(text, quoteRegex) : '';
    const status = found ? (uncertain ? 'unclear' : 'confirmed') : 'missing';
    return {
      id,
      name,
      status,
      confidence: status === 'confirmed' ? 88 : status === 'unclear' ? 52 : 10,
      extractedValue: found ? valueIfFound : 'To Be Confirmed',
      quote,
      reasoning: found
        ? uncertain
          ? `Mentioned in message, but requires measurable clarification.`
          : `Explicitly referenced in the source message.`
        : missingReason,
    };
  };

  const dimensions = [
    {
      id: 'dim-channel',
      name: 'Channel',
      status: 'confirmed',
      confidence: 98,
      extractedValue: `${channel} intake`,
      quote: text.slice(0, 90),
      reasoning: `Submitted via ${channel}. Confirm preferred sign-off channel.`,
    },
    makeDim('dim-pages', 'Pages / Screens', hasPages, /\b(page|pages|screen|screens|home|about|contact|dashboard|menu|checkout|login|admin)\b/i, 'Pages/screens referenced in message', 'No explicit sitemap or screen count stated.', true),
    makeDim('dim-features', 'Required Features', hasFeatures, /\b(form|payment|stripe|razorpay|upi|auth|login|search|filter|export|api|chat|booking|notification|cart|wishlist)\b/i, 'Interactive features referenced', 'No specific functional capabilities listed.', lower.includes('etc')),
    makeDim('dim-design', 'Design Expectations', hasDesign, /\b(figma|logo|brand|theme|modern|clean|minimal|dark mode|mobile-friendly|responsive)\b/i, 'Style/design preferences noted', 'No brand guidelines or design references provided.', !lower.includes('figma')),
    makeDim('dim-content', 'Content Provider', hasContent, /\b(copy|photo|photos|photography|content|text|images|provide|assets)\b/i, 'Content assets mentioned', 'Ownership of copy, images, and brand assets is unstated.'),
    makeDim('dim-budget', 'Budget Range', hasBudget, /[$₹€£]\s?[\d,]+|budget/i, 'Budget indicator detected', 'No approved budget range provided.', !/[$₹€£]\s?[\d,]+/.test(text)),
    makeDim('dim-deadline', 'Deadline', hasDeadline, /\b(week|weeks|month|months|day|days|deadline|launch|june|july|aug|sept|oct|nov|dec|jan|feb|mar|apr|may|202\d)\b/i, 'Timeline cue detected', 'No target launch date specified.', !/202\d/.test(text)),
    makeDim('dim-hosting', 'Hosting & Domain', hasHosting, /\b(vercel|netlify|aws|shopify|wordpress|domain|dns|host|hosted|hosting)\b/i, 'Platform/hosting mentioned', 'Hosting provider and domain ownership not specified.'),
    makeDim('dim-revisions', 'Revisions', hasRevisions, /\b(revision|revisions|round|rounds|feedback|iterations)\b/i, 'Revision expectations stated', 'Number of included revision rounds is unstated.'),
    makeDim('dim-acceptance', 'Acceptance Criteria', hasAcceptance, /\b(lighthouse|qa|test|tested|sign-off|browser|safari|chrome|criteria|wcag)\b/i, 'QA/acceptance targets mentioned', 'No measurable sign-off or QA criteria defined.'),
  ];

  const questions = dimensions
    .filter((d) => d.status !== 'confirmed')
    .map((d, i) => ({
      id: `q-auto-${Date.now()}-${i}`,
      priority: ['Budget Range', 'Deadline', 'Pages / Screens', 'Required Features'].includes(d.name)
        ? 'high'
        : ['Content Provider', 'Design Expectations'].includes(d.name)
        ? 'medium'
        : 'low',
      dimension: d.name,
      text: `Could you clarify your exact expectations for ${d.name.toLowerCase()}?`,
      whyItMatters: d.reasoning,
      answer: '',
      status: 'open',
    }));

  const clarityScore = computeClarityScore(dimensions, questions);
  const title =
    projectHint?.trim() ||
    text.replace(/^Subject:\s*/i, '').split(/[.!?\n]/)[0].slice(0, 48).trim() ||
    'Untitled Project Brief';

  return {
    id: `brief-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title,
    channel,
    engineMode: 'rule-based',
    clarityScore,
    createdAt: now,
    updatedAt: now,
    rawText: text,
    summary: `Analyzed ${text.length} characters from ${channel}. Found ${dimensions.filter((d) => d.status === 'confirmed').length} confirmed dimensions, ${dimensions.filter((d) => d.status === 'unclear').length} unclear items, and ${dimensions.filter((d) => d.status === 'missing').length} missing decisions requiring clarification.`,
    vagueTerms,
    dimensions,
    briefSections: [
      {
        id: 'sec-overview',
        title: 'Project Overview',
        content: `Initial structured brief generated from the client's **${channel}** request. Original message is preserved verbatim in the Evidence Map.`,
      },
      {
        id: 'sec-raw-summary',
        title: 'Original Request Snapshot',
        content: `> ${text.slice(0, 420)}${text.length > 420 ? '…' : ''}`,
      },
      {
        id: 'sec-open-items',
        title: 'Items To Be Confirmed',
        content: dimensions
          .filter((d) => d.status !== 'confirmed')
          .map((d) => `- **${d.name}:** ${d.extractedValue}`)
          .join('\n') || '- All 10 dimensions confirmed!',
      },
    ],
    deliverables: [
      { id: `d-${Date.now()}-1`, title: 'Review and confirm all open client questions', category: 'Discovery', owner: 'PM + Client', done: false, sourceQuote: '' },
      { id: `d-${Date.now()}-2`, title: 'Lock final scope, pages, and feature checklist', category: 'Planning', owner: 'PM + Client', done: false, sourceQuote: '' },
      { id: `d-${Date.now()}-3`, title: 'Deliver design mockups for sign-off', category: 'Design', owner: 'Design Team', done: false, sourceQuote: '' },
      { id: `d-${Date.now()}-4`, title: 'Implement approved features and responsive UI', category: 'Development', owner: 'Engineering', done: false, sourceQuote: '' },
      { id: `d-${Date.now()}-5`, title: 'Run QA checks and collect final client approval', category: 'QA', owner: 'QA + Client', done: false, sourceQuote: '' },
    ],
    questions,
    pipelineTrace: [
      { step: '01 Input Capture', status: 'ok', detail: `Captured ${text.length} characters from ${channel}.` },
      { step: '02 Requirement Extraction', status: 'ok', detail: 'Evaluated all 10 ORBIT dimensions locally.' },
      { step: '03 Ambiguity Scan', status: vagueTerms.length ? 'adjusted' : 'ok', detail: `Detected ${vagueTerms.length} vague terms.` },
      { step: '04 Quote Verification', status: 'ok', detail: 'Source quotes matched against raw request.' },
      { step: '05 Brief Synthesis', status: 'ok', detail: `Generated ${questions.length} prioritized questions and 5 starter deliverables.` },
    ],
  };
}
