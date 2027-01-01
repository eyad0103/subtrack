import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ApiError, errorMessage } from '../lib/api';
import { useStore } from '../store/store';
import { useAuth } from '../store/auth';
import { Icon } from '../components/Icons';
import { ConfirmDialog, Modal } from '../components/Modal';
import { useToast } from '../components/Toast';
import { CURRENCIES, DEFAULT_CATEGORIES, FREE_LIMIT } from '../lib/types';
import type { AppState, Settings, Subscription } from '../lib/types';
import { escapeCsv, formatDate, monthlyEquivalent, userRecordCount } from '../lib/format';
import { parseImportedState } from '../store/seed';
import { FREE_PLAN_FEATURES, billingStatus } from '../lib/billing';
import { archiveLegacyData, readLegacyClaimable } from '../store/legacy';

const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
const MAX_ACCOUNT_NAME_BYTES = 80;

function download(filename: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function SettingsPage() {
  const { state, updateSettings, replaceState, resetData, importLocal } = useStore();
  const { user, logout, deleteAccount } = useAuth();
  const { push } = useToast();
  const location = useLocation();
  const fileRef = useRef<HTMLInputElement>(null);

  const [nameDraft, setNameDraft] = useState(state.settings.name);
  const [nameSaving, setNameSaving] = useState(false);
  const [nameError, setNameError] = useState('');
  const [currencyChoice, setCurrencyChoice] = useState(state.settings.currency);
  const [currencySaving, setCurrencySaving] = useState(false);
  const [themeSaving, setThemeSaving] = useState(false);
  const [categoryDraft, setCategoryDraft] = useState('');
  const [categoryBusy, setCategoryBusy] = useState(false);
  const [categoryError, setCategoryError] = useState('');
  const [confirmImport, setConfirmImport] = useState(false);
  const [pendingState, setPendingState] = useState<AppState | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [legacySubs, setLegacySubs] = useState<Subscription[]>(() => readLegacyClaimable());
  const [legacyBusy, setLegacyBusy] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [deleteFormError, setDeleteFormError] = useState('');
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (location.hash === '#plan') {
      document.getElementById('plan')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [location.hash]);

  const s = state.settings;
  useEffect(() => {
    setNameDraft(state.settings.name);
  }, [state.settings.name]);
  useEffect(() => {
    setCurrencyChoice(state.settings.currency);
  }, [state.settings.currency]);

  const userCount = userRecordCount(state.subscriptions);
  const used = Math.min(userCount, FREE_LIMIT);
  const pct = Math.min(100, (used / FREE_LIMIT) * 100);

  const saveName = async (event: React.FormEvent) => {
    event.preventDefault();
    if (nameSaving) return;
    const trimmed = nameDraft.trim();
    if (trimmed.length > MAX_ACCOUNT_NAME_BYTES) {
      setNameError('Name must be 80 characters or fewer.');
      return;
    }
    if (trimmed === s.name) return;
    setNameSaving(true);
    setNameError('');
    try {
      await updateSettings({ name: trimmed });
      push('Display name saved.');
    } catch (err) {
      const fields = err instanceof ApiError ? err.fields : undefined;
      setNameError(fields?.name ?? errorMessage(err, 'Could not save your name. Please try again.'));
    } finally {
      setNameSaving(false);
    }
  };

  const changeCurrency = async (event: React.ChangeEvent<HTMLSelectElement>) => {
    const next = event.target.value;
    if (currencySaving || next === s.currency) return;
    setCurrencyChoice(next);
    setCurrencySaving(true);
    try {
      await updateSettings({ currency: next });
      push('Default currency updated.');
    } catch (err) {
      setCurrencyChoice(s.currency);
      push(errorMessage(err, 'Could not update the currency. Please try again.'), 'error');
    } finally {
      setCurrencySaving(false);
    }
  };

  const changeTheme = async (theme: Settings['theme']) => {
    if (themeSaving || theme === s.theme) return;
    setThemeSaving(true);
    try {
      await updateSettings({ theme });
    } catch (err) {
      push(errorMessage(err, 'Could not update the theme. Please try again.'), 'error');
    } finally {
      setThemeSaving(false);
    }
  };

  const exportJSON = () => {
    download('subtrack-backup.json', JSON.stringify(state, null, 2), 'application/json');
    push('Backup exported as JSON.');
  };

  const exportCSV = () => {
    const header = ['Name', 'Price', 'Currency', 'Billing', 'Next Payment', 'Category', 'Status', 'Website', 'Notes', 'Monthly Equivalent'];
    const rows = state.subscriptions.map((x) => [
      x.name, x.price, x.currency, x.cycle, x.nextPayment, x.category, x.status, x.website || '', x.notes || '',
      monthlyEquivalent(x.price, x.cycle).toFixed(2),
    ].map(escapeCsv).join(','));
    download('subtrack-subscriptions.csv', [header.join(','), ...rows].join('\n'), 'text/csv');
    push('Subscriptions exported as CSV.');
  };

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) {
      push('Backup file is too large. The maximum size is 5 MB.', 'error');
      return;
    }
    try {
      const text = await file.text();
      const parsed = parseImportedState(text);
      if (!parsed) { push('Invalid backup file. Please choose a valid SubTrack JSON export.', 'error'); return; }
      setPendingState(parsed);
      setConfirmImport(true);
    } catch {
      push('Could not read the selected file.', 'error');
    }
  };

  const importBackup = async () => {
    if (!pendingState) return;
    try {
      await replaceState(pendingState);
      push('Backup imported successfully.');
    } catch (err) {
      push(errorMessage(err, 'Could not import that backup. Your current data was not changed.'), 'error');
    } finally {
      setPendingState(null);
      setConfirmImport(false);
    }
  };

  const addCategory = async () => {
    if (categoryBusy) return;
    const name = categoryDraft.trim();
    if (!name) return;
    if (name.length > 30) { setCategoryError('Category names can be up to 30 characters.'); return; }
    if (s.customCategories.length >= 30) { setCategoryError('You can save up to 30 custom categories.'); return; }
    const lower = name.toLowerCase();
    if (DEFAULT_CATEGORIES.some((c) => c.toLowerCase() === lower) || s.customCategories.some((c) => c.toLowerCase() === lower)) {
      setCategoryError('That category already exists.');
      return;
    }
    setCategoryError('');
    setCategoryBusy(true);
    try {
      await updateSettings({ customCategories: [...s.customCategories, name] });
      setCategoryDraft('');
      push(`Custom category "${name}" added.`);
    } catch (err) {
      const fields = err instanceof ApiError ? err.fields : undefined;
      setCategoryError(fields?.customCategories ?? errorMessage(err, 'Could not add that category. Please try again.'));
    } finally {
      setCategoryBusy(false);
    }
  };

  const removeCategory = async (name: string) => {
    if (categoryBusy) return;
    setCategoryError('');
    setCategoryBusy(true);
    try {
      await updateSettings({ customCategories: s.customCategories.filter((c) => c !== name) });
      push(`Custom category "${name}" removed.`);
    } catch (err) {
      push(errorMessage(err, 'Could not remove that category. Please try again.'), 'error');
    } finally {
      setCategoryBusy(false);
    }
  };

  const importLegacy = async () => {
    if (legacyBusy || legacySubs.length === 0) return;
    setLegacyBusy(true);
    try {
      const count = await importLocal(legacySubs);
      archiveLegacyData();
      setLegacySubs([]);
      push(`Imported ${count} subscription${count === 1 ? '' : 's'} into your account. A backup of the local data stays on this device.`);
    } catch (err) {
      push(errorMessage(err, 'Could not import local data. Nothing was changed.'), 'error');
    } finally {
      setLegacyBusy(false);
    }
  };

  const resetEverything = async () => {
    try {
      await resetData();
      push('All subscriptions deleted and preferences reset.');
    } catch (err) {
      push(errorMessage(err, 'Could not reset your data. Please try again.'), 'error');
    } finally {
      setConfirmReset(false);
    }
  };

  const handleSignOut = async () => {
    try {
      await logout();
    } catch (err) {
      push(errorMessage(err, 'Could not sign out. Please try again.'), 'error');
    }
  };

  const openDeleteAccount = () => {
    setDeletePassword('');
    setDeleteError('');
    setDeleteFormError('');
    setDeleteOpen(true);
  };

  const closeDeleteAccount = () => {
    if (deleting) return;
    setDeleteOpen(false);
    setDeletePassword('');
    setDeleteError('');
    setDeleteFormError('');
  };

  const confirmDeleteAccount = async (event: React.FormEvent) => {
    event.preventDefault();
    if (deleting) return;
    if (!deletePassword) {
      setDeleteError('Enter your password to confirm.');
      return;
    }
    setDeleting(true);
    setDeleteError('');
    setDeleteFormError('');
    try {
      await deleteAccount(deletePassword);
      setDeleteOpen(false);
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        setDeleteError(err.message || 'Password is incorrect.');
      } else {
        setDeleteFormError(errorMessage(err, 'Could not delete your account. Please try again.'));
      }
    } finally {
      setDeleting(false);
    }
  };

  const importCount = pendingState ? pendingState.subscriptions.filter((sub) => !sub.isSample).length : 0;

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Settings</h1>
          <p className="page-subtitle">Account, preferences, data, and plan.</p>
        </div>
      </div>

      <div className="settings-layout">
        <section className="surface settings-section">
          <div className="settings-section-header">
            <h2 className="settings-section-title">Account</h2>
            <p className="settings-section-desc">Your SubTrack account and active session.</p>
          </div>
          <div className="setting-row">
            <div className="setting-info">
              <div className="setting-label">Email address</div>
              <div className="setting-desc">Used to sign in and receive password reset links. Email changes aren’t available yet.</div>
            </div>
            <div className="setting-control"><span className="account-value">{user?.email ?? s.email}</span></div>
          </div>
          <div className="setting-row">
            <div className="setting-info">
              <div className="setting-label">Member since</div>
              <div className="setting-desc">When this account was created.</div>
            </div>
            <div className="setting-control"><span className="account-value">{user ? formatDate(user.createdAt.slice(0, 10)) : '—'}</span></div>
          </div>
          <div className="setting-row">
            <div className="setting-info">
              <div className="setting-label">Sign out</div>
              <div className="setting-desc">End this session on this device. Your subscriptions stay saved to your account.</div>
            </div>
            <div className="setting-control">
              <button className="btn btn-secondary btn-sm" type="button" onClick={handleSignOut}><Icon.Logout width={15} height={15} />Sign out</button>
            </div>
          </div>
          <p className="settings-legal-links">
            <Link to="/privacy">Privacy policy</Link>
            <span aria-hidden="true">·</span>
            <Link to="/terms">Terms of use</Link>
          </p>
        </section>

        <section className="surface settings-section">
          <div className="settings-section-header">
            <h2 className="settings-section-title">Profile</h2>
            <p className="settings-section-desc">Your display name is saved to your account and synced across devices.</p>
          </div>
          <form onSubmit={saveName} noValidate>
            <div className="setting-row">
              <div className="setting-info">
                <label className="setting-label" htmlFor="settings-name">Display name</label>
                <div className="setting-desc">Shown in the top-right avatar. Leave it blank to show a single initial.</div>
              </div>
              <div className="setting-control setting-control-stack">
                <div className="setting-inline">
                  <input
                    id="settings-name"
                    className={`input ${nameError ? 'has-error' : ''}`}
                    placeholder="Your name"
                    maxLength={80}
                    autoComplete="name"
                    value={nameDraft}
                    onChange={(e) => { setNameDraft(e.target.value); setNameError(''); }}
                    aria-invalid={nameError ? true : undefined}
                    aria-describedby={nameError ? 'settings-name-error' : undefined}
                  />
                  <button className="btn btn-secondary btn-sm" type="submit" disabled={nameSaving || nameDraft.trim() === s.name}>
                    {nameSaving ? 'Saving…' : 'Save'}
                  </button>
                </div>
                {nameError && <div className="field-error" id="settings-name-error" role="alert">{nameError}</div>}
              </div>
            </div>
          </form>
        </section>

        <section className="surface settings-section">
          <div className="settings-section-header">
            <h2 className="settings-section-title">Appearance & currency</h2>
            <p className="settings-section-desc">Choose how amounts and surfaces are displayed.</p>
          </div>
          <div className="setting-row">
            <div className="setting-info">
              <div className="setting-label">Default currency</div>
              <div className="setting-desc">Used for summaries and new subscriptions. Other currencies are reported separately and never converted automatically.</div>
            </div>
            <div className="setting-control">
              <select
                className="input"
                aria-label="Default currency"
                value={currencyChoice}
                disabled={currencySaving}
                onChange={changeCurrency}
              >
                {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
          </div>
          <div className="setting-row">
            <div className="setting-info">
              <div className="setting-label">Theme</div>
              <div className="setting-desc">Pure black is the default. Dark charcoal and light themes are also available.</div>
            </div>
            <div className="setting-control">
              <div className="seg" role="group" aria-label="Theme">
                <button type="button" className={`seg-btn ${s.theme === 'black' ? 'active' : ''}`} disabled={themeSaving} aria-pressed={s.theme === 'black'} onClick={() => changeTheme('black')}>Pure black</button>
                <button type="button" className={`seg-btn ${s.theme === 'dark' ? 'active' : ''}`} disabled={themeSaving} aria-pressed={s.theme === 'dark'} onClick={() => changeTheme('dark')}>Dark</button>
                <button type="button" className={`seg-btn ${s.theme === 'light' ? 'active' : ''}`} disabled={themeSaving} aria-pressed={s.theme === 'light'} onClick={() => changeTheme('light')}>Light</button>
              </div>
            </div>
          </div>
        </section>

        <section className="surface settings-section" id="plan">
          <div className="settings-section-header">
            <h2 className="settings-section-title">Plan</h2>
            <p className="settings-section-desc">{billingStatus.message}</p>
          </div>
          <div className="plan-grid">
            <div className="plan-option current">
              <div className="plan-option-top">
                <div>
                  <div className="plan-option-name">Free</div>
                  <div className="plan-option-price">$0 / forever</div>
                </div>
                <span className="pill pill-active">Current</span>
              </div>
              <div className="plan-features">
                {FREE_PLAN_FEATURES.map((f) => <div className="plan-feature" key={f}><Icon.Check width={15} height={15} />{f}</div>)}
              </div>
              <div className="plan-option-cta">
                <div className="plan-bar" aria-hidden="true">
                  <div className={`plan-bar-fill ${userCount >= FREE_LIMIT ? 'warn' : ''}`} style={{ width: `${pct}%` }} />
                </div>
                <span className="muted" style={{ fontSize: '0.8rem' }}>{used} of {FREE_LIMIT} subscriptions used on the Free plan.</span>
              </div>
            </div>
          </div>
        </section>

        <section className="surface settings-section">
          <div className="settings-section-header">
            <h2 className="settings-section-title">Custom categories</h2>
            <p className="settings-section-desc">Create categories that fit your subscriptions. Up to 30 custom categories.</p>
          </div>
          <div className="settings-category-add">
            <input
              className={`input ${categoryError ? 'has-error' : ''}`}
              placeholder="New category name"
              aria-label="New category name"
              maxLength={30}
              value={categoryDraft}
              disabled={categoryBusy}
              onChange={(e) => { setCategoryDraft(e.target.value); setCategoryError(''); }}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void addCategory(); } }}
              aria-describedby={categoryError ? 'category-error' : undefined}
            />
            <button className="btn btn-secondary" type="button" onClick={addCategory} disabled={categoryBusy || !categoryDraft.trim()}>
              {categoryBusy ? 'Saving…' : 'Add'}
            </button>
          </div>
          {categoryError && <div className="field-error" id="category-error" role="alert" style={{ marginBottom: 12 }}>{categoryError}</div>}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {s.customCategories.length === 0 ? (
              <span className="muted" style={{ fontSize: '0.833rem' }}>No custom categories yet.</span>
            ) : s.customCategories.map((c) => (
              <span className="pill pill-active" key={c}>
                {c}
                <button type="button" aria-label={`Remove ${c}`} disabled={categoryBusy} onClick={() => removeCategory(c)} style={{ display: 'inline-flex', color: 'inherit' }}><Icon.X width={11} height={11} /></button>
              </span>
            ))}
          </div>
        </section>

        <section className="surface settings-section">
          <div className="settings-section-header">
            <h2 className="settings-section-title">Data & backup</h2>
            <p className="settings-section-desc">Your subscriptions and settings are saved to your SubTrack account. Export a backup any time for your own records.</p>
          </div>
          <div className="setting-row">
            <div className="setting-info">
              <div className="setting-label">Export backup (JSON)</div>
              <div className="setting-desc">Full snapshot of subscriptions and settings. Restore with Import below.</div>
            </div>
            <div className="setting-control">
              <button className="btn btn-secondary btn-sm" type="button" onClick={exportJSON}><Icon.Download width={15} height={15} />Export JSON</button>
            </div>
          </div>
          <div className="setting-row">
            <div className="setting-info">
              <div className="setting-label">Export subscriptions (CSV)</div>
              <div className="setting-desc">Spreadsheet-friendly list of your subscriptions.</div>
            </div>
            <div className="setting-control">
              <button className="btn btn-secondary btn-sm" type="button" onClick={exportCSV}><Icon.Download width={15} height={15} />Export CSV</button>
            </div>
          </div>
          <div className="setting-row">
            <div className="setting-info">
              <div className="setting-label">Import backup</div>
              <div className="setting-desc">Replace your account’s subscriptions and preferences with a previously exported SubTrack JSON file. Up to {FREE_LIMIT} subscriptions on the Free plan.</div>
            </div>
            <div className="setting-control">
              <input ref={fileRef} type="file" accept=".json,application/json" className="visually-hidden" onChange={onFile} aria-label="Choose backup file" />
              <button className="btn btn-secondary btn-sm" type="button" onClick={() => fileRef.current?.click()}><Icon.Upload width={15} height={15} />Import JSON</button>
            </div>
          </div>
          {legacySubs.length > 0 && (
            <div className="setting-row">
              <div className="setting-info">
                <div className="setting-label">Local data on this device</div>
                <div className="setting-desc">
                  {legacySubs.length} subscription{legacySubs.length === 1 ? '' : 's'} from before accounts {legacySubs.length === 1 ? 'is' : 'are'} still stored in this browser and {legacySubs.length === 1 ? 'is' : 'are'} not synced to your account. Importing adds {legacySubs.length === 1 ? 'it' : 'them'} and keeps a local backup copy.
                </div>
              </div>
              <div className="setting-control">
                <button className="btn btn-secondary btn-sm" type="button" onClick={importLegacy} disabled={legacyBusy}>
                  {legacyBusy ? 'Importing…' : `Import ${legacySubs.length} to account`}
                </button>
              </div>
            </div>
          )}
        </section>

        <section className="surface settings-section settings-danger-zone">
          <div className="settings-section-header">
            <h2 className="settings-section-title">Danger zone</h2>
            <p className="settings-section-desc">Destructive actions that cannot be undone. Export a backup first if you want a copy.</p>
          </div>
          <div className="setting-row">
            <div className="setting-info">
              <div className="setting-label">Reset account data</div>
              <div className="setting-desc">Deletes all subscriptions in your account and resets preferences to defaults. Your account and sign-in stay active.</div>
            </div>
            <div className="setting-control">
              <button className="btn btn-danger btn-sm" type="button" onClick={() => setConfirmReset(true)}>Reset data</button>
            </div>
          </div>
          <div className="setting-row">
            <div className="setting-info">
              <div className="setting-label">Delete your account</div>
              <div className="setting-desc">This removes your profile, subscriptions, uploaded icons, and active sessions from SubTrack. It cannot be undone. Export a JSON backup first if you want a copy.</div>
            </div>
            <div className="setting-control">
              <button className="btn btn-danger btn-sm" type="button" onClick={openDeleteAccount}>Delete account…</button>
            </div>
          </div>
        </section>
      </div>

      <ConfirmDialog
        open={confirmImport}
        title="Replace account data?"
        message={`Import ${importCount} subscription${importCount === 1 ? '' : 's'} from the backup? Your current subscriptions and preferences will be replaced.`}
        confirmLabel="Import & replace"
        tone="primary"
        onConfirm={importBackup}
        onClose={() => { setPendingState(null); setConfirmImport(false); }}
      />
      <ConfirmDialog
        open={confirmReset}
        title="Reset account data?"
        message="This deletes every subscription in your account and resets your preferences to defaults. Your account stays active. Export a backup first if you want to keep anything."
        confirmLabel="Reset everything"
        onConfirm={resetEverything}
        onClose={() => setConfirmReset(false)}
      />

      <Modal
        open={deleteOpen}
        title="Delete account?"
        description="This action is permanent."
        onClose={closeDeleteAccount}
        maxWidth={460}
        footer={<>
          <button className="btn btn-secondary" type="button" onClick={closeDeleteAccount} disabled={deleting}>Cancel</button>
          <button className="btn btn-danger" type="submit" form="delete-account-form" disabled={deleting || !deletePassword}>
            {deleting ? 'Deleting…' : 'Delete my account'}
          </button>
        </>}
      >
        <form id="delete-account-form" onSubmit={confirmDeleteAccount} noValidate>
          <p className="confirm-message">
            Deleting your account permanently removes your profile, subscriptions, uploaded icons, password reset tokens, and active sessions from SubTrack. This cannot be undone.
          </p>
          <div className="field" style={{ marginTop: 16 }}>
            <label className="field-label" htmlFor="delete-account-password">Confirm your password</label>
            <input
              id="delete-account-password"
              className={`input ${deleteError ? 'has-error' : ''}`}
              type="password"
              autoComplete="current-password"
              value={deletePassword}
              onChange={(e) => { setDeletePassword(e.target.value); setDeleteError(''); setDeleteFormError(''); }}
              aria-invalid={deleteError ? true : undefined}
              aria-describedby={deleteError ? 'delete-account-error' : undefined}
              required
            />
            {deleteError && <div className="field-error" id="delete-account-error" role="alert">{deleteError}</div>}
          </div>
          {deleteFormError && <div className="form-error" role="alert" style={{ marginTop: 12 }}>{deleteFormError}</div>}
        </form>
      </Modal>
    </div>
  );
}
