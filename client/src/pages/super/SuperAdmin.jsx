import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { 
  Building2, Cpu, Activity, CreditCard, 
  RefreshCw, Plus, Trash2, Eye, LogOut, ShieldCheck,
  TrendingUp, ChevronDown, ChevronUp, Search, 
  ExternalLink, X, IndianRupee, Package, Edit3, CheckCircle2, AlertCircle,
  Lock, Download
} from 'lucide-react';

import SuperAdminSubscriptionsTab from '../../components/SuperAdminSubscriptionsTab';
import PrintMeLogo from '../../components/PrintMeLogo';

export default function SuperAdmin() {
  const navigate = useNavigate();
  const [superSection, setSuperSection] = useState('overview'); // 'overview' | 'subscriptions'
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [inspectShop, setInspectShop] = useState(null);
  const [showCreateShopModal, setShowCreateShopModal] = useState(false);
  const [newShopName, setNewShopName] = useState('');
  const [newShopOwner, setNewShopOwner] = useState('');
  const [newShopEmail, setNewShopEmail] = useState('');
  const [newShopPhone, setNewShopPhone] = useState('');
  const [newShopCity, setNewShopCity] = useState('');
  const [newShopPlan, setNewShopPlan] = useState('Growth');
  const [creating, setCreating] = useState(false);

  const [editShop, setEditShop] = useState(null);
  const [savingEdit, setSavingEdit] = useState(false);

  const [loadError, setLoadError] = useState('');
  const [toast, setToast] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedShop, setExpandedShop] = useState(null);
  const [activeView, setActiveView] = useState('shops');
  const [paymentOverview, setPaymentOverview] = useState(null);
  const [unlockOrderModal, setUnlockOrderModal] = useState(null);
  const [unlockPin, setUnlockPin] = useState('');
  const [unlockError, setUnlockError] = useState('');
  const [unlockSubmitting, setUnlockSubmitting] = useState(false);
  const [docPreviewModal, setDocPreviewModal] = useState(null);

  const closeSuperDocPreview = () => {
    setDocPreviewModal((prev) => {
      if (prev?.blobUrl) {
        try { URL.revokeObjectURL(prev.blobUrl); } catch (_) {}
      }
      return null;
    });
  };

  const openSuperDocPreview = async (order, fileIndex = 0) => {
    const filesList = Array.isArray(order?.files) ? order.files : [];
    const targetFile = filesList[fileIndex] || filesList[0];
    const originalName = targetFile?.original_name || 'Document.pdf';
    setDocPreviewModal((prev) => {
      if (prev?.blobUrl) {
        try { URL.revokeObjectURL(prev.blobUrl); } catch (_) {}
      }
      return { order, fileIndex, originalName, blobUrl: '', loading: true, error: '' };
    });

    try {
      const res = await fetch(`/api/super-admin/orders/${order.id}/files/${fileIndex}/download?inline=1`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) {
        let msg = 'Could not open document preview.';
        try {
          const errJson = await res.json();
          msg = errJson.message || msg;
        } catch (_) {}
        if (res.status === 403) {
          closeSuperDocPreview();
          setUnlockOrderModal(order);
          setUnlockPin('');
          setUnlockError('');
          return;
        }
        throw new Error(msg);
      }
      const rawBlob = await res.blob();
      const ct = res.headers.get('content-type') || rawBlob.type || 'application/pdf';
      const pdfBlob = rawBlob.type === ct ? rawBlob : new Blob([rawBlob], { type: ct });
      const blobUrl = URL.createObjectURL(pdfBlob);
      setDocPreviewModal(prev => prev && prev.order?.id === order.id && prev.fileIndex === fileIndex
        ? { ...prev, blobUrl, loading: false, error: '' }
        : prev);
    } catch (err) {
      setDocPreviewModal(prev => prev && prev.order?.id === order.id
        ? { ...prev, loading: false, error: err.message || 'Document preview failed.' }
        : prev);
    }
  };

  const handleSuperUnlockOrderFile = async (e) => {
    e.preventDefault();
    if (!unlockOrderModal) return;
    const cleanPin = unlockPin.trim();
    if (!/^\d{4}$/.test(cleanPin)) {
      setUnlockError('Enter the 4-digit Access PIN shown on the customer’s Track Order screen.');
      return;
    }
    setUnlockSubmitting(true);
    setUnlockError('');
    try {
      const res = await fetch(`/api/super-admin/orders/${unlockOrderModal.id}/unlock-file`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: cleanPin })
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.message || 'Incorrect 4-digit Access PIN.');
      }
      const updatedOrder = json.data || { ...unlockOrderModal, file_access_unlocked: true };
      setInspectShop(prev => prev ? {
        ...prev,
        orders: (prev.orders || []).map(o => o.id === unlockOrderModal.id ? { ...o, ...updatedOrder, file_access_unlocked: true } : o)
      } : prev);
      showToast('Document unlocked for 10 minutes.');
      setUnlockOrderModal(null);
      setUnlockPin('');
      await openSuperDocPreview(updatedOrder, 0);
    } catch (err) {
      setUnlockError(err.message || 'Could not unlock document.');
    } finally {
      setUnlockSubmitting(false);
    }
  };

  const showToast = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3500);
  };

  const token = localStorage.getItem('printonlineqr_superadmin_token');

  const fetchSuperData = async () => {
    if (!token) { navigate('/super-admin/login'); return; }
    try {
      setLoading(true);
      const res = await fetch('/api/super-admin/overview', {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.status === 401 || res.status === 403) {
        localStorage.removeItem('printonlineqr_superadmin_token');
        navigate('/super-admin/login');
        return;
      }
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message || 'Could not load platform data.');
      setData(json.data);
      try {
        const payRes = await fetch('/api/super-admin/payments/overview', {
          headers: { Authorization: `Bearer ${token}` }
        });
        const payJson = await payRes.json();
        if (payRes.ok && payJson.success) setPaymentOverview(payJson.data);
      } catch (_) {}
      setLoadError('');
    } catch (err) {
      setLoadError(err.message || 'Could not load platform data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!token) { navigate('/super-admin/login'); return; }
    fetchSuperData();
  }, [token]);

  const handleStatusToggle = async (shopId, currentStatus) => {
    const nextStatus = currentStatus === 'active' ? 'suspended' : 'active';
    try {
      const res = await fetch(`/api/super-admin/shops/${shopId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ status: nextStatus })
      });
      const json = await res.json();
      if (res.ok && json.success) {
        showToast(`Shop status changed to ${nextStatus}.`);
        fetchSuperData();
      } else {
        showToast(json.message || 'Failed to update status', 'error');
      }
    } catch (e) { showToast('Error updating status', 'error'); }
  };

  const handlePlanChange = async (shopId, newPlan) => {
    const reason = window.prompt('Enter the reason for this manual subscription override (at least 8 characters):');
    if (!reason || reason.trim().length < 8) {
      showToast('A reason of at least 8 characters is required.', 'error');
      return;
    }
    try {
      const res = await fetch(`/api/super-admin/shops/${shopId}/plan`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ plan: newPlan, reason: reason.trim() })
      });
      const json = await res.json();
      if (res.ok && json.success) {
        showToast(`Subscription updated to ${newPlan} plan.`);
        fetchSuperData();
      } else {
        showToast(json.message || 'Failed to update plan', 'error');
      }
    } catch (e) { showToast('Failed to update plan', 'error'); }
  };

  const handleExtendTrial = async (shopId, days) => {
    try {
      const res = await fetch(`/api/super-admin/shops/${shopId}/trial`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ add_days: days, subscription_status: 'trial' })
      });
      const json = await res.json();
      if (res.ok && json.success) {
        showToast(`Extended trial by +${days} days (${json.data.trial_days_left}d total).`);
        fetchSuperData();
      } else {
        showToast(json.message || 'Error extending trial', 'error');
      }
    } catch (e) { showToast('Error extending trial', 'error'); }
  };

  const handleUpdateShop = async (e) => {
    e.preventDefault();
    if (!editShop) return;
    setSavingEdit(true);
    try {
      const res = await fetch(`/api/super-admin/shops/${editShop.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          name: editShop.name,
          owner_name: editShop.owner_name,
          email: editShop.email,
          phone: editShop.phone,
          city: editShop.city,
          address: editShop.address,
          upi_id: editShop.upi_id,
          accepting_orders: editShop.accepting_orders
        })
      });
      const json = await res.json();
      if (res.ok && json.success) {
        showToast(`Updated ${editShop.name} successfully.`);
        setEditShop(null);
        fetchSuperData();
      } else {
        showToast(json.message || 'Failed to update shop', 'error');
      }
    } catch (e) {
      showToast('Error updating shop details', 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteShop = async (shopId) => {
    if (!confirm('Are you sure you want to permanently delete this shop?')) return;
    try {
      const res = await fetch(`/api/super-admin/shops/${shopId}`, {
        method: 'DELETE', headers: { Authorization: `Bearer ${token}` }
      });
      const json = await res.json();
      if (json.success) { showToast('Shop deleted permanently.'); fetchSuperData(); }
      else showToast(json.message || 'Could not delete shop', 'error');
    } catch (e) { showToast('Error deleting shop', 'error'); }
  };

  const handleInspect = async (shopId) => {
    try {
      const res = await fetch(`/api/super-admin/shops/${shopId}/dashboard`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const json = await res.json();
      if (json.success) setInspectShop(json.data);
      else showToast(json.message || 'Error fetching shop dashboard', 'error');
    } catch (e) { showToast('Error fetching shop dashboard', 'error'); }
  };

  const handleCreateShop = async (e) => {
    e.preventDefault();
    if (data?.subscription_schema_ready === false) {
      showToast('Apply the subscription database migrations before creating shops.', 'error');
      return;
    }
    setCreating(true);
    try {
      const res = await fetch('/api/super-admin/shops', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: newShopName, owner_name: newShopOwner, email: newShopEmail, phone: newShopPhone, city: newShopCity, plan: newShopPlan })
      });
      const json = await res.json();
      if (json.success) {
        showToast('Shop created successfully!');
        setShowCreateShopModal(false);
        setNewShopName(''); setNewShopOwner(''); setNewShopEmail(''); setNewShopPhone(''); setNewShopCity('');
        fetchSuperData();
      } else showToast(json.message || 'Error creating shop', 'error');
    } catch (e) { showToast('Error creating shop', 'error'); }
    finally { setCreating(false); }
  };

  const handleLogout = async () => {
    try {
      const response = await fetch('/api/super-admin/logout', {
        method: 'POST', headers: { Authorization: `Bearer ${token}` }
      });
      if (!response.ok && response.status !== 401) throw new Error('Could not revoke session.');
    } catch (error) {
      alert('Could not confirm platform logout. The session expires automatically.');
    } finally {
      localStorage.removeItem('printonlineqr_superadmin_token');
      navigate('/super-admin/login');
    }
  };

  const filteredShops = useMemo(() => {
    const shops = data?.shops || [];
    if (!searchQuery.trim()) return shops;
    const q = searchQuery.toLowerCase();
    return shops.filter(s => 
      (s.name || '').toLowerCase().includes(q) ||
      (s.owner_name || '').toLowerCase().includes(q) ||
      (s.slug || '').toLowerCase().includes(q) ||
      (s.city || '').toLowerCase().includes(q) ||
      (s.email || '').toLowerCase().includes(q)
    );
  }, [data, searchQuery]);

  if (loading && !data) {
    return (
      <div className="min-h-screen bg-[#f8f9fb] flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin"></div>
          <p className="text-sm font-semibold text-slate-600">Loading Platform Console…</p>
        </div>
      </div>
    );
  }

  const m = data?.metrics || {};
  const shops = data?.shops || [];

  // Compute health indicators
  const healthyShops = shops.filter(s => s.status === 'active' && s.agent_connected).length;
  const needsAttention = shops.filter(s => s.status === 'active' && !s.agent_connected).length;

  return (
    <div className="min-h-screen bg-[#f8f9fb] overflow-x-hidden">
      {/* ─── Top Nav Bar ─── */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 py-2.5 sm:py-0 min-h-[68px] sm:h-16 flex items-center justify-between gap-2">
          <PrintMeLogo size="sm" subtitle="Super Admin Console" />

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button onClick={() => setShowCreateShopModal(true)} disabled={data?.subscription_schema_ready === false} title={data?.subscription_schema_ready === false ? 'Apply subscription database migrations before creating shops.' : undefined} className="h-9 px-3 sm:px-4 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 transition shadow-sm disabled:cursor-not-allowed disabled:opacity-50">
              <Plus className="w-3.5 h-3.5" />
              <span className="hidden xs:inline">Add</span> Shop
            </button>
            <button onClick={fetchSuperData} title="Refresh platform data" aria-label="Refresh platform data" className="h-9 w-9 flex items-center justify-center bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-lg transition">
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button onClick={handleLogout} title="Logout" aria-label="Logout" className="h-9 w-9 flex items-center justify-center bg-slate-100 hover:bg-red-50 text-slate-500 hover:text-red-600 rounded-lg transition">
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* ─── Inline Toast Banner ─── */}
      {toast && (
        <div className="fixed bottom-4 right-4 z-50 max-w-sm animate-in fade-in slide-in-from-bottom-2">
          <div className={`px-4 py-3 rounded-xl shadow-lg border flex items-center gap-2.5 text-xs font-bold ${
            toast.type === 'error'
              ? 'bg-red-50 border-red-200 text-red-800'
              : 'bg-emerald-50 border-emerald-200 text-emerald-800'
          }`}>
            {toast.type === 'error' ? <AlertCircle className="w-4 h-4 shrink-0" /> : <CheckCircle2 className="w-4 h-4 shrink-0" />}
            <span>{toast.message}</span>
          </div>
        </div>
      )}

      <div className="max-w-[1400px] mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-6 space-y-5 sm:space-y-6">
        {loadError && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 font-medium">{loadError}</div>
        )}
        {data?.subscription_schema_warning && (
          <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 font-medium">
            {data.subscription_schema_warning}
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSuperSection('overview')}
            className={`px-4 py-2 rounded-xl text-xs font-bold border ${superSection === 'overview' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'}`}
          >
            Platform Overview &amp; Shops
          </button>
          <button
            type="button"
            onClick={() => setSuperSection('subscriptions')}
            className={`px-4 py-2 rounded-xl text-xs font-bold border ${superSection === 'subscriptions' ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-indigo-700 border-indigo-200'}`}
          >
            Subscriptions, Plans &amp; Entitlements
          </button>
        </div>

        {superSection === 'subscriptions' && (
          <SuperAdminSubscriptionsTab
            authHeaders={{ Authorization: `Bearer ${token}` }}
          />
        )}

        {/* ─── Metric Cards (2-col on mobile, 4-col on desktop) ─── */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
          {/* Total Shops */}
          <div className="bg-white rounded-2xl border border-slate-200 p-3.5 sm:p-5 hover:shadow-md transition">
            <div className="flex items-center justify-between">
              <p className="text-[11px] sm:text-xs font-medium text-slate-500">Total Shops</p>
              <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-indigo-50 flex items-center justify-center shrink-0">
                <Building2 className="w-4 h-4 text-indigo-600" />
              </div>
            </div>
            <p className="text-2xl sm:text-3xl font-extrabold text-slate-900 mt-1.5 sm:mt-2">{m.total_shops || 0}</p>
            <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
              <span className="inline-flex items-center gap-1 text-[10px] sm:text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">{m.active_shops || 0} active</span>
              {(m.suspended_shops > 0) && <span className="inline-flex items-center gap-1 text-[10px] sm:text-[11px] font-semibold text-red-700 bg-red-50 px-2 py-0.5 rounded-full">{m.suspended_shops} suspended</span>}
            </div>
          </div>

          {/* Total Orders */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 hover:shadow-md transition">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-slate-500">Total Orders</p>
              <div className="w-9 h-9 rounded-xl bg-blue-50 flex items-center justify-center">
                <Package className="w-4 h-4 text-blue-600" />
              </div>
            </div>
            <p className="text-3xl font-extrabold text-slate-900 mt-2">{m.total_orders_processed || 0}</p>
            <p className="text-[11px] text-slate-500 mt-1.5">Across all shops</p>
          </div>

          {/* Revenue */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 hover:shadow-md transition">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-slate-500">Platform Volume</p>
              <div className="w-9 h-9 rounded-xl bg-emerald-50 flex items-center justify-center">
                <IndianRupee className="w-4 h-4 text-emerald-600" />
              </div>
            </div>
            <p className="text-3xl font-extrabold text-slate-900 mt-2">₹{m.total_platform_volume || 0}</p>
            <p className="text-[11px] text-slate-500 mt-1.5">Paid + counter orders</p>
          </div>

          {/* Online Agents */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 hover:shadow-md transition">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-slate-500">Print Agents</p>
              <div className="w-9 h-9 rounded-xl bg-amber-50 flex items-center justify-center">
                <Cpu className="w-4 h-4 text-amber-600" />
              </div>
            </div>
            <p className="text-3xl font-extrabold text-slate-900 mt-2">{m.online_agents || 0}</p>
            <div className="flex items-center gap-2 mt-1.5">
              <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">{healthyShops} healthy</span>
              {needsAttention > 0 && <span className="text-[11px] font-semibold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full">{needsAttention} offline</span>}
            </div>
          </div>
        </div>

        {/* ─── Quick Status Summary ─── */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="bg-white rounded-xl border border-slate-200 p-4 flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-emerald-100 flex items-center justify-center">
              <TrendingUp className="w-5 h-5 text-emerald-700" />
            </div>
            <div>
              <p className="text-sm font-bold text-slate-900">{m.active_subscriptions || 0} Active Subscriptions</p>
              <p className="text-xs text-slate-500">{m.trial_shops || 0} shops on free trial</p>
            </div>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-4 flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-blue-100 flex items-center justify-center">
              <Activity className="w-5 h-5 text-blue-700" />
            </div>
            <div>
              <p className="text-sm font-bold text-slate-900">{m.online_agents || 0} Live Spoolers</p>
              <p className="text-xs text-slate-500">Windows print agents connected</p>
            </div>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-4 flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-purple-100 flex items-center justify-center">
              <CreditCard className="w-5 h-5 text-purple-700" />
            </div>
            <div>
              <p className="text-sm font-bold text-slate-900">{shops.length} Merchant{shops.length !== 1 ? 's' : ''} Registered</p>
              <p className="text-xs text-slate-500">Across all locations</p>
            </div>
          </div>
        </div>

        {/* ─── View Switcher ─── */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveView('shops')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 ${
              activeView === 'shops' ? 'bg-indigo-600 text-white shadow-sm' : 'bg-white border border-slate-200 text-slate-600 hover:text-slate-900'
            }`}
          >
            <Building2 className="w-3.5 h-3.5" /> Merchant Shops ({shops.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveView('payments')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 ${
              activeView === 'payments' ? 'bg-indigo-600 text-white shadow-sm' : 'bg-white border border-slate-200 text-slate-600 hover:text-slate-900'
            }`}
          >
            <CreditCard className="w-3.5 h-3.5" /> Multi-Shop Payments & Commission
          </button>
        </div>

        {/* ─── Multi-Shop Payments & Commission Report (Zero Secrets) ─── */}
        {activeView === 'payments' && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
              {[
                { label: 'Online Collections', val: `₹${paymentOverview?.metrics?.total_online_collections_inr ?? 0}`, sub: `${paymentOverview?.metrics?.captured_count ?? 0} captured` },
                { label: 'Test vs Live', val: `₹${paymentOverview?.metrics?.test_mode_collections_inr ?? 0}`, sub: `Live: ₹${paymentOverview?.metrics?.live_mode_collections_inr ?? 0}` },
                { label: 'Accrued Commission', val: `₹${paymentOverview?.metrics?.total_commission_inr ?? 0}`, sub: 'Per subscription tier' },
                { label: 'Total Refunds', val: `₹${paymentOverview?.metrics?.total_refunded_inr ?? 0}`, sub: `${paymentOverview?.metrics?.refund_count ?? 0} refund records` },
                { label: 'Connected Shops', val: `${paymentOverview?.metrics?.connected_shops_count ?? 0} / ${paymentOverview?.metrics?.total_shops_count ?? shops.length}`, sub: `${paymentOverview?.metrics?.failed_count ?? 0} failed tx` }
              ].map(card => (
                <div key={card.label} className="bg-white rounded-2xl border border-slate-200 p-4">
                  <p className="text-[11px] font-semibold text-slate-500">{card.label}</p>
                  <p className="text-xl font-black text-slate-900 mt-1">{card.val}</p>
                  <p className="text-[10px] text-slate-500 mt-0.5">{card.sub}</p>
                </div>
              ))}
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100">
                <h3 className="text-sm font-bold text-slate-900">Shop-Wise Gateway Status & Commission Breakdown</h3>
                <p className="text-xs text-slate-500">Secrets are encrypted per shop and never visible to Super Admin.</p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Shop</th>
                      <th className="px-4 py-2.5">Plan</th>
                      <th className="px-4 py-2.5">Mode & Key ID</th>
                      <th className="px-4 py-2.5">Gateway</th>
                      <th className="px-4 py-2.5">Online / Counter</th>
                      <th className="px-4 py-2.5">Gross</th>
                      <th className="px-4 py-2.5">Commission</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(paymentOverview?.shops || []).map(row => (
                      <tr key={row.shop_id}>
                        <td className="px-4 py-2.5 font-bold text-slate-900">{row.shop_name}</td>
                        <td className="px-4 py-2.5 text-slate-600">{row.subscription_plan}</td>
                        <td className="px-4 py-2.5 font-mono text-[11px] text-slate-600">
                          <span className="uppercase font-bold mr-1.5">{row.active_mode}</span>
                          {row.key_id_masked || 'Not configured'}
                        </td>
                        <td className="px-4 py-2.5">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            row.connected ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'
                          }`}>
                            {row.connected ? 'Connected' : 'Not connected'}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-[11px]">
                          Online: <strong>{row.pay_online_enabled ? 'ON' : 'OFF'}</strong> • Counter: <strong>{row.pay_at_counter_enabled ? 'ON' : 'OFF'}</strong>
                        </td>
                        <td className="px-4 py-2.5 font-bold text-slate-900">₹{row.gross_collections_inr}</td>
                        <td className="px-4 py-2.5 font-bold text-indigo-700">₹{row.accrued_commission_inr}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100">
                <h3 className="text-sm font-bold text-slate-900">Recent Gateway Transactions Across Platform</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Shop</th>
                      <th className="px-4 py-2.5">Order ID</th>
                      <th className="px-4 py-2.5">Mode</th>
                      <th className="px-4 py-2.5">Amount</th>
                      <th className="px-4 py-2.5">Commission</th>
                      <th className="px-4 py-2.5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(paymentOverview?.recent_transactions || []).slice(0, 20).map(tx => (
                      <tr key={tx.id}>
                        <td className="px-4 py-2.5 font-semibold text-slate-800">{tx.shop_name}</td>
                        <td className="px-4 py-2.5 font-mono text-[11px]">{tx.order_id}</td>
                        <td className="px-4 py-2.5 uppercase font-bold text-[10px]">{tx.mode}</td>
                        <td className="px-4 py-2.5 font-bold">₹{tx.amount_inr}</td>
                        <td className="px-4 py-2.5 text-indigo-700">₹{tx.platform_commission_amount}</td>
                        <td className="px-4 py-2.5 capitalize">{tx.status}</td>
                      </tr>
                    ))}
                    {(paymentOverview?.recent_transactions || []).length === 0 && (
                      <tr><td colSpan={6} className="px-4 py-6 text-center text-slate-400">No online gateway transactions recorded yet.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ─── Shops List ─── */}
        {activeView === 'shops' && <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          {/* Header */}
          <div className="px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900">Merchant Shops</h3>
              <p className="text-xs text-slate-500">{shops.length} shop{shops.length !== 1 ? 's' : ''} registered on the platform</p>
            </div>
            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search shops, owners, cities…"
                className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs placeholder-slate-400 focus:bg-white focus:border-indigo-400 focus:outline-none transition"
              />
            </div>
          </div>

          {/* Shop Cards - Mobile-Friendly List */}
          <div className="divide-y divide-slate-100">
            {filteredShops.length === 0 ? (
              <div className="p-8 text-center">
                <Building2 className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                <p className="text-sm font-semibold text-slate-600">No shops found</p>
                <p className="text-xs text-slate-400 mt-1">{searchQuery ? 'Try a different search' : 'Add your first merchant shop'}</p>
              </div>
            ) : filteredShops.map((shop) => {
              const isExpanded = expandedShop === shop.id;
              return (
                <div key={shop.id} className="hover:bg-slate-50/50 transition">
                  {/* Main Row */}
                  <div className="px-5 py-4 flex items-center gap-4">
                    {/* Shop Icon */}
                    <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 font-bold text-sm ${
                      shop.status === 'active' ? 'bg-indigo-100 text-indigo-700' : 'bg-red-100 text-red-700'
                    }`}>
                      {(shop.name || '?')[0].toUpperCase()}
                    </div>

                    {/* Info */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-bold text-slate-900 truncate">{shop.name}</span>
                        <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full uppercase ${
                          shop.status === 'active' ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-700'
                        }`}>{shop.status}</span>
                        {shop.agent_connected && (
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 flex items-center gap-1">
                            <span className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-pulse"></span> Agent Online
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5 truncate">
                        {shop.owner_name}{shop.city ? ` • ${shop.city}` : ''}{shop.email ? ` • ${shop.email}` : ''}
                      </p>
                      <div className="sm:hidden flex items-center gap-2 mt-1.5 text-[11px] font-bold text-slate-700 flex-wrap">
                        <span>₹{shop.total_revenue || 0}</span>
                        <span>•</span>
                        <span>{shop.orders_count || 0} orders</span>
                        <span>•</span>
                        <span className="text-indigo-600">{['trial', 'trialing'].includes(shop.subscription_status) ? `${shop.trial_days_left}d trial` : shop.plan || 'Growth'}</span>
                      </div>
                    </div>

                    {/* Quick Stats */}
                    <div className="hidden sm:flex items-center gap-6 shrink-0">
                      <div className="text-right">
                        <p className="text-sm font-bold text-slate-900">₹{shop.total_revenue || 0}</p>
                        <p className="text-[10px] text-slate-500">Revenue</p>
                      </div>
                      <div className="text-right">
                        <p className="text-sm font-bold text-slate-900">{shop.orders_count || 0}</p>
                        <p className="text-[10px] text-slate-500">Orders</p>
                      </div>
                      <div className="text-right">
                        <p className="text-xs font-semibold text-slate-700">
                          {['trial', 'trialing'].includes(shop.subscription_status)
                            ? `Trial · ${shop.trial_days_left ?? 0}d left`
                            : shop.subscription_status === 'active'
                              ? `${shop.plan || 'Starter'} (${shop.billing_cycle === 'yearly' ? 'Yearly' : 'Monthly'})`
                              : `${shop.plan || 'Starter'} · ${String(shop.subscription_status || 'expired').toUpperCase()}`}
                        </p>
                        <p className="text-[10px] text-slate-500">Subscription</p>
                      </div>
                    </div>

                    {/* Quick Actions */}
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button onClick={() => handleInspect(shop.id)} title="Inspect" className="h-8 px-3 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg transition">
                        View
                      </button>
                      <button onClick={() => setExpandedShop(isExpanded ? null : shop.id)} className="h-8 w-8 flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition">
                        {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {/* Expanded Controls */}
                  {isExpanded && (
                    <div className="px-5 pb-4 pt-0">
                      <div className="bg-slate-50 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                        {/* Mobile Stats (visible only on mobile) */}
                        <div className="sm:hidden flex gap-4 pb-3 border-b border-slate-200">
                          <div><p className="text-xs text-slate-500">Revenue</p><p className="text-sm font-bold text-slate-900">₹{shop.total_revenue || 0}</p></div>
                          <div><p className="text-xs text-slate-500">Orders</p><p className="text-sm font-bold text-slate-900">{shop.orders_count || 0}</p></div>
                          <div><p className="text-xs text-slate-500">Plan</p><p className="text-sm font-bold text-slate-900">{shop.plan || 'Growth'}</p></div>
                        </div>

                        {/* Plan Selector */}
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-500 mb-1">Subscription Plan</label>
                          <select
                            value={shop.plan}
                            onChange={(e) => handlePlanChange(shop.id, e.target.value)}
                            disabled={data?.subscription_schema_ready === false}
                            title={data?.subscription_schema_ready === false ? 'Apply subscription database migrations to enable plan changes.' : undefined}
                            className="w-full h-9 px-3 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 focus:border-indigo-400 focus:outline-none"
                          >
                            <option value="Starter">Starter (₹99/mo)</option>
                            <option value="Growth">Growth (₹299/mo)</option>
                            <option value="Professional">Professional (₹499/mo)</option>
                            {shop.plan && !['Starter', 'Growth', 'Professional'].includes(shop.plan) && (
                              <option value={shop.plan}>{shop.plan} (Legacy)</option>
                            )}
                          </select>
                        </div>

                        {/* Trial Extension */}
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-500 mb-1">Trial Extension (Current: {shop.trial_days_left ?? 0}d)</label>
                          <div className="flex gap-1.5">
                            {[3, 7, 14, 30].map(d => (
                              <button key={d} onClick={() => handleExtendTrial(shop.id, d)} disabled={data?.subscription_schema_ready === false} title={data?.subscription_schema_ready === false ? 'Apply subscription database migrations to enable trial changes.' : undefined} className="flex-1 h-9 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-indigo-50 hover:text-indigo-700 hover:border-indigo-200 transition disabled:cursor-not-allowed disabled:opacity-50">
                                +{d}d
                              </button>
                            ))}
                            <button
                              type="button"
                              onClick={() => {
                                const raw = window.prompt(`Extend trial for "${shop.name}" by how many days?`, '10');
                                const days = Number(raw);
                                if (Number.isFinite(days) && days > 0) handleExtendTrial(shop.id, Math.round(days));
                              }}
                              disabled={data?.subscription_schema_ready === false}
                              className="px-2.5 h-9 text-xs font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-lg hover:bg-indigo-100 transition disabled:opacity-50"
                            >
                              Custom
                            </button>
                          </div>
                        </div>

                        {/* Status Toggle */}
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-500 mb-1">Shop Status</label>
                          <button
                            onClick={() => handleStatusToggle(shop.id, shop.status)}
                            className={`w-full h-9 text-xs font-semibold rounded-lg transition ${
                              shop.status === 'active'
                                ? 'text-amber-800 bg-amber-50 border border-amber-200 hover:bg-amber-100'
                                : 'text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100'
                            }`}
                          >
                            {shop.status === 'active' ? 'Suspend Shop' : 'Activate Shop'}
                          </button>
                        </div>

                        {/* Edit & Danger Zone */}
                        <div className="flex flex-col justify-between gap-2">
                          <label className="block text-[11px] font-semibold text-slate-500">Manage &amp; Danger Zone</label>
                          <div className="grid grid-cols-2 gap-1.5">
                            <button
                              type="button"
                              onClick={() => setEditShop({
                                id: shop.id,
                                name: shop.name || '',
                                owner_name: shop.owner_name || '',
                                email: shop.email || '',
                                phone: shop.phone || '',
                                city: shop.city || '',
                                address: shop.address || '',
                                upi_id: shop.upi_id || '',
                                accepting_orders: shop.accepting_orders !== false
                              })}
                              className="h-9 text-xs font-semibold text-indigo-700 bg-white border border-indigo-200 rounded-lg hover:bg-indigo-50 transition flex items-center justify-center gap-1"
                            >
                              <Edit3 className="w-3.5 h-3.5" /> Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteShop(shop.id)}
                              className="h-9 text-xs font-semibold text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 transition flex items-center justify-center gap-1"
                            >
                              <Trash2 className="w-3.5 h-3.5" /> Delete
                            </button>
                          </div>
                        </div>
                      </div>

                      {/* Extra Info Row */}
                      <div className="flex items-center gap-3 mt-3 text-xs text-slate-500 flex-wrap">
                        <span>Slug: <span className="font-mono text-indigo-600">/shop/{shop.slug}</span></span>
                        {shop.phone && <span>Phone: <span className="font-semibold text-slate-700">{shop.phone}</span></span>}
                        <span>{shop.printers_count || 0} printer(s)</span>
                        {shop.counter_due > 0 && <span className="text-amber-700 font-semibold">₹{shop.counter_due} counter cash due</span>}
                        <a href={`/shop/${shop.slug}`} target="_blank" rel="noreferrer" className="text-indigo-600 hover:text-indigo-800 font-semibold flex items-center gap-1 ml-auto">
                          Open Store <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>}
      </div>

      {/* ─── INSPECT SHOP MODAL ─── */}
      {inspectShop && (
        <div
          onClick={(e) => { if (e.target === e.currentTarget) setInspectShop(null); }}
          className="fixed inset-0 z-50 overflow-y-auto flex items-center justify-center p-3 sm:p-4 bg-black/50 backdrop-blur-sm"
        >
          <div className="bg-white rounded-2xl max-w-2xl w-full shadow-2xl border border-slate-200 max-h-[92vh] flex flex-col overflow-hidden my-auto">
            {/* Modal Header */}
            <div className="p-4 sm:p-5 border-b border-slate-100 flex items-center justify-between sticky top-0 bg-white z-10 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-indigo-100 text-indigo-700 flex items-center justify-center font-bold shrink-0">
                  {(inspectShop.shop?.name || '?')[0].toUpperCase()}
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-slate-900 truncate">{inspectShop.shop?.name}</h3>
                  <p className="text-xs text-slate-500 truncate">{inspectShop.shop?.owner_name} • {inspectShop.shop?.city}</p>
                </div>
              </div>
              <button onClick={() => setInspectShop(null)} aria-label="Close inspect modal" className="w-9 h-9 flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition shrink-0">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 sm:p-5 space-y-5 overflow-y-auto flex-1">
              {/* Shop Metrics */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[
                  { label: 'Revenue', value: `₹${inspectShop.metrics?.total_revenue || 0}`, color: 'text-emerald-700' },
                  { label: 'Counter Due', value: `₹${inspectShop.metrics?.counter_due || 0}`, color: 'text-amber-700' },
                  { label: 'Total Orders', value: inspectShop.metrics?.orders_count || 0, color: 'text-slate-900' },
                  { label: 'Active Queue', value: inspectShop.metrics?.active_queue || 0, color: 'text-blue-700' }
                ].map((stat) => (
                  <div key={stat.label} className="bg-slate-50 rounded-xl p-3.5">
                    <p className="text-[11px] font-medium text-slate-500">{stat.label}</p>
                    <p className={`text-xl font-extrabold mt-0.5 ${stat.color}`}>{stat.value}</p>
                  </div>
                ))}
              </div>

              {/* Orders */}
              <div>
                <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wide mb-2">Recent Orders</h4>
                <div className="border border-slate-100 rounded-xl overflow-hidden max-h-60 overflow-y-auto divide-y divide-slate-50">
                  {(inspectShop.orders || []).length === 0 ? (
                    <p className="p-4 text-xs text-slate-400 text-center">No orders yet</p>
                  ) : (inspectShop.orders || []).map((o) => (
                    <div key={o.id} className="px-4 py-3 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0 flex-1 pr-2">
                        <span className="font-bold text-slate-900">#{o.id?.slice(-6)}</span>
                        <span className="text-slate-500 ml-2">{o.customer_name}</span>
                        <p className="text-[11px] text-slate-400 mt-0.5 truncate">{o.files?.[0]?.original_name || 'Stationery'}</p>
                      </div>
                      <div className="flex items-center gap-2.5 shrink-0">
                        {Array.isArray(o.files) && o.files.length > 0 && !o.file_expired && (
                          o.file_access_unlocked ? (
                            <button
                              type="button"
                              onClick={() => openSuperDocPreview(o, 0)}
                              className="px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 font-bold text-[11px] inline-flex items-center gap-1 transition"
                            >
                              <Eye className="w-3 h-3" /> Preview
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setUnlockOrderModal(o);
                                setUnlockPin('');
                                setUnlockError('');
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 font-bold text-[11px] inline-flex items-center gap-1 transition"
                            >
                              <Lock className="w-3 h-3" /> Unlock (PIN)
                            </button>
                          )
                        )}
                        <div className="text-right">
                          <span className="font-bold text-slate-900">₹{o.pricing_breakdown?.total_amount || 0}</span>
                          <p className={`text-[10px] font-semibold mt-0.5 uppercase ${
                            o.status === 'completed' ? 'text-emerald-600' : o.status === 'ready' ? 'text-blue-600' : 'text-amber-600'
                          }`}>{o.status}</p>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Footer */}
              <div className="flex items-center justify-between gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setInspectShop(null)}
                  className="h-9 px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold transition"
                >
                  Close
                </button>
                <a href={`/shop/${inspectShop.shop?.slug}`} target="_blank" rel="noreferrer" className="h-9 px-4 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 transition">
                  Open Store <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ─── EDIT SHOP MODAL ─── */}
      {editShop && (
        <div
          onClick={(e) => { if (e.target === e.currentTarget) setEditShop(null); }}
          className="fixed inset-0 z-50 overflow-y-auto flex items-center justify-center p-3 sm:p-4 bg-black/50 backdrop-blur-sm"
        >
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-200 max-h-[92vh] flex flex-col overflow-hidden my-auto">
            <div className="p-4 sm:p-5 border-b border-slate-100 flex items-center justify-between sticky top-0 bg-white z-10 shrink-0">
              <div>
                <h3 className="text-base font-bold text-slate-900">Edit Merchant Shop</h3>
                <p className="text-xs text-slate-500 mt-0.5">Changes update the shop &amp; customer storefront live</p>
              </div>
              <button onClick={() => setEditShop(null)} aria-label="Close edit modal" className="w-9 h-9 flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleUpdateShop} className="p-4 sm:p-5 space-y-3.5 overflow-y-auto flex-1">
              {[
                { key: 'name', label: 'Shop Name', required: true },
                { key: 'owner_name', label: 'Owner Name', required: true },
                { key: 'email', label: 'Email', type: 'email' },
                { key: 'phone', label: 'Phone', type: 'tel' },
                { key: 'city', label: 'City' },
                { key: 'address', label: 'Counter Address' },
                { key: 'upi_id', label: 'UPI ID' }
              ].map(({ key, label, required, type }) => (
                <div key={key}>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{label}</label>
                  <input
                    type={type || 'text'}
                    required={required}
                    value={editShop[key] || ''}
                    onChange={(e) => setEditShop(prev => ({ ...prev, [key]: e.target.value }))}
                    className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:bg-white focus:border-indigo-400 focus:outline-none transition"
                  />
                </div>
              ))}

              <label className="flex items-center justify-between p-3 bg-slate-50 rounded-xl border border-slate-200 cursor-pointer">
                <span className="text-xs font-semibold text-slate-800">Accepting Customer Orders</span>
                <input
                  type="checkbox"
                  checked={Boolean(editShop.accepting_orders)}
                  onChange={(e) => setEditShop(prev => ({ ...prev, accepting_orders: e.target.checked }))}
                  className="w-4 h-4 text-indigo-600 rounded"
                />
              </label>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditShop(null)}
                  className="flex-1 h-10 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-sm font-semibold transition"
                >
                  Cancel
                </button>
                <button type="submit" disabled={savingEdit} className="flex-1 h-10 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-sm font-semibold transition">
                  {savingEdit ? 'Saving…' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ─── CREATE SHOP MODAL ─── */}
      {showCreateShopModal && (
        <div
          onClick={(e) => { if (e.target === e.currentTarget) setShowCreateShopModal(false); }}
          className="fixed inset-0 z-50 overflow-y-auto flex items-center justify-center p-3 sm:p-4 bg-black/50 backdrop-blur-sm"
        >
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-200 max-h-[92vh] flex flex-col overflow-hidden my-auto">
            <div className="p-4 sm:p-5 border-b border-slate-100 flex items-center justify-between sticky top-0 bg-white z-10 shrink-0">
              <div>
                <h3 className="text-base font-bold text-slate-900">Add Merchant Shop</h3>
                <p className="text-xs text-slate-500 mt-0.5">Create a new shop with auto-generated QR code</p>
              </div>
              <button onClick={() => setShowCreateShopModal(false)} aria-label="Close create shop modal" className="w-9 h-9 flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateShop} className="p-4 sm:p-5 space-y-3.5 overflow-y-auto flex-1">
              {[
                { key: 'name', label: 'Shop Name', placeholder: 'e.g. National Xerox & Stationery', value: newShopName, setter: setNewShopName, required: true },
                { key: 'owner', label: 'Owner Name', placeholder: 'e.g. Ramesh Kumar', value: newShopOwner, setter: setNewShopOwner, required: true },
                { key: 'email', label: 'Email', placeholder: 'owner@example.com', value: newShopEmail, setter: setNewShopEmail, type: 'email' },
                { key: 'phone', label: 'Phone', placeholder: '9876543210', value: newShopPhone, setter: setNewShopPhone, type: 'tel' },
                { key: 'city', label: 'City', placeholder: 'Hyderabad', value: newShopCity, setter: setNewShopCity }
              ].map(({ key, label, placeholder, value, setter, required, type }) => (
                <div key={key}>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{label}</label>
                  <input
                    type={type || 'text'}
                    required={required}
                    placeholder={placeholder}
                    value={value}
                    onChange={(e) => setter(e.target.value)}
                    className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:bg-white focus:border-indigo-400 focus:outline-none transition"
                  />
                </div>
              ))}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Subscription Plan</label>
                <select
                  value={newShopPlan}
                  onChange={(e) => setNewShopPlan(e.target.value)}
                  className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:bg-white focus:border-indigo-400 focus:outline-none"
                >
                  <option value="Starter">Starter (₹99/mo)</option>
                  <option value="Growth">Growth (₹299/mo)</option>
                  <option value="Professional">Professional (₹499/mo)</option>
                </select>
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateShopModal(false)}
                  className="flex-1 h-10 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-sm font-semibold transition"
                >
                  Cancel
                </button>
                <button type="submit" disabled={creating} className="flex-1 h-10 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-sm font-semibold transition">
                  {creating ? 'Creating…' : 'Create Shop'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ─── SUPER ADMIN CUSTOMER DOC PIN UNLOCK MODAL ─── */}
      {unlockOrderModal && (
        <div
          onClick={(e) => { if (e.target === e.currentTarget) setUnlockOrderModal(null); }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
        >
          <form
            onSubmit={handleSuperUnlockOrderFile}
            className="bg-white rounded-2xl max-w-sm w-full p-5 shadow-2xl border border-slate-200 space-y-4"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
                  <Lock className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-slate-900">Unlock Customer Document</h3>
                  <p className="text-[11px] text-slate-500">Order #{unlockOrderModal.id?.slice(-6)}</p>
                </div>
              </div>
              <button type="button" onClick={() => setUnlockOrderModal(null)} className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                4-Digit Customer Access PIN
              </label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={4}
                value={unlockPin}
                onChange={(e) => setUnlockPin(e.target.value.replace(/[^0-9]/g, '').slice(0, 4))}
                placeholder="e.g. 4821"
                autoFocus
                className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-center text-xl font-black font-mono tracking-[0.35em] text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:bg-white"
              />
            </div>
            {unlockError && (
              <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700">
                {unlockError}
              </div>
            )}
            <div className="flex gap-2">
              <button type="button" onClick={() => setUnlockOrderModal(null)} className="flex-1 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50">
                Cancel
              </button>
              <button type="submit" disabled={unlockSubmitting || unlockPin.length !== 4} className="flex-1 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-extrabold">
                {unlockSubmitting ? 'Verifying...' : 'Unlock & Preview'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ─── SUPER ADMIN UNLOCKED DOCUMENT PREVIEW MODAL ─── */}
      {docPreviewModal && (
        <div
          onClick={closeSuperDocPreview}
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-4xl h-[85vh] rounded-3xl bg-white border border-slate-200 shadow-2xl flex flex-col overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 bg-slate-50">
              <div className="min-w-0">
                <h3 className="text-sm font-black text-slate-900 truncate">{docPreviewModal.originalName}</h3>
                <p className="text-[11px] text-emerald-700 font-bold">
                  Order #{docPreviewModal.order?.id?.slice(-6)} • Unlocked for 10 mins
                </p>
              </div>
              <div className="flex items-center gap-2">
                {docPreviewModal.blobUrl && (
                  <>
                    <button
                      type="button"
                      onClick={() => window.open(docPreviewModal.blobUrl, '_blank', 'noopener,noreferrer')}
                      className="px-3 py-1.5 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <ExternalLink className="w-3.5 h-3.5" /> Open Tab
                    </button>
                    <a
                      href={docPreviewModal.blobUrl}
                      download={docPreviewModal.originalName || 'Document.pdf'}
                      className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5" /> Download
                    </a>
                  </>
                )}
                <button type="button" onClick={closeSuperDocPreview} className="p-1.5 rounded-xl bg-slate-200/80 hover:bg-slate-300 text-slate-700" aria-label="Close document preview">
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            {Array.isArray(docPreviewModal.order?.files) && docPreviewModal.order.files.length > 1 && (
              <div className="px-5 py-2 border-b border-slate-200 bg-white flex flex-wrap gap-1.5">
                {docPreviewModal.order.files.map((f, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => openSuperDocPreview(docPreviewModal.order, idx)}
                    className={`px-3 py-1 rounded-lg text-xs font-bold border transition ${
                      docPreviewModal.fileIndex === idx
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {idx + 1}. {f.original_name || `File ${idx + 1}`}
                  </button>
                ))}
              </div>
            )}
            <div className="flex-1 bg-slate-100 relative">
              {docPreviewModal.loading ? (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-slate-600 text-xs font-bold">
                  <RefreshCw className="w-6 h-6 animate-spin text-indigo-600" />
                  Loading unlocked document...
                </div>
              ) : docPreviewModal.error ? (
                <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center space-y-2">
                  <AlertCircle className="w-8 h-8 text-red-500" />
                  <p className="text-sm font-bold text-slate-800">{docPreviewModal.error}</p>
                </div>
              ) : (
                <iframe
                  title={docPreviewModal.originalName || 'Unlocked Customer Document Preview'}
                  src={docPreviewModal.blobUrl}
                  className="w-full h-full border-0 bg-white"
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* ─── SUPER ADMIN BOTTOM NAVBAR ─── */}
      <nav className="fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur border-t border-slate-200 px-2 py-1.5 flex items-center justify-around shadow-lg" aria-label="Super Admin Bottom Navigation">
        <button
          type="button"
          onClick={() => { setSuperSection('overview'); setActiveView('shops'); }}
          className={`flex flex-col items-center gap-0.5 px-3 py-1.5 rounded-xl text-[11px] font-bold transition ${superSection === 'overview' && activeView === 'shops' ? 'text-indigo-700 bg-indigo-50' : 'text-slate-500 hover:text-slate-900'}`}
        >
          <Building2 className="w-4 h-4" />
          <span>Shops</span>
        </button>
        <button
          type="button"
          onClick={() => setSuperSection('subscriptions')}
          className={`flex flex-col items-center gap-0.5 px-3 py-1.5 rounded-xl text-[11px] font-bold transition ${superSection === 'subscriptions' ? 'text-indigo-700 bg-indigo-50' : 'text-slate-500 hover:text-slate-900'}`}
        >
          <ShieldCheck className="w-4 h-4" />
          <span>Subscriptions</span>
        </button>
        <button
          type="button"
          onClick={() => { setSuperSection('overview'); setActiveView('payments'); }}
          className={`flex flex-col items-center gap-0.5 px-3 py-1.5 rounded-xl text-[11px] font-bold transition ${superSection === 'overview' && activeView === 'payments' ? 'text-indigo-700 bg-indigo-50' : 'text-slate-500 hover:text-slate-900'}`}
        >
          <CreditCard className="w-4 h-4" />
          <span>Payments</span>
        </button>
        <button
          type="button"
          onClick={() => setShowCreateShopModal(true)}
          className="flex flex-col items-center gap-0.5 px-3 py-1.5 rounded-xl text-[11px] font-bold text-slate-600 hover:text-indigo-700 hover:bg-indigo-50 transition"
        >
          <Plus className="w-4 h-4" />
          <span>New Shop</span>
        </button>
      </nav>
    </div>
  );
}
