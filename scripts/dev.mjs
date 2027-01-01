import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const viteBin = join(root, 'node_modules', 'vite', 'bin', 'vite.js');

if (!existsSync(viteBin)) {
  console.error('Dependencies are not installed. Run "npm install" first.');
  process.exit(1);
}

try {
  process.loadEnvFile(join(root, '.env'));
} catch {
  // No .env file; use the current environment.
}

const apiPort = process.env.SUBTRACK_API_PORT || '8787';
const viteArgs = process.argv.slice(2);
const env = {
  ...process.env,
  SUBTRACK_API_PORT: apiPort,
  PORT: apiPort,
  SUBTRACK_STATIC_DIR: process.env.SUBTRACK_STATIC_DIR || join(root, 'data', 'dev-no-static'),
};
if (!process.env.SUBTRACK_APP_URL) {
  const portFlag = viteArgs.indexOf('--port');
  const webPort = portFlag >= 0 && viteArgs[portFlag + 1] ? viteArgs[portFlag + 1] : '4173';
  env.SUBTRACK_APP_URL = `http://localhost:${webPort}`;
}

const children = [];
let shuttingDown = false;

function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (!child.killed) {
      try {
        child.kill();
      } catch {
        // The process may already have exited.
      }
    }
  }
  setTimeout(() => process.exit(code), 500).unref();
  process.exitCode = code;
}

const api = spawn(process.execPath, ['server/index.ts'], { cwd: root, env, stdio: 'inherit' });
children.push(api);
api.on('error', (err) => {
  console.error('Failed to start the SubTrack API:', err.message);
  shutdown(1);
});
api.on('exit', (code) => {
  if (!shuttingDown) {
    console.error(`SubTrack API exited (code ${code ?? 'unknown'}).`);
    shutdown(code ?? 1);
  }
});

const vite = spawn(process.execPath, [viteBin, ...viteArgs], { cwd: root, env, stdio: 'inherit' });
children.push(vite);
vite.on('error', (err) => {
  console.error('Failed to start Vite:', err.message);
  shutdown(1);
});
vite.on('exit', (code) => {
  if (!shuttingDown) shutdown(code ?? 0);
});

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
