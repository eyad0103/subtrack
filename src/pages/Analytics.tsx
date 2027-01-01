import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useStore } from '../store/store';
import { Icon } from '../components/Icons';
import { ServiceIcon } from '../components/ServiceIcon';
import { EmptyBlock } from './Dashboard';
import {
  formatMoney, formatMoneyCompact, monthlyEquivalent, yearlyEquivalent, cycleLabel,
  monthlyTotalsByCurrency, formatCurrencyTotals, occurrencesInMonth, type CurrencyTotal,
} from '../lib/format';
import { PIE_COLORS } from '../lib/analytics';

import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  PieChart, Pie, Cell,
} from 'recharts';

export function AnalyticsPage() {
  const { state } = useStore();
  const nav = useNavigate();
  const s = state.settings;
  const subs = state.subscriptions;

  const active = useMemo(() => subs.filter((x) => x.status === 'active'), [subs]);
  const activePrimary = useMemo(() => active.filter((x) => x.currency === s.currency), [active, s.currency]);
  const monthly = activePrimary.reduce((sum, x) => sum + monthlyEquivalent(x.price, x.cycle), 0);
  const yearly = monthly * 12;
  const allTotals = monthlyTotalsByCurrency(subs);
  const others: CurrencyTotal[] = allTotals.filter((t) => t.currency !== s.currency);
  const excludedCount = active.length - activePrimary.length;

  const byCategory = useMemo(() => {
    const map = new Map<string, number>();
    for (const sub of activePrimary) {
      map.set(sub.category, (map.get(sub.category) || 0) + monthlyEquivalent(sub.price, sub.cycle));
    }
    return [...map.entries()]
      .map(([name, value]) => ({ name, value: Math.round(value * 100) / 100 }))
      .sort((a, b) => b.value - a.value);
  }, [activePrimary]);

  const topExpensive = useMemo(
    () => [...activePrimary].sort((a, b) => monthlyEquivalent(b.price, b.cycle) - monthlyEquivalent(a.price, a.cycle)).slice(0, 6),
    [activePrimary],
  );

  const projection = useMemo(() => {
    const now = new Date();
    return Array.from({ length: 12 }, (_, i) => {
      const d = new Date(now.getFullYear(), now.getMonth() + i, 1);
      const amount = activePrimary.reduce(
        (sum, sub) => sum + occurrencesInMonth(sub, d.getFullYear(), d.getMonth()).length * sub.price,
        0,
      );
      return {
        name: d.toLocaleDateString('en-US', { month: 'short' }),
        amount: Math.round(amount * 100) / 100,
      };
    });
  }, [activePrimary]);

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Analytics</h1>
          <p className="page-subtitle">Understand how your spending is distributed.</p>
        </div>
        <div className="page-actions">
          <span className="pill pill-active" title="Reporting currency">{s.currency}</span>
        </div>
      </div>

      {active.length === 0 ? (
        <div className="panel"><EmptyBlock icon={<Icon.Analytics width={22} height={22} />} title="Nothing to analyze yet" desc="Add active subscriptions to unlock spending insights." actionLabel="Add subscription" onAction={() => nav('/subscriptions/new')} /></div>
      ) : (
        <>
          {excludedCount > 0 && (
            <div className="notice notice-info" style={{ marginBottom: 20 }}>
              Reports are shown in {s.currency}. {excludedCount} active subscription{excludedCount === 1 ? ' is' : 's are'} in another currency and excluded from charts so unlike currencies are never added together.
              {others.length > 0 && <> Other currencies: <strong style={{ color: 'var(--text)' }}>{formatCurrencyTotals(others, s.currency)}</strong>/mo.</>}
            </div>
          )}

          <div className="stats-grid">
            <div className="stat-card">
              <div className="stat-top"><span className="stat-label">Monthly spend</span><span className="stat-icon"><Icon.TrendUp width={16} height={16} /></span></div>
              <div className="stat-value">{formatMoney(monthly, s.currency)}</div>
              <div className="stat-meta"><span className="muted">monthly-normalized across {activePrimary.length} active subscription{activePrimary.length === 1 ? '' : 's'}</span></div>
            </div>
            <div className="stat-card">
              <div className="stat-top"><span className="stat-label">Yearly equivalent</span><span className="stat-icon neutral"><Icon.Calendar width={16} height={16} /></span></div>
              <div className="stat-value">{formatMoney(yearly, s.currency)}</div>
              <div className="stat-meta"><span className="muted">at your current monthly rate</span></div>
            </div>
            <div className="stat-card">
              <div className="stat-top"><span className="stat-label">Highest monthly cost</span><span className="stat-icon warn"><Icon.Analytics width={16} height={16} /></span></div>
              <div className="stat-value">{topExpensive[0] ? formatMoney(monthlyEquivalent(topExpensive[0].price, topExpensive[0].cycle), topExpensive[0].currency) : '—'}</div>
              <div className="stat-meta"><span className="muted">{topExpensive[0]?.name || '—'}</span></div>
            </div>
            <div className="stat-card">
              <div className="stat-top"><span className="stat-label">Categories</span><span className="stat-icon neutral"><Icon.Filter width={16} height={16} /></span></div>
              <div className="stat-value">{byCategory.length}</div>
              <div className="stat-meta"><span className="muted">active spending groups</span></div>
            </div>
          </div>

          <div className="panel-grid">
            <div className="panel">
              <div className="panel-header">
                <div>
                  <h2 className="panel-title">Spending by category</h2>
                  <p className="panel-sub">Monthly equivalent per category in {s.currency}.</p>
                </div>
              </div>
              <div className="panel-body">
                {byCategory.length > 0 ? (
                  <div style={{ display: 'flex', gap: 24, alignItems: 'center', flexWrap: 'wrap' }}>
                    <div style={{ width: 220, height: 220, flexShrink: 0, margin: '0 auto' }}>
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie data={byCategory} dataKey="value" nameKey="name" innerRadius={70} outerRadius={102} paddingAngle={3} strokeWidth={0}>
                            {byCategory.map((_, i) => <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />)}
                          </Pie>
                          <Tooltip content={<Tip currency={s.currency} suffix="/mo" />} />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                    <div className="chart-legend" style={{ flex: 1, minWidth: 180 }}>
                      {byCategory.map((c, i) => {
                        const pct = monthly > 0 ? Math.round((c.value / monthly) * 100) : 0;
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
                ) : null}
              </div>
            </div>

            <div className="panel">
              <div className="panel-header">
                <div>
                  <h2 className="panel-title">Projected charges</h2>
                  <p className="panel-sub">Scheduled {s.currency} payments over the next 12 months, based on each next payment date and billing frequency.</p>
                </div>
              </div>
              <div className="panel-body">
                <div className="chart-wrap-sm">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={projection} margin={{ top: 10, right: 8, left: -12, bottom: 0 }}>
                      <CartesianGrid stroke="var(--border)" strokeDasharray="4 4" vertical={false} />
                      <XAxis dataKey="name" tick={{ fill: 'var(--text-muted)', fontSize: 11 }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fill: 'var(--text-muted)', fontSize: 11 }} axisLine={false} tickLine={false} tickFormatter={(v) => formatMoneyCompact(v, s.currency)} width={58} />
                      <Tooltip content={<Tip currency={s.currency} />} cursor={{ fill: 'rgba(127,127,127,0.08)' }} />
                      <Bar dataKey="amount" fill="#7AE2C6" radius={[4, 4, 0, 0]} maxBarSize={28} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          </div>

          <div className="panel-grid-equal">
            <div className="panel">
              <div className="panel-header">
                <div>
                  <h2 className="panel-title">Largest subscriptions</h2>
                  <p className="panel-sub">Ranked by monthly equivalent.</p>
                </div>
              </div>
              <div className="panel-body flush">
                <div className="table-wrap">
                  <table className="table" style={{ minWidth: 0 }}>
                    <thead><tr><th>Subscription</th><th>Billing</th><th className="cell-right">Monthly</th><th className="cell-right">Yearly</th></tr></thead>
                    <tbody>
                      {topExpensive.map((sub) => (
                        <tr key={sub.id}>
                          <td>
                            <div className="sub-cell">
                              <ServiceIcon sub={sub} />
                              <span className="sub-name">{sub.name}</span>
                            </div>
                          </td>
                          <td className="cell-muted">{cycleLabel(sub.cycle)}</td>
                          <td className="cell-right cell-num" style={{ fontWeight: 600 }}>{formatMoney(monthlyEquivalent(sub.price, sub.cycle), sub.currency)}</td>
                          <td className="cell-right cell-num cell-muted">{formatMoney(yearlyEquivalent(sub.price, sub.cycle), sub.currency)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            <div className="panel">
              <div className="panel-header">
                <div>
                  <h2 className="panel-title">Price comparison</h2>
                  <p className="panel-sub">Relative share of your monthly {s.currency} spend.</p>
                </div>
              </div>
              <div className="panel-body">
                <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                  {topExpensive.map((sub) => {
                    const m = monthlyEquivalent(sub.price, sub.cycle);
                    const pct = monthly > 0 ? (m / monthly) * 100 : 0;
                    return (
                      <div key={sub.id}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', marginBottom: 6 }}>
                          <span style={{ color: 'var(--text)', fontWeight: 600 }}>{sub.name}</span>
                          <span className="muted">{formatMoney(m, sub.currency)} · {pct.toFixed(1)}%</span>
                        </div>
                        <div style={{ height: 6, borderRadius: 3, background: 'var(--bg-hover)', overflow: 'hidden' }}>
                          <div style={{ height: '100%', width: `${pct}%`, background: sub.color, borderRadius: 3 }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function Tip({ active, payload, label, currency, suffix = '' }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-strong)', borderRadius: 8, padding: '10px 12px', boxShadow: 'var(--shadow-lg)' }}>
      {label && <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 4 }}>{label}</div>}
      <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text)' }}>{formatMoney(payload[0].value, currency)}{suffix}</div>
    </div>
  );
}
