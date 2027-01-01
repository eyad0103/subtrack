import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { ApiError, api, type ApiUser } from '../lib/api';
import type { Entitlement } from '../lib/types';

export type AuthStatus = 'loading' | 'authenticated' | 'guest' | 'error';

interface AuthContextValue {
  user: ApiUser | null;
  entitlement: Entitlement | null;
  status: AuthStatus;
  error: string | null;
  login: (input: { email: string; password: string }) => Promise<void>;
  signup: (input: { name?: string; email: string; password: string }) => Promise<void>;
  logout: () => Promise<void>;
  deleteAccount: (password: string) => Promise<void>;
  refreshUser: () => Promise<void>;
  refreshEntitlement: () => Promise<Entitlement>;
  retry: () => void;
  expireSession: () => void;
  setUser: (user: ApiUser) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<ApiUser | null>(null);
  const [entitlement, setEntitlement] = useState<Entitlement | null>(null);
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    setError(null);
    api.me()
      .then((result) => {
        if (cancelled) return;
        setUser(result.user);
        setEntitlement(result.entitlement);
        setStatus('authenticated');
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setUser(null);
        setEntitlement(null);
        if (err instanceof ApiError && err.status === 401) {
          setStatus('guest');
          return;
        }
        setStatus('error');
        setError(err instanceof ApiError ? err.message : 'Could not verify your session.');
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const login = useCallback(async (input: { email: string; password: string }) => {
    const result = await api.login(input);
    setUser(result.user);
    setEntitlement(result.entitlement);
    setStatus('authenticated');
    setError(null);
  }, []);

  const signup = useCallback(async (input: { name?: string; email: string; password: string }) => {
    const result = await api.signup(input);
    setUser(result.user);
    setEntitlement(result.entitlement);
    setStatus('authenticated');
    setError(null);
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.logout();
      setUser(null);
      setEntitlement(null);
      setStatus('guest');
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setUser(null);
        setEntitlement(null);
        setStatus('guest');
        return;
      }
      throw err;
    }
  }, []);

  const deleteAccount = useCallback(async (password: string) => {
    await api.deleteAccount(password);
    setUser(null);
    setEntitlement(null);
    setStatus('guest');
  }, []);

  const refreshUser = useCallback(async () => {
    const result = await api.me();
    setUser(result.user);
    setEntitlement(result.entitlement);
    setStatus('authenticated');
  }, []);

  const refreshEntitlement = useCallback(async () => {
    try {
      const result = await api.getEntitlement();
      setEntitlement(result.entitlement);
      return result.entitlement;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setUser(null);
        setEntitlement(null);
        setStatus('guest');
      }
      throw err;
    }
  }, []);

  const retry = useCallback(() => setAttempt((value) => value + 1), []);

  const expireSession = useCallback(() => {
    setUser(null);
    setEntitlement(null);
    setStatus('guest');
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      entitlement,
      status,
      error,
      login,
      signup,
      logout,
      deleteAccount,
      refreshUser,
      refreshEntitlement,
      retry,
      expireSession,
      setUser,
    }),
    [user, entitlement, status, error, login, signup, logout, deleteAccount, refreshUser, refreshEntitlement, retry, expireSession],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
