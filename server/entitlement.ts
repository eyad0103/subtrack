import type { DatabaseSync } from 'node:sqlite';
import type { Entitlement, EntitlementStatus, Plan, ProFeature } from '../src/lib/types.ts';
import { FREE_LIMIT, PRO_FEATURES } from '../src/lib/types.ts';
import type { BillingSubscriptionRow } from './db.ts';
import { ICON_MAX_DECODED_BYTES } from './validation.ts';

const KNOWN_STATUSES: readonly EntitlementStatus[] = [
  'trialing',
  'active',
  'past_due',
  'paused',
  'canceled',
  'expired',
];

export class PlanLimitError extends Error {
  readonly status = 403;
  readonly code = 'plan_limit';

  constructor(message: string) {
    super(message);
    this.name = 'PlanLimitError';
  }
}

export class ProRequiredError extends Error {
  readonly status = 403;
  readonly code = 'pro_required';
  readonly feature: ProFeature;

  constructor(feature: ProFeature, message = 'This feature is available on the SubTrack Pro plan.') {
    super(message);
    this.name = 'ProRequiredError';
    this.feature = feature;
  }
}

export interface EntitlementServiceOptions {
  now?: () => number;
  freeLimit?: number;
}

export interface EntitlementService {
  get(userId: string): Entitlement;
  hasFeature(userId: string, feature: ProFeature): boolean;
  requireFeature(userId: string, feature: ProFeature, message?: string): void;
  maxSubscriptions(userId: string): number | null;
  assertSubscriptionTotal(userId: string, totalCount: number): void;
  assertCanAddSubscriptions(userId: string, currentCount: number, additional?: number): void;
  assertCanImportLocal(userId: string, currentCount: number, incoming: number): void;
}

function featureMap(enabled: boolean): Record<ProFeature, boolean> {
  const features = {} as Record<ProFeature, boolean>;
  for (const feature of PRO_FEATURES) features[feature] = enabled;
  return features;
}

function planForRow(row: BillingSubscriptionRow): Plan {
  return row.plan === 'pro' ? 'pro' : 'free';
}

function hasLivePeriod(row: BillingSubscriptionRow, nowMs: number): boolean {
  const end = row.current_period_end;
  if (end === null || end.trim() === '') return true;
  const endMs = Date.parse(end);
  if (!Number.isFinite(endMs)) return false;
  return endMs > nowMs;
}

function grantsPro(row: BillingSubscriptionRow, nowMs: number): boolean {
  if (planForRow(row) !== 'pro') return false;
  if (row.status !== 'active' && row.status !== 'trialing') return false;
  return hasLivePeriod(row, nowMs);
}

function effectiveStatus(row: BillingSubscriptionRow | undefined, granting: boolean): EntitlementStatus {
  if (!row) return 'none';
  if (granting) return row.status === 'trialing' ? 'trialing' : 'active';
  if (row.status === 'active' || row.status === 'trialing') return 'expired';
  if ((KNOWN_STATUSES as readonly string[]).includes(row.status)) return row.status as EntitlementStatus;
  return 'expired';
}

function freeEntitlement(freeLimit: number): Entitlement {
  return {
    plan: 'free',
    status: 'none',
    currentPeriodStart: null,
    currentPeriodEnd: null,
    cancelAtPeriodEnd: false,
    provider: null,
    features: featureMap(false),
    limits: { maxSubscriptions: freeLimit, maxIconBytes: ICON_MAX_DECODED_BYTES },
  };
}

export function createEntitlementService(db: DatabaseSync, options: EntitlementServiceOptions = {}): EntitlementService {
  const now = options.now ?? (() => Date.now());
  const freeLimit = options.freeLimit ?? FREE_LIMIT;

  const selectRows = db.prepare(`
    SELECT * FROM billing_subscriptions
    WHERE user_id = ?
    ORDER BY updated_at DESC, created_at DESC, id DESC
  `);

  function get(userId: string): Entitlement {
    const rows = selectRows.all(userId) as unknown as BillingSubscriptionRow[];
    if (rows.length === 0) return freeEntitlement(freeLimit);
    const nowMs = now();
    const granting = rows.find((row) => grantsPro(row, nowMs));
    const chosen = granting ?? rows[0];
    if (!granting && planForRow(chosen) !== 'pro') return freeEntitlement(freeLimit);

    const pro = granting !== undefined;
    return {
      plan: pro ? 'pro' : 'free',
      status: effectiveStatus(chosen, pro),
      currentPeriodStart: chosen.current_period_start ?? null,
      currentPeriodEnd: chosen.current_period_end ?? null,
      cancelAtPeriodEnd: Boolean(chosen.cancel_at_period_end),
      provider: chosen.provider || null,
      features: featureMap(pro),
      limits: { maxSubscriptions: pro ? null : freeLimit, maxIconBytes: ICON_MAX_DECODED_BYTES },
    };
  }

  function hasFeature(userId: string, feature: ProFeature): boolean {
    return get(userId).features[feature] === true;
  }

  function requireFeature(userId: string, feature: ProFeature, message?: string): void {
    if (!hasFeature(userId, feature)) {
      throw new ProRequiredError(feature, message);
    }
  }

  function maxSubscriptions(userId: string): number | null {
    return get(userId).limits.maxSubscriptions;
  }

  function assertSubscriptionTotal(userId: string, totalCount: number): void {
    const max = maxSubscriptions(userId);
    if (max !== null && totalCount > max) {
      throw new PlanLimitError(`Free plan limit reached. You can track up to ${max} subscriptions.`);
    }
  }

  function assertCanAddSubscriptions(userId: string, currentCount: number, additional = 1): void {
    const max = maxSubscriptions(userId);
    if (max !== null && currentCount + additional > max) {
      throw new PlanLimitError(`Free plan limit reached. You can track up to ${max} subscriptions.`);
    }
  }

  function assertCanImportLocal(userId: string, currentCount: number, incoming: number): void {
    const max = maxSubscriptions(userId);
    if (max !== null && currentCount + incoming > max) {
      throw new PlanLimitError(
        `Importing these would exceed the Free plan limit of ${max} subscriptions. Remove some subscriptions first.`,
      );
    }
  }

  return {
    get,
    hasFeature,
    requireFeature,
    maxSubscriptions,
    assertSubscriptionTotal,
    assertCanAddSubscriptions,
    assertCanImportLocal,
  };
}
