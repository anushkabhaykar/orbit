import mockAnalysesJson from './mockAnalyses.json' with { type: 'json' };

/**
 * Returns deep-cloned mock analyses so UI mutations never corrupt source fixtures.
 */
export function getInitialMockAnalyses() {
  return JSON.parse(JSON.stringify(mockAnalysesJson));
}

export function findMockAnalysisByTextOrHint(rawText = '', projectHint = '') {
  const normalizedText = String(rawText).trim().toLowerCase();
  const normalizedHint = String(projectHint).trim().toLowerCase();
  const fixtures = getInitialMockAnalyses();

  return (
    fixtures.find(
      (item) =>
        normalizedHint && item.title.toLowerCase().includes(normalizedHint)
    ) ||
    fixtures.find(
      (item) =>
        normalizedText &&
        item.rawText.trim().toLowerCase().slice(0, 48) ===
          normalizedText.slice(0, 48)
    ) ||
    null
  );
}

export { mockAnalysesJson };
