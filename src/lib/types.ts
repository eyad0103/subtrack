export type BillingCycle = 'weekly' | 'monthly' | 'quarterly' | 'semiannual' | 'yearly';
export type SubStatus = 'active' | 'paused' | 'cancelled';

export type Category =
  | 'Entertainment'
  | 'Music'
  | 'Productivity'
  | 'Cloud'
  | 'Finance'
  | 'Health'
  | 'Education'
  | 'Shopping'
  | 'Other';

export interface Subscription {
  id: string;
  name: string;
  price: number;
  currency: string;
  cycle: BillingCycle;
  nextPayment: string; // ISO date YYYY-MM-DD
  category: string;
  website?: string;
  icon?: string; // data URL of an uploaded image
  startDate?: string; // optional original subscription date
  paymentMethod?: string; // optional label only, never card credentials
  notes?: string;
  status: SubStatus;
  color: string; // brand/accent color for avatar
  createdAt: string;
  isSample?: boolean;
}

export type SubscriptionInput = Omit<Subscription, 'id' | 'createdAt' | 'isSample'>;

export interface Settings {
  name: string;
  email: string;
  currency: string;
  theme: 'dark' | 'light' | 'black';
  customCategories: string[];
}

export interface AppState {
  subscriptions: Subscription[];
  settings: Settings;
}

export const DEFAULT_CATEGORIES: Category[] = [
  'Entertainment',
  'Music',
  'Productivity',
  'Cloud',
  'Finance',
  'Health',
  'Education',
  'Shopping',
  'Other',
];

export const CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'JPY', 'EGP'] as const;
export type Currency = (typeof CURRENCIES)[number];

export const CURRENCY_SYMBOLS: Record<string, string> = {
  USD: '$',
  EUR: '€',
  GBP: '£',
  CAD: 'C$',
  AUD: 'A$',
  JPY: '¥',
  EGP: 'E£',
};

export const FREE_LIMIT = 5;

export type Plan = 'free' | 'pro';

export const PRO_FEATURES = [
  'unlimitedSubscriptions',
  'advancedAnalytics',
  'spendingForecasts',
  'customReminders',
  'advancedCalendar',
  'advancedOrganization',
  'priceHistory',
  'advancedExport',
  'customAppearance',
  'expandedNotesAttachments',
] as const;

export type ProFeature = (typeof PRO_FEATURES)[number];

export type EntitlementStatus = 'none' | 'trialing' | 'active' | 'past_due' | 'paused' | 'canceled' | 'expired';

export interface Entitlement {
  plan: Plan;
  status: EntitlementStatus;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  provider: string | null;
  features: Record<ProFeature, boolean>;
  limits: {
    maxSubscriptions: number | null;
    maxIconBytes: number;
  };
}

export interface BillingPricing {
  currency: string;
  monthlyPriceCents: number;
  yearlyPriceCents: number;
  yearlySavingsCents: number;
  yearlySavingsPercent: number;
  provider: string | null;
  checkoutAvailable: boolean;
  message: string;
}
