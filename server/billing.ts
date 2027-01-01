import type { BillingPricing } from '../src/lib/types.ts';
import { CURRENCIES } from '../src/lib/types.ts';

export interface BillingConfig {
  currency: string;
  monthlyPriceCents: number;
  yearlyPriceCents: number;
  provider: string | null;
  checkoutAvailable: boolean;
}

const DEFAULT_CURRENCY = 'USD';
const DEFAULT_MONTHLY_PRICE = '2.99';
const DEFAULT_YEARLY_PRICE = '19.99';
const PRICE_PATTERN = /^\d+(?:\.\d{1,2})?$/;
const MAX_PRICE = 1_000_000;

export const BILLING_UNAVAILABLE_MESSAGE = 'Paid upgrades are not available yet. No payment is taken today.';

function parsePriceCents(raw: string | undefined, fallback: string, label: string): number {
  const value = raw === undefined || raw.trim() === '' ? fallback : raw.trim();
  if (!PRICE_PATTERN.test(value)) {
    throw new Error(`${label} must be a positive amount with up to 2 decimal places (for example, 2.99).`);
  }
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error(`${label} must be greater than 0.`);
  }
  if (amount > MAX_PRICE) {
    throw new Error(`${label} must be ${MAX_PRICE.toLocaleString('en-US')} or less.`);
  }
  const cents = Math.round(amount * 100);
  if (cents <= 0) {
    throw new Error(`${label} must be at least 0.01.`);
  }
  return cents;
}

export function loadBillingConfig(env: Record<string, string | undefined> = process.env): BillingConfig {
  const currency = (env.SUBTRACK_PRO_CURRENCY ?? DEFAULT_CURRENCY).trim().toUpperCase();
  if (!(CURRENCIES as readonly string[]).includes(currency)) {
    throw new Error(`SUBTRACK_PRO_CURRENCY must be one of: ${CURRENCIES.join(', ')}.`);
  }
  const monthlyPriceCents = parsePriceCents(
    env.SUBTRACK_PRO_MONTHLY_PRICE,
    DEFAULT_MONTHLY_PRICE,
    'SUBTRACK_PRO_MONTHLY_PRICE',
  );
  const yearlyPriceCents = parsePriceCents(
    env.SUBTRACK_PRO_YEARLY_PRICE,
    DEFAULT_YEARLY_PRICE,
    'SUBTRACK_PRO_YEARLY_PRICE',
  );
  return { currency, monthlyPriceCents, yearlyPriceCents, provider: null, checkoutAvailable: false };
}

export function defaultBillingConfig(): BillingConfig {
  return loadBillingConfig({});
}

export function billingPricing(config: BillingConfig): BillingPricing {
  const yearlyAtMonthly = config.monthlyPriceCents * 12;
  const yearlySavingsCents = Math.max(0, yearlyAtMonthly - config.yearlyPriceCents);
  const yearlySavingsPercent = yearlyAtMonthly > 0 ? Math.round((yearlySavingsCents / yearlyAtMonthly) * 100) : 0;
  return {
    currency: config.currency,
    monthlyPriceCents: config.monthlyPriceCents,
    yearlyPriceCents: config.yearlyPriceCents,
    yearlySavingsCents,
    yearlySavingsPercent,
    provider: config.provider,
    checkoutAvailable: config.checkoutAvailable,
    message: BILLING_UNAVAILABLE_MESSAGE,
  };
}
