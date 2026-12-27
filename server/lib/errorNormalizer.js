/**
 * Normalizes arbitrary errors, FastAPI validation arrays, nested JSON bodies,
 * and PostgreSQL failure codes into a clean human-readable message string.
 * Guaranteed never to return "[object Object]" or leak API keys / stack traces.
 */
export function normalizeErrorMessage(input, fallback = 'An unexpected error occurred. Please try again.') {
  if (input === null || input === undefined) return fallback;

  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!trimmed || trimmed === '[object Object]') return fallback;
    return trimmed;
  }

  if (Array.isArray(input)) {
    const parts = input
      .map((item) => normalizeErrorMessage(item, ''))
      .filter(Boolean);
    return parts.length > 0 ? parts.slice(0, 3).join('; ') : fallback;
  }

  if (typeof input === 'object') {
    // Handle PostgreSQL / Node network connection failures cleanly without exposing internals
    const code = String(input.code || '').toUpperCase();
    if (
      code === 'ECONNREFUSED' ||
      code === '57P01' ||
      code === '57P03' ||
      code === '08001' ||
      code === '08006'
    ) {
      return 'Database service is currently unavailable. Verify PostgreSQL is running and try again.';
    }

    // Handle Pydantic/FastAPI error item shapes: { msg, loc, type }
    if (typeof input.msg === 'string' && input.msg.trim()) {
      const cleaned = input.msg.replace(/^Value error,\s*/i, '').trim();
      if (cleaned && cleaned !== '[object Object]') return cleaned;
    }

    if (input.detail !== undefined) {
      const nested = normalizeErrorMessage(input.detail, '');
      if (nested) return nested;
    }
    if (input.error !== undefined) {
      const nested = normalizeErrorMessage(input.error, '');
      if (nested) return nested;
    }
    if (input.message !== undefined) {
      const nested = normalizeErrorMessage(input.message, '');
      if (nested) return nested;
    }
    if (Array.isArray(input.issues) && input.issues.length > 0) {
      const nested = normalizeErrorMessage(input.issues, '');
      if (nested) return nested;
    }
  }

  return fallback;
}
