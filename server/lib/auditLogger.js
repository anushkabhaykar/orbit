/**
 * Audit and AI usage telemetry persistence helpers.
 * Uses parameterized SQL queries and strips sensitive values from error strings.
 */

function sanitizeErrorMessage(raw) {
  if (!raw) return null;
  const cleaned = String(raw)
    .replace(/AIza[0-9A-Za-z_-]+/g, '[REDACTED]')
    .replace(/AQ\.[0-9A-Za-z_-]+/g, '[REDACTED]')
    .replace(/Bearer\s+[0-9A-Za-z._-]+/gi, 'Bearer [REDACTED]')
    .trim();
  return cleaned ? cleaned.slice(0, 500) : null;
}

export async function logActivity(
  queryable,
  { actorUserId = null, action, targetType = '', targetId = '', details = {} }
) {
  if (!queryable?.query || !action) return;
  try {
    await queryable.query(
      `INSERT INTO activity_logs (actor_user_id, action, target_type, target_id, details)
       VALUES ($1, $2, $3, $4, $5::jsonb)`,
      [
        actorUserId || null,
        String(action).slice(0, 120),
        String(targetType || '').slice(0, 80),
        String(targetId || '').slice(0, 160),
        JSON.stringify(details && typeof details === 'object' ? details : {}),
      ]
    );
  } catch (err) {
    console.warn('[ORBIT-AUDIT] Could not write activity log:', err.code || err.message);
  }
}

export async function logAiUsage(
  queryable,
  {
    userId = null,
    provider = 'rule-based',
    model = '',
    requestStatus = 'success',
    errorMessage = null,
    tokenUsage = null,
  }
) {
  if (!queryable?.query) return;
  const safeStatus = ['success', 'failed', 'fallback'].includes(requestStatus)
    ? requestStatus
    : 'failed';
  const safeTokens =
    Number.isInteger(tokenUsage) && tokenUsage >= 0 ? tokenUsage : null;

  try {
    await queryable.query(
      `INSERT INTO ai_usage_logs (user_id, provider, model, request_status, error_message, token_usage)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        userId || null,
        String(provider || 'rule-based').slice(0, 60),
        String(model || '').slice(0, 120),
        safeStatus,
        sanitizeErrorMessage(errorMessage),
        safeTokens,
      ]
    );
  } catch (err) {
    console.warn('[ORBIT-AI-LOG] Could not write AI usage log:', err.code || err.message);
  }
}
