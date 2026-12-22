import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useCustomerAuth } from '../../../context/CustomerAuthContext';
import CustomerLayout from '../../../components/CustomerLayout';
import CustomerOrderDetailModal from './CustomerOrderDetailModal';
import CustomerReceiptView from './CustomerReceiptView';
import { ShopSearchBox, ShopQrScannerModal } from '../../../components/ShopFinderAndQrModal';
import { saveLastShopSlug } from '../../../utils/customerShopSession';
import { 
  Printer, FileText, CheckCircle2, Clock, Receipt, 
  ArrowRight, Upload, Bell, ChevronRight, Eye, RefreshCw, 
  Sparkles, AlertCircle, MapPin
} from 'lucide-react';

export default function CustomerDashboardPage() {
  const { customer, token } = useCustomerAuth();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  // Modals
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [receiptOrderId, setReceiptOrderId] = useState(null);
  const [qrScannerOpen, setQrScannerOpen] = useState(false);

  const openShop = (shop) => {
    if (!shop?.slug) return;
    saveLastShopSlug(shop.slug);
    navigate(`/shop/${shop.slug}`);
  };

  const fetchDashboardData = async (isManual = false) => {
    if (isManual) setRefreshing(true);
    try {
      const res = await fetch('/api/customer/dashboard', {
        headers: { Authorization: `Bearer ${token}` }
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.message || 'Could not load dashboard data.');
      }
      setData(json.data);
      setError('');
    } catch (err) {
      console.error(err);
      setError(err.message || 'Error fetching dashboard.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    if (token) {
      fetchDashboardData();
    }
  }, [token]);

  const metrics = data?.metrics || {
    total_orders: 0,
    active_orders: 0,
    completed_orders: 0,
    pending_payments_count: 0,
    pending_payments_amount: 0,
    total_spent: 0
  };

  return (
    <CustomerLayout>
      <div className="space-y-6">
        {/* Welcome Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-6 rounded-3xl border border-slate-200/90 shadow-xs">
          <div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-50 text-blue-700 text-xs font-extrabold mb-2">
              <Sparkles className="w-3.5 h-3.5 text-blue-600" />
              <span>Customer Operating Dashboard</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
              Welcome back, {customer?.name || 'Customer'}!
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-1">
              Track print orders across shops, review transaction receipts, and manage your account.
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              onClick={() => fetchDashboardData(true)}
              disabled={refreshing}
              className="p-2.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 transition"
              title="Refresh Data"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-blue-600' : ''}`} />
            </button>
          </div>
        </div>

        {/* Find or Scan a Print Shop */}
        <div className="bg-white p-4 sm:p-5 rounded-3xl border border-slate-200/90 shadow-xs space-y-3">
          <div>
            <h2 className="text-sm font-black text-slate-900">Find or Scan a Print Shop</h2>
            <p className="text-xs text-slate-500">Search by shop name or shop ID, or scan a counter QR code to start printing.</p>
          </div>
          <ShopSearchBox
            placeholder="Search shop by name, ID, or city..."
            onSelectShop={openShop}
            onOpenQrScanner={() => setQrScannerOpen(true)}
          />
        </div>

        <ShopQrScannerModal
          isOpen={qrScannerOpen}
          onClose={() => setQrScannerOpen(false)}
          onShopDetected={openShop}
        />

        {error && (
          <div className="p-4 rounded-2xl bg-red-50 border border-red-200 text-xs font-bold text-red-700 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* 4 Key Summary Metric Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
          {/* 1. Total Orders */}
          <div className="p-5 rounded-2xl bg-white border border-slate-200/90 shadow-xs">
            <div className="flex items-center justify-between text-slate-500 mb-2">
              <span className="text-xs font-bold uppercase tracking-wider">Total Orders</span>
              <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                <FileText className="w-4 h-4" />
              </div>
            </div>
            <div className="text-2xl sm:text-3xl font-black text-slate-900 font-mono">
              {loading ? '…' : metrics.total_orders}
            </div>
            <p className="text-[11px] text-slate-400 mt-1">Submitted print jobs</p>
          </div>

          {/* 2. Active Jobs */}
          <div className={`p-5 rounded-2xl border shadow-xs transition ${
            metrics.active_orders > 0 ? 'bg-amber-50/70 border-amber-300' : 'bg-white border-slate-200/90'
          }`}>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Active Jobs</span>
              <div className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                metrics.active_orders > 0 ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-500'
              }`}>
                <Clock className="w-4 h-4" />
              </div>
            </div>
            <div className={`text-2xl sm:text-3xl font-black font-mono ${
              metrics.active_orders > 0 ? 'text-amber-800' : 'text-slate-900'
            }`}>
              {loading ? '…' : metrics.active_orders}
            </div>
            <p className="text-[11px] text-slate-500 mt-1">
              {metrics.active_orders > 0 ? 'In queue, printing or ready' : 'No active print lines'}
            </p>
          </div>

          {/* 3. Completed Orders */}
          <div className="p-5 rounded-2xl bg-white border border-slate-200/90 shadow-xs">
            <div className="flex items-center justify-between text-slate-500 mb-2">
              <span className="text-xs font-bold uppercase tracking-wider">Completed</span>
              <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
                <CheckCircle2 className="w-4 h-4" />
              </div>
            </div>
            <div className="text-2xl sm:text-3xl font-black text-slate-900 font-mono">
              {loading ? '…' : metrics.completed_orders}
            </div>
            <p className="text-[11px] text-slate-400 mt-1">Collected at desk</p>
          </div>

          {/* 4. Counter Cash Due */}
          <div className={`p-5 rounded-2xl border shadow-xs ${
            metrics.pending_payments_amount > 0 ? 'bg-orange-50/70 border-orange-300' : 'bg-white border-slate-200/90'
          }`}>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Counter Cash Due</span>
              <div className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                metrics.pending_payments_amount > 0 ? 'bg-orange-100 text-orange-800' : 'bg-slate-100 text-slate-500'
              }`}>
                <Receipt className="w-4 h-4" />
              </div>
            </div>
            <div className={`text-2xl sm:text-3xl font-black font-mono ${
              metrics.pending_payments_amount > 0 ? 'text-orange-700' : 'text-slate-900'
            }`}>
              ₹{loading ? '…' : metrics.pending_payments_amount}
            </div>
            <p className="text-[11px] text-slate-500 mt-1">
              {metrics.pending_payments_count > 0 ? `${metrics.pending_payments_count} order(s) to pay on pickup` : 'All payments settled'}
            </p>
          </div>
        </div>

        {/* Unread Notifications Banner */}
        {data?.unread_notifications_count > 0 && (
          <div className="p-4 rounded-2xl bg-blue-50 border border-blue-200 flex items-center justify-between gap-3 shadow-xs">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
                <Bell className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-xs font-extrabold text-blue-900">
                  You have {data.unread_notifications_count} unread notification{data.unread_notifications_count > 1 ? 's' : ''}
                </h3>
                <p className="text-[11px] text-blue-700">Check latest print progress updates and shop messages.</p>
              </div>
            </div>
            <Link
              to="/customer/notifications"
              className="px-3.5 py-1.5 rounded-xl bg-white text-blue-700 hover:bg-blue-100 border border-blue-200 text-xs font-extrabold whitespace-nowrap transition"
            >
              View All →
            </Link>
          </div>
        )}

        {/* Recent Orders Section */}
        <section className="bg-white p-5 sm:p-6 rounded-3xl border border-slate-200/90 shadow-xs">
          <div className="flex items-center justify-between mb-4 pb-3 border-b border-slate-100">
            <div>
              <h2 className="text-base font-extrabold text-slate-900">Recent Print Orders</h2>
              <p className="text-xs text-slate-500">Latest documents submitted across shops</p>
            </div>
            <Link
              to="/customer/orders"
              className="text-xs font-bold text-blue-600 hover:text-blue-700 flex items-center gap-1"
            >
              <span>View All Orders</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          {loading ? (
            <div className="p-8 text-center text-slate-400">
              <div className="w-7 h-7 border-3 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto mb-2"></div>
              <p className="text-xs">Loading orders…</p>
            </div>
          ) : !data?.recent_orders?.length ? (
            <div className="p-10 text-center text-slate-500">
              <Printer className="w-10 h-10 text-slate-300 mx-auto mb-2" />
              <h3 className="text-sm font-bold text-slate-800">No print orders yet</h3>
              <p className="text-xs text-slate-400 mt-1 mb-4">Start your first automated print order at any shop.</p>
              <button
                onClick={() => navigate('/shop/smart-printing')}
                className="px-4 py-2 bg-blue-600 text-white rounded-xl text-xs font-bold shadow-xs hover:bg-blue-700 transition"
              >
                Upload &amp; Print Document
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {data.recent_orders.map((order) => {
                const isReady = order.status === 'ready' || order.status === 'completed';
                const isPrinting = order.status === 'printing';
                const isCashDue = order.payment?.status === 'pay_at_counter';

                return (
                  <div
                    key={order.id}
                    className="p-4 rounded-2xl border border-slate-200/80 hover:border-blue-300 hover:shadow-xs transition bg-slate-50/40 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="flex items-start gap-3.5 min-w-0">
                      <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                        isReady ? 'bg-emerald-100 text-emerald-700' : isPrinting ? 'bg-blue-100 text-blue-700 animate-pulse' : 'bg-slate-200 text-slate-600'
                      }`}>
                        {isReady ? <CheckCircle2 className="w-5 h-5" /> : <Printer className="w-5 h-5" />}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono text-xs font-black text-slate-900">
                            #{order.order_number || order.id}
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-slate-200 text-slate-700 text-[10px] font-bold flex items-center gap-1">
                            <MapPin className="w-3 h-3 text-slate-400" />
                            {order.shop_name}
                          </span>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                            isReady ? 'bg-emerald-100 text-emerald-800' : isPrinting ? 'bg-blue-100 text-blue-800' : 'bg-amber-100 text-amber-800'
                          }`}>
                            {order.status === 'queued' ? 'In Queue' : order.status}
                          </span>
                        </div>

                        <h3 className="text-xs font-bold text-slate-900 mt-1 truncate max-w-sm">
                          {order.files?.[0]?.original_name || 'Document Printing'}
                        </h3>

                        <div className="text-[11px] text-slate-500 font-mono mt-0.5 flex items-center gap-2">
                          <span>{new Date(order.created_at).toLocaleDateString([], { day: 'numeric', month: 'short' })}</span>
                          <span>•</span>
                          <span>{order.print_config?.color_mode?.toUpperCase()} · {order.print_config?.sides} · {order.print_config?.copies} c</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-3 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100">
                      <div className="text-left sm:text-right">
                        <div className="text-base font-black text-slate-900">
                          ₹{order.pricing_breakdown?.total_amount || 0}
                        </div>
                        <span className={`text-[10px] font-bold uppercase ${
                          order.payment?.status === 'paid' ? 'text-emerald-600' : 'text-orange-600'
                        }`}>
                          {isCashDue ? 'Pay at Counter' : order.payment?.status || 'Pending'}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setSelectedOrder(order)}
                          className="px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-bold transition flex items-center gap-1"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">Details</span>
                        </button>

                        <Link
                          to={`/shop/${order.shop_slug || 'smart-printing'}/track/${order.id}${(() => {
                            try {
                              const t = sessionStorage.getItem(`printnest_track_${order.id}`) || localStorage.getItem(`printnest_track_${order.id}`) || '';
                              return t ? `?token=${encodeURIComponent(t)}` : '';
                            } catch { return ''; }
                          })()}`}
                          className="px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold shadow-xs transition flex items-center gap-1"
                        >
                          <span>Track</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </Link>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Recent Transactions Strip */}
        <section className="bg-white p-5 sm:p-6 rounded-3xl border border-slate-200/90 shadow-xs">
          <div className="flex items-center justify-between mb-4 pb-3 border-b border-slate-100">
            <div>
              <h2 className="text-base font-extrabold text-slate-900">Payment &amp; Transaction History</h2>
              <p className="text-xs text-slate-500">Real transaction records verified by the shop counter</p>
            </div>
            <Link
              to="/customer/transactions"
              className="text-xs font-bold text-blue-600 hover:text-blue-700 flex items-center gap-1"
            >
              <span>View All Transactions</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          {!data?.recent_transactions?.length ? (
            <p className="text-xs text-slate-400 py-4 text-center">No payment transactions recorded yet.</p>
          ) : (
            <div className="space-y-2.5">
              {data.recent_transactions.map((txn) => (
                <div
                  key={txn.transaction_id}
                  className="p-3 rounded-xl bg-slate-50 border border-slate-200/70 flex items-center justify-between text-xs"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-700 font-bold flex items-center justify-center">
                      <Receipt className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="font-bold text-slate-900 font-mono">{txn.transaction_id}</div>
                      <div className="text-[11px] text-slate-400">
                        {txn.shop_name} · {new Date(txn.date).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="text-right">
                      <div className="font-black text-slate-900">₹{txn.amount}</div>
                      <span className={`text-[10px] font-bold uppercase ${
                        txn.payment_status === 'paid' ? 'text-emerald-600' : 'text-orange-600'
                      }`}>
                        {txn.payment_status === 'paid' ? 'Paid Online' : 'Pay at Counter'}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => setReceiptOrderId(txn.order_id)}
                      className="px-2.5 py-1 text-xs font-bold rounded-lg border border-slate-300 hover:bg-white text-slate-700 transition"
                      title="View Receipt"
                    >
                      Receipt
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Order Detail Modal */}
      {selectedOrder && (
        <CustomerOrderDetailModal
          order={selectedOrder}
          onClose={() => setSelectedOrder(null)}
          onViewReceipt={(id) => {
            setSelectedOrder(null);
            setReceiptOrderId(id);
          }}
        />
      )}

      {/* Receipt Modal */}
      {receiptOrderId && (
        <CustomerReceiptView
          orderId={receiptOrderId}
          onClose={() => setReceiptOrderId(null)}
        />
      )}
    </CustomerLayout>
  );
}
