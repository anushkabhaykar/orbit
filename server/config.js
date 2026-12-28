import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

dotenv.config({ path: path.join(ROOT_DIR, '.env'), quiet: true });

function parseBoolean(value, fallback = false) {
  if (value === undefined || value === '') return fallback;
  return ['true', '1', 'yes', 'on'].includes(String(value).trim().toLowerCase());
}

function parseOrigins(raw, isProduction) {
  const cleaned = String(raw || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

  if (cleaned.length > 0) return cleaned;
  if (isProduction) return [];
  return ['http://localhost:5173', 'http://127.0.0.1:5173'];
}

export function loadConfig() {
  const nodeEnv = process.env.NODE_ENV?.trim() || 'development';
  const isProduction = nodeEnv === 'production';

  return {
    nodeEnv,
    isProduction,
    port: Number.parseInt(process.env.PORT || '3001', 10),
    host: process.env.HOST?.trim() || (isProduction ? '0.0.0.0' : '127.0.0.1'),
    databaseUrl: process.env.DATABASE_URL?.trim() || '',
    databaseSsl: parseBoolean(process.env.DATABASE_SSL, false),
    databaseSslRejectUnauthorized: parseBoolean(
      process.env.DATABASE_SSL_REJECT_UNAUTHORIZED,
      true
    ),
    pythonServiceUrl: (
      process.env.PYTHON_SERVICE_URL?.trim() || 'http://127.0.0.1:8001'
    ).replace(/\/+$/, ''),
    internalApiKey: process.env.INTERNAL_API_KEY?.trim() || '',
    corsOrigins: parseOrigins(process.env.CORS_ORIGINS, isProduction),
    sessionCookieName: process.env.SESSION_COOKIE_NAME?.trim() || 'orbit_session',
    workspaceCookieName:
      process.env.WORKSPACE_COOKIE_NAME?.trim() || 'orbit_workspace_token',
    workspaceIsolation: parseBoolean(process.env.WORKSPACE_ISOLATION, false),
    adminSessionCookieName:
      process.env.ADMIN_SESSION_COOKIE_NAME?.trim() || 'orbit_admin_session',
    sessionTtlMs:
      Math.max(1, Number.parseInt(process.env.SESSION_TTL_DAYS || '7', 10)) *
      24 *
      60 *
      60 *
      1000,
    sessionCookieSecure: parseBoolean(
      process.env.SESSION_COOKIE_SECURE,
      isProduction
    ),
    trustProxy: parseBoolean(process.env.TRUST_PROXY, false),
    demoAdminEnabled:
      !isProduction && parseBoolean(process.env.DEMO_ADMIN_ENABLED, false),
    demoAdminEmail: (process.env.DEMO_ADMIN_EMAIL?.trim() || '').toLowerCase(),
    demoAdminPassword: process.env.DEMO_ADMIN_PASSWORD || '',
    rootDir: ROOT_DIR,
  };
}

export function validateStartupConfig(config) {
  const errors = [];
  if (!config.databaseUrl) {
    errors.push('DATABASE_URL is missing. Set it in .env before starting the server.');
  }
  if (!config.internalApiKey || config.internalApiKey.length < 16) {
    errors.push(
      'INTERNAL_API_KEY must be set in .env and be at least 16 characters long.'
    );
  }
  if (config.isProduction && config.corsOrigins.length === 0) {
    errors.push('CORS_ORIGINS must be configured in production.');
  }
  if (!Number.isInteger(config.port) || config.port < 1 || config.port > 65535) {
    errors.push('PORT must be a valid TCP port number (1-65535).');
  }
  return errors;
}
