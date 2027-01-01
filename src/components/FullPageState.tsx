import { LogoMark } from './Icons';

function ScreenCenter({ children }: { children: React.ReactNode }) {
  return (
    <div className="screen-center">
      <div className="screen-brand">
        <LogoMark />
        <span>SubTrack</span>
      </div>
      {children}
    </div>
  );
}

export function FullPageLoader({ label }: { label: string }) {
  return (
    <ScreenCenter>
      <div className="surface screen-card" role="status" aria-live="polite">
        <div className="spinner" aria-hidden="true" />
        <p className="screen-title">{label}</p>
      </div>
    </ScreenCenter>
  );
}

export function FullPageError({ title, message, onRetry }: { title: string; message: string; onRetry?: () => void }) {
  return (
    <ScreenCenter>
      <div className="surface screen-card" role="alert">
        <p className="screen-title">{title}</p>
        <p className="screen-message">{message}</p>
        {onRetry && (
          <button className="btn btn-primary" type="button" onClick={onRetry}>
            Try again
          </button>
        )}
      </div>
    </ScreenCenter>
  );
}
