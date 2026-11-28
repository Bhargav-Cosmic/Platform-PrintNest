import React, { useState, useEffect, useCallback } from 'react';
import {
  Tag, Plus, Trash2, Edit3, CheckCircle2, AlertCircle, RefreshCw,
  Calendar, Eye, EyeOff, Power
} from 'lucide-react';

const EMPTY_FORM = {
  code: '',
  title: '',
  discount_type: 'percent',
  discount_value: '10',
  max_discount: '',
  min_order_amount: '0',
  applies_to: 'all',
  usage_limit: '',
  expires_at: '',
  enabled: true,
  show_to_customers: true,
};

export default function ShopCouponsManager({ shopId, authHeaders }) {
  const [coupons, setCoupons] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);

  const loadCoupons = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/admin/coupons?shop_id=${encodeURIComponent(shopId || 'shop_smart_print')}`, {
        headers: authHeaders,
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message || 'Could not load coupons.');
      setCoupons(Array.isArray(json.data) ? json.data : []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [shopId]);

  useEffect(() => {
    void loadCoupons();
  }, [loadCoupons]);

  const resetForm = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    setSuccessMsg('');
    try {
      const payload = {
        shop_id: shopId,
        code: form.code.trim().toUpperCase(),
        title: form.title.trim(),
        discount_type: form.discount_type,
        discount_value: Number(form.discount_value),
        max_discount: form.discount_type === 'percent' && form.max_discount !== '' ? Number(form.max_discount) : null,
        min_order_amount: Number(form.min_order_amount || 0),
        applies_to: form.applies_to,
        usage_limit: form.usage_limit !== '' ? Number(form.usage_limit) : null,
        expires_at: form.expires_at || null,
        enabled: form.enabled,
        show_to_customers: form.show_to_customers,
      };
      const url = editingId ? `/api/admin/coupons/${editingId}` : '/api/admin/coupons';
      const method = editingId ? 'PUT' : 'POST';
      const jsonHeaders = { 'Content-Type': 'application/json', ...(authHeaders || {}) };
      const res = await fetch(url, {
        method,
        headers: jsonHeaders,
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message || 'Could not save coupon.');
      setCoupons(Array.isArray(json.coupons) ? json.coupons : []);
      setSuccessMsg(editingId ? `Coupon ${payload.code} updated.` : `Coupon ${payload.code} created and live.`);
      resetForm();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleEnabled = async (coupon) => {
    setError('');
    setSuccessMsg('');
    try {
      const jsonHeaders = { 'Content-Type': 'application/json', ...(authHeaders || {}) };
      const res = await fetch(`/api/admin/coupons/${coupon.id}`, {
        method: 'PUT',
        headers: jsonHeaders,
        body: JSON.stringify({ shop_id: shopId, enabled: !coupon.enabled }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message || 'Could not update coupon.');
      setCoupons(Array.isArray(json.coupons) ? json.coupons : []);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleDelete = async (coupon) => {
    if (!window.confirm(`Delete coupon "${coupon.code}"?`)) return;
    setError('');
    setSuccessMsg('');
    try {
      const res = await fetch(`/api/admin/coupons/${coupon.id}?shop_id=${encodeURIComponent(shopId)}`, {
        method: 'DELETE',
        headers: authHeaders,
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message || 'Could not delete coupon.');
      setCoupons(Array.isArray(json.coupons) ? json.coupons : []);
      if (editingId === coupon.id) resetForm();
      setSuccessMsg(`Deleted coupon ${coupon.code}.`);
    } catch (err) {
      setError(err.message);
    }
  };

  const startEdit = (coupon) => {
    setEditingId(coupon.id);
    setForm({
      code: coupon.code || '',
      title: coupon.title || '',
      discount_type: coupon.discount_type || 'percent',
      discount_value: String(coupon.discount_value ?? '10'),
      max_discount: coupon.max_discount ? String(coupon.max_discount) : '',
      min_order_amount: String(coupon.min_order_amount ?? 0),
      applies_to: coupon.applies_to || 'all',
      usage_limit: coupon.usage_limit ? String(coupon.usage_limit) : '',
      expires_at: coupon.expires_at ? String(coupon.expires_at).slice(0, 10) : '',
      enabled: coupon.enabled !== false,
      show_to_customers: coupon.show_to_customers !== false,
    });
    setError('');
    setSuccessMsg('');
  };

  const activeCount = coupons.filter((c) => c.enabled !== false).length;
  const totalUses = coupons.reduce((s, c) => s + Number(c.used_count || 0), 0);

  return (
    <div className="space-y-6">
      {/* Stats Row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-xs">
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Shop Coupons</span>
          <div className="text-2xl font-black text-slate-900 mt-0.5">{coupons.length}</div>
          <span className="text-[10px] text-slate-500">configured for this shop</span>
        </div>
        <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-xs">
          <span className="text-[10px] font-bold text-emerald-600 uppercase tracking-wider block">Active Offers</span>
          <div className="text-2xl font-black text-emerald-700 mt-0.5">{activeCount}</div>
          <span className="text-[10px] text-slate-500">accepted at customer bill</span>
        </div>
        <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-xs">
          <span className="text-[10px] font-bold text-blue-600 uppercase tracking-wider block">Total Redemptions</span>
          <div className="text-2xl font-black text-blue-700 mt-0.5">{totalUses}</div>
          <span className="text-[10px] text-slate-500">applied across orders</span>
        </div>
      </div>

      {error && (
        <div role="alert" className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-800 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {successMsg && (
        <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Create / Edit Coupon Card */}
      <form onSubmit={handleSubmit} className="p-5 sm:p-6 rounded-2xl bg-white border border-slate-200 shadow-xs space-y-4">
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 border border-blue-100 flex items-center justify-center">
              <Tag className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-black text-slate-900">
                {editingId ? `Edit Coupon (${form.code})` : 'Create New Shop Coupon'}
              </h3>
              <p className="text-xs text-slate-500">
                Customers apply these codes on the Bill page for instant server-verified discounts.
              </p>
            </div>
          </div>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50"
            >
              Cancel Edit
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">Coupon Code *</label>
            <input
              type="text"
              required
              placeholder="e.g. PRINT10"
              value={form.code}
              onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono font-black uppercase"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">Offer Title / Note</label>
            <input
              type="text"
              placeholder="e.g. Student Welcome Offer"
              value={form.title}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">Applies To</label>
            <select
              value={form.applies_to}
              onChange={(e) => setForm((f) => ({ ...f, applies_to: e.target.value }))}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold bg-white"
            >
              <option value="all">All Items (Print + Products)</option>
              <option value="printing">Document Printing Only</option>
              <option value="products">Stationery Products Only</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">Discount Type</label>
            <select
              value={form.discount_type}
              onChange={(e) => setForm((f) => ({ ...f, discount_type: e.target.value }))}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold bg-white"
            >
              <option value="percent">Percentage (% OFF)</option>
              <option value="flat">Flat Amount (₹ OFF)</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">
              {form.discount_type === 'percent' ? 'Discount Percent (%) *' : 'Discount Amount (₹) *'}
            </label>
            <input
              type="number"
              min="1"
              max={form.discount_type === 'percent' ? '100' : '100000'}
              step="0.5"
              required
              value={form.discount_value}
              onChange={(e) => setForm((f) => ({ ...f, discount_value: e.target.value }))}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono font-bold"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">Min Order Amount (₹)</label>
            <input
              type="number"
              min="0"
              step="1"
              value={form.min_order_amount}
              onChange={(e) => setForm((f) => ({ ...f, min_order_amount: e.target.value }))}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono font-bold"
            />
          </div>

          {form.discount_type === 'percent' && (
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">Max Discount Cap (₹, optional)</label>
              <input
                type="number"
                min="0"
                step="1"
                placeholder="No cap"
                value={form.max_discount}
                onChange={(e) => setForm((f) => ({ ...f, max_discount: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono font-bold"
              />
            </div>
          )}

          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">Usage Limit (optional)</label>
            <input
              type="number"
              min="0"
              step="1"
              placeholder="Unlimited"
              value={form.usage_limit}
              onChange={(e) => setForm((f) => ({ ...f, usage_limit: e.target.value }))}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono font-bold"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">Expiry Date (optional)</label>
            <input
              type="date"
              value={form.expires_at}
              onChange={(e) => setForm((f) => ({ ...f, expires_at: e.target.value }))}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono font-bold"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-4 text-xs font-bold text-slate-700">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={form.enabled}
                onChange={(e) => setForm((f) => ({ ...f, enabled: e.target.checked }))}
                className="w-4 h-4 accent-blue-600 rounded"
              />
              <span>Active immediately</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={form.show_to_customers}
                onChange={(e) => setForm((f) => ({ ...f, show_to_customers: e.target.checked }))}
                className="w-4 h-4 accent-blue-600 rounded"
              />
              <span>Show clickable coupon pill on Bill page</span>
            </label>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold shadow-xs transition disabled:opacity-50"
          >
            {saving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
            <span>{saving ? 'Saving…' : editingId ? 'Update Coupon' : 'Create Coupon'}</span>
          </button>
        </div>
      </form>

      {/* Coupons List */}
      <div className="p-5 sm:p-6 rounded-2xl bg-white border border-slate-200 shadow-xs space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-black text-slate-900">Your Coupons ({coupons.length})</h3>
          <button
            type="button"
            onClick={() => void loadCoupons()}
            className="inline-flex items-center gap-1 text-xs font-bold text-slate-600 hover:text-blue-600"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

        {loading && coupons.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">Loading shop coupons…</div>
        ) : coupons.length === 0 ? (
          <div className="p-8 text-center rounded-2xl bg-slate-50 border border-dashed border-slate-200 space-y-1">
            <Tag className="w-7 h-7 text-slate-300 mx-auto" />
            <p className="text-xs font-bold text-slate-700">No coupons created yet</p>
            <p className="text-[11px] text-slate-500">Create a promo code above (e.g. PRINT10 or FLAT20) for customers to apply at checkout.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {coupons.map((coupon) => {
              const expired = coupon.expires_at && new Date(`${String(coupon.expires_at).slice(0, 10)}T23:59:59Z`).getTime() < Date.now();
              const exhausted = coupon.usage_limit && Number(coupon.used_count || 0) >= Number(coupon.usage_limit);
              const isLive = coupon.enabled !== false && !expired && !exhausted;

              return (
                <div
                  key={coupon.id}
                  className={`p-4 rounded-2xl border transition flex flex-col justify-between gap-3 ${
                    isLive ? 'bg-slate-50/70 border-slate-200' : 'bg-slate-100/70 border-slate-200 opacity-75'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2.5 py-1 rounded-lg bg-blue-600 text-white font-mono text-xs font-black tracking-wide">
                          {coupon.code}
                        </span>
                        <span className="text-xs font-extrabold text-slate-900">
                          {coupon.discount_type === 'percent' ? `${coupon.discount_value}% OFF` : `₹${coupon.discount_value} OFF`}
                        </span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${
                          isLive
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}>
                          {expired ? 'Expired' : exhausted ? 'Limit Reached' : coupon.enabled === false ? 'Paused' : 'Active'}
                        </span>
                      </div>
                      {coupon.title && (
                        <p className="text-xs font-semibold text-slate-700 mt-1.5">{coupon.title}</p>
                      )}
                      <div className="flex flex-wrap items-center gap-2 mt-1.5 text-[11px] text-slate-500">
                        <span>Scope: <strong className="text-slate-700">{coupon.applies_to === 'printing' ? 'Printing' : coupon.applies_to === 'products' ? 'Products' : 'All items'}</strong></span>
                        {Number(coupon.min_order_amount || 0) > 0 && (
                          <span>· Min ₹{coupon.min_order_amount}</span>
                        )}
                        {coupon.max_discount && (
                          <span>· Cap ₹{coupon.max_discount}</span>
                        )}
                        <span>· Used {coupon.used_count || 0}{coupon.usage_limit ? `/${coupon.usage_limit}` : ''}</span>
                        {coupon.expires_at && (
                          <span className="inline-flex items-center gap-0.5">
                            · <Calendar className="w-3 h-3" /> {String(coupon.expires_at).slice(0, 10)}
                          </span>
                        )}
                        <span className="inline-flex items-center gap-0.5">
                          · {coupon.show_to_customers !== false ? <Eye className="w-3 h-3 text-blue-600" /> : <EyeOff className="w-3 h-3" />}
                          {coupon.show_to_customers !== false ? 'Listed' : 'Hidden'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-1.5 pt-2 border-t border-slate-200/70">
                    <button
                      type="button"
                      onClick={() => void handleToggleEnabled(coupon)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-bold text-slate-700 hover:bg-slate-50"
                    >
                      <Power className="w-3 h-3" />
                      <span>{coupon.enabled === false ? 'Activate' : 'Pause'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => startEdit(coupon)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-bold text-blue-700 hover:bg-blue-50"
                    >
                      <Edit3 className="w-3 h-3" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(coupon)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-bold text-rose-600 hover:bg-rose-50"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Delete</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
