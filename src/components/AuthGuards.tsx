import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../store/auth';
import { FullPageError, FullPageLoader } from './FullPageState';

export function GuestOnly({ children }: { children: React.ReactNode }) {
  const { status } = useAuth();
  const location = useLocation();
  if (status === 'loading') return <FullPageLoader label="Checking your session…" />;
  if (status === 'authenticated') {
    const from = (location.state as { from?: string } | null)?.from;
    const target = from && from.startsWith('/') && !from.startsWith('//') ? from : '/';
    return <Navigate to={target} replace />;
  }
  return <>{children}</>;
}

export function RequireAuth({ children }: { children: React.ReactNode }) {
  const { status, error, retry } = useAuth();
  const location = useLocation();
  if (status === 'loading') return <FullPageLoader label="Checking your session…" />;
  if (status === 'error') {
    return (
      <FullPageError
        title="We couldn't check your session"
        message={error ?? 'The server did not respond. Check your connection and try again.'}
        onRetry={retry}
      />
    );
  }
  if (status === 'guest') {
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search + location.hash }} />;
  }
  return <>{children}</>;
}
