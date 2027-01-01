import { existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export interface UserRow {
  id: string;
  email: string;
  display_name: string;
  password_hash: string;
  currency: string;
  theme: string;
  custom_categories: string;
  created_at: string;
  updated_at: string;
}

export interface SessionRow {
  token_hash: string;
  user_id: string;
  created_at: string;
  expires_at: string;
}

export interface PasswordResetRow {
  token_hash: string;
  user_id: string;
  created_at: string;
  expires_at: string;
  used_at: string | null;
}

export interface SubscriptionRow {
  id: string;
  user_id: string;
  name: string;
  price: number;
  currency: string;
  cycle: string;
  next_payment: string;
  start_date: string | null;
  category: string;
  website: string | null;
  icon: string | null;
  payment_method: string | null;
  notes: string | null;
  status: string;
  color: string;
  created_at: string;
  position: number;
}

export interface BillingSubscriptionRow {
  id: string;
  user_id: string;
  plan: string;
  provider: string;
  provider_customer_id: string | null;
  provider_subscription_id: string | null;
  status: string;
  current_period_start: string | null;
  current_period_end: string | null;
  cancel_at_period_end: number;
  created_at: string;
  updated_at: string;
}

export interface BillingCustomerRow {
  id: string;
  user_id: string;
  provider: string;
  provider_customer_id: string;
  created_at: string;
  updated_at: string;
}

export interface BillingEventRow {
  provider: string;
  event_id: string;
  event_type: string;
  provider_subscription_id: string | null;
  user_id: string | null;
  received_at: string;
  processed_at: string | null;
}

export interface Migration {
  version: number;
  name: string;
  sql: string;
}

const BASELINE_SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USD',
  theme TEXT NOT NULL DEFAULT 'black',
  custom_categories TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS password_resets (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_password_resets_user ON password_resets(user_id);

CREATE TABLE IF NOT EXISTS subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  price REAL NOT NULL CHECK (price > 0),
  currency TEXT NOT NULL,
  cycle TEXT NOT NULL CHECK (cycle IN ('weekly', 'monthly', 'quarterly', 'semiannual', 'yearly')),
  next_payment TEXT NOT NULL,
  start_date TEXT,
  category TEXT NOT NULL,
  website TEXT,
  icon TEXT,
  payment_method TEXT,
  notes TEXT,
  status TEXT NOT NULL CHECK (status IN ('active', 'paused', 'cancelled')),
  color TEXT NOT NULL,
  created_at TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_subscriptions_user ON subscriptions(user_id, position, created_at);
`;

const BILLING_SCHEMA = `
CREATE TABLE IF NOT EXISTS billing_customers (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  provider_customer_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (provider, provider_customer_id)
);

CREATE TABLE IF NOT EXISTS billing_subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan TEXT NOT NULL DEFAULT 'pro' CHECK (plan IN ('pro')),
  provider TEXT NOT NULL,
  provider_customer_id TEXT,
  provider_subscription_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('trialing', 'active', 'past_due', 'paused', 'canceled', 'expired')),
  current_period_start TEXT,
  current_period_end TEXT,
  cancel_at_period_end INTEGER NOT NULL DEFAULT 0 CHECK (cancel_at_period_end IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (provider, provider_subscription_id)
);
CREATE INDEX IF NOT EXISTS idx_billing_subscriptions_user ON billing_subscriptions(user_id, updated_at);

CREATE TABLE IF NOT EXISTS billing_events (
  provider TEXT NOT NULL,
  event_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  provider_subscription_id TEXT,
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  received_at TEXT NOT NULL,
  processed_at TEXT,
  PRIMARY KEY (provider, event_id)
);
CREATE INDEX IF NOT EXISTS idx_billing_events_user ON billing_events(user_id);
`;

export const MIGRATIONS: readonly Migration[] = [
  { version: 1, name: 'baseline-schema', sql: BASELINE_SCHEMA },
  { version: 2, name: 'billing-tables', sql: BILLING_SCHEMA },
];

const APP_TABLES = ['users', 'sessions', 'password_resets', 'subscriptions'];

export interface RunMigrationsOptions {
  path?: string;
  migrations?: readonly Migration[];
  now?: () => number;
}

export interface MigrationResult {
  applied: number[];
  backupPath: string | null;
}

function tableExists(db: DatabaseSync, name: string): boolean {
  const row = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);
  return Boolean(row);
}

function backupDatabase(db: DatabaseSync, path: string, now: () => number): string {
  const stamp = new Date(now()).toISOString().replace(/[:.]/g, '-');
  const base = `${path}.backup-${stamp}`;
  let target = base;
  let suffix = 1;
  while (existsSync(target)) {
    target = `${base}-${suffix}`;
    suffix += 1;
  }
  db.prepare('VACUUM INTO ?').run(target);
  return target;
}

export function runMigrations(db: DatabaseSync, options: RunMigrationsOptions = {}): MigrationResult {
  const migrations = [...(options.migrations ?? MIGRATIONS)].sort((a, b) => a.version - b.version);
  const seenVersions = new Set<number>();
  for (const migration of migrations) {
    if (!Number.isInteger(migration.version) || migration.version < 1) {
      throw new Error(`Invalid migration version: ${migration.version}`);
    }
    if (seenVersions.has(migration.version)) {
      throw new Error(`Duplicate migration version: ${migration.version}`);
    }
    seenVersions.add(migration.version);
  }

  const now = options.now ?? (() => Date.now());
  const path = options.path;
  const hadMigrationsTable = tableExists(db, 'schema_migrations');
  const applied = new Set<number>();
  if (hadMigrationsTable) {
    const rows = db.prepare('SELECT version FROM schema_migrations').all() as unknown as Array<{ version: number }>;
    for (const row of rows) applied.add(Number(row.version));
  }

  const pending = migrations.filter((migration) => !applied.has(migration.version));
  if (pending.length === 0) return { applied: [], backupPath: null };

  let backupPath: string | null = null;
  if (!hadMigrationsTable && path && path !== ':memory:' && APP_TABLES.some((table) => tableExists(db, table))) {
    backupPath = backupDatabase(db, path, now);
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const appliedNow: number[] = [];
  for (const migration of pending) {
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(migration.sql);
      db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)').run(
        migration.version,
        migration.name,
        new Date(now()).toISOString(),
      );
      db.exec('COMMIT');
      appliedNow.push(migration.version);
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // Ignore rollback failures; the migration error is more useful.
      }
      const reason = err instanceof Error ? err.message : String(err);
      throw new Error(`Migration ${migration.version} (${migration.name}) failed: ${reason}`);
    }
  }

  return { applied: appliedNow, backupPath };
}

export interface OpenDatabaseOptions {
  now?: () => number;
  migrations?: readonly Migration[];
}

export function openDatabase(path: string, options: OpenDatabaseOptions = {}): DatabaseSync {
  if (path !== ':memory:') {
    mkdirSync(dirname(path), { recursive: true });
  }
  const db = new DatabaseSync(path);
  try {
    db.exec('PRAGMA foreign_keys = ON;');
    if (path !== ':memory:') {
      db.exec('PRAGMA journal_mode = WAL;');
      db.exec('PRAGMA synchronous = NORMAL;');
    }
    runMigrations(db, { path, migrations: options.migrations, now: options.now });
    return db;
  } catch (err) {
    try {
      db.close();
    } catch {
      // The database may not have opened successfully.
    }
    throw err;
  }
}

export function withTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Ignore rollback failures; the original error is more useful.
    }
    throw err;
  }
}
