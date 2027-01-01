import { randomUUID } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { BillingCycle, Plan, Settings, SubStatus, Subscription } from '../src/lib/types.ts';
import { CURRENCIES } from '../src/lib/types.ts';
import { billingPricing, defaultBillingConfig, type BillingConfig } from './billing.ts';
import type { SubscriptionRow, UserRow } from './db.ts';
import { withTransaction } from './db.ts';
import { PlanLimitError, ProRequiredError, createEntitlementService } from './entitlement.ts';
import type { Mailer } from './mailer.ts';
import {
  RESET_TTL_MS,
  SESSION_COOKIE,
  SESSION_TTL_MS,
  hashPassword,
  parseCookies,
  randomToken,
  sha256Hex,
  verifyPassword,
} from './security.ts';
import {
  isValidEmail,
  isValidISODate,
  normalizeEmail,
  validateLogin,
  validateSettingsPatch,
  validateSignup,
  validateSubscriptionInput,
  type FieldErrors,
  type SettingsPatch,
  type SignupInput,
  type ValidSubscription,
} from './validation.ts';

export interface RateLimitOptions {
  windowMs?: number;
  signupMax?: number;
  loginIpMax?: number;
  loginEmailMax?: number;
  forgotIpMax?: number;
  forgotEmailMax?: number;
  resetIpMax?: number;
  deleteAccountMax?: number;
}

export interface AppOptions {
  db: DatabaseSync;
  mailer?: Mailer;
  staticDir?: string | null;
  cookieSecure?: boolean;
  allowedOrigins?: string[];
  appUrl?: string;
  rateLimits?: RateLimitOptions;
  now?: () => number;
  billing?: BillingConfig;
}

export interface PublicUser {
  id: string;
  email: string;
  displayName: string;
  createdAt: string;
  plan: Plan;
}

const JSON_LIMIT = 16 * 1024;
const SETTINGS_LIMIT = 64 * 1024;
const SUBSCRIPTION_LIMIT = 2 * 1024 * 1024;
const IMPORT_LIMIT = 8 * 1024 * 1024;

const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

class HttpError extends Error {
  status: number;
  code: string;
  fields?: FieldErrors;
  headers?: Record<string, string>;

  constructor(status: number, code: string, message: string, extra?: { fields?: FieldErrors; headers?: Record<string, string> }) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.fields = extra?.fields;
    this.headers = extra?.headers;
  }
}

const noopMailer: Mailer = {
  description: 'disabled',
  async send() {
    throw new Error('Email delivery is not configured.');
  },
};

function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function publicUser(row: UserRow, plan: Plan): PublicUser {
  return { id: row.id, email: row.email, displayName: row.display_name, createdAt: row.created_at, plan };
}

function parseCustomCategories(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((entry): entry is string => typeof entry === 'string');
  } catch {
    return [];
  }
}

function settingsFromUser(row: UserRow): Settings {
  const theme = row.theme === 'dark' || row.theme === 'light' || row.theme === 'black' ? row.theme : 'black';
  const currency = (CURRENCIES as readonly string[]).includes(row.currency) ? row.currency : 'USD';
  return {
    name: row.display_name,
    email: row.email,
    currency,
    theme,
    customCategories: parseCustomCategories(row.custom_categories),
  };
}

function mapSubscription(row: SubscriptionRow): Subscription {
  return {
    id: row.id,
    name: row.name,
    price: row.price,
    currency: row.currency,
    cycle: row.cycle as BillingCycle,
    nextPayment: row.next_payment,
    ...(row.start_date ? { startDate: row.start_date } : {}),
    category: row.category,
    ...(row.website ? { website: row.website } : {}),
    ...(row.icon ? { icon: row.icon } : {}),
    ...(row.payment_method ? { paymentMethod: row.payment_method } : {}),
    ...(row.notes ? { notes: row.notes } : {}),
    status: row.status as SubStatus,
    color: row.color,
    createdAt: row.created_at,
  };
}

function createRateLimiter() {
  const buckets = new Map<string, number[]>();
  return {
    check(key: string, max: number, windowMs: number, nowMs: number): { allowed: boolean; retryAfter: number } {
      const existing = buckets.get(key) ?? [];
      const cutoff = nowMs - windowMs;
      const recent = existing.filter((stamp) => stamp > cutoff);
      if (recent.length >= max) {
        const oldest = recent[0] ?? nowMs;
        const retryAfter = Math.max(1, Math.ceil((oldest + windowMs - nowMs) / 1000));
        buckets.set(key, recent);
        return { allowed: false, retryAfter };
      }
      recent.push(nowMs);
      buckets.set(key, recent);
      if (buckets.size > 5000) {
        for (const [bucketKey, stamps] of buckets) {
          if (stamps.every((stamp) => stamp <= cutoff)) buckets.delete(bucketKey);
        }
      }
      return { allowed: true, retryAfter: 0 };
    },
  };
}

function setSecurityHeaders(res: ServerResponse): void {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    res.setHeader(name, value);
  }
}

function sendJson(res: ServerResponse, status: number, body: unknown, headers?: Record<string, string>): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
    ...(headers ?? {}),
  });
  res.end(payload);
}

function sendError(
  res: ServerResponse,
  status: number,
  code: string,
  message: string,
  extra?: { fields?: FieldErrors; headers?: Record<string, string> },
): void {
  sendJson(
    res,
    status,
    { error: { code, message, ...(extra?.fields ? { fields: extra.fields } : {}) } },
    extra?.headers,
  );
}

function methodNotAllowed(res: ServerResponse, allowed: string[]): void {
  throw new HttpError(405, 'method_not_allowed', 'Method not allowed.', { headers: { Allow: allowed.join(', ') } });
}

function readBody(req: IncomingMessage, limit: number): Promise<Buffer> {
  return new Promise((resolvePromise, rejectPromise) => {
    const declared = Number(req.headers['content-length']);
    if (Number.isFinite(declared) && declared > limit) {
      req.resume();
      rejectPromise(new HttpError(413, 'payload_too_large', 'Request body is too large.'));
      return;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    let settled = false;
    req.on('data', (chunk: Buffer) => {
      if (settled) return;
      size += chunk.length;
      if (size > limit) {
        settled = true;
        req.resume();
        rejectPromise(new HttpError(413, 'payload_too_large', 'Request body is too large.'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!settled) {
        settled = true;
        resolvePromise(Buffer.concat(chunks));
      }
    });
    req.on('error', () => {
      if (!settled) {
        settled = true;
        rejectPromise(new HttpError(400, 'bad_request', 'Request could not be read.'));
      }
    });
  });
}

async function readJson(req: IncomingMessage, limit: number): Promise<unknown> {
  const contentType = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
  if (contentType !== 'application/json') {
    req.resume();
    throw new HttpError(415, 'unsupported_media_type', 'Requests with a body must use Content-Type: application/json.');
  }
  const raw = await readBody(req, limit);
  if (raw.length === 0) {
    throw new HttpError(400, 'validation_error', 'Request body is required.', {
      fields: { _: 'Request body is required.' },
    });
  }
  try {
    return JSON.parse(raw.toString('utf8')) as unknown;
  } catch {
    throw new HttpError(400, 'validation_error', 'Request body must be valid JSON.', {
      fields: { _: 'Request body must be valid JSON.' },
    });
  }
}

function validationError(fields: FieldErrors): HttpError {
  return new HttpError(400, 'validation_error', 'Please check the highlighted fields.', { fields });
}

export function createApp(options: AppOptions): (req: IncomingMessage, res: ServerResponse) => void {
  const db = options.db;
  const mailer = options.mailer ?? noopMailer;
  const staticDir = options.staticDir ? resolve(options.staticDir) : null;
  const cookieSecure = options.cookieSecure === true;
  const appUrl = (options.appUrl ?? 'http://localhost:4173').replace(/\/+$/, '');
  const now = options.now ?? (() => Date.now());
  const nowIso = () => new Date(now()).toISOString();
  const billing = options.billing ?? defaultBillingConfig();
  const entitlements = createEntitlementService(db, { now });

  const allowedOrigins = new Set<string>();
  for (const entry of options.allowedOrigins ?? []) {
    try {
      allowedOrigins.add(new URL(entry).origin.toLowerCase());
    } catch {
      // Ignore malformed configured origins.
    }
  }

  const limiter = createRateLimiter();
  const limits = {
    windowMs: options.rateLimits?.windowMs ?? 15 * 60 * 1000,
    signupMax: options.rateLimits?.signupMax ?? 20,
    loginIpMax: options.rateLimits?.loginIpMax ?? 60,
    loginEmailMax: options.rateLimits?.loginEmailMax ?? 10,
    forgotIpMax: options.rateLimits?.forgotIpMax ?? 30,
    forgotEmailMax: options.rateLimits?.forgotEmailMax ?? 5,
    resetIpMax: options.rateLimits?.resetIpMax ?? 30,
    deleteAccountMax: options.rateLimits?.deleteAccountMax ?? 10,
  };

  let dummyHashPromise: Promise<string> | null = null;
  function getDummyHash(): Promise<string> {
    dummyHashPromise ??= hashPassword('subtrack-timing-equalization-dummy');
    return dummyHashPromise;
  }

  function rateLimit(key: string, max: number): void {
    const result = limiter.check(key, max, limits.windowMs, now());
    if (!result.allowed) {
      throw new HttpError(429, 'rate_limited', 'Too many attempts. Please wait a little and try again.', {
        headers: { 'Retry-After': String(result.retryAfter) },
      });
    }
  }

  function clientIp(req: IncomingMessage): string {
    return req.socket.remoteAddress ?? 'unknown';
  }

  function checkOrigin(req: IncomingMessage): void {
    const origin = req.headers.origin;
    const secFetchSite = req.headers['sec-fetch-site'];
    if (typeof secFetchSite === 'string' && secFetchSite.toLowerCase() === 'cross-site') {
      throw new HttpError(403, 'csrf', 'Cross-site request blocked.');
    }
    if (origin === undefined) return;
    let parsedOrigin: string;
    try {
      parsedOrigin = new URL(origin).origin.toLowerCase();
    } catch {
      throw new HttpError(403, 'csrf', 'Request origin is not allowed.');
    }
    const host = String(req.headers.host ?? '').toLowerCase();
    const candidates = new Set<string>(allowedOrigins);
    if (host) {
      candidates.add(`http://${host}`);
      candidates.add(`https://${host}`);
    }
    if (parsedOrigin === 'null' || !candidates.has(parsedOrigin)) {
      throw new HttpError(403, 'csrf', 'Request origin is not allowed.');
    }
  }

  function getUserRow(userId: string): UserRow {
    const row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as unknown as UserRow | undefined;
    if (!row) throw new HttpError(401, 'unauthorized', 'Sign in to continue.');
    return row;
  }

  function requireAuth(req: IncomingMessage): { user: UserRow; tokenHash: string } {
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[SESSION_COOKIE];
    if (!token) throw new HttpError(401, 'unauthorized', 'Sign in to continue.');
    const tokenHash = sha256Hex(token);
    const session = db.prepare('SELECT expires_at FROM sessions WHERE token_hash = ?').get(tokenHash) as unknown as { expires_at: string } | undefined;
    if (!session) throw new HttpError(401, 'unauthorized', 'Sign in to continue.');
    if (session.expires_at <= nowIso()) {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
      throw new HttpError(401, 'unauthorized', 'Your session has expired. Sign in again.');
    }
    const user = db.prepare('SELECT * FROM users WHERE id = (SELECT user_id FROM sessions WHERE token_hash = ?)').get(tokenHash) as unknown as UserRow | undefined;
    if (!user) throw new HttpError(401, 'unauthorized', 'Sign in to continue.');
    return { user, tokenHash };
  }

  function sessionCookie(token: string, maxAgeSeconds: number): string {
    const parts = [`${SESSION_COOKIE}=${token}`, 'HttpOnly', 'SameSite=Lax', 'Path=/', `Max-Age=${maxAgeSeconds}`];
    if (cookieSecure) parts.push('Secure');
    return parts.join('; ');
  }

  function createSession(userId: string): string {
    const token = randomToken(32);
    const tokenHash = sha256Hex(token);
    const issued = now();
    const currentIso = new Date(issued).toISOString();
    const expiresIso = new Date(issued + SESSION_TTL_MS).toISOString();
    db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(currentIso);
    db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(
      tokenHash,
      userId,
      currentIso,
      expiresIso,
    );
    return token;
  }

  function listSubscriptions(userId: string): Subscription[] {
    const rows = db
      .prepare('SELECT * FROM subscriptions WHERE user_id = ? ORDER BY position ASC, created_at ASC, id ASC')
      .all(userId) as unknown as SubscriptionRow[];
    return rows.map(mapSubscription);
  }

  function getSubscriptionRow(userId: string, id: string): SubscriptionRow | undefined {
    return db.prepare('SELECT * FROM subscriptions WHERE id = ? AND user_id = ?').get(id, userId) as unknown as SubscriptionRow | undefined;
  }

  const INSERT_SUB_SQL = `INSERT INTO subscriptions
    (id, user_id, name, price, currency, cycle, next_payment, start_date, category, website, icon, payment_method, notes, status, color, created_at, position)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

  function insertSubscription(userId: string, sub: ValidSubscription, position: number): string {
    const id = randomUUID();
    db.prepare(INSERT_SUB_SQL).run(
      id,
      userId,
      sub.name,
      sub.price,
      sub.currency,
      sub.cycle,
      sub.nextPayment,
      sub.startDate ?? null,
      sub.category,
      sub.website ?? null,
      sub.icon ?? null,
      sub.paymentMethod ?? null,
      sub.notes ?? null,
      sub.status,
      sub.color,
      sub.createdAt,
      position,
    );
    return id;
  }

  function updateSubscription(userId: string, id: string, sub: ValidSubscription): void {
    db.prepare(`UPDATE subscriptions SET
      name = ?, price = ?, currency = ?, cycle = ?, next_payment = ?, start_date = ?, category = ?,
      website = ?, icon = ?, payment_method = ?, notes = ?, status = ?, color = ?
      WHERE id = ? AND user_id = ?`).run(
      sub.name,
      sub.price,
      sub.currency,
      sub.cycle,
      sub.nextPayment,
      sub.startDate ?? null,
      sub.category,
      sub.website ?? null,
      sub.icon ?? null,
      sub.paymentMethod ?? null,
      sub.notes ?? null,
      sub.status,
      sub.color,
      id,
      userId,
    );
  }

  function applySettingsPatch(user: UserRow, patch: SettingsPatch): void {
    const sets: string[] = [];
    const params: Array<string | number | null> = [];
    if (patch.name !== undefined) {
      sets.push('display_name = ?');
      params.push(patch.name);
    }
    if (patch.currency !== undefined) {
      sets.push('currency = ?');
      params.push(patch.currency);
    }
    if (patch.theme !== undefined) {
      sets.push('theme = ?');
      params.push(patch.theme);
    }
    if (patch.customCategories !== undefined) {
      sets.push('custom_categories = ?');
      params.push(JSON.stringify(patch.customCategories));
    }
    sets.push('updated_at = ?');
    params.push(nowIso());
    params.push(user.id);
    db.prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`).run(...params);
  }

  function validateSubscriptionList(raw: unknown, fallbackCurrency: string): ValidSubscription[] {
    if (!Array.isArray(raw)) {
      throw validationError({ subscriptions: 'Subscriptions must be a list.' });
    }
    const fields: FieldErrors = {};
    const items: ValidSubscription[] = [];
    for (let index = 0; index < raw.length; index += 1) {
      const entry = raw[index];
      const rawCreatedAt = isRecord(entry) && isValidISODate(entry.createdAt) ? entry.createdAt : todayISO();
      const result = validateSubscriptionInput(entry, { fallbackCurrency, createdAt: rawCreatedAt });
      if (result.ok) {
        items.push(result.value);
      } else {
        for (const [key, message] of Object.entries(result.fields)) {
          fields[`subscriptions[${index}].${key}`] = message;
        }
      }
    }
    if (Object.keys(fields).length > 0) throw validationError(fields);
    return items;
  }

  async function handleSignup(req: IncomingMessage, res: ServerResponse): Promise<void> {
    rateLimit(`signup:ip:${clientIp(req)}`, limits.signupMax);
    const parsed = validateSignup(await readJson(req, JSON_LIMIT));
    if (!parsed.ok) throw validationError(parsed.fields);
    const input: SignupInput = parsed.value;
    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(input.email);
    if (existing) {
      throw new HttpError(409, 'email_taken', 'An account with this email already exists.', {
        fields: { email: 'An account with this email already exists.' },
      });
    }
    const passwordHash = await hashPassword(input.password);
    const timestamp = nowIso();
    const userId = randomUUID();
    try {
      db.prepare(`INSERT INTO users (id, email, display_name, password_hash, currency, theme, custom_categories, created_at, updated_at)
        VALUES (?, ?, ?, ?, 'USD', 'black', '[]', ?, ?)`).run(userId, input.email, input.name, passwordHash, timestamp, timestamp);
    } catch (err) {
      if (String(err).includes('UNIQUE')) {
        throw new HttpError(409, 'email_taken', 'An account with this email already exists.', {
          fields: { email: 'An account with this email already exists.' },
        });
      }
      throw err;
    }
    const token = createSession(userId);
    res.setHeader('Set-Cookie', sessionCookie(token, SESSION_TTL_MS / 1000));
    const created = getUserRow(userId);
    const entitlement = entitlements.get(userId);
    sendJson(res, 201, { user: publicUser(created, entitlement.plan), entitlement });
  }

  async function handleLogin(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const ip = clientIp(req);
    rateLimit(`login:ip:${ip}`, limits.loginIpMax);
    const parsed = validateLogin(await readJson(req, JSON_LIMIT));
    if (!parsed.ok) throw validationError(parsed.fields);
    const { email, password } = parsed.value;
    rateLimit(`login:email:${email}`, limits.loginEmailMax);
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email) as unknown as UserRow | undefined;
    if (!user) {
      await verifyPassword(password, await getDummyHash());
      throw new HttpError(401, 'invalid_credentials', 'Incorrect email or password.');
    }
    const valid = await verifyPassword(password, user.password_hash);
    if (!valid) throw new HttpError(401, 'invalid_credentials', 'Incorrect email or password.');
    const token = createSession(user.id);
    res.setHeader('Set-Cookie', sessionCookie(token, SESSION_TTL_MS / 1000));
    const entitlement = entitlements.get(user.id);
    sendJson(res, 200, { user: publicUser(user, entitlement.plan), entitlement });
  }

  function handleLogout(req: IncomingMessage, res: ServerResponse): void {
    const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
    if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256Hex(token));
    res.setHeader('Set-Cookie', sessionCookie('', 0));
    res.writeHead(204, { 'Cache-Control': 'no-store' });
    res.end();
  }

  async function handleForgotPassword(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const ip = clientIp(req);
    rateLimit(`forgot:ip:${ip}`, limits.forgotIpMax);
    const body = await readJson(req, JSON_LIMIT);
    if (!isRecord(body) || !isValidEmail(body.email)) {
      throw validationError({ email: 'Enter a valid email address.' });
    }
    const email = normalizeEmail(body.email);
    rateLimit(`forgot:email:${email}`, limits.forgotEmailMax);
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email) as unknown as UserRow | undefined;
    if (user) {
      const token = randomToken(32);
      const tokenHash = sha256Hex(token);
      const issued = now();
      const issuedIso = new Date(issued).toISOString();
      const expiresIso = new Date(issued + RESET_TTL_MS).toISOString();
      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare('DELETE FROM password_resets WHERE user_id = ?').run(user.id);
        db.prepare('INSERT INTO password_resets (token_hash, user_id, created_at, expires_at, used_at) VALUES (?, ?, ?, ?, NULL)').run(
          tokenHash,
          user.id,
          issuedIso,
          expiresIso,
        );
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
      const link = `${appUrl}/reset-password?token=${encodeURIComponent(token)}`;
      const text = [
        `Hi ${user.display_name || 'there'},`,
        '',
        `We received a request to reset the password for your SubTrack account (${user.email}).`,
        '',
        'Open this link to choose a new password. It expires in 30 minutes and can be used once:',
        link,
        '',
        "If you didn't request this, you can ignore this email. Your password will not change.",
        '',
        '- SubTrack',
      ].join('\n');
      try {
        await mailer.send({ to: user.email, subject: 'Reset your SubTrack password', text });
      } catch (err) {
        db.prepare('DELETE FROM password_resets WHERE token_hash = ?').run(tokenHash);
        const reason = err instanceof Error ? err.message : 'unknown error';
        console.error(`[mail] Password reset email could not be delivered: ${reason}`);
      }
    }
    sendJson(res, 202, {
      message: 'If an account exists for that email, password reset instructions have been sent.',
    });
  }

  async function handleResetPassword(req: IncomingMessage, res: ServerResponse): Promise<void> {
    rateLimit(`reset:ip:${clientIp(req)}`, limits.resetIpMax);
    const body = await readJson(req, JSON_LIMIT);
    const fields: FieldErrors = {};
    if (!isRecord(body)) throw validationError({ _: 'Request body must be a JSON object.' });
    if (typeof body.token !== 'string' || !body.token.trim()) fields.token = 'Reset token is required.';
    if (typeof body.password !== 'string' || body.password.length < 8) {
      fields.password = 'Password must be at least 8 characters.';
    } else if (body.password.length > 200) {
      fields.password = 'Password must be 200 characters or fewer.';
    }
    if (Object.keys(fields).length > 0) throw validationError(fields);
    const tokenHash = sha256Hex((body.token as string).trim());
    const reset = db.prepare('SELECT * FROM password_resets WHERE token_hash = ?').get(tokenHash) as unknown as
      | { token_hash: string; user_id: string; expires_at: string; used_at: string | null }
      | undefined;
    if (!reset || reset.used_at !== null || reset.expires_at <= nowIso()) {
      throw new HttpError(400, 'invalid_token', 'This reset link is invalid or has expired. Request a new one.');
    }
    const passwordHash = await hashPassword(body.password as string);
    const usedIso = nowIso();
    withTransaction(db, () => {
      db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(passwordHash, usedIso, reset.user_id);
      db.prepare('UPDATE password_resets SET used_at = ? WHERE token_hash = ?').run(usedIso, tokenHash);
      db.prepare('DELETE FROM password_resets WHERE user_id = ? AND token_hash != ?').run(reset.user_id, tokenHash);
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(reset.user_id);
    });
    res.setHeader('Set-Cookie', sessionCookie('', 0));
    sendJson(res, 200, { message: 'Your password has been updated. Sign in with your new password.' });
  }

  async function handleDeleteAccount(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const { user } = requireAuth(req);
    rateLimit(`account-delete:${user.id}`, limits.deleteAccountMax);
    const body = await readJson(req, JSON_LIMIT);
    if (!isRecord(body) || typeof body.password !== 'string' || body.password.length === 0) {
      throw validationError({ password: 'Enter your password to confirm account deletion.' });
    }
    const valid = await verifyPassword(body.password, user.password_hash);
    if (!valid) {
      throw new HttpError(403, 'invalid_password', 'Password is incorrect.', {
        fields: { password: 'Password is incorrect.' },
      });
    }
    db.prepare('DELETE FROM users WHERE id = ?').run(user.id);
    res.setHeader('Set-Cookie', sessionCookie('', 0));
    res.writeHead(204, { 'Cache-Control': 'no-store' });
    res.end();
  }

  async function handleCreateSubscription(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const { user } = requireAuth(req);
    const body = await readJson(req, SUBSCRIPTION_LIMIT);
    const parsed = validateSubscriptionInput(body, { fallbackCurrency: user.currency, createdAt: todayISO() });
    if (!parsed.ok) throw validationError(parsed.fields);
    const id = withTransaction(db, () => {
      const countRow = db.prepare('SELECT COUNT(*) AS count FROM subscriptions WHERE user_id = ?').get(user.id) as unknown as { count: number };
      entitlements.assertCanAddSubscriptions(user.id, Number(countRow.count));
      const maxRow = db.prepare('SELECT COALESCE(MAX(position), -1) AS max_position FROM subscriptions WHERE user_id = ?').get(user.id) as unknown as { max_position: number };
      return insertSubscription(user.id, parsed.value, Number(maxRow.max_position) + 1);
    });
    const row = getSubscriptionRow(user.id, id);
    if (!row) throw new HttpError(500, 'internal_error', 'Could not save the subscription.');
    sendJson(res, 201, { subscription: mapSubscription(row) }, { Location: `/api/v1/subscriptions/${id}` });
  }

  async function handleUpdateSubscription(req: IncomingMessage, res: ServerResponse, id: string): Promise<void> {
    const { user } = requireAuth(req);
    const body = await readJson(req, SUBSCRIPTION_LIMIT);
    const parsed = validateSubscriptionInput(body, { fallbackCurrency: user.currency });
    if (!parsed.ok) throw validationError(parsed.fields);
    const existing = getSubscriptionRow(user.id, id);
    if (!existing) throw new HttpError(404, 'not_found', 'Subscription not found.');
    updateSubscription(user.id, id, { ...parsed.value, createdAt: existing.created_at });
    const row = getSubscriptionRow(user.id, id);
    if (!row) throw new HttpError(404, 'not_found', 'Subscription not found.');
    sendJson(res, 200, { subscription: mapSubscription(row) });
  }

  async function handleImport(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const { user } = requireAuth(req);
    const body = await readJson(req, IMPORT_LIMIT);
    if (!isRecord(body)) throw validationError({ _: 'Request body must be a JSON object.' });
    const fields: FieldErrors = {};
    let items: ValidSubscription[] = [];
    try {
      items = validateSubscriptionList(body.subscriptions, user.currency);
    } catch (err) {
      if (err instanceof HttpError && err.fields) {
        for (const [key, message] of Object.entries(err.fields)) fields[key] = message;
      } else {
        throw err;
      }
    }
    let settingsPatch: SettingsPatch | null = null;
    if (body.settings !== undefined && body.settings !== null) {
      const parsedSettings = validateSettingsPatch(body.settings);
      if (parsedSettings.ok) settingsPatch = parsedSettings.value;
      else {
        for (const [key, message] of Object.entries(parsedSettings.fields)) fields[`settings.${key}`] = message;
      }
    }
    if (Object.keys(fields).length > 0) throw validationError(fields);
    entitlements.assertSubscriptionTotal(user.id, items.length);
    withTransaction(db, () => {
      db.prepare('DELETE FROM subscriptions WHERE user_id = ?').run(user.id);
      items.forEach((item, index) => insertSubscription(user.id, item, index));
      if (settingsPatch) applySettingsPatch(user, settingsPatch);
    });
    const updatedUser = getUserRow(user.id);
    sendJson(res, 200, { subscriptions: listSubscriptions(user.id), settings: settingsFromUser(updatedUser) });
  }

  async function handleImportLocal(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const { user } = requireAuth(req);
    const body = await readJson(req, IMPORT_LIMIT);
    if (!isRecord(body)) throw validationError({ _: 'Request body must be a JSON object.' });
    if (!Array.isArray(body.subscriptions)) throw validationError({ subscriptions: 'Subscriptions must be a list.' });
    const items = validateSubscriptionList(body.subscriptions, user.currency);
    if (items.length === 0) {
      sendJson(res, 200, { subscriptions: listSubscriptions(user.id), imported: 0 });
      return;
    }
    const imported = withTransaction(db, () => {
      const countRow = db.prepare('SELECT COUNT(*) AS count FROM subscriptions WHERE user_id = ?').get(user.id) as unknown as { count: number };
      entitlements.assertCanImportLocal(user.id, Number(countRow.count), items.length);
      const maxRow = db.prepare('SELECT COALESCE(MAX(position), -1) AS max_position FROM subscriptions WHERE user_id = ?').get(user.id) as unknown as { max_position: number };
      const start = Number(maxRow.max_position) + 1;
      items.forEach((item, index) => insertSubscription(user.id, item, start + index));
      return items.length;
    });
    sendJson(res, 200, { subscriptions: listSubscriptions(user.id), imported });
  }

  async function handlePatchSettings(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const { user } = requireAuth(req);
    const parsed = validateSettingsPatch(await readJson(req, SETTINGS_LIMIT));
    if (!parsed.ok) throw validationError(parsed.fields);
    applySettingsPatch(user, parsed.value);
    const updated = getUserRow(user.id);
    const entitlement = entitlements.get(user.id);
    sendJson(res, 200, { settings: settingsFromUser(updated), user: publicUser(updated, entitlement.plan) });
  }

  async function handleApi(req: IncomingMessage, res: ServerResponse, pathname: string, method: string): Promise<void> {
    const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
    if (!path.startsWith('/api/v1/')) {
      throw new HttpError(404, 'not_found', 'Endpoint not found.');
    }

    const isMutation = method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE';
    if (isMutation) checkOrigin(req);

    if (path === '/api/v1/auth/signup') {
      if (method !== 'POST') methodNotAllowed(res, ['POST']);
      await handleSignup(req, res);
      return;
    }
    if (path === '/api/v1/auth/login') {
      if (method !== 'POST') methodNotAllowed(res, ['POST']);
      await handleLogin(req, res);
      return;
    }
    if (path === '/api/v1/auth/logout') {
      if (method !== 'POST') methodNotAllowed(res, ['POST']);
      handleLogout(req, res);
      return;
    }
    if (path === '/api/v1/auth/me') {
      if (method !== 'GET') methodNotAllowed(res, ['GET']);
      const { user } = requireAuth(req);
      const entitlement = entitlements.get(user.id);
      sendJson(res, 200, { user: publicUser(user, entitlement.plan), entitlement });
      return;
    }
    if (path === '/api/v1/entitlement') {
      if (method !== 'GET') methodNotAllowed(res, ['GET']);
      const { user } = requireAuth(req);
      sendJson(res, 200, { entitlement: entitlements.get(user.id) });
      return;
    }
    if (path === '/api/v1/billing/plans') {
      if (method !== 'GET') methodNotAllowed(res, ['GET']);
      requireAuth(req);
      sendJson(res, 200, { pricing: billingPricing(billing) });
      return;
    }
    if (path === '/api/v1/auth/password/forgot') {
      if (method !== 'POST') methodNotAllowed(res, ['POST']);
      await handleForgotPassword(req, res);
      return;
    }
    if (path === '/api/v1/auth/password/reset') {
      if (method !== 'POST') methodNotAllowed(res, ['POST']);
      await handleResetPassword(req, res);
      return;
    }
    if (path === '/api/v1/auth/account') {
      if (method !== 'DELETE') methodNotAllowed(res, ['DELETE']);
      await handleDeleteAccount(req, res);
      return;
    }
    if (path === '/api/v1/state') {
      if (method !== 'GET') methodNotAllowed(res, ['GET']);
      const { user } = requireAuth(req);
      sendJson(res, 200, { subscriptions: listSubscriptions(user.id), settings: settingsFromUser(user) });
      return;
    }
    if (path === '/api/v1/settings') {
      if (method !== 'PATCH') methodNotAllowed(res, ['PATCH']);
      await handlePatchSettings(req, res);
      return;
    }
    if (path === '/api/v1/subscriptions') {
      if (method === 'GET') {
        const { user } = requireAuth(req);
        sendJson(res, 200, { subscriptions: listSubscriptions(user.id) });
        return;
      }
      if (method === 'POST') {
        await handleCreateSubscription(req, res);
        return;
      }
      if (method === 'DELETE') {
        const { user } = requireAuth(req);
        const result = db.prepare('DELETE FROM subscriptions WHERE user_id = ?').run(user.id);
        sendJson(res, 200, { deleted: Number(result.changes) });
        return;
      }
      methodNotAllowed(res, ['GET', 'POST', 'DELETE']);
    }
    if (path === '/api/v1/subscriptions/import') {
      if (method !== 'POST') methodNotAllowed(res, ['POST']);
      await handleImport(req, res);
      return;
    }
    if (path === '/api/v1/subscriptions/import-local') {
      if (method !== 'POST') methodNotAllowed(res, ['POST']);
      await handleImportLocal(req, res);
      return;
    }
    const subMatch = /^\/api\/v1\/subscriptions\/([^/]+)$/.exec(path);
    if (subMatch) {
      let id: string;
      try {
        id = decodeURIComponent(subMatch[1]);
      } catch {
        throw new HttpError(404, 'not_found', 'Subscription not found.');
      }
      if (method === 'PUT') {
        await handleUpdateSubscription(req, res, id);
        return;
      }
      if (method === 'DELETE') {
        const { user } = requireAuth(req);
        const result = db.prepare('DELETE FROM subscriptions WHERE id = ? AND user_id = ?').run(id, user.id);
        if (Number(result.changes) === 0) throw new HttpError(404, 'not_found', 'Subscription not found.');
        res.writeHead(204, { 'Cache-Control': 'no-store' });
        res.end();
        return;
      }
      methodNotAllowed(res, ['PUT', 'DELETE']);
    }
    throw new HttpError(404, 'not_found', 'Endpoint not found.');
  }

  async function serveStatic(req: IncomingMessage, res: ServerResponse, rawPath: string, method: string): Promise<void> {
    if (!staticDir) {
      throw new HttpError(404, 'not_found', 'Not found.');
    }
    if (method !== 'GET' && method !== 'HEAD') {
      methodNotAllowed(res, ['GET', 'HEAD']);
    }
    let decoded: string;
    try {
      decoded = decodeURIComponent(rawPath);
    } catch {
      res.writeHead(400, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Bad request');
      return;
    }
    if (decoded.includes('\0')) {
      res.writeHead(400, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Bad request');
      return;
    }
    const relative = decoded.replace(/^[/\\]+/, '');
    const candidate = resolve(staticDir, relative || 'index.html');
    if (candidate !== staticDir && !candidate.startsWith(staticDir + sep)) {
      res.writeHead(404, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    let filePath: string | null = null;
    try {
      const info = await stat(candidate);
      if (info.isFile()) {
        filePath = candidate;
      } else if (info.isDirectory()) {
        const inside = join(candidate, 'index.html');
        const insideInfo = await stat(inside);
        if (insideInfo.isFile()) filePath = inside;
      }
    } catch {
      filePath = null;
    }
    const indexFile = join(staticDir, 'index.html');
    if (!filePath) {
      const hasExtension = extname(relative) !== '';
      if (!hasExtension) filePath = indexFile;
    }
    if (!filePath) {
      res.writeHead(404, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end('Not found');
      return;
    }
    let data: Buffer;
    try {
      data = await readFile(filePath);
    } catch {
      res.writeHead(404, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end('Not found');
      return;
    }
    const extension = extname(filePath).toLowerCase();
    const isIndex = filePath === indexFile;
    const cacheControl = isIndex
      ? 'no-cache'
      : relative.startsWith('assets/')
        ? 'public, max-age=31536000, immutable'
        : 'public, max-age=3600';
    const headers: Record<string, string | number> = {
      ...SECURITY_HEADERS,
      'Content-Type': MIME_TYPES[extension] ?? 'application/octet-stream',
      'Content-Length': data.length,
      'Cache-Control': cacheControl,
    };
    if (isIndex) headers['Content-Security-Policy'] = CSP;
    res.writeHead(200, headers);
    res.end(method === 'HEAD' ? undefined : data);
  }

  return (req: IncomingMessage, res: ServerResponse): void => {
    void (async () => {
      setSecurityHeaders(res);
      let url: URL;
      try {
        url = new URL(req.url ?? '/', 'http://localhost');
      } catch {
        sendError(res, 400, 'bad_request', 'Invalid request URL.');
        return;
      }
      const method = (req.method ?? 'GET').toUpperCase();
      try {
        if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
          await handleApi(req, res, url.pathname, method);
          return;
        }
        if (staticDir) {
          await serveStatic(req, res, url.pathname, method);
          return;
        }
        throw new HttpError(404, 'not_found', 'Not found.');
      } catch (err) {
        if (res.headersSent) {
          res.end();
          return;
        }
        if (err instanceof HttpError) {
          sendError(res, err.status, err.code, err.message, { fields: err.fields, headers: err.headers });
          return;
        }
        if (err instanceof ProRequiredError) {
          sendJson(res, err.status, { error: { code: err.code, message: err.message, feature: err.feature } });
          return;
        }
        if (err instanceof PlanLimitError) {
          sendError(res, err.status, err.code, err.message);
          return;
        }
        console.error('[api] Unhandled request error:', err);
        sendError(res, 500, 'internal_error', 'Something went wrong on the server. Please try again.');
      }
    })();
  };
}
