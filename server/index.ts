import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.ts';
import { billingPricing, loadBillingConfig } from './billing.ts';
import { openDatabase } from './db.ts';
import { createMailer } from './mailer.ts';

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
try {
  process.loadEnvFile(join(rootDir, '.env'));
} catch {
  // No .env file; use the current environment.
}
const env = process.env;
const port = Number(env.PORT) || 8787;
const host = env.HOST || '127.0.0.1';
const dbPath = env.SUBTRACK_DB_PATH ? resolve(env.SUBTRACK_DB_PATH) : resolve(rootDir, 'data', 'subtrack.db');
const staticDirCandidate = env.SUBTRACK_STATIC_DIR ? resolve(env.SUBTRACK_STATIC_DIR) : resolve(rootDir, 'dist');
const staticDir = existsSync(join(staticDirCandidate, 'index.html')) ? staticDirCandidate : null;
const appUrl = env.SUBTRACK_APP_URL || (staticDir ? `http://localhost:${port}` : 'http://localhost:4173');
const cookieSecure = env.COOKIE_SECURE === '1' || env.COOKIE_SECURE === 'true';
const allowedOrigins = (env.SUBTRACK_ALLOWED_ORIGINS ?? '')
  .split(',')
  .map((entry) => entry.trim())
  .filter(Boolean);

const mailer = createMailer({ env, rootDir });
const billing = loadBillingConfig(env);
const pricing = billingPricing(billing);
const db = openDatabase(dbPath);
const handler = createApp({
  db,
  mailer,
  staticDir,
  appUrl,
  cookieSecure,
  allowedOrigins,
  billing,
});

const server = createServer(handler);

server.listen(port, host, () => {
  console.log(`SubTrack API listening on http://${host}:${port}`);
  console.log(`Database: ${dbPath}`);
  console.log(`Static app: ${staticDir ?? 'disabled (Vite dev server is expected to serve the UI)'}`);
  console.log(`Mail delivery: ${mailer.description}`);
  console.log(
    `Pro pricing: ${pricing.currency} ${(pricing.monthlyPriceCents / 100).toFixed(2)}/month or ${(pricing.yearlyPriceCents / 100).toFixed(2)}/year (checkout unavailable)`,
  );
});

let shuttingDown = false;
function shutdown(): void {
  if (shuttingDown) return;
  shuttingDown = true;
  server.close(() => {
    try {
      db.close();
    } catch {
      // The database may already be closed.
    }
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 3000).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
