import { useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useStore } from '../store/store';
import { useAuth } from '../store/auth';
import { Icon } from '../components/Icons';
import { Modal } from '../components/Modal';
import { ServiceIcon } from '../components/ServiceIcon';
import { useToast } from '../components/Toast';
import {
  formatMoney, monthlyTotalsByCurrency, formatCurrencyTotals, upcomingPayments, relativeDay, monthlyEquivalent,
  cycleShort, formatMoneyCompact, userRecordCount, toISODate, addDays, todayISO, currencySymbol, sanitizePriceInput, formatMonthlySpendMeta, type CurrencyTotal,
} from '../lib/format';
import { fileToIconDataUrl, ICON_MAX_BYTES } from '../lib/icon';
import { PIE_COLORS } from '../lib/analytics';
import { ApiError, errorMessage } from '../lib/api';
import type { BillingCycle, Subscription, SubscriptionInput } from '../lib/types';
import { DEFAULT_CATEGORIES, CURRENCIES, FREE_LIMIT } from '../lib/types';
import { monthlySpendTrend } from '../lib/dashboardChart';
import {
  AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, CartesianGrid,
} from 'recharts';


export function DashboardPage() {
  const { state, addSubscription } = useStore();
  const { user } = useAuth();
  const nav = useNavigate();
  const { push } = useToast();
  const [addOpen, setAddOpen] = useState(false);
  const s = state.settings;
  const subs = state.subscriptions;
  const active = subs.filter((x) => x.status === 'active');
  const activePrimary = active.filter((x) => x.currency === s.currency);
  const monthlyTotals = monthlyTotalsByCurrency(subs);
  const monthlyPrimary = monthlyTotals.find((t) => t.currency === s.currency)?.amount ?? 0;
  const monthlyOthers = monthlyTotals.filter((t) => t.currency !== s.currency);
  const yearlyPrimary = monthlyPrimary * 12;
  const upcoming = upcomingPayments(subs, 30).slice(0, 5);
  const upcomingTotals = upcoming.reduce<CurrencyTotal[]>((totals, item) => {
    const found = totals.find((t) => t.currency === item.sub.currency);
    if (found) found.amount += item.sub.price;
    else totals.push({ currency: item.sub.currency, amount: item.sub.price });
    return totals;
  }, []);
  const recent = [...subs].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 5);
  const otherCurrencyCount = active.length - activePrimary.length;

  const accountCreatedAt = user?.createdAt?.slice(0, 10) ?? null;
  const trend = useMemo(
    () => monthlySpendTrend(subs, s.currency, new Date(), accountCreatedAt),
    [subs, s.currency, accountCreatedAt],
  );

  const byCategory = useMemo(() => {
    const map = new Map<string, number>();
    for (const sub of activePrimary) {
      map.set(sub.category, (map.get(sub.category) || 0) + monthlyEquivalent(sub.price, sub.cycle));
    }
    return [...map.entries()]
      .map(([name, value]) => ({ name, value: Math.round(value * 100) / 100 }))
      .sort((a, b) => b.value - a.value);
  }, [activePrimary]);

  const hasTrend = trend.some((t) => t.total !== null && t.total > 0);
  const atLimit = userRecordCount(subs) >= FREE_LIMIT;

  const openAdd = () => {
    if (atLimit) {
      nav('/settings#plan');
      push('Free plan limit reached. You can track up to 5 subscriptions.', 'info');
      return;
    }
    setAddOpen(true);
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Dashboard</h1>
          <p className="page-subtitle">Your recurring spend at a glance.</p>
        </div>
        <div className="page-actions">
          <button className="btn btn-primary" onClick={openAdd}>
            <Icon.Plus />
            <span>Add subscription</span>
          </button>
        </div>
      </div>

      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-top">
            <span className="stat-label">Monthly spend</span>
            <span className="stat-icon"><Icon.TrendUp width={16} height={16} /></span>
          </div>
          <div className="stat-value">{formatMoney(monthlyPrimary, s.currency)}</div>
          <div className="stat-meta"><span className="muted">{formatMonthlySpendMeta(active, s.currency)}</span></div>
        </div>
        <div className="stat-card">
          <div className="stat-top">
            <span className="stat-label">Projected yearly spend</span>
            <span className="stat-icon neutral"><Icon.Calendar width={16} height={16} /></span>
          </div>
          <div className="stat-value">{formatMoney(yearlyPrimary, s.currency)}</div>
          <div className="stat-meta"><span className="muted">projected from monthly total{monthlyOthers.length > 0 ? ` (${s.currency} only)` : ''}</span></div>
        </div>
        <div className="stat-card">
          <div className="stat-top">
            <span className="stat-label">Active subscriptions</span>
            <span className="stat-icon neutral"><Icon.Subs width={16} height={16} /></span>
          </div>
          <div className="stat-value">{active.length}</div>
          <div className="stat-meta"><span className="muted">{subs.filter((x) => x.status === 'paused').length} paused · {subs.filter((x) => x.status === 'cancelled').length} cancelled</span></div>
        </div>
        <div className="stat-card">
          <div className="stat-top">
            <span className="stat-label">Due in next 30 days</span>
            <span className="stat-icon warn"><Icon.Bell width={16} height={16} /></span>
          </div>
          <div className="stat-value">{upcoming.length}</div>
          <div className="stat-meta"><span className="muted">{formatCurrencyTotals(upcomingTotals, s.currency)} total</span></div>
        </div>
      </div>

      <div className="panel-grid">
        <div className="panel">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">Monthly spending</h2>
              <p className="panel-sub">Estimated {s.currency} monthly recurring cost of tracked subscriptions, by month added. Months before tracking began show no data; this is not historical billing.</p>
            </div>
          </div>
          <div className="panel-body">
            {hasTrend ? (
              <div className="chart-wrap">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={trend} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                    <defs>
                      <linearGradient id="spendGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="var(--accent)" stopOpacity={0.28} />
                        <stop offset="100%" stopColor="var(--accent)" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke="var(--border)" strokeDasharray="4 4" vertical={false} />
                    <XAxis dataKey="name" tick={{ fill: 'var(--text-muted)', fontSize: 12 }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fill: 'var(--text-muted)', fontSize: 12 }} axisLine={false} tickLine={false} tickFormatter={(v) => formatMoneyCompact(v, s.currency)} width={58} />
                    <Tooltip content={<SpendTooltip currency={s.currency} />} cursor={{ stroke: 'var(--border-strong)', strokeDasharray: '4 4' }} />
                    <Area type="monotone" dataKey="total" connectNulls={false} stroke="var(--accent)" strokeWidth={2} fill="url(#spendGrad)" activeDot={{ r: 4, fill: 'var(--accent)', stroke: 'var(--bg)', strokeWidth: 2 }} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <EmptyBlock icon={<Icon.Analytics width={22} height={22} />} title="No spending data yet" desc={`Add a subscription in ${s.currency} to see your monthly trend.`} actionLabel="Add subscription" onAction={openAdd} />
            )}
          </div>
        </div>

        <div className="panel">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">By category</h2>
              <p className="panel-sub">
                Where your monthly money goes in {s.currency}.
                {otherCurrencyCount > 0 ? ` ${otherCurrencyCount} subscription${otherCurrencyCount === 1 ? ' is' : 's are'} in another currency and not included.` : ''}
              </p>
            </div>
          </div>
          <div className="panel-body">
            {byCategory.length > 0 ? (
              <div style={{ display: 'flex', gap: 20, alignItems: 'center', flexWrap: 'wrap' }}>
                <div style={{ width: 180, height: 180, flexShrink: 0, margin: '0 auto' }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={byCategory} dataKey="value" nameKey="name" innerRadius={58} outerRadius={84} paddingAngle={3} strokeWidth={0}>
                        {byCategory.map((_, i) => <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />)}
                      </Pie>
                      <Tooltip content={<CatTooltip currency={s.currency} />} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="chart-legend" style={{ flex: 1, minWidth: 160 }}>
                  {byCategory.slice(0, 5).map((c, i) => {
                    const pct = monthlyPrimary > 0 ? Math.round((c.value / monthlyPrimary) * 100) : 0;
                    return (
                      <div className="legend-row" key={c.name}>
                        <span className="legend-dot" style={{ background: PIE_COLORS[i % PIE_COLORS.length] }} />
                        <span className="legend-name">{c.name}</span>
                        <span className="legend-val">{formatMoney(c.value, s.currency)}</span>
                        <span className="legend-pct">{pct}%</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <EmptyBlock icon={<Icon.Analytics width={22} height={22} />} title="No categories yet" desc="Your category breakdown will appear here." />
            )}
          </div>
        </div>
      </div>

      <div className="panel-grid-equal">
        <div className="panel">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">Upcoming payments</h2>
              <p className="panel-sub">Next charges in the coming 30 days.</p>
            </div>
            <button className="btn btn-ghost btn-sm" onClick={() => nav('/calendar')}>View calendar</button>
          </div>
          <div className="panel-body flush">
            {upcoming.length > 0 ? (
              <div className="table-wrap">
                <table className="table" style={{ minWidth: 0 }}>
                  <thead><tr><th>Subscription</th><th>Due</th><th className="cell-right">Amount</th></tr></thead>
                  <tbody>
                    {upcoming.map(({ sub, date }) => (
                      <tr key={sub.id + date}>
                        <td>
                          <div className="sub-cell">
                            <ServiceIcon sub={sub} />
                            <div style={{ minWidth: 0 }}>
                              <div className="sub-name">{sub.name}</div>
                              <div className="sub-meta">{sub.category}</div>
                            </div>
                          </div>
                        </td>
                        <td className="cell-muted">{relativeDay(date)}</td>
                        <td className="cell-right cell-num" style={{ fontWeight: 600 }}>{formatMoney(sub.price, sub.currency)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyBlock icon={<Icon.Calendar width={22} height={22} />} title="No upcoming payments" desc="Active subscriptions with future dates will show up here." />
            )}
          </div>
        </div>

        <div className="panel">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">Recently added</h2>
              <p className="panel-sub">Your latest subscriptions.</p>
            </div>
            <button className="btn btn-ghost btn-sm" onClick={() => nav('/subscriptions')}>View all</button>
          </div>
          <div className="panel-body flush">
            {recent.length > 0 ? (
              <div className="table-wrap">
                <table className="table" style={{ minWidth: 0 }}>
                  <thead><tr><th>Subscription</th><th>Status</th><th className="cell-right">Monthly</th></tr></thead>
                  <tbody>
                    {recent.map((sub) => (
                      <tr key={sub.id}>
                        <td>
                          <div className="sub-cell">
                            <ServiceIcon sub={sub} />
                            <div style={{ minWidth: 0 }}>
                              <div className="sub-name">{sub.name}</div>
                              <div className="sub-meta">{sub.category}</div>
                            </div>
                          </div>
                        </td>
                        <td><StatusPill status={sub.status} /></td>
                        <td className="cell-right cell-num" style={{ fontWeight: 600 }}>{formatMoney(monthlyEquivalent(sub.price, sub.cycle), sub.currency)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyBlock icon={<Icon.Subs width={22} height={22} />} title="No subscriptions yet" desc="Add your first subscription to get started." actionLabel="Add subscription" onAction={openAdd} />
            )}
          </div>
        </div>
      </div>

      <AddSubscriptionModal
        key={addOpen ? 'add-open' : 'add-closed'}
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onAdd={async (data) => {
          const created = await addSubscription(data);
          push(`${created.name} added.`);
          setAddOpen(false);
        }}
      />
    </div>
  );
}

export function StatusPill({ status }: { status: Subscription['status'] }) {
  const cls = status === 'active' ? 'pill-active' : status === 'paused' ? 'pill-paused' : 'pill-cancelled';
  const label = status.charAt(0).toUpperCase() + status.slice(1);
  return <span className={`pill ${cls}`}><span className="dot" />{label}</span>;
}

function SpendTooltip({ active, payload, label, currency }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-strong)', borderRadius: 8, padding: '10px 12px', boxShadow: 'var(--shadow-lg)' }}>
      <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 4 }}>{label}</div>
      <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text)' }}>
        {payload[0].value === null || payload[0].value === undefined ? 'No data' : formatMoney(payload[0].value, currency)}
      </div>
    </div>
  );
}
function CatTooltip({ active, payload, currency }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-strong)', borderRadius: 8, padding: '10px 12px', boxShadow: 'var(--shadow-lg)' }}>
      <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 4 }}>{payload[0].name}</div>
      <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text)' }}>{formatMoney(payload[0].value, currency)}/mo</div>
    </div>
  );
}

export function EmptyBlock({ icon, title, desc, actionLabel, onAction }: { icon: React.ReactNode; title: string; desc: string; actionLabel?: string; onAction?: () => void }) {
  return (
    <div className="empty-state">
      <div className="empty-icon">{icon}</div>
      <div className="empty-title">{title}</div>
      <p className="empty-desc">{desc}</p>
      {actionLabel && onAction && <button className="btn btn-secondary btn-sm" style={{ marginTop: 8 }} onClick={onAction}>{actionLabel}</button>}
    </div>
  );
}

/* ---------------- Add Subscription Modal (shared) ---------------- */

export interface SubFormData {
  name: string;
  price: string;
  currency: string;
  cycle: BillingCycle;
  nextPayment: string;
  startDate: string;
  category: string;
  website: string;
  icon: string;
  paymentMethod: string;
  notes: string;
  status: Subscription['status'];
  color: string;
}

export const BRAND_COLORS = ['#7AE2C6','#6EA8F7','#F2C46D','#E88976','#B8A3F5','#8ED4A8','#F09BC0','#E50914','#1DB954','#FF0000','#A259FF','#5E9EFF'];

export function defaultForm(currency: string): SubFormData {
  return {
    name: '',
    price: '',
    currency,
    cycle: 'monthly',
    nextPayment: addDays(todayISO(), 7),
    startDate: '',
    category: 'Entertainment',
    website: '',
    icon: '',
    paymentMethod: '',
    notes: '',
    status: 'active',
    color: BRAND_COLORS[Math.floor(Math.random() * BRAND_COLORS.length)],
  };
}

function isValidISODate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(value + 'T00:00:00');
  return !Number.isNaN(d.getTime()) && toISODate(d) === value;
}

export function AddSubscriptionModal({ open, onClose, onAdd, initial, submitLabel = 'Add subscription' }: {
  open: boolean;
  onClose: () => void;
  onAdd: (data: SubscriptionInput) => Promise<void>;
  initial?: SubFormData;
  submitLabel?: string;
}) {
  const { state } = useStore();
  const [form, setForm] = useState<SubFormData>(initial || defaultForm(state.settings.currency));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [touched, setTouched] = useState(false);
  const [iconBusy, setIconBusy] = useState(false);
  const [iconError, setIconError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const submittedRef = useRef(false);

  const set = <K extends keyof SubFormData>(k: K, v: SubFormData[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    setErrors((e) => { const n = { ...e }; delete n[k]; return n; });
  };

  const validate = () => {
    const e: Record<string, string> = {};
    if (!form.name.trim()) e.name = 'Name is required.';
    const price = Number(form.price);
    if (form.price.trim() === '' || !Number.isFinite(price) || price <= 0) e.price = 'Enter a valid price greater than 0.';
    if (!form.nextPayment) e.nextPayment = 'Next payment date is required.';
    else if (!isValidISODate(form.nextPayment)) e.nextPayment = 'Enter a valid date.';
    if (form.startDate && !isValidISODate(form.startDate)) e.startDate = 'Enter a valid date.';
    if (/\d(?:[\s-]?\d){11,}/.test(form.paymentMethod)) e.paymentMethod = 'Do not enter card numbers. Use a label like "Visa ending 4242".';
    if (form.website && !/^https?:\/\/.+\..+/.test(form.website) && !/^.+\..+/.test(form.website)) e.website = 'Enter a valid URL (e.g. https://example.com).';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const onIconFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setIconError('');
    setIconBusy(true);
    try {
      const dataUrl = await fileToIconDataUrl(file);
      set('icon', dataUrl);
    } catch (err) {
      setIconError(err instanceof Error ? err.message : 'Could not read that image.');
    } finally {
      setIconBusy(false);
    }
  };

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (submittedRef.current) return;
    setTouched(true);
    setFormError('');
    if (!validate()) return;
    submittedRef.current = true;
    setSubmitting(true);
    let website = form.website.trim();
    if (website && !/^https?:\/\//i.test(website)) website = 'https://' + website;
    try {
      await onAdd({
        name: form.name.trim(),
        price: Number(form.price),
        currency: form.currency,
        cycle: form.cycle,
        nextPayment: form.nextPayment,
        startDate: form.startDate || undefined,
        category: form.category,
        website: website || undefined,
        icon: form.icon || undefined,
        paymentMethod: form.paymentMethod.trim() || undefined,
        notes: form.notes.trim() || undefined,
        status: form.status,
        color: form.color,
      });
      setForm(defaultForm(state.settings.currency));
      setErrors({});
      setTouched(false);
    } catch (err) {
      if (err instanceof ApiError && err.fields) {
        const nextErrors: Record<string, string> = {};
        for (const [key, message] of Object.entries(err.fields)) {
          if (key === 'icon') setIconError(message);
          else if (key === 'currency' || key === '_') continue;
          else nextErrors[key] = message;
        }
        if (Object.keys(nextErrors).length > 0) setErrors((prev) => ({ ...prev, ...nextErrors }));
        setFormError(err.message);
      } else {
        setFormError(errorMessage(err, 'Could not save this subscription. Your entries are still here — please try again.'));
      }
    } finally {
      submittedRef.current = false;
      setSubmitting(false);
    }
  };

  const priceNum = Number(form.price) || 0;
  const mEq = monthlyEquivalent(priceNum, form.cycle);
  const yEq = mEq * 12;
  const sym = currencySymbol(form.currency);
  const categoryOptions: string[] = [
    ...DEFAULT_CATEGORIES,
    ...state.settings.customCategories.filter((c) => !(DEFAULT_CATEGORIES as string[]).includes(c)),
  ];
  if (form.category && !categoryOptions.includes(form.category)) categoryOptions.push(form.category);

  return (
    <Modal open={open} onClose={() => { if (!submitting) onClose(); }} title={initial ? 'Edit subscription' : 'Add subscription'} description="Track a recurring charge and see its real monthly and yearly cost." maxWidth={680}
      footer={<>
        <button className="btn btn-secondary" type="button" onClick={onClose} disabled={submitting}>Cancel</button>
        <button className="btn btn-primary" type="submit" form="sub-form" disabled={iconBusy || submitting}>{submitting ? 'Saving…' : submitLabel}</button>
      </>}>
      <form id="sub-form" onSubmit={submit} noValidate>
        {formError && <div className="form-error" role="alert" style={{ marginBottom: 16 }}>{formError}</div>}
        <div className="form-grid">
          <div className="field span-2">
            <label className="field-label" htmlFor="sub-name">Subscription name *</label>
            <input id="sub-name" className={`input ${touched && errors.name ? 'has-error' : ''}`} placeholder="e.g. Netflix" value={form.name} onChange={(e) => set('name', e.target.value)} />
            {touched && errors.name && <div className="field-error">{errors.name}</div>}
          </div>

          <div className="field span-2">
            <span className="field-label">Service icon (optional)</span>
            <div className="icon-upload">
              <ServiceIcon sub={{ name: form.name, color: form.color, icon: form.icon || undefined }} size={54} />
              <div className="icon-upload-body">
                <div className="icon-upload-actions">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="visually-hidden"
                    onChange={onIconFile}
                    aria-label="Upload service icon"
                  />
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => fileInputRef.current?.click()} disabled={iconBusy}>
                    {iconBusy ? 'Processing…' : form.icon ? 'Replace image' : 'Upload image'}
                  </button>
                  {form.icon && !iconBusy && (
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => { set('icon', ''); setIconError(''); }}>
                      Remove
                    </button>
                  )}
                </div>
                <div className="field-hint">PNG, JPEG, or WebP, up to {Math.round(ICON_MAX_BYTES / (1024 * 1024))} MB. Resized to a square and saved with this subscription to your account.</div>
                {iconError && <div className="field-error" role="alert">{iconError}</div>}
              </div>
            </div>
          </div>

          <div className="form-pair">
            <div className="field">
              <label className="field-label" htmlFor="sub-price">Price *</label>
              <div className="input-wrap">
                <span className="input-prefix">{sym}</span>
                <input id="sub-price" className={`input has-prefix ${touched && errors.price ? 'has-error' : ''}`} type="text" inputMode="decimal" autoComplete="off" maxLength={12} placeholder="0.00" value={form.price} onChange={(e) => set('price', sanitizePriceInput(e.target.value))} />
              </div>
              {touched && errors.price && <div className="field-error">{errors.price}</div>}
            </div>

            <div className="field">
              <label className="field-label" htmlFor="sub-currency">Currency</label>
              <select id="sub-currency" className="input" value={form.currency} onChange={(e) => set('currency', e.target.value)}>
                {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
          </div>

          <div className="field">
            <label className="field-label" htmlFor="sub-cycle">Billing frequency *</label>
            <select id="sub-cycle" className="input" value={form.cycle} onChange={(e) => set('cycle', e.target.value as BillingCycle)}>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
              <option value="quarterly">Quarterly</option>
              <option value="semiannual">Every 6 months</option>
              <option value="yearly">Yearly</option>
            </select>
          </div>

          <div className="field">
            <label className="field-label" htmlFor="sub-next">Next payment date *</label>
            <input id="sub-next" className={`input ${touched && errors.nextPayment ? 'has-error' : ''}`} type="date" value={form.nextPayment} onChange={(e) => set('nextPayment', e.target.value)} />
            {touched && errors.nextPayment && <div className="field-error">{errors.nextPayment}</div>}
          </div>

          <div className="field">
            <label className="field-label" htmlFor="sub-start">Start date (optional)</label>
            <input id="sub-start" className={`input ${touched && errors.startDate ? 'has-error' : ''}`} type="date" value={form.startDate} onChange={(e) => set('startDate', e.target.value)} />
            {touched && errors.startDate && <div className="field-error">{errors.startDate}</div>}
          </div>

          <div className="field">
            <label className="field-label" htmlFor="sub-payment">Payment method (optional)</label>
            <input id="sub-payment" className={`input ${touched && errors.paymentMethod ? 'has-error' : ''}`} placeholder="e.g. Visa ending 4242" maxLength={60} value={form.paymentMethod} onChange={(e) => set('paymentMethod', e.target.value)} />
            {touched && errors.paymentMethod ? <div className="field-error">{errors.paymentMethod}</div> : <div className="field-hint">A label only. Never enter full card numbers or security codes.</div>}
          </div>

          <div className="field">
            <label className="field-label" htmlFor="sub-cat">Category</label>
            <select id="sub-cat" className="input" value={form.category} onChange={(e) => set('category', e.target.value)}>
              {categoryOptions.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>

          <div className="field">
            <label className="field-label" htmlFor="sub-status">Status</label>
            <select id="sub-status" className="input" value={form.status} onChange={(e) => set('status', e.target.value as Subscription['status'])}>
              <option value="active">Active</option>
              <option value="paused">Paused</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>

          <div className="field span-2">
            <label className="field-label" htmlFor="sub-url">Website URL (optional)</label>
            <input id="sub-url" className={`input ${touched && errors.website ? 'has-error' : ''}`} placeholder="https://example.com" value={form.website} onChange={(e) => set('website', e.target.value)} />
            {touched && errors.website && <div className="field-error">{errors.website}</div>}
          </div>

          <div className="field span-2">
            <label className="field-label" htmlFor="sub-notes">Notes (optional)</label>
            <textarea id="sub-notes" className="input" placeholder="Plan details, billing notes..." value={form.notes} onChange={(e) => set('notes', e.target.value)} />
          </div>

          <div className="field span-2">
            <span className="field-label">Color</span>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
              {BRAND_COLORS.map((c) => (
                <button key={c} type="button" aria-label={`Choose color ${c}`} onClick={() => set('color', c)}
                  style={{ width: 26, height: 26, borderRadius: 7, background: c, border: form.color === c ? '2px solid var(--text)' : '2px solid transparent', boxShadow: form.color === c ? '0 0 0 2px var(--bg), 0 0 0 4px ' + c + '55' : 'none', cursor: 'pointer' }} />
              ))}
            </div>
          </div>
        </div>

        <div style={{ marginTop: 22 }}>
          <div className="calc-card">
            <div className="calc-item">
              <div className="calc-label">Monthly equivalent</div>
              <div className="calc-value">{formatMoney(mEq, form.currency)}</div>
              <div className="calc-note">per month</div>
            </div>
            <div className="calc-item">
              <div className="calc-label">Yearly equivalent</div>
              <div className="calc-value">{formatMoney(yEq, form.currency)}</div>
              <div className="calc-note">per year</div>
            </div>
            <div className="calc-item">
              <div className="calc-label">Billed</div>
              <div className="calc-value" style={{ fontSize: '1rem', fontWeight: 600, marginTop: 4 }}>{formatMoney(priceNum, form.currency)} {cycleShort(form.cycle)}</div>
              <div className="calc-note">as entered</div>
            </div>
          </div>
        </div>
      </form>
    </Modal>
  );
}

