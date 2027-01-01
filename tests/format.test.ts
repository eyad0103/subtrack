import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addDays, addInterval, daysUntil, escapeCsv, formatCurrencyTotals, formatMoney,
  formatMoneyCompact, initials, monthlyEquivalent, monthlyForCurrency, monthlyTotalsByCurrency,
  nextOccurrenceOnOrAfter, occurrencesInMonth, upcomingPayments, userRecordCount, yearlyEquivalent,
  cycleShort, cycleLabel, toISODate, todayISO, sanitizePriceInput, formatMonthlySpendMeta,
} from '../src/lib/format.ts';
import type { BillingCycle, Subscription } from '../src/lib/types.ts';

function sub(overrides: Partial<Subscription> = {}): Subscription {
  return {
    id: 'a',
    name: 'Netflix',
    price: 15,
    currency: 'USD',
    cycle: 'monthly',
    nextPayment: '2025-01-31',
    category: 'Entertainment',
    status: 'active',
    color: '#7AE2C6',
    createdAt: '2025-01-01',
    ...overrides,
  };
}

test('addInterval clamps month-end dates without shifting earlier days', () => {
  assert.equal(addInterval('2025-01-31', 'monthly', 1), '2025-02-28');
  assert.equal(addInterval('2025-01-31', 'monthly', 2), '2025-03-31');
  assert.equal(addInterval('2025-01-31', 'monthly', 3), '2025-04-30');
  assert.equal(addInterval('2025-01-30', 'monthly', 1), '2025-02-28');
  assert.equal(addInterval('2025-02-28', 'monthly', 1), '2025-03-28');
});

test('addInterval handles leap years', () => {
  assert.equal(addInterval('2024-01-31', 'monthly', 1), '2024-02-29');
  assert.equal(addInterval('2024-02-29', 'yearly', 1), '2025-02-28');
  assert.equal(addInterval('2024-02-29', 'yearly', 4), '2028-02-29');
  assert.equal(addInterval('2024-02-29', 'yearly', 2), '2026-02-28');
});

test('addInterval handles quarterly, semiannual and weekly cycles', () => {
  assert.equal(addInterval('2025-11-30', 'quarterly', 1), '2026-02-28');
  assert.equal(addInterval('2025-08-31', 'semiannual', 1), '2026-02-28');
  assert.equal(addInterval('2025-08-31', 'semiannual', 2), '2026-08-31');
  assert.equal(addInterval('2025-12-25', 'weekly', 1), '2026-01-01');
  assert.equal(addInterval('2025-12-25', 'weekly', 2), '2026-01-08');
  assert.equal(addInterval('2024-02-28', 'weekly', 1), '2024-03-06');
});

test('nextOccurrenceOnOrAfter returns the first payment on or after a date', () => {
  assert.equal(nextOccurrenceOnOrAfter('2025-03-10', 'monthly', '2025-03-01'), '2025-03-10');
  assert.equal(nextOccurrenceOnOrAfter('2025-03-10', 'monthly', '2025-03-10'), '2025-03-10');
  assert.equal(nextOccurrenceOnOrAfter('2025-01-31', 'monthly', '2025-02-15'), '2025-02-28');
  assert.equal(nextOccurrenceOnOrAfter('2025-01-31', 'monthly', '2025-03-01'), '2025-03-31');
  assert.equal(nextOccurrenceOnOrAfter('2024-02-29', 'yearly', '2025-01-01'), '2025-02-28');
  assert.equal(nextOccurrenceOnOrAfter('2024-02-29', 'yearly', '2028-01-01'), '2028-02-29');
  assert.equal(nextOccurrenceOnOrAfter('2025-01-06', 'weekly', '2025-01-20'), '2025-01-20');
});

test('occurrencesInMonth lists payments inside the requested month', () => {
  const monthly = sub({ nextPayment: '2025-01-31' });
  assert.deepEqual(occurrencesInMonth(monthly, 2025, 1), ['2025-02-28']);
  assert.deepEqual(occurrencesInMonth(monthly, 2025, 2), ['2025-03-31']);
  assert.deepEqual(occurrencesInMonth(monthly, 2025, 3), ['2025-04-30']);
  assert.deepEqual(occurrencesInMonth(monthly, 2025, 0), ['2025-01-31']);

  const weekly = sub({ cycle: 'weekly', nextPayment: '2025-03-05' });
  assert.deepEqual(occurrencesInMonth(weekly, 2025, 2), ['2025-03-05', '2025-03-12', '2025-03-19', '2025-03-26']);

  const yearlyLeap = sub({ cycle: 'yearly', nextPayment: '2024-02-29' });
  assert.deepEqual(occurrencesInMonth(yearlyLeap, 2025, 1), ['2025-02-28']);
  assert.deepEqual(occurrencesInMonth(yearlyLeap, 2028, 1), ['2028-02-29']);
  assert.deepEqual(occurrencesInMonth(yearlyLeap, 2027, 4), []);

  const semiannual = sub({ cycle: 'semiannual', nextPayment: '2025-01-31' });
  assert.deepEqual(occurrencesInMonth(semiannual, 2025, 6), ['2025-07-31']);
  assert.deepEqual(occurrencesInMonth(semiannual, 2026, 0), ['2026-01-31']);
  assert.deepEqual(occurrencesInMonth(semiannual, 2025, 3), []);
});

test('monthly equivalents normalize every cycle', () => {
  assert.equal(monthlyEquivalent(12, 'weekly'), 52);
  assert.equal(monthlyEquivalent(10, 'monthly'), 10);
  assert.equal(monthlyEquivalent(30, 'quarterly'), 10);
  assert.equal(monthlyEquivalent(60, 'semiannual'), 10);
  assert.equal(monthlyEquivalent(120, 'yearly'), 10);
  assert.equal(yearlyEquivalent(10, 'monthly'), 120);
  assert.equal(cycleShort('semiannual'), '/6mo');
  assert.equal(cycleLabel('semiannual'), 'Every 6 months');
});

test('totals are grouped by currency and never summed together', () => {
  const subs = [
    sub({ id: '1', price: 10, currency: 'USD' }),
    sub({ id: '2', price: 20, currency: 'USD', cycle: 'quarterly' }),
    sub({ id: '3', price: 12, currency: 'EUR', cycle: 'yearly' }),
    sub({ id: '4', price: 99, currency: 'USD', status: 'paused' }),
    sub({ id: '5', price: 50, currency: 'EUR', status: 'cancelled' }),
  ];
  const totals = monthlyTotalsByCurrency(subs);
  assert.deepEqual(totals, [
    { currency: 'USD', amount: 10 + 20 / 3 },
    { currency: 'EUR', amount: 1 },
  ]);
  assert.equal(monthlyForCurrency(subs, 'USD'), 10 + 20 / 3);
  assert.equal(monthlyForCurrency(subs, 'GBP'), 0);
  assert.equal(formatCurrencyTotals(totals, 'USD'), '$16.67 + €1.00');
  assert.equal(formatCurrencyTotals([], 'EUR'), '€0.00');
});

test('upcomingPayments rolls cycles forward, filters inactive subs and sorts', () => {
  const today = todayISO();
  const soon = addDays(today, 3);
  const later = addDays(today, 10);
  const subs = [
    sub({ id: 'paused', name: 'Paused', status: 'paused', nextPayment: addDays(today, 1) }),
    sub({ id: 'cancelled', name: 'Cancelled', status: 'cancelled', nextPayment: addDays(today, 1) }),
    sub({ id: 'later', name: 'Later', nextPayment: later }),
    sub({ id: 'soon', name: 'Soon', nextPayment: soon }),
    sub({ id: 'old', name: 'Old weekly', cycle: 'weekly', nextPayment: addDays(today, -20) }),
  ];
  const items = upcomingPayments(subs, 14);
  assert.deepEqual(items.map((i) => i.sub.name), ['Old weekly', 'Soon', 'Later']);
  for (const item of items) assert.ok(item.date >= today);
});

test('userRecordCount ignores legacy sample records', () => {
  const subs = [sub({ id: '1' }), sub({ id: '2' }), sub({ id: 's', isSample: true })];
  assert.equal(userRecordCount(subs), 2);
  assert.equal(userRecordCount([]), 0);
});

test('formatting helpers', () => {
  assert.equal(initials('Netflix'), 'NE');
  assert.equal(initials('Apple iCloud'), 'AI');
  assert.equal(initials('  '), '?');
  assert.equal(formatMoney(12.5, 'USD'), '$12.50');
  assert.equal(formatMoney(1234.5, 'EUR'), '€1,234.50');
  assert.equal(formatMoney(-5, 'GBP'), '-£5.00');
  assert.equal(formatMoney(100, 'XYZ'), 'XYZ 100.00');
  assert.equal(formatMoneyCompact(15000, 'USD'), '$15.0k');
  assert.equal(escapeCsv('a,b'), '"a,b"');
  assert.equal(escapeCsv('say "hi"'), '"say ""hi"""');
  assert.equal(escapeCsv('plain'), 'plain');
  assert.equal(addDays('2024-02-28', 1), '2024-02-29');
  assert.equal(addDays('2024-12-31', 1), '2025-01-01');
  assert.equal(toISODate(new Date(2025, 0, 5)), '2025-01-05');
  assert.equal(daysUntil(todayISO()), 0);
});

test('sanitizePriceInput keeps only numeric price input', () => {
  assert.equal(sanitizePriceInput('$12.99'), '12.99');
  assert.equal(sanitizePriceInput('$ 1,234.56'), '1234.56');
  assert.equal(sanitizePriceInput('1,299'), '1299');
  assert.equal(sanitizePriceInput('12,50'), '12.50');
  assert.equal(sanitizePriceInput('abc'), '');
  assert.equal(sanitizePriceInput('-5'), '5');
  assert.equal(sanitizePriceInput('12.3.4'), '12.34');
  assert.equal(sanitizePriceInput('12.999'), '12.99');
  assert.equal(sanitizePriceInput('..5'), '.5');
  assert.equal(sanitizePriceInput('€ 9,99'), '9.99');
  assert.equal(sanitizePriceInput('1234567890123'), '123456789012');
  assert.equal(Number(sanitizePriceInput('$15.5')), 15.5);
});

test('formatMonthlySpendMeta distinguishes included and excluded currency subscriptions', () => {
  const list = [
    sub({ id: '1', currency: 'USD', price: 10 }),
    sub({ id: '2', currency: 'USD', price: 12 }),
    sub({ id: '3', currency: 'USD', price: 5 }),
    sub({ id: '4', currency: 'USD', price: 8 }),
    sub({ id: '5', currency: 'EUR', price: 9.99 }),
  ];
  assert.equal(
    formatMonthlySpendMeta(list, 'USD'),
    'from 4 USD subscriptions · excluding 1 in EUR (€9.99)',
  );
});

test('formatMonthlySpendMeta handles zero, multiple, and non-monthly excluded currencies', () => {
  assert.equal(
    formatMonthlySpendMeta([sub({ currency: 'USD' }), sub({ id: '2', currency: 'USD' })], 'USD'),
    'from 2 USD subscriptions',
  );
  assert.equal(
    formatMonthlySpendMeta([sub({ currency: 'USD' })], 'USD'),
    'from 1 USD subscription',
  );
  assert.equal(
    formatMonthlySpendMeta([], 'USD'),
    'from 0 USD subscriptions',
  );
  assert.equal(
    formatMonthlySpendMeta([sub({ currency: 'EUR', price: 9.99 })], 'USD'),
    'from 0 USD subscriptions · excluding 1 in EUR (€9.99)',
  );
  const multi = [
    sub({ currency: 'GBP', price: 10 }),
    sub({ id: '2', currency: 'GBP', price: 5 }),
    sub({ id: '3', currency: 'EUR', price: 9.99 }),
    sub({ id: '4', currency: 'USD', price: 12, cycle: 'yearly' }),
  ];
  assert.equal(
    formatMonthlySpendMeta(multi, 'USD'),
    'from 1 USD subscription · excluding 1 in EUR (€9.99), 2 in GBP (£15.00)',
  );
});

test('all cycles are covered in lookup tables', () => {
  const cycles: BillingCycle[] = ['weekly', 'monthly', 'quarterly', 'semiannual', 'yearly'];
  for (const c of cycles) {
    assert.ok(cycleLabel(c).length > 0);
    assert.ok(cycleShort(c).startsWith('/'));
  }
});
