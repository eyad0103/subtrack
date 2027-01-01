import type { BillingCycle, Subscription } from './types.ts';
import { CURRENCY_SYMBOLS } from './types.ts';

export function uid(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

export function toISODate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function todayISO(): string {
  return toISODate(new Date());
}

export function addDays(iso: string, days: number): string {
  const d = new Date(iso + 'T00:00:00');
  d.setDate(d.getDate() + days);
  return toISODate(d);
}

export function formatDate(iso: string): string {
  const d = new Date(iso + 'T00:00:00');
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function formatDateShort(iso: string): string {
  const d = new Date(iso + 'T00:00:00');
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function monthLabel(year: number, month: number): string {
  return new Date(year, month, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

export function daysUntil(iso: string): number {
  const t = new Date(todayISO() + 'T00:00:00').getTime();
  const d = new Date(iso + 'T00:00:00').getTime();
  return Math.round((d - t) / 86400000);
}

export function relativeDay(iso: string): string {
  const diff = daysUntil(iso);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff < 0) return `${Math.abs(diff)}d ago`;
  if (diff < 7) return `In ${diff} days`;
  return formatDateShort(iso);
}

export function monthlyEquivalent(price: number, cycle: BillingCycle): number {
  switch (cycle) {
    case 'weekly':
      return (price * 52) / 12;
    case 'monthly':
      return price;
    case 'quarterly':
      return price / 3;
    case 'semiannual':
      return price / 6;
    case 'yearly':
      return price / 12;
  }
}

export function yearlyEquivalent(price: number, cycle: BillingCycle): number {
  return monthlyEquivalent(price, cycle) * 12;
}

export function cycleLabel(cycle: BillingCycle): string {
  const map: Record<BillingCycle, string> = {
    weekly: 'Weekly',
    monthly: 'Monthly',
    quarterly: 'Every 3 months',
    semiannual: 'Every 6 months',
    yearly: 'Yearly',
  };
  return map[cycle];
}

export function cycleShort(cycle: BillingCycle): string {
  const map: Record<BillingCycle, string> = {
    weekly: '/wk',
    monthly: '/mo',
    quarterly: '/qtr',
    semiannual: '/6mo',
    yearly: '/yr',
  };
  return map[cycle];
}

export function currencySymbol(code: string): string {
  return CURRENCY_SYMBOLS[code] || code + ' ';
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export function formatMoney(amount: number, currency: string): string {
  const sym = currencySymbol(currency);
  const abs = Math.abs(amount);
  const formatted =
    abs >= 1000
      ? abs.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      : abs.toFixed(2);
  return `${amount < 0 ? '-' : ''}${sym}${formatted}`;
}

export function formatMoneyCompact(amount: number, currency: string): string {
  const sym = currencySymbol(currency);
  if (amount >= 1000000) return `${sym}${(amount / 1000000).toFixed(1)}M`;
  if (amount >= 10000) return `${sym}${(amount / 1000).toFixed(1)}k`;
  return `${sym}${amount.toFixed(0)}`;
}

export function sanitizePriceInput(raw: string): string {
  let text = raw;
  const hasDot = text.includes('.');
  const commas = (text.match(/,/g) || []).length;
  if (!hasDot && commas === 1 && /,\d{1,2}(?!\d)/.test(text)) {
    text = text.replace(',', '.');
  }
  const cleaned = text.replace(/[^\d.]/g, '');
  const dot = cleaned.indexOf('.');
  if (dot === -1) return cleaned.slice(0, 12);
  const whole = cleaned.slice(0, dot);
  const frac = cleaned.slice(dot + 1).replace(/\./g, '').slice(0, 2);
  return `${whole}.${frac}`.slice(0, 12);
}

function daysInMonth(year: number, monthIndex: number): number {
  return new Date(year, monthIndex + 1, 0).getDate();
}

/**
 * Month-end rule: intervals are anchored to the original day-of-month and clamped only
 * in shorter months (Jan 31 + 1 month = Feb 28/29), so later occurrences return to the
 * 31st when it exists (Jan 31 + 2 months = Mar 31). Dates are calendar dates in local
 * time; inputs are never mutated and occurrences are computed from the anchor.
 */
export function addInterval(iso: string, cycle: BillingCycle, times = 1): string {
  const base = new Date(iso + 'T00:00:00');
  if (cycle === 'weekly') {
    const d = new Date(base);
    d.setDate(d.getDate() + 7 * times);
    return toISODate(d);
  }
  const monthsPer = cycle === 'monthly' ? 1 : cycle === 'quarterly' ? 3 : cycle === 'semiannual' ? 6 : 12;
  const day = base.getDate();
  const targetMonthIndex = base.getMonth() + monthsPer * times;
  const year = base.getFullYear() + Math.floor(targetMonthIndex / 12);
  const month = ((targetMonthIndex % 12) + 12) % 12;
  const clampedDay = Math.min(day, daysInMonth(year, month));
  return toISODate(new Date(year, month, clampedDay));
}

export function nextOccurrenceOnOrAfter(nextPayment: string, cycle: BillingCycle, fromISO: string): string {
  if (nextPayment >= fromISO) return nextPayment;
  let k = 1;
  let cur = addInterval(nextPayment, cycle, k);
  while (cur < fromISO && k < 5000) {
    k++;
    cur = addInterval(nextPayment, cycle, k);
  }
  return cur;
}

export function occurrencesInMonth(sub: Subscription, year: number, month: number): string[] {
  // month is 0-indexed
  const start = toISODate(new Date(year, month, 1));
  const end = toISODate(new Date(year, month + 1, 0));
  const out: string[] = [];
  for (let k = 0; k < 5000; k++) {
    const d = addInterval(sub.nextPayment, sub.cycle, k);
    if (d > end) break;
    if (d >= start) out.push(d);
  }
  return out;
}

export function upcomingPayments(subs: Subscription[], withinDays: number): { sub: Subscription; date: string }[] {
  const from = todayISO();
  const limit = addDays(from, withinDays);
  const items: { sub: Subscription; date: string }[] = [];
  for (const sub of subs) {
    if (sub.status !== 'active') continue;
    const date = nextOccurrenceOnOrAfter(sub.nextPayment, sub.cycle, from);
    if (date <= limit) items.push({ sub, date });
  }
  return items.sort((a, b) => a.date.localeCompare(b.date) || a.sub.name.localeCompare(b.sub.name));
}

export function userRecordCount(subs: Subscription[]): number {
  return subs.filter((s) => !s.isSample).length;
}

export interface CurrencyTotal {
  currency: string;
  amount: number;
}

export function monthlyTotalsByCurrency(subs: Subscription[]): CurrencyTotal[] {
  const map = new Map<string, number>();
  for (const s of subs) {
    if (s.status !== 'active') continue;
    map.set(s.currency, (map.get(s.currency) || 0) + monthlyEquivalent(s.price, s.cycle));
  }
  return [...map.entries()]
    .map(([currency, amount]) => ({ currency, amount }))
    .sort((a, b) => b.amount - a.amount || a.currency.localeCompare(b.currency));
}

export function monthlyForCurrency(subs: Subscription[], currency: string): number {
  return subs
    .filter((s) => s.status === 'active' && s.currency === currency)
    .reduce((sum, s) => sum + monthlyEquivalent(s.price, s.cycle), 0);
}

export function formatCurrencyTotals(totals: CurrencyTotal[], emptyCurrency: string): string {
  if (totals.length === 0) return formatMoney(0, emptyCurrency);
  return totals.map((t) => formatMoney(t.amount, t.currency)).join(' + ');
}

export function formatMonthlySpendMeta(active: Subscription[], primaryCurrency: string): string {
  const primaryCount = active.filter((s) => s.currency === primaryCurrency).length;
  const others = new Map<string, { count: number; amount: number }>();
  for (const s of active) {
    if (s.currency === primaryCurrency) continue;
    const entry = others.get(s.currency) || { count: 0, amount: 0 };
    entry.count += 1;
    entry.amount += monthlyEquivalent(s.price, s.cycle);
    others.set(s.currency, entry);
  }
  let text = `from ${primaryCount} ${primaryCurrency} subscription${primaryCount === 1 ? '' : 's'}`;
  if (others.size > 0) {
    const excluded = [...others.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([currency, { count, amount }]) => `${count} in ${currency} (${formatMoney(amount, currency)})`)
      .join(', ');
    text += ` · excluding ${excluded}`;
  }
  return text;
}


export function escapeCsv(v: string | number): string {
  const s = String(v);
  if (/[",\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
  return s;
}
