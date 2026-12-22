import { CORE_DIMENSIONS } from './schemas.js';

/**
 * Catalog of ambiguous/vague terms commonly found in client project requests.
 * Each entry defines a regex pattern, canonical label, risk level, explanation,
 * suggested clarification, and primary affected dimension.
 */
export const VAGUE_TERM_CATALOG = [
  {
    term: 'Modern',
    pattern: /\bmodern\b/gi,
    riskLevel: 'MEDIUM',
    explanation: '"Modern" is subjective and can mean minimalist, brutalist, glassmorphic, or SaaS-style.',
    suggestedClarification: 'Ask the client for 2–3 reference websites or a specific brand/design system.',
    dimensionKey: 'designExpectations',
  },
  {
    term: 'Simple',
    pattern: /\bsimple\b/gi,
    riskLevel: 'MEDIUM',
    explanation: '"Simple" often hides unstated workflows, integrations, or edge-case requirements.',
    suggestedClarification: 'List the exact pages, user actions, and admin capabilities included in MVP.',
    dimensionKey: 'requiredFeatures',
  },
  {
    term: 'Quickly',
    pattern: /\bquickly\b/gi,
    riskLevel: 'HIGH',
    explanation: '"Quickly" does not define a target launch date, milestone schedule, or review turnaround.',
    suggestedClarification: 'Request a specific target launch date and confirm client feedback turnaround.',
    dimensionKey: 'deadlineTimeline',
  },
  {
    term: 'ASAP',
    pattern: /\basap\b/gi,
    riskLevel: 'HIGH',
    explanation: '"ASAP" creates unspoken urgency without specifying an actual deadline or priority order.',
    suggestedClarification: 'Confirm the hard launch date and whether phased delivery is acceptable.',
    dimensionKey: 'deadlineTimeline',
  },
  {
    term: 'Affordable',
    pattern: /\baffordable\b/gi,
    riskLevel: 'HIGH',
    explanation: '"Affordable" varies widely by client and provides no usable budget ceiling.',
    suggestedClarification: 'Ask for an approved budget range or target investment bracket.',
    dimensionKey: 'budgetRange',
  },
  {
    term: 'User-friendly',
    pattern: /\buser[- ]friendly\b/gi,
    riskLevel: 'LOW',
    explanation: '"User-friendly" is a generic quality goal rather than a testable UX or accessibility criterion.',
    suggestedClarification: 'Define target user personas, mobile breakpoints, or accessibility standards (e.g., WCAG AA).',
    dimensionKey: 'acceptanceCriteria',
  },
  {
    term: 'Professional',
    pattern: /\bprofessional\b/gi,
    riskLevel: 'LOW',
    explanation: '"Professional" does not specify visual tone, typography, or industry conventions.',
    suggestedClarification: 'Confirm brand colors, logo availability, and tone-of-voice references.',
    dimensionKey: 'designExpectations',
  },
  {
    term: 'A few',
    pattern: /\ba few\b/gi,
    riskLevel: 'MEDIUM',
    explanation: '"A few" leaves page counts, feature counts, or revision rounds open to scope creep.',
    suggestedClarification: 'Replace "a few" with an exact count (e.g., 5 pages, 2 revision rounds).',
    dimensionKey: 'pagesScreens',
  },
  {
    term: 'Several',
    pattern: /\bseveral\b/gi,
    riskLevel: 'MEDIUM',
    explanation: '"Several" is an unbounded quantifier that makes effort estimation unreliable.',
    suggestedClarification: 'Ask the client to enumerate the exact items or screens.',
    dimensionKey: 'pagesScreens',
  },
  {
    term: 'Similar to',
    pattern: /\bsimilar to\b/gi,
    riskLevel: 'MEDIUM',
    explanation: '"Similar to" leaves unclear which features or aesthetics should be replicated vs. omitted.',
    suggestedClarification: 'Ask which specific features or layouts from the reference are required.',
    dimensionKey: 'designExpectations',
  },
  {
    term: 'Etc.',
    pattern: /\betc\.?\b/gi,
    riskLevel: 'HIGH',
    explanation: '"Etc." implies additional unstated features or pages that are not yet scoped.',
    suggestedClarification: 'Ask the client to list every remaining item covered by "etc." before quoting.',
    dimensionKey: 'requiredFeatures',
  },
  {
    term: 'Sleek / Clean',
    pattern: /\b(sleek|clean|attractive)\b/gi,
    riskLevel: 'LOW',
    explanation: 'Aesthetic adjectives do not specify layout density, dark/light mode, or component style.',
    suggestedClarification: 'Share 2–3 visual moodboard examples for client sign-off.',
    dimensionKey: 'designExpectations',
  },
  {
    term: 'Scalable / Fast',
    pattern: /\b(scalable|lightning[- ]fast|bug[- ]free|seo[- ]friendly)\b/gi,
    riskLevel: 'MEDIUM',
    explanation: 'Non-functional buzzwords need measurable acceptance benchmarks to avoid disputes.',
    suggestedClarification: 'Define measurable targets (e.g., Lighthouse >= 90, expected concurrent users).',
    dimensionKey: 'acceptanceCriteria',
  },
];

/**
 * Normalize raw client text while preserving the original verbatim string
 * for exact quotation verification.
 *
 * @param {unknown} rawText
 * @returns {{
 *   originalText: string,
 *   normalizedText: string,
 *   isEmpty: boolean,
 *   charCount: number,
 *   wordCount: number
 * }}
 */
export function normalizeTextInput(rawText) {
  if (typeof rawText !== 'string') {
    return {
      originalText: '',
      normalizedText: '',
      isEmpty: true,
      charCount: 0,
      wordCount: 0,
    };
  }

  const originalText = rawText;

  const normalizedText = rawText
    .replace(/\r\n?/g, '\n')
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/([!?])\1+/g, '$1')
    .trim();

  const words = normalizedText.length > 0 ? normalizedText.split(/\s+/).filter(Boolean) : [];

  return {
    originalText,
    normalizedText,
    isEmpty: normalizedText.length === 0,
    charCount: normalizedText.length,
    wordCount: words.length,
  };
}

/**
 * Detect vague and ambiguous terminology in a client request.
 *
 * @param {unknown} rawText
 * @returns {Array<{
 *   term: string,
 *   matchedText: string,
 *   riskLevel: 'HIGH'|'MEDIUM'|'LOW',
 *   explanation: string,
 *   suggestedClarification: string,
 *   occurrences: number,
 *   dimensionKey: string
 * }>}
 */
export function detectVagueTerms(rawText) {
  const { normalizedText, isEmpty } = normalizeTextInput(rawText);
  if (isEmpty) return [];

  const detected = [];

  for (const entry of VAGUE_TERM_CATALOG) {
    const regex = new RegExp(entry.pattern.source, entry.pattern.flags);
    const matches = normalizedText.match(regex);
    if (matches && matches.length > 0) {
      detected.push({
        term: entry.term,
        matchedText: matches[0],
        riskLevel: entry.riskLevel,
        explanation: entry.explanation,
        suggestedClarification: entry.suggestedClarification,
        occurrences: matches.length,
        dimensionKey: entry.dimensionKey,
      });
    }
  }

  const riskOrder = { HIGH: 0, MEDIUM: 1, LOW: 2 };
  detected.sort((a, b) => riskOrder[a.riskLevel] - riskOrder[b.riskLevel]);

  return detected;
}

/**
 * Collapse whitespace for secondary matching when line breaks differ,
 * without accepting fabricated words or paraphrases.
 */
function collapseWhitespace(value) {
  return String(value || '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Verify whether a quoted string exists verbatim in the original client request.
 *
 * @param {string} quote
 * @param {string} originalText
 * @returns {{ verified: boolean, startIndex?: number, endIndex?: number, normalizedMatch: boolean }}
 */
export function verifyVerbatimQuote(quote, originalText) {
  if (typeof quote !== 'string' || typeof originalText !== 'string') {
    return { verified: false, normalizedMatch: false };
  }

  const trimmedQuote = quote.trim();
  if (trimmedQuote.length < 2 || originalText.trim().length === 0) {
    return { verified: false, normalizedMatch: false };
  }

  const exactIdx = originalText.indexOf(trimmedQuote);
  if (exactIdx !== -1) {
    return {
      verified: true,
      startIndex: exactIdx,
      endIndex: exactIdx + trimmedQuote.length,
      normalizedMatch: false,
    };
  }

  // Allow whitespace-only normalization match (e.g., line-wrap differences),
  // but never accept paraphrased or fabricated text.
  const collapsedSource = collapseWhitespace(originalText);
  const collapsedQuote = collapseWhitespace(trimmedQuote);
  if (collapsedQuote.length >= 2 && collapsedSource.includes(collapsedQuote)) {
    return {
      verified: true,
      normalizedMatch: true,
    };
  }

  return { verified: false, normalizedMatch: false };
}

/**
 * Enforce Zero-Assumption verbatim evidence verification across all 10 dimensions.
 * - Any CONFIRMED requirement without a verbatim quotation in rawText is downgraded.
 * - Any UNCLEAR requirement with a fabricated quotation has that quotation stripped.
 * - Valid verbatim quotations are preserved with verification metadata.
 *
 * @param {Array<object>} dimensions
 * @param {string} rawText
 * @returns {{
 *   dimensions: Array<object>,
 *   verificationLog: Array<object>,
 *   stats: { verifiedCount: number, downgradedCount: number, missingCount: number }
 * }}
 */
export function enforceEvidenceVerification(dimensions, rawText) {
  const sourceText = typeof rawText === 'string' ? rawText : '';
  const inputByKey = new Map();

  if (Array.isArray(dimensions)) {
    for (const item of dimensions) {
      if (item && item.key) {
        inputByKey.set(item.key, item);
      }
    }
  }

  const verifiedDimensions = [];
  const verificationLog = [];
  let verifiedCount = 0;
  let downgradedCount = 0;
  let missingCount = 0;

  for (const def of CORE_DIMENSIONS) {
    const rawDim = inputByKey.get(def.key) || {};
    const originalStatus = ['CONFIRMED', 'UNCLEAR', 'MISSING'].includes(rawDim.status)
      ? rawDim.status
      : 'MISSING';
    const rawQuote = typeof rawDim.evidence === 'string' ? rawDim.evidence.trim() : '';
    const summary = typeof rawDim.summary === 'string' ? rawDim.summary.trim() : '';

    if (originalStatus === 'MISSING') {
      missingCount += 1;
      verifiedDimensions.push({
        key: def.key,
        label: def.label,
        status: 'MISSING',
        summary: summary || `Not specified in the client request.`,
        evidence: '',
        evidenceVerified: false,
        evidenceList: [],
        confidence: 0,
        clarificationNeeded:
          rawDim.clarificationNeeded || `Clarify ${def.label.toLowerCase()} with the client.`,
      });
      verificationLog.push({
        dimensionKey: def.key,
        dimensionLabel: def.label,
        originalStatus: 'MISSING',
        finalStatus: 'MISSING',
        quote: '',
        verified: false,
        action: 'UNCHANGED_MISSING',
        reason: 'No requirement or source evidence provided.',
      });
      continue;
    }

    const match = verifyVerbatimQuote(rawQuote, sourceText);

    if (match.verified) {
      verifiedCount += 1;
      const evidenceEntry = {
        quote: rawQuote,
        verified: true,
        ...(typeof match.startIndex === 'number' ? { startIndex: match.startIndex } : {}),
        ...(typeof match.endIndex === 'number' ? { endIndex: match.endIndex } : {}),
        note: match.normalizedMatch ? 'Matched with whitespace normalization' : 'Exact verbatim match',
      };

      verifiedDimensions.push({
        key: def.key,
        label: def.label,
        status: originalStatus,
        summary,
        evidence: rawQuote,
        evidenceVerified: true,
        evidenceList: [evidenceEntry],
        confidence: originalStatus === 'CONFIRMED' ? 1 : 0.5,
        clarificationNeeded: rawDim.clarificationNeeded || '',
      });

      verificationLog.push({
        dimensionKey: def.key,
        dimensionLabel: def.label,
        originalStatus,
        finalStatus: originalStatus,
        quote: rawQuote,
        verified: true,
        action: 'VERIFIED',
        reason: 'Verbatim quotation verified against original client request.',
      });
    } else {
      // Zero-Assumption guard: never allow unverified or fabricated evidence to remain CONFIRMED
      downgradedCount += 1;
      const hasAnyClaim = summary.length > 0 && originalStatus === 'CONFIRMED' && rawQuote.length > 0;
      const finalStatus =
        originalStatus === 'CONFIRMED'
          ? hasAnyClaim
            ? 'UNCLEAR'
            : 'MISSING'
          : 'UNCLEAR';

      if (finalStatus === 'MISSING') {
        missingCount += 1;
      }

      const downgradeReason =
        rawQuote.length === 0
          ? 'No verbatim source quotation provided; downgraded under Zero-Assumption policy.'
          : 'Quoted evidence was not found verbatim in the original request (possible AI fabrication).';

      verifiedDimensions.push({
        key: def.key,
        label: def.label,
        status: finalStatus,
        summary:
          finalStatus === 'MISSING'
            ? 'Unverified claim removed; clarification required.'
            : summary || 'Mentioned without verifiable verbatim evidence.',
        evidence: '',
        evidenceVerified: false,
        evidenceList: rawQuote
          ? [{ quote: rawQuote, verified: false, note: 'Rejected: not found verbatim in source' }]
          : [],
        confidence: 0,
        downgradedFrom: originalStatus,
        downgradeReason,
        clarificationNeeded:
          rawDim.clarificationNeeded || `Confirm ${def.label.toLowerCase()} directly with the client.`,
      });

      verificationLog.push({
        dimensionKey: def.key,
        dimensionLabel: def.label,
        originalStatus,
        finalStatus,
        quote: rawQuote,
        verified: false,
        action: 'DOWNGRADED',
        reason: downgradeReason,
      });
    }
  }

  return {
    dimensions: verifiedDimensions,
    verificationLog,
    stats: {
      verifiedCount,
      downgradedCount,
      missingCount,
    },
  };
}

/**
 * Compute a deterministic 0–100 project readiness score from the 10 dimensions
 * and detected vague terms.
 *
 * Scoring formula:
 * - Each CONFIRMED dimension earns 100% of its weight.
 * - Each UNCLEAR dimension earns 35% of its weight.
 * - Each MISSING dimension earns 0% of its weight.
 * - Vague-term risk penalty: HIGH = -2, MEDIUM = -1, LOW = -0.5 (capped at -15).
 *
 * @param {Array<object>} dimensions
 * @param {Array<object>} [vagueTerms=[]]
 * @returns {{
 *   score: number,
 *   label: 'Ready to Quote'|'Needs Clarification'|'High Risk / Incomplete',
 *   confirmedCount: number,
 *   unclearCount: number,
 *   missingCount: number,
 *   totalDimensions: number,
 *   vagueTermPenalty: number
 * }}
 */
export function computeReadinessScore(dimensions, vagueTerms = []) {
  const weightByKey = new Map(CORE_DIMENSIONS.map((d) => [d.key, d.weight]));
  const dimByKey = new Map(
    Array.isArray(dimensions) ? dimensions.map((d) => [d.key, d]) : []
  );

  let rawPoints = 0;
  let confirmedCount = 0;
  let unclearCount = 0;
  let missingCount = 0;

  for (const def of CORE_DIMENSIONS) {
    const item = dimByKey.get(def.key);
    const weight = weightByKey.get(def.key) ?? 10;
    const status = item?.status || 'MISSING';

    if (status === 'CONFIRMED') {
      confirmedCount += 1;
      rawPoints += weight;
    } else if (status === 'UNCLEAR') {
      unclearCount += 1;
      rawPoints += weight * 0.35;
    } else {
      missingCount += 1;
    }
  }

  let vagueTermPenalty = 0;
  if (Array.isArray(vagueTerms)) {
    for (const vt of vagueTerms) {
      if (vt?.riskLevel === 'HIGH') vagueTermPenalty += 2;
      else if (vt?.riskLevel === 'MEDIUM') vagueTermPenalty += 1;
      else if (vt?.riskLevel === 'LOW') vagueTermPenalty += 0.5;
    }
  }
  vagueTermPenalty = Math.min(15, vagueTermPenalty);

  const score = Math.max(0, Math.min(100, Math.round(rawPoints - vagueTermPenalty)));

  let label = 'High Risk / Incomplete';
  if (score >= 75) {
    label = 'Ready to Quote';
  } else if (score >= 45) {
    label = 'Needs Clarification';
  }

  return {
    score,
    label,
    confirmedCount,
    unclearCount,
    missingCount,
    totalDimensions: CORE_DIMENSIONS.length,
    vagueTermPenalty,
  };
}
