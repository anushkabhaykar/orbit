/**
 * Authenticated API client talking to the Node.js Express gateway (/api/*).
 * Session tokens live exclusively inside HttpOnly SameSite=Lax cookies managed
 * by the server — nothing sensitive is stored in localStorage.
 */

export function normalizeApiError(
  input,
  fallback = 'An unexpected error occurred. Please try again.'
) {
  if (input === null || input === undefined) return fallback;
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!trimmed || trimmed === '[object Object]') return fallback;
    return trimmed;
  }
  if (Array.isArray(input)) {
    const parts = input.map((item) => normalizeApiError(item, '')).filter(Boolean);
    return parts.length > 0 ? parts.slice(0, 3).join('; ') : fallback;
  }
  if (typeof input === 'object') {
    if (typeof input.msg === 'string' && input.msg.trim()) {
      const cleaned = input.msg.replace(/^Value error,\s*/i, '').trim();
      if (cleaned && cleaned !== '[object Object]') return cleaned;
    }
    if (input.error !== undefined) {
      const nested = normalizeApiError(input.error, '');
      if (nested) return nested;
    }
    if (input.detail !== undefined) {
      const nested = normalizeApiError(input.detail, '');
      if (nested) return nested;
    }
    if (input.message !== undefined) {
      const nested = normalizeApiError(input.message, '');
      if (nested) return nested;
    }
    if (Array.isArray(input.issues) && input.issues.length > 0) {
      const nested = normalizeApiError(input.issues, '');
      if (nested) return nested;
    }
  }
  return fallback;
}

export class ApiError extends Error {
  constructor(message, status = 0) {
    super(normalizeApiError(message, 'Request failed.'));
    this.name = 'ApiError';
    this.status = status;
  }
}

async function apiRequest(path, { method = 'GET', body } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  let response;
  try {
    response = await fetch(path, {
      method,
      headers,
      credentials: 'include',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(
      'Unable to reach the ORBIT API server. Ensure Node.js backend (port 3001) is running.',
      0
    );
  }

  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json')
    ? await response.json()
    : null;

  if (!response.ok) {
    const fallbackMsg =
      response.status === 401
        ? 'Your session has expired. Please sign in again.'
        : `Request failed (HTTP ${response.status}).`;
    const message = normalizeApiError(
      data?.error ?? data?.detail ?? data?.message ?? data,
      fallbackMsg
    );
    throw new ApiError(message, response.status);
  }

  return data;
}

function buildQuery(params = {}) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      sp.set(k, String(v).trim());
    }
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
}

export async function fetchApiHealth() {
  try {
    const response = await fetch('/api/health', {
      method: 'GET',
      credentials: 'include',
      headers: { Accept: 'application/json' },
    });
    const data = await response.json().catch(() => null);
    if (!data) {
      return {
        ok: false,
        online: false,
        storage: 'postgres',
        postgres: 'unavailable',
        python: 'unavailable',
        geminiConfigured: false,
        mode: 'rule-based',
      };
    }
    return data;
  } catch {
    return {
      ok: false,
      online: false,
      storage: 'postgres',
      postgres: 'unavailable',
      python: 'unavailable',
      geminiConfigured: false,
      mode: 'rule-based',
    };
  }
}

export async function fetchAdminMe() {
  try {
    const data = await apiRequest('/api/admin/auth/me', { method: 'GET' });
    return data?.admin || null;
  } catch (err) {
    if (err?.status === 401 || err?.status === 403) return null;
    throw err;
  }
}

export async function fetchAdminDemoStatus() {
  try {
    return await apiRequest('/api/admin/auth/demo', { method: 'GET' });
  } catch {
    return { demoEnabled: false };
  }
}

export async function loginAdmin({ email, password }) {
  const data = await apiRequest('/api/admin/auth/login', {
    method: 'POST',
    body: { email, password },
  });
  return data.admin;
}

export async function loginDemoAdmin() {
  const data = await apiRequest('/api/admin/auth/demo-login', {
    method: 'POST',
    body: {},
  });
  return data.admin;
}

export async function logoutAdmin() {
  await apiRequest('/api/admin/auth/logout', { method: 'POST' });
}

export async function fetchBriefsApi(limit = 30) {
  const data = await apiRequest(`/api/briefs?limit=${encodeURIComponent(limit)}`, {
    method: 'GET',
  });
  return Array.isArray(data?.items) ? data.items : [];
}

export async function importLocalBriefsApi(briefs) {
  return apiRequest('/api/briefs/import', {
    method: 'POST',
    body: { briefs },
  });
}

export async function analyzeProjectRequest(payload) {
  const data = await apiRequest('/api/analyze', {
    method: 'POST',
    body: payload,
  });
  return {
    brief: data.brief,
    storage: data.storage || 'postgres',
    source: data.source || 'api',
  };
}

export async function enqueueAnalysisJobApi(payload) {
  return apiRequest('/api/jobs/analyze', {
    method: 'POST',
    body: payload,
  });
}

export async function fetchJobStatusApi(jobId) {
  return apiRequest(`/api/jobs/${encodeURIComponent(jobId)}`, {
    method: 'GET',
  });
}

export async function retryJobApi(jobId) {
  return apiRequest(`/api/jobs/${encodeURIComponent(jobId)}/retry`, {
    method: 'POST',
    body: {},
  });
}

export async function patchBriefApi(id, patch) {
  const data = await apiRequest(`/api/briefs/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: patch,
  });
  return data?.brief || null;
}

export async function resolveQuestionApi(briefId, questionId, resolution) {
  return apiRequest(
    `/api/briefs/${encodeURIComponent(briefId)}/questions/${encodeURIComponent(
      questionId
    )}/resolve`,
    {
      method: 'POST',
      body: {
        answer: resolution.answer ?? '',
        status: resolution.status,
      },
    }
  );
}

export async function deleteBriefApi(id) {
  return apiRequest(`/api/briefs/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

/* ==================== VERSIONS, DIFF & SOW APPROVAL ==================== */

export async function fetchBriefVersionsApi(briefId) {
  return apiRequest(`/api/briefs/${encodeURIComponent(briefId)}/versions`, {
    method: 'GET',
  });
}

export async function compareBriefVersionsApi(briefId, base, target) {
  const qs = buildQuery({ base, target });
  return apiRequest(
    `/api/briefs/${encodeURIComponent(briefId)}/versions/compare${qs}`,
    { method: 'GET' }
  );
}

export async function approveBriefApi(briefId, payload) {
  return apiRequest(`/api/briefs/${encodeURIComponent(briefId)}/approve`, {
    method: 'POST',
    body: payload,
  });
}

export async function submitBriefForApprovalApi(briefId) {
  return apiRequest(`/api/briefs/${encodeURIComponent(briefId)}/submit-approval`, {
    method: 'POST',
    body: {},
  });
}

export async function rejectBriefApi(briefId, payload) {
  return apiRequest(`/api/briefs/${encodeURIComponent(briefId)}/reject`, {
    method: 'POST',
    body: payload,
  });
}

/* ==================== MULTI-MODAL DOCUMENTS & CONTRADICTIONS ==================== */

export async function ingestDocumentsApi(payload) {
  return apiRequest('/api/ingest', {
    method: 'POST',
    body: payload,
  });
}

export async function fetchBriefSourcesApi(briefId) {
  return apiRequest(`/api/briefs/${encodeURIComponent(briefId)}/sources`, {
    method: 'GET',
  });
}

export async function resolveContradictionApi(briefId, contradictionId, payload) {
  return apiRequest(
    `/api/briefs/${encodeURIComponent(briefId)}/contradictions/${encodeURIComponent(
      contradictionId
    )}`,
    {
      method: 'PATCH',
      body: payload,
    }
  );
}

/* ==================== CLIENT REPLY PORTAL & NOTIFICATIONS ==================== */

export async function fetchClientLinksApi(briefId) {
  return apiRequest(`/api/briefs/${encodeURIComponent(briefId)}/client-links`, {
    method: 'GET',
  });
}

export async function createClientLinkApi(briefId, payload) {
  return apiRequest(`/api/briefs/${encodeURIComponent(briefId)}/client-links`, {
    method: 'POST',
    body: payload,
  });
}

export async function revokeClientLinkApi(briefId, tokenId) {
  return apiRequest(
    `/api/briefs/${encodeURIComponent(briefId)}/client-links/${encodeURIComponent(
      tokenId
    )}`,
    { method: 'DELETE' }
  );
}

export async function fetchNotificationsApi(limit = 30) {
  return apiRequest(`/api/notifications${buildQuery({ limit })}`, { method: 'GET' });
}

export async function markNotificationsReadApi(id = null) {
  return apiRequest('/api/notifications/read', {
    method: 'POST',
    body: id ? { id } : {},
  });
}

export async function fetchPublicClientPortal(token) {
  return apiRequest(`/api/client-reply/${encodeURIComponent(token)}`, {
    method: 'GET',
  });
}

export async function submitPublicClientAnswer(token, { questionId, answer }) {
  return apiRequest(`/api/client-reply/${encodeURIComponent(token)}/answers`, {
    method: 'POST',
    body: { questionId, answer },
  });
}

/* ==================== ADMIN PORTAL APIs ==================== */

export async function fetchAdminOverview() {
  return apiRequest('/api/admin/overview', { method: 'GET' });
}

export async function fetchAdminUsers(params = {}) {
  return apiRequest(`/api/admin/users${buildQuery(params)}`, { method: 'GET' });
}

export async function fetchAdminUserDetail(id) {
  return apiRequest(`/api/admin/users/${encodeURIComponent(id)}`, {
    method: 'GET',
  });
}

export async function updateAdminUser(id, patch) {
  return apiRequest(`/api/admin/users/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: patch,
  });
}

export async function deleteAdminUser(id) {
  return apiRequest(`/api/admin/users/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function fetchAdminBriefs(params = {}) {
  return apiRequest(`/api/admin/briefs${buildQuery(params)}`, { method: 'GET' });
}

export async function fetchAdminBriefDetail(id) {
  return apiRequest(`/api/admin/briefs/${encodeURIComponent(id)}`, {
    method: 'GET',
  });
}

export async function deleteAdminBrief(id) {
  return apiRequest(`/api/admin/briefs/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function fetchAdminAiUsage(params = {}) {
  return apiRequest(`/api/admin/ai-usage${buildQuery(params)}`, { method: 'GET' });
}

export async function fetchAdminActivityLogs(params = {}) {
  return apiRequest(`/api/admin/activity-logs${buildQuery(params)}`, {
    method: 'GET',
  });
}

export async function fetchAdminSystemHealth() {
  return apiRequest('/api/admin/system-health', { method: 'GET' });
}

export async function fetchAdminSettings() {
  return apiRequest('/api/admin/settings', { method: 'GET' });
}

export async function updateAdminSettings(patch) {
  return apiRequest('/api/admin/settings', {
    method: 'PATCH',
    body: patch,
  });
}
