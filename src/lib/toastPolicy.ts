export type ToastTone = 'success' | 'error' | 'info';

export interface ToastItem {
  id: string;
  message: string;
  tone: ToastTone;
}

export function toastDurationMs(message: string, tone: ToastTone): number {
  const base = tone === 'error' ? 6000 : 3200;
  const perChar = tone === 'error' ? 60 : 40;
  const extraCap = tone === 'error' ? 4000 : 3000;
  return base + Math.min(extraCap, Math.max(0, message.length - 60) * perChar);
}

export function enqueueToast(queue: ToastItem[], incoming: ToastItem): ToastItem[] {
  if (incoming.tone !== 'error') return [...queue, incoming];
  const firstNonError = queue.findIndex((t) => t.tone !== 'error');
  if (firstNonError === -1) return [...queue, incoming];
  return [...queue.slice(0, firstNonError), incoming, ...queue.slice(firstNonError)];
}
