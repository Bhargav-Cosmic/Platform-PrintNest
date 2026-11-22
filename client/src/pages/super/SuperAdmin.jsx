import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { 
  Building2, Cpu, Activity, CreditCard, 
  RefreshCw, Plus, Trash2, Eye, LogOut, ShieldCheck,
  TrendingUp, ChevronDown, ChevronUp, Search, 
  ExternalLink, X, ArrowUpRight, IndianRupee, Package
} from 'lucide-react';

export default function SuperAdmin() {
  const navigate = useNavigate();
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
  const [loadError, setLoadError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedShop, setExpandedShop] = useState(null);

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
      if (res.ok) fetchSuperData();
    } catch (e) { alert('Error updating status'); }
  };

  const handlePlanChange = async (shopId, newPlan) => {
    try {
      const res = await fetch(`/api/super-admin/shops/${shopId}/plan`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ plan: newPlan })
      });
      if (res.ok) fetchSuperData();
    } catch (e) { alert('Failed to update plan'); }
  };

  const handleExtendTrial = async (shopId, days) => {
    try {
      const res = await fetch(`/api/super-admin/shops/${shopId}/trial`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ trial_days_left: days, subscription_status: 'trial' })
      });
      if (res.ok) { alert(`Extended trial to ${days} days.`); fetchSuperData(); }
    } catch (e) { alert('Error extending trial'); }
  };

  const handleDeleteShop = async (shopId) => {
    if (!confirm('Are you sure you want to permanently delete this shop?')) return;
    try {
      const res = await fetch(`/api/super-admin/shops/${shopId}`, {
        method: 'DELETE', headers: { Authorization: `Bearer ${token}` }
      });
      const json = await res.json();
      if (json.success) { alert('Shop deleted.'); fetchSuperData(); }
      else alert(json.message);
    } catch (e) { alert('Error deleting shop'); }
  };

  const handleInspect = async (shopId) => {
    try {
      const res = await fetch(`/api/super-admin/shops/${shopId}/dashboard`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const json = await res.json();
      if (json.success) setInspectShop(json.data);
    } catch (e) { alert('Error fetching shop dashboard'); }
  };

  const handleCreateShop = async (e) => {
    e.preventDefault();
    setCreating(true);
    try {
      const res = await fetch('/api/super-admin/shops', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: newShopName, owner_name: newShopOwner, email: newShopEmail, phone: newShopPhone, city: newShopCity, plan: newShopPlan })
      });
      const json = await res.json();
      if (json.success) {
        alert('Shop created successfully!');
        setShowCreateShopModal(false);
        setNewShopName(''); setNewShopOwner(''); setNewShopEmail(''); setNewShopPhone(''); setNewShopCity('');
        fetchSuperData();
      } else alert(json.message);
    } catch (e) { alert('Error creating shop'); }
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
    <div className="min-h-screen bg-[#f8f9fb]">
      {/* ─── Top Nav Bar ─── */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-indigo-600 flex items-center justify-center shadow-md shadow-indigo-500/20">
              <ShieldCheck className="w-5 h-5 text-white" />
            </div>
            <div>
              <h1 className="text-base font-extrabold text-slate-900 leading-tight">PrintNest</h1>
              <p className="text-[11px] text-slate-500 leading-tight -mt-0.5">Super Admin Console</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button onClick={() => setShowCreateShopModal(true)} className="h-9 px-4 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 transition shadow-sm">
              <Plus className="w-3.5 h-3.5" /> Add Shop
            </button>
            <button onClick={fetchSuperData} className="h-9 w-9 flex items-center justify-center bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-lg transition">
              <RefreshCw className="w-4 h-4" />
            </button>
            <button onClick={handleLogout} className="h-9 w-9 flex items-center justify-center bg-slate-100 hover:bg-red-50 text-slate-500 hover:text-red-600 rounded-lg transition">
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      <div className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {loadError && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 font-medium">{loadError}</div>
        )}

        {/* ─── Metric Cards ─── */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Total Shops */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 hover:shadow-md transition">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-slate-500">Total Shops</p>
              <div className="w-9 h-9 rounded-xl bg-indigo-50 flex items-center justify-center">
                <Building2 className="w-4 h-4 text-indigo-600" />
              </div>
            </div>
            <p className="text-3xl font-extrabold text-slate-900 mt-2">{m.total_shops || 0}</p>
            <div className="flex items-center gap-2 mt-1.5">
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">{m.active_shops || 0} active</span>
              {(m.suspended_shops > 0) && <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-700 bg-red-50 px-2 py-0.5 rounded-full">{m.suspended_shops} suspended</span>}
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

        {/* ─── Shops List ─── */}
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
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
                          {shop.subscription_status === 'trial' ? `${shop.trial_days_left}d trial` : shop.plan || 'Growth'}
                        </p>
                        <p className="text-[10px] text-slate-500">Plan</p>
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
                            className="w-full h-9 px-3 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 focus:border-indigo-400 focus:outline-none"
                          >
                            <option value="Starter">Starter (₹99/mo)</option>
                            <option value="Growth">Growth (₹249/mo)</option>
                            <option value="Professional">Professional (₹499/mo)</option>
                            <option value="Business">Business (₹999/mo)</option>
                          </select>
                        </div>

                        {/* Trial Extension */}
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-500 mb-1">Trial Extension</label>
                          <div className="flex gap-1.5">
                            {[3, 7, 14, 30].map(d => (
                              <button key={d} onClick={() => handleExtendTrial(shop.id, d)} className="flex-1 h-9 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-indigo-50 hover:text-indigo-700 hover:border-indigo-200 transition">
                                +{d}d
                              </button>
                            ))}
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

                        {/* Danger Zone */}
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-500 mb-1">Danger Zone</label>
                          <button
                            onClick={() => handleDeleteShop(shop.id)}
                            className="w-full h-9 text-xs font-semibold text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 transition flex items-center justify-center gap-1.5"
                          >
                            <Trash2 className="w-3.5 h-3.5" /> Delete Shop
                          </button>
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
        </div>
      </div>

      {/* ─── INSPECT SHOP MODAL ─── */}
      {inspectShop && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
          <div className="bg-white rounded-2xl max-w-2xl w-full shadow-2xl border border-slate-200 max-h-[85vh] overflow-y-auto">
            {/* Modal Header */}
            <div className="p-5 border-b border-slate-100 flex items-center justify-between sticky top-0 bg-white rounded-t-2xl z-10">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-indigo-100 text-indigo-700 flex items-center justify-center font-bold">
                  {(inspectShop.shop?.name || '?')[0].toUpperCase()}
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">{inspectShop.shop?.name}</h3>
                  <p className="text-xs text-slate-500">{inspectShop.shop?.owner_name} • {inspectShop.shop?.city}</p>
                </div>
              </div>
              <button onClick={() => setInspectShop(null)} className="w-8 h-8 flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-5">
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
                    <div key={o.id} className="px-4 py-3 flex items-center justify-between text-xs">
                      <div>
                        <span className="font-bold text-slate-900">#{o.id?.slice(-6)}</span>
                        <span className="text-slate-500 ml-2">{o.customer_name}</span>
                        <p className="text-[11px] text-slate-400 mt-0.5">{o.files?.[0]?.original_name || 'Stationery'}</p>
                      </div>
                      <div className="text-right">
                        <span className="font-bold text-slate-900">₹{o.pricing_breakdown?.total_amount || 0}</span>
                        <p className={`text-[10px] font-semibold mt-0.5 uppercase ${
                          o.status === 'completed' ? 'text-emerald-600' : o.status === 'ready' ? 'text-blue-600' : 'text-amber-600'
                        }`}>{o.status}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Footer */}
              <div className="flex justify-end">
                <a href={`/shop/${inspectShop.shop?.slug}`} target="_blank" rel="noreferrer" className="h-9 px-4 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 transition">
                  Open Store <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ─── CREATE SHOP MODAL ─── */}
      {showCreateShopModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-200">
            <div className="p-5 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">Add Merchant Shop</h3>
                <p className="text-xs text-slate-500 mt-0.5">Create a new shop with auto-generated QR code</p>
              </div>
              <button onClick={() => setShowCreateShopModal(false)} className="w-8 h-8 flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateShop} className="p-5 space-y-3.5">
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
                  <option value="Growth">Growth (₹249/mo)</option>
                  <option value="Professional">Professional (₹499/mo)</option>
                  <option value="Business">Business (₹999/mo)</option>
                </select>
              </div>

              <button type="submit" disabled={creating} className="w-full h-10 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-sm font-semibold transition mt-2">
                {creating ? 'Creating…' : 'Create Shop'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
