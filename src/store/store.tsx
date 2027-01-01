import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { AppState, Settings, Subscription, SubscriptionInput } from '../lib/types';
import { ApiError, api } from '../lib/api';
import { useAuth } from './auth';
import { FullPageError, FullPageLoader } from '../components/FullPageState';

function toInput(sub: Subscription): SubscriptionInput {
  const { id: _id, createdAt: _createdAt, isSample: _isSample, ...input } = sub;
  return input;
}

interface Store {
  state: AppState;
  addSubscription: (data: SubscriptionInput) => Promise<Subscription>;
  updateSubscription: (sub: Subscription) => Promise<Subscription>;
  deleteSubscription: (id: string) => Promise<void>;
  updateSettings: (patch: Partial<Settings>) => Promise<void>;
  replaceState: (next: AppState) => Promise<void>;
  resetData: () => Promise<void>;
  importLocal: (subscriptions: Subscription[]) => Promise<number>;
  reload: () => void;
}

const StoreContext = createContext<Store | null>(null);

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const { expireSession, setUser } = useAuth();
  const [state, setState] = useState<AppState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoadError(null);
    api.getState()
      .then((next) => {
        if (cancelled) return;
        setState(next);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 401) {
          expireSession();
          return;
        }
        setLoadError(err instanceof ApiError ? err.message : 'Could not load your workspace.');
      });
    return () => {
      cancelled = true;
    };
  }, [reloadKey, expireSession]);

  const theme = state?.settings.theme;
  useEffect(() => {
    if (!theme) return;
    document.documentElement.dataset.theme = theme;
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (meta) {
      meta.content = theme === 'black' ? '#000000' : theme === 'light' ? '#f6f7f9' : '#0f1115';
    }
  }, [theme]);

  const run = useCallback(async <T,>(fn: () => Promise<T>): Promise<T> => {
    try {
      return await fn();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) expireSession();
      throw err;
    }
  }, [expireSession]);

  const reload = useCallback(() => setReloadKey((value) => value + 1), []);

  const addSubscription = useCallback(async (data: SubscriptionInput) => {
    const { subscription } = await run(() => api.createSubscription(data));
    setState((prev) => (prev ? { ...prev, subscriptions: [...prev.subscriptions, subscription] } : prev));
    return subscription;
  }, [run]);

  const updateSubscription = useCallback(async (sub: Subscription) => {
    const { subscription } = await run(() => api.updateSubscription(sub.id, toInput(sub)));
    setState((prev) => (
      prev
        ? { ...prev, subscriptions: prev.subscriptions.map((entry) => (entry.id === subscription.id ? subscription : entry)) }
        : prev
    ));
    return subscription;
  }, [run]);

  const deleteSubscription = useCallback(async (id: string) => {
    await run(() => api.deleteSubscription(id));
    setState((prev) => (prev ? { ...prev, subscriptions: prev.subscriptions.filter((entry) => entry.id !== id) } : prev));
  }, [run]);

  const updateSettings = useCallback(async (patch: Partial<Settings>) => {
    const { email: _email, ...rest } = patch;
    if (Object.keys(rest).length === 0) return;
    const result = await run(() => api.patchSettings(rest));
    setState((prev) => (prev ? { ...prev, settings: result.settings } : prev));
    setUser(result.user);
  }, [run, setUser]);

  const replaceState = useCallback(async (next: AppState) => {
    const settings = {
      name: next.settings.name,
      currency: next.settings.currency,
      theme: next.settings.theme,
      customCategories: next.settings.customCategories,
    };
    const subscriptions = next.subscriptions.filter((sub) => !sub.isSample);
    const result = await run(() => api.importBackup({ subscriptions, settings }));
    setState(result);
    try {
      const me = await api.me();
      setUser(me.user);
    } catch {
      // The imported data is already saved; the user record refreshes on the next load.
    }
  }, [run, setUser]);

  const resetData = useCallback(async () => {
    try {
      await run(async () => {
        await api.deleteAllSubscriptions();
        const result = await api.patchSettings({ name: '', currency: 'USD', theme: 'black', customCategories: [] });
        setState((prev) => (prev ? { subscriptions: [], settings: result.settings } : prev));
        setUser(result.user);
      });
    } catch (err) {
      try {
        setState(await api.getState());
      } catch {
        // Keep the original error; the next reload will resync.
      }
      throw err;
    }
  }, [run, setUser]);

  const importLocal = useCallback(async (subscriptions: Subscription[]) => {
    const result = await run(() => api.importLocal(subscriptions));
    setState((prev) => (prev ? { ...prev, subscriptions: result.subscriptions } : prev));
    return result.imported;
  }, [run]);

  const value = useMemo<Store | null>(() => (
    state
      ? {
        state,
        addSubscription,
        updateSubscription,
        deleteSubscription,
        updateSettings,
        replaceState,
        resetData,
        importLocal,
        reload,
      }
      : null
  ), [state, addSubscription, updateSubscription, deleteSubscription, updateSettings, replaceState, resetData, importLocal, reload]);

  if (!state || !value) {
    if (loadError) {
      return (
        <FullPageError
          title="We couldn't load your workspace"
          message={loadError}
          onRetry={reload}
        />
      );
    }
    return <FullPageLoader label="Loading your workspace…" />;
  }

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore(): Store {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used within StoreProvider');
  return ctx;
}
