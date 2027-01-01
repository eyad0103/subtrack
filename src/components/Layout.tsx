import { useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { Icon, LogoMark } from './Icons';
import { useStore } from '../store/store';
import { useAuth } from '../store/auth';
import { useToast } from './Toast';
import { FREE_LIMIT } from '../lib/types';
import type { Subscription } from '../lib/types';
import { userRecordCount, initials } from '../lib/format';
import { errorMessage } from '../lib/api';
import { archiveLegacyData, claimDismissKey, readLegacyClaimable } from '../store/legacy';

const nav = [
  { to: '/', label: 'Dashboard', icon: Icon.Dashboard, end: true },
  { to: '/subscriptions', label: 'Subscriptions', icon: Icon.Subs, end: false },
  { to: '/calendar', label: 'Calendar', icon: Icon.Calendar, end: false },
  { to: '/analytics', label: 'Analytics', icon: Icon.Analytics, end: false },
  { to: '/settings', label: 'Settings', icon: Icon.Settings, end: false },
];

function titleFor(path: string): { title: string; crumb: string } {
  if (path === '/') return { title: 'Dashboard', crumb: 'Dashboard' };
  if (path.startsWith('/subscriptions')) return { title: 'Subscriptions', crumb: 'Subscriptions' };
  if (path.startsWith('/calendar')) return { title: 'Calendar', crumb: 'Calendar' };
  if (path.startsWith('/analytics')) return { title: 'Analytics', crumb: 'Analytics' };
  if (path.startsWith('/settings')) return { title: 'Settings', crumb: 'Settings' };
  return { title: 'SubTrack', crumb: 'SubTrack' };
}

export function Layout() {
  const { state, importLocal } = useStore();
  const { user, logout } = useAuth();
  const { push } = useToast();
  const loc = useLocation();
  const t = titleFor(loc.pathname);
  const userCount = userRecordCount(state.subscriptions);
  const used = Math.min(userCount, FREE_LIMIT);
  const pct = Math.min(100, (used / FREE_LIMIT) * 100);
  const atLimit = userCount >= FREE_LIMIT;
  const displayName = (user?.displayName || state.settings.name).trim();
  const avatarInitials = initials(displayName) || 'U';

  const [legacySubs, setLegacySubs] = useState<Subscription[]>(() => readLegacyClaimable());
  const [claimDismissed, setClaimDismissed] = useState<boolean>(() => {
    try {
      return user ? localStorage.getItem(claimDismissKey(user.id)) === '1' : false;
    } catch {
      return false;
    }
  });
  const [claimBusy, setClaimBusy] = useState(false);

  const showClaim = user !== null && legacySubs.length > 0 && !claimDismissed;

  const dismissClaim = () => {
    if (user) {
      try {
        localStorage.setItem(claimDismissKey(user.id), '1');
      } catch {
        // Dismissal is only a convenience preference; ignore storage failures.
      }
    }
    setClaimDismissed(true);
  };

  const handleClaim = async () => {
    if (claimBusy) return;
    setClaimBusy(true);
    try {
      const count = await importLocal(legacySubs);
      archiveLegacyData();
      setLegacySubs([]);
      push(`Imported ${count} subscription${count === 1 ? '' : 's'} into your account. A backup of the local data stays on this device.`);
    } catch (err) {
      push(errorMessage(err, 'Could not import local data. Nothing was changed.'), 'error');
    } finally {
      setClaimBusy(false);
    }
  };

  const handleSignOut = async () => {
    try {
      await logout();
    } catch (err) {
      push(errorMessage(err, 'Could not sign out. Please try again.'), 'error');
    }
  };

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <LogoMark />
          <span className="brand-name">SubTrack</span>
        </div>

        <div className="nav-group">
          <div className="nav-label">Workspace</div>
          {nav.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}>
              <n.icon />
              <span>{n.label}</span>
            </NavLink>
          ))}
        </div>

        <div className="nav-spacer" />

        <div className="sidebar-foot">
          <div className="plan-card">
            <div className="plan-card-top">
              <span className="plan-card-name">Free plan</span>
              <span className="pill pill-active">Free</span>
            </div>
            <p className="plan-card-desc">
              {used} of {FREE_LIMIT} subscriptions used.
            </p>
            <div className="plan-bar" aria-hidden="true">
              <div className={`plan-bar-fill ${atLimit ? 'warn' : ''}`} style={{ width: `${pct}%` }} />
            </div>
          </div>
        </div>
      </aside>

      <div className="main-wrap">
        <header className="topbar">
          <div className="topbar-left">
            <div className="topbar-breadcrumb">
              <span className="topbar-crumb-root">Workspace</span>
              <span className="topbar-crumb-sep" aria-hidden="true">/</span>
              <span className="topbar-crumb-current">{t.crumb}</span>
            </div>
          </div>
          <div className="topbar-right">
            <div className="topbar-user">
              <span className="topbar-user-email" title={user?.email}>{user?.email}</span>
              <div className="avatar" aria-hidden="true" title={displayName || 'Account'}>{avatarInitials}</div>
            </div>
            <button
              className="btn btn-ghost btn-sm topbar-signout"
              type="button"
              onClick={handleSignOut}
              aria-label={user?.email ? `Sign out ${user.email}` : 'Sign out'}
              title="Sign out"
            >
              <Icon.Logout width={16} height={16} />
              <span className="topbar-signout-label">Sign out</span>
            </button>
          </div>
        </header>

        <main className="page-content">
          {showClaim && (
            <section className="claim-banner surface" aria-label="Local device data">
              <div className="claim-banner-body">
                <span className="claim-banner-icon" aria-hidden="true"><Icon.Upload width={18} height={18} /></span>
                <div>
                  <div className="claim-banner-title">
                    {legacySubs.length} subscription{legacySubs.length === 1 ? '' : 's'} found on this device
                  </div>
                  <p className="claim-banner-desc">
                    This local data was saved in this browser before accounts existed. It isn’t synced yet. Import it into {user?.email} to keep it in your account.
                  </p>
                </div>
              </div>
              <div className="claim-banner-actions">
                <button className="btn btn-primary btn-sm" type="button" onClick={handleClaim} disabled={claimBusy}>
                  {claimBusy ? 'Importing…' : 'Import to account'}
                </button>
                <button className="btn btn-ghost btn-sm" type="button" onClick={dismissClaim} disabled={claimBusy}>
                  Not now
                </button>
              </div>
            </section>
          )}
          <Outlet />
        </main>
      </div>

      <nav className="mobile-bar" aria-label="Primary">
        {nav.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => `mobile-nav-item ${isActive ? 'active' : ''}`}>
            <n.icon />
            <span>{n.label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
