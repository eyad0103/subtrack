import type { EntitlementStatus, Plan } from './types.ts';
import { FREE_LIMIT } from './types.ts';

export const billingStatus = {
  available: false,
  message: 'Paid plans are not available yet. The Free plan includes the features below at no cost.',
};

export const FREE_PLAN_FEATURES: string[] = [
  `Up to ${FREE_LIMIT} subscriptions`,
  'Calendar, dashboard and spending analytics',
  'Custom categories, service icons and notes',
  'JSON backup and CSV export',
];

export function planLabel(plan: Plan): string {
  return plan === 'pro' ? 'Pro' : 'Free';
}

export function entitlementStatusLabel(status: EntitlementStatus): string {
  switch (status) {
    case 'trialing':
      return 'Trialing';
    case 'active':
      return 'Active';
    case 'past_due':
      return 'Past due';
    case 'paused':
      return 'Paused';
    case 'canceled':
      return 'Canceled';
    case 'expired':
      return 'Expired';
    default:
      return 'No subscription';
  }
}
