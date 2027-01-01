import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STORAGE_KEY, defaultSettings, loadState, mergeSettings, normalizeSubscription,
  normalizeSubscriptions, parseImportedState, saveState,
} from '../src/store/seed.ts';
import { billingStatus, FREE_PLAN_FEATURES } from '../src/lib/billing.ts';
import type { AppState, Subscription } from '../src/lib/types.ts';

const validSub: Subscription = {
  id: 'sub-1',
  name: 'Netflix',
  price: 15.99,
  currency: 'USD',
  cycle: 'monthly',
  nextPayment: '2025-02-01',
  category: 'Entertainment',
  status: 'active',
  color: '#E50914',
  createdAt: '2025-01-01',
};

function withLocalStorage(initial: Record<string, string>, run: () => void) {
  const store = new Map(Object.entries(initial));
  const mock = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
    clear: () => { store.clear(); },
  };
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { value: mock, configurable: true, writable: true });
  try {
    run();
  } finally {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else delete (globalThis as { localStorage?: unknown }).localStorage;
  }
}

test('default settings use pure black theme and no seeded demo data', () => {
  assert.deepEqual(defaultSettings, {
    name: '', email: '', currency: 'USD', theme: 'black', customCategories: [],
  });
  withLocalStorage({}, () => {
    const state = loadState();
    assert.deepEqual(state.subscriptions, []);
    assert.equal(state.settings.theme, 'black');
  });
  assert.equal(billingStatus.available, false);
  assert.ok(FREE_PLAN_FEATURES.some((f) => f.includes('5')));
});

test('mergeSettings strips removed legacy fields and validates values', () => {
  const legacy = {
    name: 'Alex', email: 'a@b.c', currency: 'EUR', theme: 'light', customCategories: [' Pets ', 'Pets', 42, ''],
    plan: 'pro', notifications: { renewals: true },
  } as unknown as Parameters<typeof mergeSettings>[0];
  const merged = mergeSettings(legacy) as unknown as Record<string, unknown>;
  assert.deepEqual(merged, {
    name: 'Alex', email: 'a@b.c', currency: 'EUR', theme: 'light', customCategories: ['Pets'],
  });
  assert.equal('plan' in merged, false);
  assert.equal('notifications' in merged, false);
  assert.equal(mergeSettings({ theme: 'neon' as never }).theme, 'black');
  assert.equal(mergeSettings({ currency: 'BTC' }).currency, 'USD');
  assert.equal(mergeSettings(null).theme, 'black');
});

test('loadState sanitizes stored data and survives corrupt storage', () => {
  const stored = {
    subscriptions: [
      validSub,
      { ...validSub, id: 'sub-2', icon: 'data:image/png;base64,iVBORw0KGgo=', isSample: true },
      { ...validSub, id: 'bad-price', price: 0 },
      { ...validSub, id: 'bad-date', nextPayment: '2025-02-30' },
      { ...validSub, id: 'bad-cycle', cycle: 'daily' },
      { ...validSub, id: 'sub-1', name: 'Duplicate id' },
      null,
    ],
    settings: { ...defaultSettings, theme: 'dark', plan: 'pro' },
  };
  withLocalStorage({ [STORAGE_KEY]: JSON.stringify(stored) }, () => {
    const state = loadState();
    assert.equal(state.settings.theme, 'dark');
    assert.equal('plan' in (state.settings as unknown as Record<string, unknown>), false);
    assert.deepEqual(state.subscriptions.map((s) => s.name), ['Netflix', 'Netflix', 'Duplicate id']);
    assert.notEqual(state.subscriptions[2].id, state.subscriptions[0].id);
    assert.equal(state.subscriptions[1].isSample, true);
  });
  withLocalStorage({ [STORAGE_KEY]: '{not json' }, () => {
    const state = loadState();
    assert.deepEqual(state.subscriptions, []);
    assert.equal(state.settings.theme, 'black');
  });
});

test('normalizeSubscription validates required fields and cleans optional fields', () => {
  assert.equal(normalizeSubscription(null, 'USD'), null);
  assert.equal(normalizeSubscription({ ...validSub, name: '   ' }, 'USD'), null);
  assert.equal(normalizeSubscription({ ...validSub, price: Number.NaN }, 'USD'), null);
  assert.equal(normalizeSubscription({ ...validSub, price: Number.POSITIVE_INFINITY }, 'USD'), null);
  assert.equal(normalizeSubscription({ ...validSub, price: -1 }, 'USD'), null);
  assert.equal(normalizeSubscription({ ...validSub, id: '' }, 'USD'), null);
  assert.equal(normalizeSubscription({ ...validSub, nextPayment: '2025-13-01' }, 'USD'), null);

  const cleaned = normalizeSubscription({
    ...validSub,
    name: '  Netflix  ',
    currency: 'XYZ',
    status: 'weird',
    color: 'red',
    category: '',
    website: 'javascript:alert(1)',
    icon: 'data:text/html;base64,PHNjcmlwdD4=',
    startDate: '2025-02-30',
    paymentMethod: '  Visa ending 4242  ',
    notes: '  keep me  ',
  }, 'EUR');
  assert.ok(cleaned);
  assert.equal(cleaned.name, 'Netflix');
  assert.equal(cleaned.currency, 'EUR');
  assert.equal(cleaned.status, 'active');
  assert.equal(cleaned.color, '#7AE2C6');
  assert.equal(cleaned.category, 'Other');
  assert.equal(cleaned.website, undefined);
  assert.equal(cleaned.icon, undefined);
  assert.equal(cleaned.startDate, undefined);
  assert.equal(cleaned.paymentMethod, 'Visa ending 4242');
  assert.equal(cleaned.notes, 'keep me');

  const normalizedSite = normalizeSubscription({ ...validSub, website: 'netflix.com' }, 'USD');
  assert.equal(normalizedSite?.website, 'https://netflix.com/');

  const withIcon = normalizeSubscription({ ...validSub, icon: 'data:image/png;base64,iVBORw0KGgo=' }, 'USD');
  assert.equal(withIcon?.icon, 'data:image/png;base64,iVBORw0KGgo=');

  const normalized = normalizeSubscription({ ...validSub, cycle: 'semiannual', startDate: '2025-01-15' }, 'USD');
  assert.equal(normalized?.cycle, 'semiannual');
  assert.equal(normalized?.startDate, '2025-01-15');
});

test('normalizeSubscriptions regenerates duplicate ids', () => {
  const subs = normalizeSubscriptions([validSub, { ...validSub, name: 'Copy' }], 'USD');
  assert.equal(subs.length, 2);
  assert.notEqual(subs[0].id, subs[1].id);
});

test('saved icons and new optional fields round-trip through localStorage', () => {
  const icon = 'data:image/webp;base64,UklGRh4AAABXRUJQ';
  withLocalStorage({}, () => {
    saveState({
      subscriptions: [{ ...validSub, icon, startDate: '2024-12-27', paymentMethod: 'Visa ending 4242' }],
      settings: { ...defaultSettings, theme: 'dark' },
    });
    const loaded = loadState();
    assert.equal(loaded.subscriptions[0].icon, icon);
    assert.equal(loaded.subscriptions[0].startDate, '2024-12-27');
    assert.equal(loaded.subscriptions[0].paymentMethod, 'Visa ending 4242');
    assert.equal(loaded.settings.theme, 'dark');
  });
  withLocalStorage({
    [STORAGE_KEY]: JSON.stringify({
      subscriptions: [
        { ...validSub, icon: 'javascript:alert(1)' },
        { ...validSub, id: 'sub-2', icon: 'data:image/svg+xml;base64,PHN2Zz4=' },
      ],
      settings: defaultSettings,
    }),
  }, () => {
    const loaded = loadState();
    assert.equal(loaded.subscriptions[0].icon, undefined);
    assert.equal(loaded.subscriptions[1].icon, undefined);
  });
});

test('parseImportedState accepts a valid export and rejects invalid backups', () => {
  const exported: AppState = {
    subscriptions: [validSub, { ...validSub, id: 'sub-2', name: 'Spotify', cycle: 'semiannual' }],
    settings: { ...defaultSettings, theme: 'dark' },
  };
  const parsed = parseImportedState(JSON.stringify(exported));
  assert.ok(parsed);
  assert.equal(parsed.subscriptions.length, 2);
  assert.equal(parsed.settings.theme, 'dark');

  assert.equal(parseImportedState('nope'), null);
  assert.equal(parseImportedState('null'), null);
  assert.equal(parseImportedState(JSON.stringify({ subscriptions: [] })), null);
  assert.equal(parseImportedState(JSON.stringify({ settings: defaultSettings })), null);
  assert.equal(parseImportedState(JSON.stringify({ ...exported, subscriptions: [{ ...validSub, price: 0 }] })), null);
  assert.equal(parseImportedState(JSON.stringify({ ...exported, subscriptions: [{ ...validSub, cycle: 'daily' }] })), null);
  assert.equal(parseImportedState(JSON.stringify({ ...exported, subscriptions: [{ ...validSub, nextPayment: '01/02/2025' }] })), null);

  const empty = parseImportedState(JSON.stringify({ subscriptions: [], settings: defaultSettings }));
  assert.ok(empty);
  assert.deepEqual(empty.subscriptions, []);
});
