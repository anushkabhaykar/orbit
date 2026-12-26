import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../config.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');
const NO_BROWSER = process.argv.includes('--no-browser');

const config = loadConfig();

const isWindows = process.platform === 'win32';
const pythonBin = isWindows
  ? path.join(ROOT_DIR, 'python_service', '.venv', 'Scripts', 'python.exe')
  : path.join(ROOT_DIR, 'python_service', '.venv', 'bin', 'python');
const viteBin = path.join(ROOT_DIR, 'node_modules', 'vite', 'bin', 'vite.js');

if (!fs.existsSync(pythonBin)) {
  console.error('[ORBIT] Python virtualenv not found. Run ./s.bat to set it up.');
  process.exit(1);
}
if (!fs.existsSync(viteBin)) {
  console.error('[ORBIT] Vite not found in node_modules. Run npm install first.');
  process.exit(1);
}

const children = [];
let shuttingDown = false;

function pipePrefixed(stream, tag, colorCode, isError = false) {
  if (!stream) return;
  const rl = readline.createInterface({ input: stream });
  rl.on('line', (line) => {
    const out = isError ? process.stderr : process.stdout;
    out.write(`\x1b[${colorCode}m[${tag}]\x1b[0m ${line}\n`);
  });
}

function killTree(child) {
  if (!child || child.exitCode !== null || child.killed) return;
  if (isWindows && child.pid) {
    try {
      spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      });
    } catch {
      child.kill();
    }
  } else {
    try {
      child.kill('SIGTERM');
    } catch {
      // Ignore already exited
    }
  }
}

function shutdown(exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log('\n[ORBIT] Stopping Python, Node.js, and Vite...');
  for (const { child } of children) {
    killTree(child);
  }
  setTimeout(() => process.exit(exitCode), 600).unref();
}

function launchService({ tag, colorCode, command, args, env }) {
  const child = spawn(command, args, {
    cwd: ROOT_DIR,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });

  pipePrefixed(child.stdout, tag, colorCode, false);
  pipePrefixed(child.stderr, tag, colorCode, true);

  child.on('error', (err) => {
    if (!shuttingDown) {
      console.error(`[${tag}] Failed to start: ${err.message}`);
      shutdown(1);
    }
  });

  child.on('exit', (code) => {
    if (!shuttingDown) {
      console.error(`[${tag}] Exited unexpectedly (code ${code ?? 'unknown'}).`);
      shutdown(code && code !== 0 ? code : 1);
    }
  });

  children.push({ tag, child });
  return child;
}

async function waitForUrl(url, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline && !shuttingDown) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 1_500);
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);
      if (res.status >= 200 && res.status < 500) return true;
    } catch {
      // Still starting
    }
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  return false;
}

function openBrowser(url) {
  if (NO_BROWSER || !isWindows) return;
  const chromePaths = [
    path.join(process.env.ProgramFiles || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(process.env['ProgramFiles(x86)'] || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(process.env.LocalAppData || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
  ];
  const chrome = chromePaths.find((p) => p && fs.existsSync(p));
  try {
    if (chrome) {
      const browser = spawn(chrome, [url], { detached: true, stdio: 'ignore' });
      browser.unref();
    } else {
      const fallback = spawn('cmd', ['/c', 'start', '', url], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      });
      fallback.unref();
    }
  } catch {
    // Non-fatal if browser could not be launched automatically
  }
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

const pythonPort = String(process.env.PYTHON_SERVICE_PORT || '8001');
const pythonHost = process.env.PYTHON_SERVICE_HOST || '127.0.0.1';
const nodeUrl = `http://${config.host}:${config.port}`;
const pythonUrl = `http://${pythonHost}:${pythonPort}`;
const frontendUrl = 'http://localhost:5173';

console.log('[ORBIT] Starting Python FastAPI, Node.js API, and Vite frontend...\n');

launchService({
  tag: 'PYTHON',
  colorCode: '36',
  command: pythonBin,
  args: [
    '-m',
    'uvicorn',
    'app.main:app',
    '--app-dir',
    'python_service',
    '--host',
    pythonHost,
    '--port',
    pythonPort,
  ],
  env: { PYTHONUNBUFFERED: '1' },
});

launchService({
  tag: 'NODE',
  colorCode: '32',
  command: process.execPath,
  args: ['server/index.js'],
});

launchService({
  tag: 'VITE',
  colorCode: '35',
  command: process.execPath,
  args: [viteBin, '--port', '5173'],
});

Promise.all([
  waitForUrl(`${pythonUrl}/health`),
  waitForUrl(`${nodeUrl}/api/health`),
  waitForUrl(frontendUrl),
]).then(([pyOk, nodeOk, viteOk]) => {
  if (shuttingDown) return;
  console.log('\n=============================================');
  console.log(`  Python Engine : ${pythonUrl} (${pyOk ? 'READY' : 'STARTING'})`);
  console.log(`  Node.js API   : ${nodeUrl} (${nodeOk ? 'READY' : 'STARTING'})`);
  console.log(`  Frontend UI   : ${frontendUrl} (${viteOk ? 'READY' : 'STARTING'})`);
  console.log('  Press Ctrl+C to stop all 3 services cleanly.');
  console.log('=============================================\n');
  if (viteOk) openBrowser(frontendUrl);
});
