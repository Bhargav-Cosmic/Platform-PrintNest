import React, { useState, useEffect, useCallback } from 'react';
import { useParams, Link } from 'react-router-dom';
import CustomerNavbar from '../../components/CustomerNavbar';
import CustomerAuthModal from '../../components/CustomerAuthModal';
import {
  FileText, Printer, CheckCircle2, Clock, AlertCircle,
  RefreshCw, ChevronRight
} from 'lucide-react';

export default function CustomerOrdersPage() {
  const { shopSlug } = useParams();
  const currentSlug = shopSlug || 'smart-printing';

  const [shop, setShop] = useState(null);
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [phoneSearch, setPhoneSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');


  const customer = (() => {
    try { return JSON.parse(localStorage.getItem('printonlineqr_customer')); } catch { return null; }
  })();

  const fetchOrders = useCallback(async (phoneOrEmail) => {
    const query = phoneOrEmail || customer?.phone || customer?.email || phoneSearch;
    if (!query) {
      return;
    }
    try {
      const token = localStorage.getItem('printonlineqr_customer_token');
      if (!token) {
        setOrders([]);
        return;
      }
      const headers = { Authorization: `Bearer ${token}` };
      let res = await fetch(`/api/orders/customer/${encodeURIComponent(query)}`, { headers });
      let data = await res.json();

      if (!data.success || !data.data || data.data.length === 0) {
        const fallbackRes = await fetch(`/api/customer/orders?search=${encodeURIComponent(query)}`, { headers });
        const fallbackData = await fallbackRes.json();
        if (fallbackData.success && fallbackData.data?.length > 0) {
          data = fallbackData;
        }
      }

      if (data.success) {
        setOrders(data.data || []);
      }
    } catch (e) {
      console.error('Failed to load customer orders:', e);
    }
  }, [customer?.phone, customer?.email, phoneSearch]);

  const refreshAll = useCallback(async (phoneOverride) => {
    setLoading(true);
    await fetchOrders(phoneOverride);
    setLoading(false);
  }, [fetchOrders]);

  useEffect(() => {
    fetch(`/api/shops/${encodeURIComponent(currentSlug)}`)
      .then(r => r.json())
      .then(d => d.success && setShop(d.data))
      .catch(() => {});

    void refreshAll();
  }, [currentSlug]);

  const filteredOrders = statusFilter === 'all'
    ? orders
    : orders.filter(o => o.status === statusFilter);

  return (
    <div className="customer-page pn-canvas min-h-screen flex flex-col text-slate-800 pb-24 md:pb-10 overflow-x-hidden">
      <CustomerNavbar shop={shop} onOpenAuth={() => setAuthModalOpen(true)} />

      <main className="max-w-4xl w-full mx-auto px-4 py-6 sm:py-8 flex-1 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="brand-badge text-[11px]">Customer Activity</span>
              <span className="text-xs text-slate-400 font-mono">#{shop?.name || currentSlug}</span>
            </div>
            <h1 className="text-2xl font-black text-slate-900 tracking-tight mt-1">
              My Print & Shop Orders
            </h1>
            <p className="text-xs text-slate-500">Track and view history of all print jobs and shop product orders.</p>
          </div>

          <button
            type="button"
            onClick={() => void refreshAll()}
            className="self-start sm:self-auto px-3 py-2 bg-white border border-slate-200 text-slate-700 rounded-xl hover:bg-slate-50 transition inline-flex items-center gap-1.5 text-xs font-bold"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

        <section className="space-y-4">
            {/* If customer not logged in, offer phone lookup */}
            {!customer && (
              <div className="brand-card p-5 bg-blue-50/50 border-blue-200">
                <h3 className="text-xs font-bold text-blue-900 mb-1">Find orders by mobile phone</h3>
                <p className="text-xs text-blue-700 mb-3">
                  Log in to save orders automatically, or enter the phone number you used when paying.
                </p>
                <form
                  onSubmit={(e) => { e.preventDefault(); void refreshAll(phoneSearch); }}
                  className="w-full flex items-center gap-2 max-w-sm"
                >
                  <input
                    type="tel"
                    placeholder="Enter 10-digit mobile number"
                    value={phoneSearch}
                    onChange={(e) => setPhoneSearch(e.target.value)}
                    className="flex-1 min-w-0 px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-medium focus:outline-none focus:border-blue-600"
                  />
                  <button
                    type="submit"
                    className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-xl shadow-brand transition shrink-0"
                  >
                    Search
                  </button>
                </form>
              </div>
            )}

            {/* Filter Tabs */}
            {orders.length > 0 && (
              <div className="flex gap-1.5 p-1 bg-white border border-slate-200 rounded-xl max-w-md overflow-x-auto">
                {['all', 'queued', 'printing', 'ready', 'completed'].map((tab) => (
                  <button
                    key={tab}
                    onClick={() => setStatusFilter(tab)}
                    className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-bold uppercase transition ${
                      statusFilter === tab
                        ? 'bg-blue-600 text-white shadow-sm'
                        : 'text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {tab}
                  </button>
                ))}
              </div>
            )}

            {/* Orders List */}
            {loading ? (
              <div className="brand-card p-12 text-center text-slate-400">
                <div className="w-8 h-8 border-3 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto mb-2"></div>
                <p className="text-xs font-medium">Fetching orders...</p>
              </div>
            ) : filteredOrders.length === 0 ? (
              <div className="brand-card p-12 text-center">
                <FileText className="w-12 h-12 text-slate-300 mx-auto mb-3" />
                <h3 className="text-base font-bold text-slate-800">No print orders found</h3>
                <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto mb-5">
                  {customer ? "You haven't placed any orders with this account yet." : "Log in or enter your mobile phone number above to see your print jobs."}
                </p>
                <Link
                  to={`/shop/${currentSlug}`}
                  className="btn-primary text-xs"
                >
                  Upload &amp; Print Document
                </Link>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredOrders.map((order) => {
                  const isReady = order.status === 'ready' || order.status === 'completed';
                  const isCancelled = order.status === 'cancelled';
                  const isPrinting = order.status === 'printing';
                  const orderProducts = Array.isArray(order.products) && order.products.length > 0
                    ? order.products
                    : (Array.isArray(order.pricing_breakdown?.products) ? order.pricing_breakdown.products : []);
                  const displayOrderRef = order.order_number || order.id;
                  return (
                    <div key={order.id} className="brand-card p-5 hover:border-blue-300 transition flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="flex items-start gap-3.5">
                        <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                          isCancelled
                            ? 'bg-rose-50 text-rose-600'
                            : isReady
                            ? 'bg-emerald-50 text-emerald-600'
                            : isPrinting
                            ? 'bg-blue-50 text-blue-600 animate-pulse'
                            : 'bg-slate-100 text-slate-500'
                        }`}>
                          {isCancelled ? <AlertCircle className="w-5 h-5" /> : isReady ? <CheckCircle2 className="w-5 h-5" /> : <Printer className="w-5 h-5" />}
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-xs text-slate-900">#{displayOrderRef}</span>
                            <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                              isCancelled
                                ? 'bg-rose-100 text-rose-800'
                                : isReady
                                ? 'bg-emerald-100 text-emerald-800'
                                : isPrinting
                                ? 'bg-blue-100 text-blue-800'
                                : 'bg-amber-100 text-amber-800'
                            }`}>
                              {order.status}
                            </span>
                          </div>
                          <h4 className="text-sm font-bold text-slate-800 mt-0.5 truncate max-w-xs sm:max-w-md">
                            {order.files?.[0]?.original_name || orderProducts[0]?.name || order.service_item?.name || 'Order'}
                          </h4>
                          <p className="text-xs text-slate-500 mt-0.5 font-mono">
                            {order.files?.length > 0 && order.print_config
                              ? `${order.print_config.color_mode?.toUpperCase()} • ${order.print_config.sides?.toUpperCase()} • ${order.print_config.copies} Copy`
                              : orderProducts.length > 0
                              ? `${orderProducts.reduce((s, p) => s + (Number(p.quantity) || 1), 0)} Stationery Item(s)`
                              : 'Shop Order'}
                            {' '}• {new Date(order.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-3 pt-3 sm:pt-0 border-t sm:border-t-0 border-slate-100">
                        <div className="text-left sm:text-right">
                          <div className="text-[10px] text-slate-400 uppercase font-mono">
                            {order.payment?.status === 'paid' ? 'Total Paid' : 'Amount Due'}
                          </div>
                          <div className="text-base font-black text-slate-900">₹{order.pricing_breakdown?.total_amount}</div>
                          <span className={`text-[10px] font-mono uppercase font-bold block ${
                            order.payment?.status === 'paid' ? 'text-emerald-600' : 'text-amber-600'
                          }`}>
                            {order.payment?.status === 'pay_at_counter' ? 'Counter Cash' : order.payment?.status || 'Pending'}
                          </span>
                        </div>

                        <Link
                          to={`/shop/${currentSlug}/track/${encodeURIComponent(displayOrderRef)}${(() => {
                            try {
                              const t = sessionStorage.getItem(`printnest_track_${order.id}`)
                                || localStorage.getItem(`printnest_track_${order.id}`)
                                || sessionStorage.getItem(`printnest_track_${displayOrderRef}`)
                                || localStorage.getItem(`printnest_track_${displayOrderRef}`)
                                || '';
                              return t ? `?token=${encodeURIComponent(t)}` : '';
                            } catch { return ''; }
                          })()}`}
                          className="px-3.5 py-2 bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-bold rounded-xl flex items-center gap-1 transition"
                        >
                          Track <ChevronRight className="w-3.5 h-3.5" />
                        </Link>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
      </main>

      <CustomerAuthModal
        isOpen={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={() => void refreshAll()}
      />
    </div>
  );
}
