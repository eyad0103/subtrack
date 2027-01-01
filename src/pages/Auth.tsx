import { useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Icon, LogoMark } from '../components/Icons';
import { ApiError, api, errorMessage } from '../lib/api';
import { useAuth } from '../store/auth';
import { readLegacyClaimable } from '../store/legacy';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function AuthShell({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <div className="auth-page">
      <div className="auth-main">
        <div className="auth-column">
          <div className="auth-brand">
            <span className="brand-mark"><LogoMark /></span>
            <span className="brand-name">SubTrack</span>
          </div>
          <main className="auth-card surface">
            <h1 className="auth-title">{title}</h1>
            <p className="auth-subtitle">{subtitle}</p>
            {children}
          </main>
          <nav className="auth-footer-links" aria-label="Legal">
            <Link to="/terms">Terms of use</Link>
            <span aria-hidden="true">·</span>
            <Link to="/privacy">Privacy policy</Link>
          </nav>
        </div>
      </div>
      <aside className="auth-aside">
        <div className="auth-aside-inner">
          <span className="auth-aside-eyebrow">Subscriptions, simplified</span>
          <p className="auth-aside-title">Every recurring charge, in one calm place.</p>
          <ul className="auth-aside-list">
            <li><Icon.Calendar width={18} height={18} /><span>See what’s due next and never miss a renewal.</span></li>
            <li><Icon.Analytics width={18} height={18} /><span>Understand monthly and yearly spend by category.</span></li>
            <li><Icon.Subs width={18} height={18} /><span>Upload a custom icon and sync across your devices.</span></li>
          </ul>
          <p className="auth-aside-note">Free plan includes up to 5 subscriptions. No card required.</p>
        </div>
      </aside>
    </div>
  );
}

function LegacyHint() {
  const [count] = useState(() => readLegacyClaimable().length);
  if (count === 0) return null;
  return (
    <div className="notice notice-info auth-notice" role="note">
      You have {count} subscription{count === 1 ? '' : 's'} saved on this device from before accounts. Sign in or create an account to import {count === 1 ? 'it' : 'them'} — nothing is synced automatically.
    </div>
  );
}

function FormError({ message }: { message: string }) {
  if (!message) return null;
  return <div className="form-error" role="alert">{message}</div>;
}

function PasswordField({
  id, label, value, onChange, autoComplete, error, hint, labelAction,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: string;
  error?: string;
  hint?: string;
  labelAction?: React.ReactNode;
}) {
  const [visible, setVisible] = useState(false);
  const describedBy = [error ? `${id}-error` : null, hint && !error ? `${id}-hint` : null].filter(Boolean).join(' ') || undefined;
  return (
    <div className="field">
      <div className="field-label-row">
        <label className="field-label" htmlFor={id}>{label}</label>
        {labelAction}
      </div>
      <div className="password-wrap">
        <input
          id={id}
          name={id}
          className={`input has-toggle ${error ? 'has-error' : ''}`}
          type={visible ? 'text' : 'password'}
          autoComplete={autoComplete}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          required
        />
        <button
          type="button"
          className="password-toggle"
          aria-label={visible ? 'Hide password' : 'Show password'}
          aria-pressed={visible}
          onClick={() => setVisible((v) => !v)}
        >
          {visible ? 'Hide' : 'Show'}
        </button>
      </div>
      {hint && !error && <div className="field-hint" id={`${id}-hint`}>{hint}</div>}
      {error && <div className="field-error" id={`${id}-error`} role="alert">{error}</div>}
    </div>
  );
}

function EmailField({
  id, value, onChange, error, autoComplete = 'email',
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  autoComplete?: string;
}) {
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>Email address</label>
      <input
        id={id}
        name="email"
        className={`input ${error ? 'has-error' : ''}`}
        type="email"
        inputMode="email"
        autoComplete={autoComplete}
        autoCapitalize="none"
        spellCheck={false}
        placeholder="you@example.com"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        required
      />
      {error && <div className="field-error" id={`${id}-error`} role="alert">{error}</div>}
    </div>
  );
}

function safeRedirect(value: unknown): string {
  return typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') ? value : '/';
}

export function LoginPage() {
  const { login } = useAuth();
  const nav = useNavigate();
  const location = useLocation();
  const state = location.state as { from?: string; message?: string } | null;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const clearError = (field: string) => {
    setErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submitting) return;
    const nextErrors: Record<string, string> = {};
    if (!email.trim()) nextErrors.email = 'Email is required.';
    else if (!EMAIL_PATTERN.test(email.trim())) nextErrors.email = 'Enter a valid email address.';
    if (!password) nextErrors.password = 'Password is required.';
    setErrors(nextErrors);
    setFormError('');
    if (Object.keys(nextErrors).length > 0) return;

    setSubmitting(true);
    try {
      await login({ email: email.trim(), password });
      nav(safeRedirect(state?.from), { replace: true });
    } catch (err) {
      const fields = err instanceof ApiError && err.fields ? err.fields : null;
      if (fields && Object.keys(fields).length > 0) setErrors(fields);
      else setFormError(errorMessage(err, 'Could not sign in. Please try again.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell title="Welcome back" subtitle="Sign in to see your subscriptions and spending.">
      {state?.message && <div className="notice notice-info auth-notice" role="status">{state.message}</div>}
      <LegacyHint />
      <form className="auth-form" onSubmit={submit} noValidate>
        <FormError message={formError} />
        <EmailField
          id="login-email"
          value={email}
          onChange={(value) => { setEmail(value); clearError('email'); }}
          error={errors.email}
        />
        <PasswordField
          id="login-password"
          label="Password"
          value={password}
          onChange={(value) => { setPassword(value); clearError('password'); }}
          autoComplete="current-password"
          error={errors.password}
          labelAction={<Link className="field-link" to="/forgot-password">Forgot password?</Link>}
        />
        <button className="btn btn-primary btn-block" type="submit" disabled={submitting}>
          {submitting ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
      <p className="auth-switch">New to SubTrack? <Link to="/signup" state={state?.from ? { from: state.from } : undefined}>Create an account</Link></p>
    </AuthShell>
  );
}

export function SignupPage() {
  const { signup } = useAuth();
  const nav = useNavigate();
  const location = useLocation();
  const state = location.state as { from?: string } | null;
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const clearError = (field: string) => {
    setErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submitting) return;
    const nextErrors: Record<string, string> = {};
    if (name.trim().length > 80) nextErrors.name = 'Name must be 80 characters or fewer.';
    if (!email.trim()) nextErrors.email = 'Email is required.';
    else if (!EMAIL_PATTERN.test(email.trim())) nextErrors.email = 'Enter a valid email address.';
    if (password.length < 8) nextErrors.password = 'Password must be at least 8 characters.';
    else if (password.length > 200) nextErrors.password = 'Password must be 200 characters or fewer.';
    setErrors(nextErrors);
    setFormError('');
    if (Object.keys(nextErrors).length > 0) return;

    setSubmitting(true);
    try {
      await signup({ name: name.trim(), email: email.trim(), password });
      nav(safeRedirect(state?.from), { replace: true });
    } catch (err) {
      const fields = err instanceof ApiError && err.fields ? err.fields : null;
      if (fields && Object.keys(fields).length > 0) setErrors(fields);
      else setFormError(errorMessage(err, 'Could not create your account. Please try again.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell title="Create your account" subtitle="Keep your subscriptions in sync across your devices.">
      <LegacyHint />
      <form className="auth-form" onSubmit={submit} noValidate>
        <FormError message={formError} />
        <div className="field">
          <label className="field-label" htmlFor="signup-name">Name (optional)</label>
          <input
            id="signup-name"
            name="name"
            className={`input ${errors.name ? 'has-error' : ''}`}
            type="text"
            autoComplete="name"
            placeholder="Your name"
            maxLength={80}
            value={name}
            onChange={(e) => { setName(e.target.value); clearError('name'); }}
            aria-invalid={errors.name ? true : undefined}
            aria-describedby={errors.name ? 'signup-name-error' : undefined}
          />
          {errors.name && <div className="field-error" id="signup-name-error" role="alert">{errors.name}</div>}
        </div>
        <EmailField
          id="signup-email"
          value={email}
          onChange={(value) => { setEmail(value); clearError('email'); }}
          error={errors.email}
          autoComplete="email"
        />
        <PasswordField
          id="signup-password"
          label="Password"
          value={password}
          onChange={(value) => { setPassword(value); clearError('password'); }}
          autoComplete="new-password"
          error={errors.password}
          hint="At least 8 characters."
        />
        <button className="btn btn-primary btn-block" type="submit" disabled={submitting}>
          {submitting ? 'Creating account…' : 'Create account'}
        </button>
        <p className="auth-fineprint">Free plan includes up to 5 subscriptions, spending insights, and JSON or CSV export.</p>
      </form>
      <p className="auth-switch">Already have an account? <Link to="/login" state={state?.from ? { from: state.from } : undefined}>Sign in</Link></p>
    </AuthShell>
  );
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [sentMessage, setSentMessage] = useState('');

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submitting) return;
    if (!EMAIL_PATTERN.test(email.trim())) {
      setError('Enter a valid email address.');
      setFormError('');
      return;
    }
    setError('');
    setFormError('');
    setSubmitting(true);
    try {
      const result = await api.forgotPassword(email.trim());
      setSentMessage(result.message);
    } catch (err) {
      setFormError(errorMessage(err, 'Could not send the reset request. Please try again.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell title="Forgot your password?" subtitle="Enter your account email and we’ll send a reset link if it matches an account.">
      {sentMessage ? (
        <div className="auth-success" role="status">
          <div className="notice notice-info">{sentMessage}</div>
          <p className="auth-fineprint">The link expires after 30 minutes and can be used once. If you don’t see the email, check your spam folder or try again in a few minutes.</p>
          <Link className="btn btn-secondary btn-block" to="/login">Back to sign in</Link>
        </div>
      ) : (
        <form className="auth-form" onSubmit={submit} noValidate>
          <FormError message={formError} />
          <div className="field">
            <label className="field-label" htmlFor="forgot-email">Email address</label>
            <input
              id="forgot-email"
              name="email"
              className={`input ${error ? 'has-error' : ''}`}
              type="email"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="you@example.com"
              value={email}
              onChange={(e) => { setEmail(e.target.value); setError(''); }}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? 'forgot-email-error' : undefined}
              required
            />
            {error && <div className="field-error" id="forgot-email-error" role="alert">{error}</div>}
          </div>
          <button className="btn btn-primary btn-block" type="submit" disabled={submitting}>
            {submitting ? 'Sending…' : 'Send reset link'}
          </button>
        </form>
      )}
      <p className="auth-switch">Remembered your password? <Link to="/login">Back to sign in</Link></p>
    </AuthShell>
  );
}

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);

  const clearError = (field: string) => {
    setErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submitting) return;
    const nextErrors: Record<string, string> = {};
    if (password.length < 8) nextErrors.password = 'Password must be at least 8 characters.';
    else if (password.length > 200) nextErrors.password = 'Password must be 200 characters or fewer.';
    if (confirm !== password) nextErrors.confirm = 'Passwords do not match.';
    setErrors(nextErrors);
    setFormError('');
    if (Object.keys(nextErrors).length > 0) return;

    setSubmitting(true);
    try {
      await api.resetPassword(token, password);
      setDone(true);
    } catch (err) {
      const fields = err instanceof ApiError && err.fields ? err.fields : null;
      if (fields && Object.keys(fields).length > 0) setErrors(fields);
      else setFormError(errorMessage(err, 'Could not reset your password. Please try again.'));
    } finally {
      setSubmitting(false);
    }
  };

  if (!token) {
    return (
      <AuthShell title="Reset link missing" subtitle="This page needs a valid password reset link.">
        <div className="auth-success">
          <div className="notice notice-warn">No reset token was found in this link. Request a new reset email to continue.</div>
          <Link className="btn btn-primary btn-block" to="/forgot-password">Request a new link</Link>
        </div>
        <p className="auth-switch"><Link to="/login">Back to sign in</Link></p>
      </AuthShell>
    );
  }

  if (done) {
    return (
      <AuthShell title="Password updated" subtitle="Your password has been changed and existing sessions were signed out.">
        <div className="auth-success" role="status">
          <div className="notice notice-info">You can now sign in with your new password.</div>
          <Link className="btn btn-primary btn-block" to="/login" state={{ message: 'Your password was updated. Sign in with your new password.' }}>Sign in</Link>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Choose a new password" subtitle="Pick a password you haven’t used before. Resetting signs out other sessions.">
      <form className="auth-form" onSubmit={submit} noValidate>
        <FormError message={formError} />
        <PasswordField
          id="reset-password"
          label="New password"
          value={password}
          onChange={(value) => { setPassword(value); clearError('password'); }}
          autoComplete="new-password"
          error={errors.password}
          hint="At least 8 characters."
        />
        <PasswordField
          id="reset-confirm"
          label="Confirm new password"
          value={confirm}
          onChange={(value) => { setConfirm(value); clearError('confirm'); }}
          autoComplete="new-password"
          error={errors.confirm}
        />
        <button className="btn btn-primary btn-block" type="submit" disabled={submitting}>
          {submitting ? 'Updating password…' : 'Update password'}
        </button>
      </form>
      <p className="auth-switch"><Link to="/login">Back to sign in</Link></p>
    </AuthShell>
  );
}
