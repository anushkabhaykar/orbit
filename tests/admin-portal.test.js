import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createApp } from '../server/app.js';
import { hashPassword } from '../server/lib/crypto.js';
import { runMigrations } from '../server/lib/migrate.js';
import { getInitialMockAnalyses } from '../src/data/mockAnalyses.js';

function createAdminTestEnv() {
  const usersById = new Map();
  const usersByEmail = new Map();
  const sessions = new Map();
  const briefs = new Map();
  const activityLogs = [];
  const aiUsageLogs = [];
  let appSettings = {
    maintenanceMode: false,
    allowRegistration: true,
    maintenanceMessage: 'Maintenance mode active.',
    maxBriefsPerUser: 50,
    sessionTtlDays: 7,
  };
  let seq = 1;

  const db = {
    configured: true,
    async checkHealth() {
      return { ok: true, status: 'connected' };
    },
    async close() {},
    async withTransaction(fn) {
      return fn(db);
    },
    async query(sql, params = []) {
      const q = sql.replace(/\s+/g, ' ').trim();

      if (q.startsWith('INSERT INTO users')) {
        const [name, email, passwordHash] = params;
        if (usersByEmail.has(email)) {
          const err = new Error('duplicate key');
          err.code = '23505';
          throw err;
        }
        const id = `00000000-0000-4000-8000-${String(seq++).padStart(12, '0')}`;
        const row = {
          id,
          name,
          email,
          password_hash: passwordHash,
          role: q.includes("'admin'") ? 'admin' : 'user',
          is_active: true,
          created_at: new Date(),
          updated_at: new Date(),
        };
        usersById.set(id, row);
        usersByEmail.set(email, row);
        return { rows: [row], rowCount: 1 };
      }

      if (q.includes('FROM users WHERE email = $1')) {
        const row = usersByEmail.get(params[0]);
        return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
      }

      if (q.startsWith('INSERT INTO sessions')) {
        const [userId, tokenHash, userAgent, ipAddress, expiresAt] = params;
        sessions.set(tokenHash, {
          id: `sess-${sessions.size + 1}`,
          user_id: userId,
          token_hash: tokenHash,
          user_agent: userAgent,
          ip_address: ipAddress,
          expires_at: expiresAt,
        });
        return { rows: [], rowCount: 1 };
      }

      if (q.includes('FROM sessions s INNER JOIN users u')) {
        const sess = sessions.get(params[0]);
        if (!sess || new Date(sess.expires_at) <= new Date()) {
          return { rows: [], rowCount: 0 };
        }
        const u = usersById.get(sess.user_id);
        if (!u) return { rows: [], rowCount: 0 };
        return {
          rows: [
            {
              session_id: sess.id,
              user_id: u.id,
              name: u.name,
              email: u.email,
              role: u.role,
              is_active: u.is_active,
              created_at: u.created_at,
            },
          ],
          rowCount: 1,
        };
      }

      if (q.startsWith('DELETE FROM sessions WHERE id = $1')) {
        for (const [k, v] of sessions.entries()) {
          if (v.id === params[0]) sessions.delete(k);
        }
        return { rows: [], rowCount: 1 };
      }

      if (q.startsWith('DELETE FROM sessions WHERE token_hash = $1')) {
        const sess = sessions.get(params[0]);
        sessions.delete(params[0]);
        return { rows: sess ? [{ user_id: sess.user_id }] : [], rowCount: sess ? 1 : 0 };
      }

      if (q.startsWith('DELETE FROM sessions WHERE user_id = $1')) {
        for (const [k, v] of sessions.entries()) {
          if (v.user_id === params[0]) sessions.delete(k);
        }
        return { rows: [], rowCount: 1 };
      }

      if (q.startsWith('INSERT INTO activity_logs')) {
        const [actorUserId, action, targetType, targetId, detailsJson] = params;
        activityLogs.push({
          id: activityLogs.length + 1,
          actor_user_id: actorUserId,
          action,
          target_type: targetType,
          target_id: targetId,
          details: JSON.parse(detailsJson || '{}'),
          created_at: new Date(),
        });
        return { rows: [], rowCount: 1 };
      }

      if (q.startsWith('INSERT INTO ai_usage_logs')) {
        const [userId, provider, model, requestStatus, errorMessage, tokenUsage] = params;
        aiUsageLogs.push({
          id: aiUsageLogs.length + 1,
          user_id: userId,
          provider,
          model,
          request_status: requestStatus,
          error_message: errorMessage,
          token_usage: tokenUsage,
          created_at: new Date(),
        });
        return { rows: [], rowCount: 1 };
      }

      return { rows: [], rowCount: 0 };
    },
  };

  async function seedAdmin({ name, email, password }) {
    const id = `00000000-0000-4000-8000-${String(seq++).padStart(12, '0')}`;
    const row = {
      id,
      name,
      email,
      password_hash: await hashPassword(password),
      role: 'admin',
      is_active: true,
      created_at: new Date(),
      updated_at: new Date(),
    };
    usersById.set(id, row);
    usersByEmail.set(email, row);
    return row;
  }

  const briefRepo = {
    async seedStarterBriefs() {
      return [];
    },
    async createBrief(userId, brief) {
      const id = `brief-adm-${briefs.size + 1}`;
      const record = {
        ...brief,
        id,
        userId,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      briefs.set(id, record);
      return stripOwner(record);
    },
    async importBriefsForUser(userId, list) {
      const imported = [];
      let skippedCount = 0;
      for (const item of list) {
        const dup = Array.from(briefs.values()).some(
          (b) => b.userId === userId && b.title === item.title && b.rawText === item.rawText
        );
        if (dup) {
          skippedCount += 1;
          continue;
        }
        imported.push(await this.createBrief(userId, item));
      }
      return { importedCount: imported.length, skippedCount, importedBriefs: imported };
    },
    async listBriefsByUser(userId) {
      return Array.from(briefs.values())
        .filter((b) => b.userId === userId)
        .map(stripOwner);
    },
    async getBriefByIdForUser(userId, id) {
      const b = briefs.get(id);
      if (!b || b.userId !== userId) return null;
      return stripOwner(b);
    },
    async updateBriefForUser(userId, id, patch) {
      const b = briefs.get(id);
      if (!b || b.userId !== userId) return null;
      const merged = { ...b, ...patch, updatedAt: new Date().toISOString() };
      briefs.set(id, merged);
      return stripOwner(merged);
    },
    async deleteBriefForUser(userId, id) {
      const b = briefs.get(id);
      if (!b || b.userId !== userId) return false;
      return briefs.delete(id);
    },
  };

  const adminRepo = {
    async getSettings() {
      return { ...appSettings, updatedAt: new Date().toISOString() };
    },
    async getOverviewStats() {
      const users = Array.from(usersById.values());
      return {
        stats: {
          totalUsers: users.length,
          activeUsers: users.filter((u) => u.is_active).length,
          suspendedUsers: users.filter((u) => !u.is_active).length,
          activeAdmins: users.filter((u) => u.role === 'admin' && u.is_active).length,
          totalBriefs: briefs.size,
          briefsToday: briefs.size,
          totalAiRequests: aiUsageLogs.length,
          successfulAiRequests: aiUsageLogs.filter((l) => l.request_status === 'success').length,
          failedAiRequests: aiUsageLogs.filter((l) => l.request_status !== 'success').length,
        },
        charts: { userRegistrations: [], briefCreations: [] },
        recentActivity: activityLogs.slice(-8).reverse(),
        recentBriefs: Array.from(briefs.values()).slice(-6).reverse(),
      };
    },
    async listUsers({ search = '', role = '', status = '' } = {}) {
      let items = Array.from(usersById.values()).map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role,
        isActive: u.is_active,
        briefCount: Array.from(briefs.values()).filter((b) => b.userId === u.id).length,
        createdAt: u.created_at.toISOString(),
      }));
      if (search) {
        const s = search.toLowerCase();
        items = items.filter((u) => u.name.toLowerCase().includes(s) || u.email.toLowerCase().includes(s));
      }
      if (role) items = items.filter((u) => u.role === role);
      if (status === 'active') items = items.filter((u) => u.isActive);
      if (status === 'suspended') items = items.filter((u) => !u.isActive);
      return { items, pagination: { page: 1, limit: 20, total: items.length, totalPages: 1 } };
    },
    async getUserById(id) {
      const u = usersById.get(id);
      if (!u) return null;
      return {
        user: {
          id: u.id,
          name: u.name,
          email: u.email,
          role: u.role,
          isActive: u.is_active,
          briefCount: Array.from(briefs.values()).filter((b) => b.userId === u.id).length,
          createdAt: u.created_at.toISOString(),
        },
        recentBriefs: [],
        recentActivity: [],
      };
    },
    async updateUser(actorId, targetId, patch) {
      const u = usersById.get(targetId);
      if (!u) return { notFound: true };
      const nextRole = patch.role ?? u.role;
      const nextActive = patch.isActive ?? u.is_active;
      const activeAdmins = Array.from(usersById.values()).filter(
        (x) => x.role === 'admin' && x.is_active
      ).length;
      if (u.role === 'admin' && u.is_active && (nextRole !== 'admin' || !nextActive) && activeAdmins <= 1) {
        const err = new Error('Cannot demote or suspend the last active administrator.');
        err.statusCode = 409;
        throw err;
      }
      u.role = nextRole;
      u.is_active = nextActive;
      if (!nextActive) {
        await db.query('DELETE FROM sessions WHERE user_id = $1', [targetId]);
      }
      activityLogs.push({
        id: activityLogs.length + 1,
        actor_user_id: actorId,
        action: patch.role ? 'admin.user_role_changed' : nextActive ? 'admin.user_reactivated' : 'admin.user_suspended',
        target_type: 'user',
        target_id: targetId,
        details: {},
        created_at: new Date(),
      });
      return {
        user: {
          id: u.id,
          name: u.name,
          email: u.email,
          role: u.role,
          isActive: u.is_active,
          briefCount: 0,
          createdAt: u.created_at.toISOString(),
        },
      };
    },
    async deleteUser(actorId, targetId) {
      if (actorId === targetId) {
        const err = new Error('Cannot delete self.');
        err.statusCode = 400;
        throw err;
      }
      const u = usersById.get(targetId);
      if (!u) return { deleted: false };
      usersById.delete(targetId);
      usersByEmail.delete(u.email);
      activityLogs.push({
        id: activityLogs.length + 1,
        actor_user_id: actorId,
        action: 'admin.user_deleted',
        target_type: 'user',
        target_id: targetId,
        details: { email: u.email },
        created_at: new Date(),
      });
      return { deleted: true };
    },
    async listAllBriefs() {
      const items = Array.from(briefs.values()).map((b) => {
        const owner = usersById.get(b.userId);
        return {
          id: b.id,
          title: b.title,
          channel: b.channel,
          engineMode: b.engineMode,
          clarityScore: b.clarityScore,
          ownerName: owner?.name || 'Unknown',
          ownerEmail: owner?.email || '',
          createdAt: b.createdAt,
          updatedAt: b.updatedAt,
        };
      });
      return { items, pagination: { page: 1, limit: 20, total: items.length, totalPages: 1 } };
    },
    async getBriefByIdAdmin(briefId) {
      const b = briefs.get(briefId);
      if (!b) return null;
      const owner = usersById.get(b.userId);
      return {
        ...stripOwner(b),
        owner: { id: owner.id, name: owner.name, email: owner.email, role: owner.role },
      };
    },
    async deleteBriefAdmin(actorId, briefId) {
      const b = briefs.get(briefId);
      if (!b) return false;
      briefs.delete(briefId);
      activityLogs.push({
        id: activityLogs.length + 1,
        actor_user_id: actorId,
        action: 'admin.brief_deleted',
        target_type: 'brief',
        target_id: briefId,
        details: { title: b.title },
        created_at: new Date(),
      });
      return true;
    },
    async getAiUsageReport() {
      return {
        summary: {
          totalRequests: aiUsageLogs.length,
          successCount: aiUsageLogs.filter((l) => l.request_status === 'success').length,
          failedCount: aiUsageLogs.filter((l) => l.request_status === 'failed').length,
          fallbackCount: aiUsageLogs.filter((l) => l.request_status === 'fallback').length,
          tokenReportedCount: aiUsageLogs.filter((l) => l.token_usage !== null).length,
          totalTokensReported: null,
        },
        byProviderModel: [],
        trend: [],
        recentEvents: aiUsageLogs,
      };
    },
    async listActivityLogs({ action = '' } = {}) {
      let items = activityLogs.slice().reverse();
      if (action) items = items.filter((l) => l.action === action);
      return {
        items,
        availableActions: Array.from(new Set(activityLogs.map((l) => l.action))),
        pagination: { page: 1, limit: 30, total: items.length, totalPages: 1 },
      };
    },
    async updateSettingsAndProfile(actorId, patch) {
      appSettings = { ...appSettings, ...patch };
      activityLogs.push({
        id: activityLogs.length + 1,
        actor_user_id: actorId,
        action: 'admin.settings_updated',
        target_type: 'settings',
        target_id: 'system',
        details: patch,
        created_at: new Date(),
      });
      const u = usersById.get(actorId);
      return { settings: appSettings, user: { id: u.id, name: u.name, email: u.email, role: u.role, isActive: u.is_active } };
    },
  };

  function stripOwner({ userId: _u, ...rest }) {
    return rest;
  }

  let failNextAnalyze = false;
  const pythonClient = {
    async checkHealth() {
      return { ok: true, status: 'connected', geminiConfigured: false, geminiModel: 'gemini-3.5-flash-lite', mode: 'rule-based' };
    },
    async analyze({ rawText, channel, projectHint }) {
      if (failNextAnalyze) {
        failNextAnalyze = false;
        const err = new Error('Simulated Gemini timeout');
        err.statusCode = 504;
        throw err;
      }
      return {
        id: 'py-temp',
        title: projectHint || 'Admin Test Brief',
        channel,
        engineMode: 'gemini',
        clarityScore: 68,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        rawText,
        summary: 'Generated summary',
        vagueTerms: [],
        dimensions: [{ id: 'dim-1', name: 'Budget Range', status: 'missing', confidence: 0, extractedValue: 'To Be Confirmed', quote: '', reasoning: '' }],
        briefSections: [],
        deliverables: [],
        questions: [],
        pipelineTrace: [],
        aiMeta: { provider: 'gemini', model: 'gemini-3.5-flash-lite', requestStatus: 'success', tokenUsage: 142 },
      };
    },
    setFailNext(flag) {
      failNextAnalyze = flag;
    },
  };

  const config = {
    nodeEnv: 'test',
    isProduction: false,
    port: 0,
    host: '127.0.0.1',
    databaseUrl: 'postgres://mock',
    pythonServiceUrl: 'http://127.0.0.1:8001',
    internalApiKey: 'test-internal-secret-123456',
    corsOrigins: ['http://localhost:5173'],
    sessionCookieName: 'orbit_session',
    sessionTtlMs: 7 * 24 * 60 * 60 * 1000,
    sessionCookieSecure: false,
    trustProxy: false,
    rootDir: process.cwd(),
  };

  return { config, db, briefRepo, adminRepo, pythonClient, seedAdmin, activityLogs, aiUsageLogs };
}

function getCookie(res) {
  const sc = res.headers.get('set-cookie');
  assert.ok(sc);
  return sc.split(';')[0];
}

test('Admin Portal RBAC, user/brief management, AI & activity logging, local import', async () => {
  const env = createAdminTestEnv();
  const admin = await env.seedAdmin({
    name: 'Root Admin',
    email: 'admin@orbit.test',
    password: 'AdminPassword!123',
  });

  const { app, db } = createApp(env);
  // Seed a regular non-admin user row to verify non-admin accounts are denied admin login & manageable in Admin Portal
  const stdPassHash = await hashPassword('UserPassword!123');
  const seededStd = await db.query(
    'INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3)',
    ['Standard User', 'user@orbit.test', stdPassHash]
  );
  const stdUser = seededStd.rows[0];

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    // 1. Public /api/auth/register & /api/auth/login are removed
    assert.equal((await fetch(`${baseUrl}/api/auth/register`, { method: 'POST' })).status, 404);
    assert.equal((await fetch(`${baseUrl}/api/auth/login`, { method: 'POST' })).status, 404);

    // 2. Non-admin account is denied dedicated admin login with 403 and receives NO cookie
    const nonAdminLogin = await fetch(`${baseUrl}/api/admin/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'user@orbit.test', password: 'UserPassword!123' }),
    });
    assert.equal(nonAdminLogin.status, 403);
    assert.equal(nonAdminLogin.headers.get('set-cookie'), null);

    // 3. Unauthorized visitors are denied ALL admin endpoints with 401
    for (const ep of [
      '/api/admin/auth/me',
      '/api/admin/overview',
      '/api/admin/users',
      '/api/admin/briefs',
      '/api/admin/ai-usage',
      '/api/admin/activity-logs',
      '/api/admin/system-health',
      '/api/admin/settings',
    ]) {
      const denied = await fetch(`${baseUrl}${ep}`);
      assert.equal(denied.status, 401, `Expected 401 on ${ep} without admin session`);
    }

    // 4. Open workspace works without login: creates brief & tests AI logging + localStorage import
    const analyzeRes = await fetch(`${baseUrl}/api/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rawText: 'Build an agency site with Stripe payments.', channel: 'Slack' }),
    });
    assert.equal(analyzeRes.status, 201);
    const { brief: createdBrief } = await analyzeRes.json();
    assert.equal(env.aiUsageLogs.length, 1);
    assert.equal(env.aiUsageLogs[0].token_usage, 142);

    // Simulate failed AI call -> logs failure
    env.pythonClient.setFailNext(true);
    const failRes = await fetch(`${baseUrl}/api/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rawText: 'Build another mobile app.', channel: 'WhatsApp' }),
    });
    assert.equal(failRes.status, 504);
    assert.equal(env.aiUsageLogs.length, 2);
    assert.equal(env.aiUsageLogs[1].request_status, 'failed');

    // LocalStorage import avoids duplicates
    const seedBrief = getInitialMockAnalyses()[0];
    const imp1 = await fetch(`${baseUrl}/api/briefs/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ briefs: [seedBrief] }),
    });
    assert.equal(imp1.status, 200);
    assert.equal((await imp1.json()).importedCount, 1);

    const imp2 = await fetch(`${baseUrl}/api/briefs/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ briefs: [seedBrief] }),
    });
    assert.equal((await imp2.json()).skippedCount, 1);

    // 5. Dedicated Admin Login succeeds and sets orbit_admin_session
    const admLoginRes = await fetch(`${baseUrl}/api/admin/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@orbit.test', password: 'AdminPassword!123' }),
    });
    assert.equal(admLoginRes.status, 200);
    const adminCookie = getCookie(admLoginRes);
    assert.equal((await admLoginRes.json()).admin.role, 'admin');

    // 6. Dashboard overview stats reflect real data (admin + seeded stdUser + open workspace@orbit.local)
    const ov = await (await fetch(`${baseUrl}/api/admin/overview`, { headers: { Cookie: adminCookie } })).json();
    assert.equal(ov.stats.totalUsers, 3);
    assert.equal(ov.stats.totalBriefs, 2);
    assert.equal(ov.stats.totalAiRequests, 2);
    assert.equal(ov.stats.successfulAiRequests, 1);
    assert.equal(ov.stats.failedAiRequests, 1);

    // 7. Last active admin protection (cannot demote or suspend self when only 1 active admin)
    const demoteSelf = await fetch(`${baseUrl}/api/admin/users/${admin.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ role: 'user' }),
    });
    assert.equal(demoteSelf.status, 409);

    // 8. Suspend user & verify reactivation
    const suspendRes = await fetch(`${baseUrl}/api/admin/users/${stdUser.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ isActive: false }),
    });
    assert.equal(suspendRes.status, 200);

    const reactivateRes = await fetch(`${baseUrl}/api/admin/users/${stdUser.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ isActive: true }),
    });
    assert.equal(reactivateRes.status, 200);

    // 9. Admin brief inspection & deletion
    const allBriefs = await (await fetch(`${baseUrl}/api/admin/briefs`, { headers: { Cookie: adminCookie } })).json();
    assert.equal(allBriefs.items.length, 2);

    const briefDetail = await (
      await fetch(`${baseUrl}/api/admin/briefs/${createdBrief.id}`, { headers: { Cookie: adminCookie } })
    ).json();
    assert.equal(briefDetail.brief.owner.email, 'workspace@orbit.local');

    const delBrief = await fetch(`${baseUrl}/api/admin/briefs/${createdBrief.id}`, {
      method: 'DELETE',
      headers: { Cookie: adminCookie },
    });
    assert.equal(delBrief.status, 200);

    // 10. Admin activity logs, settings & system health
    const logs = await (
      await fetch(`${baseUrl}/api/admin/activity-logs`, { headers: { Cookie: adminCookie } })
    ).json();
    assert.ok(logs.items.some((l) => l.action === 'admin.brief_deleted'));
    assert.ok(logs.items.some((l) => l.action === 'admin.user_suspended'));

    const health = await (
      await fetch(`${baseUrl}/api/admin/system-health`, { headers: { Cookie: adminCookie } })
    ).json();
    assert.equal(health.overallStatus, 'healthy');

    const updSet = await fetch(`${baseUrl}/api/admin/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ allowRegistration: false }),
    });
    assert.equal(updSet.status, 200);

    // Delete non-admin user cleanly
    const delUser = await fetch(`${baseUrl}/api/admin/users/${stdUser.id}`, {
      method: 'DELETE',
      headers: { Cookie: adminCookie },
    });
    assert.equal(delUser.status, 200);

    // 11. Admin logout revokes admin access cleanly
    const admLogout = await fetch(`${baseUrl}/api/admin/auth/logout`, {
      method: 'POST',
      headers: { Cookie: adminCookie },
    });
    assert.equal(admLogout.status, 200);
    assert.equal(
      (await fetch(`${baseUrl}/api/admin/overview`, { headers: { Cookie: adminCookie } })).status,
      401
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Database migration runner executes 001_init.sql and 002_admin_portal.sql idempotently', async () => {
  const executed = [];
  const applied = new Set();

  const mockDb = {
    async query(sql, params = []) {
      const s = sql.trim();
      if (s.startsWith('SELECT version FROM schema_migrations')) {
        return { rows: Array.from(applied).map((v) => ({ version: v })) };
      }
      if (s.startsWith('INSERT INTO schema_migrations')) {
        applied.add(params[0]);
        return { rows: [] };
      }
      executed.push(s);
      return { rows: [] };
    },
    async withTransaction(fn) {
      return fn(mockDb);
    },
  };

  const first = await runMigrations(mockDb);
  assert.deepEqual(first, [
    '001_init.sql',
    '002_admin_portal.sql',
    '003_production_features.sql',
    '004_round3_workflows.sql',
  ]);

  const second = await runMigrations(mockDb);
  assert.deepEqual(second, []);

  const sql002 = fs.readFileSync(
    path.resolve('server/migrations/002_admin_portal.sql'),
    'utf8'
  );
  assert.match(sql002, /CREATE TABLE IF NOT EXISTS activity_logs/i);
  assert.match(sql002, /CREATE TABLE IF NOT EXISTS ai_usage_logs/i);
  assert.match(sql002, /CREATE TABLE IF NOT EXISTS app_settings/i);
});

test('PDF exporter generates valid PDF document from brief', async () => {
  const { exportBriefToPdf } = await import('../src/utils/pdfExporter.js');
  const [sample] = getInitialMockAnalyses();
  let filename;
  try {
    filename = exportBriefToPdf(sample);
    assert.match(filename, /-orbit-brief\.pdf$/);
  } finally {
    if (filename) {
      const fs = await import('node:fs');
      const path = await import('node:path');
      const generatedPath = path.resolve(process.cwd(), filename);
      if (fs.existsSync(generatedPath)) {
        fs.unlinkSync(generatedPath);
      }
    }
  }
});

test('Dev Demo Admin shortcut works only in non-production and never overwrites existing admin passwords', async () => {
  const { hashPassword } = await import('../server/lib/crypto.js');
  const env = createAdminTestEnv();
  // Seed existing custom admin at demo email to verify password is NEVER overwritten
  const existingCustomAdmin = await env.seedAdmin({
    name: 'Existing Custom Admin',
    email: 'admin@gmail.com',
    password: 'MyCustomAdminPassword!999',
  });
  const originalHash = existingCustomAdmin.password_hash;

  // Enable dev demo matching config on dev server
  env.config.isProduction = false;
  env.config.demoAdminEnabled = true;
  env.config.demoAdminEmail = 'admin@gmail.com';
  env.config.demoAdminPassword = 'Orbit@12345';

  const { app } = createApp(env);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    // /demo exposes only boolean flag, never email or password
    const statusRes = await fetch(`${baseUrl}/api/admin/auth/demo`);
    assert.equal(statusRes.status, 200);
    const statusJson = await statusRes.json();
    assert.deepEqual(statusJson, { demoEnabled: true });

    // Demo login with mismatched custom password must fail cleanly & preserve existing password_hash!
    const mismatchRes = await fetch(`${baseUrl}/api/admin/auth/demo-login`, {
      method: 'POST',
    });
    assert.equal(mismatchRes.status, 401);
    assert.equal(existingCustomAdmin.password_hash, originalHash);

    // Custom admin still authenticates normally with original password
    const realLoginRes = await fetch(`${baseUrl}/api/admin/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'admin@gmail.com',
        password: 'MyCustomAdminPassword!999',
      }),
    });
    assert.equal(realLoginRes.status, 200);

    // When seeded via fresh dev demo email, demo-login issues HttpOnly session cookie
    env.config.demoAdminEmail = 'fresh-demo@gmail.com';
    const demoOk = await fetch(`${baseUrl}/api/admin/auth/demo-login`, {
      method: 'POST',
    });
    assert.equal(demoOk.status, 200);
    const demoCookie = getCookie(demoOk);
    const meRes = await fetch(`${baseUrl}/api/admin/auth/me`, {
      headers: { Cookie: demoCookie },
    });
    assert.equal(meRes.status, 200);
    assert.equal((await meRes.json()).admin.email, 'fresh-demo@gmail.com');

    // Switching to production immediately blocks demo shortcut (403) and returns demoEnabled: false
    env.config.isProduction = true;
    const prodStatus = await (await fetch(`${baseUrl}/api/admin/auth/demo`)).json();
    assert.equal(prodStatus.demoEnabled, false);
    const prodBlocked = await fetch(`${baseUrl}/api/admin/auth/demo-login`, {
      method: 'POST',
    });
    assert.equal(prodBlocked.status, 403);

    // Frontend AdminLoginPage displays demo credentials card cleanly only in non-production without hardcoding password in src
    const loginSrc = fs.readFileSync(path.resolve('src/pages/admin/AdminLoginPage.jsx'), 'utf8');
    assert.match(loginSrc, /Demo Admin Credentials/);
    assert.match(loginSrc, /!import\.meta\.env\.PROD/);
    assert.equal(loginSrc.includes('Orbit@12345'), false);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
  assert.ok(typeof hashPassword === 'function');
});
