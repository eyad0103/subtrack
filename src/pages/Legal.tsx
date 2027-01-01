import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { LogoMark } from '../components/Icons';
import { useAuth } from '../store/auth';

function LegalShell({ title, updated, children }: { title: string; updated: string; children: ReactNode }) {
  const { status } = useAuth();
  const backTo = status === 'authenticated' ? '/' : '/login';
  const backLabel = status === 'authenticated' ? 'Back to SubTrack' : 'Back to sign in';
  return (
    <div className="legal-page">
      <div className="legal-column">
        <div className="legal-top">
          <div className="auth-brand">
            <span className="brand-mark"><LogoMark /></span>
            <span className="brand-name">SubTrack</span>
          </div>
          <Link className="btn btn-ghost btn-sm" to={backTo}>{backLabel}</Link>
        </div>
        <main className="surface legal-card">
          <h1 className="legal-title">{title}</h1>
          <p className="legal-updated">Last updated: {updated}</p>
          {children}
        </main>
        <nav className="auth-footer-links" aria-label="Legal">
          <Link to="/terms">Terms of use</Link>
          <span aria-hidden="true">·</span>
          <Link to="/privacy">Privacy policy</Link>
        </nav>
      </div>
    </div>
  );
}

export function TermsPage() {
  return (
    <LegalShell title="Terms of use" updated="December 28, 2026">
      <section className="legal-section">
        <h2>Using SubTrack</h2>
        <p>SubTrack helps you keep track of recurring subscriptions you choose to enter. You need an account to save subscriptions, settings, and uploaded icons. Keep your sign-in details private; you are responsible for activity under your account.</p>
      </section>
      <section className="legal-section">
        <h2>Free plan</h2>
        <p>SubTrack is currently free and each account can track up to 5 subscriptions. Paid plans are not offered, and no payment details are collected. We may change the plan or these terms in the future and will describe any changes in the app before they take effect.</p>
      </section>
      <section className="legal-section">
        <h2>Your content</h2>
        <p>You keep ownership of the subscription details, notes, and icons you add. You grant SubTrack only the permission needed to store and display that content back to you. Only upload images you have the right to use.</p>
      </section>
      <section className="legal-section">
        <h2>Acceptable use</h2>
        <p>Do not use SubTrack to store full payment card numbers, security codes, or other sensitive financial credentials. The payment method field is for labels only. Do not attempt to access another user’s account or disrupt the service.</p>
      </section>
      <section className="legal-section">
        <h2>Deleting your account</h2>
        <p>You can delete your account from Settings at any time. Deletion is permanent; see the <Link to="/privacy">Privacy policy</Link> for what is removed.</p>
      </section>
      <section className="legal-section">
        <h2>Service availability</h2>
        <p>SubTrack is provided as-is without warranties. Spend figures and payment dates are estimates based on the information you enter and should not replace your bank or provider statements.</p>
      </section>
    </LegalShell>
  );
}

export function PrivacyPage() {
  return (
    <LegalShell title="Privacy policy" updated="December 28, 2026">
      <section className="legal-section">
        <h2>What we store</h2>
        <p>When you create an account we store your email address, the display name you provide, a hashed password, and your preferences (currency, theme, and custom categories). When you add subscriptions we store those records, including any service icon you upload, together with your account ID.</p>
      </section>
      <section className="legal-section">
        <h2>How data is used</h2>
        <p>Your data is used only to operate SubTrack: signing you in, syncing your subscriptions across devices, and showing your calendar and spending insights. Records are isolated to your account. We do not sell your data or run advertising trackers.</p>
      </section>
      <section className="legal-section">
        <h2>Cookies</h2>
        <p>Signing in sets a single session cookie named <code>subtrack_session</code>. It is HttpOnly, SameSite=Lax, and lasts up to 30 days. No analytics or marketing cookies are used.</p>
      </section>
      <section className="legal-section">
        <h2>Local device data</h2>
        <p>Older versions of SubTrack kept subscriptions in this browser’s local storage. That data stays on your device until you choose to import it into an account. Importing requires your explicit confirmation and keeps a local backup copy afterward.</p>
      </section>
      <section className="legal-section">
        <h2>Password reset emails</h2>
        <p>If you request a password reset, we store a single-use token hash that expires after 30 minutes and send the reset link to your email address through the configured email provider.</p>
      </section>
      <section className="legal-section">
        <h2>Retention and deletion</h2>
        <p>Your data is kept while your account is active. Deleting your account from Settings immediately and permanently removes your profile, subscriptions, uploaded icons, password reset tokens, and active sessions from the SubTrack database. This cannot be undone. You can export a JSON backup before deleting.</p>
      </section>
      <section className="legal-section">
        <h2>Security</h2>
        <p>Passwords are hashed with scrypt and never stored in plain text. Session tokens are stored only as hashes. Uploaded icons are validated on the server and are only returned to the signed-in owner.</p>
      </section>
    </LegalShell>
  );
}
