import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createSocket } from '../../utils/socket';
import { QRCodeSVG } from 'qrcode.react';
import PrinterAndAgentSetup from '../../components/PrinterAndAgentSetup';
import SubscriptionBillingSettings from '../../components/SubscriptionBillingSettings';
import DiagnosticsAndConsole from '../../components/DiagnosticsAndConsole';
import ShopPaymentsSettings from '../../components/ShopPaymentsSettings';
import ShopPricingEditor from '../../components/ShopPricingEditor';
import ShopCouponsManager from '../../components/ShopCouponsManager';
import PrintMeLogo from '../../components/PrintMeLogo';
import { 
  Printer, LayoutDashboard, ListOrdered, Settings, QrCode, Award, 
  Cpu, CheckCircle2, AlertTriangle, RefreshCw, IndianRupee,
  Clock, ShieldAlert, ChevronRight, ExternalLink, Download,
  ShoppingBag, Plus, Trash2, ShieldCheck, CreditCard,
  BarChart3, ClipboardList, Receipt, Search, Filter, Phone,
  MessageCircle, FileText, Check, ArrowRight, Layers, Copy,
  CheckCircle, XCircle, Store, BellRing, PackageCheck, Zap,
  Edit3, Image, Eye, EyeOff, X, UploadCloud, Tag, Menu, LogOut, Lock, Unlock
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

/** Determine whether an active order still has cash awaiting counter collection. */
function isCashDueOrder(order) {
  if (!order) return false;
  if (order.status === 'cancelled' || order.status === 'expired') return false;
  const isPaid = order.payment?.status === 'paid';
  const method = String(order.payment?.method || '').toLowerCase();
  const isOnlinePending = !isPaid && ['razorpay', 'upi'].includes(method);
  return !isPaid && !isOnlinePending && (order.payment?.status === 'pay_at_counter' || order.payment?.status === 'pending');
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

function ProductCardImage({ product }) {
  const image = product.image || product.images?.[0] || '';
  const [imageError, setImageError] = useState(false);

  useEffect(() => {
    setImageError(false);
  }, [image]);

  if (!image || imageError) {
    return (
      <div className="flex flex-col items-center gap-1 text-slate-300">
        <ShoppingBag className="h-8 w-8 sm:h-10 sm:w-10" />
        <span className="text-[9px] font-semibold text-slate-400">No photo</span>
      </div>
    );
  }

  return (
    <img
      src={image}
      alt={product.name}
      loading="lazy"
      onError={() => setImageError(true)}
      className="h-full w-full object-contain transition-transform duration-200 group-hover:scale-[1.03]"
    />
  );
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
  const [subscriptionPlans, setSubscriptionPlans] = useState([]);
  const [billingCycle, setBillingCycle] = useState('monthly'); // 'monthly' | 'yearly'

  // Global Print Agent Update Prompt State
  const [dismissedUpdateVersion, setDismissedUpdateVersion] = useState(() => {
    try {
      return localStorage.getItem('printnest_dismissed_agent_update_ver') || null;
    } catch {
      return null;
    }
  });
  const dismissUpdateModal = (ver) => {
    setDismissedUpdateVersion(ver);
    try {
      if (ver) localStorage.setItem('printnest_dismissed_agent_update_ver', ver);
    } catch {}
  };
  const [triggeringGlobalUpdate, setTriggeringGlobalUpdate] = useState(false);
  const [unlockModalOrder, setUnlockModalOrder] = useState(null);
  const [unlockPin, setUnlockPin] = useState('');
  const [unlockError, setUnlockError] = useState('');
  const [unlockSubmitting, setUnlockSubmitting] = useState(false);
  const [previewModal, setPreviewModal] = useState(null);
  const [hardwareAlertMuted, setHardwareAlertMuted] = useState(false);
  const lastAlertKeyRef = React.useRef('');
  const qrPosterRef = useRef(null);

  const handlePrintQrPoster = () => {
    document.body.classList.add('printing-qr-poster');
    const cleanup = () => {
      document.body.classList.remove('printing-qr-poster');
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    setTimeout(() => {
      try {
        window.print();
      } finally {
        setTimeout(cleanup, 1200);
      }
    }, 60);
  };

  const handleDownloadQrPoster = async () => {
    try {
      const svgEl = qrPosterRef.current?.querySelector('svg#qr-poster-svg') || qrPosterRef.current?.querySelector('svg');
      if (!svgEl) {
        showToast('QR code is not ready yet.');
        return;
      }

      const canvas = document.createElement('canvas');
      canvas.width = 900;
      canvas.height = 1160;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      const drawRoundedRect = (x, y, w, h, r) => {
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.lineTo(x + w - r, y);
        ctx.quadraticCurveTo(x + w, y, x + w, y + r);
        ctx.lineTo(x + w, y + h - r);
        ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
        ctx.lineTo(x + r, y + h);
        ctx.quadraticCurveTo(x, y + h, x, y + h - r);
        ctx.lineTo(x, y + r);
        ctx.quadraticCurveTo(x, y, x + r, y);
        ctx.closePath();
      };

      // Outer black border matching poster preview
      drawRoundedRect(24, 24, canvas.width - 48, canvas.height - 48, 44);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.lineWidth = 8;
      ctx.strokeStyle = '#0F172A';
      ctx.stroke();

      // Shop Name
      ctx.fillStyle = '#0F172A';
      ctx.font = '800 34px Inter, system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(String(shopInfo?.name || 'PRINTTME SHOP').toUpperCase().slice(0, 32), canvas.width / 2, 128);

      // Headline
      ctx.fillStyle = '#0F172A';
      ctx.font = '900 56px Inter, system-ui, -apple-system, sans-serif';
      ctx.fillText('SCAN TO PRINT', canvas.width / 2, 206);

      // Subtitle
      ctx.fillStyle = '#475569';
      ctx.font = '700 24px Inter, system-ui, -apple-system, sans-serif';
      ctx.fillText('No WhatsApp • No Pendrive • Instant Print', canvas.width / 2, 254);

      // Dashed inner container for QR
      ctx.save();
      drawRoundedRect(130, 305, 640, 640, 34);
      ctx.fillStyle = '#F8FAFC';
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.setLineDash([14, 10]);
      ctx.strokeStyle = '#CBD5E1';
      ctx.stroke();
      ctx.restore();

      // Render SVG QR crisp inside dashed box
      const clonedSvg = svgEl.cloneNode(true);
      clonedSvg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      const svgMarkup = new XMLSerializer().serializeToString(clonedSvg);
      const svgBlob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
      const svgUrl = URL.createObjectURL(svgBlob);
      const img = new window.Image();
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = reject;
        img.src = svgUrl;
      });
      ctx.drawImage(img, 185, 360, 530, 530);
      URL.revokeObjectURL(svgUrl);

      // Bottom Steps Bar
      drawRoundedRect(90, 995, 720, 94, 24);
      ctx.fillStyle = '#EFF6FF';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#BFDBFE';
      ctx.stroke();

      ctx.fillStyle = '#1E293B';
      ctx.font = '800 24px Inter, system-ui, -apple-system, sans-serif';
      ctx.fillText('1. Scan QR  ->  2. Upload Document  ->  3. Pay & Collect', canvas.width / 2, 1051);

      const pngUrl = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = pngUrl;
      a.download = `printtme-qr-${shopInfo?.slug || 'counter'}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      showToast('Counter QR Poster PNG downloaded.');
    } catch (err) {
      showToast('Could not export QR poster image.');
    }
  };

  // Pricing State
  const [pricingData, setPricingData] = useState(null);
  const [savingPricing, setSavingPricing] = useState(false);

  // Settings State
  const [settingsData, setSettingsData] = useState(null);
  const [savingSettings, setSavingSettings] = useState(false);

  // Stationery Products State
  const [productsData, setProductsData] = useState([]);
  const [newProductName, setNewProductName] = useState('');
  const [newProductDescription, setNewProductDescription] = useState('');
  const [newProductCategory, setNewProductCategory] = useState('Notebooks');
  const [newProductPrice, setNewProductPrice] = useState(50);
  const [newProductStock, setNewProductStock] = useState(20);
  const [newProductImage, setNewProductImage] = useState('');
  const [newProductImages, setNewProductImages] = useState([]);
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
  const [reportToDate, setReportToDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [dailyClosingReport, setDailyClosingReport] = useState(null);
  const [loadingReport, setLoadingReport] = useState(false);

  const fetchDailyClosing = async (fromVal, toVal) => {
    setLoadingReport(true);
    try {
      const start = fromVal || reportDate;
      const end = toVal || reportToDate || start;
      const res = await apiRequest(`/api/admin/reports/daily-closing?from_date=${encodeURIComponent(start)}&to_date=${encodeURIComponent(end)}&shop_id=${encodeURIComponent(currentShopId)}`, {
        headers: authHeaders
      });
      setDailyClosingReport(res?.data || res);
    } catch (err) {
      console.warn('Failed to load daily closing report:', err.message);
    } finally {
      setLoadingReport(false);
    }
  };

  const exportClosingReportCsv = () => {
    const rows = Array.isArray(dailyClosingReport?.orders) ? dailyClosingReport.orders : [];
    const header = ['Order ID', 'Date', 'Customer', 'Payment Method', 'Payment Status', 'Order Status', 'Amount (INR)'];
    const csvRows = [
      header.join(','),
      ...rows.map((r) => [
        `"${String(r.id || '').replace(/"/g, '""')}"`,
        `"${String(r.created_at || '').slice(0, 19).replace('T', ' ')}"`,
        `"${String(r.customer_name || 'Walk-in').replace(/"/g, '""')}"`,
        `"${String(r.payment_method || '').toUpperCase()}"`,
        `"${String(r.payment_status || '')}"`,
        `"${String(r.status || '')}"`,
        Number(r.total_amount || 0).toFixed(2)
      ].join(','))
    ];
    const blob = new Blob([csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `PrintNest-Report-${reportDate}-to-${reportToDate}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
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
          setCashOrders(allOrders.filter(isCashDueOrder));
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

    socket.on('AGENT_STATUS_CHANGED', (status) => {
      if (status && typeof status === 'object') {
        setOverview(prev => prev ? {
          ...prev,
          hardware_status: {
            ...(prev.hardware_status || {}),
            agent_connected: status.connected !== undefined ? Boolean(status.connected) : prev.hardware_status?.agent_connected,
            agent_version: status.version || prev.hardware_status?.agent_version,
            agent_name: status.device_name || prev.hardware_status?.agent_name,
            agent_update_status: status.update_status !== undefined ? status.update_status : prev.hardware_status?.agent_update_status,
            detected_printers: Array.isArray(status.detected_printers) ? status.detected_printers : prev.hardware_status?.detected_printers,
            selected_printers: Array.isArray(status.selected_printers) ? status.selected_printers : prev.hardware_status?.selected_printers,
            last_seen: status.last_seen || prev.hardware_status?.last_seen
          }
        } : prev);
      } else {
        fetchData();
      }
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
      if (isCashDueOrder(newOrder)) {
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
      if (!isCashDueOrder(updated)) {
        setCashOrders(prev => prev.filter(o => o.id !== updated.id));
      } else {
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
        else if (activeTab === 'shop' || activeTab === 'agent' || activeTab === 'automated_agent') setSettingsData(await apiRequest('/api/admin/settings', { headers: authHeaders }));
        else if (activeTab === 'products') setProductsData(await apiRequest(`/api/products/admin?shop_id=${currentShopId}`, { headers: authHeaders }));
        else if (activeTab === 'payments') setCashOrders(await apiRequest('/api/admin/orders', { headers: authHeaders }).then(data => data.filter(isCashDueOrder)));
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

  useEffect(() => {
    if (!showSubscriptionModal) return undefined;
    let active = true;
    const loadPlans = async () => {
      try {
        const query = `?shop_id=${encodeURIComponent(currentShopId)}`;
        const res = await fetch(`/api/subscriptions/plans${query}`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {}
        });
        const result = await res.json();
        if (!res.ok || !result.success || !Array.isArray(result.data)) {
          throw new Error(result.message || 'Could not load subscription plans.');
        }
        if (active) setSubscriptionPlans(result.data);
      } catch (error) {
        if (active) setAdminError(error.message || 'Could not load subscription plans.');
      }
    };
    loadPlans();
    return () => { active = false; };
  }, [showSubscriptionModal, currentShopId, token]);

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

  const handleCancelCashOrder = async (orderId, orderLabel) => {
    const cleanRef = orderLabel ? `#${String(orderLabel).replace(/^#/, '')}` : orderId;
    if (!window.confirm(`Cancel cash order ${cleanRef}? Any reserved stationery stock will be restored.`)) {
      return;
    }
    try {
      const updated = await apiRequest(`/api/admin/orders/${orderId}/status`, {
        method: 'PATCH',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'cancelled' })
      });
      setOrders(prev => prev.map(o => o.id === orderId ? updated : o));
      setCashOrders(prev => prev.filter(o => o.id !== orderId));
      showToast(`Order ${cleanRef} cancelled.`);
      setAdminError('');
      fetchData();
    } catch (error) {
      setAdminError(error.message);
    }
  };

  const handleReprintOrder = async (orderId) => {
    if (!window.confirm('Send this job to the print agent again?')) return;
    try {
      const res = await apiRequest(`/api/admin/agent/retry-job/${orderId}`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm_no_duplicate_output: true })
      });
      if (res) {
        setOrders(prev => prev.map(o => o.id === orderId ? res : o));
      }
      showToast('Reprint job dispatched to your Print Agent.');
      setAdminError('');
    } catch (error) {
      setAdminError(error.message || 'Could not dispatch reprint job.');
      showToast(error.message || 'Reprint failed.');
    }
  };

  const handleUnlockOrderFile = async (e) => {
    e.preventDefault();
    if (!unlockModalOrder) return;
    const cleanPin = unlockPin.trim();
    if (!/^\d{4}$/.test(cleanPin)) {
      setUnlockError('Enter the 4-digit Access PIN shown on the customer’s Track Order screen.');
      return;
    }
    setUnlockSubmitting(true);
    setUnlockError('');
    try {
      const updated = await apiRequest(`/api/admin/orders/${unlockModalOrder.id}/unlock-file`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: cleanPin })
      });
      if (updated) {
        setOrders(prev => prev.map(o => o.id === unlockModalOrder.id ? updated : o));
      }
      const unlockedOrder = updated || unlockModalOrder;
      showToast('Document unlocked for 10 minutes.');
      setUnlockModalOrder(null);
      setUnlockPin('');
      await openOrderDocumentPreview(unlockedOrder, 0);
    } catch (error) {
      setUnlockError(error.message || 'Incorrect Access PIN.');
    } finally {
      setUnlockSubmitting(false);
    }
  };

  const closeOrderDocumentPreview = () => {
    setPreviewModal((prev) => {
      if (prev?.blobUrl) {
        try { URL.revokeObjectURL(prev.blobUrl); } catch (_) {}
      }
      return null;
    });
  };

  const openOrderDocumentPreview = async (orderOrId, fileIndex = 0) => {
    const targetOrder = typeof orderOrId === 'object' && orderOrId !== null
      ? orderOrId
      : (orders.find(o => o.id === orderOrId) || { id: orderOrId, files: [] });
    const filesList = Array.isArray(targetOrder.files) ? targetOrder.files : [];
    const targetFile = filesList[fileIndex] || filesList[0];
    const originalName = targetFile?.original_name || targetFile?.name || 'Document.pdf';

    setPreviewModal((prev) => {
      if (prev?.blobUrl) {
        try { URL.revokeObjectURL(prev.blobUrl); } catch (_) {}
      }
      return {
        order: targetOrder,
        fileIndex,
        originalName,
        blobUrl: '',
        loading: true,
        error: ''
      };
    });

    try {
      const url = `/api/admin/orders/${targetOrder.id}/files/${fileIndex}/download?inline=1`;
      const res = await fetch(url, { headers: authHeaders });
      if (!res.ok) {
        if (res.status === 403) {
          setOrders(prev => prev.map(o => o.id === targetOrder.id ? { ...o, file_access_unlocked: false } : o));
        }
        let msg = 'Could not load document preview.';
        try {
          const errJson = await res.json();
          msg = errJson.message || msg;
        } catch (_) {}
        throw new Error(msg);
      }
      const rawBlob = await res.blob();
      const ct = res.headers.get('content-type') || rawBlob.type || 'application/pdf';
      const pdfBlob = rawBlob.type === ct ? rawBlob : new Blob([rawBlob], { type: ct });
      const blobUrl = URL.createObjectURL(pdfBlob);
      setPreviewModal(prev => prev && prev.order?.id === targetOrder.id && prev.fileIndex === fileIndex
        ? { ...prev, blobUrl, loading: false, error: '' }
        : prev);
    } catch (err) {
      setPreviewModal(prev => prev && prev.order?.id === targetOrder.id
        ? { ...prev, loading: false, error: err.message || 'Document preview failed.' }
        : prev);
    }
  };

  const handleOrderFileAction = async (orderId, fileIndex = 0, originalName = 'Document.pdf', inline = false) => {
    if (inline) {
      await openOrderDocumentPreview(orderId, fileIndex);
      return;
    }
    try {
      const url = `/api/admin/orders/${orderId}/files/${fileIndex}/download`;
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
      const a = document.createElement('a');
      const downloadName = String(originalName || 'Document.pdf').toLowerCase().endsWith('.pdf')
        ? originalName
        : `${originalName}.pdf`;
      a.href = blobUrl;
      a.download = downloadName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
    } catch (err) {
      showToast(err.message || 'File download failed');
    }
  };

  const handleActivatePlan = async (planName) => {
    setActivatingPlan(true);
    setAdminError('');
    try {
      const res = await fetch('/api/subscriptions/checkout', {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ shop_id: currentShopId, plan_name: planName, billing_cycle: billingCycle })
      });
      const checkoutData = await res.json();
      if (!res.ok || !checkoutData.success || !checkoutData.data?.orderId) {
        throw new Error(checkoutData.message || 'Unable to start subscription checkout.');
      }
      if (typeof window.Razorpay !== 'function') {
        throw new Error('Razorpay checkout could not load. Please try again later.');
      }

      const checkout = new window.Razorpay({
        key: checkoutData.data.keyId,
        amount: checkoutData.data.amount,
        currency: checkoutData.data.currency,
        name: 'PrintNest',
        description: `${planName} ${billingCycle} subscription`,
        order_id: checkoutData.data.orderId,
        prefill: {
          name: shopInfo?.owner_name || '',
          email: shopInfo?.email || '',
          contact: shopInfo?.phone || ''
        },
        notes: { shop_id: currentShopId, plan_name: planName },
        theme: { color: '#2563eb' },
        handler: async (paymentResponse) => {
          try {
            const verifyRes = await fetch('/api/subscriptions/verify', {
              method: 'POST',
              headers: { ...authHeaders, 'Content-Type': 'application/json' },
              body: JSON.stringify({
                shop_id: currentShopId,
                razorpay_order_id: paymentResponse.razorpay_order_id,
                razorpay_payment_id: paymentResponse.razorpay_payment_id,
                razorpay_signature: paymentResponse.razorpay_signature
              })
            });
            const verification = await verifyRes.json();
            if (!verifyRes.ok || !verification.success) {
              throw new Error(verification.message || 'Subscription payment verification failed.');
            }
            setShowSubscriptionModal(false);
            await fetchData();
            setOverview(previous => previous ? {
              ...previous,
              shop_info: {
                ...previous.shop_info,
                subscription_plan: verification.data.subscription?.planName || planName,
                subscription_status: (verification.data.subscription?.status || 'ACTIVE').toLowerCase(),
                billing_cycle: verification.data.subscription?.billingCycle || billingCycle,
                plan_days_left: billingCycle === 'yearly' ? 365 : 30,
                trial_days_left: 0,
                trial_expired: false
              }
            } : previous);
            showToast(`${planName} subscription activated.`);
          } catch (error) {
            setAdminError(error.message || 'Subscription payment verification failed.');
          }
        }
      });
      checkout.on('payment.failed', (event) => {
        setAdminError(event?.error?.description || 'Subscription payment failed. No plan change was made.');
      });
      checkout.open();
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
          stock: Number(newProductStock),
          image: newProductImages[0] || newProductImage,
          images: newProductImages.length ? newProductImages : (newProductImage ? [newProductImage] : []),
          available: newProductAvailable,
          status: newProductStatus,
          enabled: newProductStatus === 'active'
        })
      });
      setProductsData(prev => [...prev, created]);
      setNewProductName('');
      setNewProductDescription('');
      setNewProductPrice(50);
      setNewProductStock(20);
      setNewProductImage('');
      setNewProductImages([]);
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
      const editGallery = Array.isArray(editingProduct.images) && editingProduct.images.length > 0
        ? editingProduct.images
        : (editingProduct.image ? [editingProduct.image] : []);
      const updated = await apiRequest(`/api/products/admin/${editingProduct.id}?shop_id=${currentShopId}`, {
        method: 'PUT',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: editingProduct.name,
          description: editingProduct.description,
          category: editingProduct.category,
          price: Number(editingProduct.price),
          stock: Number(editingProduct.stock),
          image: editGallery[0] || editingProduct.image || '',
          images: editGallery,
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
  const hasNewAgentRelease = Boolean(hw.agent_paired && hw.agent_connected && latestAgentVer && compareAgentSemver(latestAgentVer, currentAgentVer) > 0);
  const agentUpdateInProgress = hasNewAgentRelease && ['downloading', 'verifying', 'waiting_for_idle_queue', 'installing'].includes(agentUpdateStatus?.status);
  const isLegacyPreOta = compareAgentSemver(currentAgentVer, '1.1.0') < 0;
  const showGlobalUpdateModal = Boolean(
    hasNewAgentRelease &&
    agentUpdateStatus?.status !== 'completed' &&
    (agentUpdateInProgress || dismissedUpdateVersion !== latestAgentVer)
  );
  const planCards = (subscriptionPlans.length
    ? subscriptionPlans.filter(p => p.name !== 'Business')
    : [
        { name: 'Starter', priceMonthly: 99, maxPrinters: 1, maxXerox: 1, maxOrders: 999999, maxPrintPages: null, durationDays: 30 },
        { name: 'Growth', priceMonthly: 299, maxPrinters: 2, maxXerox: 2, maxOrders: 999999, maxPrintPages: null, durationDays: 30, popular: true },
        { name: 'Professional', priceMonthly: 499, maxPrinters: 999, maxXerox: 999, maxOrders: 999999, maxPrintPages: null, durationDays: 30 }
      ]
  ).sort((a, b) => (Number(a.priceMonthly) || 0) - (Number(b.priceMonthly) || 0));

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

  const [ordersPage, setOrdersPage] = useState(1);
  const ORDERS_PER_PAGE = 25;

  const isStationeryOnlyOrder = (o) => {
    const f = Array.isArray(o?.files) ? o.files : [];
    const p = Array.isArray(o?.products) && o.products.length > 0
      ? o.products
      : (Array.isArray(o?.pricing_breakdown?.products) ? o.pricing_breakdown.products : []);
    return f.length === 0 && (o?.type === 'product_pickup' || p.length > 0);
  };

  // Smart Filtered Orders
  const filteredOrders = useMemo(() => {
    let list = orders;
    if (activeTab === 'queue') {
      list = list.filter(o => !isStationeryOnlyOrder(o) && (o.status === 'queued' || o.status === 'printing'));
    } else {
      if (orderStatusFilter === 'needs_print') {
        list = list.filter(o => !isStationeryOnlyOrder(o) && (o.status === 'queued' || o.status === 'printing'));
      } else if (orderStatusFilter === 'cash_due') {
        list = list.filter(isCashDueOrder);
      } else if (orderStatusFilter === 'ready') {
        list = list.filter(o => o.status === 'ready');
      } else if (orderStatusFilter === 'completed') {
        list = list.filter(o => o.status === 'completed');
      } else if (orderStatusFilter === 'expired') {
        list = list.filter(o => o.status === 'expired');
      }
    }

    if (orderSearchQuery.trim()) {
      const q = orderSearchQuery.toLowerCase().replace(/^#/, '');
      list = list.filter(o => {
        const prods = Array.isArray(o.products) && o.products.length > 0 ? o.products : (o.pricing_breakdown?.products || []);
        return (
          (o.id || '').toLowerCase().includes(q) ||
          (o.order_number || '').toLowerCase().includes(q) ||
          (o.customer_name || '').toLowerCase().includes(q) ||
          (o.customer_phone || '').includes(q) ||
          (o.files?.[0]?.original_name || '').toLowerCase().includes(q) ||
          (o.service_item?.name || '').toLowerCase().includes(q) ||
          prods.some(p => (p.name || '').toLowerCase().includes(q))
        );
      });
    }
    return list;
  }, [orders, activeTab, orderStatusFilter, orderSearchQuery]);

  useEffect(() => {
    setOrdersPage(1);
  }, [activeTab, orderStatusFilter, orderSearchQuery]);

  const totalOrderPages = Math.max(1, Math.ceil(filteredOrders.length / ORDERS_PER_PAGE));
  const paginatedOrders = useMemo(() => {
    const start = (ordersPage - 1) * ORDERS_PER_PAGE;
    return filteredOrders.slice(start, start + ORDERS_PER_PAGE);
  }, [filteredOrders, ordersPage]);

  // Counts for Badges
  const needsPrintCount = orders.filter(o => !isStationeryOnlyOrder(o) && (o.status === 'queued' || o.status === 'printing')).length;
  const cashDueCount = orders.filter(isCashDueOrder).length;
  const readyCount = orders.filter(o => o.status === 'ready').length;
  const completedCount = orders.filter(o => o.status === 'completed').length;
  const expiredCount = orders.filter(o => o.status === 'expired').length;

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
          <p className="text-xs text-slate-500 mb-2">
            {adminError || 'Could not fetch shop profile. Please verify your connection or sign in again.'}
          </p>
          {adminError && (
            <p className="text-[11px] text-slate-400 mb-6">
              If the server just restarted or deployed, click <strong>Sign In Again</strong>.
            </p>
          )}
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
      {successToast && (() => {
        const isErrorToast = /fail|error|not available|not found|unable|invalid|expired/i.test(successToast);
        return (
          <div className={`fixed bottom-6 right-6 z-50 px-4 py-3 rounded-2xl shadow-xl flex items-center gap-3 text-xs font-bold ${isErrorToast ? 'bg-red-900 text-white' : 'bg-slate-900 text-white'}`}>
            <span className={`w-2 h-2 rounded-full ${isErrorToast ? 'bg-red-400' : 'bg-emerald-400'}`}></span>
            <span>{successToast}</span>
          </div>
        );
      })()}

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
                onClick={() => dismissUpdateModal(latestAgentVer)}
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
                onClick={() => dismissUpdateModal(latestAgentVer)}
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
          <PrintMeLogo size="sm" badge="Shop" subtitle={shopInfo.name} />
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
                <IndianRupee className="w-4 h-4 shrink-0" />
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
                <IndianRupee className="w-4 h-4 shrink-0" />
                <span>Printing & Xerox Rates</span>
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

              <button
                onClick={() => setActiveTab('coupons')}
                className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold transition ${
                  activeTab === 'coupons'
                    ? 'bg-blue-600 text-white font-bold shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Tag className="w-4 h-4 shrink-0" />
                <span>Coupons &amp; Offers</span>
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
                <span>Print Agent Setup</span>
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
                onClick={() => setActiveTab('gateway')}
                className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold transition ${
                  activeTab === 'gateway'
                    ? 'bg-blue-600 text-white font-bold shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <CreditCard className="w-4 h-4 shrink-0" />
                <span>Payments & Gateway</span>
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

              <button
                onClick={() => setActiveTab('subscription')}
                className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold transition ${
                  activeTab === 'subscription'
                    ? 'bg-indigo-600 text-white font-bold shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Award className="w-4 h-4 shrink-0" />
                <span>Subscription &amp; Billing</span>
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
                isTrialExpired ? 'bg-red-100 text-red-700' : (shopInfo.subscription_status === 'active' ? 'bg-emerald-50 text-emerald-700' : 'bg-blue-50 text-blue-700')
              }`}>
                {isTrialExpired
                  ? 'EXPIRED'
                  : shopInfo.subscription_status === 'active'
                    ? `${shopInfo.plan_days_left ?? (shopInfo.billing_cycle === 'yearly' ? 365 : 30)}d left`
                    : `${shopInfo.trial_days_left ?? 3}d trial`}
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
              <PrintMeLogo size="sm" subtitle={shopInfo.name} />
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
                    <IndianRupee className="w-4 h-4 shrink-0" />
                    <span>Printing & Xerox Rates</span>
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
                    <span>Normal Print Agent</span>
                    <span className={`w-2.5 h-2.5 rounded-full ml-auto shrink-0 ${hw.agent_connected ? 'bg-emerald-500 shadow-xs' : 'bg-red-500 animate-pulse'}`}></span>
                  </button>
                  <button
                    onClick={() => { setActiveTab('automated_agent'); setMobileSidebarOpen(false); }}
                    className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold transition ${activeTab === 'automated_agent' ? 'bg-blue-600 text-white font-bold shadow-xs' : 'text-slate-600 hover:bg-slate-100'}`}
                  >
                    <Zap className="w-4 h-4 shrink-0" />
                    <span>Automated Print Agent</span>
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
                    onClick={() => { setActiveTab('gateway'); setMobileSidebarOpen(false); }}
                    className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold transition ${activeTab === 'gateway' ? 'bg-blue-600 text-white font-bold shadow-xs' : 'text-slate-600 hover:bg-slate-100'}`}
                  >
                    <CreditCard className="w-4 h-4 shrink-0" />
                    <span>Payments & Gateway</span>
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

            <div className="p-3 border-t border-slate-100 bg-slate-50 space-y-2">
              <a
                href={`/shop/${shopInfo.slug}`}
                target="_blank"
                rel="noreferrer"
                className="w-full py-2 px-3 bg-blue-50 text-blue-700 hover:bg-blue-100 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition"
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
              <button
                type="button"
                onClick={() => {
                  localStorage.removeItem('printnest_admin_token');
                  localStorage.removeItem('printqr_admin_token');
                  sessionStorage.removeItem('printqr_admin_token');
                  window.location.assign('/login');
                }}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-rose-200 bg-white py-2 text-xs font-bold text-rose-700 transition hover:bg-rose-50"
              >
                <LogOut className="h-4 w-4" />
                Log out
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
        {(() => {
          const activeConnected = Boolean(hw.agent_connected);
          const det = Array.isArray(hw.detected_printers) ? hw.detected_printers : [];
          const sel = Array.isArray(hw.selected_printers) ? hw.selected_printers : [];
          const hasOnlineDevice = sel.length > 0
            ? sel.some(name => {
                const d = det.find(p => p.name === name);
                return !d || (d.is_online !== false && !d.has_blocking_alert);
              })
            : det.some(d => d.is_online !== false && !d.has_blocking_alert);
          const shopOnline = activeConnected && hasOnlineDevice;
          const label = activeConnected ? 'Agent Online' : 'Agent Offline';

          return (
            <header className="hidden md:flex h-16 border-b border-slate-200/90 bg-white/95 backdrop-blur-sm px-6 items-center justify-between sticky top-0 z-20">
              <div className="flex items-center gap-3">
                <div>
                  <h2 className="text-sm font-black text-slate-900 flex items-center gap-2">
                    {shopInfo.name}
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                      shopOnline
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-red-50 text-red-700 border-red-200'
                    }`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${shopOnline ? 'bg-emerald-500 animate-pulse' : 'bg-red-500'}`}></span>
                      {shopOnline ? 'Online' : 'Offline'}
                    </span>
                  </h2>
                  <p className="text-[11px] text-slate-500">Welcome, {shopInfo.owner_name} • Counter Control Center</p>
                </div>
              </div>

              <div className="flex items-center gap-2.5">
                <button
                  onClick={() => setActiveTab('agent')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                    shopOnline
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : 'bg-red-50 text-red-800 border-red-200 animate-pulse'
                  }`}
                >
                  <Cpu className="w-3.5 h-3.5" />
                  <span>{activeConnected && !hasOnlineDevice ? 'No Online Device' : label}</span>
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
            <button
              type="button"
              aria-label="Log out"
              onClick={() => {
                localStorage.removeItem('printnest_admin_token');
                localStorage.removeItem('printqr_admin_token');
                sessionStorage.removeItem('printqr_admin_token');
                window.location.assign('/login');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-red-50 hover:text-red-700 hover:border-red-200 text-xs font-bold text-slate-600 transition"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Log out</span>
            </button>
              </div>
            </header>
          );
        })()}

        {/* Hardware Alert Banner (Paper Jam / Paper Out / Machine Error — auto-clears when resolved) */}
        {(() => {
          const hw = overview?.hardware_status || {};
          const det = Array.isArray(hw.detected_printers) ? hw.detected_printers : [];
          const sel = Array.isArray(hw.selected_printers) ? hw.selected_printers : [];
          const activeList = sel.length > 0 ? det.filter(p => sel.includes(p.name)) : det;
          const alertedPrinters = activeList.filter(p =>
            p.has_blocking_alert ||
            p.status?.state === 'error' ||
            (Array.isArray(p.alerts) && p.alerts.length > 0)
          );
          const alertKey = alertedPrinters.map(p => `${p.name}:${(p.alerts || []).join(',')}`).sort().join('|');

          if (alertKey && alertKey !== lastAlertKeyRef.current) {
            lastAlertKeyRef.current = alertKey;
            if (!hardwareAlertMuted && typeof window !== 'undefined') {
              try {
                const AudioCtx = window.AudioContext || window.webkitAudioContext;
                if (AudioCtx) {
                  const ctx = new AudioCtx();
                  const playTone = (freq, startOffset, dur) => {
                    const osc = ctx.createOscillator();
                    const gain = ctx.createGain();
                    osc.type = 'triangle';
                    osc.frequency.setValueAtTime(freq, ctx.currentTime + startOffset);
                    gain.gain.setValueAtTime(0.22, ctx.currentTime + startOffset);
                    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + startOffset + dur);
                    osc.connect(gain);
                    gain.connect(ctx.destination);
                    osc.start(ctx.currentTime + startOffset);
                    osc.stop(ctx.currentTime + startOffset + dur);
                  };
                  playTone(880, 0, 0.18);
                  playTone(660, 0.22, 0.24);
                  setTimeout(() => { try { ctx.close(); } catch (_) {} }, 700);
                }
              } catch (_) {}
            }
          } else if (!alertKey && lastAlertKeyRef.current) {
            lastAlertKeyRef.current = '';
            if (hardwareAlertMuted) setHardwareAlertMuted(false);
          }

          if (alertedPrinters.length === 0) return null;

          const formatAlertLabel = (code) => {
            const k = String(code || '').toLowerCase();
            if (k.includes('paper_jam') || k.includes('jam')) return 'Paper Jam — Clear jammed sheets';
            if (k.includes('paper_out') || k.includes('empty')) return 'Paper Completed / Out — Refill paper tray';
            if (k.includes('door') || k.includes('cover')) return 'Cover / Door Open — Close machine cover';
            if (k.includes('toner') || k.includes('ink')) return 'Toner / Ink Low or Empty';
            return String(code).replace(/_/g, ' ');
          };

          return (
            <div role="alert" data-testid="hardware-alert-banner" className="bg-rose-600 text-white px-4 sm:px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs font-bold shadow-md">
              <div className="flex items-start sm:items-center gap-2.5">
                <AlertTriangle className="w-5 h-5 shrink-0 text-amber-200 animate-pulse" />
                <div>
                  <span className="font-black uppercase tracking-wide">Machine Attention Needed: </span>
                  {alertedPrinters.map((p, idx) => {
                    const labels = (Array.isArray(p.alerts) && p.alerts.length > 0 ? p.alerts : ['error']).map(formatAlertLabel);
                    return (
                      <span key={p.name}>
                        {idx > 0 ? ' • ' : ''}
                        <strong>{p.name}</strong> ({labels.join(', ')})
                      </span>
                    );
                  })}
                  <span className="block text-[11px] font-medium text-rose-100 mt-0.5">
                    This alert clears automatically as soon as paper is refilled or the jam is cleared.
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setHardwareAlertMuted(m => !m)}
                  className="bg-rose-700 hover:bg-rose-800 text-white px-3 py-1.5 rounded-lg font-bold border border-rose-400/50 transition"
                >
                  {hardwareAlertMuted ? 'Sound Muted' : 'Mute Sound'}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('agent')}
                  className="bg-white text-rose-700 hover:bg-rose-50 px-3 py-1.5 rounded-lg font-extrabold transition"
                >
                  View Device
                </button>
              </div>
            </div>
          );
        })()}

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

                {/* 4. Combined Today's Income */}
                <div className="p-5 rounded-2xl border bg-white border-slate-200">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Today&apos;s Combined Income</span>
                    <span className="p-2 rounded-xl bg-emerald-50 text-emerald-700">
                      <IndianRupee className="w-4 h-4" />
                    </span>
                  </div>
                  <div className="text-3xl font-black text-emerald-700">
                    ₹{metrics.today_combined_income ?? metrics.today_revenue ?? 0}
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    {metrics.today_orders_count || 0} orders processed today
                  </p>
                </div>
              </div>

              {/* Separate Online Payments vs Cash Received at Counter Grids */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-5 rounded-2xl border border-blue-200 bg-blue-50/50 flex items-center justify-between gap-4">
                  <div>
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-blue-700">Online Payments Today (Razorpay / UPI)</span>
                    <div className="text-2xl sm:text-3xl font-black text-slate-900 mt-1 font-mono">
                      ₹{metrics.today_online_revenue ?? 0}
                    </div>
                    <p className="text-xs text-slate-600 mt-1">
                      {metrics.today_online_orders_count ?? 0} online paid order(s) today
                    </p>
                  </div>
                  <div className="w-11 h-11 rounded-2xl bg-blue-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                    <CreditCard className="w-5 h-5" />
                  </div>
                </div>

                <div className="p-5 rounded-2xl border border-emerald-200 bg-emerald-50/50 flex items-center justify-between gap-4">
                  <div>
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-700">Cash Received at Counter Today</span>
                    <div className="text-2xl sm:text-3xl font-black text-slate-900 mt-1 font-mono">
                      ₹{metrics.today_counter_cash_collected ?? 0}
                    </div>
                    <p className="text-xs text-slate-600 mt-1">
                      {metrics.today_counter_cash_collected_count ?? 0} counter cash order(s) collected
                    </p>
                  </div>
                  <div className="w-11 h-11 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                    <IndianRupee className="w-5 h-5" />
                  </div>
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
                      {hw.detected_printers?.length
                        ? `${hw.detected_printers.length} printer(s) detected (${(hw.detected_printers.find(p => p.classification !== 'virtual') || hw.detected_printers[0]).name})`
                        : 'No physical printer reported yet.'}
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
                        onCancelOrder={handleCancelCashOrder}
                        onFileAction={handleOrderFileAction}
                        onReprintJob={handleReprintOrder}
                        onRequestUnlock={(ord) => { setUnlockModalOrder(ord); setUnlockPin(''); setUnlockError(''); }}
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

                    {expiredCount > 0 && (
                      <button
                        onClick={() => setOrderStatusFilter('expired')}
                        className={`px-3 py-1 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
                          orderStatusFilter === 'expired'
                            ? 'bg-slate-700 text-white shadow-xs'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        Expired ({expiredCount})
                      </button>
                    )}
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
                  {paginatedOrders.map((order) => (
                    <OrderCard 
                      key={order.id}
                      order={order}
                      onCollectPayment={collectPayment}
                      onUpdateStatus={handleUpdateOrderStatus}
                      onCancelOrder={handleCancelCashOrder}
                      onFileAction={handleOrderFileAction}
                      onReprintJob={handleReprintOrder}
                      onRequestUnlock={(ord) => { setUnlockModalOrder(ord); setUnlockPin(''); setUnlockError(''); }}
                    />
                  ))}
                  {totalOrderPages > 1 && (
                    <div className="flex items-center justify-between pt-3 px-2 text-xs text-slate-600">
                      <span>
                        Showing {(ordersPage - 1) * ORDERS_PER_PAGE + 1}–{Math.min(ordersPage * ORDERS_PER_PAGE, filteredOrders.length)} of {filteredOrders.length}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={ordersPage <= 1}
                          onClick={() => setOrdersPage((p) => Math.max(1, p - 1))}
                          className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white font-bold disabled:opacity-40"
                        >
                          Previous
                        </button>
                        <span className="font-bold">Page {ordersPage} / {totalOrderPages}</span>
                        <button
                          type="button"
                          disabled={ordersPage >= totalOrderPages}
                          onClick={() => setOrdersPage((p) => Math.min(totalOrderPages, p + 1))}
                          className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white font-bold disabled:opacity-40"
                        >
                          Next
                        </button>
                      </div>
                    </div>
                  )}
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

                        <div className="text-xs text-slate-600 flex flex-wrap items-center gap-2">
                          {order.files?.length > 0 && (
                            <>
                              <span className="font-semibold text-slate-800">
                                📄 {order.files[0]?.original_name || order.service_item?.name || 'Document'}
                                {order.files.length > 1 ? ` +${order.files.length - 1} more` : ''}
                              </span>
                              <span>•</span>
                              <span>{order.pricing_breakdown?.physical_sheets || order.pricing_breakdown?.sheets || 1} sheet(s)</span>
                            </>
                          )}
                          {order.products?.length > 0 && (
                            <>
                              {order.files?.length > 0 && <span>•</span>}
                              <span className="font-semibold text-slate-800">
                                🛍️ {order.products.map(p => `${p.quantity || 1}× ${p.name}`).join(', ')}
                              </span>
                            </>
                          )}
                          {(!order.files?.length && !order.products?.length) && (
                            <span className="font-semibold text-slate-800">
                              📄 {order.service_item?.name || 'Counter Order'}
                            </span>
                          )}
                          <span>•</span>
                          <span>{formatRelativeTime(order.created_at)}</span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5 sm:gap-4">
                        <div className="text-right">
                          <div className="text-xl font-black text-orange-600">
                            ₹{order.pricing_breakdown?.total_amount || 0}
                          </div>
                          <span className="text-[10px] font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200">
                            Cash Unpaid
                          </span>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => collectPayment(order.id)}
                            className="px-4 sm:px-5 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs shadow-md shadow-orange-500/20 flex items-center gap-1.5 transition"
                          >
                            <Receipt className="w-4 h-4" />
                            Collect Cash
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCancelCashOrder(order.id, order.order_number || order.id)}
                            className="px-3.5 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold text-xs flex items-center gap-1.5 transition"
                            title="Cancel this cash order if not needed"
                          >
                            <XCircle className="w-4 h-4" />
                            Cancel
                          </button>
                        </div>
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
            <ShopPricingEditor
              pricingData={pricingData}
              setPricingData={setPricingData}
              authHeaders={authHeaders}
              currentShopId={currentShopId}
              showToast={showToast}
              setAdminError={setAdminError}
            />
          )}

          {/* TAB: COUPONS & OFFERS                                     */}
          {/* ========================================================= */}
          {activeTab === 'coupons' && (
            <ShopCouponsManager shopId={currentShopId} authHeaders={authHeaders} />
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
                      placeholder="Search by product or category..."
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

                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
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

                    {/* Multi-Image Upload Component */}
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Product Images (up to 6 photos · JPG, PNG, WebP up to 5MB each)
                      </label>
                      <div className="p-4 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 space-y-3">
                        <div className="flex flex-wrap items-center gap-3">
                          {(newProductImages.length > 0 ? newProductImages : (newProductImage ? [newProductImage] : [])).map((imgUrl, idx) => (
                            <div key={`${imgUrl}-${idx}`} className="relative group">
                              <img
                                src={imgUrl}
                                alt={`Preview ${idx + 1}`}
                                onClick={() => {
                                  const reordered = [imgUrl, ...newProductImages.filter((_, i) => i !== idx)];
                                  setNewProductImages(reordered);
                                  setNewProductImage(reordered[0] || '');
                                }}
                                title="Click to set as main cover photo"
                                className={`w-20 h-20 rounded-xl object-contain bg-white p-1 shadow-xs cursor-pointer border-2 ${
                                  idx === 0 ? 'border-blue-600' : 'border-slate-200 hover:border-blue-400'
                                }`}
                              />
                              {idx === 0 && (
                                <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-blue-600 text-white text-[9px] font-black">
                                  Main
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  const next = newProductImages.filter((_, i) => i !== idx);
                                  setNewProductImages(next);
                                  setNewProductImage(next[0] || '');
                                }}
                                className="absolute -top-2 -right-2 p-1 bg-red-600 hover:bg-red-700 text-white rounded-full shadow-sm"
                                title="Remove image"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </div>
                          ))}
                          {newProductImages.length === 0 && !newProductImage && (
                            <div className="w-20 h-20 rounded-xl bg-slate-200/70 border border-slate-300 flex flex-col items-center justify-center text-slate-400">
                              <Image className="w-6 h-6" />
                              <span className="text-[9px] mt-0.5">No images</span>
                            </div>
                          )}
                        </div>

                        <div>
                          <input
                            type="file"
                            multiple
                            accept="image/png,image/jpeg,image/webp"
                            onChange={async (e) => {
                              const picked = Array.from(e.target.files || []).slice(0, 6 - newProductImages.length);
                              const uploaded = [];
                              for (const file of picked) {
                                const url = await handleUploadProductImageFile(file);
                                if (url) uploaded.push(url);
                              }
                              if (uploaded.length > 0) {
                                const merged = [...newProductImages, ...uploaded].slice(0, 6);
                                setNewProductImages(merged);
                                setNewProductImage(merged[0] || '');
                              }
                              e.target.value = '';
                            }}
                            className="text-xs text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100 cursor-pointer"
                          />
                          <p className="text-[11px] text-slate-400 mt-1">Select one or more photos; click any thumbnail to make it the Main product photo.</p>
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
                            return p.name?.toLowerCase().includes(q) || p.category?.toLowerCase().includes(q);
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
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {productsData
                      .filter(p => {
                        if (productCategoryFilter !== 'All' && p.category !== productCategoryFilter) return false;
                        if (productStatusFilter === 'active' && p.status !== 'active' && p.enabled === false) return false;
                        if (productStatusFilter === 'disabled' && (p.status === 'active' || p.enabled !== false)) return false;
                        if (productStatusFilter === 'in_stock' && p.stock <= 0) return false;
                        if (productStatusFilter === 'out_of_stock' && p.stock > 0) return false;
                        if (productSearch.trim()) {
                          const q = productSearch.toLowerCase();
                          return p.name?.toLowerCase().includes(q) || p.category?.toLowerCase().includes(q);
                        }
                        return true;
                      })
                      .map((prod) => (
                        <div key={prod.id} className="group flex min-w-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs transition hover:border-slate-300 hover:shadow-md">
                          <div className="relative flex h-36 w-full items-center justify-center overflow-hidden bg-slate-50/80 p-3 border-b border-slate-100">
                            <ProductCardImage product={prod} />
                            <span className="absolute left-2.5 top-2.5 max-w-[calc(100%-1.25rem)] truncate rounded-full border border-slate-200 bg-white/95 px-2.5 py-0.5 text-[10px] font-bold text-slate-700 shadow-xs">
                              {prod.category}
                            </span>
                          </div>
                          <div className="flex flex-1 flex-col p-3.5">
                            <h4 className="line-clamp-2 min-h-[2.4em] text-xs font-bold leading-snug text-slate-900 sm:text-sm">{prod.name}</h4>
                            {prod.description && <p className="mt-1 line-clamp-1 text-[11px] text-slate-500">{prod.description}</p>}
                            <div className="mt-2.5 flex items-center justify-between gap-2">
                              <span className="text-base font-black text-slate-900 font-mono">₹{prod.price}</span>
                              <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${prod.available !== false && prod.stock > 0 ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/70' : 'bg-rose-50 text-rose-700 border border-rose-200/70'}`}>
                                {prod.available !== false && prod.stock > 0 ? `${prod.stock} in stock` : 'Out of stock'}
                              </span>
                            </div>

                          {/* Actions: Live Toggle, Edit, Delete */}
                          <div className="mt-3 flex items-center justify-between gap-1.5 border-t border-slate-100 pt-2.5">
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

                      <div className="grid grid-cols-1 gap-3">
                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">Category</label>
                          <input
                            type="text"
                            value={editingProduct.category || ''}
                            onChange={(e) => setEditingProduct({ ...editingProduct, category: e.target.value })}
                            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:outline-none focus:border-blue-500"
                          />
                        </div>

                      </div>

                      <div className="grid grid-cols-2 gap-3">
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

                      {/* Multi-Image Gallery Management */}
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">Product Images (up to 6 photos · click to set Main)</label>
                        <div className="p-3 rounded-xl border border-slate-200 bg-slate-50 space-y-2.5">
                          <div className="flex flex-wrap items-center gap-2.5">
                            {(() => {
                              const editGallery = Array.isArray(editingProduct.images) && editingProduct.images.length > 0
                                ? editingProduct.images
                                : (editingProduct.image ? [editingProduct.image] : []);
                              if (editGallery.length === 0) {
                                return (
                                  <div className="w-16 h-16 rounded-xl bg-slate-200 border border-slate-300 flex items-center justify-center text-slate-400">
                                    <Image className="w-5 h-5" />
                                  </div>
                                );
                              }
                              return editGallery.map((imgUrl, idx) => (
                                <div key={`${imgUrl}-${idx}`} className="relative group">
                                  <img
                                    src={imgUrl}
                                    alt={`Product ${idx + 1}`}
                                    onClick={() => {
                                      const reordered = [imgUrl, ...editGallery.filter((_, i) => i !== idx)];
                                      setEditingProduct({ ...editingProduct, image: reordered[0] || '', images: reordered });
                                    }}
                                    title="Click to make main image"
                                    className={`w-16 h-16 rounded-xl object-contain bg-white p-1 cursor-pointer border-2 ${
                                      idx === 0 ? 'border-blue-600' : 'border-slate-200 hover:border-blue-400'
                                    }`}
                                  />
                                  {idx === 0 && (
                                    <span className="absolute bottom-0.5 left-0.5 px-1 rounded bg-blue-600 text-white text-[8px] font-black">
                                      Main
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const next = editGallery.filter((_, i) => i !== idx);
                                      setEditingProduct({ ...editingProduct, image: next[0] || '', images: next });
                                    }}
                                    className="absolute -top-1.5 -right-1.5 p-1 bg-red-600 hover:bg-red-700 text-white rounded-full shadow-sm"
                                    title="Remove Image"
                                  >
                                    <X className="w-2.5 h-2.5" />
                                  </button>
                                </div>
                              ));
                            })()}
                          </div>

                          <div>
                            <input
                              type="file"
                              multiple
                              accept="image/png,image/jpeg,image/webp"
                              onChange={async (e) => {
                                const curGallery = Array.isArray(editingProduct.images) && editingProduct.images.length > 0
                                  ? editingProduct.images
                                  : (editingProduct.image ? [editingProduct.image] : []);
                                const picked = Array.from(e.target.files || []).slice(0, 6 - curGallery.length);
                                const uploaded = [];
                                for (const file of picked) {
                                  const url = await handleUploadProductImageFile(file);
                                  if (url) uploaded.push(url);
                                }
                                if (uploaded.length > 0) {
                                  const merged = [...curGallery, ...uploaded].slice(0, 6);
                                  setEditingProduct({ ...editingProduct, image: merged[0] || '', images: merged });
                                }
                                e.target.value = '';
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

              {/* Printable Flyer — ONLY this black-bordered card prints or downloads */}
              <div
                id="qr-printable-poster"
                ref={qrPosterRef}
                className="bg-white text-slate-900 p-8 rounded-3xl mt-6 shadow-md max-w-sm mx-auto border-4 border-slate-900 text-center"
              >
                <div className="flex items-center justify-center gap-2 mb-2">
                  <Printer className="w-6 h-6 text-blue-600" />
                  <span className="text-base font-black tracking-tight uppercase">{shopInfo.name}</span>
                </div>
                <h4 className="text-2xl font-black text-slate-900 leading-tight">SCAN TO PRINT</h4>
                <p className="text-[11px] text-slate-600 font-bold mt-0.5">No WhatsApp • No Pendrive • Instant Print</p>

                <div className="my-5 p-3 bg-slate-50 border-2 border-dashed border-slate-300 rounded-2xl flex items-center justify-center">
                  <QRCodeSVG
                    id="qr-poster-svg"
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

              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={handlePrintQrPoster}
                  className="btn-primary text-xs inline-flex items-center gap-2"
                >
                  <Printer className="w-4 h-4" /> Print QR Poster
                </button>
                <button
                  type="button"
                  onClick={handleDownloadQrPoster}
                  className="btn-secondary text-xs inline-flex items-center gap-2"
                >
                  <Download className="w-4 h-4" /> Download QR Poster
                </button>
              </div>
            </div>
          )}

          {/* ========================================================= */}
          {/* TAB: PRINTER & AGENT SETUP (PHASE 4 REDESIGN)             */}
          {/* ========================================================= */}
          {activeTab === 'agent' && (
            <div className="w-full max-w-6xl mx-auto">
              <PrinterAndAgentSetup
                shopId={currentShopId}
                authHeaders={authHeaders}
                socket={dashboardSocket}
                viewMode="normal"
                onStatusChange={(status) => {
                  if (!status || typeof status !== 'object') return;
                  setOverview(prev => prev ? {
                    ...prev,
                    hardware_status: {
                      ...(prev.hardware_status || {}),
                      ...status,
                      agent_connected: status.connected !== undefined ? Boolean(status.connected) : prev.hardware_status?.agent_connected,
                      agent_version: status.version || prev.hardware_status?.agent_version,
                      agent_name: status.device_name || prev.hardware_status?.agent_name,
                      agent_update_status: status.update_status !== undefined ? status.update_status : prev.hardware_status?.agent_update_status
                    }
                  } : prev);
                }}
              />
            </div>
          )}

          {activeTab === 'subscription' && (
            <SubscriptionBillingSettings
              shopId={currentShopId}
              authHeaders={authHeaders}
              onSubscriptionChanged={() => fetchData()}
            />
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
          {/* TAB: PAYMENTS & GATEWAY (SINGLE CLEAN LIVE RAZORPAY UI)   */}
          {/* ========================================================= */}
          {activeTab === 'gateway' && (
            <div className="max-w-5xl">
              <ShopPaymentsSettings
                shopId={currentShopId}
                authHeaders={authHeaders}
                onPaymentConfigUpdated={() => fetchData()}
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
                    ['whatsapp_number', 'WhatsApp Number'],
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

                <div className="p-4 rounded-xl bg-blue-50/70 border border-blue-200 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-black text-blue-950">Online Payments & Razorpay Gateway</div>
                    <p className="text-[11px] text-blue-800/80 mt-0.5">
                      Configure encrypted Razorpay Test/Live API keys, webhooks, payment toggles & refunds.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('gateway')}
                    className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1.5"
                  >
                    <CreditCard className="w-3.5 h-3.5" /> Open Payments Settings
                  </button>
                </div>
              </div>

              {/* Customer Ordering Options */}
              <div className="p-6 rounded-2xl bg-white border border-slate-200 space-y-4">
                <h4 className="font-black text-slate-900 text-sm">Customer Ordering Status</h4>
                <label className="flex items-center gap-2 rounded-xl border border-slate-200 p-3 text-xs font-bold text-slate-700 bg-slate-50/50">
                  <input 
                    type="checkbox" 
                    checked={Boolean(settingsData.settings?.accept_orders)} 
                    onChange={e => setSettingsData({ ...settingsData, settings: { ...settingsData.settings, accept_orders: e.target.checked } })} 
                  />
                  Accept Online Orders from Customers
                </label>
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
                  <p className="text-xs text-slate-500">Live database register report: filter by Today, Yesterday, or any custom date range and download CSV.</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {[
                    {
                      label: 'Today',
                      getRange: () => {
                        const t = new Date().toISOString().slice(0, 10);
                        return [t, t];
                      }
                    },
                    {
                      label: 'Yesterday',
                      getRange: () => {
                        const y = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
                        return [y, y];
                      }
                    },
                    {
                      label: 'Last 7 Days',
                      getRange: () => [
                        new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10),
                        new Date().toISOString().slice(0, 10)
                      ]
                    }
                  ].map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => {
                        const [from, to] = preset.getRange();
                        setReportDate(from);
                        setReportToDate(to);
                        fetchDailyClosing(from, to);
                      }}
                      className="px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-300 hover:text-blue-700 text-xs font-bold text-slate-700 transition"
                    >
                      {preset.label}
                    </button>
                  ))}
                  <div className="flex items-center gap-1.5">
                    <input
                      type="date"
                      aria-label="From date"
                      value={reportDate}
                      onChange={(e) => {
                        const val = e.target.value;
                        setReportDate(val);
                        fetchDailyClosing(val, reportToDate);
                      }}
                      className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700"
                    />
                    <span className="text-xs font-bold text-slate-400">to</span>
                    <input
                      type="date"
                      aria-label="To date"
                      value={reportToDate}
                      onChange={(e) => {
                        const val = e.target.value;
                        setReportToDate(val);
                        fetchDailyClosing(reportDate, val);
                      }}
                      className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => fetchDailyClosing(reportDate, reportToDate)}
                    disabled={loadingReport}
                    className="btn-secondary text-xs flex items-center gap-1.5"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingReport ? 'animate-spin' : ''}`} />
                    <span>Refresh</span>
                  </button>
                  <button type="button" onClick={exportClosingReportCsv} className="btn-secondary text-xs flex items-center gap-1.5">
                    <Download className="w-3.5 h-3.5" /> Download CSV
                  </button>
                  <button type="button" onClick={() => window.print()} className="btn-primary text-xs flex items-center gap-1.5">
                    <Receipt className="w-3.5 h-3.5" /> Print Register
                  </button>
                </div>
              </div>

              {/* Main Financials Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                <div className="p-4 bg-blue-50/70 rounded-2xl border border-blue-200">
                  <div className="text-xs text-blue-800 font-bold">Online Payments</div>
                  <div className="text-2xl font-black text-blue-700 mt-1">
                    ₹{dailyClosingReport?.financials?.online_revenue ?? metrics.today_online_revenue ?? 0}
                  </div>
                  <p className="text-[10.5px] text-blue-600 mt-1">{dailyClosingReport?.financials?.online_orders_count ?? 0} online order(s)</p>
                </div>

                <div className="p-4 bg-emerald-50/70 rounded-2xl border border-emerald-200">
                  <div className="text-xs text-emerald-800 font-bold">Cash at Counter</div>
                  <div className="text-2xl font-black text-emerald-700 mt-1">
                    ₹{dailyClosingReport?.financials?.cash_collected ?? metrics.today_counter_cash_collected ?? 0}
                  </div>
                  <p className="text-[10.5px] text-emerald-600 mt-1">{dailyClosingReport?.financials?.cash_orders_count ?? 0} cash order(s)</p>
                </div>

                <div className="p-4 bg-slate-900 rounded-2xl border border-slate-900 text-white">
                  <div className="text-xs text-slate-300 font-bold">Combined Income</div>
                  <div className="text-2xl font-black text-white mt-1">
                    ₹{dailyClosingReport?.financials?.combined_income ?? dailyClosingReport?.financials?.paid_revenue ?? metrics.today_combined_income ?? 0}
                  </div>
                  <p className="text-[10.5px] text-slate-300 mt-1">Online + Counter Cash</p>
                </div>

                <div className="p-4 bg-amber-50/70 rounded-2xl border border-amber-200">
                  <div className="text-xs text-amber-800 font-bold">Counter Cash Due</div>
                  <div className="text-2xl font-black text-amber-700 mt-1">
                    ₹{dailyClosingReport?.financials?.counter_payments_due ?? 0}
                  </div>
                  <p className="text-[10.5px] text-amber-600 mt-1">Awaiting physical collection</p>
                </div>

                <div className="p-4 bg-purple-50/70 rounded-2xl border border-purple-200">
                  <div className="text-xs text-purple-800 font-bold">Orders &amp; Sheets</div>
                  <div className="text-2xl font-black text-purple-700 mt-1">
                    {dailyClosingReport?.total_orders ?? metrics.today_orders_count ?? 0} <span className="text-sm font-bold text-purple-600">/ {typeof dailyClosingReport?.impressions === 'object' ? (dailyClosingReport?.impressions?.total_pages ?? 0) : (dailyClosingReport?.impressions ?? metrics.uploaded_pages_today ?? 0)}p</span>
                  </div>
                  <p className="text-[10.5px] text-purple-600 mt-1">Total orders / total sheets</p>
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
                  <Award className="w-3 h-3 text-blue-600" />
                  <span>Subscription &amp; Quota Management</span>
                </div>
                <h2 id="subscription-modal-title" className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
                  Choose Your Shop Subscription
                </h2>
                <p className="text-xs text-slate-500">
                  Compare plan limits and pay securely through PrinttMe&apos;s platform checkout.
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
                      ({shopInfo?.subscription_status === 'active'
                        ? `Active (${shopInfo?.billing_cycle === 'yearly' ? 'Yearly' : 'Monthly'} · ${shopInfo?.plan_days_left ?? (shopInfo?.billing_cycle === 'yearly' ? 365 : 30)} days left)`
                        : `${shopInfo?.trial_days_left ?? 3} Days Left in Free Trial`})
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2 self-start sm:self-auto">
                  <div className="inline-flex rounded-xl bg-white p-1 border border-slate-200">
                    <button
                      type="button"
                      onClick={() => setBillingCycle('monthly')}
                      className={`px-3 py-1 rounded-lg text-[11px] font-extrabold transition ${billingCycle === 'monthly' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'}`}
                    >
                      Monthly (30d)
                    </button>
                    <button
                      type="button"
                      onClick={() => setBillingCycle('yearly')}
                      className={`px-3 py-1 rounded-lg text-[11px] font-extrabold transition ${billingCycle === 'yearly' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'}`}
                    >
                      Yearly (365d · Save 2mo)
                    </button>
                  </div>
                  <div className="text-[11px] font-bold text-slate-600 bg-white px-3 py-1.5 rounded-xl border border-slate-200">
                    Active Devices: <strong>{hw?.selected_printers?.length || (hw?.default_printer ? 1 : 0)}</strong> / {({ Starter: 1, Growth: 3, Professional: 'Unlimited' }[shopInfo?.subscription_plan || 'Starter'] || 1)}
                  </div>
                </div>
              </div>

              {/* 3-TIER CHATGPT-STYLE PLANS */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                {planCards.map((plan) => {
                  const isCurrent = shopInfo?.subscription_plan === plan.name;
                  const isPaidCurrent = isCurrent && shopInfo?.subscription_status === 'active' && !isTrialExpired && (shopInfo?.billing_cycle || 'monthly') === billingCycle;
                  const isFeatured = Boolean(plan.popular);
                  const displayPrice = billingCycle === 'yearly'
                    ? (Number(plan.priceYearly) > 0 ? Number(plan.priceYearly) : Number(plan.priceMonthly) * 10)
                    : Number(plan.priceMonthly);
                  const planDays = billingCycle === 'yearly' ? 365 : (Number(plan.durationDays) || 30);
                  const deviceLabel = plan.name === 'Professional' || Number(plan.maxPrinters) >= 999
                    ? 'Unlimited Printers & Unlimited Xerox'
                    : plan.name === 'Growth'
                      ? '2 Printers + 1 Xerox Machine'
                      : '1 Printer Access';
                  const planFeatures = plan.name === 'Professional'
                    ? [
                        'Unlimited Printers & Unlimited Xerox',
                        'Unlimited print jobs & pages',
                        'Everything in Growth (₹299)',
                        'Team accounts & 0% commission',
                        'All PrinttMe features unlocked'
                      ]
                    : plan.name === 'Growth'
                      ? [
                          '2 Printers + 1 Xerox Machine',
                          'Unlimited print jobs & pages',
                          'Everything in Starter (₹99)',
                          'WhatsApp support & Stationery store',
                          'Advanced reports & Custom branding'
                        ]
                      : [
                          '1 Printer Access',
                          'Unlimited print jobs & pages',
                          'Silent Print Agent (PDF, Office, Images)',
                          'Online Razorpay & Counter Cash',
                          'Order history & Sales analytics'
                        ];

                  return (
                    <div
                      key={plan.name}
                      className={`relative p-6 rounded-3xl flex flex-col justify-between transition-all ${
                        isFeatured
                          ? 'bg-slate-900 text-white shadow-xl ring-1 ring-slate-900'
                          : 'bg-white text-slate-900 border border-slate-200 shadow-xs'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className={`text-[10px] font-black uppercase tracking-wider ${isFeatured ? 'text-slate-300' : 'text-slate-500'}`}>
                            {billingCycle === 'yearly' ? 'Yearly Plan · 365 Days' : 'Monthly Plan · 30 Days'}
                          </span>
                          {isFeatured && (
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-white/15 text-white border border-white/20 inline-flex items-center gap-1">
                              <Award className="w-3 h-3" /> Popular
                            </span>
                          )}
                          {!isFeatured && isPaidCurrent && (
                            <span className="text-[10px] font-extrabold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                              Current
                            </span>
                          )}
                        </div>

                        <h3 className="text-lg font-black">{plan.name}</h3>
                        <p className={`text-xs mt-1 ${isFeatured ? 'text-slate-300' : 'text-slate-500'}`}>
                          {deviceLabel}
                        </p>

                        <div className={`my-4 pt-3 border-t ${isFeatured ? 'border-white/10' : 'border-slate-100'}`}>
                          <div className="flex items-baseline gap-1">
                            <span className="text-3xl font-black tracking-tight font-mono">
                              ₹{displayPrice.toLocaleString('en-IN')}
                            </span>
                            <span className={`text-xs font-semibold ${isFeatured ? 'text-slate-300' : 'text-slate-500'}`}>
                              / {billingCycle === 'yearly' ? 'year' : 'month'} · {planDays} days
                            </span>
                          </div>
                        </div>

                        <ul className="space-y-2 text-xs">
                          {planFeatures.map((feat, i) => (
                            <li key={i} className="flex items-start gap-2 text-xs leading-snug">
                              <Check className={`w-4 h-4 shrink-0 mt-0.5 ${isFeatured ? 'text-emerald-400' : 'text-slate-900'}`} />
                              <span className={isFeatured ? 'text-slate-200' : 'text-slate-700'}>{feat}</span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      <div className="mt-6 pt-4">
                        {isPaidCurrent ? (
                          <div className={`w-full py-2.5 rounded-xl text-xs font-black text-center flex items-center justify-center gap-1.5 ${
                            isFeatured ? 'bg-white/15 text-white' : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                          }`}>
                            <CheckCircle2 className="w-4 h-4" />
                            <span>Your Current Plan</span>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleActivatePlan(plan.name)}
                            disabled={activatingPlan}
                            className={`w-full py-2.5 rounded-xl text-xs font-extrabold transition flex items-center justify-center gap-1.5 disabled:opacity-50 ${
                              isFeatured
                                ? 'bg-white text-slate-900 hover:bg-slate-100'
                                : 'bg-slate-900 text-white hover:bg-slate-800'
                            }`}
                          >
                            {activatingPlan ? (
                              <>
                                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                                <span>Processing...</span>
                              </>
                            ) : (
                              <>
                                <span>{isCurrent ? 'Renew' : 'Choose'} {plan.name}</span>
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
                <span>Plan changes apply only after the platform verifies payment.</span>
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

      {/* Customer Document Privacy Unlock Modal (4-Digit PIN) */}
      {unlockModalOrder && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="unlock-doc-modal-title"
          onClick={() => setUnlockModalOrder(null)}
        >
          <form
            onSubmit={handleUnlockOrderFile}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl bg-white border border-slate-200 shadow-2xl p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-600 shrink-0">
                  <Lock className="w-5 h-5" />
                </div>
                <div>
                  <h3 id="unlock-doc-modal-title" className="text-base font-black text-slate-900">
                    Unlock Customer File
                  </h3>
                  <p className="text-xs text-slate-500">
                    Order #{unlockModalOrder.order_number || unlockModalOrder.id?.slice(-4)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setUnlockModalOrder(null)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition"
                aria-label="Close unlock dialog"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              Customer documents are privacy-locked by default. Ask the customer for their <strong>4-digit Counter Access PIN</strong> (or ask them to tap <strong>Share (10m)</strong> on their Track Order page).
            </p>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                4-Digit Customer PIN
              </label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={4}
                value={unlockPin}
                onChange={(e) => setUnlockPin(e.target.value.replace(/[^0-9]/g, '').slice(0, 4))}
                placeholder="e.g. 4821"
                autoFocus
                className="w-full px-4 py-3 rounded-2xl border border-slate-200 bg-slate-50 text-center text-xl font-black font-mono tracking-[0.35em] text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white"
              />
            </div>

            {unlockError && (
              <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700">
                {unlockError}
              </div>
            )}

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setUnlockModalOrder(null)}
                className="flex-1 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 transition"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={unlockSubmitting || unlockPin.length !== 4}
                className="flex-1 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-extrabold transition"
              >
                {unlockSubmitting ? 'Verifying...' : 'Unlock (10 mins)'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* In-Page Customer Document Preview Modal (after 4-digit PIN unlock) */}
      {previewModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label="Unlocked Customer Document Preview"
          onClick={closeOrderDocumentPreview}
        >
          <div
            className="w-full max-w-4xl h-[85vh] rounded-3xl bg-white border border-slate-200 shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 bg-slate-50">
              <div className="min-w-0">
                <h3 className="text-sm font-black text-slate-900 truncate">
                  {previewModal.originalName || 'Document Preview'}
                </h3>
                <p className="text-[11px] text-emerald-700 font-bold">
                  Order #{previewModal.order?.order_number || previewModal.order?.id?.slice(-4)} • Unlocked for 10 mins
                </p>
              </div>
              <div className="flex items-center gap-2">
                {previewModal.blobUrl && (
                  <>
                    <button
                      type="button"
                      onClick={() => window.open(previewModal.blobUrl, '_blank', 'noopener,noreferrer')}
                      className="px-3 py-1.5 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <ExternalLink className="w-3.5 h-3.5" /> Open Tab
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOrderFileAction(previewModal.order?.id, previewModal.fileIndex, previewModal.originalName, false)}
                      className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5" /> Download
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={closeOrderDocumentPreview}
                  className="p-1.5 rounded-xl bg-slate-200/80 hover:bg-slate-300 text-slate-700"
                  aria-label="Close document preview"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {Array.isArray(previewModal.order?.files) && previewModal.order.files.length > 1 && (
              <div className="px-5 py-2 border-b border-slate-200 bg-white flex flex-wrap gap-1.5">
                {previewModal.order.files.map((f, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => openOrderDocumentPreview(previewModal.order, idx)}
                    className={`px-3 py-1 rounded-lg text-xs font-bold border transition ${
                      previewModal.fileIndex === idx
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {idx + 1}. {f.original_name || f.name || `File ${idx + 1}`}
                  </button>
                ))}
              </div>
            )}

            <div className="flex-1 bg-slate-100 relative">
              {previewModal.loading ? (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-slate-600 text-xs font-bold">
                  <RefreshCw className="w-6 h-6 animate-spin text-blue-600" />
                  Loading unlocked document...
                </div>
              ) : previewModal.error ? (
                <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center space-y-2">
                  <XCircle className="w-8 h-8 text-red-500" />
                  <p className="text-sm font-bold text-slate-800">{previewModal.error}</p>
                </div>
              ) : (
                <iframe
                  title={previewModal.originalName || 'Customer Document Preview'}
                  src={previewModal.blobUrl}
                  className="w-full h-full border-0 bg-white"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// =========================================================================
// REFINED ORDER CARD COMPONENT
// Beautiful, highly informative, and easy for any shop owner to understand!
// =========================================================================
function OrderCard({ order, onCollectPayment, onUpdateStatus, onCancelOrder, onFileAction, onReprintJob, onRequestUnlock }) {
  const files = Array.isArray(order.files) ? order.files : [];
  const file = files[0];
  const products = Array.isArray(order.products) && order.products.length > 0
    ? order.products
    : (Array.isArray(order.pricing_breakdown?.products) ? order.pricing_breakdown.products : []);
  const totalProductUnits = products.reduce((sum, item) => sum + (Number(item.quantity) || 1), 0);
  const isStationeryOnly = files.length === 0 && (order.type === 'product_pickup' || products.length > 0);
  const config = order.print_config || {};
  const isPaid = order.payment?.status === 'paid';
  const isOnlinePending = !isPaid && ['razorpay', 'upi'].includes(String(order.payment?.method || '').toLowerCase());
  const isCashDue = isCashDueOrder(order);
  const waitingForPrinter = order.print_agent?.status === 'waiting_for_printer';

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
              {order.payment?.method === 'cash' ? 'Paid (Cash)' : (isStationeryOnly ? 'Paid Online (UPI)' : 'Paid Online')}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-700 whitespace-nowrap">
              {isOnlinePending ? 'UPI Payment Pending' : 'Payment Pending'}
            </span>
          )}

          {/* Print / Pickup Status Pill */}
          <span className={`px-2.5 py-1 rounded-full text-xs font-bold uppercase whitespace-nowrap ${
            order.status === 'cancelled'
              ? 'bg-rose-100 text-rose-800 border border-rose-200'
              : order.status === 'ready' 
              ? 'bg-blue-100 text-blue-800 border border-blue-200' 
              : order.status === 'completed'
              ? 'bg-slate-100 text-slate-700'
              : order.status === 'printing' && !isStationeryOnly
              ? 'bg-blue-600 text-white animate-pulse'
              : 'bg-amber-100 text-amber-900 border border-amber-200'
          }`}>
            {order.status === 'cancelled'
              ? 'Cancelled'
              : isStationeryOnly
              ? (order.status === 'ready' ? 'Ready for Pickup' : order.status === 'completed' ? 'Picked Up' : 'Pending Pickup')
              : (order.status === 'queued' ? 'In Queue' : order.status)}
          </span>
        </div>
      </div>

      {waitingForPrinter && (
        <div role="status" className="mb-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <div className="font-extrabold">Waiting for a compatible selected device</div>
            <div className="mt-0.5 text-[11px] leading-relaxed">{order.print_agent?.wait_reason || 'Select an online printer or Xerox machine for this order type in Print Agent setup.'}</div>
          </div>
        </div>
      )}

      {/* Middle Row: Document, Stationery Products & Print Specifications */}
      <div className="py-3 flex flex-col sm:flex-row sm:items-start justify-between gap-3 text-xs">
        {/* Document & Product Info */}
        <div className="flex items-start gap-2.5 min-w-0 flex-1">
          <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
            files.length === 0 && products.length > 0
              ? 'bg-indigo-50 text-indigo-700'
              : 'bg-blue-50 text-blue-700'
          }`}>
            {files.length === 0 && products.length > 0 ? (
              <ShoppingBag className="w-4 h-4" />
            ) : (
              <FileText className="w-4 h-4" />
            )}
          </div>
          <div className="min-w-0 flex-1 space-y-2">
            {files.length > 0 && (
              files.length <= 1 ? (
                <div>
                  <div className="font-bold text-slate-900 truncate" title={file?.original_name || order.service_item?.name}>
                    {file?.original_name || order.service_item?.name || 'Document Printing'}
                  </div>
                  <div className="text-[11px] text-slate-500 truncate">
                    {file?.page_count || file?.pages ? `${file.page_count || file.pages} pages` : 'Document'}
                    {(() => {
                      const sheets = Number(order.pricing_breakdown?.physical_sheets || order.pricing_breakdown?.sheets || 0);
                      return sheets ? ` • ${sheets} physical ${sheets === 1 ? 'sheet' : 'sheets'}` : '';
                    })()}
                  </div>
                </div>
              ) : (
                <div className="space-y-1">
                  <div className="text-xs font-black text-slate-900">
                    {files.length} Documents Uploaded
                  </div>
                  <div className="space-y-1 max-h-24 overflow-y-auto pr-1">
                    {files.map((f, idx) => {
                      const fs = f.settings || {};
                      const fColor = (fs.color || fs.color_mode || config.color_mode) === 'color' ? 'Color' : 'B&W';
                      const fSides = fs.sides || config.sides || 'single';
                      const fSidesLabel = ['double', 'double_long', 'double_short'].includes(fSides)
                        ? (fSides === 'double_short' ? '2-Side Short' : '2-Side Long')
                        : '1-Side';
                      const fCopies = Number(fs.copies || config.copies || 1);
                      return (
                        <div key={idx} className="flex items-center justify-between gap-2 text-[11px] bg-slate-50 border border-slate-100 rounded-lg px-2 py-1">
                          <span className="font-semibold text-slate-800 truncate" title={f.original_name}>
                            {idx + 1}. {f.original_name || `Document ${idx + 1}`}
                          </span>
                          <span className="shrink-0 text-[10px] font-bold text-slate-500">
                            {f.page_count || f.pages || 1}p • {fColor} • {fSidesLabel} • {fCopies}x
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )
            )}

            {files.length === 0 && products.length === 0 && (
              <div>
                <div className="font-bold text-slate-900 truncate" title={order.service_item?.name}>
                  {order.service_item?.name || 'Document Printing'}
                </div>
                <div className="text-[11px] text-slate-500 truncate">Document</div>
              </div>
            )}

            {products.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-xs font-black text-indigo-950 flex items-center gap-1.5">
                  <span>Stationery Products ({products.length} {products.length === 1 ? 'item' : 'items'})</span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-100">
                    {totalProductUnits} {totalProductUnits === 1 ? 'unit' : 'units'}
                  </span>
                </div>
                <div className="space-y-1 max-h-32 overflow-y-auto pr-1">
                  {products.map((item, idx) => {
                    const qty = Number(item.quantity) || 1;
                    const unitPrice = Number(item.price) || 0;
                    const lineTotal = Number(item.subtotal ?? (unitPrice * qty));
                    return (
                      <div key={item.id || idx} className="flex items-center justify-between gap-2 text-[11px] bg-indigo-50/50 border border-indigo-100 rounded-lg px-2.5 py-1.5">
                        <div className="min-w-0 flex items-center gap-1.5">
                          <span className="font-bold text-slate-900 truncate" title={item.name}>
                            {item.name || `Product ${idx + 1}`}
                          </span>
                          {item.category && (
                            <span className="hidden sm:inline-block shrink-0 text-[10px] font-semibold text-indigo-600 bg-white px-1.5 py-0.5 rounded border border-indigo-100">
                              {item.category}
                            </span>
                          )}
                        </div>
                        <span className="shrink-0 font-mono font-bold text-slate-700">
                          {qty} × ₹{unitPrice} = <span className="text-slate-900">₹{lineTotal}</span>
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Clear Print / Product Specification Badges */}
        {files.length > 0 && config.color_mode ? (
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
              {['double', 'double_long', 'double_short'].includes(config.sides)
                ? (config.sides === 'double_short' ? '🔄 Double-Sided (Short Edge)' : '🔄 Double-Sided (Long Edge)')
                : '📄 Single-Sided'}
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
        ) : products.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <span className="px-2.5 py-1 rounded-lg font-bold text-[11px] bg-indigo-50 text-indigo-700 border border-indigo-200">
              🛍️ Stationery Pickup
            </span>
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
          {/* Customer-Approved File Preview & Download (Locked by default for privacy) */}
          {files.length > 0 && !order.file_expired && onFileAction && (
            order.file_access_unlocked ? (
              <>
                <button
                  type="button"
                  onClick={() => onFileAction(order.id, 0, file?.original_name || 'Document.pdf', true)}
                  className="px-3 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 font-bold text-xs flex items-center gap-1.5 transition"
                  title="Preview converted PDF (Customer unlocked)"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>Preview</span>
                </button>
                <button
                  type="button"
                  onClick={() => onFileAction(order.id, 0, file?.original_name || 'Document.pdf', false)}
                  className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs flex items-center gap-1.5 transition"
                  title="Download customer print file (Customer unlocked)"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download</span>
                </button>
              </>
            ) : (
              onRequestUnlock && (
                <button
                  type="button"
                  onClick={() => onRequestUnlock(order)}
                  className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 font-bold text-xs flex items-center gap-1.5 transition"
                  title="Privacy-protected: enter customer's 4-digit PIN to preview or download"
                >
                  <Lock className="w-3.5 h-3.5 text-slate-500" />
                  <span>Unlock File (PIN)</span>
                </button>
              )
            )
          )}

          {/* Reprint Button for paid orders whose file is still retained */}
          {files.length > 0 && !order.file_expired && isPaid && onReprintJob && (
            <button
              type="button"
              onClick={() => onReprintJob(order.id)}
              className="px-3 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 font-bold text-xs flex items-center gap-1.5 transition"
              title="Reprint this document on your connected printer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Reprint</span>
            </button>
          )}

          {/* Collect Cash & Cancel Order Buttons if unpaid cash */}
          {isCashDue && (
            <>
              <button
                type="button"
                onClick={() => onCollectPayment(order.id)}
                className="px-3.5 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-black text-xs shadow-sm flex items-center gap-1.5 transition"
              >
                <Receipt className="w-3.5 h-3.5" />
                Collect ₹{order.pricing_breakdown?.total_amount || 0}
              </button>
              {order.status !== 'completed' && (
                <button
                  type="button"
                  onClick={() => onCancelOrder?.(order.id, order.order_number || order.id)}
                  className="px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold text-xs flex items-center gap-1.5 transition"
                  title="Cancel cash order if not needed"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  Cancel
                </button>
              )}
            </>
          )}

          {/* Workflow Status Progression Buttons */}
          {isStationeryOnly ? (
            <>
              {(order.status === 'queued' || order.status === 'printing') && (
                <button
                  onClick={() => onUpdateStatus(order.id, 'ready')}
                  className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-sm flex items-center gap-1.5 transition"
                >
                  <PackageCheck className="w-3.5 h-3.5" />
                  Mark Ready for Pickup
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
            </>
          ) : (
            <>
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
            </>
          )}

          {order.status === 'completed' && (
            <span className="text-xs font-bold text-slate-400 flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
              Completed
            </span>
          )}

          {order.status === 'cancelled' && (
            <span className="text-xs font-bold text-rose-600 flex items-center gap-1">
              <XCircle className="w-3.5 h-3.5 text-rose-500" />
              Cancelled
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
