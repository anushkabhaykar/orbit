import { normalizeErrorMessage } from './errorNormalizer.js';

export function createPythonClient(config) {
  const baseUrl = config.pythonServiceUrl;
  const apiKey = config.internalApiKey;

  async function request(endpoint, { method = 'GET', body, timeoutMs = 15_000, authenticated = true } = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const headers = { Accept: 'application/json' };
      if (body !== undefined) {
        headers['Content-Type'] = 'application/json';
      }
      if (authenticated) {
        headers['X-Internal-API-Key'] = apiKey;
      }

      const res = await fetch(`${baseUrl}${endpoint}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });

      const contentType = res.headers.get('content-type') || '';
      const payload = contentType.includes('application/json')
        ? await res.json()
        : null;

      if (!res.ok) {
        const message = normalizeErrorMessage(
          payload?.detail !== undefined ? payload.detail : payload?.error ?? payload,
          `Analysis engine returned HTTP ${res.status}.`
        );
        const err = new Error(message);
        err.statusCode = res.status >= 400 && res.status < 500 ? res.status : 502;
        throw err;
      }

      return payload;
    } catch (err) {
      if (err.name === 'AbortError') {
        const timeoutErr = new Error('Analysis engine timed out. Please try again.');
        timeoutErr.statusCode = 504;
        throw timeoutErr;
      }
      if (err.statusCode) throw err;

      const unavailable = new Error('Python analysis engine is currently unavailable.');
      unavailable.statusCode = 503;
      throw unavailable;
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    async checkHealth() {
      try {
        const data = await request('/health', {
          method: 'GET',
          timeoutMs: 3_000,
          authenticated: false,
        });
        return {
          ok: Boolean(data?.ok),
          status: 'connected',
          geminiConfigured: Boolean(data?.geminiConfigured),
          geminiModel: data?.geminiModel || '',
          mode: data?.mode === 'gemini' ? 'gemini' : 'rule-based',
        };
      } catch {
        return {
          ok: false,
          status: 'unavailable',
          geminiConfigured: false,
          geminiModel: '',
          mode: 'rule-based',
        };
      }
    },

    async analyze(payload) {
      return request('/internal/analyze', {
        method: 'POST',
        body: payload,
        timeoutMs: 45_000,
        authenticated: true,
      });
    },

    async resolveQuestion({ brief, questionId, answer, status }) {
      return request('/internal/resolve-question', {
        method: 'POST',
        body: { brief, questionId, answer, status },
        timeoutMs: 12_000,
        authenticated: true,
      });
    },

    async extractSources(payload) {
      return request('/internal/extract-sources', {
        method: 'POST',
        body: payload,
        timeoutMs: 90_000,
        authenticated: true,
      });
    },

    async synthesizeBrief(payload) {
      return request('/internal/synthesize-brief', {
        method: 'POST',
        body: payload,
        timeoutMs: 60_000,
        authenticated: true,
      });
    },

    async ingestDocuments(payload) {
      return request('/internal/ingest', {
        method: 'POST',
        body: payload,
        timeoutMs: 90_000,
        authenticated: true,
      });
    },
  };
}
