import React, { useState, useEffect, useCallback } from 'react';
import { RefreshCw, Plus, CheckCircle2, ShieldAlert } from 'lucide-react';

export default function SuperAdminSubscriptionsTab({ authHeaders = {} }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [editingPlan, setEditingPlan] = useState(null);

  const loadOverview = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/super-admin/subscriptions/overview', { headers: authHeaders });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.message || 'Unable to load subscription overview.');
      setData(json.data);
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const handleSavePlan = async (e) => {
    e.preventDefault();
    if (!editingPlan?.name) return;
    try {
      const res = await fetch('/api/super-admin/subscriptions/plans', {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify(editingPlan)
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.message || 'Failed to save plan.');
      setNotice(`Plan "${editingPlan.name}" saved.`);
      setEditingPlan(null);
      await loadOverview();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleShopAction = async (shopId, action, extra = {}) => {
    const reason = window.prompt(`Reason for "${action}" on ${shopId} (min 8 chars):`);
    if (!reason || reason.trim().length < 8) return;
    try {
      const res = await fetch(`/api/super-admin/subscriptions/shops/${shopId}`, {
        method: 'PATCH',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, reason: reason.trim(), ...extra })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.message || 'Action failed.');
      setNotice(`Updated ${shopId} (${action}).`);
      await loadOverview();
    } catch (err) {
      setError(err.message);
    }
  };

  if (loading) return <div className="p-8 text-center text-sm text-slate-500">Loading Super Admin Subscriptions...</div>;

  const m = data?.metrics || {};
  const featuresCatalog = data?.features_catalog || [];

  return (
    <div className="space-y-6">
      {error && <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-800">{error}</div>}
      {notice && <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">{notice}</div>}

      {/* Metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {[
          { label: 'Total Shops', val: m.total_shops ?? 0 },
          { label: 'Active Paid', val: m.active_subscriptions ?? 0 },
          { label: 'Trialing', val: m.trial_subscriptions ?? 0 },
          { label: 'Expired / Cancelled', val: (m.expired_subscriptions ?? 0) + (m.cancelled_subscriptions ?? 0) },
          { label: 'MRR (Monthly)', val: `₹${m.mrr_inr ?? 0}` }
        ].map(card => (
          <div key={card.label} className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="text-[11px] font-bold text-slate-500">{card.label}</div>
            <div className="text-xl font-black text-slate-900 mt-1">{card.val}</div>
          </div>
        ))}
      </div>

      {/* Plans & Feature Matrix */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-black text-slate-900">Subscription Plans &amp; Feature Entitlements</h3>
          <div className="flex gap-2">
            <button type="button" onClick={loadOverview} className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-bold inline-flex items-center gap-1">
              <RefreshCw className="w-3.5 h-3.5" /> Refresh
            </button>
            <button
              type="button"
              onClick={() => setEditingPlan({ name: '', description: '', priceMonthly: 0, priceYearly: 0, planType: 'custom', visibility: 'public', maxOrders: 100, maxPrinters: 2, maxAgents: 1, isActive: true, featureEntitlements: {} })}
              className="px-3 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-bold inline-flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" /> New Plan
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {(data?.plans || []).map((plan) => (
            <div key={plan.name} className="rounded-xl border border-slate-200 p-3.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-black text-sm text-slate-900">{plan.name}</span>
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${plan.isActive !== false ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>
                  {plan.isActive !== false ? 'Active' : 'Inactive'}
                </span>
              </div>
              <div className="text-xs font-bold text-slate-700">₹{plan.priceMonthly}/mo · ₹{plan.priceYearly || plan.priceMonthly * 10}/yr</div>
              <div className="text-[11px] text-slate-500">
                Printers: {plan.maxPrinters == null || plan.maxPrinters >= 999 ? '∞' : plan.maxPrinters} · Xerox: {plan.maxXerox == null || plan.maxXerox >= 999 ? '∞' : plan.maxXerox} · Jobs: {plan.maxOrders == null || plan.maxOrders >= 999999 ? '∞' : plan.maxOrders}
              </div>
              <button
                type="button"
                onClick={() => setEditingPlan({ ...plan })}
                className="w-full py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-indigo-700 hover:bg-indigo-50"
              >
                Edit Limits &amp; Features
              </button>
            </div>
          ))}
        </div>

        {editingPlan && (
          <form onSubmit={handleSavePlan} className="rounded-2xl border border-indigo-200 bg-indigo-50/50 p-4 space-y-3">
            <div className="text-sm font-black text-slate-900">Configure Plan: {editingPlan.name || 'New Plan'}</div>
            <div className="grid grid-cols-2 sm:grid-cols-6 gap-3 text-xs">
              <input value={editingPlan.name} onChange={e => setEditingPlan({ ...editingPlan, name: e.target.value })} placeholder="Plan Name" className="rounded-lg border px-2.5 py-1.5 bg-white" required />
              <input type="number" value={editingPlan.priceMonthly} onChange={e => setEditingPlan({ ...editingPlan, priceMonthly: Number(e.target.value) })} placeholder="Monthly ₹" className="rounded-lg border px-2.5 py-1.5 bg-white" />
              <input type="number" value={editingPlan.priceYearly || 0} onChange={e => setEditingPlan({ ...editingPlan, priceYearly: Number(e.target.value) })} placeholder="Yearly ₹" className="rounded-lg border px-2.5 py-1.5 bg-white" />
              <input type="number" value={editingPlan.maxPrinters ?? ''} onChange={e => setEditingPlan({ ...editingPlan, maxPrinters: e.target.value === '' ? null : Number(e.target.value) })} placeholder="Max Printers" className="rounded-lg border px-2.5 py-1.5 bg-white" />
              <input type="number" value={editingPlan.maxXerox ?? ''} onChange={e => setEditingPlan({ ...editingPlan, maxXerox: e.target.value === '' ? null : Number(e.target.value) })} placeholder="Max Xerox" className="rounded-lg border px-2.5 py-1.5 bg-white" />
              <input type="number" value={editingPlan.maxOrders ?? ''} onChange={e => setEditingPlan({ ...editingPlan, maxOrders: e.target.value === '' ? null : Number(e.target.value) })} placeholder="Order Limit" className="rounded-lg border px-2.5 py-1.5 bg-white" />
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
              {featuresCatalog.map(f => {
                const checked = Boolean(editingPlan.featureEntitlements?.[f.featureKey]);
                return (
                  <label key={f.featureKey} className="flex items-center gap-1.5 bg-white rounded-lg border px-2 py-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={e => setEditingPlan({
                        ...editingPlan,
                        featureEntitlements: { ...(editingPlan.featureEntitlements || {}), [f.featureKey]: e.target.checked }
                      })}
                    />
                    <span className="truncate font-semibold">{f.displayName}</span>
                  </label>
                );
              })}
            </div>
            <div className="flex gap-2">
              <button type="submit" className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold">Save Plan</button>
              <button type="button" onClick={() => setEditingPlan(null)} className="px-4 py-2 rounded-xl border text-xs font-bold">Cancel</button>
            </div>
          </form>
        )}
      </div>

      {/* Shop Subscriptions Management */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
        <h3 className="text-base font-black text-slate-900">Shop Subscriptions</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2">Shop</th>
                <th className="py-2">Plan</th>
                <th className="py-2">Status</th>
                <th className="py-2">Actions</th>
              </tr>
            </thead>
            <tbody>
              {(data?.shop_subscriptions || []).map((row) => (
                <tr key={row.shop_id} className="border-b border-slate-100">
                  <td className="py-2 font-bold">{row.shop_name}</td>
                  <td className="py-2">{row.plan_name}</td>
                  <td className="py-2 font-bold">{row.status}</td>
                  <td className="py-2 flex flex-wrap gap-1.5">
                    <button type="button" onClick={() => handleShopAction(row.shop_id, 'reactivate', { addDays: 30 })} className="px-2 py-1 rounded bg-emerald-100 text-emerald-800 font-bold">+30d Active</button>
                    <button type="button" onClick={() => handleShopAction(row.shop_id, 'suspend')} className="px-2 py-1 rounded bg-rose-100 text-rose-800 font-bold">Suspend</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
