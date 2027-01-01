import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useStore } from '../store/store';
import { Icon } from '../components/Icons';
import { ConfirmDialog } from '../components/Modal';
import { useToast } from '../components/Toast';
import { ServiceIcon } from '../components/ServiceIcon';
import {
  AddSubscriptionModal, EmptyBlock, StatusPill, type SubFormData,
} from './Dashboard';
import {
  formatMoney, monthlyEquivalent, formatDate, daysUntil, relativeDay, cycleLabel, cycleShort, userRecordCount,
  monthlyTotalsByCurrency, formatCurrencyTotals,
} from '../lib/format';
import { errorMessage } from '../lib/api';
import { DEFAULT_CATEGORIES, FREE_LIMIT } from '../lib/types';
import type { SubStatus, Subscription, SubscriptionInput } from '../lib/types';

type SortKey = 'name' | 'price' | 'date' | 'created' | 'category';
type ViewMode = 'table' | 'grid';

export function SubscriptionsPage() {
  const { state, addSubscription, updateSubscription, deleteSubscription } = useStore();
  const { id } = useParams();
  const nav = useNavigate();
  const { push } = useToast();

  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<'all' | SubStatus>('all');
  const [category, setCategory] = useState('all');
  const [sort, setSort] = useState<SortKey>('date');
  const [view, setView] = useState<ViewMode>(() => (typeof window !== 'undefined' && window.matchMedia('(max-width: 700px)').matches ? 'grid' : 'table'));
  const subs = state.subscriptions;
  const s = state.settings;
  const atLimit = userRecordCount(subs) >= FREE_LIMIT;
  const [addOpen, setAddOpen] = useState(id === 'new' && !atLimit);
  const [editSub, setEditSub] = useState<Subscription | null>(() => id && id !== 'new' ? (subs.find((x) => x.id === id) || null) : null);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  const categories = [...DEFAULT_CATEGORIES, ...s.customCategories.filter((c) => !DEFAULT_CATEGORIES.includes(c as any))];

  const redirected = useRef(false);

  useEffect(() => {
    if (id === 'new' && atLimit) {
      if (!redirected.current) {
        redirected.current = true;
        nav('/settings#plan', { replace: true });
        push('Free plan limit reached. You can track up to 5 subscriptions.', 'info');
      }
    } else if (id && id !== 'new' && !editSub) {
      nav('/subscriptions', { replace: true });
    }
  }, [id, atLimit, editSub, nav, push]);

  const editForm = useMemo<SubFormData | undefined>(() => {
    if (!editSub) return undefined;
    return {
      name: editSub.name,
      price: String(editSub.price),
      currency: editSub.currency,
      cycle: editSub.cycle,
      nextPayment: editSub.nextPayment,
      startDate: editSub.startDate || '',
      category: editSub.category,
      website: editSub.website || '',
      icon: editSub.icon || '',
      paymentMethod: editSub.paymentMethod || '',
      notes: editSub.notes || '',
      status: editSub.status,
      color: editSub.color,
    };
  }, [editSub]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    let out = subs.filter((sub) => {
      if (status !== 'all' && sub.status !== status) return false;
      if (category !== 'all' && sub.category !== category) return false;
      if (q && !(`${sub.name} ${sub.category} ${sub.notes || ''}`.toLowerCase().includes(q))) return false;
      return true;
    });
    out = [...out].sort((a, b) => {
      switch (sort) {
        case 'name': return a.name.localeCompare(b.name);
        case 'price': return monthlyEquivalent(b.price, b.cycle) - monthlyEquivalent(a.price, a.cycle);
        case 'date': return a.nextPayment.localeCompare(b.nextPayment);
        case 'created': return b.createdAt.localeCompare(a.createdAt);
        case 'category': return a.category.localeCompare(b.category) || a.name.localeCompare(b.name);
      }
    });
    return out;
  }, [subs, query, status, category, sort]);

  const closeAdd = () => { setAddOpen(false); if (id === 'new') nav('/subscriptions'); };
  const closeEdit = () => { setEditSub(null); if (id && id !== 'new') nav('/subscriptions'); };

  const handleAdd = async (data: SubscriptionInput) => {
    const created = await addSubscription(data);
    push(`${created.name} added.`);
    closeAdd();
  };

  const handleEdit = async (data: SubscriptionInput) => {
    if (!editSub) return;
    const updated = await updateSubscription({ ...editSub, ...data });
    push(`${updated.name} updated.`);
    closeEdit();
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    const sub = subs.find((x) => x.id === deleteId);
    try {
      await deleteSubscription(deleteId);
      push(`${sub?.name || 'Subscription'} deleted.`);
      setDeleteId(null);
    } catch (err) {
      push(errorMessage(err, 'Could not delete this subscription. Please try again.'), 'error');
      throw err;
    }
  };

  const target = subs.find((x) => x.id === deleteId);
  const hasFilters = query || status !== 'all' || category !== 'all';

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Subscriptions</h1>
          <p className="page-subtitle">Manage and track every recurring commitment.</p>
        </div>
        <div className="page-actions">
          <button className="btn btn-primary" onClick={() => {
            if (atLimit) { nav('/settings#plan'); push('Free plan limit reached. You can track up to 5 subscriptions.', 'info'); return; }
            setAddOpen(true);
          }}>
            <Icon.Plus />
            <span>Add subscription</span>
          </button>
        </div>
      </div>

      <div className="filter-bar" style={{ marginBottom: 16 }}>
        <div className="search-input-wrap">
          <span className="search-icon"><Icon.Search /></span>
          <input className="input" placeholder="Search subscriptions..." aria-label="Search subscriptions" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <select className="input filter-select" aria-label="Filter by category" value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="all">All categories</option>
          {categories.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <select className="input filter-select" aria-label="Sort by" value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
          <option value="date">Sort: Next payment</option>
          <option value="price">Sort: Price (high-low)</option>
          <option value="name">Sort: Name (A-Z)</option>
          <option value="category">Sort: Category (A-Z)</option>
          <option value="created">Sort: Recently added</option>
        </select>
        <div className="filter-spacer" />
        <div className="seg" role="group" aria-label="Filter by status">
          {(['all', 'active', 'paused', 'cancelled'] as const).map((st) => (
            <button key={st} className={`seg-btn ${status === st ? 'active' : ''}`} onClick={() => setStatus(st)}>
              {st === 'all' ? 'All' : st.charAt(0).toUpperCase() + st.slice(1)}
            </button>
          ))}
        </div>
        <div className="view-toggle" role="group" aria-label="View mode">
          <button className={`view-btn ${view === 'table' ? 'active' : ''}`} aria-label="Table view" title="Table view" onClick={() => setView('table')}><Icon.List /></button>
          <button className={`view-btn ${view === 'grid' ? 'active' : ''}`} aria-label="Grid view" title="Grid view" onClick={() => setView('grid')}><Icon.Grid /></button>
        </div>
      </div>

      <div className="panel">
        <div className="panel-header" style={{ marginBottom: 0, paddingBottom: 16 }}>
          <div>
            <h2 className="panel-title">{filtered.length} subscription{filtered.length === 1 ? '' : 's'}</h2>
            <p className="panel-sub">
              {hasFilters ? 'Filtered results' : 'All tracked subscriptions'}
              {' · '}
              {formatCurrencyTotals(monthlyTotalsByCurrency(filtered), s.currency)}/mo active
            </p>
          </div>
          {hasFilters && <button className="btn btn-ghost btn-sm" onClick={() => { setQuery(''); setStatus('all'); setCategory('all'); }}>Clear filters</button>}
        </div>
        <div className="panel-body flush">
          {filtered.length === 0 ? (
            <EmptyBlock
              icon={<Icon.Subs width={22} height={22} />}
              title={subs.length === 0 ? 'No subscriptions yet' : 'No matches'}
              desc={subs.length === 0 ? 'Add your first subscription to start tracking recurring spend.' : 'Try a different search or clear your filters.'}
              actionLabel={subs.length === 0 ? 'Add subscription' : 'Clear filters'}
              onAction={() => subs.length === 0 ? setAddOpen(true) : (setQuery(''), setStatus('all'), setCategory('all'))}
            />
          ) : view === 'table' ? (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Subscription</th>
                    <th>Category</th>
                    <th>Status</th>
                    <th>Billing</th>
                    <th>Next payment</th>
                    <th className="cell-right">Amount</th>
                    <th className="cell-right">Monthly</th>
                    <th className="cell-actions"><span className="visually-hidden">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((sub) => (
                    <tr key={sub.id}>
                      <td>
                        <div className="sub-cell">
                          <ServiceIcon sub={sub} />
                          <div style={{ minWidth: 0 }}>
                            <div className="sub-name">{sub.name}</div>
                            <div className="sub-meta">
                              {sub.website ? <a href={sub.website} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>{hostOf(sub.website)}</a> : sub.notes || '—'}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="cell-muted">{sub.category}</td>
                      <td><StatusPill status={sub.status} /></td>
                      <td className="cell-muted">{cycleLabel(sub.cycle)}</td>
                      <td className="cell-muted">
                        {sub.status === 'active' ? (
                          <>
                            {formatDate(sub.nextPayment)}
                            <span style={{ marginLeft: 8, color: daysUntil(sub.nextPayment) <= 7 ? 'var(--warn)' : 'var(--text-soft)', fontSize: '0.733rem' }}>{relativeDay(sub.nextPayment)}</span>
                          </>
                        ) : '—'}
                      </td>
                      <td className="cell-right cell-num" style={{ fontWeight: 600 }}>{formatMoney(sub.price, sub.currency)}<span className="soft" style={{ fontWeight: 400 }}>{cycleShort(sub.cycle)}</span></td>
                      <td className="cell-right cell-num cell-muted">{formatMoney(monthlyEquivalent(sub.price, sub.cycle), sub.currency)}</td>
                      <td className="cell-actions">
                        <div className="icon-actions" style={{ justifyContent: 'flex-end' }}>
                          <button className="btn-icon" aria-label={`Edit ${sub.name}`} title="Edit" onClick={() => setEditSub(sub)}><Icon.Edit /></button>
                          <button className="btn-icon" aria-label={`Delete ${sub.name}`} title="Delete" onClick={() => setDeleteId(sub.id)}><Icon.Trash /></button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="sub-grid">
              {filtered.map((sub) => (
                <div className="sub-card" key={sub.id}>
                  <div className="sub-card-top">
                    <div className="sub-card-id">
                      <ServiceIcon sub={sub} size={42} />
                      <div style={{ minWidth: 0 }}>
                        <div className="sub-card-name">{sub.name}</div>
                        <div className="sub-card-cat">{sub.category}</div>
                      </div>
                    </div>
                    <StatusPill status={sub.status} />
                  </div>
                  <div className="sub-card-price">
                    <div className="sub-card-amount">{formatMoney(sub.price, sub.currency)}<span className="sub-card-cycle">{cycleShort(sub.cycle)}</span></div>
                    <div className="sub-card-meta">{formatMoney(monthlyEquivalent(sub.price, sub.cycle), sub.currency)}/mo · {formatMoney(monthlyEquivalent(sub.price, sub.cycle) * 12, sub.currency)}/yr</div>
                  </div>
                  <div className="sub-card-foot">
                    <span className="soft" style={{ fontSize: '0.75rem' }}>
                      {sub.status === 'active' ? `Next: ${formatDate(sub.nextPayment)}` : 'Not billing'}
                    </span>
                    <div className="icon-actions">
                      <button className="btn-icon" aria-label={`Edit ${sub.name}`} title="Edit" onClick={() => setEditSub(sub)}><Icon.Edit /></button>
                      <button className="btn-icon" aria-label={`Delete ${sub.name}`} title="Delete" onClick={() => setDeleteId(sub.id)}><Icon.Trash /></button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <AddSubscriptionModal key={addOpen ? 'add-open' : 'add-closed'} open={addOpen} onClose={closeAdd} onAdd={handleAdd} />
      <AddSubscriptionModal key={editSub?.id || 'edit-none'} open={!!editSub} initial={editForm} submitLabel="Save changes" onClose={closeEdit} onAdd={handleEdit} />
      <ConfirmDialog
        open={!!deleteId}
        title="Delete subscription?"
        message={`Are you sure you want to delete ${target?.name || 'this subscription'}? This cannot be undone.`}
        onConfirm={handleDelete}
        onClose={() => setDeleteId(null)}
      />
    </div>
  );
}

function hostOf(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; }
}

