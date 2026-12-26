import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');
const ENV_PATH = path.join(ROOT_DIR, '.env');
const EXAMPLE_PATH = path.join(ROOT_DIR, '.env.example');

if (fs.existsSync(ENV_PATH)) {
  console.log('[ORBIT-ENV] .env already exists; refusing to overwrite existing secrets.');
  process.exit(0);
}

const template = fs.readFileSync(EXAMPLE_PATH, 'utf8');
const internalKey = crypto.randomBytes(32).toString('hex');
const content = template.replace(
  /^INTERNAL_API_KEY=.*$/m,
  `INTERNAL_API_KEY=${internalKey}`
);

fs.writeFileSync(ENV_PATH, content, { encoding: 'utf8', mode: 0o600 });
console.log('[ORBIT-ENV] Created .env with a generated 256-bit INTERNAL_API_KEY.');
console.log('[ORBIT-ENV] Next step: set your PostgreSQL credentials in DATABASE_URL inside .env.');
