/**
 * Dynamic Question Resolution Engine
 * Implements resolveQuestionAnalysis() required in Phase 3.
 *
 * When a user supplies a client's reply to an open question (or marks it skipped/reopened),
 * this function:
 *  1. Updates the question's status & answer
 *  2. Promotes matching ORBIT dimension from missing/unclear -> confirmed with boosted confidence
 *  3. Appends the confirmed decision into the structured brief's "Confirmed Client Decisions" section
 *  4. Recomputes the brief's overall Clarity Score dynamically
 */

export function computeClarityScore(dimensions = [], questions = []) {
  if (!dimensions.length) return 0;

  const weightMap = { confirmed: 1, unclear: 0.5, missing: 0 };
  const dimScore =
    (dimensions.reduce((acc, d) => acc + (weightMap[d.status] ?? 0), 0) /
      dimensions.length) *
    90;

  const resolvedCount = questions.filter((q) => q.status === 'resolved').length;
  const resolutionBonus = questions.length
    ? (resolvedCount / questions.length) * 10
    : 10;

  return Math.max(0, Math.min(100, Math.round(dimScore + resolutionBonus)));
}

/**
 * resolveQuestionAnalysis
 * @param {Object} brief - Current analysis object
 * @param {string} questionId - ID of the question to update
 * @param {Object} resolution - { answer: string, status?: 'resolved'|'open'|'deferred' }
 * @returns {{ updatedBrief: Object, scoreDelta: number, matchedDimension: string|null }}
 */
export function resolveQuestionAnalysis(brief, questionId, resolution = {}) {
  if (!brief || !questionId) {
    return { updatedBrief: brief, scoreDelta: 0, matchedDimension: null };
  }

  const trimmedAnswer = String(resolution.answer ?? '').trim();
  const nextStatus =
    resolution.status || (trimmedAnswer.length > 0 ? 'resolved' : 'open');
  const prevScore = brief.clarityScore ?? 0;

  let targetQuestion = null;
  const nextQuestions = (brief.questions || []).map((q) => {
    if (q.id !== questionId) return q;
    targetQuestion = {
      ...q,
      answer: nextStatus === 'open' ? '' : trimmedAnswer,
      status: nextStatus,
      resolvedAt: nextStatus === 'resolved' ? new Date().toISOString() : undefined,
    };
    return targetQuestion;
  });

  if (!targetQuestion) {
    return { updatedBrief: brief, scoreDelta: 0, matchedDimension: null };
  }

  let matchedDimension = null;
  const nextDimensions = (brief.dimensions || []).map((dim) => {
    if (
      targetQuestion.dimension &&
      dim.name.toLowerCase() === targetQuestion.dimension.toLowerCase()
    ) {
      matchedDimension = dim.name;
      if (nextStatus === 'resolved' && trimmedAnswer) {
        return {
          ...dim,
          status: 'confirmed',
          confidence: Math.max(dim.confidence || 0, 92),
          extractedValue: trimmedAnswer,
          reasoning: `Confirmed live via client reply to Q: "${targetQuestion.text}"`,
        };
      }
      if (nextStatus === 'open') {
        return {
          ...dim,
          status: dim.quote ? 'unclear' : 'missing',
          confidence: dim.quote ? 48 : 12,
          extractedValue: dim.quote ? dim.extractedValue : 'To Be Confirmed',
          reasoning: 'Reopened — awaiting updated confirmation from client.',
        };
      }
    }
    return dim;
  });

  // Sync resolved Q&A into a dedicated brief section dynamically
  const resolvedQA = nextQuestions.filter(
    (q) => q.status === 'resolved' && q.answer
  );
  const baseSections = (brief.briefSections || []).filter(
    (s) => s.id !== 'sec-resolved-decisions'
  );
  const nextSections = resolvedQA.length
    ? [
        ...baseSections,
        {
          id: 'sec-resolved-decisions',
          title: 'Confirmed Client Decisions',
          content: resolvedQA
            .map((q) => `- **${q.dimension}:** ${q.answer}`)
            .join('\n'),
        },
      ]
    : baseSections;

  const nextScore = computeClarityScore(nextDimensions, nextQuestions);

  const updatedBrief = {
    ...brief,
    dimensions: nextDimensions,
    questions: nextQuestions,
    briefSections: nextSections,
    clarityScore: nextScore,
    updatedAt: new Date().toISOString(),
  };

  return {
    updatedBrief,
    scoreDelta: nextScore - prevScore,
    matchedDimension,
  };
}
