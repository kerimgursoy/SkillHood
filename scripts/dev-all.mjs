import net from 'net';
import path from 'path';
import { fileURLToPath } from 'url';
import { execSync, spawn } from 'child_process';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const SERVER_DIR = path.join(ROOT_DIR, 'server');
const IS_WIN = process.platform === 'win32';
const NPM_CMD = IS_WIN ? 'npm.cmd' : 'npm';
const NPX_CMD = IS_WIN ? 'npx.cmd' : 'npx';

const args = new Set(process.argv.slice(2));
const WEB_MODE = args.has('--web');
const CHECK_ONLY = args.has('--check-only');

const children = [];

function spawnManaged(cmd, cmdArgs, options) {
  const child = IS_WIN
    ? spawn('cmd.exe', ['/d', '/s', '/c', [cmd, ...cmdArgs].join(' ')], options)
    : spawn(cmd, cmdArgs, options);
  children.push(child);
  return child;
}

function killTree(child) {
  if (!child || child.killed || child.exitCode !== null) return;
  try {
    if (IS_WIN) {
      execSync(`taskkill /pid ${child.pid} /T /F`, { stdio: 'ignore' });
    } else {
      child.kill('SIGTERM');
    }
  } catch {
    // Process already exited.
  }
}

function shutdownAll(exitCode = 0) {
  for (const child of children.reverse()) {
    killTree(child);
  }
  process.exit(exitCode);
}

process.on('SIGINT', () => shutdownAll(0));
process.on('SIGTERM', () => shutdownAll(0));

function isPortOpen(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const socket = net.createConnection({ port, host });
    socket.once('connect', () => {
      socket.end();
      resolve(true);
    });
    socket.once('error', () => {
      socket.destroy();
      resolve(false);
    });
  });
}

async function waitForHealth(url, timeoutMs = 45000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return true;
    } catch {
      // Server not ready yet.
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  return false;
}

function isDockerRunning() {
  try {
    execSync('docker info', { stdio: 'ignore', timeout: 5000 });
    return true;
  } catch {
    return false;
  }
}

async function ensureMongo() {
  if (await isPortOpen(27017)) {
    console.log('[dev] MongoDB already running on localhost:27017.');
    return;
  }

  if (isDockerRunning()) {
    console.log('[dev] Starting MongoDB via Docker Compose...');
    execSync('docker compose up -d', { cwd: ROOT_DIR, stdio: 'inherit' });
    const deadline = Date.now() + 30000;
    while (Date.now() < deadline) {
      if (await isPortOpen(27017)) return;
      await new Promise((r) => setTimeout(r, 500));
    }
    throw new Error('Docker MongoDB did not start on port 27017 in time.');
  }

  console.log('[dev] Docker not running; starting built-in local MongoDB Replica Set...');
  await new Promise((resolve, reject) => {
    const mongo = spawnManaged(NPM_CMD, ['run', 'mongo:local'], {
      cwd: SERVER_DIR,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const timeout = setTimeout(() => {
      reject(new Error('Timed out waiting for local MongoDB to initialize.'));
    }, 60000);

    mongo.stdout?.on('data', (chunk) => {
      const text = chunk.toString();
      process.stdout.write(text);
      if (text.includes('[mongo] READY')) {
        clearTimeout(timeout);
        resolve();
      }
    });

    mongo.stderr?.on('data', (chunk) => process.stderr.write(chunk.toString()));

    mongo.on('exit', (code) => {
      clearTimeout(timeout);
      reject(new Error(`Local MongoDB exited prematurely with code ${code}`));
    });
  });
}

async function ensureBackend() {
  const healthUrl = 'http://localhost:4000/health';
  if (await waitForHealth(healthUrl, 1000)) {
    console.log('[dev] Backend API already running on http://localhost:4000.');
    return;
  }

  console.log('[dev] Starting SkillHood Backend API (http://localhost:4000/api)...');
  const backend = spawnManaged(NPM_CMD, ['run', 'dev'], {
    cwd: SERVER_DIR,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  backend.stdout?.on('data', (chunk) => process.stdout.write(`[api] ${chunk.toString()}`));
  backend.stderr?.on('data', (chunk) => process.stderr.write(`[api] ${chunk.toString()}`));

  const ready = await waitForHealth(healthUrl, 45000);
  if (!ready) {
    throw new Error('Backend API did not respond on http://localhost:4000/health.');
  }
  console.log('[dev] Backend API is healthy!');
}

async function ensureSeededCategories() {
  try {
    const res = await fetch('http://localhost:4000/api/skills/categories');
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data.categories) && data.categories.length > 0) {
        return;
      }
    }
  } catch {
    return;
  }

  console.log('[dev] No categories found yet -> running server seed (safe: keeps real users)...');
  execSync(`${NPM_CMD} run seed`, { cwd: SERVER_DIR, stdio: 'inherit' });
}

async function main() {
  await ensureMongo();
  await ensureBackend();
  await ensureSeededCategories();

  if (CHECK_ONLY) {
    const catRes = await fetch('http://localhost:4000/api/skills/categories');
    const cats = await catRes.json();
    console.log(
      `[dev] Check passed! Backend reachable and ${cats.categories?.length ?? 0} categories available.`
    );
    shutdownAll(0);
    return;
  }

  const expoArgs = WEB_MODE ? ['expo', 'start', '--web'] : ['expo', 'start'];
  console.log(`[dev] Launching Expo: npx ${expoArgs.join(' ')}`);
  console.log('[dev] Press Ctrl+C to stop Expo, Backend API, and MongoDB together.\n');

  const expo = spawnManaged(NPX_CMD, expoArgs, {
    cwd: ROOT_DIR,
    stdio: 'inherit',
  });

  expo.on('exit', (code) => {
    shutdownAll(code ?? 0);
  });
}

main().catch((err) => {
  console.error('[dev] Startup failed:', err instanceof Error ? err.message : err);
  shutdownAll(1);
});
