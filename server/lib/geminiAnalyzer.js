import crypto from 'node:crypto';
import {
  CORE_DIMENSIONS,
  ChannelSchema,
  GeminiRawOutputSchema,
  AnalysisResultSchema,
  VagueTermSchema,
} from './schemas.js';
import {
  normalizeTextInput,
  detectVagueTerms,
  enforceEvidenceVerification,
  computeReadinessScore,
} from './evidence.js';
import { computeDimensionCoverage } from './fallbackAnalyzer.js';

const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';
const GEMINI_TIMEOUT_MS = 30000;
const SUPPORTED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

const DEFAULT_QUICK_OPTIONS = {
  channel: ['Email thread', 'Slack / Teams channel', 'Weekly call + written summary'],
  pagesScreens: ['1–3 core pages (Landing)', '4–6 pages (Standard site/app)', '7+ pages / full app'],
  requiredFeatures: ['Core info + Contact form', 'Auth + Dashboard + Payments', 'Custom workflow'],
  designExpectations: ['Figma mockups ready', 'Brand kit only', 'Need full UI/UX design'],
  contentProvider: ['Client provides all copy & media', 'Client media + agency copy', 'Agency handles all'],
  budgetRange: ['Under $2,000 / ₹1.5L', '$2,000–$5,000 / ₹1.5L–₹4L', '$5,000+ / ₹4L+'],
  deadlineTimeline: ['2–4 weeks', '4–8 weeks', 'Flexible / phased delivery'],
  hostingDomain: ['Vercel / Netlify + existing domain', 'AWS / Cloud VPS', 'Need hosting & domain setup'],
  revisions: ['2 revision rounds', '3 revision rounds', 'Time-and-materials after 1st draft'],
  acceptanceCriteria: ['Desktop + Mobile Chrome/Safari', 'Lighthouse 90+ & WCAG AA', 'Custom UAT checklist'],
};

/**
 * Strip optional Markdown code fences (```json ... ```) around JSON responses.
 *
 * @param {string} text
 * @returns {string}
 */
export function stripMarkdownFences(text) {
  if (typeof text !== 'string') return '';
  let cleaned = text.trim();
  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json|JSON)?\s*\r?\n?/, '').replace(/\r?\n?```\s*$/, '');
  }
  return cleaned.trim();
}

/**
 * Parse and validate base64 screenshot payloads (supports raw base64 or data URLs).
 */
function parseImagePayload(imageBase64, imageMimeType) {
  if (!imageBase64 || typeof imageBase64 !== 'string' || !imageBase64.trim()) {
    return null;
  }

  let base64Data = imageBase64.trim();
  let mimeType = imageMimeType;

  const dataUrlMatch = base64Data.match(/^data:([^;]+);base64,(.+)$/i);
  if (dataUrlMatch) {
    mimeType = mimeType || dataUrlMatch[1].toLowerCase();
    base64Data = dataUrlMatch[2].trim();
  }

  const resolvedMime = (mimeType || 'image/png').toLowerCase();
  if (!SUPPORTED_IMAGE_MIMES.has(resolvedMime)) {
    throw new Error(`Unsupported screenshot MIME type "${resolvedMime}". Use PNG, JPEG, WEBP, or GIF.`);
  }

  const compact = base64Data.replace(/\s+/g, '');
  if (compact.length < 16 || !/^[A-Za-z0-9+/=]+$/.test(compact)) {
    throw new Error('Invalid Base64 image payload provided.');
  }

  return {
    mimeType: resolvedMime,
    data: compact,
  };
}

/**
 * Build ORBIT's Zero-Assumption system prompt for Gemini 2.5 Flash.
 */
export function buildGeminiSystemPrompt() {
  const dimensionSpecs = CORE_DIMENSIONS.map(
    (d, i) => `${i + 1}. "${d.key}" (${d.label}): ${d.description}`
  ).join('\n');

  return [
    'You are ORBIT, a strict Zero-Assumption Requirement Analyst for software & digital agencies.',
    'Analyze the client request (and any attached message screenshot from WhatsApp, Email, Slack, Teams, or Notes).',
    '',
    'ZERO-ASSUMPTION RULES (CRITICAL):',
    '1. NEVER invent, guess, or infer: project budget, deadlines, number of pages/screens, technology stack, hosting provider, revision count, content ownership, or acceptance criteria.',
    '2. Classify each of the 10 dimensions strictly as:',
    '   - "CONFIRMED": Explicitly stated with unambiguous detail AND backed by an exact verbatim substring quote.',
    '   - "UNCLEAR": Mentioned vaguely, ambiguously, or subjectively (e.g. "modern", "affordable", "ASAP", "a few pages", "like Uber", "etc.").',
    '   - "MISSING": Absent from the source message. Use "To Be Confirmed" in summaries when absent.',
    '3. EVERY "CONFIRMED" or "UNCLEAR" dimension MUST include "evidence" containing an EXACT character-for-character verbatim substring copied from the source text (or from "extractedText" when reading a screenshot). NEVER paraphrase or fabricate quotes.',
    '4. If a screenshot is attached, transcribe ALL visible text accurately into "extractedText" first, then quote verbatim from that exact transcription or the typed text.',
    '5. For every clarification question, include why it matters plus 2-3 quick answer options inside "reason".',
    '6. Separate deliverables into "Confirmed Deliverable: ..." (status "CONFIRMED") and "Clarification Task: ..." (status "BLOCKED" or "PROPOSED").',
    '',
    'EVALUATE ALL 10 CANONICAL DIMENSIONS:',
    dimensionSpecs,
    '',
    'REQUIRED JSON OUTPUT STRUCTURE (return ONLY valid JSON, no prose outside JSON):',
    '{',
    '  "title": "Concise, descriptive project title (never generic if domain/business is named)",',
    '  "overview": "Factual 1-2 sentence summary using only stated facts (no invented scope)",',
    '  "targetAudience": "Explicitly stated target audience, or \\"To Be Confirmed\\"",',
    '  "extractedText": "Exact visible text transcribed from screenshot if an image was provided, otherwise omit or empty string",',
    '  "dimensions": [',
    '    {',
    '      "key": "one of the 10 canonical keys above",',
    '      "status": "CONFIRMED | UNCLEAR | MISSING",',
    '      "summary": "Factual summary or \\"To Be Confirmed\\" if MISSING",',
    '      "evidence": "Exact verbatim substring from source text (empty string if MISSING)",',
    '      "clarificationNeeded": "Specific gap to ask the client if UNCLEAR or MISSING"',
    '    }',
    '  ],',
    '  "vagueTerms": [',
    '    {',
    '      "term": "Short label",',
    '      "matchedText": "Exact phrase in source",',
    '      "riskLevel": "HIGH | MEDIUM | LOW",',
    '      "explanation": "Why this phrase is ambiguous",',
    '      "suggestedClarification": "Actionable clarification question",',
    '      "dimensionKey": "optional canonical dimension key"',
    '    }',
    '  ],',
    '  "questions": [',
    '    {',
    '      "dimensionKey": "canonical dimension key",',
    '      "priority": "HIGH | MEDIUM | LOW",',
    '      "question": "Practical client question",',
    '      "reason": "Why it matters. Quick options: Option A | Option B | Option C"',
    '    }',
    '  ],',
    '  "deliverables": [',
    '    {',
    '      "title": "Confirmed Deliverable: ... OR Clarification Task: ...",',
    '      "description": "Scope or clarification detail",',
    '      "status": "CONFIRMED | PROPOSED | BLOCKED",',
    '      "dimensionKey": "canonical dimension key"',
    '    }',
    '  ]',
    '}',
  ].join('\n');
}

/**
 * Call the official Google Gemini REST API (generateContent).
 * Key is passed via x-goog-api-key header so it never appears in request URLs.
 */
async function callGeminiRestApi({ apiKey, model, systemPrompt, parts }) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent`;

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify({
      system_instruction: {
        parts: [{ text: systemPrompt }],
      },
      contents: [
        {
          role: 'user',
          parts,
        },
      ],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json',
      },
    }),
    signal: AbortSignal.timeout(GEMINI_TIMEOUT_MS),
  });

  if (!response.ok) {
    const errBody = await response.text().catch(() => '');
    const safeSnippet = errBody.replace(/AIza[0-9A-Za-z_-]+/g, '[REDACTED]').slice(0, 240);
    throw new Error(`Gemini API HTTP ${response.status}: ${safeSnippet || response.statusText}`);
  }

  const payload = await response.json();
  const candidateText =
    payload?.candidates?.[0]?.content?.parts
      ?.map((p) => p?.text || '')
      .join('')
      .trim() || '';

  if (!candidateText) {
    throw new Error('Gemini API returned an empty candidate response.');
  }

  return candidateText;
}

/**
 * Combine rule-based vague terms (M4 detectVagueTerms) with Gemini-detected vague terms
 * and extra analogy/unbounded patterns without duplicates.
 */
function mergeVagueTerms(ruleTerms, geminiTerms, sourceText) {
  const merged = [...ruleTerms];
  const seen = new Set(ruleTerms.map((v) => v.term.toLowerCase()));

  const extraChecks = [
    {
      term: 'Like [Reference]',
      pattern:
        /\b(?:kinda\s+|sort\s+of\s+|just\s+)?like\s+(?:[Uu]ber|[Aa]irbnb|[Aa]mazon|[Ss]hopify|[Nn]etflix|[Ii]nstagram|[Ww]hats[Aa]pp|[Nn]otion|[Ll]inear|[Ss]potify|[Zz]omato|[Ss]wiggy|[Ff]lipkart|[A-Z][a-zA-Z0-9]{2,})\b/g,
      riskLevel: 'HIGH',
      explanation: 'Referencing another app ("like X") leaves exact scope and features ambiguous.',
      suggestedClarification: 'Ask which specific workflows from that reference app are required.',
      dimensionKey: 'requiredFeatures',
    },
    {
      term: 'And more',
      pattern: /\band\s+more\b/gi,
      riskLevel: 'HIGH',
      explanation: '"And more" implies unbounded additional scope.',
      suggestedClarification: 'Ask the client to list every remaining item explicitly.',
      dimensionKey: 'requiredFeatures',
    },
  ];

  for (const check of extraChecks) {
    const matches = sourceText.match(new RegExp(check.pattern.source, check.pattern.flags));
    if (matches && matches.length > 0 && !seen.has(check.term.toLowerCase())) {
      seen.add(check.term.toLowerCase());
      seen.add(matches[0].toLowerCase());
      merged.push({
        term: `"${matches[0]}"`,
        matchedText: matches[0],
        riskLevel: check.riskLevel,
        explanation: check.explanation,
        suggestedClarification: check.suggestedClarification,
        occurrences: matches.length,
        dimensionKey: check.dimensionKey,
      });
    }
  }

  if (Array.isArray(geminiTerms)) {
    for (const item of geminiTerms) {
      const parsed = VagueTermSchema.safeParse(item);
      if (!parsed.success) continue;
      const vt = parsed.data;
      const termKey = vt.term.toLowerCase();
      const matchKey = (vt.matchedText || '').toLowerCase();
      if (seen.has(termKey) || (matchKey && seen.has(matchKey))) continue;
      if (vt.matchedText && !sourceText.toLowerCase().includes(vt.matchedText.toLowerCase())) {
        continue;
      }
      seen.add(termKey);
      if (matchKey) seen.add(matchKey);
      merged.push(vt);
    }
  }

  const riskOrder = { HIGH: 0, MEDIUM: 1, LOW: 2 };
  merged.sort((a, b) => (riskOrder[a.riskLevel] ?? 2) - (riskOrder[b.riskLevel] ?? 2));
  return merged;
}

/**
 * Ensure prioritized client questions cover every UNCLEAR and MISSING dimension
 * (including any dimension downgraded during evidence verification).
 */
function buildVerifiedQuestions(geminiQuestions, verifiedDimensions) {
  const priorityOrder = { HIGH: 0, MEDIUM: 1, LOW: 2 };
  const weightByKey = new Map(CORE_DIMENSIONS.map((d) => [d.key, d.weight]));
  const dimByKey = new Map(verifiedDimensions.map((d) => [d.key, d]));

  const questions = [];
  const coveredKeys = new Set();

  for (const q of geminiQuestions || []) {
    const dim = q.dimensionKey ? dimByKey.get(q.dimensionKey) : null;
    if (dim && dim.status === 'CONFIRMED') continue;
    if (q.dimensionKey) coveredKeys.add(q.dimensionKey);

    const fallbackOpts = q.dimensionKey ? DEFAULT_QUICK_OPTIONS[q.dimensionKey] : null;
    let reasonText = q.reason || dim?.clarificationNeeded || '';
    if (fallbackOpts && !/quick options:/i.test(reasonText)) {
      reasonText = `${reasonText ? `${reasonText} ` : ''}Quick options: ${fallbackOpts.join(' | ')}`;
    }

    questions.push({
      id: `q-${q.dimensionKey || 'general'}-${questions.length + 1}`,
      dimensionKey: q.dimensionKey,
      dimensionLabel: dim?.label,
      priority: dim?.downgradedFrom === 'CONFIRMED' ? 'HIGH' : q.priority || 'MEDIUM',
      question: q.question,
      reason: reasonText,
      resolved: false,
      answer: '',
    });
  }

  for (const dim of verifiedDimensions) {
    if (dim.status === 'CONFIRMED' || coveredKeys.has(dim.key)) continue;
    const priority =
      ['budgetRange', 'deadlineTimeline', 'pagesScreens', 'requiredFeatures'].includes(dim.key) ||
      dim.downgradedFrom === 'CONFIRMED'
        ? 'HIGH'
        : ['designExpectations', 'contentProvider', 'hostingDomain'].includes(dim.key)
        ? 'MEDIUM'
        : 'LOW';

    const opts = DEFAULT_QUICK_OPTIONS[dim.key] || [];
    const baseReason =
      dim.clarificationNeeded || `Clarifying ${dim.label.toLowerCase()} prevents scope ambiguity.`;
    const reason = opts.length > 0 ? `${baseReason} Quick options: ${opts.join(' | ')}` : baseReason;

    questions.push({
      id: `q-${dim.key}-${questions.length + 1}`,
      dimensionKey: dim.key,
      dimensionLabel: dim.label,
      priority,
      question: `Could you clarify your exact requirements for ${dim.label.toLowerCase()}?`,
      reason,
      resolved: false,
      answer: '',
    });
  }

  questions.sort((a, b) => {
    const pDiff = (priorityOrder[a.priority] ?? 2) - (priorityOrder[b.priority] ?? 2);
    if (pDiff !== 0) return pDiff;
    return (weightByKey.get(b.dimensionKey) ?? 0) - (weightByKey.get(a.dimensionKey) ?? 0);
  });

  return questions;
}

/**
 * Ensure deliverables stay aligned with evidence-verified dimensions and separate
 * Confirmed Deliverables from Clarification Tasks.
 */
function buildVerifiedDeliverables(geminiDeliverables, verifiedDimensions) {
  const dimByKey = new Map(verifiedDimensions.map((d) => [d.key, d]));
  const deliverables = [];
  let counter = 1;

  for (const item of geminiDeliverables || []) {
    const dim = item.dimensionKey ? dimByKey.get(item.dimensionKey) : null;
    // Never mark a deliverable CONFIRMED if its backing dimension was downgraded or missing
    let status = item.status || 'PROPOSED';
    if (status === 'CONFIRMED' && dim && dim.status !== 'CONFIRMED') {
      status = 'BLOCKED';
    }
    deliverables.push({
      id: `del-${counter++}`,
      title: item.title,
      description: item.description || '',
      status,
      ...(item.dimensionKey ? { dimensionKey: item.dimensionKey } : {}),
      included: status === 'CONFIRMED',
    });
  }

  if (deliverables.length === 0) {
    for (const dim of verifiedDimensions) {
      if (dim.status === 'CONFIRMED' && dim.key !== 'channel') {
        deliverables.push({
          id: `del-${counter++}`,
          title: `Confirmed Deliverable: ${dim.label}`,
          description: dim.summary,
          status: 'CONFIRMED',
          dimensionKey: dim.key,
          included: true,
        });
      } else if (dim.status !== 'CONFIRMED' && dim.key !== 'channel') {
        deliverables.push({
          id: `del-${counter++}`,
          title: `Clarification Task: Confirm ${dim.label}`,
          description: dim.clarificationNeeded || dim.summary,
          status: ['budgetRange', 'deadlineTimeline', 'pagesScreens', 'requiredFeatures'].includes(
            dim.key
          )
            ? 'BLOCKED'
            : 'PROPOSED',
          dimensionKey: dim.key,
          included: false,
        });
      }
    }
  }

  return deliverables;
}

/**
 * Run live Google Gemini 2.5 Flash analysis with Zero-Assumption prompt,
 * optional multimodal screenshot OCR, max 2-attempt Zod validation retry,
 * and M4 verbatim evidence verification.
 *
 * @param {{
 *   rawText?: string,
 *   channel?: string,
 *   projectHint?: string,
 *   imageBase64?: string,
 *   imageMimeType?: string
 * }} [input]
 * @returns {Promise<import('zod').infer<typeof AnalysisResultSchema>>}
 */
export async function runGeminiAnalysis({
  rawText = '',
  channel = 'WhatsApp',
  projectHint = '',
  imageBase64,
  imageMimeType,
} = {}) {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY environment variable is not set.');
  }

  const model = process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
  const safeChannel = ChannelSchema.parse(channel);
  const safeHint = typeof projectHint === 'string' ? projectHint.trim() : '';
  const typedText = typeof rawText === 'string' ? rawText.trim() : '';
  const imagePayload = parseImagePayload(imageBase64, imageMimeType);

  if (!imagePayload && typedText.length === 0) {
    throw new Error('Cannot run Gemini analysis on empty input without a screenshot.');
  }

  const systemPrompt = buildGeminiSystemPrompt();
  const baseUserPrompt = [
    `Channel: ${safeChannel}`,
    safeHint ? `Project Hint: ${safeHint}` : '',
    typedText
      ? `Client Message Text:\n"""\n${typedText}\n"""`
      : 'No typed text provided; extract all text verbatim from the attached screenshot.',
    imagePayload
      ? 'A client message screenshot is attached. Extract all visible text into "extractedText" verbatim and cite exact quotes.'
      : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const baseParts = [{ text: baseUserPrompt }];
  if (imagePayload) {
    baseParts.push({
      inline_data: {
        mime_type: imagePayload.mimeType,
        data: imagePayload.data,
      },
    });
  }

  let validatedRaw = null;
  let parsedVagueFromGemini = [];
  let attemptsUsed = 0;
  let lastErrorMessage = '';
  let lastRawResponse = '';

  // Maximum two-attempt JSON + GeminiRawOutputSchema validation loop
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    attemptsUsed = attempt;
    const parts =
      attempt === 1
        ? baseParts
        : [
            ...baseParts,
            {
              text: [
                'PREVIOUS RESPONSE FAILED VALIDATION. Fix every issue below and return ONLY valid JSON matching the required schema:',
                `Validation/Parse Error: ${lastErrorMessage}`,
                `Previous Output Snippet: ${lastRawResponse.slice(0, 600)}`,
              ].join('\n\n'),
            },
          ];

    const responseText = await callGeminiRestApi({
      apiKey,
      model,
      systemPrompt,
      parts,
    });
    lastRawResponse = responseText;

    const cleanedJson = stripMarkdownFences(responseText);
    let jsonObj;
    try {
      jsonObj = JSON.parse(cleanedJson);
    } catch (jsonErr) {
      lastErrorMessage = `Invalid JSON syntax: ${jsonErr.message}`;
      continue;
    }

    const zodCheck = GeminiRawOutputSchema.safeParse(jsonObj);
    if (!zodCheck.success) {
      lastErrorMessage = zodCheck.error.issues
        .map((issue) => `${issue.path.join('.') || 'root'}: ${issue.message}`)
        .join('; ');
      continue;
    }

    validatedRaw = zodCheck.data;
    parsedVagueFromGemini = Array.isArray(jsonObj?.vagueTerms) ? jsonObj.vagueTerms : [];
    break;
  }

  if (!validatedRaw) {
    throw new Error(
      `Gemini response failed JSON/Zod validation after 2 attempts: ${lastErrorMessage}`
    );
  }

  const extractedText = (validatedRaw.extractedText || '').trim();
  const combinedSourceText =
    typedText && extractedText
      ? `${typedText}\n\n[Extracted from Screenshot]\n${extractedText}`
      : typedText || extractedText;

  if (!combinedSourceText) {
    throw new Error('Gemini could not extract readable text from the request or screenshot.');
  }

  const { normalizedText } = normalizeTextInput(combinedSourceText);
  const ruleVagueTerms = detectVagueTerms(combinedSourceText);
  const vagueTerms = mergeVagueTerms(ruleVagueTerms, parsedVagueFromGemini, combinedSourceText);

  const { dimensions, verificationLog, stats } = enforceEvidenceVerification(
    validatedRaw.dimensions,
    combinedSourceText
  );

  const readiness = computeReadinessScore(dimensions, vagueTerms);
  const coverage = computeDimensionCoverage(dimensions);
  const questions = buildVerifiedQuestions(validatedRaw.questions, dimensions);
  const deliverables = buildVerifiedDeliverables(validatedRaw.deliverables, dimensions);

  const byKey = new Map(dimensions.map((d) => [d.key, d]));
  const title = safeHint || validatedRaw.title?.trim() || `${safeChannel} Project Brief`;

  const confirmedScope = dimensions
    .filter((d) => d.status === 'CONFIRMED' && d.key !== 'channel')
    .map((d) => `${d.label}: ${d.summary}`);
  if (confirmedScope.length === 0) {
    confirmedScope.push('To Be Confirmed — awaiting verified scope details.');
  }

  const openAssumptions = dimensions
    .filter((d) => d.status === 'UNCLEAR')
    .map((d) => `${d.label}: ${d.summary}`);

  const missingDecisions = dimensions
    .filter((d) => d.status === 'MISSING')
    .map((d) => `${d.label}: To Be Confirmed`);

  const brief = {
    title,
    overview:
      validatedRaw.overview?.trim() ||
      `Analyzed via ${model} with Zero-Assumption verification (${readiness.score}/100 — ${readiness.label}).`,
    targetAudience: validatedRaw.targetAudience?.trim() || 'To Be Confirmed',
    confirmedScope,
    openAssumptions,
    missingDecisions,
    timelineSummary:
      byKey.get('deadlineTimeline')?.status === 'CONFIRMED'
        ? byKey.get('deadlineTimeline').summary
        : 'To Be Confirmed',
    budgetSummary:
      byKey.get('budgetRange')?.status === 'CONFIRMED'
        ? byKey.get('budgetRange').summary
        : 'To Be Confirmed',
    acceptanceSummary:
      byKey.get('acceptanceCriteria')?.status === 'CONFIRMED'
        ? byKey.get('acceptanceCriteria').summary
        : 'To Be Confirmed',
    notes: extractedText ? `Screenshot OCR Extracted Text:\n${extractedText}` : '',
  };

  const now = new Date().toISOString();
  const pipelineTrace = [
    ...(imagePayload
      ? [
          {
            step: '01 Multimodal Screenshot OCR',
            status: extractedText ? 'completed' : 'adjusted',
            detail: extractedText
              ? `Extracted ${extractedText.length} characters from ${imagePayload.mimeType} screenshot.`
              : 'Screenshot processed; no additional OCR text returned.',
          },
        ]
      : []),
    {
      step: imagePayload ? '02 Gemini Extraction & Zod Validation' : '01 Gemini Extraction & Zod Validation',
      status: attemptsUsed > 1 ? 'adjusted' : 'completed',
      detail: `Model "${model}" passed GeminiRawOutputSchema on attempt ${attemptsUsed} of 2.`,
    },
    {
      step: imagePayload ? '03 Hybrid Vague-Term Audit' : '02 Hybrid Vague-Term Audit',
      status: 'completed',
      detail: `Combined rule-based & Gemini audit flagged ${vagueTerms.length} ambiguous term(s).`,
    },
    {
      step: imagePayload ? '04 Verbatim Evidence Guard' : '03 Verbatim Evidence Guard',
      status: stats.downgradedCount > 0 ? 'adjusted' : 'completed',
      detail: `Verified ${stats.verifiedCount} quote(s), downgraded ${stats.downgradedCount}, missing ${stats.missingCount}.`,
    },
    {
      step: imagePayload ? '05 Readiness & Brief Assembly' : '04 Readiness & Brief Assembly',
      status: 'completed',
      detail: `Readiness ${readiness.score}/100 (${readiness.label}); ${coverage.coveragePercent}% dimensions addressed; ${questions.length} questions, ${deliverables.length} deliverables.`,
    },
  ];

  const candidate = {
    id: `brief-${crypto.randomUUID().slice(0, 12)}`,
    title,
    channel: safeChannel,
    projectHint: safeHint,
    rawText: combinedSourceText,
    normalizedText,
    engine: 'gemini',
    createdAt: now,
    updatedAt: now,
    readinessScore: readiness.score,
    readinessBreakdown: readiness,
    dimensions,
    vagueTerms,
    questions,
    deliverables,
    brief,
    verificationLog,
    pipelineTrace,
  };

  return AnalysisResultSchema.parse(candidate);
}

