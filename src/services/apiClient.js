import { MAX_SAVED_BRIEFS, STORAGE_KEYS } from '../data/constants.js';
import { getInitialMockAnalyses } from '../data/mockAnalyses.js';
import { runClientMockAnalysis } from '../utils/mockAnalyzer.js';

/**
 * Client-side persistence and analysis service backed by the deterministic
 * Zero-Assumption Rule Engine and browser localStorage.
 */
export function loadBriefsFromStorage() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.BRIEFS);
    if (!raw) {
      const seeds = getInitialMockAnalyses();
      saveBriefsToStorage(seeds);
      return seeds;
    }
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    return [];
  } catch {
    return getInitialMockAnalyses();
  }
}

export function saveBriefsToStorage(briefs = []) {
  try {
    localStorage.setItem(
      STORAGE_KEYS.BRIEFS,
      JSON.stringify(briefs.slice(0, MAX_SAVED_BRIEFS))
    );
  } catch {
    // Handle storage quota errors gracefully
  }
}

export async function fetchApiHealth() {
  return {
    ok: true,
    online: false,
    geminiConfigured: false,
    storage: 'local',
    mode: 'rule-based',
  };
}

export async function analyzeProjectRequest(payload) {
  const brief = runClientMockAnalysis(payload);
  return { brief, storage: 'local', source: 'client' };
}

export async function patchBriefApi(_id, _patch) {
  return null;
}

export async function deleteBriefApi(_id) {
  return { deleted: true, storage: 'local' };
}
