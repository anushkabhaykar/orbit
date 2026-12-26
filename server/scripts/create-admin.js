import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { loadConfig } from '../config.js';
import { logActivity } from '../lib/auditLogger.js';
import { createBriefRepository } from '../lib/briefRepository.js';
import { hashPassword } from '../lib/crypto.js';
import { createDatabase } from '../lib/db.js';
import { runMigrations } from '../lib/migrate.js';
import { RegisterSchema } from '../lib/schemas.js';

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token.startsWith('--') && i + 1 < argv.length) {
      args[token.slice(2)] = argv[i + 1];
      i += 1;
    }
  }
  return args;
}

async function main() {
  const config = loadConfig();
  if (!config.databaseUrl) {
    console.error('[ORBIT-ADMIN] DATABASE_URL is missing in .env.');
    process.exit(1);
  }

  const cli = parseArgs(process.argv.slice(2));
  const rl = readline.createInterface({ input, output });

  let name = cli.name || process.env.ORBIT_ADMIN_NAME || '';
  let email = cli.email || process.env.ORBIT_ADMIN_EMAIL || '';
  let password = cli.password || process.env.ORBIT_ADMIN_PASSWORD || '';

  try {
    if (!email) {
      email = await rl.question('Admin email address: ');
    }
    if (!name) {
      name = await rl.question('Admin full name (e.g. ORBIT Administrator): ');
    }
    if (!password) {
      password = await rl.question('Admin password (min 8 chars): ');
    }
  } finally {
    rl.close();
  }

  const parsed = RegisterSchema.safeParse({
    name: name || 'ORBIT Admin',
    email,
    password,
  });
  if (!parsed.success) {
    console.error(
      '[ORBIT-ADMIN] Validation failed:',
      parsed.error.issues[0]?.message || 'Invalid input'
    );
    process.exit(1);
  }

  const db = createDatabase(config);
  const briefRepo = createBriefRepository(db, config);

  try {
    await runMigrations(db);
    const passwordHash = await hashPassword(parsed.data.password);

    const adminUser = await db.withTransaction(async (client) => {
      const existing = await client.query(
        'SELECT id, name, email, role FROM users WHERE email = $1 FOR UPDATE',
        [parsed.data.email]
      );

      let userRow;
      let action;
      if (existing.rows.length > 0) {
        const updated = await client.query(
          `UPDATE users
           SET name = $1, password_hash = $2, role = 'admin', is_active = TRUE, updated_at = NOW()
           WHERE id = $3
           RETURNING id, name, email, role, is_active`,
          [parsed.data.name, passwordHash, existing.rows[0].id]
        );
        userRow = updated.rows[0];
        action = 'admin.bootstrap_promoted';
      } else {
        const inserted = await client.query(
          `INSERT INTO users (name, email, password_hash, role, is_active)
           VALUES ($1, $2, $3, 'admin', TRUE)
           RETURNING id, name, email, role, is_active`,
          [parsed.data.name, parsed.data.email, passwordHash]
        );
        userRow = inserted.rows[0];
        await briefRepo.seedStarterBriefs(client, userRow.id);
        action = 'admin.bootstrap_created';
      }

      await logActivity(client, {
        actorUserId: userRow.id,
        action,
        targetType: 'user',
        targetId: userRow.id,
        details: { email: userRow.email, role: 'admin' },
      });

      return userRow;
    });

    console.log(
      `[ORBIT-ADMIN] Administrator ready: ${adminUser.email} (id=${adminUser.id}, role=${adminUser.role})`
    );
  } catch (err) {
    console.error('[ORBIT-ADMIN] Failed:', err.message);
    process.exitCode = 1;
  } finally {
    await db.close().catch(() => {});
  }
}

main();
