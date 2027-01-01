import test from 'node:test';
import assert from 'node:assert/strict';
import { monthlySpendTrend } from '../src/lib/dashboardChart.ts';
import type { Subscription } from '../src/lib/types.ts';

function sub(overrides: Partial<Subscription> = {}): Subscription {
  return {
    id: 'a',
    name: 'Netflix',
    price: 10,
    currency: 'USD',
    cycle: 'monthly',
    nextPayment: '2026-12-28',
    category: 'Entertainment',
    status: 'active',
    color: '#7AE2C6',
    createdAt: '2026-12-28',
    ...overrides,
  };
}

const now = new Date(2026, 11, 28);

test('new account does not show months before the account existed', () => {
  const subs = [
    sub({ id: '1', price: 20, createdAt: '2026-07-01' }),
    sub({ id: '2', price: 10, createdAt: '2026-12-28' }),
  ];
  const trend = monthlySpendTrend(subs, 'USD', now, '2026-12-28');
  assert.deepEqual(trend.map((p) => p.name), ['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']);
  assert.deepEqual(trend.map((p) => p.total), [null, null, null, null, null, 30]);
});

test('without account date the series starts at the first tracked subscription month', () => {
  const subs = [sub({ id: '1', price: 15, createdAt: '2026-09-01' })];
  assert.deepEqual(
    monthlySpendTrend(subs, 'USD', now).map((p) => p.total),
    [null, null, 15, 15, 15, 15],
  );
});

test('mid-range additions contribute only from their creation month', () => {
  const subs = [
    sub({ id: '1', price: 10, createdAt: '2026-07-01' }),
    sub({ id: '2', price: 5, createdAt: '2026-10-15' }),
  ];
  assert.deepEqual(
    monthlySpendTrend(subs, 'USD', now, '2026-01-01').map((p) => p.total),
    [10, 10, 10, 15, 15, 15],
  );
});

test('startDate edits and future created dates do not fabricate history', () => {
  const subs = [
    sub({ id: '1', price: 10, createdAt: '2026-12-28', startDate: '2026-01-01' }),
    sub({ id: '2', price: 99, createdAt: '2027-02-01' }),
  ];
  assert.deepEqual(
    monthlySpendTrend(subs, 'USD', now, '2026-12-28').map((p) => p.total),
    [null, null, null, null, null, 10],
  );
});

test('month boundaries, currency, and status are respected', () => {
  const subs = [
    sub({ id: '1', price: 10, createdAt: '2026-09-30' }),
    sub({ id: '2', price: 7, createdAt: '2026-10-01' }),
    sub({ id: '3', price: 50, currency: 'EUR', createdAt: '2026-07-01' }),
    sub({ id: '4', price: 100, status: 'cancelled', createdAt: '2026-07-01' }),
  ];
  assert.deepEqual(
    monthlySpendTrend(subs, 'USD', now, '2026-01-01').map((p) => p.total),
    [null, null, 10, 17, 17, 17],
  );
});

test('no eligible subscriptions yields an all-null no-data series', () => {
  assert.deepEqual(
    monthlySpendTrend([], 'USD', now, '2026-12-28').map((p) => p.total),
    [null, null, null, null, null, null],
  );
  assert.deepEqual(
    monthlySpendTrend([sub({ status: 'cancelled' })], 'USD', now).map((p) => p.total),
    [null, null, null, null, null, null],
  );
});
