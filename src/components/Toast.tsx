import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { enqueueToast, toastDurationMs, type ToastItem, type ToastTone } from '../lib/toastPolicy';

interface ToastCtx { push: (message: string, tone?: ToastTone) => void; }

const Ctx = createContext<ToastCtx | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const [focused, setFocused] = useState(false);
  const viewportRef = useRef<HTMLDivElement>(null);
  const current = items[0];

  const push = useCallback((message: string, tone: ToastTone = 'success') => {
    const id = Math.random().toString(36).slice(2);
    setItems((prev) => enqueueToast(prev, { id, message, tone }));
  }, []);

  useEffect(() => {
    if (!current || focused) return;
    const timer = window.setTimeout(() => {
      setItems((prev) => (prev[0]?.id === current.id ? prev.slice(1) : prev));
    }, toastDurationMs(current.message, current.tone));
    return () => window.clearTimeout(timer);
  }, [current, focused]);

  const value = useMemo(() => ({ push }), [push]);

  return (
    <Ctx.Provider value={value}>
      {children}
      <div
        ref={viewportRef}
        className="toast-viewport"
        aria-label="Notifications"
        onFocus={() => setFocused(true)}
        onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setFocused(false); }}
      >
        {current && (
          <div
            key={current.id}
            className={`toast toast-${current.tone}`}
            role={current.tone === 'error' ? 'alert' : 'status'}
            aria-atomic="true"
          >
            <span className="toast-dot" aria-hidden="true" />
            <span className="toast-msg">{current.message}</span>
            <button className="toast-close" type="button" aria-label="Dismiss" onClick={() => setItems((p) => p.filter((x) => x.id !== current.id))}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M6 6l12 12M18 6 6 18"/></svg>
            </button>
          </div>
        )}
      </div>
    </Ctx.Provider>
  );
}

export function useToast() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useToast must be used within ToastProvider');
  return ctx;
}
