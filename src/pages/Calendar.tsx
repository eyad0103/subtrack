import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useStore } from '../store/store';
import { Icon } from '../components/Icons';
import { ServiceIcon } from '../components/ServiceIcon';
import { EmptyBlock } from './Dashboard';
import {
  formatMoney, occurrencesInMonth, monthLabel, todayISO, formatDate, relativeDay, formatMoneyCompact, toISODate,
  formatCurrencyTotals, type CurrencyTotal,
} from '../lib/format';
import type { Subscription } from '../lib/types';

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

interface DayPayment { sub: Subscription; date: string; }

export function CalendarPage() {
  const { state } = useStore();
  const nav = useNavigate();
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth());
  const [selected, setSelected] = useState<string>(todayISO());

  const s = state.settings;
  const active = state.subscriptions.filter((x) => x.status === 'active');

  const byDay = useMemo(() => {
    const map = new Map<string, DayPayment[]>();
    for (const sub of active) {
      for (const date of occurrencesInMonth(sub, year, month)) {
        const list = map.get(date) || [];
        list.push({ sub, date });
        map.set(date, list);
      }
    }
    for (const list of map.values()) list.sort((a, b) => b.sub.price - a.sub.price);
    return map;
  }, [active, year, month]);

  const monthPayments = useMemo(() => [...byDay.values()].flat().sort((a, b) => a.date.localeCompare(b.date)), [byDay]);
  const monthTotals = useMemo(() => sumByCurrency(monthPayments), [monthPayments]);

  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: { date: string; day: number; outside: boolean }[] = [];
  for (let i = firstDay - 1; i >= 0; i--) {
    const d = new Date(year, month, -i);
    cells.push({ date: iso(d), day: d.getDate(), outside: true });
  }
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({ date: iso(new Date(year, month, d)), day: d, outside: false });
  }
  while ((cells.length % 7) !== 0 || cells.length < 42) {
    const d = new Date(year, month, cells.length - firstDay + 1);
    cells.push({ date: iso(d), day: d.getDate(), outside: true });
  }

  const selectedItems = byDay.get(selected) || [];
  const selectedTotals = sumByCurrency(selectedItems);

  const shift = (delta: number) => {
    const d = new Date(year, month + delta, 1);
    setYear(d.getFullYear());
    setMonth(d.getMonth());
    setSelected(iso(d));
  };
  const goToday = () => {
    const d = new Date();
    setYear(d.getFullYear());
    setMonth(d.getMonth());
    setSelected(todayISO());
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Calendar</h1>
          <p className="page-subtitle">See what’s coming up and when.</p>
        </div>
        <div className="page-actions">
          <button className="btn btn-secondary btn-sm" onClick={goToday}>Today</button>
          <button className="btn btn-primary" onClick={() => nav('/subscriptions/new')}>
            <Icon.Plus /><span>Add subscription</span>
          </button>
        </div>
      </div>

      {active.length === 0 && (
        <div className="notice notice-info" style={{ marginBottom: 20 }}>
          You have no active subscriptions. Add one to see upcoming payments on the calendar.
        </div>
      )}

      <div className="cal-layout">
        <div className="panel">
          <div className="panel-body">
            <div className="cal-header">
              <div className="cal-nav">
                <button className="btn-icon" aria-label="Previous month" onClick={() => shift(-1)}><Icon.ChevronLeft /></button>
                <button className="btn-icon" aria-label="Next month" onClick={() => shift(1)}><Icon.ChevronRight /></button>
              </div>
              <div className="cal-month">{monthLabel(year, month)}</div>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                {monthPayments.length} payment{monthPayments.length === 1 ? '' : 's'} · <strong style={{ color: 'var(--text)' }}>{formatCurrencyTotals(monthTotals, s.currency)}</strong>
              </div>
            </div>
            {active.length > 0 && (
              <div className="cal-legend" aria-label="Subscription colors">
                <span className="cal-legend-title">Subscription colors</span>
                <div className="cal-legend-items">
                  {active.map((sub) => (
                    <span className="cal-legend-item" key={sub.id} title={sub.name}>
                      <span className="cal-pill-dot" aria-hidden="true" style={{ background: sub.color }} />
                      <span>{sub.name}</span>
                    </span>
                  ))}
                </div>
              </div>
            )}
            <div className="cal-grid">
              {DOW.map((d) => <div className="cal-dow" key={d}>{d}</div>)}
              {cells.map((c) => {
                const items = byDay.get(c.date) || [];
                return (
                  <button
                    key={c.date}
                    className={`cal-cell ${c.outside ? 'outside' : ''} ${c.date === todayISO() ? 'today' : ''} ${c.date === selected ? 'selected' : ''}`}
                    onClick={() => { setSelected(c.date); if (c.outside) { const d = new Date(c.date + 'T00:00:00'); setYear(d.getFullYear()); setMonth(d.getMonth()); } }}
                    aria-label={`${formatDate(c.date)}, ${items.length} payment${items.length === 1 ? '' : 's'}${items.length > 0 ? ': ' + items.map((p) => p.sub.name).join(', ') : ''}`}
                    aria-pressed={c.date === selected}
                  >
                    <span className="cal-day-num">{c.day}</span>
                    <div className="cal-pills">
                      {items.slice(0, 2).map((p) => (
                        <div className="cal-pill" key={p.sub.id} title={`${p.sub.name} · ${formatMoney(p.sub.price, p.sub.currency)}`}>
                          <span className="cal-pill-dot" aria-hidden="true" style={{ background: p.sub.color }} />
                          <span className="cal-pill-name">{p.sub.name}</span>
                          <span className="cal-pill-amount">{formatMoneyCompact(p.sub.price, p.sub.currency)}</span>
                        </div>
                      ))}
                      {items.length > 2 && <div className="cal-more">+{items.length - 2} more</div>}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="panel">
          <div className="day-detail">
            <div className="day-detail-date">{selected === todayISO() ? 'Today' : new Date(selected + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'long' })}</div>
            <div className="day-detail-title">{formatDate(selected)}</div>
            <div className="day-detail-sub">
              {selectedItems.length > 0
                ? `${selectedItems.length} scheduled payment${selectedItems.length === 1 ? '' : 's'}`
                : 'No payments scheduled'}
            </div>
            {selectedItems.length > 0 ? (
              <div className="day-list">
                {selectedItems.map((p) => (
                  <div className="day-item" key={p.sub.id}>
                    <ServiceIcon sub={p.sub} />
                    <div className="day-item-info">
                      <div className="day-item-name">{p.sub.name}</div>
                      <div className="day-item-meta">{p.sub.category} · {relativeDay(p.date)}</div>
                    </div>
                    <div className="day-item-amount">{formatMoney(p.sub.price, p.sub.currency)}</div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="day-empty">No payments are scheduled for {formatDate(selected)}.</div>
            )}
            {selectedItems.length > 0 && (
              <div className="day-total">
                <span className="day-total-label">Total for this day</span>
                <span className="day-total-value">{formatCurrencyTotals(selectedTotals, s.currency)}</span>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="panel" style={{ marginBottom: 24 }}>
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Scheduled payments</h2>
            <p className="panel-sub">Active subscription charges in {monthLabel(year, month)}.</p>
          </div>
        </div>
        <div className="panel-body flush">
          {monthPayments.length > 0 ? (
            <div className="table-wrap">
              <table className="table" style={{ minWidth: 0 }}>
                <thead><tr><th>Date</th><th>Subscription</th><th>Category</th><th className="cell-right">Amount</th></tr></thead>
                <tbody>
                  {monthPayments.slice(0, 12).map((p) => (
                    <tr key={p.sub.id + p.date}>
                      <td className="cell-muted">{formatDate(p.date)} <span className="soft" style={{ marginLeft: 6, fontSize: '0.733rem' }}>{relativeDay(p.date)}</span></td>
                      <td>
                        <div className="sub-cell">
                          <ServiceIcon sub={p.sub} />
                          <span className="sub-name">{p.sub.name}</span>
                        </div>
                      </td>
                      <td className="cell-muted">{p.sub.category}</td>
                      <td className="cell-right cell-num" style={{ fontWeight: 600 }}>{formatMoney(p.sub.price, p.sub.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyBlock icon={<Icon.Calendar width={22} height={22} />} title="No payments this month" desc="Switch months or add a subscription to see scheduled payments." />
          )}
        </div>
      </div>
    </div>
  );
}

function iso(d: Date): string {
  return toISODate(d);
}

function sumByCurrency(items: DayPayment[]): CurrencyTotal[] {
  const map = new Map<string, number>();
  for (const p of items) map.set(p.sub.currency, (map.get(p.sub.currency) || 0) + p.sub.price);
  return [...map.entries()].map(([currency, amount]) => ({ currency, amount }));
}
