import type { Subscription } from './types.ts';
import { monthlyEquivalent, toISODate } from './format.ts';

export interface MonthlyTrendPoint {
  name: string;
  total: number | null;
}

function monthStartISO(iso: string | null | undefined): string | null {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) return null;
  return `${iso.slice(0, 7)}-01`;
}

export function monthlySpendTrend(
  subs: Subscription[],
  currency: string,
  now: Date,
  accountCreatedAt?: string | null,
  months = 6,
): MonthlyTrendPoint[] {
  const floorISO = monthStartISO(accountCreatedAt);
  const buckets: { name: string; endISO: string }[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const start = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const end = new Date(now.getFullYear(), now.getMonth() - i + 1, 0);
    buckets.push({ name: start.toLocaleDateString('en-US', { month: 'short' }), endISO: toISODate(end) });
  }

  const eligible = subs
    .filter((sub) => sub.currency === currency && sub.status !== 'cancelled')
    .map((sub) => {
      const created = monthStartISO(sub.createdAt);
      if (!created) return null;
      return { effective: floorISO && created < floorISO ? floorISO : created, sub };
    })
    .filter((x): x is { effective: string; sub: Subscription } => x !== null);

  if (eligible.length === 0) return buckets.map((b) => ({ name: b.name, total: null }));

  const earliest = eligible.reduce((min, x) => (x.effective < min ? x.effective : min), eligible[0].effective);
  return buckets.map((bucket) => {
    if (bucket.endISO < earliest) return { name: bucket.name, total: null };
    const total = eligible
      .filter((x) => x.effective <= bucket.endISO)
      .reduce((sum, x) => sum + monthlyEquivalent(x.sub.price, x.sub.cycle), 0);
    return { name: bucket.name, total: Math.round(total * 100) / 100 };
  });
}
