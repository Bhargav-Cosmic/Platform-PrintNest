import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useCustomerAuth } from '../../../context/CustomerAuthContext';
import CustomerLayout from '../../../components/CustomerLayout';
import CustomerOrderDetailModal from './CustomerOrderDetailModal';
import CustomerReceiptView from './CustomerReceiptView';
import { 
  FileText, Printer, CheckCircle2, Clock, Search, 
  ArrowRight, Eye, Receipt, MapPin, Filter, RefreshCw
} from 'lucide-react';

export default function CustomerOrdersListPage() {
  const { customer, token } = useCustomerAuth();
  const navigate = useNavigate();
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [paymentFilter, setPaymentFilter] = useState('all');
  const [timeframeFilter, setTimeframeFilter] = useState('all');

  // Modals
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [receiptOrderId, setReceiptOrderId] = useState(null);

  const fetchOrders = async (isManual = false) => {
    if (isManual) setRefreshing(true);
    try {
      const params = new URLSearchParams();
      if (searchQuery) params.append('search', searchQuery);
      if (statusFilter !== 'all') params.append('status', statusFilter);
      if (paymentFilter !== 'all') params.append('payment_status', paymentFilter);
      if (timeframeFilter !== 'all') params.append('timeframe', timeframeFilter);

      const res = await fetch(`/api/customer/orders?${params.toString()}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {}
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.message || 'Could not load orders.');
      }
      setOrders(json.data || []);
      setError('');
    } catch (err) {
      console.error(err);
      setError(err.message || 'Failed to fetch orders.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchOrders();
  }, [token, statusFilter, paymentFilter, timeframeFilter]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    fetchOrders();
  };

  return (
    <CustomerLayout>
      <div className="space-y-6">
        {/* Header Title */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-6 rounded-3xl border border-slate-200/90 shadow-xs">
          <div>
            <div className="flex items-center gap-2">
              <span className="brand-badge text-[11px]">Multi-Shop Orders</span>
              <span className="text-xs text-slate-400 font-mono">({orders.length} total)</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight mt-1">
              My Print Orders
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              History of all documents submitted for printing across connected shops.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => fetchOrders(true)}
              disabled={refreshing}
              className="p-2.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 transition"
              title="Refresh Orders"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-blue-600' : ''}`} />
            </button>
            <button
              onClick={() => navigate('/shop/smart-printing')}
              className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-xs shadow-xs transition"
            >
              + New Print
            </button>
          </div>
        </div>

        {/* Search & Filters Card */}
        <div className="p-4 sm:p-5 rounded-3xl bg-white border border-slate-200/90 shadow-xs space-y-3">
          {/* Search bar */}
          <form onSubmit={handleSearchSubmit} className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by order ID, order #, or document filename..."
              className="w-full pl-10 pr-20 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 placeholder-slate-400 focus:bg-white focus:outline-none focus:border-blue-500 font-medium"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => { setSearchQuery(''); }}
                className="absolute right-14 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400 hover:text-slate-600"
              >
                Clear
              </button>
            )}
            <button
              type="submit"
              className="absolute right-2 top-1/2 -translate-y-1/2 px-3 py-1 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-lg transition"
            >
              Search
            </button>
          </form>

          {/* Filter Pills */}
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 text-xs">
            <span className="text-[11px] font-black uppercase text-slate-400 tracking-wider mr-1 flex items-center gap-1">
              <Filter className="w-3 h-3" /> Status:
            </span>

            {['all', 'active', 'queued', 'printing', 'ready', 'completed'].map((tab) => (
              <button
                key={tab}
                onClick={() => setStatusFilter(tab)}
                className={`px-3 py-1 rounded-xl font-bold uppercase text-[11px] transition ${
                  statusFilter === tab
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {tab === 'active' ? 'Active In-Progress' : tab}
              </button>
            ))}

            <div className="h-4 w-px bg-slate-200 mx-1 hidden sm:block" />

            <span className="text-[11px] font-black uppercase text-slate-400 tracking-wider mr-1">
              Payment:
            </span>

            {['all', 'paid', 'pay_at_counter'].map((tab) => (
              <button
                key={tab}
                onClick={() => setPaymentFilter(tab)}
                className={`px-3 py-1 rounded-xl font-bold uppercase text-[11px] transition ${
                  paymentFilter === tab
                    ? 'bg-orange-600 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {tab === 'pay_at_counter' ? 'Counter Cash' : tab === 'paid' ? 'Paid' : 'All'}
              </button>
            ))}
          </div>
        </div>

        {/* Orders List */}
        {loading ? (
          <div className="p-16 text-center bg-white rounded-3xl border border-slate-200 text-slate-400">
            <div className="w-8 h-8 border-3 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto mb-2"></div>
            <p className="text-xs font-bold">Loading your print orders…</p>
          </div>
        ) : error ? (
          <div className="p-8 text-center bg-white rounded-3xl border border-red-200 text-red-600 text-xs font-bold">
            {error}
          </div>
        ) : orders.length === 0 ? (
          <div className="p-16 text-center bg-white rounded-3xl border border-slate-200">
            <FileText className="w-12 h-12 text-slate-300 mx-auto mb-3" />
            <h3 className="text-base font-bold text-slate-800">No print orders match your filters</h3>
            <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto mb-5">
              {searchQuery ? `No orders found matching "${searchQuery}".` : 'You have not submitted any orders in this category.'}
            </p>
            <button
              onClick={() => { setSearchQuery(''); setStatusFilter('all'); setPaymentFilter('all'); }}
              className="px-4 py-2 border border-slate-300 rounded-xl text-xs font-bold text-slate-700 hover:bg-slate-50 mr-2"
            >
              Reset Filters
            </button>
            <button
              onClick={() => navigate('/shop/smart-printing')}
              className="px-4 py-2 bg-blue-600 text-white rounded-xl text-xs font-bold hover:bg-blue-700"
            >
              Upload Document
            </button>
          </div>
        ) : (
          <div className="space-y-3.5">
            {orders.map((order) => {
              const isReady = order.status === 'ready' || order.status === 'completed';
              const isPrinting = order.status === 'printing';
              const isPaid = order.payment?.status === 'paid';
              const isCashDue = order.payment?.status === 'pay_at_counter';

              return (
                <div
                  key={order.id}
                  className="p-5 rounded-3xl bg-white border border-slate-200/90 hover:border-blue-300 hover:shadow-xs transition space-y-4"
                >
                  {/* Top Row: Order ID, Shop Badge, Status Badge */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                    <div className="flex items-center gap-2">
                      <span className="px-2.5 py-1 rounded-xl bg-slate-900 text-white font-mono text-xs font-black tracking-wider">
                        #{order.order_number || order.id}
                      </span>

                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 text-xs font-bold">
                        <MapPin className="w-3.5 h-3.5 text-blue-600" />
                        <span>{order.shop_name}</span>
                        {order.shop_city ? <span className="text-slate-400">({order.shop_city})</span> : ''}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      {/* Payment Badge */}
                      <span className={`px-2.5 py-1 rounded-full text-xs font-bold ${
                        isPaid ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-orange-50 text-orange-800 border border-orange-200'
                      }`}>
                        {isPaid ? '✓ Paid Online' : isCashDue ? '💵 Cash Due at Desk' : 'Pending'}
                      </span>

                      {/* Printing Status Badge */}
                      <span className={`px-2.5 py-1 rounded-full text-xs font-extrabold uppercase ${
                        order.status === 'ready' || order.status === 'completed'
                          ? 'bg-blue-100 text-blue-800 border border-blue-200'
                          : isPrinting
                          ? 'bg-blue-600 text-white animate-pulse'
                          : 'bg-amber-100 text-amber-900 border border-amber-200'
                      }`}>
                        {order.status === 'queued' ? 'In Queue' : order.status}
                      </span>
                    </div>
                  </div>

                  {/* Middle Row: Document details & print specifications */}
                  <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-3 min-w-[200px]">
                      <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                        isReady ? 'bg-emerald-50 text-emerald-600' : 'bg-blue-50 text-blue-600'
                      }`}>
                        <FileText className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="font-extrabold text-slate-900 truncate max-w-sm" title={order.files?.[0]?.original_name}>
                          {order.files?.[0]?.original_name || 'Document'}
                          {order.files?.length > 1 && (
                            <span className="ml-1.5 px-1.5 py-0.5 rounded-md bg-blue-100 text-blue-700 text-[10px] font-bold">
                              +{order.files.length - 1} more
                            </span>
                          )}
                        </h3>
                        <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                          {order.pricing_breakdown?.pages || 1} pages × {order.print_config?.copies || 1} copies · {new Date(order.created_at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
                        </div>
                      </div>
                    </div>

                    {/* Specification pills */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={`px-2 py-0.5 rounded-lg text-[10px] font-bold ${
                        order.print_config?.color_mode === 'color' ? 'bg-purple-50 text-purple-700 border border-purple-200' : 'bg-slate-100 text-slate-700'
                      }`}>
                        {order.print_config?.color_mode === 'color' ? '🌈 Color' : '⚫ B&W'}
                      </span>
                      <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-slate-100 text-slate-700">
                        {order.print_config?.sides === 'double' ? 'Duplex' : 'Single'}
                      </span>
                      <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-slate-100 text-slate-700 uppercase">
                        {order.print_config?.paper_size || 'A4'}
                      </span>
                    </div>
                  </div>

                  {/* Bottom Row: Price & Actions */}
                  <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-lg font-black text-slate-900 font-mono">
                        ₹{order.pricing_breakdown?.total_amount || 0}
                      </span>
                      <span className="text-[11px] text-slate-400">Total Bill</span>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedOrder(order)}
                        className="px-3.5 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold transition flex items-center gap-1.5"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Details</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setReceiptOrderId(order.id)}
                        className="px-3.5 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold transition flex items-center gap-1.5"
                      >
                        <Receipt className="w-3.5 h-3.5" />
                        <span>Receipt</span>
                      </button>

                      <Link
                        to={`/shop/${order.shop_slug || 'smart-printing'}/track/${order.id}${(() => {
                          try {
                            const t = sessionStorage.getItem(`printnest_track_${order.id}`) || localStorage.getItem(`printnest_track_${order.id}`) || '';
                            return t ? `?token=${encodeURIComponent(t)}` : '';
                          } catch { return ''; }
                        })()}`}
                        className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold shadow-xs transition flex items-center gap-1.5"
                      >
                        <span>Live Track</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Detail Modal */}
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
