import type { Subscription } from '../lib/types';
import { loadState, STORAGE_KEY } from './seed';

export const LEGACY_BACKUP_KEY = 'subtrack_v1_imported_backup';

export function claimDismissKey(userId: string): string {
  return `subtrack_claim_dismissed_${userId}`;
}

export function readLegacyClaimable(): Subscription[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    if (localStorage.getItem(STORAGE_KEY) === null) return [];
    const legacy = loadState();
    return legacy.subscriptions.filter((sub) => !sub.isSample);
  } catch {
    return [];
  }
}

export function archiveLegacyData(): void {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null) return;
    const backupKey = localStorage.getItem(LEGACY_BACKUP_KEY) !== null
      ? `${LEGACY_BACKUP_KEY}_${Date.now()}`
      : LEGACY_BACKUP_KEY;
    localStorage.setItem(backupKey, raw);
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Local storage can be unavailable (private mode); the account data is already saved on the server.
  }
}
