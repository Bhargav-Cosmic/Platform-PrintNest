import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createSocket } from '../../utils/socket';
import { QRCodeSVG } from 'qrcode.react';
import PrinterAndAgentSetup from '../../components/PrinterAndAgentSetup';
import DiagnosticsAndConsole from '../../components/DiagnosticsAndConsole';
import { 
  Printer, LayoutDashboard, ListOrdered, Settings, QrCode, Sparkles, 
  Cpu, CheckCircle2, AlertTriangle, RefreshCw, DollarSign,
  Clock, ShieldAlert, ChevronRight, ExternalLink, Download,
  ShoppingBag, Plus, Trash2, ShieldCheck, CreditCard,
  BarChart3, ClipboardList, Receipt, Search, Filter, Phone,
  MessageCircle, FileText, Check, ArrowRight, Layers, Copy,
  CheckCircle, XCircle, Store, BellRing, PackageCheck, Zap,
  Edit3, Image, Eye, EyeOff, X, UploadCloud, Tag, Menu
} from 'lucide-react';

async function apiRequest(url, options = {}) {
  const response = await fetch(url, options);
  const contentType = response.headers.get('content-type') || '';
  let data = null;
  if (contentType.includes('application/json')) {
    data = await response.json();
  } else {
    const text = await response.text();
    throw new Error(response.ok ? 'Unexpected response format from server.' : `Server error (${response.status}): ${text.slice(0, 100)}`);
  }
  if (!response.ok || !data.success) {
    throw new Error(data.message || `Request failed (${response.status}).`);
  }
  return data.data;
}

function compareAgentSemver(a = '0.0.0', b = '0.0.0') {
  const parse = (v) => String(v || '0').replace(/^v/i, '').split('-')[0].split('.').map(n => parseInt(n, 10) || 0);
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < Math.max(pa.length, pb.length, 3); i += 1) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

// Format relative time: "2 mins ago", "1 hr ago", "Yesterday"
function formatRelativeTime(dateString) {
  if (!dateString) return 'Recent';
  const now = new Date();
  const date = new Date(dateString);
  const diffMs = now - date;
  const diffSecs = Math.floor(diffMs / 1000);
  const diffMins = Math.floor(diffSecs / 60);
  const diffHours = Math.floor(diffMins / 60);
  const diffDays = Math.floor(diffHours / 24);

  if (diffSecs < 60) return 'Just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays === 1) return 'Yesterday';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export default function AdminDashboard() {
  const [activeTab, setActiveTab] = useState('dashboard');
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [overview, setOverview] = useState(null);
  const [orders, setOrders] = useState([]);
  const [cashOrders, setCashOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [pairingCode, setPairingCode] = useState(null);
  const [adminError, setAdminError] = useState('');
  const [successToast, setSuccessToast] = useState('');

  // Orders Filter & Search
  const [orderSearchQuery, setOrderSearchQuery] = useState('');
  const [orderStatusFilter, setOrderStatusFilter] = useState('all'); // 'all', 'needs_print', 'cash_due', 'ready', 'completed'

  // Subscription Plan Modal
  const [showSubscriptionModal, setShowSubscriptionModal] = useState(false);
  const [activatingPlan, setActivatingPlan] = useState(false);

  // Global Print Agent Update Prompt State
  const [dismissedUpdateVersion, setDismissedUpdateVersion] = useState(null);
  const [triggeringGlobalUpdate, setTriggeringGlobalUpdate] = useState(false);

  // Pricing State
  const [pricingData, setPricingData] = useState(null);
  const [savingPricing, setSavingPricing] = useState(false);

  // Services State
  const [servicesData, setServicesData] = useState([]);
  const [savingServices, setSavingServices] = useState(false);

  // Settings State
  const [settingsData, setSettingsData] = useState(null);
  const [savingSettings, setSavingSettings] = useState(false);

  // Stationery Products State
  const [productsData, setProductsData] = useState([]);
  const [newProductName, setNewProductName] = useState('');
  const [newProductDescription, setNewProductDescription] = useState('');
  const [newProductCategory, setNewProductCategory] = useState('Notebooks');
  const [newProductPrice, setNewProductPrice] = useState(50);
  const [newProductOriginalPrice, setNewProductOriginalPrice] = useState('');
  const [newProductStock, setNewProductStock] = useState(20);
  const [newProductSku, setNewProductSku] = useState('');
  const [newProductImage, setNewProductImage] = useState('');
  const [newProductAvailable, setNewProductAvailable] = useState(true);
  const [newProductStatus, setNewProductStatus] = useState('active');
  const [uploadingImage, setUploadingImage] = useState(false);
  const [savingProduct, setSavingProduct] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);

  // Search & Filter State
  const [productSearch, setProductSearch] = useState('');
  const [productCategoryFilter, setProductCategoryFilter] = useState('All');
  const [productStatusFilter, setProductStatusFilter] = useState('All');

  // Editing Product Modal State
  const [editingProduct, setEditingProduct] = useState(null);

  // Daily Closing Report State (Phase 3D)
  const [reportDate, setReportDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [dailyClosingReport, setDailyClosingReport] = useState(null);
  const [loadingReport, setLoadingReport] = useState(false);

  const fetchDailyClosing = async (dateVal) => {
    setLoadingReport(true);
    try {
      const data = await apiRequest(`/api/admin/reports/daily-closing?date=${dateVal || reportDate}&shopId=${currentShopId}`, {
        headers: authHeaders
      });
      setDailyClosingReport(data);
    } catch (err) {
      console.warn('Failed to load daily closing report:', err.message);
    } finally {
      setLoadingReport(false);
    }
  };

  const token = localStorage.getItem('printnest_admin_token') || sessionStorage.getItem('printqr_admin_token') || localStorage.getItem('printqr_admin_token') || '';
  const authHeaders = token ? { 'Authorization': `Bearer ${token}` } : {};

  const currentShopId = overview?.shop_info?.id || 'shop_smart_print';
  const [dashboardSocket, setDashboardSocket] = useState(null);

  const showToast = (msg) => {
    setSuccessToast(msg);
    setTimeout(() => setSuccessToast(''), 3500);
  };

  const fetchData = async (isManual = false) => {
    try {
      if (isManual) setRefreshing(true);
      const data = await apiRequest('/api/admin/overview', { headers: authHeaders });
      setOverview(data);
      setOrders(data.recent_orders || []);
      
      try {
        const allOrders = await apiRequest('/api/admin/orders', { headers: authHeaders });
        if (Array.isArray(allOrders)) {
          setOrders(allOrders);
          setCashOrders(allOrders.filter(order => order.payment?.status === 'pay_at_counter' || order.payment?.status === 'pending'));
        }
      } catch (_) {}
      
      setAdminError('');
    } catch (err) {
      console.error('Error fetching admin data:', err);
      setAdminError(err.message || 'Could not load shop data.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchData();

    const socket = createSocket({
      auth: { sessionToken: token },
    });
    setDashboardSocket(socket);

    socket.on('connect', () => {
      socket.emit('shop:join', currentShopId);
    });

    socket.on('AGENT_STATUS_CHANGED', () => {
      fetchData();
    });

    socket.on('AGENT_UPDATE_STATUS', (updateStatus) => {
      setOverview(prev => prev ? {
        ...prev,
        hardware_status: {
          ...prev.hardware_status,
          agent_update_status: updateStatus
        }
      } : prev);
      if (updateStatus?.status === 'completed') {
        showToast(`✅ Print Agent updated cleanly to v${updateStatus.installed_version || updateStatus.target_version || ''}`);
        fetchData();
      }
    });

    socket.on('SHOP_UPDATED', () => {
      fetchData();
    });

    const handleIncomingOrder = (newOrder) => {
      setOrders(prev => [newOrder, ...prev.filter(o => o.id !== newOrder.id)]);
      if (newOrder.payment?.status === 'pay_at_counter' || newOrder.payment?.status === 'pending') {
        setCashOrders(prev => [newOrder, ...prev.filter(o => o.id !== newOrder.id)]);
      }
      showToast(`🔔 New Order received: #${newOrder.order_number || newOrder.id?.slice(-4)}`);
      fetchData();
    };

    socket.on('ORDER_CREATED', handleIncomingOrder);
    socket.on('NEW_ORDER', handleIncomingOrder);

    socket.on('ORDER_PAID', (paidOrder) => {
      setOrders(prev => prev.map(o => o.id === paidOrder.id ? paidOrder : o));
      setCashOrders(prev => prev.filter(o => o.id !== paidOrder.id));
      showToast(`💰 Payment collected for Order #${paidOrder.order_number || paidOrder.id?.slice(-4)}`);
      fetchData();
    });

    socket.on('ORDER_UPDATED', (updated) => {
      setOrders(prev => prev.map(o => o.id === updated.id ? updated : o));
      if (updated.payment?.status === 'paid') {
        setCashOrders(prev => prev.filter(o => o.id !== updated.id));
      } else if (updated.payment?.status === 'pay_at_counter' || updated.payment?.status === 'pending') {
        setCashOrders(prev => [updated, ...prev.filter(o => o.id !== updated.id)]);
      }
    });

    return () => {
      setDashboardSocket(null);
      socket.disconnect();
    };
  }, [currentShopId, token]);

  // Fetch tab-specific data
  useEffect(() => {
    let active = true;
    const loadTab = async () => {
      try {
        if (activeTab === 'pricing') setPricingData(await apiRequest('/api/admin/pricing', { headers: authHeaders }));
        else if (activeTab === 'services') setServicesData(await apiRequest('/api/admin/services', { headers: authHeaders }));
        else if (activeTab === 'shop' || activeTab === 'agent') setSettingsData(await apiRequest('/api/admin/settings', { headers: authHeaders }));
        else if (activeTab === 'products') setProductsData(await apiRequest(`/api/products/admin?shop_id=${currentShopId}`, { headers: authHeaders }));
        else if (activeTab === 'payments') setCashOrders(await apiRequest('/api/admin/orders', { headers: authHeaders }).then(data => data.filter(order => order.payment?.status === 'pay_at_counter' || order.payment?.status === 'pending')));
        else if (['orders', 'queue', 'reports', 'diagnostics'].includes(activeTab)) {
          setOrders(await apiRequest('/api/admin/orders', { headers: authHeaders }));
          if (activeTab === 'reports') fetchDailyClosing(reportDate);
        }
      } catch (error) {
        if (active) setAdminError(error.message);
      }
    };
    loadTab();
    return () => { active = false; };
  }, [activeTab, currentShopId]);

  const handleUploadProductImageFile = async (file) => {
    if (!file) return null;
    const formData = new FormData();
    formData.append('image', file);
    setUploadingImage(true);
    try {
      const t = localStorage.getItem('printnest_admin_token') || sessionStorage.getItem('printqr_admin_token') || localStorage.getItem('printqr_admin_token') || '';
      const res = await fetch(`/api/products/admin/upload-image?shop_id=${currentShopId}`, {
        method: 'POST',
        headers: t ? { Authorization: `Bearer ${t}` } : {},
        body: formData
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Image upload failed');
      }
      showToast('Image uploaded successfully!');
      return data.data.url;
    } catch (err) {
      showToast(`Image upload failed: ${err.message}`);
      return null;
    } finally {
      setUploadingImage(false);
    }
  };

  const updateProduct = async (product) => {
    try {
      const updated = await apiRequest(`/api/products/admin/${product.id}?shop_id=${currentShopId}`, {
        method: 'PUT',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: product.name,
          description: product.description,
          category: product.category,
          price: Number(product.price),
          original_price: product.original_price ? Number(product.original_price) : null,
          stock: Number(product.stock),
          sku: product.sku,
          image: product.image,
          available: product.available,
          status: product.status || (product.enabled ? 'active' : 'disabled'),
          enabled: product.enabled ?? (product.status === 'active')
        })
      });
      setProductsData(prev => prev.map(item => item.id === updated.id ? updated : item));
      showToast('Product updated successfully!');
      setAdminError('');
    } catch (error) {
      setAdminError(error.message);
    }
  };

  const saveServices = async () => {
    setSavingServices(true);
    try {
      const updated = await apiRequest('/api/admin/services', {
        method: 'PUT',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ services: servicesData })
      });
      setServicesData(updated);
      showToast('Services catalog saved!');
      setAdminError('');
    } catch (error) {
      setAdminError(error.message);
    } finally {
      setSavingServices(false);
    }
  };

  const saveSettings = async () => {
    setSavingSettings(true);
    try {
      const updated = await apiRequest('/api/admin/settings', {
        method: 'PUT',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify(settingsData)
      });
      setSettingsData(updated);
      showToast('Shop profile settings saved!');
      setAdminError('');
      await fetchData();
    } catch (error) {
      setAdminError(error.message);
    } finally {
      setSavingSettings(false);
    }
  };

  const createPairingCode = async () => {
    try {
      const codeData = await apiRequest('/api/admin/agent/pairing-code', {
        method: 'POST',
        headers: authHeaders
      });
      setPairingCode(codeData);
      setAdminError('');
    } catch (error) {
      setAdminError(error.message);
    }
  };

  const collectPayment = async (orderId) => {
    try {
      const updated = await apiRequest(`/api/admin/orders/${orderId}/payment`, {
        method: 'PATCH',
        headers: authHeaders
      });
      setCashOrders(prev => prev.filter(order => order.id !== orderId));
      setOrders(prev => prev.map(order => order.id === updated.id ? updated : order));
      showToast(`✅ Cash collected for Order #${updated.order_number || orderId.slice(-4)} — auto-assigned to print device`);
      await fetchData();
      setAdminError('');
    } catch (error) {
      setAdminError(error.message);
    }
  };

  const exportOrders = () => {
    const columns = ['order_id', 'created_at', 'customer_name', 'customer_phone', 'type', 'amount', 'payment_status', 'order_status'];
    const escapeCsv = value => `"${String(value ?? '').replaceAll('"', '""')}"`;
    const rows = orders.map(order => [
      order.id, order.created_at, order.customer_name, order.customer_phone, order.type,
      order.pricing_breakdown?.total_amount, order.payment?.status, order.status
    ]);
    const csv = [columns, ...rows].map(row => row.map(escapeCsv).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${overview?.shop_info?.slug || 'shop'}-orders.csv`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleUpdateOrderStatus = async (orderId, newStatus) => {
    try {
      const updated = await apiRequest(`/api/admin/orders/${orderId}/status`, {
        method: 'PATCH',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: newStatus })
      });
      setOrders(prev => prev.map(o => o.id === orderId ? updated : o));
      showToast(`Order status updated to: ${newStatus.toUpperCase()}`);
      setAdminError('');
    } catch (error) {
      setAdminError(error.message);
    }
  };

  const handleOrderFileAction = async (orderId, fileIndex = 0, originalName = 'Document.pdf', inline = false) => {
    try {
      const url = `/api/admin/orders/${orderId}/files/${fileIndex}/download${inline ? '?inline=1' : ''}`;
      const res = await fetch(url, { headers: authHeaders });
      if (!res.ok) {
        let msg = 'Could not retrieve file.';
        try {
          const errJson = await res.json();
          msg = errJson.message || msg;
        } catch (_) {}
        throw new Error(msg);
      }
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      if (inline) {
        window.open(blobUrl, '_blank', 'noopener,noreferrer');
      } else {
        const a = document.createElement('a');
        const downloadName = String(originalName || 'Document.pdf').toLowerCase().endsWith('.pdf')
          ? originalName
          : `${originalName}.pdf`;
        a.href = blobUrl;
        a.download = downloadName;
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
    } catch (err) {
      showToast(err.message || 'File download failed');
    }
  };

  const handleActivatePlan = async (planName) => {
    setActivatingPlan(true);
    try {
      const res = await fetch('/api/admin/subscription/activate', {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ plan: planName })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        showToast(`${planName} plan assignment saved.`);
        setShowSubscriptionModal(false);
        fetchData();
      } else {
        throw new Error(data.message || 'Plan assignment failed.');
      }
    } catch (error) {
      setAdminError(error.message);
    } finally {
      setActivatingPlan(false);
    }
  };

  const handleAddProduct = async (e) => {
    e.preventDefault();
    setSavingProduct(true);
    try {
      const created = await apiRequest(`/api/products/admin?shop_id=${currentShopId}`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newProductName,
          description: newProductDescription,
          category: newProductCategory,
          price: Number(newProductPrice),
          original_price: newProductOriginalPrice ? Number(newProductOriginalPrice) : null,
          stock: Number(newProductStock),
          sku: newProductSku,
          image: newProductImage,
          available: newProductAvailable,
          status: newProductStatus,
          enabled: newProductStatus === 'active'
        })
      });
      setProductsData(prev => [...prev, created]);
      setNewProductName('');
      setNewProductDescription('');
      setNewProductPrice(50);
      setNewProductOriginalPrice('');
      setNewProductStock(20);
      setNewProductSku('');
      setNewProductImage('');
      setNewProductAvailable(true);
      setNewProductStatus('active');
      setShowAddForm(false);
      showToast('Product added to inventory!');
      setAdminError('');
    } catch (error) {
      setAdminError(error.message);
    } finally {
      setSavingProduct(false);
    }
  };

  const handleSaveEditProduct = async (e) => {
    e.preventDefault();
    if (!editingProduct) return;
    setSavingProduct(true);
    try {
      const updated = await apiRequest(`/api/products/admin/${editingProduct.id}?shop_id=${currentShopId}`, {
        method: 'PUT',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: editingProduct.name,
          description: editingProduct.description,
          category: editingProduct.category,
          price: Number(editingProduct.price),
          original_price: editingProduct.original_price ? Number(editingProduct.original_price) : null,
          stock: Number(editingProduct.stock),
          sku: editingProduct.sku,
          image: editingProduct.image,
          available: editingProduct.available,
          status: editingProduct.status,
          enabled: editingProduct.status === 'active'
        })
      });
      setProductsData(prev => prev.map(item => item.id === updated.id ? updated : item));
      setEditingProduct(null);
      showToast('Product updated successfully!');
      setAdminError('');
    } catch (error) {
      setAdminError(error.message);
    } finally {
      setSavingProduct(false);
    }
  };

  const handleDeleteProduct = async (prodId) => {
    if (!confirm('Delete this product item?')) return;
    try {
      await apiRequest(`/api/products/admin/${prodId}?shop_id=${currentShopId}`, { 
        method: 'DELETE',
        headers: authHeaders
      });
      setProductsData(prev => prev.filter(p => p.id !== prodId));
      showToast('Item deleted.');
      setAdminError('');
    } catch (error) {
      setAdminError(error.message);
    }
  };

  const shopInfo = overview?.shop_info || {};
  const hw = overview?.hardware_status || {};
  const metrics = overview?.metrics || {};
  const latestAgentVer = hw.latest_agent_version || null;
  const currentAgentVer = hw.agent_version || '1.0.0';
  const agentUpdateStatus = hw.agent_update_status || null;
  const agentUpdateInProgress = ['downloading', 'verifying', 'waiting_for_idle_queue', 'installing'].includes(agentUpdateStatus?.status);
  const hasNewAgentRelease = Boolean(hw.agent_paired && hw.agent_connected && latestAgentVer && compareAgentSemver(latestAgentVer, currentAgentVer) > 0);
  const isLegacyPreOta = compareAgentSemver(currentAgentVer, '1.1.0') < 0;
  const showGlobalUpdateModal = Boolean(
    hasNewAgentRelease &&
    (agentUpdateInProgress || dismissedUpdateVersion !== latestAgentVer)
  );

  const handleGlobalUpdateNow = async () => {
    setTriggeringGlobalUpdate(true);
    try {
      await apiRequest('/api/admin/agent/apply-update', {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ shop_id: currentShopId })
      });
      setOverview(prev => prev ? {
        ...prev,
        hardware_status: {
          ...prev.hardware_status,
          agent_update_status: { ...(prev.hardware_status?.agent_update_status || {}), status: 'downloading', progress: 0 }
        }
      } : prev);
      showToast(`Starting automatic update to v${latestAgentVer}...`);
    } catch (err) {
      setAdminError(err.message);
    } finally {
      setTriggeringGlobalUpdate(false);
    }
  };

  // Smart Filtered Orders
  const filteredOrders = useMemo(() => {
    let list = orders;
    if (activeTab === 'queue') {
      list = list.filter(o => o.status === 'queued' || o.status === 'printing');
    } else {
      if (orderStatusFilter === 'needs_print') {
        list = list.filter(o => o.status === 'queued' || o.status === 'printing');
      } else if (orderStatusFilter === 'cash_due') {
        list = list.filter(o => o.payment?.status === 'pay_at_counter' || o.payment?.status === 'pending');
      } else if (orderStatusFilter === 'ready') {
        list = list.filter(o => o.status === 'ready');
      } else if (orderStatusFilter === 'completed') {
        list = list.filter(o => o.status === 'completed');
      }
    }

    if (orderSearchQuery.trim()) {
      const q = orderSearchQuery.toLowerCase();
      list = list.filter(o => 
        (o.id || '').toLowerCase().includes(q) ||
        (o.customer_name || '').toLowerCase().includes(q) ||
        (o.customer_phone || '').includes(q) ||
        (o.files?.[0]?.original_name || '').toLowerCase().includes(q) ||
        (o.service_item?.name || '').toLowerCase().includes(q)
      );
    }
    return list;
  }, [orders, activeTab, orderStatusFilter, orderSearchQuery]);

  // Counts for Badges
  const needsPrintCount = orders.filter(o => o.status === 'queued' || o.status === 'printing').length;
  const cashDueCount = orders.filter(o => o.payment?.status === 'pay_at_counter' || o.payment?.status === 'pending').length;
  const readyCount = orders.filter(o => o.status === 'ready').length;
  const completedCount = orders.filter(o => o.status === 'completed').length;

  const isTrialActive = shopInfo.subscription_status === 'trial' && (shopInfo.trial_days_left > 0);
  const isTrialExpired = shopInfo.trial_expired;

  if (loading && !overview) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-slate-500">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 border-4 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
          <p className="text-sm font-semibold text-slate-700">Loading Shop Dashboard...</p>
        </div>
      </div>
    );
  }

  if (!overview && !loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-3xl p-8 border border-slate-200 text-center shadow-sm">
          <div className="w-12 h-12 bg-blue-50 text-blue-600 rounded-2xl flex items-center justify-center mx-auto mb-4">
            <Printer className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-black text-slate-900 mb-1">Connecting to Your Shop Dashboard</h2>
          <p className="text-xs text-slate-500 mb-6">
            Could not fetch shop profile. Please verify your connection or sign in again.
          </p>
          <div className="flex gap-3 justify-center">
            <button onClick={() => fetchData(true)} className="btn-primary text-xs flex items-center gap-1.5">
              <RefreshCw className="w-3.5 h-3.5" /> Retry
            </button>
            <button onClick={() => { localStorage.clear(); sessionStorage.clear(); window.location.href = '/login'; }} className="px-4 py-2 rounded-xl text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200">
              Sign In Again
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f8fafc] flex flex-col md:flex-row text-slate-800">
      {/* TOAST NOTIFICATION */}
      {successToast && (
        <div className="fixed bottom-6 right-6 z-50 bg-slate-900 text-white px-4 py-3 rounded-2xl shadow-xl flex items-center gap-3 text-xs font-bold animate-bounce">
          <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
          <span>{successToast}</span>
        </div>
      )}

      {/* GLOBAL AGENT UPDATE AVAILABLE MODAL (ALL REGISTERED SHOPS) */}
      {showGlobalUpdateModal && (
        <div className="fixed bottom-6 right-6 z-40 w-[390px] max-w-[calc(100vw-2rem)] bg-white rounded-2xl shadow-2xl border border-slate-200 p-5 text-slate-900">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-orange-500 to-pink-500 flex items-center justify-center text-white shadow-sm shrink-0">
                <Printer className="w-5 h-5" />
              </div>
              <div>
                <div className="text-[10px] font-black uppercase tracking-wider text-slate-400">PrintNest Agent</div>
                <h3 className="text-base font-black text-slate-900 leading-tight">
                  {agentUpdateInProgress ? 'Updating Print Agent...' : 'Update available'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Version {latestAgentVer} is ready · you have {currentAgentVer}
                </p>
              </div>
            </div>
            {!agentUpdateInProgress && (
              <button
                onClick={() => setDismissedUpdateVersion(latestAgentVer)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
                title="Remind me later"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="mt-3.5 px-3 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center gap-2">
            <Check className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>
              {isLegacyPreOta
                ? 'One-time v1.1.0 installer upgrades in-place (pairing kept) and unlocks 1-click updates.'
                : 'Your pairing & printer settings stay intact. No keys to enter again.'}
            </span>
          </div>

          {agentUpdateStatus?.error && (
            <div className="mt-2.5 px-3 py-2 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold">
              {agentUpdateStatus.error}
            </div>
          )}

          {agentUpdateInProgress ? (
            <div className="mt-3.5 space-y-1.5">
              <div className="flex justify-between text-xs font-bold text-slate-700">
                <span className="capitalize">{(agentUpdateStatus?.status || 'downloading').replace(/_/g, ' ')}...</span>
                <span>{agentUpdateStatus?.progress || 0}%</span>
              </div>
              <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-blue-600 to-violet-600 transition-all duration-300"
                  style={{ width: `${agentUpdateStatus?.progress || 0}%` }}
                />
              </div>
            </div>
          ) : (
            <div className="mt-4 flex items-center gap-2.5">
              {isLegacyPreOta ? (
                <a
                  href="/api/agent/download"
                  download={`PrintNestAgent-${latestAgentVer}-x64-Setup.exe`}
                  className="flex-1 text-center py-2.5 px-4 rounded-xl bg-gradient-to-r from-amber-500 via-pink-500 to-violet-600 text-white text-xs font-black shadow-sm hover:opacity-95 transition"
                >
                  Download v{latestAgentVer} Setup
                </a>
              ) : (
                <button
                  onClick={handleGlobalUpdateNow}
                  disabled={triggeringGlobalUpdate}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-gradient-to-r from-amber-500 via-pink-500 to-violet-600 text-white text-xs font-black shadow-sm hover:opacity-95 disabled:opacity-60 transition cursor-pointer"
                >
                  {triggeringGlobalUpdate ? 'Starting update...' : (agentUpdateStatus?.status === 'failed' ? 'Retry update' : 'Update now')}
                </button>
              )}
              <button
                onClick={() => setDismissedUpdateVersion(latestAgentVer)}
                className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold transition cursor-pointer"
              >
                Later
              </button>
            </div>
          )}
        </div>
      )}

      {/* DESKTOP SIDEBAR NAVIGATION */}
      <aside className="hidden md:flex md:w-64 bg-white border-r border-slate-200/90 flex-col shrink-0 shadow-sm sticky top-0 h-screen overflow-y-auto">
        {/* Brand Header */}
        <div className="p-4 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-600 flex items-center justify-center text-white shadow-md shadow-blue-500/20">
              <Printer className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-sm font-black text-slate-900">PrintNest</span>
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200">Shop</span>
              </div>
              <p className="text-xs font-bold text-slate-600 truncate max-w-[130px]" title={shopInfo.name}>
                {shopInfo.name}
              </p>
            </div>
          </div>
        </div>

        {/* Navigation Sections */}
        <nav className="p-3 space-y-5 flex-1 overflow-y-auto">
          {/* Group 1: Daily Operations */}
          <div>
            <div className="text-[10px] font-black uppercase tracking-wider text-slate-400 px-3 mb-1.5">Daily Operations</div>
            <div className="space-y-1">
              <button
                onClick={() => setActiveTab('dashboard')}
                className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold transition ${
                  activeTab === 'dashboard'
                    ? 'bg-blue-600 text-white font-bold shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <LayoutDashboard className="w-4 h-4 shrink-0" />
                <span>Dashboard Overview</span>
              </button>

              <button
                onClick={() => setActiveTab('orders')}
                className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold transition ${
                  activeTab === 'orders'
                    ? 'bg-blue-600 text-white font-bold shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <ListOrdered className="w-4 h-4 shrink-0" />
                <span>Live Orders</span>
                {orders.length > 0 && (
                  <span className={`ml-auto text-[10px] font-bold px-2 py-0.5 rounded-full ${
                    activeTab === 'orders' ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-700'
                  }`}>
                    {orders.length}
                  </span>
                )}
              </button>

              <button
                onClick={() => setActiveTab('queue')}
                className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold transition ${
                  activeTab === 'queue'
                    ? 'bg-blue-600 text-white font-bold shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Clock className="w-4 h-4 shrink-0" />
                <span>Print Queue</span>
                {needsPrintCount > 0 && (
                  <span className="ml-auto bg-amber-500 text-white text-[10px] font-black px-2 py-0.5 rounded-full animate-pulse shadow-xs">
                    {needsPrintCount}
                  </span>
                )}
              </button>

              <button
                onClick={() => setActiveTab('payments')}
                className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold transition ${
                  activeTab === 'payments'
                    ? 'bg-blue-600 text-white font-bold shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Receipt className="w-4 h-4 shrink-0" />
                <span>Counter Cash</span>
                {cashDueCount > 0 && (
                  <span className="ml-auto bg-orange-500 text-white text-[10px] font-black px-2 py-0.5 rounded-full shadow-xs">
                    {cashDueCount}
                  </span>
                )}
              </button>
            </div>
          </div>

          {/* Group 2: Pricing & Catalog */}
          <div>
            <div className="text-[10px] font-black uppercase tracking-wider text-slate-400 px-3 mb-1.5">Catalog & Rates</div>
            <div className="space-y-1">
              <button
                onClick={() => setActiveTab('pricing')}
                className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold transition ${
                  activeTab === 'pricing'
                    ? 'bg-blue-600 text-white font-bold shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <DollarSign className="w-4 h-4 shrink-0" />
                <span>Printing & Xerox Rates</span>
              </button>

              <button
                onClick={() => setActiveTab('services')}
                className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold transition ${
                  activeTab === 'services'
                    ? 'bg-blue-600 text-white font-bold shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <ClipboardList className="w-4 h-4 shrink-0" />
                <span>Services Catalog</span>
              </button>

              <button
                onClick={() => setActiveTab('products')}
                className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold transition ${
                  activeTab === 'products'
                    ? 'bg-blue-600 text-white font-bold shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <ShoppingBag className="w-4 h-4 shrink-0" />
                <span>Stationery Store</span>
              </button>
            </div>
          </div>

          {/* Group 3: Hardware & Station */}
          <div>
            <div className="text-[10px] font-black uppercase tracking-wider text-slate-400 px-3 mb-1.5">Hardware & Station</div>
            <div className="space-y-1">
              <button
                onClick={() => setActiveTab('agent')}
                className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold transition ${
                  activeTab === 'agent'
                    ? 'bg-blue-600 text-white font-bold shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Printer className="w-4 h-4 shrink-0" />
                <span>Print Station & Agent</span>
                <span className={`w-2.5 h-2.5 rounded-full ml-auto shrink-0 ${hw.agent_connected ? 'bg-emerald-500 shadow-xs' : 'bg-red-500 animate-pulse'}`}></span>
              </button>

              <button
                onClick={() => setActiveTab('diagnostics')}
                className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold transition ${
                  activeTab === 'diagnostics'
                    ? 'bg-blue-600 text-white font-bold shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Zap className="w-4 h-4 shrink-0" />
                <span>Diagnostics &amp; Console</span>
                {hasNewAgentRelease && (
                  <span className="ml-auto text-[10px] font-black px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300">
                    v{latestAgentVer}
                  </span>
                )}
              </button>

              <button
                onClick={() => setActiveTab('qr')}
                className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold transition ${
                  activeTab === 'qr'
                    ? 'bg-blue-600 text-white font-bold shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <QrCode className="w-4 h-4 shrink-0" />
                <span>Counter QR Flyer</span>
              </button>
            </div>
          </div>

          {/* Group 4: Management & Reports */}
          <div>
            <div className="text-[10px] font-black uppercase tracking-wider text-slate-400 px-3 mb-1.5">Store & Reports</div>
            <div className="space-y-1">
              <button
                onClick={() => setActiveTab('reports')}
                className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold transition ${
                  activeTab === 'reports'
                    ? 'bg-blue-600 text-white font-bold shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <BarChart3 className="w-4 h-4 shrink-0" />
                <span>Daily Reports & Revenue</span>
              </button>

              <button
                onClick={() => setActiveTab('shop')}
                className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold transition ${
                  activeTab === 'shop'
                    ? 'bg-blue-600 text-white font-bold shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Settings className="w-4 h-4 shrink-0" />
                <span>Shop Profile & Hours</span>
              </button>
            </div>
          </div>
        </nav>

        {/* Subscription Plan Card */}
        <div className="p-3 border-t border-slate-100 bg-slate-50/70">
          <div className="p-3 bg-white rounded-xl border border-slate-200 shadow-xs">
            <div className="flex items-center justify-between text-xs">
              <span className="font-extrabold text-slate-800">{shopInfo.subscription_plan || 'Pro'} Plan</span>
              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                isTrialExpired ? 'bg-red-100 text-red-700' : 'bg-blue-50 text-blue-700'
              }`}>
                {isTrialExpired ? 'EXPIRED' : `${shopInfo.trial_days_left || 3}d trial`}
              </span>
            </div>
            <button
              onClick={() => setShowSubscriptionModal(true)}
              className="mt-2 w-full py-1.5 bg-slate-900 hover:bg-black text-white rounded-lg text-[11px] font-bold transition"
            >
              {isTrialExpired ? 'Renew Plan' : 'Manage Subscription'}
            </button>
          </div>
        </div>
      </aside>

      {/* MOBILE SLIDE-OVER DRAWER OVERLAY */}
      {mobileSidebarOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs transition-opacity"
            onClick={() => setMobileSidebarOpen(false)}
          />
          <div className="relative w-72 max-w-[85vw] bg-white h-full shadow-2xl flex flex-col z-10 animate-in slide-in-from-left duration-200">
            <div className="p-4 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-blue-600 flex items-center justify-center text-white shadow-xs">
                  <Printer className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-sm font-black text-slate-900">PrintNest</div>
                  <div className="text-[11px] font-bold text-slate-500 truncate max-w-[140px]">{shopInfo.name}</div>
                </div>
              </div>
              <button
                onClick={() => setMobileSidebarOpen(false)}
                className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl transition"
                aria-label="Close menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <nav className="p-3 space-y-5 flex-1 overflow-y-auto">
              {/* Group 1: Daily Operations */}
              <div>
                <div className="text-[10px] font-black uppercase tracking-wider text-slate-400 px-3 mb-1.5">Daily Operations</div>
                <div className="space-y-1">
                  <button
                    onClick={() => { setActiveTab('dashboard'); setMobileSidebarOpen(false); }}
                    className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold transition ${activeTab === 'dashboard' ? 'bg-blue-600 text-white font-bold shadow-xs' : 'text-slate-600 hover:bg-slate-100'}`}
                  >
                    <LayoutDashboard className="w-4 h-4 shrink-0" />
                    <span>Dashboard Overview</span>
                  </button>
                  <button
                    onClick={() => { setActiveTab('orders'); setMobileSidebarOpen(false); }}
                    className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold transition ${activeTab === 'orders' ? 'bg-blue-600 text-white font-bold shadow-xs' : 'text-slate-600 hover:bg-slate-100'}`}
                  >
                    <ListOrdered className="w-4 h-4 shrink-0" />
                    <span>Live Orders</span>
                    {orders.length > 0 && <span className="ml-auto text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">{orders.length}</span>}
                  </button>
                  <button
                    onClick={() => { setActiveTab('queue'); setMobileSidebarOpen(false); }}
                    className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold transition ${activeTab === 'queue' ? 'bg-blue-600 text-white font-bold shadow-xs' : 'text-slate-600 hover:bg-slate-100'}`}
                  >
                    <Clock className="w-4 h-4 shrink-0" />
                    <span>Print Queue</span>
                    {needsPrintCount > 0 && <span className="ml-auto bg-amber-500 text-white text-[10px] font-black px-2 py-0.5 rounded-full">{needsPrintCount}</span>}
                  </button>
                  <button
                    onClick={() => { setActiveTab('payments'); setMobileSidebarOpen(false); }}
                    className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold transition ${activeTab === 'payments' ? 'bg-blue-600 text-white font-bold shadow-xs' : 'text-slate-600 hover:bg-slate-100'}`}
                  >
                    <Receipt className="w-4 h-4 shrink-0" />
                    <span>Counter Cash</span>
                    {cashDueCount > 0 && <span className="ml-auto bg-orange-500 text-white text-[10px] font-black px-2 py-0.5 rounded-full">{cashDueCount}</span>}
                  </button>
                </div>
              </div>

              {/* Group 2: Pricing & Catalog */}
              <div>
                <div className="text-[10px] font-black uppercase tracking-wider text-slate-400 px-3 mb-1.5">Catalog & Rates</div>
                <div className="space-y-1">
                  <button
                    onClick={() => { setActiveTab('pricing'); setMobileSidebarOpen(false); }}
                    className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold transition ${activeTab === 'pricing' ? 'bg-blue-600 text-white font-bold shadow-xs' : 'text-slate-600 hover:bg-slate-100'}`}
                  >
                    <DollarSign className="w-4 h-4 shrink-0" />
                    <span>Printing & Xerox Rates</span>
                  </button>
                  <button
                    onClick={() => { setActiveTab('services'); setMobileSidebarOpen(false); }}
                    className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold transition ${activeTab === 'services' ? 'bg-blue-600 text-white font-bold shadow-xs' : 'text-slate-600 hover:bg-slate-100'}`}
                  >
                    <ClipboardList className="w-4 h-4 shrink-0" />
                    <span>Services Catalog</span>
                  </button>
                  <button
                    onClick={() => { setActiveTab('products'); setMobileSidebarOpen(false); }}
                    className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold transition ${activeTab === 'products' ? 'bg-blue-600 text-white font-bold shadow-xs' : 'text-slate-600 hover:bg-slate-100'}`}
                  >
                    <ShoppingBag className="w-4 h-4 shrink-0" />
                    <span>Stationery Store</span>
                  </button>
                </div>
              </div>

              {/* Group 3: Hardware & Station */}
              <div>
                <div className="text-[10px] font-black uppercase tracking-wider text-slate-400 px-3 mb-1.5">Hardware & Station</div>
                <div className="space-y-1">
                  <button
                    onClick={() => { setActiveTab('agent'); setMobileSidebarOpen(false); }}
                    className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold transition ${activeTab === 'agent' ? 'bg-blue-600 text-white font-bold shadow-xs' : 'text-slate-600 hover:bg-slate-100'}`}
                  >
                    <Printer className="w-4 h-4 shrink-0" />
                    <span>Print Station & Agent</span>
                    <span className={`w-2.5 h-2.5 rounded-full ml-auto shrink-0 ${hw.agent_connected ? 'bg-emerald-500 shadow-xs' : 'bg-red-500 animate-pulse'}`}></span>
                  </button>
                  <button
                    onClick={() => { setActiveTab('qr'); setMobileSidebarOpen(false); }}
                    className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold transition ${activeTab === 'qr' ? 'bg-blue-600 text-white font-bold shadow-xs' : 'text-slate-600 hover:bg-slate-100'}`}
                  >
                    <QrCode className="w-4 h-4 shrink-0" />
                    <span>Counter QR Flyer</span>
                  </button>
                </div>
              </div>

              {/* Group 4: Store & Reports */}
              <div>
                <div className="text-[10px] font-black uppercase tracking-wider text-slate-400 px-3 mb-1.5">Store & Reports</div>
                <div className="space-y-1">
                  <button
                    onClick={() => { setActiveTab('reports'); setMobileSidebarOpen(false); }}
                    className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold transition ${activeTab === 'reports' ? 'bg-blue-600 text-white font-bold shadow-xs' : 'text-slate-600 hover:bg-slate-100'}`}
                  >
                    <BarChart3 className="w-4 h-4 shrink-0" />
                    <span>Daily Reports & Revenue</span>
                  </button>
                  <button
                    onClick={() => { setActiveTab('shop'); setMobileSidebarOpen(false); }}
                    className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold transition ${activeTab === 'shop' ? 'bg-blue-600 text-white font-bold shadow-xs' : 'text-slate-600 hover:bg-slate-100'}`}
                  >
                    <Settings className="w-4 h-4 shrink-0" />
                    <span>Shop Profile & Hours</span>
                  </button>
                </div>
              </div>
            </nav>

            <div className="p-3 border-t border-slate-100 bg-slate-50">
              <a
                href={`/shop/${shopInfo.slug}`}
                target="_blank"
                rel="noreferrer"
                className="w-full mb-2 py-2 px-3 bg-blue-50 text-blue-700 hover:bg-blue-100 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>View Customer Store</span>
              </a>
              <button
                onClick={() => { setMobileSidebarOpen(false); setShowSubscriptionModal(true); }}
                className="w-full py-2 bg-slate-900 text-white rounded-xl text-xs font-bold"
              >
                Manage Plan ({shopInfo.subscription_plan || 'Pro'})
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MAIN VIEW */}
      <main className="flex-1 flex flex-col min-w-0 overflow-y-auto pb-20 md:pb-6">
        {/* Mobile Sticky Top Header */}
        <div className="md:hidden sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200 px-2.5 sm:px-4 h-14 flex items-center justify-between gap-2 shadow-xs">
          <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0 flex-1">
            <button
              onClick={() => setMobileSidebarOpen(true)}
              className="p-2 -ml-1 text-slate-700 hover:text-slate-900 hover:bg-slate-100 rounded-xl transition shrink-0"
              aria-label="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
              <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center text-white font-black shadow-xs shrink-0">
                <Printer className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <span className="text-xs font-black text-slate-900 block truncate leading-tight">{shopInfo.name}</span>
                <span className="text-[10px] font-bold text-blue-600 uppercase tracking-wider block truncate">{activeTab}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={() => setActiveTab('agent')}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${
                hw.agent_connected ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-red-50 text-red-800 border-red-200 animate-pulse'
              }`}
            >
              <span className={`w-2 h-2 rounded-full ${hw.agent_connected ? 'bg-emerald-500' : 'bg-red-500'}`}></span>
              <span>{hw.agent_connected ? 'Agent' : 'Offline'}</span>
            </button>
            <button
              onClick={() => fetchData(true)}
              disabled={refreshing}
              className="p-1.5 rounded-lg bg-slate-100 text-slate-600 hover:bg-slate-200 transition"
              title="Refresh Data"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-blue-600' : ''}`} />
            </button>
          </div>
        </div>

        {/* Desktop Header */}
        <header className="hidden md:flex h-16 border-b border-slate-200/90 bg-white/95 backdrop-blur-sm px-6 items-center justify-between sticky top-0 z-20">
          <div className="flex items-center gap-3">
            <div>
              <h2 className="text-sm font-black text-slate-900 flex items-center gap-2">
                {shopInfo.name}
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                  Open
                </span>
              </h2>
              <p className="text-[11px] text-slate-500">Welcome, {shopInfo.owner_name} • Counter Control Center</p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {/* Desktop Agent Status Pill */}
            <button
              onClick={() => setActiveTab('agent')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                hw.agent_connected 
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200' 
                  : 'bg-red-50 text-red-800 border-red-200 animate-pulse'
              }`}
            >
              <Cpu className="w-3.5 h-3.5" />
              <span>{hw.agent_connected ? 'Agent Online' : 'Agent Offline'}</span>
            </button>

            {/* Manual Refresh */}
            <button
              onClick={() => fetchData(true)}
              disabled={refreshing}
              title="Refresh Data"
              className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 transition"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-blue-600' : ''}`} />
            </button>

            {/* View Customer Storefront */}
            <a
              href={`/shop/${shopInfo.slug}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-xs font-bold text-white shadow-sm transition"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Open Customer QR Store
            </a>
          </div>
        </header>

        {/* Trial Alert Banner */}
        {isTrialExpired ? (
          <div className="bg-red-600 text-white px-4 sm:px-6 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs font-bold">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>Your 3-Day Free Trial has expired. Upgrade your plan to continue automated printing.</span>
            </div>
            <button
              onClick={() => setShowSubscriptionModal(true)}
              className="px-3 py-1 bg-white text-red-700 rounded-lg text-xs font-bold hover:bg-red-50 transition self-start sm:self-auto shrink-0"
            >
              Choose Plan
            </button>
          </div>
        ) : isTrialActive && (
          <div className="bg-blue-50 border-b border-blue-200 text-blue-800 px-4 sm:px-6 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 text-xs font-medium">
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-blue-600 animate-pulse shrink-0"></span>
              <span>✨ <b>Free Trial:</b> You have <b>{shopInfo.trial_days_left} days left</b> with full automated printing features enabled.</span>
            </div>
            <button
              onClick={() => setShowSubscriptionModal(true)}
              className="text-blue-700 font-bold hover:underline self-start sm:self-auto shrink-0"
            >
              Upgrade Plan ➔
            </button>
          </div>
        )}

        {/* Content Body */}
        <div className="p-3 sm:p-6 space-y-5 flex-1 overflow-x-hidden">
          {adminError && (
            <div className="flex items-start gap-2 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 shadow-xs" role="alert">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span className="flex-1">{adminError}</span>
              <button type="button" className="font-bold text-red-700 hover:text-red-900" onClick={() => setAdminError('')}>×</button>
            </div>
          )}

          {/* ========================================================= */}
          {/* TAB: DASHBOARD OVERVIEW                                   */}
          {/* ========================================================= */}
          {activeTab === 'dashboard' && (
            <div className="space-y-6">
              {/* 4 Core Actionable Metric Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {/* 1. Orders to Print */}
                <div 
                  onClick={() => setActiveTab('queue')}
                  className={`p-5 rounded-2xl border cursor-pointer transition hover:shadow-md ${
                    needsPrintCount > 0 
                      ? 'bg-amber-50/80 border-amber-300' 
                      : 'bg-white border-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Needs Printing</span>
                    <span className={`p-2 rounded-xl ${needsPrintCount > 0 ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-600'}`}>
                      <Clock className="w-4 h-4" />
                    </span>
                  </div>
                  <div className={`text-3xl font-black ${needsPrintCount > 0 ? 'text-amber-800' : 'text-slate-800'}`}>
                    {needsPrintCount}
                  </div>
                  <p className="text-xs text-slate-500 mt-1 flex items-center gap-1">
                    {needsPrintCount > 0 ? (
                      <span className="text-amber-700 font-bold">Action required ➔ View Queue</span>
                    ) : (
                      'Queue is all clear'
                    )}
                  </p>
                </div>

                {/* 2. Counter Cash Due */}
                <div 
                  onClick={() => setActiveTab('payments')}
                  className={`p-5 rounded-2xl border cursor-pointer transition hover:shadow-md ${
                    metrics.counter_due_amount > 0 || cashDueCount > 0
                      ? 'bg-orange-50/80 border-orange-300' 
                      : 'bg-white border-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Cash to Collect</span>
                    <span className={`p-2 rounded-xl ${cashDueCount > 0 ? 'bg-orange-100 text-orange-800' : 'bg-slate-100 text-slate-600'}`}>
                      <Receipt className="w-4 h-4" />
                    </span>
                  </div>
                  <div className={`text-3xl font-black ${cashDueCount > 0 ? 'text-orange-700' : 'text-slate-800'}`}>
                    ₹{metrics.counter_due_amount || 0}
                  </div>
                  <p className="text-xs text-slate-500 mt-1 flex items-center gap-1">
                    {cashDueCount > 0 ? (
                      <span className="text-orange-700 font-bold">{cashDueCount} customer(s) waiting ➔ Collect</span>
                    ) : (
                      'All counter cash settled'
                    )}
                  </p>
                </div>

                {/* 3. Ready for Pickup */}
                <div 
                  onClick={() => { setActiveTab('orders'); setOrderStatusFilter('ready'); }}
                  className="p-5 rounded-2xl border bg-white border-slate-200 cursor-pointer transition hover:shadow-md"
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Ready for Pickup</span>
                    <span className="p-2 rounded-xl bg-blue-50 text-blue-700">
                      <PackageCheck className="w-4 h-4" />
                    </span>
                  </div>
                  <div className="text-3xl font-black text-slate-800">
                    {readyCount}
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    {readyCount > 0 ? 'Prints waiting for customer' : 'No prints waiting'}
                  </p>
                </div>

                {/* 4. Today's Revenue */}
                <div className="p-5 rounded-2xl border bg-white border-slate-200">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Today's Sales</span>
                    <span className="p-2 rounded-xl bg-emerald-50 text-emerald-700">
                      <DollarSign className="w-4 h-4" />
                    </span>
                  </div>
                  <div className="text-3xl font-black text-emerald-700">
                    ₹{metrics.today_revenue || 0}
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    {metrics.today_orders_count || 0} orders processed today
                  </p>
                </div>
              </div>

              {/* Hardware & Desktop Agent Status Strip */}
              <div className="p-4 rounded-2xl bg-white border border-slate-200 flex flex-wrap items-center justify-between gap-4 shadow-xs">
                <div className="flex items-center gap-3">
                  <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${hw.agent_connected ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-600'}`}>
                    <Printer className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h4 className="text-xs font-bold text-slate-900">
                        {hw.agent_connected ? 'Print Station Active' : 'Print Agent Disconnected'}
                      </h4>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${hw.agent_connected ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'}`}>
                        {hw.agent_connected ? 'Online' : 'Offline'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      {hw.detected_printers?.length ? `${hw.detected_printers.length} printer(s) detected (${hw.detected_printers[0].name})` : 'No physical printer reported yet.'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-500 font-medium hidden sm:inline">
                    Toner: <b>{hw.ink_toner_status || 'Ready'}</b> • Paper: <b>{hw.paper_alerts_status || 'OK'}</b>
                  </span>
                  <button
                    onClick={() => setActiveTab('agent')}
                    className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition flex items-center gap-1.5"
                  >
                    <Settings className="w-3.5 h-3.5" />
                    Agent Setup
                  </button>
                </div>
              </div>

              {/* Urgent Action Banner if cash or queue waiting */}
              {(needsPrintCount > 0 || cashDueCount > 0) && (
                <div className="p-4 rounded-2xl bg-gradient-to-r from-amber-500 to-orange-500 text-white flex flex-wrap items-center justify-between gap-3 shadow-md">
                  <div className="flex items-center gap-3">
                    <div className="p-2.5 bg-white/20 rounded-xl">
                      <BellRing className="w-5 h-5 text-white" />
                    </div>
                    <div>
                      <h4 className="text-sm font-black">Attention Needed at Counter!</h4>
                      <p className="text-xs text-white/90">
                        {needsPrintCount > 0 && `${needsPrintCount} order(s) waiting to be printed. `}
                        {cashDueCount > 0 && `₹${metrics.counter_due_amount || 0} cash pending collection.`}
                      </p>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    {needsPrintCount > 0 && (
                      <button
                        onClick={() => setActiveTab('queue')}
                        className="px-4 py-2 bg-white text-amber-900 rounded-xl text-xs font-bold shadow-sm hover:bg-amber-50"
                      >
                        Print Now ➔
                      </button>
                    )}
                    {cashDueCount > 0 && (
                      <button
                        onClick={() => setActiveTab('payments')}
                        className="px-4 py-2 bg-white text-orange-900 rounded-xl text-xs font-bold shadow-sm hover:bg-orange-50"
                      >
                        Collect Cash ➔
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Recent Orders List */}
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-base font-black text-slate-900">Recent Customer Orders</h3>
                    <p className="text-xs text-slate-500">Live order feed from walk-in customers and QR scans.</p>
                  </div>
                  <button
                    onClick={() => setActiveTab('orders')}
                    className="text-xs font-bold text-blue-600 hover:text-blue-800 flex items-center gap-1"
                  >
                    View All Orders ({orders.length}) <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                {orders.length === 0 ? (
                  <div className="p-12 text-center bg-white rounded-2xl border border-slate-200">
                    <Printer className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <p className="text-sm font-bold text-slate-700">No orders received yet today</p>
                    <p className="text-xs text-slate-400 mt-1">Orders will stream here automatically when customers scan your counter QR code.</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3">
                    {orders.slice(0, 6).map((order) => (
                      <OrderCard 
                        key={order.id}
                        order={order}
                        onCollectPayment={collectPayment}
                        onUpdateStatus={handleUpdateOrderStatus}
                        onFileAction={handleOrderFileAction}
                      />
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ========================================================= */}
          {/* TAB: ORDERS & QUEUE (With Smart Filter & Search)           */}
          {/* ========================================================= */}
          {(activeTab === 'orders' || activeTab === 'queue') && (
            <div className="space-y-5">
              {/* Header Title + Stats */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-lg font-black text-slate-900">
                    {activeTab === 'orders' ? 'All Shop Orders' : 'Live Print Queue'}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {activeTab === 'orders' 
                      ? 'Filter, search, and manage customer orders and payment statuses.' 
                      : 'Jobs currently waiting to be printed on the shop workstation.'}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button onClick={exportOrders} className="px-3 py-2 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl text-xs font-bold text-slate-700 flex items-center gap-1.5 transition">
                    <Download className="w-3.5 h-3.5" /> Export CSV
                  </button>
                  <button onClick={() => fetchData(true)} className="px-3 py-2 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl text-xs font-bold text-slate-700 flex items-center gap-1.5 transition">
                    <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin text-blue-600' : ''}`} /> Refresh
                  </button>
                </div>
              </div>

              {/* Search & Filter Bar */}
              <div className="p-4 rounded-2xl bg-white border border-slate-200 space-y-3 shadow-xs">
                {/* Search Input */}
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={orderSearchQuery}
                    onChange={(e) => setOrderSearchQuery(e.target.value)}
                    placeholder="Search by customer name, phone number, order #, or document name..."
                    className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 placeholder-slate-400 focus:bg-white focus:outline-none focus:border-blue-500"
                  />
                  {orderSearchQuery && (
                    <button 
                      onClick={() => setOrderSearchQuery('')}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs font-bold"
                    >
                      Clear
                    </button>
                  )}
                </div>

                {/* Filter Pills */}
                {activeTab === 'orders' && (
                  <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100">
                    <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mr-1">Filter:</span>
                    
                    <button
                      onClick={() => setOrderStatusFilter('all')}
                      className={`px-3 py-1 rounded-xl text-xs font-bold transition ${
                        orderStatusFilter === 'all'
                          ? 'bg-blue-600 text-white shadow-xs'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      All Orders ({orders.length})
                    </button>

                    <button
                      onClick={() => setOrderStatusFilter('needs_print')}
                      className={`px-3 py-1 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
                        orderStatusFilter === 'needs_print'
                          ? 'bg-amber-600 text-white shadow-xs'
                          : 'bg-amber-50 text-amber-800 hover:bg-amber-100'
                      }`}
                    >
                      <Clock className="w-3 h-3" />
                      Needs Print ({needsPrintCount})
                    </button>

                    <button
                      onClick={() => setOrderStatusFilter('cash_due')}
                      className={`px-3 py-1 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
                        orderStatusFilter === 'cash_due'
                          ? 'bg-orange-600 text-white shadow-xs'
                          : 'bg-orange-50 text-orange-800 hover:bg-orange-100'
                      }`}
                    >
                      <Receipt className="w-3 h-3" />
                      Cash Due ({cashDueCount})
                    </button>

                    <button
                      onClick={() => setOrderStatusFilter('ready')}
                      className={`px-3 py-1 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
                        orderStatusFilter === 'ready'
                          ? 'bg-blue-600 text-white shadow-xs'
                          : 'bg-blue-50 text-blue-800 hover:bg-blue-100'
                      }`}
                    >
                      <PackageCheck className="w-3 h-3" />
                      Ready for Pickup ({readyCount})
                    </button>

                    <button
                      onClick={() => setOrderStatusFilter('completed')}
                      className={`px-3 py-1 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
                        orderStatusFilter === 'completed'
                          ? 'bg-emerald-600 text-white shadow-xs'
                          : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                      }`}
                    >
                      <CheckCircle2 className="w-3 h-3" />
                      Completed ({completedCount})
                    </button>
                  </div>
                )}
              </div>

              {/* Order Cards List */}
              {filteredOrders.length === 0 ? (
                <div className="p-12 text-center bg-white rounded-2xl border border-slate-200">
                  <Printer className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                  <p className="text-sm font-bold text-slate-700">No matching orders found</p>
                  <p className="text-xs text-slate-400 mt-1">
                    {orderSearchQuery ? `No results for "${orderSearchQuery}". Try clearing the search.` : 'No orders in this category.'}
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredOrders.map((order) => (
                    <OrderCard 
                      key={order.id}
                      order={order}
                      onCollectPayment={collectPayment}
                      onUpdateStatus={handleUpdateOrderStatus}
                      onFileAction={handleOrderFileAction}
                    />
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ========================================================= */}
          {/* TAB: COUNTER PAYMENTS (Cash Desk)                         */}
          {/* ========================================================= */}
          {activeTab === 'payments' && (
            <div className="space-y-5">
              {/* Header Summary */}
              <div className="p-6 rounded-2xl bg-gradient-to-r from-orange-50 to-amber-50 border border-orange-200 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <span className="text-[11px] font-black uppercase tracking-wider text-orange-700">Cashier Counter Desk</span>
                  <h3 className="text-xl font-black text-slate-900 mt-0.5">Counter Payments Due</h3>
                  <p className="text-xs text-slate-600 mt-1">
                    Customer selected "Pay at Shop Counter". Verify cash in hand before marking collected.
                  </p>
                </div>
                <div className="text-right">
                  <div className="text-3xl font-black text-orange-600">
                    ₹{metrics.counter_due_amount || 0}
                  </div>
                  <div className="text-xs font-bold text-slate-500">
                    {cashOrders.length} order(s) awaiting cash
                  </div>
                </div>
              </div>

              {cashOrders.length === 0 ? (
                <div className="p-12 text-center bg-white rounded-2xl border border-slate-200">
                  <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto mb-2" />
                  <h4 className="text-base font-bold text-slate-800">All Counter Payments Collected!</h4>
                  <p className="text-xs text-slate-500 mt-1">
                    There are no pending cash payments at the counter right now.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {cashOrders.map((order) => (
                    <div 
                      key={order.id} 
                      className="p-5 rounded-2xl bg-white border border-orange-200/90 shadow-xs flex flex-wrap items-center justify-between gap-4 hover:shadow-sm transition"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="px-2.5 py-0.5 rounded-lg bg-orange-100 text-orange-900 font-mono text-xs font-black">
                            #{order.order_number || order.id?.slice(-4)}
                          </span>
                          <span className="text-sm font-black text-slate-900">
                            {order.customer_name || 'Walk-in Customer'}
                          </span>
                          <span className="text-xs text-slate-500 font-mono">
                            ({order.customer_phone || 'No Phone'})
                          </span>
                        </div>

                        <div className="text-xs text-slate-600 flex items-center gap-2">
                          <span className="font-semibold text-slate-800">
                            📄 {order.files?.[0]?.original_name || order.service_item?.name || 'Document'}
                          </span>
                          <span>•</span>
                          <span>{order.pricing_breakdown?.physical_sheets || order.pricing_breakdown?.sheets || 1} sheet(s)</span>
                          <span>•</span>
                          <span>{formatRelativeTime(order.created_at)}</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-4">
                        <div className="text-right">
                          <div className="text-xl font-black text-orange-600">
                            ₹{order.pricing_breakdown?.total_amount || 0}
                          </div>
                          <span className="text-[10px] font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200">
                            Cash Unpaid
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={() => collectPayment(order.id)}
                          className="px-5 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs shadow-md shadow-orange-500/20 flex items-center gap-1.5 transition"
                        >
                          <Receipt className="w-4 h-4" />
                          Collect Cash
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ========================================================= */}
          {/* TAB: PRICING CONFIGURATOR (Phase 3A Dynamic Pricing)        */}
          {/* ========================================================= */}
          {activeTab === 'pricing' && pricingData && (
            <div className="space-y-5">
              {/* Header & Controls */}
              <div className="p-4 sm:p-6 rounded-2xl bg-white border border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-xs">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 mb-1">
                    <h3 className="text-base sm:text-lg font-black text-slate-900">Printing Pricing & Rate Card</h3>
                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-200 shrink-0">
                      Rate Card v{pricingData.version || pricingData.pricing?.pricing_version || 1}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 max-w-2xl">
                    Configure your shop's Xerox & Printer rates, print sides, paper sizes, and finishing charges. 
                    Customer orders and quotes automatically calculate based on these rates.
                  </p>
                </div>
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full md:w-auto shrink-0">
                  <button
                    type="button"
                    id="btn-save-pricing"
                    onClick={async () => {
                      setSavingPricing(true);
                      setAdminError('');
                      try {
                        const updated = await apiRequest('/api/admin/pricing', {
                          method: 'PUT',
                          headers: { ...authHeaders, 'Content-Type': 'application/json' },
                          body: JSON.stringify({ pricing: pricingData.pricing })
                        });
                        setPricingData(updated);
                        showToast(`Pricing saved successfully! (Version ${updated.version})`);
                      } catch (error) {
                        setAdminError(error.message);
                      } finally {
                        setSavingPricing(false);
                      }
                    }}
                    disabled={savingPricing}
                    className="order-1 sm:order-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-xs transition flex items-center justify-center gap-1.5"
                  >
                    {savingPricing ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        <span>Saving Rates...</span>
                      </>
                    ) : (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>Save Pricing Rates</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      setRefreshing(true);
                      try {
                        const refreshed = await apiRequest('/api/admin/pricing', { headers: authHeaders });
                        setPricingData(refreshed);
                        showToast('Pricing reloaded from server.');
                        setAdminError('');
                      } catch (err) {
                        setAdminError(err.message);
                      } finally {
                        setRefreshing(false);
                      }
                    }}
                    disabled={savingPricing || refreshing}
                    className="order-2 sm:order-1 px-4 py-2.5 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 font-bold text-xs transition flex items-center justify-center gap-1.5"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                    <span>Cancel Changes</span>
                  </button>
                </div>
              </div>

              {/* Group A: Service Base & Minimums */}
              <div className="p-4 sm:p-6 rounded-2xl bg-white border border-slate-200 space-y-4">
                <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                  <Store className="w-4 h-4 text-blue-600" />
                  <h4 className="text-sm font-black text-slate-900">A. Service Pricing & Order Charges</h4>
                </div>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
                  <div className="p-3 sm:p-4 rounded-xl bg-slate-50 border border-slate-200">
                    <span className="text-xs font-bold text-slate-700 block mb-0.5">Xerox Rate</span>
                    <div className="flex items-center gap-1">
                      <span className="text-slate-400 font-bold">₹</span>
                      <input
                        type="number"
                        min="0"
                        step="0.5"
                        value={pricingData.pricing.services?.xerox_base ?? pricingData.pricing.bw_single ?? 2.0}
                        onChange={(e) => {
                          const val = Math.max(0, Number(e.target.value));
                          setPricingData({
                            ...pricingData,
                            pricing: {
                              ...pricingData.pricing,
                              services: { ...(pricingData.pricing.services || {}), xerox_base: val }
                            }
                          });
                        }}
                        className="bg-transparent text-lg sm:text-xl font-black font-mono text-slate-900 w-full focus:outline-none"
                      />
                    </div>
                    <span className="text-[10px] text-slate-400 block">per sheet</span>
                  </div>

                  <div className="p-3 sm:p-4 rounded-xl bg-slate-50 border border-slate-200">
                    <span className="text-xs font-bold text-slate-700 block mb-0.5">Print Rate</span>
                    <div className="flex items-center gap-1">
                      <span className="text-slate-400 font-bold">₹</span>
                      <input
                        type="number"
                        min="0"
                        step="0.5"
                        value={pricingData.pricing.services?.printer_base ?? pricingData.pricing.bw_single ?? 3.0}
                        onChange={(e) => {
                          const val = Math.max(0, Number(e.target.value));
                          setPricingData({
                            ...pricingData,
                            pricing: {
                              ...pricingData.pricing,
                              services: { ...(pricingData.pricing.services || {}), printer_base: val }
                            }
                          });
                        }}
                        className="bg-transparent text-lg sm:text-xl font-black font-mono text-slate-900 w-full focus:outline-none"
                      />
                    </div>
                    <span className="text-[10px] text-slate-400 block">per sheet</span>
                  </div>

                  <div className="p-3 sm:p-4 rounded-xl bg-slate-50 border border-slate-200">
                    <span className="text-xs font-bold text-slate-700 block mb-0.5">Min. Order</span>
                    <div className="flex items-center gap-1">
                      <span className="text-slate-400 font-bold">₹</span>
                      <input
                        type="number"
                        min="0"
                        step="1"
                        value={pricingData.pricing.services?.min_order_amount ?? pricingData.pricing.min_order_amount ?? 0}
                        onChange={(e) => {
                          const val = Math.max(0, Number(e.target.value));
                          setPricingData({
                            ...pricingData,
                            pricing: {
                              ...pricingData.pricing,
                              min_order_amount: val,
                              services: { ...(pricingData.pricing.services || {}), min_order_amount: val }
                            }
                          });
                        }}
                        className="bg-transparent text-lg sm:text-xl font-black font-mono text-slate-900 w-full focus:outline-none"
                      />
                    </div>
                    <span className="text-[10px] text-slate-400 block">0 = none</span>
                  </div>

                  <div className="p-3 sm:p-4 rounded-xl bg-slate-50 border border-slate-200">
                    <span className="text-xs font-bold text-slate-700 block mb-0.5">Handling Fee</span>
                    <div className="flex items-center gap-1">
                      <span className="text-slate-400 font-bold">₹</span>
                      <input
                        type="number"
                        min="0"
                        step="0.5"
                        value={pricingData.pricing.services?.service_charge ?? 0.0}
                        onChange={(e) => {
                          const val = Math.max(0, Number(e.target.value));
                          setPricingData({
                            ...pricingData,
                            pricing: {
                              ...pricingData.pricing,
                              services: { ...(pricingData.pricing.services || {}), service_charge: val }
                            }
                          });
                        }}
                        className="bg-transparent text-lg sm:text-xl font-black font-mono text-slate-900 w-full focus:outline-none"
                      />
                    </div>
                    <span className="text-[10px] text-slate-400 block">per order</span>
                  </div>
                </div>
              </div>

              {/* Group B & C: Colour & Print Side Pricing (Xerox & Printer Matrix) */}
              <div className="p-4 sm:p-6 rounded-2xl bg-white border border-slate-200 space-y-5">
                <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                  <Layers className="w-4 h-4 text-blue-600" />
                  <div>
                    <h4 className="text-sm font-black text-slate-900">B & C. Colour & Print Side Pricing Matrix</h4>
                    <p className="text-xs text-slate-500">Configurable single-sided, double-sided (long edge), and double-sided (short edge) per service and colour mode.</p>
                  </div>
                </div>

                {/* Xerox Service Matrix */}
                <div className="p-3.5 sm:p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                      📄 Xerox Service Rates
                    </span>
                    <span className="text-[11px] text-slate-400">walk-in photocopying</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 sm:gap-3">
                    <div className="p-3 rounded-lg bg-white border border-slate-200">
                      <span className="text-[11px] font-bold text-slate-600 block mb-1">B&W Single</span>
                      <div className="flex items-center gap-1">
                        <span className="text-slate-400 font-bold text-xs">₹</span>
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          value={pricingData.pricing.sides?.xerox?.bw?.single ?? pricingData.pricing.bw_single ?? 2.0}
                          onChange={(e) => {
                            const val = Math.max(0, Number(e.target.value));
                            const updatedSides = structuredClone(pricingData.pricing.sides || {});
                            updatedSides.xerox = updatedSides.xerox || {};
                            updatedSides.xerox.bw = { ...(updatedSides.xerox.bw || {}), single: val };
                            setPricingData({
                              ...pricingData,
                              pricing: { ...pricingData.pricing, sides: updatedSides, bw_single: val }
                            });
                          }}
                          className="font-mono font-bold text-base text-slate-900 w-full focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="p-3 rounded-lg bg-white border border-slate-200">
                      <span className="text-[11px] font-bold text-slate-600 block mb-1">B&W Duplex (Long)</span>
                      <div className="flex items-center gap-1">
                        <span className="text-slate-400 font-bold text-xs">₹</span>
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          value={pricingData.pricing.sides?.xerox?.bw?.double_long ?? pricingData.pricing.bw_double ?? 3.0}
                          onChange={(e) => {
                            const val = Math.max(0, Number(e.target.value));
                            const updatedSides = structuredClone(pricingData.pricing.sides || {});
                            updatedSides.xerox = updatedSides.xerox || {};
                            updatedSides.xerox.bw = { ...(updatedSides.xerox.bw || {}), double_long: val };
                            setPricingData({
                              ...pricingData,
                              pricing: { ...pricingData.pricing, sides: updatedSides, bw_double: val }
                            });
                          }}
                          className="font-mono font-bold text-base text-slate-900 w-full focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="p-3 rounded-lg bg-white border border-slate-200">
                      <span className="text-[11px] font-bold text-slate-600 block mb-1">B&W Duplex (Short)</span>
                      <div className="flex items-center gap-1">
                        <span className="text-slate-400 font-bold text-xs">₹</span>
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          value={pricingData.pricing.sides?.xerox?.bw?.double_short ?? pricingData.pricing.bw_double ?? 3.0}
                          onChange={(e) => {
                            const val = Math.max(0, Number(e.target.value));
                            const updatedSides = structuredClone(pricingData.pricing.sides || {});
                            updatedSides.xerox = updatedSides.xerox || {};
                            updatedSides.xerox.bw = { ...(updatedSides.xerox.bw || {}), double_short: val };
                            setPricingData({
                              ...pricingData,
                              pricing: { ...pricingData.pricing, sides: updatedSides }
                            });
                          }}
                          className="font-mono font-bold text-base text-slate-900 w-full focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="p-3 rounded-lg bg-white border border-slate-200">
                      <span className="text-[11px] font-bold text-slate-600 block mb-1">Colour Single</span>
                      <div className="flex items-center gap-1">
                        <span className="text-slate-400 font-bold text-xs">₹</span>
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          value={pricingData.pricing.sides?.xerox?.color?.single ?? pricingData.pricing.color_single ?? 8.0}
                          onChange={(e) => {
                            const val = Math.max(0, Number(e.target.value));
                            const updatedSides = structuredClone(pricingData.pricing.sides || {});
                            updatedSides.xerox = updatedSides.xerox || {};
                            updatedSides.xerox.color = { ...(updatedSides.xerox.color || {}), single: val };
                            setPricingData({
                              ...pricingData,
                              pricing: { ...pricingData.pricing, sides: updatedSides }
                            });
                          }}
                          className="font-mono font-bold text-base text-slate-900 w-full focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="p-3 rounded-lg bg-white border border-slate-200">
                      <span className="text-[11px] font-bold text-slate-600 block mb-1">Colour Duplex (Long)</span>
                      <div className="flex items-center gap-1">
                        <span className="text-slate-400 font-bold text-xs">₹</span>
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          value={pricingData.pricing.sides?.xerox?.color?.double_long ?? pricingData.pricing.color_double ?? 15.0}
                          onChange={(e) => {
                            const val = Math.max(0, Number(e.target.value));
                            const updatedSides = structuredClone(pricingData.pricing.sides || {});
                            updatedSides.xerox = updatedSides.xerox || {};
                            updatedSides.xerox.color = { ...(updatedSides.xerox.color || {}), double_long: val };
                            setPricingData({
                              ...pricingData,
                              pricing: { ...pricingData.pricing, sides: updatedSides }
                            });
                          }}
                          className="font-mono font-bold text-base text-slate-900 w-full focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="p-3 rounded-lg bg-white border border-slate-200">
                      <span className="text-[11px] font-bold text-slate-600 block mb-1">Colour Duplex (Short)</span>
                      <div className="flex items-center gap-1">
                        <span className="text-slate-400 font-bold text-xs">₹</span>
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          value={pricingData.pricing.sides?.xerox?.color?.double_short ?? pricingData.pricing.color_double ?? 15.0}
                          onChange={(e) => {
                            const val = Math.max(0, Number(e.target.value));
                            const updatedSides = structuredClone(pricingData.pricing.sides || {});
                            updatedSides.xerox = updatedSides.xerox || {};
                            updatedSides.xerox.color = { ...(updatedSides.xerox.color || {}), double_short: val };
                            setPricingData({
                              ...pricingData,
                              pricing: { ...pricingData.pricing, sides: updatedSides }
                            });
                          }}
                          className="font-mono font-bold text-base text-slate-900 w-full focus:outline-none"
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {/* Printer Service Matrix */}
                <div className="p-3.5 sm:p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                      🖨️ Printer Service Rates
                    </span>
                    <span className="text-[11px] text-slate-400">digital document printing</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 sm:gap-3">
                    <div className="p-3 rounded-lg bg-white border border-slate-200">
                      <span className="text-[11px] font-bold text-slate-600 block mb-1">B&W Single</span>
                      <div className="flex items-center gap-1">
                        <span className="text-slate-400 font-bold text-xs">₹</span>
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          value={pricingData.pricing.sides?.printer?.bw?.single ?? pricingData.pricing.bw_single ?? 3.0}
                          onChange={(e) => {
                            const val = Math.max(0, Number(e.target.value));
                            const updatedSides = structuredClone(pricingData.pricing.sides || {});
                            updatedSides.printer = updatedSides.printer || {};
                            updatedSides.printer.bw = { ...(updatedSides.printer.bw || {}), single: val };
                            setPricingData({
                              ...pricingData,
                              pricing: { ...pricingData.pricing, sides: updatedSides }
                            });
                          }}
                          className="font-mono font-bold text-base text-slate-900 w-full focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="p-3 rounded-lg bg-white border border-slate-200">
                      <span className="text-[11px] font-bold text-slate-600 block mb-1">B&W Duplex (Long)</span>
                      <div className="flex items-center gap-1">
                        <span className="text-slate-400 font-bold text-xs">₹</span>
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          value={pricingData.pricing.sides?.printer?.bw?.double_long ?? pricingData.pricing.bw_double ?? 4.5}
                          onChange={(e) => {
                            const val = Math.max(0, Number(e.target.value));
                            const updatedSides = structuredClone(pricingData.pricing.sides || {});
                            updatedSides.printer = updatedSides.printer || {};
                            updatedSides.printer.bw = { ...(updatedSides.printer.bw || {}), double_long: val };
                            setPricingData({
                              ...pricingData,
                              pricing: { ...pricingData.pricing, sides: updatedSides }
                            });
                          }}
                          className="font-mono font-bold text-base text-slate-900 w-full focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="p-3 rounded-lg bg-white border border-slate-200">
                      <span className="text-[11px] font-bold text-slate-600 block mb-1">B&W Duplex (Short)</span>
                      <div className="flex items-center gap-1">
                        <span className="text-slate-400 font-bold text-xs">₹</span>
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          value={pricingData.pricing.sides?.printer?.bw?.double_short ?? pricingData.pricing.bw_double ?? 4.5}
                          onChange={(e) => {
                            const val = Math.max(0, Number(e.target.value));
                            const updatedSides = structuredClone(pricingData.pricing.sides || {});
                            updatedSides.printer = updatedSides.printer || {};
                            updatedSides.printer.bw = { ...(updatedSides.printer.bw || {}), double_short: val };
                            setPricingData({
                              ...pricingData,
                              pricing: { ...pricingData.pricing, sides: updatedSides }
                            });
                          }}
                          className="font-mono font-bold text-base text-slate-900 w-full focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="p-3 rounded-lg bg-white border border-slate-200">
                      <span className="text-[11px] font-bold text-slate-600 block mb-1">Colour Single</span>
                      <div className="flex items-center gap-1">
                        <span className="text-slate-400 font-bold text-xs">₹</span>
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          value={pricingData.pricing.sides?.printer?.color?.single ?? pricingData.pricing.color_single ?? 10.0}
                          onChange={(e) => {
                            const val = Math.max(0, Number(e.target.value));
                            const updatedSides = structuredClone(pricingData.pricing.sides || {});
                            updatedSides.printer = updatedSides.printer || {};
                            updatedSides.printer.color = { ...(updatedSides.printer.color || {}), single: val };
                            setPricingData({
                              ...pricingData,
                              pricing: { ...pricingData.pricing, sides: updatedSides, color_single: val }
                            });
                          }}
                          className="font-mono font-bold text-base text-slate-900 w-full focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="p-3 rounded-lg bg-white border border-slate-200">
                      <span className="text-[11px] font-bold text-slate-600 block mb-1">Colour Duplex (Long)</span>
                      <div className="flex items-center gap-1">
                        <span className="text-slate-400 font-bold text-xs">₹</span>
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          value={pricingData.pricing.sides?.printer?.color?.double_long ?? pricingData.pricing.color_double ?? 18.0}
                          onChange={(e) => {
                            const val = Math.max(0, Number(e.target.value));
                            const updatedSides = structuredClone(pricingData.pricing.sides || {});
                            updatedSides.printer = updatedSides.printer || {};
                            updatedSides.printer.color = { ...(updatedSides.printer.color || {}), double_long: val };
                            setPricingData({
                              ...pricingData,
                              pricing: { ...pricingData.pricing, sides: updatedSides, color_double: val }
                            });
                          }}
                          className="font-mono font-bold text-base text-slate-900 w-full focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="p-3 rounded-lg bg-white border border-slate-200">
                      <span className="text-[11px] font-bold text-slate-600 block mb-1">Colour Duplex (Short)</span>
                      <div className="flex items-center gap-1">
                        <span className="text-slate-400 font-bold text-xs">₹</span>
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          value={pricingData.pricing.sides?.printer?.color?.double_short ?? pricingData.pricing.color_double ?? 18.0}
                          onChange={(e) => {
                            const val = Math.max(0, Number(e.target.value));
                            const updatedSides = structuredClone(pricingData.pricing.sides || {});
                            updatedSides.printer = updatedSides.printer || {};
                            updatedSides.printer.color = { ...(updatedSides.printer.color || {}), double_short: val };
                            setPricingData({
                              ...pricingData,
                              pricing: { ...pricingData.pricing, sides: updatedSides }
                            });
                          }}
                          className="font-mono font-bold text-base text-slate-900 w-full focus:outline-none"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Group D: Paper Size Pricing (A4, A3, A5, Legal, Letter) */}
              <div className="p-4 sm:p-6 rounded-2xl bg-white border border-slate-200 space-y-4">
                <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                  <FileText className="w-4 h-4 text-blue-600" />
                  <div>
                    <h4 className="text-sm font-black text-slate-900">D. Paper Size Pricing (Surcharges per Sheet)</h4>
                    <p className="text-xs text-slate-500">Configure paper size price adjustments added per physical sheet printed.</p>
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 sm:gap-3">
                  {['A4', 'A3', 'A5', 'Legal', 'Letter'].map((size) => (
                    <div key={size} className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <span className="text-xs font-bold text-slate-700 block mb-1">{size} Paper</span>
                      <div className="flex items-center gap-1">
                        <span className="text-slate-400 font-bold text-xs">₹</span>
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          value={pricingData.pricing.paper_sizes?.[size] ?? (size === 'A3' ? 6 : size === 'Legal' ? 1 : 0)}
                          onChange={(e) => {
                            const val = Math.max(0, Number(e.target.value));
                            setPricingData({
                              ...pricingData,
                              pricing: {
                                ...pricingData.pricing,
                                paper_sizes: { ...(pricingData.pricing.paper_sizes || {}), [size]: val }
                              }
                            });
                          }}
                          className="font-mono font-black text-base text-slate-900 w-full focus:outline-none"
                        />
                      </div>
                      <span className="text-[10px] text-slate-400">{size === 'A4' ? 'standard base' : `+₹${pricingData.pricing.paper_sizes?.[size] ?? 0}/sheet`}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Group E: Pages Per Sheet Pricing (N-up) */}
              <div className="p-4 sm:p-6 rounded-2xl bg-white border border-slate-200 space-y-4">
                <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                  <Copy className="w-4 h-4 text-blue-600" />
                  <div>
                    <h4 className="text-sm font-black text-slate-900">E. Pages Per Sheet (N-Up) Rules & Discounts</h4>
                    <p className="text-xs text-slate-500">Physical sheets automatically divide by N-up faces. You can also configure optional discounts (0% – 100%) for multi-page tiling.</p>
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5 sm:gap-3">
                  {[1, 2, 4, 6, 8, 9, 16].map((nup) => (
                    <div key={nup} className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-center">
                      <span className="text-xs font-black text-slate-800 block mb-1">{nup}-Up</span>
                      <div className="flex items-center justify-center gap-1">
                        <input
                          type="number"
                          min="0"
                          max="100"
                          step="5"
                          value={pricingData.pricing.nup_discounts?.[nup] ?? 0}
                          onChange={(e) => {
                            const val = Math.min(100, Math.max(0, Number(e.target.value)));
                            setPricingData({
                              ...pricingData,
                              pricing: {
                                ...pricingData.pricing,
                                nup_discounts: { ...(pricingData.pricing.nup_discounts || {}), [nup]: val }
                              }
                            });
                          }}
                          className="font-mono font-black text-base text-center text-slate-900 w-12 bg-white border border-slate-200 rounded px-1 focus:outline-none"
                        />
                        <span className="text-xs font-bold text-slate-400">%</span>
                      </div>
                      <span className="text-[10px] text-slate-400 block mt-1">discount</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Group F: Paper Types & Additional Pricing Settings */}
              <div className="p-4 sm:p-6 rounded-2xl bg-white border border-slate-200 space-y-4">
                <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                  <Settings className="w-4 h-4 text-blue-600" />
                  <div>
                    <h4 className="text-sm font-black text-slate-900">F. Paper Types & Additional Settings</h4>
                    <p className="text-xs text-slate-500">Paper types, custom margins, and custom scaling charges.</p>
                  </div>
                </div>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
                  {Object.entries({
                    plain: 'Plain Paper (75-80 GSM)',
                    bond: 'Executive Bond Paper',
                    glossy: 'Glossy Photo Paper',
                    cardstock: 'Heavy Cardstock (250+ GSM)'
                  }).map(([key, label]) => (
                    <div key={key} className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                      <span className="text-xs font-bold text-slate-700 block mb-1 truncate">{label}</span>
                      <div className="flex items-center gap-1">
                        <span className="text-slate-400 font-bold text-xs">₹</span>
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          value={pricingData.pricing.paper_types?.[key] ?? (key === 'bond' ? 2 : key === 'glossy' ? 8 : key === 'cardstock' ? 6 : 0)}
                          onChange={(e) => {
                            const val = Math.max(0, Number(e.target.value));
                            setPricingData({
                              ...pricingData,
                              pricing: {
                                ...pricingData.pricing,
                                paper_types: { ...(pricingData.pricing.paper_types || {}), [key]: val }
                              }
                            });
                          }}
                          className="font-mono font-bold text-base text-slate-900 w-full focus:outline-none"
                        />
                      </div>
                      <span className="text-[10px] text-slate-400 block truncate">added per sheet</span>
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-4 pt-1">
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                    <span className="text-xs font-bold text-slate-700 block mb-1">Custom Margins Fee</span>
                    <div className="flex items-center gap-1">
                      <span className="text-slate-400 font-bold text-xs">₹</span>
                      <input
                        type="number"
                        step="0.5"
                        min="0"
                        value={pricingData.pricing.custom_margins_fee ?? 0}
                        onChange={(e) => {
                          const val = Math.max(0, Number(e.target.value));
                          setPricingData({
                            ...pricingData,
                            pricing: { ...pricingData.pricing, custom_margins_fee: val }
                          });
                        }}
                        className="font-mono font-bold text-base text-slate-900 w-full focus:outline-none"
                      />
                    </div>
                    <span className="text-[10px] text-slate-400">charge per file copy when customer requests custom margins</span>
                  </div>

                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                    <span className="text-xs font-bold text-slate-700 block mb-1">Custom Scaling Fee</span>
                    <div className="flex items-center gap-1">
                      <span className="text-slate-400 font-bold text-xs">₹</span>
                      <input
                        type="number"
                        step="0.5"
                        min="0"
                        value={pricingData.pricing.custom_scaling_fee ?? 0}
                        onChange={(e) => {
                          const val = Math.max(0, Number(e.target.value));
                          setPricingData({
                            ...pricingData,
                            pricing: { ...pricingData.pricing, custom_scaling_fee: val }
                          });
                        }}
                        className="font-mono font-bold text-base text-slate-900 w-full focus:outline-none"
                      />
                    </div>
                    <span className="text-[10px] text-slate-400">charge per file copy when customer requests custom percentage scale</span>
                  </div>
                </div>
              </div>

              {/* Finishing Services & Volume Discounts */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Finishing Services */}
                <div className="p-6 rounded-2xl bg-white border border-slate-200 space-y-4">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                    <div className="flex items-center gap-2">
                      <Zap className="w-4 h-4 text-blue-600" />
                      <h4 className="text-sm font-black text-slate-900">Finishing Services</h4>
                    </div>
                    <span className="text-[11px] text-slate-400">toggles & rates</span>
                  </div>

                  <div className="space-y-3">
                    {pricingData.pricing.finishing && Object.entries(pricingData.pricing.finishing).map(([fKey, fItem]) => (
                      <div key={fKey} className="p-3 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <input
                            type="checkbox"
                            checked={Boolean(fItem.enabled)}
                            onChange={(e) => {
                              const updatedFinishing = {
                                ...pricingData.pricing.finishing,
                                [fKey]: { ...fItem, enabled: e.target.checked }
                              };
                              setPricingData({
                                ...pricingData,
                                pricing: { ...pricingData.pricing, finishing: updatedFinishing }
                              });
                            }}
                            className="w-4 h-4 rounded text-blue-600 border-slate-300 focus:ring-blue-500"
                          />
                          <div>
                            <span className="text-xs font-bold text-slate-800 block">{fItem.name || fKey}</span>
                            <span className="text-[10px] text-slate-400">{fItem.enabled ? 'Enabled on storefront' : 'Disabled'}</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 bg-white px-2.5 py-1 rounded-lg border border-slate-200">
                          <span className="text-xs font-bold text-slate-400">₹</span>
                          <input
                            type="number"
                            step="1"
                            min="0"
                            value={fItem.price ?? 0}
                            disabled={!fItem.enabled}
                            onChange={(e) => {
                              const val = Math.max(0, Number(e.target.value));
                              const updatedFinishing = {
                                ...pricingData.pricing.finishing,
                                [fKey]: { ...fItem, price: val }
                              };
                              setPricingData({
                                ...pricingData,
                                pricing: { ...pricingData.pricing, finishing: updatedFinishing }
                              });
                            }}
                            className="font-mono font-bold text-xs text-slate-900 w-16 focus:outline-none"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Volume Discounts */}
                <div className="p-4 sm:p-6 rounded-2xl bg-white border border-slate-200 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                    <div className="flex items-center gap-2">
                      <BarChart3 className="w-4 h-4 text-blue-600 shrink-0" />
                      <h4 className="text-sm font-black text-slate-900">Volume Discounts (Bulk Slabs)</h4>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const current = Array.isArray(pricingData.pricing.volume_discounts) ? [...pricingData.pricing.volume_discounts] : [];
                        const last = current[current.length - 1];
                        const nextMin = last ? Number(last.max_pages) + 1 : 1;
                        current.push({ min_pages: nextMin, max_pages: nextMin + 100, discount_percent: 10 });
                        setPricingData({
                          ...pricingData,
                          pricing: { ...pricingData.pricing, volume_discounts: current }
                        });
                      }}
                      className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 text-xs font-bold transition flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add Tier
                    </button>
                  </div>

                  <div className="space-y-2.5">
                    {Array.isArray(pricingData.pricing.volume_discounts) && pricingData.pricing.volume_discounts.map((slab, idx) => (
                      <div key={idx} className="p-3 rounded-xl border border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                          <span className="text-xs font-bold text-slate-500">Tier {idx + 1}:</span>
                          <input
                            type="number"
                            min="1"
                            value={slab.min_pages}
                            onChange={(e) => {
                              const val = Math.max(1, Number(e.target.value));
                              const current = [...pricingData.pricing.volume_discounts];
                              current[idx] = { ...slab, min_pages: val };
                              setPricingData({
                                ...pricingData,
                                pricing: { ...pricingData.pricing, volume_discounts: current }
                              });
                            }}
                            className="w-14 font-mono text-xs p-1 bg-white border border-slate-200 rounded text-center"
                          />
                          <span className="text-xs text-slate-400">to</span>
                          <input
                            type="number"
                            min="1"
                            value={slab.max_pages}
                            onChange={(e) => {
                              const val = Math.max(1, Number(e.target.value));
                              const current = [...pricingData.pricing.volume_discounts];
                              current[idx] = { ...slab, max_pages: val };
                              setPricingData({
                                ...pricingData,
                                pricing: { ...pricingData.pricing, volume_discounts: current }
                              });
                            }}
                            className="w-16 font-mono text-xs p-1 bg-white border border-slate-200 rounded text-center"
                          />
                          <span className="text-xs text-slate-400">sheets</span>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            min="0"
                            max="100"
                            value={slab.discount_percent}
                            onChange={(e) => {
                              const val = Math.min(100, Math.max(0, Number(e.target.value)));
                              const current = [...pricingData.pricing.volume_discounts];
                              current[idx] = { ...slab, discount_percent: val };
                              setPricingData({
                                ...pricingData,
                                pricing: { ...pricingData.pricing, volume_discounts: current }
                              });
                            }}
                            className="w-12 font-mono text-xs p-1 bg-white border border-slate-200 rounded text-center font-bold"
                          />
                          <span className="text-xs font-bold text-slate-500">% off</span>
                          {pricingData.pricing.volume_discounts.length > 1 && (
                            <button
                              type="button"
                              onClick={() => {
                                const current = pricingData.pricing.volume_discounts.filter((_, i) => i !== idx);
                                setPricingData({
                                  ...pricingData,
                                  pricing: { ...pricingData.pricing, volume_discounts: current }
                                });
                              }}
                              className="p-1 text-slate-400 hover:text-red-600 transition"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Bottom Action Footer */}
              <div className="p-4 rounded-2xl bg-white border border-slate-200 flex items-center justify-between">
                <span className="text-xs text-slate-500">
                  Shop ID: <code className="font-mono text-slate-700 font-bold">{currentShopId}</code> · 
                  All updates apply immediately to customer sessions.
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    setSavingPricing(true);
                    setAdminError('');
                    try {
                      const updated = await apiRequest('/api/admin/pricing', {
                        method: 'PUT',
                        headers: { ...authHeaders, 'Content-Type': 'application/json' },
                        body: JSON.stringify({ pricing: pricingData.pricing })
                      });
                      setPricingData(updated);
                      showToast(`Pricing saved successfully! (Version ${updated.version})`);
                    } catch (error) {
                      setAdminError(error.message);
                    } finally {
                      setSavingPricing(false);
                    }
                  }}
                  disabled={savingPricing}
                  className="btn-primary text-xs flex items-center gap-1.5"
                >
                  {savingPricing ? 'Saving Rates...' : 'Save All Pricing Changes'}
                </button>
              </div>
            </div>
          )}

          {/* ========================================================= */}
          {/* TAB: SERVICES CATALOG                                     */}
          {/* ========================================================= */}
          {activeTab === 'services' && (
            <div className="p-6 rounded-2xl bg-white border border-slate-200 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-black text-slate-900">Services Catalog</h3>
                  <p className="text-xs text-slate-500">Add binding, lamination, and scanning services shown on your storefront.</p>
                </div>
                <button
                  type="button"
                  className="px-3.5 py-2 rounded-xl bg-blue-50 text-blue-700 hover:bg-blue-100 font-bold text-xs flex items-center gap-1.5 transition"
                  onClick={() => setServicesData(prev => [...prev, {
                    id: `service_${Date.now()}`, category: 'Finishing', name: 'New Service', price: 20, turnaround: '15 mins', enabled: true
                  }])}
                >
                  <Plus className="w-4 h-4" /> Add Service
                </button>
              </div>

              {servicesData.length === 0 ? (
                <p className="text-xs text-slate-400">No extra services configured yet.</p>
              ) : (
                <div className="space-y-3">
                  {servicesData.map((service, index) => (
                    <div key={service.id} className="grid grid-cols-1 sm:grid-cols-12 gap-3 p-4 rounded-xl border border-slate-200 bg-slate-50/50 items-end">
                      <label className="sm:col-span-2">
                        <span className="mb-1 block text-[11px] font-bold text-slate-500">Category</span>
                        <input className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs" value={service.category} onChange={e => setServicesData(prev => prev.map((item, i) => i === index ? { ...item, category: e.target.value } : item))} />
                      </label>
                      <label className="sm:col-span-4">
                        <span className="mb-1 block text-[11px] font-bold text-slate-500">Service Name</span>
                        <input className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold" value={service.name} onChange={e => setServicesData(prev => prev.map((item, i) => i === index ? { ...item, name: e.target.value } : item))} />
                      </label>
                      <label className="sm:col-span-2">
                        <span className="mb-1 block text-[11px] font-bold text-slate-500">Price (₹)</span>
                        <input type="number" min="0" step="1" className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-mono font-bold" value={service.price} onChange={e => setServicesData(prev => prev.map((item, i) => i === index ? { ...item, price: e.target.value } : item))} />
                      </label>
                      <label className="sm:col-span-2">
                        <span className="mb-1 block text-[11px] font-bold text-slate-500">Turnaround</span>
                        <input className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs" value={service.turnaround || ''} onChange={e => setServicesData(prev => prev.map((item, i) => i === index ? { ...item, turnaround: e.target.value } : item))} />
                      </label>
                      <label className="flex items-center gap-1.5 text-xs font-bold text-slate-700 sm:col-span-1 pb-2">
                        <input type="checkbox" checked={service.enabled} onChange={e => setServicesData(prev => prev.map((item, i) => i === index ? { ...item, enabled: e.target.checked } : item))} />
                        Live
                      </label>
                      <button type="button" className="p-2 text-red-500 hover:bg-red-50 rounded-lg sm:col-span-1 justify-self-end" onClick={() => setServicesData(prev => prev.filter((_, i) => i !== index))}>
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <button type="button" disabled={savingServices} onClick={saveServices} className="btn-primary text-xs">
                {savingServices ? 'Saving…' : 'Save Services Catalog'}
              </button>
            </div>
          )}

          {/* ========================================================= */}
          {/* TAB: STATIONERY PRODUCTS STORE                            */}
          {/* ========================================================= */}
          {activeTab === 'products' && (
            <div className="space-y-6">
              {/* Product Store Stats Overview */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-xs">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Total Items</span>
                  <div className="text-2xl font-black text-slate-900 mt-0.5">{productsData.length}</div>
                  <span className="text-[10px] text-slate-500">in shop catalogue</span>
                </div>
                <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-xs">
                  <span className="text-[10px] font-bold text-emerald-600 uppercase tracking-wider block">Live & Active</span>
                  <div className="text-2xl font-black text-emerald-700 mt-0.5">
                    {productsData.filter(p => (p.status === 'active' || p.enabled !== false)).length}
                  </div>
                  <span className="text-[10px] text-slate-500">visible to customers</span>
                </div>
                <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-xs">
                  <span className="text-[10px] font-bold text-blue-600 uppercase tracking-wider block">Available Stock</span>
                  <div className="text-2xl font-black text-blue-700 mt-0.5">
                    {productsData.filter(p => (p.available !== false && p.stock > 0)).length}
                  </div>
                  <span className="text-[10px] text-slate-500">ready for purchase</span>
                </div>
                <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-xs">
                  <span className="text-[10px] font-bold text-rose-600 uppercase tracking-wider block">Out of Stock</span>
                  <div className="text-2xl font-black text-rose-700 mt-0.5">
                    {productsData.filter(p => (p.stock === 0 || p.available === false)).length}
                  </div>
                  <span className="text-[10px] text-slate-500">needs restocking</span>
                </div>
              </div>

              {/* Action & Filter Bar */}
              <div className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[280px]">
                  {/* Search Input */}
                  <div className="relative flex-1 min-w-[180px] max-w-sm">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      placeholder="Search by name, category, or SKU..."
                      value={productSearch}
                      onChange={(e) => setProductSearch(e.target.value)}
                      className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:outline-none focus:border-blue-500"
                    />
                  </div>

                  {/* Category Filter */}
                  <select
                    value={productCategoryFilter}
                    onChange={(e) => setProductCategoryFilter(e.target.value)}
                    className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold focus:bg-white focus:outline-none focus:border-blue-500"
                  >
                    <option value="All">All Categories</option>
                    {Array.from(new Set(productsData.map(p => p.category).filter(Boolean))).map(cat => (
                      <option key={cat} value={cat}>{cat}</option>
                    ))}
                  </select>

                  {/* Status Filter */}
                  <select
                    value={productStatusFilter}
                    onChange={(e) => setProductStatusFilter(e.target.value)}
                    className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold focus:bg-white focus:outline-none focus:border-blue-500"
                  >
                    <option value="All">All Statuses</option>
                    <option value="active">Live & Active</option>
                    <option value="disabled">Disabled</option>
                    <option value="in_stock">In Stock (&gt;0)</option>
                    <option value="out_of_stock">Out of Stock (0)</option>
                  </select>
                </div>

                <button
                  type="button"
                  onClick={() => setShowAddForm(!showAddForm)}
                  className="inline-flex items-center gap-2 px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-xl shadow-brand transition active:scale-95"
                >
                  <Plus className="w-4 h-4" />
                  <span>{showAddForm ? 'Close Add Form' : 'Add New Product'}</span>
                </button>
              </div>

              {/* Add Product Collapsible Panel */}
              {showAddForm && (
                <div className="p-6 rounded-2xl bg-white border border-blue-200 shadow-md">
                  <div className="flex items-center justify-between pb-3 mb-4 border-b border-slate-100">
                    <div>
                      <h3 className="text-base font-black text-slate-900">Add Stationery Product</h3>
                      <p className="text-xs text-slate-500">Sell notebooks, pens, folders, and merchandise for instant counter pickup.</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowAddForm(false)}
                      className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <form onSubmit={handleAddProduct} className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">Product Name *</label>
                        <input
                          type="text"
                          required
                          placeholder="e.g. Classmate Spiral Notebook A4"
                          value={newProductName}
                          onChange={(e) => setNewProductName(e.target.value)}
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:outline-none focus:border-blue-500"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">Category *</label>
                        <div className="flex gap-2">
                          <select
                            value={newProductCategory}
                            onChange={(e) => setNewProductCategory(e.target.value)}
                            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:outline-none focus:border-blue-500"
                          >
                            <option value="Notebooks">Notebooks</option>
                            <option value="Pens & Markers">Pens & Markers</option>
                            <option value="Folders">Folders</option>
                            <option value="Paper">Paper</option>
                            <option value="Accessories">Accessories</option>
                            <option value="Files & Binders">Files & Binders</option>
                            <option value="Office Supplies">Office Supplies</option>
                            <option value="Custom">Custom...</option>
                          </select>
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">SKU / Code (Optional)</label>
                        <input
                          type="text"
                          placeholder="e.g. NB-A4-200"
                          value={newProductSku}
                          onChange={(e) => setNewProductSku(e.target.value)}
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:outline-none focus:border-blue-500"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">Selling Price (₹) *</label>
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          required
                          value={newProductPrice}
                          onChange={(e) => setNewProductPrice(e.target.value)}
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold focus:bg-white focus:outline-none focus:border-blue-500"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">Original / MRP Price (₹)</label>
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          placeholder="e.g. 140 (for discount badge)"
                          value={newProductOriginalPrice}
                          onChange={(e) => setNewProductOriginalPrice(e.target.value)}
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono focus:bg-white focus:outline-none focus:border-blue-500"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">Opening Stock *</label>
                        <input
                          type="number"
                          min="0"
                          step="1"
                          required
                          value={newProductStock}
                          onChange={(e) => setNewProductStock(e.target.value)}
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold focus:bg-white focus:outline-none focus:border-blue-500"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">Availability & Status</label>
                        <div className="flex items-center gap-3 pt-2">
                          <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 font-semibold cursor-pointer">
                            <input
                              type="checkbox"
                              checked={newProductAvailable}
                              onChange={(e) => setNewProductAvailable(e.target.checked)}
                              className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                            />
                            Available
                          </label>
                          <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 font-semibold cursor-pointer">
                            <input
                              type="checkbox"
                              checked={newProductStatus === 'active'}
                              onChange={(e) => setNewProductStatus(e.target.checked ? 'active' : 'disabled')}
                              className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                            />
                            Live
                          </label>
                        </div>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Product Description</label>
                      <textarea
                        rows="2"
                        placeholder="Detailed specifications, dimensions, sheet count, or brand info..."
                        value={newProductDescription}
                        onChange={(e) => setNewProductDescription(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:outline-none focus:border-blue-500"
                      />
                    </div>

                    {/* Image Upload Component */}
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Product Image (JPG, PNG, WebP up to 5MB)</label>
                      <div className="flex flex-wrap items-center gap-4 p-4 rounded-xl border border-dashed border-slate-300 bg-slate-50/70">
                        {newProductImage ? (
                          <div className="relative group">
                            <img
                              src={newProductImage}
                              alt="Preview"
                              className="w-20 h-20 rounded-xl object-cover border border-slate-200 bg-white shadow-xs"
                            />
                            <button
                              type="button"
                              onClick={() => setNewProductImage('')}
                              className="absolute -top-2 -right-2 p-1 bg-red-600 hover:bg-red-700 text-white rounded-full shadow-sm"
                              title="Remove image"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        ) : (
                          <div className="w-20 h-20 rounded-xl bg-slate-200/70 border border-slate-300 flex flex-col items-center justify-center text-slate-400">
                            <Image className="w-6 h-6" />
                            <span className="text-[9px] mt-0.5">No image</span>
                          </div>
                        )}

                        <div className="flex-1 min-w-[200px]">
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            onChange={async (e) => {
                              const file = e.target.files?.[0];
                              if (file) {
                                const url = await handleUploadProductImageFile(file);
                                if (url) setNewProductImage(url);
                              }
                            }}
                            className="text-xs text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100 cursor-pointer"
                          />
                          <p className="text-[11px] text-slate-400 mt-1">Images are safely stored and optimized for customer catalogue display.</p>
                          {uploadingImage && <span className="text-xs font-bold text-blue-600 mt-1 block">Uploading image...</span>}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => setShowAddForm(false)}
                        className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={savingProduct || uploadingImage}
                        className="btn-primary text-xs h-9 px-5"
                      >
                        <Plus className="w-4 h-4" />
                        <span>{savingProduct ? 'Saving Item...' : 'Save Product'}</span>
                      </button>
                    </div>
                  </form>
                </div>
              )}

              {/* Products Inventory List */}
              <div className="p-6 rounded-2xl bg-white border border-slate-200 shadow-xs">
                <div className="flex items-center justify-between mb-4 pb-2 border-b border-slate-100">
                  <div>
                    <h3 className="text-base font-black text-slate-900">Live Inventory Catalogue</h3>
                    <p className="text-xs text-slate-500">Products currently available for counter pickup orders.</p>
                  </div>
                  <span className="text-xs font-bold text-slate-500 font-mono">
                    Showing {
                      productsData
                        .filter(p => {
                          if (productCategoryFilter !== 'All' && p.category !== productCategoryFilter) return false;
                          if (productStatusFilter === 'active' && p.status !== 'active' && p.enabled === false) return false;
                          if (productStatusFilter === 'disabled' && (p.status === 'active' || p.enabled !== false)) return false;
                          if (productStatusFilter === 'in_stock' && p.stock <= 0) return false;
                          if (productStatusFilter === 'out_of_stock' && p.stock > 0) return false;
                          if (productSearch.trim()) {
                            const q = productSearch.toLowerCase();
                            return p.name?.toLowerCase().includes(q) || p.category?.toLowerCase().includes(q) || p.sku?.toLowerCase().includes(q);
                          }
                          return true;
                        }).length
                    } of {productsData.length} items
                  </span>
                </div>

                {productsData.length === 0 ? (
                  <div className="text-center py-12 text-slate-400">
                    <ShoppingBag className="w-10 h-10 mx-auto text-slate-300 mb-2" />
                    <p className="text-sm font-bold text-slate-600">No stationery items added yet.</p>
                    <p className="text-xs text-slate-400 mt-1">Click "Add New Product" above to create your first item.</p>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {productsData
                      .filter(p => {
                        if (productCategoryFilter !== 'All' && p.category !== productCategoryFilter) return false;
                        if (productStatusFilter === 'active' && p.status !== 'active' && p.enabled === false) return false;
                        if (productStatusFilter === 'disabled' && (p.status === 'active' || p.enabled !== false)) return false;
                        if (productStatusFilter === 'in_stock' && p.stock <= 0) return false;
                        if (productStatusFilter === 'out_of_stock' && p.stock > 0) return false;
                        if (productSearch.trim()) {
                          const q = productSearch.toLowerCase();
                          return p.name?.toLowerCase().includes(q) || p.category?.toLowerCase().includes(q) || p.sku?.toLowerCase().includes(q);
                        }
                        return true;
                      })
                      .map((prod) => (
                        <div key={prod.id} className="grid grid-cols-1 sm:grid-cols-12 gap-3 py-3.5 items-center hover:bg-slate-50/50 rounded-xl px-2 transition">
                          {/* Image & Title */}
                          <div className="sm:col-span-5 flex items-center gap-3">
                            {prod.image ? (
                              <img
                                src={prod.image}
                                alt={prod.name}
                                className="w-12 h-12 rounded-xl object-cover border border-slate-200 bg-white shrink-0"
                              />
                            ) : (
                              <div className="w-12 h-12 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400 shrink-0">
                                <ShoppingBag className="w-5 h-5" />
                              </div>
                            )}
                            <div className="min-w-0">
                              <span className="font-bold text-xs text-slate-900 block truncate">{prod.name}</span>
                              <div className="flex items-center gap-2 mt-0.5">
                                <span className="text-[10px] font-semibold text-blue-600 bg-blue-50 px-2 py-0.2 rounded-full border border-blue-100">
                                  {prod.category}
                                </span>
                                {prod.sku && <span className="text-[10px] text-slate-400 font-mono">#{prod.sku}</span>}
                              </div>
                              {prod.description && (
                                <p className="text-[11px] text-slate-400 truncate max-w-xs mt-0.5">{prod.description}</p>
                              )}
                            </div>
                          </div>

                          {/* Price & Original Price */}
                          <div className="sm:col-span-2">
                            <div className="flex items-baseline gap-1.5">
                              <span className="text-xs font-black text-slate-900 font-mono">₹{prod.price}</span>
                              {prod.original_price && prod.original_price > prod.price && (
                                <span className="text-[10px] text-slate-400 line-through font-mono">₹{prod.original_price}</span>
                              )}
                            </div>
                            <span className="text-[10px] text-slate-400">unit price</span>
                          </div>

                          {/* Stock & Quick Restock */}
                          <div className="sm:col-span-2">
                            <div className="flex items-center gap-1.5">
                              <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold font-mono ${
                                prod.stock === 0
                                  ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                  : prod.stock <= 5
                                  ? 'bg-amber-50 text-amber-700 border border-amber-200'
                                  : 'bg-slate-100 text-slate-700'
                              }`}>
                                {prod.stock} in stock
                              </span>
                            </div>
                            <span className={`text-[10px] block mt-0.5 ${prod.available !== false && prod.stock > 0 ? 'text-emerald-600 font-bold' : 'text-slate-400'}`}>
                              {prod.available !== false && prod.stock > 0 ? '● Available' : '○ Unavailable'}
                            </span>
                          </div>

                          {/* Actions: Live Toggle, Available Toggle, Edit, Delete */}
                          <div className="sm:col-span-3 flex items-center justify-end gap-2">
                            {/* Live Toggle */}
                            <button
                              type="button"
                              onClick={() => updateProduct({ ...prod, status: prod.status === 'active' ? 'disabled' : 'active', enabled: prod.status !== 'active' })}
                              className={`p-1.5 rounded-lg border text-xs font-bold transition flex items-center gap-1 ${
                                prod.status === 'active' || prod.enabled !== false
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                                  : 'bg-slate-100 text-slate-500 border-slate-200 hover:bg-slate-200'
                              }`}
                              title={prod.status === 'active' || prod.enabled !== false ? 'Live in Customer Store' : 'Hidden from Customer Store'}
                            >
                              {prod.status === 'active' || prod.enabled !== false ? (
                                <>
                                  <Eye className="w-3.5 h-3.5" />
                                  <span className="text-[10px]">Live</span>
                                </>
                              ) : (
                                <>
                                  <EyeOff className="w-3.5 h-3.5" />
                                  <span className="text-[10px]">Hidden</span>
                                </>
                              )}
                            </button>

                            {/* Edit Button */}
                            <button
                              type="button"
                              onClick={() => setEditingProduct({ ...prod })}
                              className="p-1.5 text-blue-600 hover:bg-blue-50 border border-transparent hover:border-blue-200 rounded-lg transition"
                              title="Edit product"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>

                            {/* Delete Button */}
                            <button
                              type="button"
                              onClick={() => handleDeleteProduct(prod.id)}
                              className="p-1.5 text-rose-500 hover:bg-rose-50 border border-transparent hover:border-rose-200 rounded-lg transition"
                              title="Delete product"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      ))}
                  </div>
                )}
              </div>

              {/* Edit Product Modal */}
              {editingProduct && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
                  <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 max-h-[90vh] overflow-y-auto">
                    <div className="flex items-center justify-between pb-3 mb-4 border-b border-slate-100">
                      <div>
                        <h3 className="text-base font-black text-slate-900">Edit Product</h3>
                        <p className="text-xs text-slate-500">Update pricing, inventory, image, or availability.</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setEditingProduct(null)}
                        className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <form onSubmit={handleSaveEditProduct} className="space-y-4">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">Product Name *</label>
                        <input
                          type="text"
                          required
                          value={editingProduct.name || ''}
                          onChange={(e) => setEditingProduct({ ...editingProduct, name: e.target.value })}
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:outline-none focus:border-blue-500"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">Category</label>
                          <input
                            type="text"
                            value={editingProduct.category || ''}
                            onChange={(e) => setEditingProduct({ ...editingProduct, category: e.target.value })}
                            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:outline-none focus:border-blue-500"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">SKU</label>
                          <input
                            type="text"
                            value={editingProduct.sku || ''}
                            onChange={(e) => setEditingProduct({ ...editingProduct, sku: e.target.value })}
                            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:outline-none focus:border-blue-500"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-3">
                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">Selling Price (₹)</label>
                          <input
                            type="number"
                            step="0.5"
                            min="0"
                            required
                            value={editingProduct.price ?? ''}
                            onChange={(e) => setEditingProduct({ ...editingProduct, price: e.target.value })}
                            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold focus:bg-white focus:outline-none focus:border-blue-500"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">Original Price (₹)</label>
                          <input
                            type="number"
                            step="0.5"
                            min="0"
                            value={editingProduct.original_price ?? ''}
                            onChange={(e) => setEditingProduct({ ...editingProduct, original_price: e.target.value })}
                            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono focus:bg-white focus:outline-none focus:border-blue-500"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">Stock Qty</label>
                          <input
                            type="number"
                            min="0"
                            step="1"
                            required
                            value={editingProduct.stock ?? ''}
                            onChange={(e) => setEditingProduct({ ...editingProduct, stock: e.target.value })}
                            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold focus:bg-white focus:outline-none focus:border-blue-500"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">Description</label>
                        <textarea
                          rows="2"
                          value={editingProduct.description || ''}
                          onChange={(e) => setEditingProduct({ ...editingProduct, description: e.target.value })}
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:outline-none focus:border-blue-500"
                        />
                      </div>

                      {/* Image Management */}
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">Product Image</label>
                        <div className="flex items-center gap-3 p-3 rounded-xl border border-slate-200 bg-slate-50">
                          {editingProduct.image ? (
                            <div className="relative group">
                              <img
                                src={editingProduct.image}
                                alt="Current"
                                className="w-16 h-16 rounded-xl object-cover border border-slate-200 bg-white"
                              />
                              <button
                                type="button"
                                onClick={() => setEditingProduct({ ...editingProduct, image: '' })}
                                className="absolute -top-1.5 -right-1.5 p-1 bg-red-600 hover:bg-red-700 text-white rounded-full shadow-sm"
                                title="Remove Image"
                              >
                                <X className="w-2.5 h-2.5" />
                              </button>
                            </div>
                          ) : (
                            <div className="w-16 h-16 rounded-xl bg-slate-200 border border-slate-300 flex items-center justify-center text-slate-400">
                              <Image className="w-5 h-5" />
                            </div>
                          )}

                          <div className="flex-1">
                            <input
                              type="file"
                              accept="image/png,image/jpeg,image/webp"
                              onChange={async (e) => {
                                const file = e.target.files?.[0];
                                if (file) {
                                  const url = await handleUploadProductImageFile(file);
                                  if (url) setEditingProduct({ ...editingProduct, image: url });
                                }
                              }}
                              className="text-xs text-slate-600 file:mr-2 file:py-1 file:px-2.5 file:rounded-lg file:border-0 file:text-xs file:font-bold file:bg-blue-50 file:text-blue-700 cursor-pointer"
                            />
                            {uploadingImage && <span className="text-[11px] font-bold text-blue-600 block mt-1">Uploading...</span>}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-4 pt-1">
                        <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 font-semibold cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(editingProduct.available)}
                            onChange={(e) => setEditingProduct({ ...editingProduct, available: e.target.checked })}
                            className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                          />
                          Available for Purchase
                        </label>
                        <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 font-semibold cursor-pointer">
                          <input
                            type="checkbox"
                            checked={editingProduct.status === 'active' || editingProduct.enabled !== false}
                            onChange={(e) => setEditingProduct({ ...editingProduct, status: e.target.checked ? 'active' : 'disabled', enabled: e.target.checked })}
                            className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                          />
                          Live in Store
                        </label>
                      </div>

                      <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                        <button
                          type="button"
                          onClick={() => setEditingProduct(null)}
                          className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={savingProduct || uploadingImage}
                          className="btn-primary text-xs h-9 px-5"
                        >
                          {savingProduct ? 'Saving...' : 'Update Product'}
                        </button>
                      </div>
                    </form>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ========================================================= */}
          {/* TAB: COUNTER QR POSTER                                    */}
          {/* ========================================================= */}
          {activeTab === 'qr' && (
            <div className="p-8 max-w-xl mx-auto text-center bg-white rounded-3xl border border-slate-200 shadow-sm">
              <span className="brand-badge text-xs">Counter Ready Poster</span>
              <h3 className="text-xl font-black text-slate-900 mt-2">Print & Display at Your Counter</h3>
              <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                Customers scan this QR code with their mobile phone camera to upload documents and print directly without saving phone numbers or sharing files on WhatsApp.
              </p>

              {/* Printable Flyer */}
              <div className="bg-white text-slate-900 p-8 rounded-3xl mt-6 shadow-md max-w-sm mx-auto border-4 border-slate-900 text-center">
                <div className="flex items-center justify-center gap-2 mb-2">
                  <Printer className="w-6 h-6 text-blue-600" />
                  <span className="text-base font-black tracking-tight uppercase">{shopInfo.name}</span>
                </div>
                <h4 className="text-2xl font-black text-slate-900 leading-tight">SCAN TO PRINT</h4>
                <p className="text-[11px] text-slate-600 font-bold mt-0.5">No WhatsApp • No Pendrive • Instant Print</p>

                <div className="my-5 p-3 bg-slate-50 border-2 border-dashed border-slate-300 rounded-2xl flex items-center justify-center">
                  <QRCodeSVG 
                    value={`${window.location.origin}/shop/${shopInfo.slug}`}
                    size={200}
                    level="H"
                    includeMargin={true}
                  />
                </div>

                <div className="text-[11px] font-bold text-slate-800 bg-blue-50 py-1.5 px-3 rounded-xl border border-blue-200">
                  ⚡ 1. Scan QR ➔ 2. Upload Document ➔ 3. Pay & Collect
                </div>
              </div>

              <button
                onClick={() => window.print()}
                className="btn-primary mt-6 text-xs"
              >
                <Download className="w-4 h-4" /> Print A4 Counter Flyer
              </button>
            </div>
          )}

          {/* ========================================================= */}
          {/* TAB: PRINTER & AGENT SETUP (PHASE 4 REDESIGN)             */}
          {/* ========================================================= */}
          {activeTab === 'agent' && (
            <div className="max-w-4xl">
              <PrinterAndAgentSetup
                shopId={currentShopId}
                authHeaders={authHeaders}
                socket={dashboardSocket}
                onStatusChange={(status) => {
                  setOverview(prev => prev ? {
                    ...prev,
                    hardware_status: { ...(prev.hardware_status || {}), ...status }
                  } : prev);
                  fetchData();
                }}
              />
            </div>
          )}

          {activeTab === 'diagnostics' && (
            <div className="max-w-5xl">
              <DiagnosticsAndConsole
                shopId={currentShopId}
                authHeaders={authHeaders}
                socket={dashboardSocket}
                orders={orders}
              />
            </div>
          )}

          {/* ========================================================= */}
          {/* TAB: SHOP PROFILE & SETTINGS                              */}
          {/* ========================================================= */}
          {activeTab === 'shop' && settingsData && (
            <div className="space-y-5 max-w-3xl">
              <div className="p-6 rounded-2xl bg-white border border-slate-200 space-y-4">
                <h3 className="text-base font-black text-slate-900">Shop Profile & Contact</h3>
                <div className="grid gap-3 sm:grid-cols-2">
                  {[
                    ['name', 'Shop Name'],
                    ['phone', 'Phone Number'],
                    ['address', 'Street Address'],
                    ['city', 'City'],
                    ['state', 'State'],
                    ['pincode', 'Postal Code']
                  ].map(([key, label]) => (
                    <label key={key} className={key === 'address' ? 'sm:col-span-2' : ''}>
                      <span className="mb-1 block text-xs font-bold text-slate-600">{label}</span>
                      <input 
                        type="text" 
                        value={settingsData[key] || ''} 
                        onChange={e => setSettingsData({ ...settingsData, [key]: e.target.value })} 
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs focus:bg-white focus:outline-none focus:border-blue-500 font-semibold" 
                      />
                    </label>
                  ))}
                </div>

                <label className="block">
                  <span className="mb-1 block text-xs font-bold text-slate-600">Shop UPI ID (for Customer QR payments)</span>
                  <input 
                    type="text" 
                    value={settingsData.settings?.upi_id || ''} 
                    onChange={e => setSettingsData({ ...settingsData, settings: { ...settingsData.settings, upi_id: e.target.value } })} 
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs focus:bg-white focus:outline-none focus:border-blue-500 font-mono font-bold" 
                  />
                </label>
              </div>

              {/* Customer Ordering Options */}
              <div className="p-6 rounded-2xl bg-white border border-slate-200 space-y-4">
                <h4 className="font-black text-slate-900 text-sm">Customer Ordering & Payment Methods</h4>
                <div className="grid gap-3 sm:grid-cols-3">
                  {[
                    ['accept_orders', 'Accept Online Orders'],
                    ['accept_cash_at_counter', 'Accept Cash at Desk'],
                    ['accept_online_payments', 'Accept UPI QR Payments']
                  ].map(([key, label]) => (
                    <label key={key} className="flex items-center gap-2 rounded-xl border border-slate-200 p-3 text-xs font-bold text-slate-700 bg-slate-50/50">
                      <input 
                        type="checkbox" 
                        checked={Boolean(settingsData.settings?.[key])} 
                        onChange={e => setSettingsData({ ...settingsData, settings: { ...settingsData.settings, [key]: e.target.checked } })} 
                      />
                      {label}
                    </label>
                  ))}
                </div>
              </div>

              {/* Opening Hours */}
              <div className="p-6 rounded-2xl bg-white border border-slate-200 space-y-4">
                <div className="flex items-center justify-between">
                  <h4 className="font-black text-slate-900 text-sm">Operating Hours & Schedule</h4>
                  <label className="flex items-center gap-2 text-xs font-bold text-slate-700">
                    <span>Timezone:</span>
                    <select
                      value={settingsData.settings?.timezone || 'Asia/Kolkata'}
                      onChange={e => setSettingsData({ ...settingsData, settings: { ...settingsData.settings, timezone: e.target.value } })}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold"
                    >
                      <option value="Asia/Kolkata">Asia/Kolkata (IST)</option>
                      <option value="America/New_York">America/New_York (EST)</option>
                      <option value="America/Los_Angeles">America/Los_Angeles (PST)</option>
                      <option value="Europe/London">Europe/London (GMT)</option>
                      <option value="UTC">UTC</option>
                    </select>
                  </label>
                </div>

                <div className="space-y-2">
                  {[
                    ['mon', 'Monday'], ['tue', 'Tuesday'], ['wed', 'Wednesday'], ['thu', 'Thursday'],
                    ['fri', 'Friday'], ['sat', 'Saturday'], ['sun', 'Sunday']
                  ].map(([day, label]) => {
                    const hours = settingsData.settings?.working_hours?.[day] || { open: '09:00', close: '20:00', closed: false };
                    return (
                      <div key={day} className="grid grid-cols-2 sm:grid-cols-4 gap-2 items-center rounded-xl bg-slate-50 p-2 text-xs font-semibold">
                        <span className="font-bold text-slate-800">{label}</span>
                        <label className="flex items-center gap-2 text-slate-600">
                          <input 
                            type="checkbox" 
                            checked={hours.closed} 
                            onChange={e => setSettingsData({
                              ...settingsData,
                              settings: { ...settingsData.settings, working_hours: { ...settingsData.settings?.working_hours, [day]: { ...hours, closed: e.target.checked } } }
                            })} 
                          />
                          Closed
                        </label>
                        <input 
                          type="time" 
                          value={hours.open} 
                          disabled={hours.closed} 
                          onChange={e => setSettingsData({
                            ...settingsData,
                            settings: { ...settingsData.settings, working_hours: { ...settingsData.settings?.working_hours, [day]: { ...hours, open: e.target.value } } }
                          })} 
                          className="rounded-lg border border-slate-200 bg-white px-2 py-1 disabled:opacity-50" 
                        />
                        <input 
                          type="time" 
                          value={hours.close} 
                          disabled={hours.closed} 
                          onChange={e => setSettingsData({
                            ...settingsData,
                            settings: { ...settingsData.settings, working_hours: { ...settingsData.settings?.working_hours, [day]: { ...hours, close: e.target.value } } }
                          })} 
                          className="rounded-lg border border-slate-200 bg-white px-2 py-1 disabled:opacity-50" 
                        />
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Temporary Shop Closure Override (Phase 3D) */}
              <div className="p-6 rounded-2xl bg-white border border-slate-200 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="font-black text-slate-900 text-sm">Temporary Shop Closure Override</h4>
                    <p className="text-xs text-slate-500">Temporarily pause incoming orders for machine maintenance, power cuts, or emergencies.</p>
                  </div>
                  <label className="flex items-center gap-2 cursor-pointer font-bold text-xs text-purple-700 bg-purple-50 border border-purple-200 px-3 py-1.5 rounded-xl">
                    <input
                      type="checkbox"
                      checked={Boolean(settingsData.settings?.temporary_closure?.active)}
                      onChange={e => setSettingsData({
                        ...settingsData,
                        settings: {
                          ...settingsData.settings,
                          temporary_closure: {
                            ...(settingsData.settings?.temporary_closure || {}),
                            active: e.target.checked
                          }
                        }
                      })}
                      className="w-4 h-4 accent-purple-600 rounded"
                    />
                    <span>Temporarily Closed</span>
                  </label>
                </div>

                {Boolean(settingsData.settings?.temporary_closure?.active) && (
                  <div className="grid gap-3 sm:grid-cols-2 pt-2 border-t border-slate-100">
                    <label className="block">
                      <span className="mb-1 block text-xs font-bold text-slate-600">Expected Reopen Date & Time</span>
                      <input
                        type="datetime-local"
                        value={settingsData.settings?.temporary_closure?.reopen_at ? new Date(settingsData.settings.temporary_closure.reopen_at).toISOString().slice(0, 16) : ''}
                        onChange={e => setSettingsData({
                          ...settingsData,
                          settings: {
                            ...settingsData.settings,
                            temporary_closure: {
                              ...(settingsData.settings?.temporary_closure || {}),
                              reopen_at: e.target.value ? new Date(e.target.value).toISOString() : null
                            }
                          }
                        })}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold"
                      />
                    </label>

                    <label className="block">
                      <span className="mb-1 block text-xs font-bold text-slate-600">Closure Reason (Shown to Customers)</span>
                      <input
                        type="text"
                        placeholder="e.g. Printer maintenance or staff lunch break"
                        value={settingsData.settings?.temporary_closure?.reason || ''}
                        onChange={e => setSettingsData({
                          ...settingsData,
                          settings: {
                            ...settingsData.settings,
                            temporary_closure: {
                              ...(settingsData.settings?.temporary_closure || {}),
                              reason: e.target.value
                            }
                          }
                        })}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold"
                      />
                    </label>
                  </div>
                )}
              </div>

              <button type="button" disabled={savingSettings} onClick={saveSettings} className="btn-primary text-xs">
                {savingSettings ? 'Saving…' : 'Save Shop Settings'}
              </button>
            </div>
          )}

          {/* ========================================================= */}
          {/* TAB: DAILY REPORTS                                        */}
          {/* ========================================================= */}
          {activeTab === 'reports' && (
            <div className="p-6 rounded-2xl bg-white border border-slate-200 space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-black text-slate-900">Daily Shop Closing Summary</h3>
                  <p className="text-xs text-slate-500">Official end-of-day register report: total orders, impressions, paid revenue, and counter payments due.</p>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="date"
                    value={reportDate}
                    onChange={(e) => {
                      setReportDate(e.target.value);
                      fetchDailyClosing(e.target.value);
                    }}
                    className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700"
                  />
                  <button
                    type="button"
                    onClick={() => fetchDailyClosing(reportDate)}
                    disabled={loadingReport}
                    className="btn-secondary text-xs flex items-center gap-1.5"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingReport ? 'animate-spin' : ''}`} />
                    <span>Refresh</span>
                  </button>
                  <button onClick={exportOrders} className="btn-secondary text-xs flex items-center gap-1.5">
                    <Download className="w-3.5 h-3.5" /> Export CSV
                  </button>
                  <button onClick={() => window.print()} className="btn-primary text-xs flex items-center gap-1.5">
                    <Receipt className="w-3.5 h-3.5" /> Print Register
                  </button>
                </div>
              </div>

              {/* Main Financials Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="p-4 bg-emerald-50/70 rounded-2xl border border-emerald-200">
                  <div className="text-xs text-emerald-800 font-bold">Settled Paid Revenue</div>
                  <div className="text-2xl font-black text-emerald-700 mt-1">
                    ₹{dailyClosingReport?.financials?.paid_revenue ?? metrics.today_revenue ?? 0}
                  </div>
                  <p className="text-[10.5px] text-emerald-600 mt-1">Collected via UPI & counter settled</p>
                </div>

                <div className="p-4 bg-amber-50/70 rounded-2xl border border-amber-200">
                  <div className="text-xs text-amber-800 font-bold">Counter Payments Due</div>
                  <div className="text-2xl font-black text-amber-700 mt-1">
                    ₹{dailyClosingReport?.financials?.counter_payments_due ?? 0}
                  </div>
                  <p className="text-[10.5px] text-amber-600 mt-1">Awaiting physical cash collection</p>
                </div>

                <div className="p-4 bg-blue-50/70 rounded-2xl border border-blue-200">
                  <div className="text-xs text-blue-800 font-bold">Total Orders Today</div>
                  <div className="text-2xl font-black text-blue-700 mt-1">
                    {dailyClosingReport?.total_orders ?? metrics.today_orders_count ?? 0}
                  </div>
                  <p className="text-[10.5px] text-blue-600 mt-1">Customer orders processed</p>
                </div>

                <div className="p-4 bg-purple-50/70 rounded-2xl border border-purple-200">
                  <div className="text-xs text-purple-800 font-bold">Total Impressions / Sheets</div>
                  <div className="text-2xl font-black text-purple-700 mt-1">
                    {dailyClosingReport?.impressions ?? metrics.uploaded_pages_today ?? 0}
                  </div>
                  <p className="text-[10.5px] text-purple-600 mt-1">Total physical sheets printed</p>
                </div>
              </div>

              {/* Sales Category Breakdown */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 flex items-center justify-between">
                  <div>
                    <span className="text-xs font-bold text-slate-500">Document Printing & Xerox Sales</span>
                    <h4 className="text-xl font-black text-slate-800 mt-0.5">
                      ₹{dailyClosingReport?.printing_sales ?? 0}
                    </h4>
                  </div>
                  <Printer className="w-8 h-8 text-blue-500 opacity-60" />
                </div>

                <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 flex items-center justify-between">
                  <div>
                    <span className="text-xs font-bold text-slate-500">Stationery & Products Sales</span>
                    <h4 className="text-xl font-black text-slate-800 mt-0.5">
                      ₹{dailyClosingReport?.product_sales ?? 0}
                    </h4>
                  </div>
                  <ShoppingBag className="w-8 h-8 text-emerald-500 opacity-60" />
                </div>
              </div>

              {/* Status Breakdown Bar */}
              <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 space-y-3">
                <h4 className="text-xs font-black uppercase text-slate-700 tracking-wider">
                  Order Status Breakdown for {reportDate}
                </h4>
                <div className="flex flex-wrap gap-2 text-xs">
                  <span className="px-3 py-1 bg-white border border-slate-200 rounded-xl font-bold text-slate-700">
                    Completed: <strong className="text-emerald-700">{dailyClosingReport?.status_breakdown?.completed || 0}</strong>
                  </span>
                  <span className="px-3 py-1 bg-white border border-slate-200 rounded-xl font-bold text-slate-700">
                    Ready for Pickup: <strong className="text-purple-700">{dailyClosingReport?.status_breakdown?.ready || 0}</strong>
                  </span>
                  <span className="px-3 py-1 bg-white border border-slate-200 rounded-xl font-bold text-slate-700">
                    Printing: <strong className="text-blue-700">{dailyClosingReport?.status_breakdown?.printing || 0}</strong>
                  </span>
                  <span className="px-3 py-1 bg-white border border-slate-200 rounded-xl font-bold text-slate-700">
                    In Queue: <strong className="text-amber-700">{dailyClosingReport?.status_breakdown?.queued || 0}</strong>
                  </span>
                  <span className="px-3 py-1 bg-white border border-slate-200 rounded-xl font-bold text-slate-700">
                    Cancelled: <strong className="text-red-700">{dailyClosingReport?.status_breakdown?.cancelled || 0}</strong>
                  </span>
                </div>
              </div>
            </div>
          )}


        </div>
      </main>

      {/* ========================================================= */}
      {/* COMPREHENSIVE SUBSCRIPTION & HARDWARE FLEET MODAL (REDESIGNED) */}
      {/* ========================================================= */}
      {showSubscriptionModal && (
        <div 
          onClick={(e) => { if (e.target === e.currentTarget) setShowSubscriptionModal(false); }}
          className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/70 backdrop-blur-sm p-3 sm:p-6 flex items-center justify-center min-h-screen"
        >
          <div 
            role="dialog"
            aria-modal="true"
            aria-labelledby="subscription-modal-title"
            className="relative w-full max-w-5xl bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col my-auto max-h-[92vh] animate-in fade-in zoom-in-95 duration-200"
          >
            {/* STICKY MODAL HEADER */}
            <div className="p-4 sm:p-6 border-b border-slate-100 flex items-start justify-between gap-4 bg-white sticky top-0 z-20">
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200/80 text-[10px] font-black uppercase tracking-wider">
                  <Sparkles className="w-3 h-3 text-blue-600" />
                  <span>Hardware &amp; Xerox Fleet Licensing</span>
                </div>
                <h2 id="subscription-modal-title" className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
                  Choose Your Shop Subscription
                </h2>
                <p className="text-xs text-slate-500">
                  Select hardware limits, Xerox photocopier capacity, and monthly customer order quotas for your shop.
                </p>
              </div>

              <button
                type="button"
                onClick={() => setShowSubscriptionModal(false)}
                className="w-10 h-10 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-500 hover:text-slate-800 flex items-center justify-center transition shrink-0"
                aria-label="Close subscription modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* SCROLLABLE MODAL CONTENT */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
              {/* CURRENT ACTIVE TIER HIGHLIGHT */}
              <div className="p-3.5 sm:p-4 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse shrink-0" />
                  <div>
                    <span className="text-slate-500">Currently Active:</span>{' '}
                    <strong className="text-slate-900 font-extrabold">{shopInfo?.subscription_plan || 'Starter'} Plan</strong>{' '}
                    <span className="text-slate-500">
                      ({shopInfo?.subscription_status === 'active' ? 'Active Paid License' : `${shopInfo?.trial_days_left ?? 3} Days Left in Free Trial`})
                    </span>
                  </div>
                </div>
                <div className="text-[11px] font-bold text-slate-600 bg-white px-3 py-1 rounded-xl border border-slate-200 self-start sm:self-auto">
                  Active Hardware: <strong>{hw?.selected_printers?.length || (hw?.default_printer ? 1 : 0)}</strong> / {({ Starter: 1, Growth: 2, Professional: 5, Business: 'Unlimited' }[shopInfo?.subscription_plan || 'Starter'] || 1)} allowed
                </div>
              </div>

              {/* 4-TIER HARDWARE & CAPACITY PRICING CARDS */}
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
                {[
                  {
                    name: 'Starter',
                    tag: 'Single Counter',
                    price: 99,
                    devices: '1 Dedicated Device',
                    deviceSub: '1 Printer or 1 Xerox Machine',
                    orders: '300 orders / month',
                    desc: 'Essential cloud automation for single-counter photocopy & xerox stalls.',
                    popular: false,
                    features: [
                      '1 Connected Printer or Xerox Copier',
                      'Up to 300 automated customer orders/mo',
                      'Counter QR touchless storefront',
                      'Single-tray A4/Letter auto routing',
                      'Daily basic cash & UPI ledger',
                      'Automated customer slip printing'
                    ],
                    limitations: [
                      'Dual-machine routing',
                      'WhatsApp direct intake'
                    ]
                  },
                  {
                    name: 'Growth',
                    tag: 'Most Popular for Xerox Shops',
                    price: 249,
                    devices: '2 Active Devices',
                    deviceSub: '1 Xerox B&W + 1 Color Printer',
                    orders: '1,500 orders / month',
                    desc: 'Dual-device workflow for busy retail xerox centers running color & B&W.',
                    popular: true,
                    features: [
                      '2 Simultaneous Devices (Xerox + Color)',
                      'Up to 1,500 automated orders/mo',
                      'Multi-device simultaneous auto-routing',
                      'WhatsApp direct storefront intake',
                      'Custom price slabs & duplex rate rules',
                      'Daily closing accounting reports',
                      'Customer SMS & WhatsApp notifications'
                    ],
                    limitations: [
                      'Multi-tray auto selection'
                    ]
                  },
                  {
                    name: 'Professional',
                    tag: 'Commercial Xerox Centers',
                    price: 499,
                    devices: '5 Heavy-Duty Devices',
                    deviceSub: '5 Xerox Copiers & Multi-Tray Lasers',
                    orders: '5,000 orders / month',
                    desc: 'High-speed fleet automation for college campus hubs and commercial xerox centers.',
                    popular: false,
                    features: [
                      '5 Connected Printers & Heavy Xerox',
                      'Up to 5,000 automated orders/mo',
                      'Multi-tray auto selection (Bypass & Trays)',
                      'High-speed batch spooling & collation',
                      'Stationery catalogue & retail sales',
                      'Full CSV & Excel accounting export',
                      '0% platform transaction commission',
                      'Priority background job queue'
                    ],
                    limitations: []
                  },
                  {
                    name: 'Business',
                    tag: 'Multi-Counter Fleet',
                    price: 999,
                    devices: 'Unlimited Hardware',
                    deviceSub: 'Unlimited Printers & Xerox Fleets',
                    orders: 'Unlimited Orders',
                    desc: 'Enterprise printing fleet for multi-counter shops, digital press & franchises.',
                    popular: false,
                    features: [
                      'Unlimited Printers & Xerox Photocopiers',
                      'Unlimited monthly customer orders',
                      'Multi-counter workstation network',
                      'Dedicated ultra-fast spooling engine',
                      'Custom shop domain & full brand white-label',
                      'VIP 24/7 priority telephone support',
                      'Unlimited staff counter operator accounts',
                      'Zero commission forever'
                    ],
                    limitations: []
                  }
                ].map((plan) => {
                  const isCurrent = shopInfo?.subscription_plan === plan.name;

                  return (
                    <div
                      key={plan.name}
                      className={`relative p-5 rounded-3xl border flex flex-col justify-between transition-all duration-200 ${
                        plan.popular
                          ? 'border-2 border-blue-600 bg-gradient-to-b from-blue-50/60 to-white shadow-xl shadow-blue-500/10'
                          : 'border-slate-200 bg-white hover:border-slate-300 shadow-sm'
                      }`}
                    >
                      {/* POPULAR BADGE */}
                      {plan.popular && (
                        <div className="absolute -top-3 left-1/2 -translate-x-1/2">
                          <span className="px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider text-white bg-blue-600 shadow-md inline-flex items-center gap-1">
                            <Sparkles className="w-3 h-3 text-amber-300" />
                            Most Popular
                          </span>
                        </div>
                      )}

                      <div>
                        {/* Header info */}
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="text-[10px] font-black uppercase tracking-wider text-slate-500">
                            {plan.tag}
                          </span>
                          {isCurrent && (
                            <span className="text-[10px] font-extrabold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                              Current Plan
                            </span>
                          )}
                        </div>

                        <h3 className="text-lg font-black text-slate-900">{plan.name}</h3>
                        <p className="text-[11px] text-slate-500 mt-1 leading-snug min-h-[32px]">
                          {plan.desc}
                        </p>

                        {/* Price Display */}
                        <div className="my-4 pt-3 border-t border-slate-100">
                          <div className="flex items-baseline gap-1">
                            <span className="text-3xl font-black text-slate-900 tracking-tight font-mono">
                              ₹{plan.price}
                            </span>
                            <span className="text-xs text-slate-500 font-bold">/month</span>
                          </div>
                          <span className="text-[10px] text-slate-400 block mt-0.5">Billed monthly • GST included</span>
                        </div>

                        {/* Hardware & Quota Highlights */}
                        <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200/80 mb-4 space-y-1.5 text-xs">
                          <div className="flex items-start gap-1.5">
                            <Printer className="w-3.5 h-3.5 text-blue-600 mt-0.5 shrink-0" />
                            <div>
                              <strong className="text-slate-900 font-bold block leading-tight">{plan.devices}</strong>
                              <span className="text-[10px] text-slate-500">{plan.deviceSub}</span>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 pt-1 border-t border-slate-200/60 text-[11px]">
                            <Zap className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                            <strong className="text-slate-800">{plan.orders}</strong>
                          </div>
                        </div>

                        {/* Feature Checklist */}
                        <div className="space-y-2 text-xs">
                          <span className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider block">
                            Included Capabilities
                          </span>
                          <ul className="space-y-1.5">
                            {plan.features.map((feat, i) => (
                              <li key={i} className="flex items-start gap-2 text-[11px] text-slate-700 leading-tight">
                                <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                                <span>{feat}</span>
                              </li>
                            ))}
                            {plan.limitations?.map((lim, i) => (
                              <li key={i} className="flex items-start gap-2 text-[11px] text-slate-400 leading-tight line-through opacity-60">
                                <X className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                                <span>{lim}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      </div>

                      {/* Card Action Button */}
                      <div className="mt-5 pt-4 border-t border-slate-100">
                        {isCurrent ? (
                          <div className="w-full py-2.5 rounded-2xl text-xs font-black text-emerald-800 bg-emerald-50 border border-emerald-300 text-center flex items-center justify-center gap-1.5">
                            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                            <span>Active Plan</span>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleActivatePlan(plan.name)}
                            disabled={activatingPlan}
                            className={`w-full py-2.5 rounded-2xl text-xs font-black transition-all flex items-center justify-center gap-1.5 shadow-sm active:scale-95 ${
                              plan.popular
                                ? 'bg-blue-600 hover:bg-blue-700 text-white shadow-blue-500/25'
                                : 'bg-slate-900 hover:bg-black text-white'
                            } disabled:opacity-50 disabled:cursor-not-allowed`}
                          >
                            {activatingPlan ? (
                              <>
                                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                                <span>Activating...</span>
                              </>
                            ) : (
                              <>
                                <span>Select {plan.name}</span>
                                <ArrowRight className="w-3.5 h-3.5" />
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* STICKY MODAL FOOTER */}
            <div className="p-4 sm:p-5 border-t border-slate-100 bg-slate-50/90 flex flex-col sm:flex-row items-center justify-between gap-3 sticky bottom-0 z-20">
              <div className="flex items-center gap-2 text-slate-500 text-[11px] text-center sm:text-left">
                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>Instant hardware activation • Change or cancel anytime • Zero device lock-in</span>
              </div>

              <button
                type="button"
                onClick={() => setShowSubscriptionModal(false)}
                className="w-full sm:w-auto px-5 py-2.5 rounded-xl border border-slate-300 hover:bg-slate-200 text-slate-700 text-xs font-extrabold transition text-center"
              >
                Dismiss / Keep Current Plan
              </button>
            </div>
          </div>
        </div>
      )}
      {/* MOBILE BOTTOM NAVIGATION BAR */}
      <nav aria-label="Admin mobile quick navigation" className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 py-1.5 px-3 flex items-center justify-around shadow-lg">
        <button
          onClick={() => setActiveTab('dashboard')}
          className={`flex flex-col items-center py-1 px-2 rounded-xl text-[10px] font-bold transition ${
            activeTab === 'dashboard' ? 'text-blue-600' : 'text-slate-500 hover:text-slate-800'
          }`}
        >
          <LayoutDashboard className="w-5 h-5" />
          <span className="mt-0.5">Overview</span>
        </button>

        <button
          onClick={() => setActiveTab('orders')}
          className={`flex flex-col items-center py-1 px-2 rounded-xl text-[10px] font-bold relative transition ${
            activeTab === 'orders' ? 'text-blue-600' : 'text-slate-500 hover:text-slate-800'
          }`}
        >
          <ListOrdered className="w-5 h-5" />
          <span className="mt-0.5">Orders</span>
          {orders.length > 0 && (
            <span className="absolute top-0 right-1 w-4 h-4 rounded-full bg-blue-600 text-white text-[9px] font-black flex items-center justify-center">
              {orders.length}
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveTab('queue')}
          className={`flex flex-col items-center py-1 px-2 rounded-xl text-[10px] font-bold relative transition ${
            activeTab === 'queue' ? 'text-blue-600' : 'text-slate-500 hover:text-slate-800'
          }`}
        >
          <Clock className="w-5 h-5" />
          <span className="mt-0.5">Queue</span>
          {needsPrintCount > 0 && (
            <span className="absolute top-0 right-1 w-4 h-4 rounded-full bg-amber-500 text-white text-[9px] font-black flex items-center justify-center animate-pulse">
              {needsPrintCount}
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveTab('agent')}
          className={`flex flex-col items-center py-1 px-2 rounded-xl text-[10px] font-bold relative transition ${
            activeTab === 'agent' ? 'text-blue-600' : 'text-slate-500 hover:text-slate-800'
          }`}
        >
          <Printer className="w-5 h-5" />
          <span className="mt-0.5">Hardware</span>
          <span className={`absolute top-0 right-2 w-2 h-2 rounded-full ${hw.agent_connected ? 'bg-emerald-500' : 'bg-red-500 animate-pulse'}`} />
        </button>

        <button
          onClick={() => setMobileSidebarOpen(true)}
          className="flex flex-col items-center py-1 px-2 rounded-xl text-[10px] font-bold text-slate-500 hover:text-slate-800 transition"
        >
          <Menu className="w-5 h-5" />
          <span className="mt-0.5">Menu</span>
        </button>
      </nav>
    </div>
  );
}

// =========================================================================
// REFINED ORDER CARD COMPONENT
// Beautiful, highly informative, and easy for any shop owner to understand!
// =========================================================================
function OrderCard({ order, onCollectPayment, onUpdateStatus, onFileAction }) {
  const files = Array.isArray(order.files) ? order.files : [];
  const file = files[0];
  const config = order.print_config || {};
  const isCashDue = order.payment?.status === 'pay_at_counter' || order.payment?.status === 'pending';
  const isPaid = order.payment?.status === 'paid';

  // Format short order number
  const shortId = order.order_number || (order.id?.length > 8 ? order.id.slice(-4) : order.id);

  return (
    <div className={`p-3.5 sm:p-5 rounded-2xl border bg-white transition hover:shadow-md overflow-hidden ${
      isCashDue ? 'border-orange-200/90' : order.status === 'queued' ? 'border-amber-200' : 'border-slate-200'
    }`}>
      {/* Top Header Row — fully responsive wrapping on mobile */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 pb-3 border-b border-slate-100">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 min-w-0 w-full sm:flex-1">
          {/* Order ID Pill */}
          <span className="px-2.5 py-1 rounded-xl bg-slate-900 text-white font-mono text-xs font-black tracking-wider whitespace-nowrap shrink-0">
            #{shortId}
          </span>

          {/* Customer Name */}
          <span className="text-sm font-black text-slate-900 break-words min-w-0">
            {order.customer_name || 'Walk-in Customer'}
          </span>

          {/* Phone with WhatsApp and Call link */}
          {order.customer_phone ? (
            <div className="flex items-center gap-1 text-xs text-slate-500 font-mono shrink-0">
              <span>({order.customer_phone})</span>
              <a 
                href={`tel:${order.customer_phone}`} 
                title="Call Customer" 
                className="p-1 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-blue-50 transition"
              >
                <Phone className="w-3.5 h-3.5" />
              </a>
              <a 
                href={`https://wa.me/91${order.customer_phone}`} 
                target="_blank" 
                rel="noreferrer" 
                title="Message on WhatsApp" 
                className="p-1 rounded-lg text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 transition"
              >
                <MessageCircle className="w-3.5 h-3.5" />
              </a>
            </div>
          ) : (
            <span className="text-xs text-slate-400">(Counter walk-in)</span>
          )}

          {/* Timestamp */}
          <span className="text-[11px] text-slate-400 whitespace-nowrap shrink-0">
            • {formatRelativeTime(order.created_at)}
          </span>
        </div>

        {/* Dual Badges: Payment Status + Print Status */}
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {/* Payment Pill */}
          {isCashDue ? (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-black bg-orange-100 text-orange-800 border border-orange-200 whitespace-nowrap">
              <Receipt className="w-3.5 h-3.5 shrink-0" />
              Cash Due: ₹{order.pricing_breakdown?.total_amount || 0}
            </span>
          ) : isPaid ? (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              Paid Online
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-700 whitespace-nowrap">
              Payment Pending
            </span>
          )}

          {/* Print Status Pill */}
          <span className={`px-2.5 py-1 rounded-full text-xs font-bold uppercase whitespace-nowrap ${
            order.status === 'ready' 
              ? 'bg-blue-100 text-blue-800 border border-blue-200' 
              : order.status === 'completed'
              ? 'bg-slate-100 text-slate-700'
              : order.status === 'printing'
              ? 'bg-blue-600 text-white animate-pulse'
              : 'bg-amber-100 text-amber-900 border border-amber-200'
          }`}>
            {order.status === 'queued' ? 'In Queue' : order.status}
          </span>
        </div>
      </div>

      {/* Middle Row: Document & Print Specifications */}
      <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
        {/* Document Info */}
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
            <FileText className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="font-bold text-slate-900 truncate" title={file?.original_name || order.service_item?.name}>
              {file?.original_name || order.service_item?.name || 'Document Printing'}
              {files.length > 1 && <span className="ml-1.5 text-[10px] font-black text-blue-600">+{files.length - 1} more</span>}
            </div>
            <div className="text-[11px] text-slate-500 truncate">
              {file?.page_count || file?.pages ? `${file.page_count || file.pages} pages` : 'Document'} 
              {(order.pricing_breakdown?.physical_sheets || order.pricing_breakdown?.sheets) ? ` • ${order.pricing_breakdown?.physical_sheets || order.pricing_breakdown?.sheets} physical sheets` : ''}
            </div>
          </div>
        </div>

        {/* Clear Print Specification Badges */}
        {config.color_mode ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {/* Color Mode */}
            <span className={`px-2.5 py-1 rounded-lg font-bold text-[11px] ${
              config.color_mode === 'color' 
                ? 'bg-purple-50 text-purple-700 border border-purple-200' 
                : 'bg-slate-100 text-slate-700'
            }`}>
              {config.color_mode === 'color' ? '🌈 Color' : '⚫ B&W'}
            </span>

            {/* Duplex Mode */}
            <span className="px-2.5 py-1 rounded-lg font-bold text-[11px] bg-slate-100 text-slate-700">
              {config.sides === 'double' ? '🔄 Double-Sided' : '📄 Single-Sided'}
            </span>

            {/* Copies */}
            <span className="px-2.5 py-1 rounded-lg font-bold text-[11px] bg-slate-100 text-slate-700">
              {config.copies || 1} {Number(config.copies) > 1 ? 'Copies' : 'Copy'}
            </span>

            {/* Paper Size */}
            <span className="px-2.5 py-1 rounded-lg font-bold text-[11px] bg-slate-100 text-slate-700 uppercase">
              {config.paper_size || 'A4'}
            </span>

            {/* Finishing (if any) */}
            {config.binding && config.binding !== 'none' && (
              <span className="px-2.5 py-1 rounded-lg font-bold text-[11px] bg-indigo-50 text-indigo-700 border border-indigo-200">
                🌀 {config.binding}
              </span>
            )}
            {config.lamination && (
              <span className="px-2.5 py-1 rounded-lg font-bold text-[11px] bg-emerald-50 text-emerald-700 border border-emerald-200">
                ✨ Laminated
              </span>
            )}
          </div>
        ) : (
          <span className="text-slate-400 text-xs italic">Stationery product order</span>
        )}
      </div>

      {/* Bottom Footer Row: Price & Actions */}
      <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2.5">
        {/* Total Price */}
        <div className="flex items-baseline gap-1.5 shrink-0">
          <span className="text-lg font-black text-slate-900">
            ₹{order.pricing_breakdown?.total_amount || 0}
          </span>
          <span className="text-[11px] text-slate-400">
            (Total Bill)
          </span>
        </div>

        {/* Action Buttons — wrap cleanly on 320px/360px mobile */}
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          {/* File Preview & Download for Shop Owner (All active non-expired files) */}
          {files.length > 0 && !order.file_expired && onFileAction && (
            <>
              <button
                type="button"
                onClick={() => onFileAction(order.id, 0, file?.original_name || 'Document.pdf', true)}
                className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs flex items-center gap-1.5 transition"
                title="Preview converted PDF"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Preview</span>
              </button>
              <button
                type="button"
                onClick={() => onFileAction(order.id, 0, file?.original_name || 'Document.pdf', false)}
                className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs flex items-center gap-1.5 transition"
                title="Download customer print file"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download</span>
              </button>
            </>
          )}

          {/* Collect Cash Button if unpaid */}
          {isCashDue && (
            <button
              onClick={() => onCollectPayment(order.id)}
              className="px-3.5 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-black text-xs shadow-sm flex items-center gap-1.5 transition"
            >
              <Receipt className="w-3.5 h-3.5" />
              Collect ₹{order.pricing_breakdown?.total_amount || 0}
            </button>
          )}

          {/* Workflow Status Progression Buttons */}
          {order.status === 'queued' && (
            <button
              onClick={() => onUpdateStatus(order.id, 'printing')}
              className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-sm flex items-center gap-1.5 transition"
            >
              <Printer className="w-3.5 h-3.5" />
              Start Printing
            </button>
          )}

          {order.status === 'printing' && (
            <button
              onClick={() => onUpdateStatus(order.id, 'ready')}
              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-sm flex items-center gap-1.5 transition"
            >
              <PackageCheck className="w-3.5 h-3.5" />
              Mark as Ready
            </button>
          )}

          {order.status === 'ready' && (
            <button
              onClick={() => onUpdateStatus(order.id, 'completed')}
              className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-black text-white font-bold text-xs shadow-sm flex items-center gap-1.5 transition"
            >
              <Check className="w-3.5 h-3.5" />
              Handover & Complete
            </button>
          )}

          {order.status === 'completed' && (
            <span className="text-xs font-bold text-slate-400 flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
              Completed
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
