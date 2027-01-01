import type { AppState, BillingPricing, Entitlement, Plan, Settings, Subscription, SubscriptionInput } from './types';

export interface ApiUser {
  id: string;
  email: string;
  displayName: string;
  createdAt: string;
  plan: Plan;
}

export interface AuthResponse {
  user: ApiUser;
  entitlement: Entitlement;
}

export interface EntitlementResponse {
  entitlement: Entitlement;
}

export interface BillingPlansResponse {
  pricing: BillingPricing;
}

export interface SettingsResponse {
  settings: Settings;
  user: ApiUser;
}

export interface StateResponse extends AppState {}

export interface LocalImportResponse {
  subscriptions: Subscription[];
  imported: number;
}

export type SettingsPatch = Partial<Omit<Settings, 'email'>>;

export class ApiError extends Error {
  status: number;
  code: string;
  fields?: Record<string, string>;
  retryAfter?: number;

  constructor(status: number, code: string, message: string, fields?: Record<string, string>, retryAfter?: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fields = fields;
    this.retryAfter = retryAfter;
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/v1${path}`, {
      method,
      credentials: 'same-origin',
      headers: body !== undefined
        ? { 'Content-Type': 'application/json', Accept: 'application/json' }
        : { Accept: 'application/json' },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'network_error', 'Could not reach the SubTrack server. Check your connection and try again.');
  }

  if (response.status === 204) return undefined as T;

  let payload: unknown = null;
  const text = await response.text();
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    const rawError = payload && typeof payload === 'object' ? (payload as { error?: unknown }).error : null;
    const err = rawError && typeof rawError === 'object' ? (rawError as Record<string, unknown>) : null;
    const fields = err && err.fields && typeof err.fields === 'object'
      ? (err.fields as Record<string, string>)
      : undefined;
    const retryAfter = Number(response.headers.get('retry-after')) || undefined;
    const code = typeof err?.code === 'string' ? err.code : 'request_failed';
    const message = typeof err?.message === 'string' ? err.message : 'Something went wrong. Please try again.';
    throw new ApiError(response.status, code, message, fields, retryAfter);
  }

  return payload as T;
}

export const api = {
  signup: (input: { name?: string; email: string; password: string }) =>
    request<AuthResponse>('POST', '/auth/signup', input),
  login: (input: { email: string; password: string }) =>
    request<AuthResponse>('POST', '/auth/login', input),
  logout: () => request<void>('POST', '/auth/logout'),
  me: () => request<AuthResponse>('GET', '/auth/me'),
  getEntitlement: () => request<EntitlementResponse>('GET', '/entitlement'),
  getBillingPlans: () => request<BillingPlansResponse>('GET', '/billing/plans'),
  forgotPassword: (email: string) =>
    request<{ message: string }>('POST', '/auth/password/forgot', { email }),
  resetPassword: (token: string, password: string) =>
    request<{ message: string }>('POST', '/auth/password/reset', { token, password }),
  deleteAccount: (password: string) => request<void>('DELETE', '/auth/account', { password }),
  getState: () => request<StateResponse>('GET', '/state'),
  createSubscription: (input: SubscriptionInput) =>
    request<{ subscription: Subscription }>('POST', '/subscriptions', input),
  updateSubscription: (id: string, input: SubscriptionInput) =>
    request<{ subscription: Subscription }>('PUT', `/subscriptions/${encodeURIComponent(id)}`, input),
  deleteSubscription: (id: string) =>
    request<void>('DELETE', `/subscriptions/${encodeURIComponent(id)}`),
  deleteAllSubscriptions: () => request<{ deleted: number }>('DELETE', '/subscriptions'),
  importBackup: (payload: { subscriptions: Subscription[]; settings?: SettingsPatch }) =>
    request<StateResponse>('POST', '/subscriptions/import', payload),
  importLocal: (subscriptions: Subscription[]) =>
    request<LocalImportResponse>('POST', '/subscriptions/import-local', { subscriptions }),
  patchSettings: (patch: SettingsPatch) =>
    request<SettingsResponse>('PATCH', '/settings', patch),
};

export function errorMessage(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (err instanceof ApiError && err.message) return err.message;
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}
