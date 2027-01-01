import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { createApp, type RateLimitOptions } from '../server/app.ts';
import { openDatabase } from '../server/db.ts';
import type { Mailer, OutgoingMail } from '../server/mailer.ts';

interface TestContext {
  baseUrl: string;
  db: DatabaseSync;
  mails: OutgoingMail[];
  close: () => Promise<void>;
}

interface SetupOptions {
  staticDir?: string | null;
  rateLimits?: RateLimitOptions;
  cookieSecure?: boolean;
  failingMailer?: boolean;
}

async function setup(options: SetupOptions = {}): Promise<TestContext> {
  const db = openDatabase(':memory:');
  const mails: OutgoingMail[] = [];
  const mailer: Mailer = {
    description: 'test capture',
    async send(mail) {
      if (options.failingMailer) throw new Error('simulated delivery failure');
      mails.push(mail);
    },
  };
  const app = createApp({
    db,
    mailer,
    staticDir: options.staticDir ?? null,
    cookieSecure: options.cookieSecure,
    appUrl: 'http://localhost:4173',
    allowedOrigins: ['http://allowed.example'],
    rateLimits: options.rateLimits,
  });
  const server = createServer(app);
  await new Promise<void>((resolvePromise) => server.listen(0, '127.0.0.1', resolvePromise));
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    db,
    mails,
    close: () =>
      new Promise<void>((resolvePromise) => {
        server.close(() => {
          db.close();
          resolvePromise();
        });
      }),
  };
}

interface RequestOptions {
  method?: string;
  path: string;
  body?: unknown;
  rawBody?: string;
  cookie?: string | null;
  headers?: Record<string, string>;
}

interface ApiResponse {
  status: number;
  headers: Headers;
  json: any;
  text: string;
  setCookie: string | null;
  cookie: string | null;
}

async function api(baseUrl: string, options: RequestOptions): Promise<ApiResponse> {
  const headers: Record<string, string> = { ...(options.headers ?? {}) };
  let body: string | undefined;
  if (options.rawBody !== undefined) {
    body = options.rawBody;
  } else if (options.body !== undefined) {
    body = JSON.stringify(options.body);
  }
  if (body !== undefined) {
    const hasContentType = Object.keys(headers).some((key) => key.toLowerCase() === 'content-type');
    if (!hasContentType) headers['Content-Type'] = 'application/json';
  }
  if (options.cookie) headers.Cookie = options.cookie;
  const response = await fetch(`${baseUrl}${options.path}`, {
    method: options.method ?? (body !== undefined ? 'POST' : 'GET'),
    headers,
    body,
  });
  const text = await response.text();
  let json: unknown = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }
  const setCookie = response.headers.get('set-cookie');
  return {
    status: response.status,
    headers: response.headers,
    json,
    text,
    setCookie,
    cookie: setCookie ? setCookie.split(';')[0] : null,
  };
}

let emailCounter = 0;

async function signup(
  ctx: TestContext,
  overrides: { email?: string; password?: string; name?: string } = {},
): Promise<{ email: string; password: string; cookie: string; user: any }> {
  emailCounter += 1;
  const email = overrides.email ?? `user${emailCounter}@example.com`;
  const password = overrides.password ?? 'correct horse battery';
  const res = await api(ctx.baseUrl, {
    path: '/api/v1/auth/signup',
    body: { email, password, ...(overrides.name !== undefined ? { name: overrides.name } : {}) },
  });
  assert.equal(res.status, 201, `signup failed: ${res.text}`);
  assert.ok(res.cookie, 'signup should set a session cookie');
  return { email: email.toLowerCase(), password, cookie: res.cookie, user: res.json.user };
}

function subPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: 'Netflix',
    price: 15.49,
    currency: 'USD',
    cycle: 'monthly',
    nextPayment: '2026-01-15',
    category: 'Entertainment',
    status: 'active',
    color: '#E50914',
    ...overrides,
  };
}

const TINY_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test('signup creates an account, sets a secure session cookie, and starts empty', async () => {
  const ctx = await setup();
  try {
    const res = await api(ctx.baseUrl, {
      path: '/api/v1/auth/signup',
      body: { email: 'Eyad@Example.com', password: 'correct horse battery', name: 'Eyad' },
    });
    assert.equal(res.status, 201);
    assert.equal(res.json.user.email, 'eyad@example.com');
    assert.equal(res.json.user.displayName, 'Eyad');
    assert.match(res.json.user.createdAt, /^\d{4}-\d{2}-\d{2}T/);
    assert.equal(res.json.user.password_hash, undefined);
    assert.ok(res.setCookie);
    assert.match(res.setCookie, /HttpOnly/);
    assert.match(res.setCookie, /SameSite=Lax/);
    assert.match(res.setCookie, /Path=\//);
    assert.match(res.setCookie, /Max-Age=2592000/);
    assert.doesNotMatch(res.setCookie, /Secure/);
    assert.ok(res.cookie);

    const me = await api(ctx.baseUrl, { path: '/api/v1/auth/me', cookie: res.cookie });
    assert.equal(me.status, 200);
    assert.equal(me.json.user.email, 'eyad@example.com');
    assert.equal(me.headers.get('cache-control'), 'no-store');
    assert.equal(me.headers.get('x-content-type-options'), 'nosniff');

    const state = await api(ctx.baseUrl, { path: '/api/v1/state', cookie: res.cookie });
    assert.equal(state.status, 200);
    assert.deepEqual(state.json.subscriptions, []);
    assert.deepEqual(state.json.settings, {
      name: 'Eyad',
      email: 'eyad@example.com',
      currency: 'USD',
      theme: 'black',
      customCategories: [],
    });

    const duplicate = await api(ctx.baseUrl, {
      path: '/api/v1/auth/signup',
      body: { email: 'EYAD@example.com', password: 'another password 123' },
    });
    assert.equal(duplicate.status, 409);
    assert.equal(duplicate.json.error.code, 'email_taken');
    assert.ok(duplicate.json.error.fields.email);

    const invalid = await api(ctx.baseUrl, {
      path: '/api/v1/auth/signup',
      body: { email: 'not-an-email', password: 'short', name: 'x'.repeat(81) },
    });
    assert.equal(invalid.status, 400);
    assert.equal(invalid.json.error.code, 'validation_error');
    assert.ok(invalid.json.error.fields.email);
    assert.ok(invalid.json.error.fields.password);
    assert.ok(invalid.json.error.fields.name);

    const userRow = ctx.db.prepare('SELECT * FROM users WHERE email = ?').get('eyad@example.com') as unknown as {
      id: string;
      password_hash: string;
    };
    assert.ok(userRow.password_hash.startsWith('scrypt$16384$8$1$'));
    assert.ok(!userRow.password_hash.includes('correct horse battery'));
    const sessionRow = ctx.db.prepare('SELECT token_hash FROM sessions WHERE user_id = ?').get(userRow.id) as unknown as {
      token_hash: string;
    };
    assert.notEqual(sessionRow.token_hash, (res.cookie as string).split('=')[1]);
    assert.match(sessionRow.token_hash, /^[0-9a-f]{64}$/);
  } finally {
    await ctx.close();
  }
});

test('login, logout, and session expiry', async () => {
  const ctx = await setup();
  try {
    const account = await signup(ctx, { email: 'login@example.com', password: 'first password 1' });

    const logout = await api(ctx.baseUrl, { path: '/api/v1/auth/logout', method: 'POST', cookie: account.cookie });
    assert.equal(logout.status, 204);
    assert.match(logout.setCookie ?? '', /Max-Age=0/);
    const afterLogout = await api(ctx.baseUrl, { path: '/api/v1/auth/me', cookie: account.cookie });
    assert.equal(afterLogout.status, 401);
    assert.equal(afterLogout.json.error.code, 'unauthorized');

    const wrongPassword = await api(ctx.baseUrl, {
      path: '/api/v1/auth/login',
      body: { email: account.email, password: 'wrong password' },
    });
    assert.equal(wrongPassword.status, 401);
    assert.equal(wrongPassword.json.error.code, 'invalid_credentials');

    const unknownEmail = await api(ctx.baseUrl, {
      path: '/api/v1/auth/login',
      body: { email: 'nobody@example.com', password: 'wrong password' },
    });
    assert.equal(unknownEmail.status, 401);
    assert.deepEqual(unknownEmail.json, wrongPassword.json);

    const login = await api(ctx.baseUrl, {
      path: '/api/v1/auth/login',
      body: { email: 'LOGIN@Example.com', password: 'first password 1' },
    });
    assert.equal(login.status, 200);
    assert.equal(login.json.user.email, 'login@example.com');
    assert.ok(login.cookie);
    assert.notEqual(login.cookie, account.cookie);
    const me = await api(ctx.baseUrl, { path: '/api/v1/auth/me', cookie: login.cookie });
    assert.equal(me.status, 200);

    const missing = await api(ctx.baseUrl, { path: '/api/v1/auth/login', body: { email: '', password: '' } });
    assert.equal(missing.status, 400);
    assert.ok(missing.json.error.fields.email);
    assert.ok(missing.json.error.fields.password);

    const expiredToken = (login.cookie as string).split('=')[1];
    ctx.db.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?').run(
      '2000-01-01T00:00:00.000Z',
      (await import('../server/security.ts')).sha256Hex(expiredToken),
    );
    const expired = await api(ctx.baseUrl, { path: '/api/v1/auth/me', cookie: login.cookie });
    assert.equal(expired.status, 401);

    const noCookieLogout = await api(ctx.baseUrl, { path: '/api/v1/auth/logout', method: 'POST' });
    assert.equal(noCookieLogout.status, 204);
  } finally {
    await ctx.close();
  }
});

test('CSRF origin checks and JSON content-type enforcement', async () => {
  const ctx = await setup();
  try {
    const signupBody = { email: 'csrf@example.com', password: 'correct horse battery' };
    const evil = await api(ctx.baseUrl, {
      path: '/api/v1/auth/signup',
      body: signupBody,
      headers: { Origin: 'https://evil.example' },
    });
    assert.equal(evil.status, 403);
    assert.equal(evil.json.error.code, 'csrf');

    const nullOrigin = await api(ctx.baseUrl, {
      path: '/api/v1/auth/signup',
      body: signupBody,
      headers: { Origin: 'null' },
    });
    assert.equal(nullOrigin.status, 403);

    const crossSite = await api(ctx.baseUrl, {
      path: '/api/v1/auth/signup',
      body: signupBody,
      headers: { 'Sec-Fetch-Site': 'cross-site', Origin: ctx.baseUrl },
    });
    assert.equal(crossSite.status, 403);
    assert.equal(crossSite.json.error.code, 'csrf');

    const allowedOrigin = await api(ctx.baseUrl, {
      path: '/api/v1/auth/signup',
      body: signupBody,
      headers: { Origin: 'http://allowed.example' },
    });
    assert.equal(allowedOrigin.status, 201);

    const wrongType = await api(ctx.baseUrl, {
      path: '/api/v1/auth/login',
      rawBody: JSON.stringify({ email: 'csrf@example.com', password: 'correct horse battery' }),
      headers: { 'Content-Type': 'text/plain' },
    });
    assert.equal(wrongType.status, 415);
    assert.equal(wrongType.json.error.code, 'unsupported_media_type');

    const badJson = await api(ctx.baseUrl, {
      path: '/api/v1/auth/login',
      rawBody: '{not json',
      headers: { 'Content-Type': 'application/json' },
    });
    assert.equal(badJson.status, 400);
    assert.equal(badJson.json.error.code, 'validation_error');

    const sameOrigin = await api(ctx.baseUrl, {
      path: '/api/v1/auth/login',
      body: { email: 'csrf@example.com', password: 'correct horse battery' },
      headers: { Origin: ctx.baseUrl, 'Sec-Fetch-Site': 'same-origin' },
    });
    assert.equal(sameOrigin.status, 200);

    const readOnly = await api(ctx.baseUrl, {
      path: '/api/v1/auth/me',
      headers: { Origin: 'https://evil.example' },
    });
    assert.equal(readOnly.status, 401);
    assert.equal(readOnly.json.error.code, 'unauthorized');
  } finally {
    await ctx.close();
  }
});

test('subscription CRUD with server validation, icon checks, and ownership', async () => {
  const ctx = await setup();
  try {
    const account = await signup(ctx);
    const created = await api(ctx.baseUrl, {
      path: '/api/v1/subscriptions',
      cookie: account.cookie,
      body: subPayload({
        id: 'client-supplied-id',
        isSample: true,
        createdAt: '1999-01-01',
        website: 'netflix.com',
        icon: TINY_PNG,
        startDate: '2024-02-29',
        paymentMethod: 'Visa ending in 1234',
        notes: 'Family plan',
      }),
    });
    assert.equal(created.status, 201, created.text);
    const sub = created.json.subscription;
    assert.notEqual(sub.id, 'client-supplied-id');
    assert.equal(sub.isSample, undefined);
    assert.notEqual(sub.createdAt, '1999-01-01');
    assert.equal(sub.website, 'https://netflix.com/');
    assert.equal(sub.icon, TINY_PNG);
    assert.equal(sub.startDate, '2024-02-29');
    assert.equal(sub.paymentMethod, 'Visa ending in 1234');
    assert.equal(sub.notes, 'Family plan');
    assert.equal(created.headers.get('location'), `/api/v1/subscriptions/${sub.id}`);

    const state = await api(ctx.baseUrl, { path: '/api/v1/state', cookie: account.cookie });
    assert.equal(state.json.subscriptions.length, 1);
    assert.equal(state.json.subscriptions[0].icon, TINY_PNG);

    const invalid = await api(ctx.baseUrl, {
      path: '/api/v1/subscriptions',
      cookie: account.cookie,
      body: subPayload({
        name: '   ',
        price: 0,
        cycle: 'daily',
        nextPayment: '2026-02-30',
        website: 'not a url with spaces',
        color: 'red',
        paymentMethod: '4111 1111 1111 1111',
        notes: 'x'.repeat(1001),
        icon: 'data:image/png;base64,AAAA',
        startDate: '2026-13-01',
        status: 'deleted',
      }),
    });
    assert.equal(invalid.status, 400);
    assert.equal(invalid.json.error.code, 'validation_error');
    for (const field of [
      'name',
      'price',
      'cycle',
      'nextPayment',
      'website',
      'color',
      'paymentMethod',
      'notes',
      'icon',
      'startDate',
      'status',
    ]) {
      assert.ok(invalid.json.error.fields[field], `expected a field error for ${field}`);
    }

    const hyphenCard = await api(ctx.baseUrl, {
      path: '/api/v1/subscriptions',
      cookie: account.cookie,
      body: subPayload({ paymentMethod: '4111-1111-1111-1111' }),
    });
    assert.equal(hyphenCard.status, 400);
    assert.ok(hyphenCard.json.error.fields.paymentMethod);

    const mismatchedIcon = await api(ctx.baseUrl, {
      path: '/api/v1/subscriptions',
      cookie: account.cookie,
      body: subPayload({ icon: TINY_PNG.replace('image/png', 'image/jpeg') }),
    });
    assert.equal(mismatchedIcon.status, 400);
    assert.ok(mismatchedIcon.json.error.fields.icon);

    const rounded = await api(ctx.baseUrl, {
      path: '/api/v1/subscriptions',
      cookie: account.cookie,
      body: subPayload({ name: 'Rounded', price: 19.999, icon: undefined }),
    });
    assert.equal(rounded.status, 201);
    assert.equal(rounded.json.subscription.price, 20);

    const stateBefore = await api(ctx.baseUrl, { path: '/api/v1/state', cookie: account.cookie });
    assert.equal(stateBefore.json.subscriptions.length, 2);

    const updated = await api(ctx.baseUrl, {
      path: `/api/v1/subscriptions/${sub.id}`,
      method: 'PUT',
      cookie: account.cookie,
      body: subPayload({ name: 'Netflix Premium', price: 22.99, icon: undefined }),
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.json.subscription.name, 'Netflix Premium');
    assert.equal(updated.json.subscription.price, 22.99);
    assert.equal(updated.json.subscription.createdAt, sub.createdAt);
    assert.equal(updated.json.subscription.icon, undefined);

    const badUpdate = await api(ctx.baseUrl, {
      path: `/api/v1/subscriptions/${sub.id}`,
      method: 'PUT',
      cookie: account.cookie,
      body: subPayload({ price: -5 }),
    });
    assert.equal(badUpdate.status, 400);
    assert.ok(badUpdate.json.error.fields.price);

    const missingUpdate = await api(ctx.baseUrl, {
      path: '/api/v1/subscriptions/00000000-0000-0000-0000-000000000000',
      method: 'PUT',
      cookie: account.cookie,
      body: subPayload(),
    });
    assert.equal(missingUpdate.status, 404);

    const deleteMissing = await api(ctx.baseUrl, {
      path: '/api/v1/subscriptions/00000000-0000-0000-0000-000000000000',
      method: 'DELETE',
      cookie: account.cookie,
    });
    assert.equal(deleteMissing.status, 404);

    const deleted = await api(ctx.baseUrl, {
      path: `/api/v1/subscriptions/${sub.id}`,
      method: 'DELETE',
      cookie: account.cookie,
    });
    assert.equal(deleted.status, 204);

    const afterDelete = await api(ctx.baseUrl, { path: '/api/v1/state', cookie: account.cookie });
    assert.equal(afterDelete.json.subscriptions.length, 1);

    const deleteAll = await api(ctx.baseUrl, {
      path: '/api/v1/subscriptions',
      method: 'DELETE',
      cookie: account.cookie,
    });
    assert.equal(deleteAll.status, 200);
    assert.equal(deleteAll.json.deleted, 1);

    const empty = await api(ctx.baseUrl, { path: '/api/v1/state', cookie: account.cookie });
    assert.deepEqual(empty.json.subscriptions, []);

    for (const request of [
      { path: '/api/v1/state', method: 'GET' },
      { path: '/api/v1/subscriptions', method: 'GET' },
      { path: '/api/v1/subscriptions', method: 'POST', body: subPayload() },
      { path: `/api/v1/subscriptions/${sub.id}`, method: 'PUT', body: subPayload() },
      { path: `/api/v1/subscriptions/${sub.id}`, method: 'DELETE' },
      { path: '/api/v1/subscriptions', method: 'DELETE' },
    ]) {
      const res = await api(ctx.baseUrl, request as RequestOptions);
      assert.equal(res.status, 401, `${request.method} ${request.path} should require auth`);
    }
  } finally {
    await ctx.close();
  }
});

test('records are isolated between accounts', async () => {
  const ctx = await setup();
  try {
    const alice = await signup(ctx, { email: 'alice@example.com' });
    const bob = await signup(ctx, { email: 'bob@example.com' });
    const created = await api(ctx.baseUrl, {
      path: '/api/v1/subscriptions',
      cookie: alice.cookie,
      body: subPayload({ name: 'Alice Only' }),
    });
    assert.equal(created.status, 201);
    const aliceSubId = created.json.subscription.id;

    const bobState = await api(ctx.baseUrl, { path: '/api/v1/state', cookie: bob.cookie });
    assert.deepEqual(bobState.json.subscriptions, []);
    assert.equal(bobState.json.settings.email, 'bob@example.com');

    const bobUpdate = await api(ctx.baseUrl, {
      path: `/api/v1/subscriptions/${aliceSubId}`,
      method: 'PUT',
      cookie: bob.cookie,
      body: subPayload({ name: 'Hijacked' }),
    });
    assert.equal(bobUpdate.status, 404);

    const bobDelete = await api(ctx.baseUrl, {
      path: `/api/v1/subscriptions/${aliceSubId}`,
      method: 'DELETE',
      cookie: bob.cookie,
    });
    assert.equal(bobDelete.status, 404);

    const bobDeleteAll = await api(ctx.baseUrl, {
      path: '/api/v1/subscriptions',
      method: 'DELETE',
      cookie: bob.cookie,
    });
    assert.equal(bobDeleteAll.status, 200);
    assert.equal(bobDeleteAll.json.deleted, 0);

    const aliceState = await api(ctx.baseUrl, { path: '/api/v1/state', cookie: alice.cookie });
    assert.equal(aliceState.json.subscriptions.length, 1);
    assert.equal(aliceState.json.subscriptions[0].name, 'Alice Only');

    const bobMe = await api(ctx.baseUrl, { path: '/api/v1/auth/me', cookie: bob.cookie });
    assert.equal(bobMe.json.user.email, 'bob@example.com');
  } finally {
    await ctx.close();
  }
});

test('Free plan limit is enforced on the server for create, replace, and local import', async () => {
  const ctx = await setup();
  try {
    const account = await signup(ctx);
    const ids: string[] = [];
    for (let index = 0; index < 5; index += 1) {
      const res = await api(ctx.baseUrl, {
        path: '/api/v1/subscriptions',
        cookie: account.cookie,
        body: subPayload({ name: `Service ${index + 1}` }),
      });
      assert.equal(res.status, 201, res.text);
      ids.push(res.json.subscription.id);
    }
    const sixth = await api(ctx.baseUrl, {
      path: '/api/v1/subscriptions',
      cookie: account.cookie,
      body: subPayload({ name: 'Service 6' }),
    });
    assert.equal(sixth.status, 403);
    assert.equal(sixth.json.error.code, 'plan_limit');
    assert.match(sixth.json.error.message, /5 subscriptions/);

    const removed = await api(ctx.baseUrl, {
      path: `/api/v1/subscriptions/${ids[0]}`,
      method: 'DELETE',
      cookie: account.cookie,
    });
    assert.equal(removed.status, 204);
    const replacement = await api(ctx.baseUrl, {
      path: '/api/v1/subscriptions',
      cookie: account.cookie,
      body: subPayload({ name: 'Replacement' }),
    });
    assert.equal(replacement.status, 201);
    const state = await api(ctx.baseUrl, { path: '/api/v1/state', cookie: account.cookie });
    assert.equal(state.json.subscriptions.length, 5);

    const tooManyImport = await api(ctx.baseUrl, {
      path: '/api/v1/subscriptions/import',
      cookie: account.cookie,
      body: { subscriptions: Array.from({ length: 6 }, (_, index) => subPayload({ name: `Import ${index}` })) },
    });
    assert.equal(tooManyImport.status, 403);
    assert.equal(tooManyImport.json.error.code, 'plan_limit');
    const afterFailedImport = await api(ctx.baseUrl, { path: '/api/v1/state', cookie: account.cookie });
    assert.equal(afterFailedImport.json.subscriptions.length, 5);

    const heavy = await signup(ctx);
    for (let index = 0; index < 3; index += 1) {
      const res = await api(ctx.baseUrl, {
        path: '/api/v1/subscriptions',
        cookie: heavy.cookie,
        body: subPayload({ name: `Heavy ${index}` }),
      });
      assert.equal(res.status, 201);
    }
    const localOk = await api(ctx.baseUrl, {
      path: '/api/v1/subscriptions/import-local',
      cookie: heavy.cookie,
      body: { subscriptions: [subPayload({ name: 'Local 1' }), subPayload({ name: 'Local 2' })] },
    });
    assert.equal(localOk.status, 200);
    assert.equal(localOk.json.imported, 2);
    assert.equal(localOk.json.subscriptions.length, 5);

    const localTooMany = await api(ctx.baseUrl, {
      path: '/api/v1/subscriptions/import-local',
      cookie: heavy.cookie,
      body: { subscriptions: [subPayload({ name: 'Local 3' })] },
    });
    assert.equal(localTooMany.status, 403);
    assert.equal(localTooMany.json.error.code, 'plan_limit');
    const afterLocalFail = await api(ctx.baseUrl, { path: '/api/v1/state', cookie: heavy.cookie });
    assert.equal(afterLocalFail.json.subscriptions.length, 5);

    const localEmpty = await api(ctx.baseUrl, {
      path: '/api/v1/subscriptions/import-local',
      cookie: heavy.cookie,
      body: { subscriptions: [] },
    });
    assert.equal(localEmpty.status, 200);
    assert.equal(localEmpty.json.imported, 0);
  } finally {
    await ctx.close();
  }
});

test('backup import replaces data atomically and validates every record', async () => {
  const ctx = await setup();
  try {
    const account = await signup(ctx);
    const existing = await api(ctx.baseUrl, {
      path: '/api/v1/subscriptions',
      cookie: account.cookie,
      body: subPayload({ name: 'Old Service' }),
    });
    assert.equal(existing.status, 201);

    const imported = await api(ctx.baseUrl, {
      path: '/api/v1/subscriptions/import',
      cookie: account.cookie,
      body: {
        subscriptions: [
          subPayload({
            id: 'imported-1',
            name: 'Spotify',
            price: 10.99,
            currency: 'EUR',
            cycle: 'yearly',
            nextPayment: '2027-03-01',
            icon: TINY_PNG,
            createdAt: '2025-05-01',
            isSample: true,
          }),
          subPayload({
            id: 'imported-2',
            name: 'iCloud',
            price: 2.99,
            website: 'icloud.com',
            status: 'paused',
          }),
        ],
        settings: {
          name: 'Eyad',
          currency: 'EUR',
          theme: 'light',
          customCategories: ['AI Tools', ' ai tools ', 'Streaming'],
        },
      },
    });
    assert.equal(imported.status, 200, imported.text);
    assert.equal(imported.json.subscriptions.length, 2);
    const [first, second] = imported.json.subscriptions;
    assert.notEqual(first.id, 'imported-1');
    assert.notEqual(second.id, 'imported-2');
    assert.notEqual(first.id, second.id);
    assert.equal(first.name, 'Spotify');
    assert.equal(first.currency, 'EUR');
    assert.equal(first.createdAt, '2025-05-01');
    assert.equal(first.icon, TINY_PNG);
    assert.equal(first.isSample, undefined);
    assert.equal(second.website, 'https://icloud.com/');
    assert.equal(second.status, 'paused');
    assert.deepEqual(imported.json.settings, {
      name: 'Eyad',
      email: account.email,
      currency: 'EUR',
      theme: 'light',
      customCategories: ['AI Tools', 'Streaming'],
    });

    const state = await api(ctx.baseUrl, { path: '/api/v1/state', cookie: account.cookie });
    assert.equal(state.json.subscriptions.length, 2);
    assert.ok(!state.json.subscriptions.some((entry: any) => entry.name === 'Old Service'));
    assert.equal(state.json.settings.currency, 'EUR');

    const me = await api(ctx.baseUrl, { path: '/api/v1/auth/me', cookie: account.cookie });
    assert.equal(me.json.user.displayName, 'Eyad');
    assert.equal(me.json.user.email, account.email);

    const invalid = await api(ctx.baseUrl, {
      path: '/api/v1/subscriptions/import',
      cookie: account.cookie,
      body: {
        subscriptions: [subPayload({ name: 'Valid' }), subPayload({ price: -1 })],
      },
    });
    assert.equal(invalid.status, 400);
    assert.ok(invalid.json.error.fields['subscriptions[1].price']);

    const badShape = await api(ctx.baseUrl, {
      path: '/api/v1/subscriptions/import',
      cookie: account.cookie,
      body: { subscriptions: 'nope' },
    });
    assert.equal(badShape.status, 400);
    assert.ok(badShape.json.error.fields.subscriptions);

    const badSettings = await api(ctx.baseUrl, {
      path: '/api/v1/subscriptions/import',
      cookie: account.cookie,
      body: { subscriptions: [subPayload()], settings: { email: 'attacker@example.com' } },
    });
    assert.equal(badSettings.status, 400);
    assert.ok(badSettings.json.error.fields['settings.email']);

    const badLocal = await api(ctx.baseUrl, {
      path: '/api/v1/subscriptions/import-local',
      cookie: account.cookie,
      body: { subscriptions: [subPayload({ name: 'Local fine' }), subPayload({ name: '' })] },
    });
    assert.equal(badLocal.status, 400);
    assert.ok(badLocal.json.error.fields['subscriptions[1].name']);

    const afterFailures = await api(ctx.baseUrl, { path: '/api/v1/state', cookie: account.cookie });
    assert.deepEqual(
      afterFailures.json.subscriptions.map((entry: any) => entry.name),
      ['Spotify', 'iCloud'],
    );
    assert.equal(afterFailures.json.settings.currency, 'EUR');
  } finally {
    await ctx.close();
  }
});

test('settings updates are validated and email stays read-only', async () => {
  const ctx = await setup();
  try {
    const account = await signup(ctx, { email: 'settings@example.com', name: 'Original' });
    const patched = await api(ctx.baseUrl, {
      path: '/api/v1/settings',
      method: 'PATCH',
      cookie: account.cookie,
      body: { name: 'Eyad', currency: 'EGP', theme: 'dark', customCategories: ['A', 'a', ' B ', ''] },
    });
    assert.equal(patched.status, 200, patched.text);
    assert.deepEqual(patched.json.settings, {
      name: 'Eyad',
      email: 'settings@example.com',
      currency: 'EGP',
      theme: 'dark',
      customCategories: ['A', 'B'],
    });
    assert.equal(patched.json.user.displayName, 'Eyad');
    assert.equal(patched.json.user.email, 'settings@example.com');

    const emailAttempt = await api(ctx.baseUrl, {
      path: '/api/v1/settings',
      method: 'PATCH',
      cookie: account.cookie,
      body: { email: 'new@example.com' },
    });
    assert.equal(emailAttempt.status, 400);
    assert.ok(emailAttempt.json.error.fields.email);

    const unknownKey = await api(ctx.baseUrl, {
      path: '/api/v1/settings',
      method: 'PATCH',
      cookie: account.cookie,
      body: { plan: 'pro' },
    });
    assert.equal(unknownKey.status, 400);
    assert.ok(unknownKey.json.error.fields.plan);

    const empty = await api(ctx.baseUrl, {
      path: '/api/v1/settings',
      method: 'PATCH',
      cookie: account.cookie,
      body: {},
    });
    assert.equal(empty.status, 400);
    assert.ok(empty.json.error.fields._);

    const invalid = await api(ctx.baseUrl, {
      path: '/api/v1/settings',
      method: 'PATCH',
      cookie: account.cookie,
      body: {
        currency: 'XYZ',
        theme: 'neon',
        name: 'n'.repeat(81),
        customCategories: Array.from({ length: 31 }, (_, index) => `Category ${index}`),
      },
    });
    assert.equal(invalid.status, 400);
    assert.ok(invalid.json.error.fields.currency);
    assert.ok(invalid.json.error.fields.theme);
    assert.ok(invalid.json.error.fields.name);
    assert.ok(invalid.json.error.fields.customCategories);

    const notText = await api(ctx.baseUrl, {
      path: '/api/v1/settings',
      method: 'PATCH',
      cookie: account.cookie,
      body: { customCategories: ['ok', 42] },
    });
    assert.equal(notText.status, 400);
    assert.ok(notText.json.error.fields.customCategories);

    const unauth = await api(ctx.baseUrl, { path: '/api/v1/settings', method: 'PATCH', body: { name: 'X' } });
    assert.equal(unauth.status, 401);

    const state = await api(ctx.baseUrl, { path: '/api/v1/state', cookie: account.cookie });
    assert.equal(state.json.settings.name, 'Eyad');
    assert.equal(state.json.settings.currency, 'EGP');
    assert.equal(state.json.settings.theme, 'dark');
    assert.deepEqual(state.json.settings.customCategories, ['A', 'B']);
  } finally {
    await ctx.close();
  }
});

test('password reset flow is single-use, clears sessions, and does not enumerate accounts', async () => {
  const ctx = await setup();
  try {
    const account = await signup(ctx, { email: 'reset@example.com', password: 'old password 123', name: 'Eyad' });

    const unknown = await api(ctx.baseUrl, {
      path: '/api/v1/auth/password/forgot',
      body: { email: 'nobody@example.com' },
    });
    assert.equal(unknown.status, 202);
    assert.equal(ctx.mails.length, 0);

    const forgot = await api(ctx.baseUrl, {
      path: '/api/v1/auth/password/forgot',
      body: { email: 'RESET@example.com' },
    });
    assert.equal(forgot.status, 202);
    assert.deepEqual(forgot.json, unknown.json);
    assert.equal(ctx.mails.length, 1);
    assert.equal(ctx.mails[0].to, 'reset@example.com');
    const tokenMatch = /reset-password\?token=([A-Za-z0-9_-]+)/.exec(ctx.mails[0].text);
    assert.ok(tokenMatch, 'reset email should contain a reset link');
    const token = tokenMatch[1];

    const badFormat = await api(ctx.baseUrl, {
      path: '/api/v1/auth/password/forgot',
      body: { email: 'not-an-email' },
    });
    assert.equal(badFormat.status, 400);
    assert.ok(badFormat.json.error.fields.email);

    const badToken = await api(ctx.baseUrl, {
      path: '/api/v1/auth/password/reset',
      body: { token: 'not-a-real-token', password: 'new password 456' },
    });
    assert.equal(badToken.status, 400);
    assert.equal(badToken.json.error.code, 'invalid_token');

    const weak = await api(ctx.baseUrl, {
      path: '/api/v1/auth/password/reset',
      body: { token, password: 'short' },
    });
    assert.equal(weak.status, 400);
    assert.ok(weak.json.error.fields.password);

    const reset = await api(ctx.baseUrl, {
      path: '/api/v1/auth/password/reset',
      body: { token, password: 'new password 456' },
    });
    assert.equal(reset.status, 200, reset.text);

    const oldSession = await api(ctx.baseUrl, { path: '/api/v1/auth/me', cookie: account.cookie });
    assert.equal(oldSession.status, 401);

    const oldLogin = await api(ctx.baseUrl, {
      path: '/api/v1/auth/login',
      body: { email: account.email, password: 'old password 123' },
    });
    assert.equal(oldLogin.status, 401);

    const reused = await api(ctx.baseUrl, {
      path: '/api/v1/auth/password/reset',
      body: { token, password: 'another password 789' },
    });
    assert.equal(reused.status, 400);
    assert.equal(reused.json.error.code, 'invalid_token');

    const newLogin = await api(ctx.baseUrl, {
      path: '/api/v1/auth/login',
      body: { email: account.email, password: 'new password 456' },
    });
    assert.equal(newLogin.status, 200);

    await api(ctx.baseUrl, { path: '/api/v1/auth/password/forgot', body: { email: account.email } });
    await api(ctx.baseUrl, { path: '/api/v1/auth/password/forgot', body: { email: account.email } });
    assert.equal(ctx.mails.length, 3);
    const firstToken = /token=([A-Za-z0-9_-]+)/.exec(ctx.mails[1].text)?.[1];
    const secondToken = /token=([A-Za-z0-9_-]+)/.exec(ctx.mails[2].text)?.[1];
    assert.ok(firstToken && secondToken && firstToken !== secondToken);
    const superseded = await api(ctx.baseUrl, {
      path: '/api/v1/auth/password/reset',
      body: { token: firstToken, password: 'third password 000' },
    });
    assert.equal(superseded.status, 400);
    assert.equal(superseded.json.error.code, 'invalid_token');
    const latest = await api(ctx.baseUrl, {
      path: '/api/v1/auth/password/reset',
      body: { token: secondToken, password: 'third password 000' },
    });
    assert.equal(latest.status, 200);

    await api(ctx.baseUrl, { path: '/api/v1/auth/password/forgot', body: { email: account.email } });
    assert.equal(ctx.mails.length, 4);
    const expiredToken = /token=([A-Za-z0-9_-]+)/.exec(ctx.mails[3].text)?.[1];
    assert.ok(expiredToken);
    ctx.db.prepare('UPDATE password_resets SET expires_at = ?').run('2000-01-01T00:00:00.000Z');
    const expired = await api(ctx.baseUrl, {
      path: '/api/v1/auth/password/reset',
      body: { token: expiredToken, password: 'fourth password 111' },
    });
    assert.equal(expired.status, 400);
    assert.equal(expired.json.error.code, 'invalid_token');
  } finally {
    await ctx.close();
  }
});

test('failed reset email delivery still returns a generic response and stores no token', async () => {
  const ctx = await setup({ failingMailer: true });
  const originalError = console.error;
  const logged: unknown[] = [];
  console.error = (...args: unknown[]) => {
    logged.push(args);
  };
  try {
    await signup(ctx, { email: 'mailfail@example.com' });
    const res = await api(ctx.baseUrl, {
      path: '/api/v1/auth/password/forgot',
      body: { email: 'mailfail@example.com' },
    });
    assert.equal(res.status, 202);
    const count = ctx.db.prepare('SELECT COUNT(*) AS count FROM password_resets').get() as unknown as { count: number };
    assert.equal(Number(count.count), 0);
    assert.equal(logged.length, 1);
    assert.ok(!JSON.stringify(logged).includes('token='));
  } finally {
    console.error = originalError;
    await ctx.close();
  }
});

test('account deletion requires the password and removes all user data', async () => {
  const ctx = await setup();
  try {
    const account = await signup(ctx, { email: 'delete@example.com', password: 'delete me please' });
    const other = await signup(ctx, { email: 'stay@example.com' });
    const created = await api(ctx.baseUrl, {
      path: '/api/v1/subscriptions',
      cookie: account.cookie,
      body: subPayload(),
    });
    assert.equal(created.status, 201);
    await api(ctx.baseUrl, { path: '/api/v1/auth/password/forgot', body: { email: account.email } });
    const userId = account.user.id as string;

    const unauth = await api(ctx.baseUrl, {
      path: '/api/v1/auth/account',
      method: 'DELETE',
      body: { password: 'delete me please' },
    });
    assert.equal(unauth.status, 401);

    const noPassword = await api(ctx.baseUrl, {
      path: '/api/v1/auth/account',
      method: 'DELETE',
      cookie: account.cookie,
      body: {},
    });
    assert.equal(noPassword.status, 400);
    assert.ok(noPassword.json.error.fields.password);

    const wrong = await api(ctx.baseUrl, {
      path: '/api/v1/auth/account',
      method: 'DELETE',
      cookie: account.cookie,
      body: { password: 'wrong password' },
    });
    assert.equal(wrong.status, 403);
    assert.equal(wrong.json.error.code, 'invalid_password');

    const stillThere = await api(ctx.baseUrl, { path: '/api/v1/auth/me', cookie: account.cookie });
    assert.equal(stillThere.status, 200);

    const deleted = await api(ctx.baseUrl, {
      path: '/api/v1/auth/account',
      method: 'DELETE',
      cookie: account.cookie,
      body: { password: 'delete me please' },
    });
    assert.equal(deleted.status, 204);
    assert.match(deleted.setCookie ?? '', /Max-Age=0/);

    for (const table of ['users', 'subscriptions', 'sessions', 'password_resets']) {
      const column = table === 'users' ? 'id' : 'user_id';
      const row = ctx.db.prepare(`SELECT COUNT(*) AS count FROM ${table} WHERE ${column} = ?`).get(userId) as unknown as { count: number };
      assert.equal(Number(row.count), 0, `${table} should be empty for the deleted account`);
    }

    const meAfter = await api(ctx.baseUrl, { path: '/api/v1/auth/me', cookie: account.cookie });
    assert.equal(meAfter.status, 401);
    const loginAfter = await api(ctx.baseUrl, {
      path: '/api/v1/auth/login',
      body: { email: account.email, password: 'delete me please' },
    });
    assert.equal(loginAfter.status, 401);

    const otherState = await api(ctx.baseUrl, { path: '/api/v1/auth/me', cookie: other.cookie });
    assert.equal(otherState.status, 200);
    assert.equal(otherState.json.user.email, 'stay@example.com');

    const fresh = await api(ctx.baseUrl, {
      path: '/api/v1/auth/signup',
      body: { email: account.email, password: 'brand new password' },
    });
    assert.equal(fresh.status, 201);
  } finally {
    await ctx.close();
  }
});

test('rate limits protect signup, login, and forgot-password', async () => {
  const ctx = await setup({
    rateLimits: { windowMs: 60_000, signupMax: 4, loginIpMax: 100, loginEmailMax: 2, forgotIpMax: 100, forgotEmailMax: 1 },
  });
  try {
    const account = await signup(ctx, { email: 'limited@example.com', password: 'correct horse battery' });

    const firstWrong = await api(ctx.baseUrl, {
      path: '/api/v1/auth/login',
      body: { email: account.email, password: 'wrong one' },
    });
    assert.equal(firstWrong.status, 401);
    const secondWrong = await api(ctx.baseUrl, {
      path: '/api/v1/auth/login',
      body: { email: account.email, password: 'wrong two' },
    });
    assert.equal(secondWrong.status, 401);
    const third = await api(ctx.baseUrl, {
      path: '/api/v1/auth/login',
      body: { email: account.email, password: 'correct horse battery' },
    });
    assert.equal(third.status, 429);
    assert.equal(third.json.error.code, 'rate_limited');
    assert.ok(Number(third.headers.get('retry-after')) >= 1);

    const firstForgot = await api(ctx.baseUrl, {
      path: '/api/v1/auth/password/forgot',
      body: { email: account.email },
    });
    assert.equal(firstForgot.status, 202);
    const secondForgot = await api(ctx.baseUrl, {
      path: '/api/v1/auth/password/forgot',
      body: { email: account.email },
    });
    assert.equal(secondForgot.status, 429);
    assert.equal(secondForgot.json.error.code, 'rate_limited');

    await signup(ctx, { email: 'other@example.com' });
    const otherLogin = await api(ctx.baseUrl, {
      path: '/api/v1/auth/login',
      body: { email: 'other@example.com', password: 'correct horse battery' },
    });
    assert.equal(otherLogin.status, 200);

    const thirdSignup = await api(ctx.baseUrl, {
      path: '/api/v1/auth/signup',
      body: { email: 'third@example.com', password: 'correct horse battery' },
    });
    assert.equal(thirdSignup.status, 201);
    const fourthSignup = await api(ctx.baseUrl, {
      path: '/api/v1/auth/signup',
      body: { email: 'fourth@example.com', password: 'correct horse battery' },
    });
    assert.equal(fourthSignup.status, 201);
    const fifthSignup = await api(ctx.baseUrl, {
      path: '/api/v1/auth/signup',
      body: { email: 'fifth@example.com', password: 'correct horse battery' },
    });
    assert.equal(fifthSignup.status, 429);
    assert.equal(fifthSignup.json.error.code, 'rate_limited');
  } finally {
    await ctx.close();
  }
});

test('oversized bodies, unknown routes, and wrong methods return safe JSON errors', async () => {
  const ctx = await setup();
  try {
    const account = await signup(ctx);
    const oversized = await api(ctx.baseUrl, {
      path: '/api/v1/subscriptions',
      cookie: account.cookie,
      body: subPayload({ notes: 'x'.repeat(2 * 1024 * 1024 + 100) }),
    });
    assert.equal(oversized.status, 413);
    assert.equal(oversized.json.error.code, 'payload_too_large');

    const unknown = await api(ctx.baseUrl, { path: '/api/v1/does-not-exist' });
    assert.equal(unknown.status, 404);
    assert.equal(unknown.json.error.code, 'not_found');

    const apiRoot = await api(ctx.baseUrl, { path: '/api/whatever' });
    assert.equal(apiRoot.status, 404);
    assert.equal(apiRoot.json.error.code, 'not_found');

    const wrongMethod = await api(ctx.baseUrl, { path: '/api/v1/auth/login', method: 'GET' });
    assert.equal(wrongMethod.status, 405);
    assert.equal(wrongMethod.headers.get('allow'), 'POST');
    assert.equal(wrongMethod.json.error.code, 'method_not_allowed');

    const stateMethod = await api(ctx.baseUrl, { path: '/api/v1/state', method: 'POST', body: {} });
    assert.equal(stateMethod.status, 405);
    assert.equal(stateMethod.headers.get('allow'), 'GET');

    const badEncoding = await api(ctx.baseUrl, { path: '/api/v1/subscriptions/%E0%A4%A', method: 'DELETE' });
    assert.equal(badEncoding.status, 404);

    const emptyBody = await api(ctx.baseUrl, {
      path: '/api/v1/auth/login',
      rawBody: '',
      headers: { 'Content-Type': 'application/json' },
    });
    assert.equal(emptyBody.status, 400);
    assert.equal(emptyBody.json.error.code, 'validation_error');

    const noStatic = await api(ctx.baseUrl, { path: '/' });
    assert.equal(noStatic.status, 404);
    assert.equal(noStatic.json.error.code, 'not_found');
  } finally {
    await ctx.close();
  }
});

test('production static server serves the SPA and blocks traversal', async () => {
  const root = mkdtempSync(join(tmpdir(), 'subtrack-static-'));
  const staticDir = join(root, 'dist');
  mkdirSync(join(staticDir, 'assets'), { recursive: true });
  writeFileSync(join(staticDir, 'index.html'), '<!doctype html><html><body><div id="root">SubTrack</div></body></html>');
  writeFileSync(join(staticDir, 'assets', 'app.js'), 'console.log("subtrack");');
  writeFileSync(join(root, 'secret.txt'), 'do not serve me');
  const ctx = await setup({ staticDir });
  try {
    const index = await api(ctx.baseUrl, { path: '/' });
    assert.equal(index.status, 200);
    assert.match(index.headers.get('content-type') ?? '', /text\/html/);
    assert.match(index.text, /SubTrack/);
    assert.equal(index.headers.get('cache-control'), 'no-cache');
    assert.match(index.headers.get('content-security-policy') ?? '', /default-src 'self'/);
    assert.equal(index.headers.get('x-frame-options'), 'DENY');

    const asset = await api(ctx.baseUrl, { path: '/assets/app.js' });
    assert.equal(asset.status, 200);
    assert.match(asset.headers.get('content-type') ?? '', /javascript/);
    assert.equal(asset.headers.get('cache-control'), 'public, max-age=31536000, immutable');

    const spaRoute = await api(ctx.baseUrl, { path: '/subscriptions/abc', headers: { Accept: 'text/html' } });
    assert.equal(spaRoute.status, 200);
    assert.match(spaRoute.text, /SubTrack/);

    const missingAsset = await api(ctx.baseUrl, { path: '/assets/missing.js' });
    assert.equal(missingAsset.status, 404);

    for (const path of ['/%2e%2e/secret.txt', '/assets/..%2f..%2fsecret.txt', '/..%5csecret.txt']) {
      const traversal = await api(ctx.baseUrl, { path });
      assert.equal(traversal.status, 404, `${path} must not be served`);
      assert.ok(!traversal.text.includes('do not serve me'));
    }

    const head = await fetch(`${ctx.baseUrl}/`, { method: 'HEAD' });
    assert.equal(head.status, 200);
    assert.equal(await head.text(), '');
    assert.ok(Number(head.headers.get('content-length')) > 0);

    const post = await api(ctx.baseUrl, { path: '/dashboard', method: 'POST', body: {} });
    assert.equal(post.status, 405);
    assert.equal(post.headers.get('allow'), 'GET, HEAD');

    const apiWins = await api(ctx.baseUrl, { path: '/api/v1/state' });
    assert.equal(apiWins.status, 401);
    assert.equal(apiWins.json.error.code, 'unauthorized');
  } finally {
    await ctx.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('secure cookie flag is enabled when configured', async () => {
  const ctx = await setup({ cookieSecure: true });
  try {
    const res = await api(ctx.baseUrl, {
      path: '/api/v1/auth/signup',
      body: { email: 'secure@example.com', password: 'correct horse battery' },
    });
    assert.equal(res.status, 201);
    assert.match(res.setCookie ?? '', /;\s*Secure/);
    assert.match(res.setCookie ?? '', /HttpOnly/);
  } finally {
    await ctx.close();
  }
});
