import type { BillingCycle, SubStatus } from '../src/lib/types.ts';
import { CURRENCIES, FREE_LIMIT } from '../src/lib/types.ts';

export { FREE_LIMIT };

export const ICON_MAX_DECODED_BYTES = 512 * 1024;
export const ICON_MAX_DIMENSION = 1024;
const ICON_DATA_URL_MAX_CHARS = 720_000;
const CYCLE_VALUES: BillingCycle[] = ['weekly', 'monthly', 'quarterly', 'semiannual', 'yearly'];
const STATUS_VALUES: SubStatus[] = ['active', 'paused', 'cancelled'];
const THEME_VALUES = ['dark', 'light', 'black'] as const;
const FALLBACK_COLOR = '#7AE2C6';
const MAX_PRICE = 1_000_000;
const CARD_NUMBER_PATTERN = /\d(?:[\s-]?\d){11,}/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export type FieldErrors = Record<string, string>;

export type ValidationResult<T> = { ok: true; value: T } | { ok: false; fields: FieldErrors };

export interface ValidSubscription {
  name: string;
  price: number;
  currency: string;
  cycle: BillingCycle;
  nextPayment: string;
  startDate?: string;
  category: string;
  website?: string;
  icon?: string;
  paymentMethod?: string;
  notes?: string;
  status: SubStatus;
  color: string;
  createdAt: string;
}

export interface SettingsPatch {
  name?: string;
  currency?: string;
  theme?: 'dark' | 'light' | 'black';
  customCategories?: string[];
}

export interface SignupInput {
  email: string;
  password: string;
  name: string;
}

export interface LoginInput {
  email: string;
  password: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

export function isValidISODate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
}

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function isValidEmail(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 254 && EMAIL_PATTERN.test(value.trim());
}

function isCurrency(value: unknown): value is string {
  return typeof value === 'string' && (CURRENCIES as readonly string[]).includes(value);
}

function detectImageMime(bytes: Uint8Array): 'image/png' | 'image/jpeg' | 'image/webp' | null {
  if (bytes.length >= 8
    && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
    && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) {
    return 'image/png';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (bytes.length >= 12
    && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
    && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) {
    return 'image/webp';
  }
  return null;
}

function readDimensions(bytes: Uint8Array, mime: 'image/png' | 'image/jpeg' | 'image/webp'): { width: number; height: number } | null {
  try {
    if (mime === 'image/png') {
      if (bytes.length < 24) return null;
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const width = view.getUint32(16, false);
      const height = view.getUint32(20, false);
      return { width, height };
    }
    if (mime === 'image/webp') {
      if (bytes.length < 30) return null;
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const fourcc = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
      if (fourcc === 'VP8X') {
        const width = 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16));
        const height = 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16));
        return { width, height };
      }
      if (fourcc === 'VP8 ') {
        if (bytes.length < 30) return null;
        if (bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) return null;
        const width = view.getUint16(26, true) & 0x3fff;
        const height = view.getUint16(28, true) & 0x3fff;
        return { width, height };
      }
      if (fourcc === 'VP8L') {
        if (bytes.length < 25 || bytes[20] !== 0x2f) return null;
        const bits = view.getUint32(21, true);
        const width = (bits & 0x3fff) + 1;
        const height = ((bits >> 14) & 0x3fff) + 1;
        return { width, height };
      }
      return null;
    }
    // JPEG: walk segments until a Start Of Frame marker.
    if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
    let offset = 2;
    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 0xff) {
        offset += 1;
        continue;
      }
      let marker = bytes[offset + 1];
      while (marker === 0xff && offset + 2 < bytes.length) {
        offset += 1;
        marker = bytes[offset + 1];
      }
      offset += 2;
      if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (offset + 1 >= bytes.length) return null;
      const length = (bytes[offset] << 8) | bytes[offset + 1];
      if (length < 2) return null;
      const isSof = (marker >= 0xc0 && marker <= 0xc3)
        || (marker >= 0xc5 && marker <= 0xc7)
        || (marker >= 0xc9 && marker <= 0xcb)
        || (marker >= 0xcd && marker <= 0xcf);
      if (isSof) {
        if (offset + 7 >= bytes.length) return null;
        const height = (bytes[offset + 3] << 8) | bytes[offset + 4];
        const width = (bytes[offset + 5] << 8) | bytes[offset + 6];
        return { width, height };
      }
      offset += length;
    }
    return null;
  } catch {
    return null;
  }
}

export function validateIconDataUrl(value: unknown): string | null {
  if (typeof value !== 'string') return 'Icon must be an image.';
  if (value.length > ICON_DATA_URL_MAX_CHARS) return 'Icon is too large. Upload an image under 512 KB.';
  const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match) return 'Icon must be a PNG, JPEG, or WebP image.';
  const payload = match[2];
  if (payload.length === 0 || payload.length % 4 !== 0) return 'Icon image data is invalid.';
  const declared = `image/${match[1]}`;
  let bytes: Buffer;
  try {
    bytes = Buffer.from(payload, 'base64');
  } catch {
    return 'Icon image data is invalid.';
  }
  if (bytes.length === 0) return 'Icon image data is invalid.';
  if (bytes.length > ICON_MAX_DECODED_BYTES) return 'Icon is too large. Upload an image under 512 KB.';
  const detected = detectImageMime(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  if (!detected) return 'Icon file is not a valid PNG, JPEG, or WebP image.';
  if (detected !== declared) return 'Icon file type does not match its declared image type.';
  const dims = readDimensions(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength), detected);
  if (!dims || dims.width < 1 || dims.height < 1) return 'Icon image could not be read.';
  if (dims.width > ICON_MAX_DIMENSION || dims.height > ICON_MAX_DIMENSION) {
    return `Icon is too large. Maximum image dimensions are ${ICON_MAX_DIMENSION}x${ICON_MAX_DIMENSION}.`;
  }
  return null;
}

function cleanWebsite(value: unknown): { value?: string; error?: string } {
  if (value === undefined || value === null || value === '') return {};
  if (typeof value !== 'string') return { error: 'Enter a valid website address.' };
  const trimmed = value.trim();
  if (!trimmed) return {};
  if (trimmed.length > 2048) return { error: 'Website address is too long.' };
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    return { error: 'Enter a valid website address (for example, netflix.com).' };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { error: 'Website must start with http:// or https://.' };
  }
  if (!url.hostname.includes('.')) {
    return { error: 'Enter a valid website address (for example, netflix.com).' };
  }
  if (url.username || url.password) {
    return { error: 'Website address must not include a username or password.' };
  }
  const normalized = url.toString();
  if (normalized.length > 2048) return { error: 'Website address is too long.' };
  return { value: normalized };
}

export interface SubscriptionValidationOptions {
  fallbackCurrency: string;
  createdAt?: string;
}

export function validateSubscriptionInput(raw: unknown, options: SubscriptionValidationOptions): ValidationResult<ValidSubscription> {
  const fields: FieldErrors = {};
  if (!isRecord(raw)) {
    return { ok: false, fields: { _: 'Request body must be a JSON object.' } };
  }

  let name = '';
  if (typeof raw.name !== 'string' || !raw.name.trim()) {
    fields.name = 'Name is required.';
  } else {
    name = raw.name.trim();
    if (name.length > 100) fields.name = 'Name must be 100 characters or fewer.';
  }

  let price = 0;
  if (typeof raw.price !== 'number' || !Number.isFinite(raw.price)) {
    fields.price = 'Price must be a number.';
  } else if (raw.price <= 0) {
    fields.price = 'Price must be greater than 0.';
  } else if (raw.price > MAX_PRICE) {
    fields.price = `Price must be ${MAX_PRICE.toLocaleString('en-US')} or less.`;
  } else {
    price = Math.round(raw.price * 100) / 100;
    if (price <= 0) fields.price = 'Price must be at least 0.01.';
  }

  let cycle: BillingCycle | null = null;
  if (typeof raw.cycle !== 'string' || !CYCLE_VALUES.includes(raw.cycle as BillingCycle)) {
    fields.cycle = 'Choose a valid billing cycle.';
  } else {
    cycle = raw.cycle as BillingCycle;
  }

  let nextPayment = '';
  if (!isValidISODate(raw.nextPayment)) {
    fields.nextPayment = 'Next payment must be a valid date (YYYY-MM-DD).';
  } else {
    nextPayment = raw.nextPayment;
  }

  let startDate: string | undefined;
  if (raw.startDate !== undefined && raw.startDate !== null && raw.startDate !== '') {
    if (!isValidISODate(raw.startDate)) {
      fields.startDate = 'Start date must be a valid date (YYYY-MM-DD).';
    } else {
      startDate = raw.startDate;
    }
  }

  let currency: string;
  if (raw.currency === undefined || raw.currency === null || raw.currency === '') {
    currency = isCurrency(options.fallbackCurrency) ? options.fallbackCurrency : 'USD';
  } else if (!isCurrency(raw.currency)) {
    fields.currency = 'Choose a supported currency.';
    currency = 'USD';
  } else {
    currency = raw.currency;
  }

  let category = 'Other';
  if (raw.category !== undefined && raw.category !== null && raw.category !== '') {
    if (typeof raw.category !== 'string' || !raw.category.trim()) {
      fields.category = 'Category must be text.';
    } else {
      category = raw.category.trim();
      if (category.length > 40) fields.category = 'Category must be 40 characters or fewer.';
    }
  }

  let website: string | undefined;
  if (raw.website !== undefined && raw.website !== null) {
    const result = cleanWebsite(raw.website);
    if (result.error) fields.website = result.error;
    else website = result.value;
  }

  let icon: string | undefined;
  if (raw.icon !== undefined && raw.icon !== null && raw.icon !== '') {
    const iconError = validateIconDataUrl(raw.icon);
    if (iconError) fields.icon = iconError;
    else icon = raw.icon as string;
  }

  let paymentMethod: string | undefined;
  if (raw.paymentMethod !== undefined && raw.paymentMethod !== null) {
    if (typeof raw.paymentMethod !== 'string') {
      fields.paymentMethod = 'Payment method label must be text.';
    } else {
      const trimmed = raw.paymentMethod.trim();
      if (trimmed) {
        if (trimmed.length > 60) {
          fields.paymentMethod = 'Payment method label must be 60 characters or fewer.';
        } else if (CARD_NUMBER_PATTERN.test(trimmed)) {
          fields.paymentMethod = 'Do not enter full card numbers. Use a label like "Visa ending in 1234".';
        } else {
          paymentMethod = trimmed;
        }
      }
    }
  }

  let notes: string | undefined;
  if (raw.notes !== undefined && raw.notes !== null) {
    if (typeof raw.notes !== 'string') {
      fields.notes = 'Notes must be text.';
    } else {
      const trimmed = raw.notes.trim();
      if (trimmed.length > 1000) fields.notes = 'Notes must be 1,000 characters or fewer.';
      else if (trimmed) notes = trimmed;
    }
  }

  let status: SubStatus = 'active';
  if (raw.status !== undefined && raw.status !== null && raw.status !== '') {
    if (typeof raw.status !== 'string' || !STATUS_VALUES.includes(raw.status as SubStatus)) {
      fields.status = 'Choose a valid status.';
    } else {
      status = raw.status as SubStatus;
    }
  }

  let color = FALLBACK_COLOR;
  if (raw.color !== undefined && raw.color !== null && raw.color !== '') {
    if (typeof raw.color !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(raw.color)) {
      fields.color = 'Color must be a hex value like #7AE2C6.';
    } else {
      color = raw.color;
    }
  }

  if (Object.keys(fields).length > 0 || !cycle) {
    return { ok: false, fields };
  }

  return {
    ok: true,
    value: {
      name,
      price,
      currency,
      cycle,
      nextPayment,
      ...(startDate !== undefined ? { startDate } : {}),
      category,
      ...(website !== undefined ? { website } : {}),
      ...(icon !== undefined ? { icon } : {}),
      ...(paymentMethod !== undefined ? { paymentMethod } : {}),
      ...(notes !== undefined ? { notes } : {}),
      status,
      color,
      createdAt: options.createdAt ?? todayISO(),
    },
  };
}

export function validateSettingsPatch(raw: unknown): ValidationResult<SettingsPatch> {
  const fields: FieldErrors = {};
  if (!isRecord(raw)) {
    return { ok: false, fields: { _: 'Request body must be a JSON object.' } };
  }
  const allowed = new Set(['name', 'currency', 'theme', 'customCategories', 'email']);
  for (const key of Object.keys(raw)) {
    if (!allowed.has(key)) fields[key] = 'Unsupported setting.';
  }
  if ('email' in raw) {
    fields.email = 'Email address cannot be changed here.';
  }
  const patch: SettingsPatch = {};
  if ('name' in raw) {
    if (typeof raw.name !== 'string') {
      fields.name = 'Name must be text.';
    } else {
      const trimmed = raw.name.trim();
      if (trimmed.length > 80) fields.name = 'Name must be 80 characters or fewer.';
      else patch.name = trimmed;
    }
  }
  if ('currency' in raw) {
    if (!isCurrency(raw.currency)) fields.currency = 'Choose a supported currency.';
    else patch.currency = raw.currency;
  }
  if ('theme' in raw) {
    if (typeof raw.theme !== 'string' || !(THEME_VALUES as readonly string[]).includes(raw.theme)) {
      fields.theme = 'Choose dark, light, or pure black.';
    } else {
      patch.theme = raw.theme as 'dark' | 'light' | 'black';
    }
  }
  if ('customCategories' in raw) {
    if (!Array.isArray(raw.customCategories)) {
      fields.customCategories = 'Custom categories must be a list.';
    } else if (raw.customCategories.length > 200) {
      fields.customCategories = 'Too many custom categories.';
    } else {
      const cleaned: string[] = [];
      const seen = new Set<string>();
      let error: string | null = null;
      for (const entry of raw.customCategories) {
        if (typeof entry !== 'string') {
          error = 'Custom categories must be text.';
          break;
        }
        const trimmed = entry.trim();
        if (!trimmed) continue;
        if (trimmed.length > 40) {
          error = 'Each custom category must be 40 characters or fewer.';
          break;
        }
        const key = trimmed.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        cleaned.push(trimmed);
      }
      if (error) fields.customCategories = error;
      else if (cleaned.length > 30) fields.customCategories = 'You can save up to 30 custom categories.';
      else patch.customCategories = cleaned;
    }
  }
  if (Object.keys(fields).length > 0) return { ok: false, fields };
  if (Object.keys(patch).length === 0) {
    return { ok: false, fields: { _: 'Provide at least one setting to update.' } };
  }
  return { ok: true, value: patch };
}

export function validateSignup(raw: unknown): ValidationResult<SignupInput> {
  const fields: FieldErrors = {};
  if (!isRecord(raw)) return { ok: false, fields: { _: 'Request body must be a JSON object.' } };
  if (!isValidEmail(raw.email)) fields.email = 'Enter a valid email address.';
  if (typeof raw.password !== 'string' || raw.password.length < 8) {
    fields.password = 'Password must be at least 8 characters.';
  } else if (raw.password.length > 200) {
    fields.password = 'Password must be 200 characters or fewer.';
  }
  let name = '';
  if (raw.name !== undefined && raw.name !== null) {
    if (typeof raw.name !== 'string') {
      fields.name = 'Name must be text.';
    } else {
      name = raw.name.trim();
      if (name.length > 80) fields.name = 'Name must be 80 characters or fewer.';
    }
  }
  if (Object.keys(fields).length > 0) return { ok: false, fields };
  return { ok: true, value: { email: normalizeEmail(raw.email as string), password: raw.password as string, name } };
}

export function validateLogin(raw: unknown): ValidationResult<LoginInput> {
  const fields: FieldErrors = {};
  if (!isRecord(raw)) return { ok: false, fields: { _: 'Request body must be a JSON object.' } };
  if (typeof raw.email !== 'string' || !raw.email.trim()) fields.email = 'Email is required.';
  if (typeof raw.password !== 'string' || raw.password.length === 0) fields.password = 'Password is required.';
  if (Object.keys(fields).length > 0) return { ok: false, fields };
  return {
    ok: true,
    value: { email: normalizeEmail(raw.email as string), password: raw.password as string },
  };
}
