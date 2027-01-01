import type { Entitlement, ProFeature } from './types';
import { FREE_LIMIT } from './types';

export function hasProAccess(entitlement: Entitlement | null | undefined): boolean {
  return entitlement !== null && entitlement !== undefined && entitlement.plan === 'pro';
}

export function canUseFeature(entitlement: Entitlement | null | undefined, feature: ProFeature): boolean {
  if (!entitlement) return false;
  return entitlement.features?.[feature] === true;
}

export function subscriptionLimit(entitlement: Entitlement | null | undefined): number | null {
  if (!entitlement || !hasProAccess(entitlement)) return FREE_LIMIT;
  const limit = entitlement.limits?.maxSubscriptions;
  return typeof limit === 'number' ? limit : null;
}

export function atSubscriptionLimit(entitlement: Entitlement | null | undefined, count: number): boolean {
  const limit = subscriptionLimit(entitlement);
  return limit !== null && count >= limit;
}

export type ComparisonAvailability = 'available' | 'planned';

export interface PlanComparisonRow {
  feature: string;
  free: string;
  pro: string;
  availability: ComparisonAvailability;
  proOnly?: boolean;
}

export interface PlanComparisonGroup {
  title: string;
  description: string;
  availability: ComparisonAvailability;
  rows: PlanComparisonRow[];
}

const INCLUDED = 'Included';
const NOT_OFFERED = '—';
const PLANNED = 'Planned';

export const PLAN_COMPARISON: PlanComparisonGroup[] = [
  {
    title: 'Included in both plans',
    description: 'Core tracking features available on Free and kept when you move to Pro.',
    availability: 'available',
    rows: [
      { feature: 'Add, edit, pause and delete subscriptions', free: INCLUDED, pro: INCLUDED, availability: 'available' },
      { feature: 'Renewal dates and upcoming payments', free: INCLUDED, pro: INCLUDED, availability: 'available' },
      { feature: 'Calendar view', free: INCLUDED, pro: INCLUDED, availability: 'available' },
      { feature: 'Dashboard, spending totals and category breakdown', free: INCLUDED, pro: INCLUDED, availability: 'available' },
      { feature: 'Search, standard categories and custom categories', free: INCLUDED, pro: INCLUDED, availability: 'available' },
      { feature: 'Service icons (PNG, JPEG or WebP up to 512 KB)', free: INCLUDED, pro: INCLUDED, availability: 'available' },
      { feature: 'Notes and payment method labels', free: INCLUDED, pro: INCLUDED, availability: 'available' },
      { feature: 'Pure black, dark and light themes', free: INCLUDED, pro: INCLUDED, availability: 'available' },
      { feature: 'JSON backup and CSV export', free: INCLUDED, pro: INCLUDED, availability: 'available' },
      { feature: 'Account export, sign-in and account deletion', free: INCLUDED, pro: INCLUDED, availability: 'available' },
    ],
  },
  {
    title: 'Available on Pro today',
    description: 'The difference the server enforces right now.',
    availability: 'available',
    rows: [
      { feature: 'Subscriptions you can track', free: `Up to ${FREE_LIMIT}`, pro: 'Unlimited', availability: 'available', proOnly: true },
    ],
  },
  {
    title: 'In development for Pro',
    description: 'Planned Pro capabilities that are not built or available yet. Nothing in this group is on sale or included today.',
    availability: 'planned',
    rows: [
      { feature: 'Advanced analytics', free: NOT_OFFERED, pro: PLANNED, availability: 'planned' },
      { feature: 'Spending forecasts and annual projections', free: NOT_OFFERED, pro: PLANNED, availability: 'planned' },
      { feature: 'Custom reminder schedules', free: NOT_OFFERED, pro: PLANNED, availability: 'planned' },
      { feature: 'Advanced calendar and renewal planning', free: NOT_OFFERED, pro: PLANNED, availability: 'planned' },
      { feature: 'Tags, groups and advanced filters', free: NOT_OFFERED, pro: PLANNED, availability: 'planned' },
      { feature: 'Price and renewal-change history', free: NOT_OFFERED, pro: PLANNED, availability: 'planned' },
      { feature: 'Advanced export with filters', free: NOT_OFFERED, pro: PLANNED, availability: 'planned' },
      { feature: 'Advanced appearance customization', free: NOT_OFFERED, pro: PLANNED, availability: 'planned' },
      { feature: 'Expanded notes and attachments', free: NOT_OFFERED, pro: PLANNED, availability: 'planned' },
    ],
  },
];
