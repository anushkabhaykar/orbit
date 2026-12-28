import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');
const isWindows = process.platform === 'win32';

function loadEnvIntoProcess() {
  const envPath = path.join(ROOT_DIR, '.env');
  if (!fs.existsSync(envPath)) return;
  const raw = fs.readFileSync(envPath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq < 1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      if (val.length >= 2) val = val.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

const CRITICAL_MODULES = [
  ['fastapi', 'fastapi'],
  ['uvicorn', 'uvicorn[standard]'],
  ['pydantic', 'pydantic'],
  ['httpx', 'httpx'],
  ['dotenv', 'python-dotenv'],
  ['pytest', 'pytest'],
  ['pypdf', 'pypdf'],
  ['docx', 'python-docx'],
  ['numpy', 'numpy'],
  ['cv2', 'opencv-python-headless'],
  ['pymupdf', 'pymupdf'],
  ['PIL', 'Pillow'],
  ['rapidocr_onnxruntime', 'rapidocr-onnxruntime'],
];

export function resolveVenvPython(rootDir = ROOT_DIR) {
  const candidates = isWindows
    ? [
        path.join(rootDir, 'python_service', '.venv', 'Scripts', 'python.exe'),
        path.join(rootDir, 'python_service', 'venv', 'Scripts', 'python.exe'),
      ]
    : [
        path.join(rootDir, 'python_service', '.venv', 'bin', 'python'),
        path.join(rootDir, 'python_service', 'venv', 'bin', 'python'),
      ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

const mode = process.argv[2] || 'serve';
loadEnvIntoProcess();
const pythonBin = resolveVenvPython();

if (!pythonBin) {
  console.error(
    '[ORBIT-PYTHON] Virtual environment not found at python_service/.venv.'
  );
  console.error(
    '[ORBIT-PYTHON] Run .\\setup.bat (or .\\scripts\\setup.ps1) to create it and install dependencies.'
  );
  process.exit(1);
}

if (mode === 'verify') {
  const missing = [];
  for (const [modName, pkgName] of CRITICAL_MODULES) {
    const res = spawnSync(pythonBin, ['-W', 'ignore', '-c', `import ${modName}`], {
      cwd: ROOT_DIR,
      encoding: 'utf8',
      windowsHide: true,
    });
    if (res.status !== 0) {
      missing.push({ modName, pkgName });
    }
  }
  if (missing.length > 0) {
    console.error('[ORBIT-PYTHON] Missing Python modules detected in virtual environment:');
    for (const item of missing) {
      console.error(`  - import ${item.modName} (package: ${item.pkgName})`);
    }
    console.error(
      '[ORBIT-PYTHON] Run: .\\python_service\\.venv\\Scripts\\python.exe -m pip install -r python_service\\requirements.txt'
    );
    process.exit(1);
  }
  console.log(`[ORBIT-PYTHON] All ${CRITICAL_MODULES.length} required Python dependencies verified OK.`);
  process.exit(0);
}

const isProd =
  process.env.NODE_ENV?.trim() === 'production' ||
  Boolean(process.env.RENDER) ||
  Boolean(process.env.RAILWAY_ENVIRONMENT);
const defaultHost = isProd ? '0.0.0.0' : '127.0.0.1';
const pyHost =
  process.env.PYTHON_SERVICE_HOST?.trim() ||
  process.env.HOST?.trim() ||
  defaultHost;
const pyPort = String(
  process.env.PYTHON_SERVICE_PORT?.trim() ||
    process.env.PORT?.trim() ||
    '8001'
);

const args =
  mode === 'test'
    ? ['-m', 'pytest', 'python_service/tests', ...process.argv.slice(3)]
    : [
        '-m',
        'uvicorn',
        'app.main:app',
        '--app-dir',
        'python_service',
        '--host',
        pyHost,
        '--port',
        pyPort,
        ...process.argv.slice(3),
      ];

const child = spawn(pythonBin, args, {
  cwd: ROOT_DIR,
  env: { ...process.env, PYTHONUNBUFFERED: '1' },
  stdio: 'inherit',
  windowsHide: mode !== 'serve',
});

child.on('exit', (code) => {
  process.exit(code ?? 0);
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    try {
      child.kill(sig);
    } catch {
      // Ignore exit race
    }
  });
}
