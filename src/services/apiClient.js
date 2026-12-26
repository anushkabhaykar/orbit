/**
 * Authenticated API client talking to the Node.js Express gateway (/api/*).
 * Session tokens live exclusively inside HttpOnly SameSite=Lax cookies managed
 * by the server — nothing sensitive is stored in localStorage.
 */

export class ApiError extends Error {
  constructor(message, status = 0) {
    super(message);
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
    const message =
      data?.error ||
      (response.status === 401
        ? 'Your session has expired. Please sign in again.'
        : `Request failed (HTTP ${response.status}).`);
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

export async function fetchCurrentUser() {
  try {
    const data = await apiRequest('/api/auth/me', { method: 'GET' });
    return data?.user || null;
  } catch (err) {
    if (err?.status === 401 || err?.status === 403) return null;
    throw err;
  }
}

export async function registerUser({ name, email, password }) {
  const data = await apiRequest('/api/auth/register', {
    method: 'POST',
    body: { name, email, password },
  });
  return data.user;
}

export async function loginUser({ email, password }) {
  const data = await apiRequest('/api/auth/login', {
    method: 'POST',
    body: { email, password },
  });
  return data.user;
}

export async function logoutUser() {
  await apiRequest('/api/auth/logout', { method: 'POST' });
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
