const STORAGE_KEY = 'orbit_saved_briefs_v1';

export function validateRequestLocally({ rawText, imageBase64 }) {
    const trimmed = String(rawText || '').trim();
    if (!imageBase64 && trimmed.length === 0) {
        return 'Paste a client request message or upload a screenshot to begin.';
    }
    if (!imageBase64 && trimmed.length < 5) {
        return 'Please enter at least 5 characters so ORBIT can analyze the request.';
    }
    if (trimmed.length > 15000) {
        return 'Request text exceeds the 15,000 character limit. Please shorten it slightly.';
    }
    return null;
}

export async function fetchHealth() {
    try {
        const res = await fetch('/api/health');
        if (!res.ok) throw new Error('Health check failed');
        return await res.json();
    } catch {
        return {
            ok: false,
            geminiConfigured: false,
            mongoConfigured: false,
            storage: 'local',
            mode: 'rule-based',
        };
    }
}

export async function analyzeRequest(payload) {
    const res = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
        throw new Error(body.error || 'Could not analyze this request. Please try again.');
    }
    return body;
}

export async function patchBriefRemote(id, patch) {
    try {
        const res = await fetch(`/api/briefs/${encodeURIComponent(id)}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(patch),
        });
        if (!res.ok) return null;
        const body = await res.json();
        return body.data;
    } catch {
        return null;
    }
}

export async function deleteBriefRemote(id) {
    try {
        await fetch(`/api/briefs/${encodeURIComponent(id)}`, {
            method: 'DELETE',
        });
    } catch {
        // localStorage deletion still succeeds seamlessly
    }
}

export function loadLocalBriefs() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

export function saveLocalBriefs(briefs) {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(briefs.slice(0, 30)));
    } catch {
        // Ignore storage quota errors gracefully
    }
}

export function upsertLocalBrief(brief) {
    const list = loadLocalBriefs();
    const filtered = list.filter((item) => item.id !== brief.id);
    const next = [brief, ...filtered].slice(0, 30);
    saveLocalBriefs(next);
    return next;
}

export function removeLocalBrief(id) {
    const list = loadLocalBriefs();
    const next = list.filter((item) => item.id !== id);
    saveLocalBriefs(next);
    return next;
}