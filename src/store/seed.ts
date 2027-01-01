import type { AppState, BillingCycle, Settings, SubStatus, Subscription } from '../lib/types.ts';
import { CURRENCIES } from '../lib/types.ts';
import { todayISO, uid } from '../lib/format.ts';

export const STORAGE_KEY = 'subtrack_v1';

const CYCLES: BillingCycle[] = ['weekly', 'monthly', 'quarterly', 'semiannual', 'yearly'];
const STATUSES: SubStatus[] = ['active', 'paused', 'cancelled'];
const FALLBACK_COLOR = '#7AE2C6';
const MAX_ICON_CHARS = 400_000;

export const defaultSettings: Settings = {
  name: '',
  email: '',
  currency: 'USD',
  theme: 'black',
  customCategories: [],
};

export function isValidISODate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
}

function isCurrency(value: unknown): value is string {
  return typeof value === 'string' && (CURRENCIES as readonly string[]).includes(value);
}

function cleanText(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, max);
}

function cleanWebsite(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : 'https://' + trimmed;
  try {
    const url = new URL(candidate);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined;
    if (!url.hostname.includes('.')) return undefined;
    return url.toString().slice(0, 2048);
  } catch {
    return undefined;
  }
}

function cleanIcon(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  if (value.length > MAX_ICON_CHARS) return undefined;
  if (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(value)) return undefined;
  return value;
}

export function mergeSettings(saved?: Partial<Settings> | null): Settings {
  const s = saved && typeof saved === 'object' ? saved : {};
  return {
    name: typeof s.name === 'string' ? s.name.slice(0, 80) : defaultSettings.name,
    email: typeof s.email === 'string' ? s.email.slice(0, 120) : defaultSettings.email,
    currency: isCurrency(s.currency) ? s.currency : defaultSettings.currency,
    theme: s.theme === 'dark' || s.theme === 'light' || s.theme === 'black' ? s.theme : defaultSettings.theme,
    customCategories: Array.isArray(s.customCategories)
      ? [...new Set(s.customCategories.filter((c): c is string => typeof c === 'string').map((c) => c.trim()).filter(Boolean))].slice(0, 30)
      : [],
  };
}

export function normalizeSubscription(raw: unknown, fallbackCurrency: string): Subscription | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || !r.id.trim()) return null;
  if (typeof r.name !== 'string' || !r.name.trim()) return null;
  if (typeof r.price !== 'number' || !Number.isFinite(r.price) || r.price <= 0) return null;
  if (typeof r.cycle !== 'string' || !CYCLES.includes(r.cycle as BillingCycle)) return null;
  if (!isValidISODate(r.nextPayment)) return null;

  const startDate = isValidISODate(r.startDate) ? r.startDate : undefined;
  const currency = isCurrency(r.currency) ? r.currency : (isCurrency(fallbackCurrency) ? fallbackCurrency : 'USD');
  const status = STATUSES.includes(r.status as SubStatus) ? (r.status as SubStatus) : 'active';
  const color = typeof r.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(r.color) ? r.color : FALLBACK_COLOR;
  const createdAt = isValidISODate(r.createdAt) ? r.createdAt : todayISO();

  return {
    id: r.id.trim().slice(0, 64),
    name: r.name.trim().slice(0, 100),
    price: r.price,
    currency,
    cycle: r.cycle as BillingCycle,
    nextPayment: r.nextPayment,
    startDate,
    category: cleanText(r.category, 40) || 'Other',
    website: cleanWebsite(r.website),
    icon: cleanIcon(r.icon),
    paymentMethod: cleanText(r.paymentMethod, 60),
    notes: cleanText(r.notes, 1000),
    status,
    color,
    createdAt,
    ...(r.isSample === true ? { isSample: true } : {}),
  };
}

export function normalizeSubscriptions(list: unknown[], fallbackCurrency: string): Subscription[] {
  const seen = new Set<string>();
  const out: Subscription[] = [];
  for (const raw of list) {
    const sub = normalizeSubscription(raw, fallbackCurrency);
    if (!sub) continue;
    if (seen.has(sub.id)) sub.id = uid();
    seen.add(sub.id);
    out.push(sub);
  }
  return out;
}

export function loadState(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { subscriptions: [], settings: defaultSettings };
    const parsed = JSON.parse(raw) as Partial<AppState> | null;
    const settings = mergeSettings(parsed?.settings);
    if (!parsed || !Array.isArray(parsed.subscriptions)) {
      return { subscriptions: [], settings };
    }
    return {
      subscriptions: normalizeSubscriptions(parsed.subscriptions, settings.currency),
      settings,
    };
  } catch {
    return { subscriptions: [], settings: defaultSettings };
  }
}

export function saveState(state: AppState): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

export function exportState(state: AppState): string {
  return JSON.stringify(state, null, 2);
}

export function parseImportedState(raw: string): AppState | null {
  try {
    const parsed = JSON.parse(raw) as Partial<AppState> | null;
    if (!parsed || typeof parsed !== 'object') return null;
    if (!Array.isArray(parsed.subscriptions) || !parsed.settings || typeof parsed.settings !== 'object') return null;
    const settings = mergeSettings(parsed.settings);
    const subscriptions: Subscription[] = [];
    const seen = new Set<string>();
    for (const rawSub of parsed.subscriptions) {
      const sub = normalizeSubscription(rawSub, settings.currency);
      if (!sub) return null;
      if (seen.has(sub.id)) sub.id = uid();
      seen.add(sub.id);
      subscriptions.push(sub);
    }
    return { subscriptions, settings };
  } catch {
    return null;
  }
}
