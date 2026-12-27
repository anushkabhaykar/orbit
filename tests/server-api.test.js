import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/app.js';
import {
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  verifyPassword,
} from '../server/lib/crypto.js';

function createFakeEnv() {
  const usersByEmail = new Map();
  const usersById = new Map();
  const sessionsByHash = new Map();
  const briefs = new Map();
  let userSeq = 1;
  let briefSeq = 1;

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
      const normalized = sql.replace(/\s+/g, ' ').trim();

      if (normalized.startsWith('INSERT INTO users')) {
        const [name, email, passwordHash] = params;
        if (usersByEmail.has(email)) {
          const err = new Error('duplicate key');
          err.code = '23505';
          throw err;
        }
        const row = {
          id: `00000000-0000-4000-8000-${String(userSeq++).padStart(12, '0')}`,
          name,
          email,
          password_hash: passwordHash,
          role: 'user',
          is_active: true,
          created_at: new Date(),
        };
        usersByEmail.set(email, row);
        usersById.set(row.id, row);
        return { rows: [row], rowCount: 1 };
      }

      if (normalized.includes('FROM users WHERE email = $1')) {
        const row = usersByEmail.get(params[0]);
        return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
      }

      if (normalized.startsWith('INSERT INTO sessions')) {
        const [userId, tokenHash, userAgent, ipAddress, expiresAt] = params;
        sessionsByHash.set(tokenHash, {
          id: `sess-${sessionsByHash.size + 1}`,
          user_id: userId,
          token_hash: tokenHash,
          user_agent: userAgent,
          ip_address: ipAddress,
          expires_at: expiresAt,
        });
        return { rows: [], rowCount: 1 };
      }

      if (normalized.includes('FROM sessions s INNER JOIN users u')) {
        const sess = sessionsByHash.get(params[0]);
        if (!sess || new Date(sess.expires_at) <= new Date()) {
          return { rows: [], rowCount: 0 };
        }
        const u = usersById.get(sess.user_id);
        return {
          rows: [
            {
              session_id: sess.id,
              user_id: u.id,
              name: u.name,
              email: u.email,
              role: u.role || 'user',
              is_active: u.is_active !== false,
              created_at: u.created_at,
            },
          ],
          rowCount: 1,
        };
      }

      if (normalized.startsWith('DELETE FROM sessions WHERE token_hash = $1')) {
        const deleted = sessionsByHash.delete(params[0]);
        return { rows: [], rowCount: deleted ? 1 : 0 };
      }

      return { rows: [], rowCount: 0 };
    },
  };

  const briefRepo = {
    async seedStarterBriefs(_client, _userId) {
      return [];
    },
    async createBrief(userId, brief) {
      const saved = {
        ...brief,
        id: `brief-test-${briefSeq++}`,
        userId,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      briefs.set(saved.id, saved);
      return stripOwner(saved);
    },
    async listBriefsByUser(userId) {
      return Array.from(briefs.values())
        .filter((b) => b.userId === userId)
        .map(stripOwner);
    },
    async getBriefByIdForUser(userId, id) {
      const item = briefs.get(id);
      if (!item || item.userId !== userId) return null;
      return stripOwner(item);
    },
    async updateBriefForUser(userId, id, patch) {
      const item = briefs.get(id);
      if (!item || item.userId !== userId) return null;
      const merged = { ...item, ...patch, updatedAt: new Date().toISOString() };
      briefs.set(id, merged);
      return stripOwner(merged);
    },
    async deleteBriefForUser(userId, id) {
      const item = briefs.get(id);
      if (!item || item.userId !== userId) return false;
      return briefs.delete(id);
    },
  };

  function stripOwner({ userId: _ignored, ...rest }) {
    return rest;
  }

  const pythonClient = {
    async checkHealth() {
      return {
        ok: true,
        status: 'connected',
        geminiConfigured: false,
        mode: 'rule-based',
      };
    },
    async analyze({ rawText, channel, projectHint }) {
      return {
        id: 'brief-py-temp',
        title: projectHint || 'Generated Brief',
        channel,
        engineMode: 'rule-based',
        clarityScore: 40,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        rawText,
        summary: 'Test summary',
        vagueTerms: [],
        dimensions: [
          {
            id: 'dim-budget',
            name: 'Budget Range',
            status: 'missing',
            confidence: 10,
            extractedValue: 'To Be Confirmed',
            quote: '',
            reasoning: 'Missing budget',
          },
        ],
        briefSections: [{ id: 'sec-1', title: 'Overview', content: rawText }],
        deliverables: [],
        questions: [
          {
            id: 'q-budget-1',
            priority: 'high',
            dimension: 'Budget Range',
            text: 'What is your budget?',
            whyItMatters: 'Scoping',
            answer: '',
            status: 'open',
          },
        ],
        pipelineTrace: [],
      };
    },
    async resolveQuestion({ brief, questionId, answer, status }) {
      const nextQuestions = brief.questions.map((q) =>
        q.id === questionId ? { ...q, answer, status: status || 'resolved' } : q
      );
      return {
        updatedBrief: {
          ...brief,
          questions: nextQuestions,
          clarityScore: 72,
        },
        scoreDelta: 32,
        matchedDimension: 'Budget Range',
      };
    },
  };

  const config = {
    nodeEnv: 'test',
    isProduction: false,
    port: 0,
    host: '127.0.0.1',
    databaseUrl: 'postgres://unused-in-mock-test',
    databaseSsl: false,
    databaseSslRejectUnauthorized: true,
    pythonServiceUrl: 'http://127.0.0.1:8001',
    internalApiKey: 'test-key-with-at-least-16-chars',
    corsOrigins: ['http://localhost:5173'],
    sessionCookieName: 'orbit_session',
    sessionTtlMs: 7 * 24 * 60 * 60 * 1000,
    sessionCookieSecure: false,
    trustProxy: false,
    rootDir: process.cwd(),
  };

  return { config, db, briefRepo, pythonClient };
}

function extractCookie(setCookieHeader, name) {
  assert.ok(setCookieHeader, 'Expected Set-Cookie header');
  assert.match(setCookieHeader, /HttpOnly/i);
  assert.match(setCookieHeader, /SameSite=Lax/i);
  const pair = setCookieHeader.split(';')[0];
  assert.ok(pair.startsWith(`${name}=`));
  return pair;
}

test('crypto helpers hash passwords with scrypt and hash session tokens', async () => {
  const h1 = await hashPassword('StrongPass!123');
  const h2 = await hashPassword('StrongPass!123');
  assert.notEqual(h1, h2);
  assert.equal(await verifyPassword('StrongPass!123', h1), true);
  assert.equal(await verifyPassword('WrongPass!123', h1), false);

  const token = generateSessionToken();
  const tokenHash = hashSessionToken(token);
  assert.equal(tokenHash.length, 64);
  assert.notEqual(tokenHash, token);
});

test('Node API enforces security headers, CSRF origin check, auth, and user isolation', async () => {
  const env = createFakeEnv();
  const { app, db } = createApp({ ...env });
  await db.query(
    'INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3)',
    ['ORBIT Admin', 'admin@orbit.test', await hashPassword('AdminPass!123')]
  );
  // Mark seeded user as admin in mock DB
  const seeded = await db.query('SELECT id FROM users WHERE email = $1', ['admin@orbit.test']);
  const adminRow = seeded.rows[0];
  if (adminRow) adminRow.role = 'admin';

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    // 1. Health endpoint + security headers
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.headers.get('x-powered-by'), null);
    assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');
    const healthBody = await healthRes.json();
    assert.equal(healthBody.online, true);
    assert.equal(healthBody.storage, 'postgres');

    // 2. Normal user login/signup routes are removed; workspace opens directly without auth
    assert.equal(
      (await fetch(`${baseUrl}/api/auth/register`, { method: 'POST' })).status,
      404
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/auth/login`, { method: 'POST' })).status,
      404
    );
    const openBriefsRes = await fetch(`${baseUrl}/api/briefs`);
    assert.equal(openBriefsRes.status, 200);

    // 3. Admin APIs remain strictly locked behind admin authentication
    assert.equal((await fetch(`${baseUrl}/api/admin/auth/me`)).status, 401);
    assert.equal((await fetch(`${baseUrl}/api/admin/overview`)).status, 401);

    // 4. CSRF origin guard blocks unknown cross-origin mutations
    const csrfRes = await fetch(`${baseUrl}/api/analyze`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://malicious.example',
      },
      body: JSON.stringify({
        rawText: 'Need a modern website quickly.',
        channel: 'WhatsApp',
      }),
    });
    assert.equal(csrfRes.status, 403);

    // 5. Open workspace analyzes & resolves briefs directly without user login
    const analyzeRes = await fetch(`${baseUrl}/api/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        rawText: 'Need a modern website quickly with contact form.',
        channel: 'WhatsApp',
        projectHint: 'Open Project',
      }),
    });
    assert.equal(analyzeRes.status, 201);
    const { brief } = await analyzeRes.json();
    assert.equal(brief.title, 'Open Project');

    const resolveRes = await fetch(
      `${baseUrl}/api/briefs/${brief.id}/questions/q-budget-1/resolve`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answer: '$5,000', status: 'resolved' }),
      }
    );
    assert.equal(resolveRes.status, 200);
    assert.equal((await resolveRes.json()).scoreDelta, 32);

    // 6. Dedicated Admin Login rejects wrong password and protects Admin Portal
    const badAdminLogin = await fetch(`${baseUrl}/api/admin/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@orbit.test', password: 'wrong' }),
    });
    assert.equal(badAdminLogin.status, 401);

    const adminLoginRes = await fetch(`${baseUrl}/api/admin/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@orbit.test', password: 'AdminPass!123' }),
    });
    assert.equal(adminLoginRes.status, 200);
    const adminCookie = extractCookie(
      adminLoginRes.headers.get('set-cookie'),
      'orbit_admin_session'
    );
    const adminMe = await fetch(`${baseUrl}/api/admin/auth/me`, {
      headers: { Cookie: adminCookie },
    });
    assert.equal(adminMe.status, 200);
    assert.equal((await adminMe.json()).admin.role, 'admin');

    // 7. Admin logout revokes admin session immediately while workspace stays open
    const logoutRes = await fetch(`${baseUrl}/api/admin/auth/logout`, {
      method: 'POST',
      headers: { Cookie: adminCookie },
    });
    assert.equal(logoutRes.status, 200);
    assert.equal(
      (await fetch(`${baseUrl}/api/admin/auth/me`, { headers: { Cookie: adminCookie } })).status,
      401
    );
    assert.equal((await fetch(`${baseUrl}/api/briefs`)).status, 200);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
