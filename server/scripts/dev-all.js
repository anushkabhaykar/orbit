import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../config.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');
const NO_BROWSER = process.argv.includes('--no-browser');

const config = loadConfig();
const FRONTEND_PORT = Number.parseInt(process.env.FRONTEND_PORT || process.env.VITE_PORT || '5173', 10) || 5173;
const DEFAULT_FRONTEND_URL = `http://localhost:${FRONTEND_PORT}/`;

const isWindows = process.platform === 'win32';
const pythonBin = isWindows
  ? (fs.existsSync(path.join(ROOT_DIR, 'python_service', '.venv', 'Scripts', 'python.exe'))
      ? path.join(ROOT_DIR, 'python_service', '.venv', 'Scripts', 'python.exe')
      : path.join(ROOT_DIR, 'python_service', 'venv', 'Scripts', 'python.exe'))
  : (fs.existsSync(path.join(ROOT_DIR, 'python_service', '.venv', 'bin', 'python'))
      ? path.join(ROOT_DIR, 'python_service', '.venv', 'bin', 'python')
      : path.join(ROOT_DIR, 'python_service', 'venv', 'bin', 'python'));
const viteBin = path.join(ROOT_DIR, 'node_modules', 'vite', 'bin', 'vite.js');

if (!fs.existsSync(pythonBin)) {
  console.error('[ORBIT] Python virtualenv not found. Run .\\setup.bat (or .\\scripts\\setup.ps1) first.');
  process.exit(1);
}
if (!fs.existsSync(viteBin)) {
  console.error('[ORBIT] Vite not found in node_modules. Run npm ci / .\\setup.bat first.');
  process.exit(1);
}

const children = [];
let shuttingDown = false;
let viteBoundLocal = false;
let browserOpened = false;

function isPortListening(host, port, timeoutMs = 800) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    const timer = setTimeout(() => {
      socket.destroy();
      resolve(false);
    }, timeoutMs);

    socket.once('connect', () => {
      clearTimeout(timer);
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => {
      clearTimeout(timer);
      socket.destroy();
      resolve(false);
    });
  });
}

async function fetchHttpText(url, timeoutMs = 1_500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    const text = await res.text();
    return { status: res.status, text };
  } finally {
    clearTimeout(timer);
  }
}

async function ensurePortsAvailable(pythonHost, pythonPort, nodeHost, nodePort, frontendPort) {
  const [v4Busy, v6Busy, nodeBusy, pyBusy] = await Promise.all([
    isPortListening('127.0.0.1', frontendPort),
    isPortListening('::1', frontendPort),
    isPortListening(nodeHost, Number(nodePort)),
    isPortListening(pythonHost, Number(pythonPort)),
  ]);

  if (v4Busy || v6Busy) {
    let foreignTitle = '';
    for (const probeUrl of [`http://127.0.0.1:${frontendPort}/`, `http://localhost:${frontendPort}/`]) {
      try {
        const { text } = await fetchHttpText(probeUrl, 1200);
        const match = text.match(/<title>(.*?)<\/title>/i);
        if (match?.[1]) {
          foreignTitle = match[1].trim();
          break;
        }
      } catch {
        // Ignore probe read failures
      }
    }
    const appDesc = foreignTitle ? ` (currently serving "${foreignTitle}")` : '';
    console.error(
      `[ORBIT] Frontend port ${frontendPort} is already in use by another process${appDesc}.`
    );
    console.error(
      `[ORBIT] Stop the process using port ${frontendPort} (or set FRONTEND_PORT in .env) and re-run s.bat.`
    );
    process.exit(1);
  }

  if (nodeBusy) {
    console.error(
      `[ORBIT] Node.js API port ${nodePort} (${nodeHost}) is already in use. Stop the existing process and retry.`
    );
    process.exit(1);
  }

  if (pyBusy) {
    console.error(
      `[ORBIT] Python FastAPI port ${pythonPort} (${pythonHost}) is already in use. Stop the existing process and retry.`
    );
    process.exit(1);
  }
}

function pipePrefixed(stream, tag, colorCode, isError = false, onLine = null) {
  if (!stream) return;
  const rl = readline.createInterface({ input: stream });
  rl.on('line', (line) => {
    const out = isError ? process.stderr : process.stdout;
    out.write(`\x1b[${colorCode}m[${tag}]\x1b[0m ${line}\n`);
    if (onLine) onLine(line);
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

function launchService({ tag, colorCode, command, args, env, onStdoutLine }) {
  const child = spawn(command, args, {
    cwd: ROOT_DIR,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });

  pipePrefixed(child.stdout, tag, colorCode, false, onStdoutLine);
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
      const { status } = await fetchHttpText(url, 1_500);
      if (status >= 200 && status < 500) return true;
    } catch {
      // Still starting
    }
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  return false;
}

async function waitForOrbitFrontend(url, timeoutMs = 25_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline && !shuttingDown) {
    if (viteBoundLocal) {
      try {
        const { status, text } = await fetchHttpText(url, 1_500);
        if (
          status === 200 &&
          text.includes('ORBIT') &&
          text.includes('data-theme="light"')
        ) {
          return true;
        }
      } catch {
        // Still starting
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 350));
  }
  return false;
}

function openBrowser(url) {
  if (NO_BROWSER || !isWindows || browserOpened) return;
  browserOpened = true;
  const chromePaths = [
    path.join(process.env.ProgramFiles || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(process.env['ProgramFiles(x86)'] || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(process.env.LocalAppData || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
  ];
  const chrome = chromePaths.find((p) => p && fs.existsSync(p));
  try {
    if (chrome) {
      const launcher = spawn(chrome, [url], {
        detached: true,
        stdio: 'ignore',
      });
      launcher.unref();
      return;
    }
    // Fallback if Chrome is installed under a PATH alias or custom path
    const chromeAlias = spawn('cmd', ['/c', 'start', '', 'chrome', url], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    chromeAlias.on('error', () => {
      const fallback = spawn('cmd', ['/c', 'start', '', url], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      });
      fallback.unref();
    });
    chromeAlias.unref();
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
const frontendUrl = DEFAULT_FRONTEND_URL;

await ensurePortsAvailable(pythonHost, pythonPort, config.host, config.port, FRONTEND_PORT);

console.log(`[ORBIT] Project root : ${ROOT_DIR}`);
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

const pyReady = await waitForUrl(`${pythonUrl}/health`, 25_000);
if (!pyReady) {
  console.error(`[ORBIT] Python FastAPI did not respond healthy at ${pythonUrl}/health.`);
  shutdown(1);
}

launchService({
  tag: 'NODE',
  colorCode: '32',
  command: process.execPath,
  args: ['server/index.js'],
});

const nodeReady = await waitForUrl(`${nodeUrl}/api/health`, 20_000);
if (!nodeReady) {
  console.error(`[ORBIT] Node.js API did not respond healthy at ${nodeUrl}/api/health.`);
  shutdown(1);
}

launchService({
  tag: 'VITE',
  colorCode: '35',
  command: process.execPath,
  args: [viteBin, '--port', String(FRONTEND_PORT), '--strictPort'],
  onStdoutLine: (line) => {
    const clean = line.replace(/\x1b\[[0-9;]*m/g, '');
    if (new RegExp(`Local:\\s+https?:\\/\\/localhost:${FRONTEND_PORT}`, 'i').test(clean)) {
      viteBoundLocal = true;
    }
  },
});

const viteOk = await waitForOrbitFrontend(frontendUrl, 25_000);
if (!shuttingDown) {
  console.log('\n=============================================');
  console.log(`  Python Engine : ${pythonUrl} (${pyReady ? 'READY' : 'FAILED'})`);
  console.log(`  Node.js API   : ${nodeUrl} (${nodeReady ? 'READY' : 'FAILED'})`);
  console.log(`  Frontend UI   : ${frontendUrl} (${viteOk ? 'READY (ORBIT)' : 'UNVERIFIED'})`);
  console.log('  Press Ctrl+C to stop all 3 services cleanly.');
  console.log('=============================================\n');
  if (viteOk) {
    openBrowser(frontendUrl);
  } else {
    console.error(
      `[ORBIT] Skipped opening browser because ${frontendUrl} did not verify as ORBIT.`
    );
  }
}
