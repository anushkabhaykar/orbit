import axios from 'axios';
import { MAX_SAVED_BRIEFS, STORAGE_KEYS } from '../data/constants.js';
import { getInitialMockAnalyses } from '../data/mockAnalyses.js';
import { runClientMockAnalysis } from '../utils/mockAnalyzer.js';

/**
 * Axios API client targeting ORBIT backend (/api).
 * Falls back gracefully to deterministic local mock engine + localStorage
 * when the backend API is offline during frontend-only development or demos.
 */
export const http = axios.create({
  baseURL: '/api',
  timeout: 12000,
  headers: {
    'Content-Type': 'application/json',
  },
});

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
  try {
    const { data } = await http.get('/health', { timeout: 2500 });
    return { ...data, online: true };
  } catch {
    return {
      ok: false,
      online: false,
      geminiConfigured: false,
      mongoConfigured: false,
      storage: 'local',
      mode: 'rule-based',
    };
  }
}

export async function analyzeProjectRequest(payload) {
  try {
    const { data } = await http.post('/analyze', payload);
    if (data?.data) {
      return { brief: data.data, storage: data.storage || 'remote', source: 'api' };
    }
    throw new Error('Empty API response');
  } catch (err) {
    // Explicit 4xx validation errors from a live backend should surface to the user
    if (err.response && err.response.status >= 400 && err.response.status < 500) {
      throw new Error(err.response.data?.error || 'Invalid request payload.');
    }
    // Otherwise fall back cleanly to the local Zero-Assumption Rule Engine
    const mockBrief = runClientMockAnalysis(payload);
    return { brief: mockBrief, storage: 'local', source: 'mock' };
  }
}

export async function patchBriefApi(id, patch) {
  try {
    const { data } = await http.patch(`/briefs/${encodeURIComponent(id)}`, patch);
    return data?.data || null;
  } catch {
    return null;
  }
}

export async function deleteBriefApi(id) {
  try {
    await http.delete(`/briefs/${encodeURIComponent(id)}`);
  } catch {
    // Local deletion remains authoritative when offline
  }
}
