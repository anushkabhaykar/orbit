import { logActivity } from './auditLogger.js';
import { hashPassword, verifyPassword } from './crypto.js';

const DEFAULT_SETTINGS = {
  maintenanceMode: false,
  allowRegistration: true,
  maintenanceMessage:
    'ORBIT is temporarily undergoing scheduled maintenance. Please try again shortly.',
  maxBriefsPerUser: 50,
  sessionTtlDays: 7,
};

function mapUserRow(row) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role === 'admin' ? 'admin' : 'user',
    isActive: row.is_active !== false,
    briefCount: Number(row.brief_count ?? 0),
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : undefined,
    lastActiveAt: row.last_active_at
      ? new Date(row.last_active_at).toISOString()
      : null,
  };
}

function mapActivityRow(row) {
  return {
    id: Number(row.id),
    actorUserId: row.actor_user_id || null,
    actorName: row.actor_name || 'System',
    actorEmail: row.actor_email || null,
    action: row.action,
    targetType: row.target_type || '',
    targetId: row.target_id || '',
    details: row.details || {},
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export function createAdminRepository(db) {
  async function getSettings() {
    try {
      const { rows } = await db.query(
        'SELECT value, updated_at FROM app_settings WHERE key = $1',
        ['system']
      );
      if (rows.length === 0) {
        return { ...DEFAULT_SETTINGS, updatedAt: null };
      }
      return {
        ...DEFAULT_SETTINGS,
        ...(rows[0].value || {}),
        updatedAt: rows[0].updated_at
          ? new Date(rows[0].updated_at).toISOString()
          : null,
      };
    } catch {
      return { ...DEFAULT_SETTINGS, updatedAt: null };
    }
  }

  async function getOverviewStats() {
    const countsRes = await db.query(`
      SELECT
        (SELECT COUNT(*)::int FROM users) AS total_users,
        (SELECT COUNT(*)::int FROM users WHERE is_active = TRUE) AS active_users,
        (SELECT COUNT(*)::int FROM users WHERE is_active = FALSE) AS suspended_users,
        (SELECT COUNT(*)::int FROM users WHERE role = 'admin' AND is_active = TRUE) AS active_admins,
        (SELECT COUNT(*)::int FROM briefs) AS total_briefs,
        (SELECT COUNT(*)::int FROM briefs WHERE created_at >= DATE_TRUNC('day', NOW())) AS briefs_today,
        (SELECT COUNT(*)::int FROM ai_usage_logs) AS total_ai_requests,
        (SELECT COUNT(*)::int FROM ai_usage_logs WHERE request_status = 'success') AS successful_ai_requests,
        (SELECT COUNT(*)::int FROM ai_usage_logs WHERE request_status IN ('failed', 'fallback')) AS failed_ai_requests
    `);

    const userSeriesRes = await db.query(`
      SELECT
        TO_CHAR(d::date, 'YYYY-MM-DD') AS day,
        COUNT(u.id)::int AS count
      FROM GENERATE_SERIES(CURRENT_DATE - INTERVAL '13 days', CURRENT_DATE, INTERVAL '1 day') AS d
      LEFT JOIN users u ON DATE_TRUNC('day', u.created_at) = d::date
      GROUP BY d::date
      ORDER BY d::date ASC
    `);

    const briefSeriesRes = await db.query(`
      SELECT
        TO_CHAR(d::date, 'YYYY-MM-DD') AS day,
        COUNT(b.id)::int AS count
      FROM GENERATE_SERIES(CURRENT_DATE - INTERVAL '13 days', CURRENT_DATE, INTERVAL '1 day') AS d
      LEFT JOIN briefs b ON DATE_TRUNC('day', b.created_at) = d::date
      GROUP BY d::date
      ORDER BY d::date ASC
    `);

    const recentActivityRes = await db.query(`
      SELECT
        a.id, a.actor_user_id, a.action, a.target_type, a.target_id, a.details, a.created_at,
        u.name AS actor_name, u.email AS actor_email
      FROM activity_logs a
      LEFT JOIN users u ON u.id = a.actor_user_id
      ORDER BY a.created_at DESC
      LIMIT 8
    `);

    const recentBriefsRes = await db.query(`
      SELECT
        b.id, b.title, b.channel, b.engine_mode, b.clarity_score, b.created_at, b.updated_at,
        u.id AS owner_id, u.name AS owner_name, u.email AS owner_email
      FROM briefs b
      INNER JOIN users u ON u.id = b.user_id
      ORDER BY b.created_at DESC
      LIMIT 6
    `);

    const c = countsRes.rows[0] || {};
    return {
      stats: {
        totalUsers: Number(c.total_users ?? 0),
        activeUsers: Number(c.active_users ?? 0),
        suspendedUsers: Number(c.suspended_users ?? 0),
        activeAdmins: Number(c.active_admins ?? 0),
        totalBriefs: Number(c.total_briefs ?? 0),
        briefsToday: Number(c.briefs_today ?? 0),
        totalAiRequests: Number(c.total_ai_requests ?? 0),
        successfulAiRequests: Number(c.successful_ai_requests ?? 0),
        failedAiRequests: Number(c.failed_ai_requests ?? 0),
      },
      charts: {
        userRegistrations: userSeriesRes.rows.map((r) => ({
          day: r.day,
          count: Number(r.count),
        })),
        briefCreations: briefSeriesRes.rows.map((r) => ({
          day: r.day,
          count: Number(r.count),
        })),
      },
      recentActivity: recentActivityRes.rows.map(mapActivityRow),
      recentBriefs: recentBriefsRes.rows.map((r) => ({
        id: r.id,
        title: r.title,
        channel: r.channel,
        engineMode: r.engine_mode,
        clarityScore: r.clarity_score,
        ownerId: r.owner_id,
        ownerName: r.owner_name,
        ownerEmail: r.owner_email,
        createdAt: new Date(r.created_at).toISOString(),
        updatedAt: new Date(r.updated_at).toISOString(),
      })),
    };
  }

  async function listUsers({ search = '', role = '', status = '', page = 1, limit = 20 } = {}) {
    const safePage = Math.max(1, Number.parseInt(page, 10) || 1);
    const safeLimit = Math.max(1, Math.min(100, Number.parseInt(limit, 10) || 20));
    const offset = (safePage - 1) * safeLimit;

    const conditions = [];
    const params = [];

    if (search && search.trim()) {
      params.push(`%${search.trim()}%`);
      conditions.push(`(u.name ILIKE $${params.length} OR u.email ILIKE $${params.length})`);
    }
    if (role === 'admin' || role === 'user') {
      params.push(role);
      conditions.push(`u.role = $${params.length}`);
    }
    if (status === 'active') {
      conditions.push('u.is_active = TRUE');
    } else if (status === 'suspended') {
      conditions.push('u.is_active = FALSE');
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const countRes = await db.query(
      `SELECT COUNT(*)::int AS total FROM users u ${whereClause}`,
      params
    );
    const total = Number(countRes.rows[0]?.total ?? 0);

    const listParams = [...params, safeLimit, offset];
    const { rows } = await db.query(
      `SELECT
         u.id, u.name, u.email, u.role, u.is_active, u.created_at, u.updated_at,
         COUNT(DISTINCT b.id)::int AS brief_count,
         MAX(s.last_seen_at) AS last_active_at
       FROM users u
       LEFT JOIN briefs b ON b.user_id = u.id
       LEFT JOIN sessions s ON s.user_id = u.id
       ${whereClause}
       GROUP BY u.id
       ORDER BY u.created_at DESC
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams
    );

    return {
      items: rows.map(mapUserRow),
      pagination: {
        page: safePage,
        limit: safeLimit,
        total,
        totalPages: Math.max(1, Math.ceil(total / safeLimit)),
      },
    };
  }

  async function getUserById(userId) {
    const userRes = await db.query(
      `SELECT
         u.id, u.name, u.email, u.role, u.is_active, u.created_at, u.updated_at,
         COUNT(DISTINCT b.id)::int AS brief_count,
         MAX(s.last_seen_at) AS last_active_at
       FROM users u
       LEFT JOIN briefs b ON b.user_id = u.id
       LEFT JOIN sessions s ON s.user_id = u.id
       WHERE u.id = $1
       GROUP BY u.id`,
      [userId]
    );

    if (userRes.rows.length === 0) return null;

    const briefsRes = await db.query(
      `SELECT id, title, channel, engine_mode, clarity_score, created_at, updated_at
       FROM briefs
       WHERE user_id = $1
       ORDER BY updated_at DESC
       LIMIT 10`,
      [userId]
    );

    const activityRes = await db.query(
      `SELECT a.id, a.actor_user_id, a.action, a.target_type, a.target_id, a.details, a.created_at,
              u.name AS actor_name, u.email AS actor_email
       FROM activity_logs a
       LEFT JOIN users u ON u.id = a.actor_user_id
       WHERE a.actor_user_id = $1 OR (a.target_type = 'user' AND a.target_id = $2)
       ORDER BY a.created_at DESC
       LIMIT 15`,
      [userId, String(userId)]
    );

    return {
      user: mapUserRow(userRes.rows[0]),
      recentBriefs: briefsRes.rows.map((r) => ({
        id: r.id,
        title: r.title,
        channel: r.channel,
        engineMode: r.engine_mode,
        clarityScore: r.clarity_score,
        createdAt: new Date(r.created_at).toISOString(),
        updatedAt: new Date(r.updated_at).toISOString(),
      })),
      recentActivity: activityRes.rows.map(mapActivityRow),
    };
  }

  async function updateUser(actorUserId, targetUserId, patch) {
    return db.withTransaction(async (client) => {
      const targetRes = await client.query(
        'SELECT id, name, email, role, is_active FROM users WHERE id = $1 FOR UPDATE',
        [targetUserId]
      );
      if (targetRes.rows.length === 0) return { notFound: true };
      const current = targetRes.rows[0];

      const nextRole = patch.role !== undefined ? patch.role : current.role;
      const nextActive = patch.isActive !== undefined ? patch.isActive : current.is_active;

      const wasActiveAdmin = current.role === 'admin' && current.is_active === true;
      const remainsActiveAdmin = nextRole === 'admin' && nextActive === true;

      if (wasActiveAdmin && !remainsActiveAdmin) {
        const adminCountRes = await client.query(
          "SELECT COUNT(*)::int AS cnt FROM users WHERE role = 'admin' AND is_active = TRUE"
        );
        if (Number(adminCountRes.rows[0]?.cnt ?? 0) <= 1) {
          const err = new Error(
            'Cannot demote or suspend the last active administrator.'
          );
          err.statusCode = 409;
          throw err;
        }
      }

      const updatedRes = await client.query(
        `UPDATE users
         SET role = $1, is_active = $2, updated_at = NOW()
         WHERE id = $3
         RETURNING id, name, email, role, is_active, created_at, updated_at`,
        [nextRole, nextActive, targetUserId]
      );

      // Immediately revoke active sessions if user was suspended
      if (current.is_active && !nextActive) {
        await client.query('DELETE FROM sessions WHERE user_id = $1', [targetUserId]);
      }

      if (patch.role !== undefined && patch.role !== current.role) {
        await logActivity(client, {
          actorUserId,
          action: 'admin.user_role_changed',
          targetType: 'user',
          targetId: targetUserId,
          details: {
            email: current.email,
            previousRole: current.role,
            newRole: nextRole,
          },
        });
      }

      if (patch.isActive !== undefined && patch.isActive !== current.is_active) {
        await logActivity(client, {
          actorUserId,
          action: nextActive ? 'admin.user_reactivated' : 'admin.user_suspended',
          targetType: 'user',
          targetId: targetUserId,
          details: { email: current.email },
        });
      }

      const briefCountRes = await client.query(
        'SELECT COUNT(*)::int AS cnt FROM briefs WHERE user_id = $1',
        [targetUserId]
      );

      return {
        user: mapUserRow({
          ...updatedRes.rows[0],
          brief_count: briefCountRes.rows[0]?.cnt ?? 0,
        }),
      };
    });
  }

  async function deleteUser(actorUserId, targetUserId) {
    if (String(actorUserId) === String(targetUserId)) {
      const err = new Error('Administrators cannot delete their own active account.');
      err.statusCode = 400;
      throw err;
    }

    return db.withTransaction(async (client) => {
      const targetRes = await client.query(
        'SELECT id, name, email, role, is_active FROM users WHERE id = $1 FOR UPDATE',
        [targetUserId]
      );
      if (targetRes.rows.length === 0) return { deleted: false };
      const target = targetRes.rows[0];

      if (target.role === 'admin' && target.is_active) {
        const adminCountRes = await client.query(
          "SELECT COUNT(*)::int AS cnt FROM users WHERE role = 'admin' AND is_active = TRUE"
        );
        if (Number(adminCountRes.rows[0]?.cnt ?? 0) <= 1) {
          const err = new Error('Cannot delete the last active administrator.');
          err.statusCode = 409;
          throw err;
        }
      }

      await logActivity(client, {
        actorUserId,
        action: 'admin.user_deleted',
        targetType: 'user',
        targetId: targetUserId,
        details: { email: target.email, name: target.name, role: target.role },
      });

      await client.query('DELETE FROM users WHERE id = $1', [targetUserId]);
      return { deleted: true };
    });
  }

  async function listAllBriefs({
    search = '',
    channel = '',
    engineMode = '',
    page = 1,
    limit = 20,
  } = {}) {
    const safePage = Math.max(1, Number.parseInt(page, 10) || 1);
    const safeLimit = Math.max(1, Math.min(100, Number.parseInt(limit, 10) || 20));
    const offset = (safePage - 1) * safeLimit;

    const conditions = [];
    const params = [];

    if (search && search.trim()) {
      params.push(`%${search.trim()}%`);
      conditions.push(
        `(b.title ILIKE $${params.length} OR u.name ILIKE $${params.length} OR u.email ILIKE $${params.length})`
      );
    }
    if (channel && channel.trim()) {
      params.push(channel.trim());
      conditions.push(`b.channel = $${params.length}`);
    }
    if (engineMode === 'gemini' || engineMode === 'rule-based') {
      params.push(engineMode);
      conditions.push(`b.engine_mode = $${params.length}`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const countRes = await db.query(
      `SELECT COUNT(*)::int AS total
       FROM briefs b
       INNER JOIN users u ON u.id = b.user_id
       ${whereClause}`,
      params
    );
    const total = Number(countRes.rows[0]?.total ?? 0);

    const listParams = [...params, safeLimit, offset];
    const { rows } = await db.query(
      `SELECT
         b.id, b.title, b.channel, b.engine_mode, b.clarity_score, b.summary,
         b.created_at, b.updated_at,
         u.id AS owner_id, u.name AS owner_name, u.email AS owner_email
       FROM briefs b
       INNER JOIN users u ON u.id = b.user_id
       ${whereClause}
       ORDER BY b.created_at DESC
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams
    );

    return {
      items: rows.map((r) => ({
        id: r.id,
        title: r.title,
        channel: r.channel,
        engineMode: r.engine_mode,
        clarityScore: r.clarity_score,
        summary: r.summary,
        ownerId: r.owner_id,
        ownerName: r.owner_name,
        ownerEmail: r.owner_email,
        createdAt: new Date(r.created_at).toISOString(),
        updatedAt: new Date(r.updated_at).toISOString(),
      })),
      pagination: {
        page: safePage,
        limit: safeLimit,
        total,
        totalPages: Math.max(1, Math.ceil(total / safeLimit)),
      },
    };
  }

  async function getBriefByIdAdmin(briefId, briefRepo) {
    const ownerRes = await db.query(
      `SELECT b.user_id, u.name AS owner_name, u.email AS owner_email, u.role AS owner_role
       FROM briefs b
       INNER JOIN users u ON u.id = b.user_id
       WHERE b.id = $1`,
      [briefId]
    );
    if (ownerRes.rows.length === 0) return null;
    const row = ownerRes.rows[0];
    const brief = await briefRepo.getBriefByIdForUser(row.user_id, briefId);
    if (!brief) return null;
    return {
      ...brief,
      owner: {
        id: row.user_id,
        name: row.owner_name,
        email: row.owner_email,
        role: row.owner_role,
      },
    };
  }

  async function deleteBriefAdmin(actorUserId, briefId) {
    return db.withTransaction(async (client) => {
      const existing = await client.query(
        'SELECT id, title, user_id FROM briefs WHERE id = $1 FOR UPDATE',
        [briefId]
      );
      if (existing.rows.length === 0) return false;
      const b = existing.rows[0];

      await client.query('DELETE FROM briefs WHERE id = $1', [briefId]);
      await logActivity(client, {
        actorUserId,
        action: 'admin.brief_deleted',
        targetType: 'brief',
        targetId: briefId,
        details: { title: b.title, ownerUserId: b.user_id },
      });
      return true;
    });
  }

  async function getAiUsageReport({ days = 14, status = '', provider = '' } = {}) {
    const safeDays = Math.max(1, Math.min(90, Number.parseInt(days, 10) || 14));

    const summaryRes = await db.query(`
      SELECT
        COUNT(*)::int AS total_requests,
        COUNT(*) FILTER (WHERE request_status = 'success')::int AS success_count,
        COUNT(*) FILTER (WHERE request_status = 'failed')::int AS failed_count,
        COUNT(*) FILTER (WHERE request_status = 'fallback')::int AS fallback_count,
        COUNT(*) FILTER (WHERE token_usage IS NOT NULL)::int AS token_reported_count,
        SUM(token_usage)::bigint AS total_tokens_reported
      FROM ai_usage_logs
    `);

    const byModelRes = await db.query(`
      SELECT
        provider,
        COALESCE(NULLIF(model, ''), 'unknown') AS model,
        COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE request_status = 'success')::int AS success_count,
        COUNT(*) FILTER (WHERE request_status IN ('failed', 'fallback'))::int AS error_count,
        SUM(token_usage)::bigint AS total_tokens_reported,
        COUNT(*) FILTER (WHERE token_usage IS NOT NULL)::int AS token_reported_count
      FROM ai_usage_logs
      GROUP BY provider, COALESCE(NULLIF(model, ''), 'unknown')
      ORDER BY total DESC
    `);

    const trendRes = await db.query(
      `SELECT
         TO_CHAR(d::date, 'YYYY-MM-DD') AS day,
         COUNT(l.id) FILTER (WHERE l.request_status = 'success')::int AS success,
         COUNT(l.id) FILTER (WHERE l.request_status IN ('failed', 'fallback'))::int AS failed
       FROM GENERATE_SERIES(CURRENT_DATE - ($1::int - 1) * INTERVAL '1 day', CURRENT_DATE, INTERVAL '1 day') AS d
       LEFT JOIN ai_usage_logs l ON DATE_TRUNC('day', l.created_at) = d::date
       GROUP BY d::date
       ORDER BY d::date ASC`,
      [safeDays]
    );

    const errConditions = ["l.request_status IN ('failed', 'fallback')"];
    const errParams = [];
    if (status && ['success', 'failed', 'fallback'].includes(status)) {
      errConditions[0] = `l.request_status = $${errParams.push(status)}`;
    }
    if (provider && provider.trim()) {
      errParams.push(provider.trim());
      errConditions.push(`l.provider = $${errParams.length}`);
    }

    const recentLogsRes = await db.query(
      `SELECT
         l.id, l.user_id, l.provider, l.model, l.request_status, l.error_message,
         l.token_usage, l.created_at, u.name AS user_name, u.email AS user_email
       FROM ai_usage_logs l
       LEFT JOIN users u ON u.id = l.user_id
       WHERE ${errConditions.join(' AND ')}
       ORDER BY l.created_at DESC
       LIMIT 25`,
      errParams
    );

    const s = summaryRes.rows[0] || {};
    const tokenReportedCount = Number(s.token_reported_count ?? 0);
    return {
      summary: {
        totalRequests: Number(s.total_requests ?? 0),
        successCount: Number(s.success_count ?? 0),
        failedCount: Number(s.failed_count ?? 0),
        fallbackCount: Number(s.fallback_count ?? 0),
        tokenReportedCount,
        totalTokensReported:
          tokenReportedCount > 0 && s.total_tokens_reported !== null
            ? Number(s.total_tokens_reported)
            : null,
      },
      byProviderModel: byModelRes.rows.map((r) => ({
        provider: r.provider,
        model: r.model,
        total: Number(r.total),
        successCount: Number(r.success_count),
        errorCount: Number(r.error_count),
        tokenReportedCount: Number(r.token_reported_count),
        totalTokensReported:
          Number(r.token_reported_count) > 0 && r.total_tokens_reported !== null
            ? Number(r.total_tokens_reported)
            : null,
      })),
      trend: trendRes.rows.map((r) => ({
        day: r.day,
        success: Number(r.success),
        failed: Number(r.failed),
      })),
      recentEvents: recentLogsRes.rows.map((r) => ({
        id: Number(r.id),
        userId: r.user_id,
        userName: r.user_name || 'Unknown',
        userEmail: r.user_email || null,
        provider: r.provider,
        model: r.model || 'Unavailable',
        requestStatus: r.request_status,
        errorMessage: r.error_message || null,
        tokenUsage: r.token_usage !== null ? Number(r.token_usage) : null,
        createdAt: new Date(r.created_at).toISOString(),
      })),
    };
  }

  async function listActivityLogs({
    action = '',
    userId = '',
    from = '',
    to = '',
    search = '',
    page = 1,
    limit = 30,
  } = {}) {
    const safePage = Math.max(1, Number.parseInt(page, 10) || 1);
    const safeLimit = Math.max(1, Math.min(100, Number.parseInt(limit, 10) || 30));
    const offset = (safePage - 1) * safeLimit;

    const conditions = [];
    const params = [];

    if (action && action.trim()) {
      params.push(action.trim());
      conditions.push(`a.action = $${params.length}`);
    }
    if (userId && userId.trim()) {
      params.push(userId.trim());
      conditions.push(`a.actor_user_id = $${params.length}::uuid`);
    }
    if (from && /^\d{4}-\d{2}-\d{2}/.test(from.trim())) {
      params.push(from.trim());
      conditions.push(`a.created_at >= $${params.length}::timestamptz`);
    }
    if (to && /^\d{4}-\d{2}-\d{2}/.test(to.trim())) {
      params.push(`${to.trim().slice(0, 10)}T23:59:59.999Z`);
      conditions.push(`a.created_at <= $${params.length}::timestamptz`);
    }
    if (search && search.trim()) {
      params.push(`%${search.trim()}%`);
      conditions.push(
        `(a.action ILIKE $${params.length} OR a.target_id ILIKE $${params.length} OR u.email ILIKE $${params.length} OR u.name ILIKE $${params.length})`
      );
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const countRes = await db.query(
      `SELECT COUNT(*)::int AS total
       FROM activity_logs a
       LEFT JOIN users u ON u.id = a.actor_user_id
       ${whereClause}`,
      params
    );
    const total = Number(countRes.rows[0]?.total ?? 0);

    const listParams = [...params, safeLimit, offset];
    const { rows } = await db.query(
      `SELECT
         a.id, a.actor_user_id, a.action, a.target_type, a.target_id, a.details, a.created_at,
         u.name AS actor_name, u.email AS actor_email
       FROM activity_logs a
       LEFT JOIN users u ON u.id = a.actor_user_id
       ${whereClause}
       ORDER BY a.created_at DESC
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams
    );

    const actionsRes = await db.query(
      'SELECT DISTINCT action FROM activity_logs ORDER BY action ASC LIMIT 50'
    );

    return {
      items: rows.map(mapActivityRow),
      availableActions: actionsRes.rows.map((r) => r.action),
      pagination: {
        page: safePage,
        limit: safeLimit,
        total,
        totalPages: Math.max(1, Math.ceil(total / safeLimit)),
      },
    };
  }

  async function updateSettingsAndProfile(actorUserId, patch) {
    return db.withTransaction(async (client) => {
      const currentSettings = await getSettings();
      const nextSettings = {
        maintenanceMode:
          patch.maintenanceMode !== undefined
            ? patch.maintenanceMode
            : currentSettings.maintenanceMode,
        allowRegistration:
          patch.allowRegistration !== undefined
            ? patch.allowRegistration
            : currentSettings.allowRegistration,
        maintenanceMessage:
          patch.maintenanceMessage !== undefined
            ? patch.maintenanceMessage
            : currentSettings.maintenanceMessage,
        maxBriefsPerUser:
          patch.maxBriefsPerUser !== undefined
            ? patch.maxBriefsPerUser
            : currentSettings.maxBriefsPerUser,
        sessionTtlDays:
          patch.sessionTtlDays !== undefined
            ? patch.sessionTtlDays
            : currentSettings.sessionTtlDays,
      };

      const hasSettingsUpdate =
        patch.maintenanceMode !== undefined ||
        patch.allowRegistration !== undefined ||
        patch.maintenanceMessage !== undefined ||
        patch.maxBriefsPerUser !== undefined ||
        patch.sessionTtlDays !== undefined;

      if (hasSettingsUpdate) {
        await client.query(
          `INSERT INTO app_settings (key, value, updated_by, updated_at)
           VALUES ('system', $1::jsonb, $2, NOW())
           ON CONFLICT (key) DO UPDATE
           SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
          [JSON.stringify(nextSettings), actorUserId]
        );
        await logActivity(client, {
          actorUserId,
          action: 'admin.settings_updated',
          targetType: 'settings',
          targetId: 'system',
          details: nextSettings,
        });
      }

      if (patch.adminName !== undefined) {
        await client.query(
          'UPDATE users SET name = $1, updated_at = NOW() WHERE id = $2',
          [patch.adminName, actorUserId]
        );
        await logActivity(client, {
          actorUserId,
          action: 'admin.profile_updated',
          targetType: 'user',
          targetId: actorUserId,
          details: { name: patch.adminName },
        });
      }

      if (patch.newPassword && patch.currentPassword) {
        const userRes = await client.query(
          'SELECT password_hash FROM users WHERE id = $1 FOR UPDATE',
          [actorUserId]
        );
        if (userRes.rows.length === 0) {
          const err = new Error('Administrator account not found.');
          err.statusCode = 404;
          throw err;
        }
        const ok = await verifyPassword(
          patch.currentPassword,
          userRes.rows[0].password_hash
        );
        if (!ok) {
          const err = new Error('Current password is incorrect.');
          err.statusCode = 400;
          throw err;
        }
        const nextHash = await hashPassword(patch.newPassword);
        await client.query(
          'UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2',
          [nextHash, actorUserId]
        );
        await logActivity(client, {
          actorUserId,
          action: 'admin.password_changed',
          targetType: 'user',
          targetId: actorUserId,
          details: {},
        });
      }

      const freshUserRes = await client.query(
        'SELECT id, name, email, role, is_active, created_at FROM users WHERE id = $1',
        [actorUserId]
      );
      const u = freshUserRes.rows[0];
      return {
        settings: nextSettings,
        user: u
          ? {
              id: u.id,
              name: u.name,
              email: u.email,
              role: u.role,
              isActive: u.is_active,
              createdAt: new Date(u.created_at).toISOString(),
            }
          : null,
      };
    });
  }

  return {
    getSettings,
    getOverviewStats,
    listUsers,
    getUserById,
    updateUser,
    deleteUser,
    listAllBriefs,
    getBriefByIdAdmin,
    deleteBriefAdmin,
    getAiUsageReport,
    listActivityLogs,
    updateSettingsAndProfile,
  };
}
