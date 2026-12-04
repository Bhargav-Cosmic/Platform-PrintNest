import React, { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import CustomerNavbar from '../../components/CustomerNavbar';
import CustomerAuthModal from '../../components/CustomerAuthModal';
import { 
  BarChart3, FileText, Printer, IndianRupee, Download, 
  Calendar, CheckCircle2, ChevronRight, Layers, ArrowLeft
} from 'lucide-react';

export default function CustomerReportsPage() {
  const { shopSlug } = useParams();
  const [shop, setShop] = useState(null);
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [selectedReceipt, setSelectedReceipt] = useState(null);

  const customer = (() => {
    try { return JSON.parse(localStorage.getItem('printonlineqr_customer')); } catch { return null; }
  })();

  const fetchReports = async (phoneOrEmail) => {
    const query = (phoneOrEmail || customer?.phone || customer?.email || '').trim();
    if (!query) {
      setReport(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await fetch(`/api/customer/reports?phone=${encodeURIComponent(query)}`);
      const data = await res.json();
      if (data.success) {
        setReport(data.data);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetch(`/api/shops/${shopSlug || 'smart-printing'}`)
      .then(r => r.json())
      .then(d => d.success && setShop(d.data));

    fetchReports();
  }, [shopSlug]);

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col text-slate-800 pb-20 md:pb-0">
      <CustomerNavbar shop={shop} onOpenAuth={() => setAuthModalOpen(true)} />

      <main className="max-w-4xl w-full mx-auto px-4 py-8 flex-1">
        <div className="mb-6">
          <div className="flex items-center gap-2">
            <span className="brand-badge text-[11px]">Payments & receipts</span>
            <span className="text-xs text-slate-400 font-mono">#{shop?.name}</span>
          </div>
          <h1 className="text-2xl font-black text-slate-900 tracking-tight mt-1">Payment history & receipts</h1>
          <p className="text-xs text-slate-500">Review order totals and download receipts for payments handled by the shop.</p>
        </div>

        {!customer && !report && !loading && (
          <div className="brand-card p-6 mb-6 flex flex-wrap items-center justify-between gap-4 bg-blue-50/60 border-blue-200">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Sign in to view your payment history</h2>
              <p className="text-xs text-slate-600 mt-0.5">Your receipts and counter-due balances are private to your account.</p>
            </div>
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="brand-btn text-xs px-4 py-2"
            >
              Sign In / Register
            </button>
          </div>
        )}

        {/* Analytics Metric Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-8">
          <div className="brand-card p-5 bg-gradient-to-br from-white to-blue-50/40">
            <div className="flex items-center justify-between text-slate-500 text-xs mb-1">
              <span className="font-bold">Total Print Spending</span>
              <IndianRupee className="w-4 h-4 text-blue-600" />
            </div>
            <div className="text-3xl font-black text-slate-900 font-mono">₹{report?.total_spent || 0}</div>
            <p className="text-[11px] text-slate-500 mt-1">Payments marked received by the shop</p>
          </div>

          <div className="brand-card p-5">
            <div className="flex items-center justify-between text-slate-500 text-xs mb-1">
              <span className="font-bold">Total Pages Printed</span>
              <Layers className="w-4 h-4 text-emerald-600" />
            </div>
            <div className="text-3xl font-black text-slate-900 font-mono">{report?.total_pages || 0}</div>
            <p className="text-[11px] text-slate-500 mt-1">Physical sheet impressions</p>
          </div>

          <div className="brand-card p-5">
            <div className="flex items-center justify-between text-slate-500 text-xs mb-1">
              <span className="font-bold">Total Orders</span>
              <FileText className="w-4 h-4 text-purple-600" />
            </div>
            <div className="text-3xl font-black text-slate-900 font-mono">{report?.total_orders || 0}</div>
            <p className="text-[11px] text-slate-500 mt-1">{report?.paid_orders_count || 0} paid orders</p>
          </div>

          <div className="brand-card p-5">
            <div className="flex items-center justify-between text-slate-500 text-xs mb-1">
              <span className="font-bold">Pay at Counter Due</span>
              <IndianRupee className="w-4 h-4 text-amber-600" />
            </div>
            <div className="text-3xl font-black text-amber-700 font-mono">₹{report?.counter_due || 0}</div>
            <p className="text-[11px] text-slate-500 mt-1">{report?.counter_due_count || 0} orders awaiting collection payment</p>
          </div>
        </div>

        {/* Digital Receipts Table */}
        <div className="brand-card p-4 sm:p-6 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-900">Recent orders & receipts</h3>
              <p className="text-xs text-slate-500">Select an order to view or print its receipt summary.</p>
            </div>
            <button
              onClick={() => window.print()}
              className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl flex items-center gap-1.5 transition shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Print Statement
            </button>
          </div>

          <div className="divide-y divide-slate-100">
            {(report?.recent_orders || []).map((order) => (
              <div 
                key={order.id} 
                onClick={() => setSelectedReceipt(order)}
                className="py-3.5 flex items-center justify-between gap-2 cursor-pointer hover:bg-slate-50/80 px-2 rounded-xl transition"
              >
                <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
                  <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center font-bold text-xs shrink-0">
                    <FileText className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono font-bold text-xs text-slate-900">#{order.id}</span>
                      <span className="text-[11px] text-slate-400">
                        {new Date(order.created_at).toLocaleDateString()}
                      </span>
                    </div>
                    <div className="text-xs text-slate-600 truncate">
                      {order.files?.[0]?.original_name || 'Document'}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 sm:gap-4 shrink-0">
                  <div className="text-right">
                    <div className="text-xs font-bold text-slate-900">₹{order.pricing_breakdown?.total_amount}</div>
                    <div className={`text-[10px] font-bold uppercase ${
                      order.payment?.status === 'paid' ? 'text-emerald-600' : 'text-amber-700'
                    }`}>
                      {order.payment?.status === 'paid' ? 'PAID' : order.payment?.status === 'pay_at_counter' ? 'COUNTER DUE' : order.payment?.status || 'PENDING'}
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-slate-400" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </main>

      {/* Printable Receipt Modal */}
      {selectedReceipt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 sm:p-8 shadow-modal border border-slate-200 relative">
            <button
              onClick={() => setSelectedReceipt(null)}
              className="absolute top-5 right-5 text-slate-400 hover:text-slate-700"
            >
              ✕
            </button>

            <div className="text-center pb-4 border-b border-slate-100">
              <div className="text-lg font-black text-slate-900 tracking-tight">
                Print<span className="text-blue-600">Nest</span> Receipt
              </div>
              <p className="text-xs text-slate-500 mt-0.5">{shop?.name || 'Counter Print Shop'}</p>
              <div className={`mt-2 inline-block px-3 py-1 rounded-full font-mono text-[11px] font-bold ${
                selectedReceipt.payment?.status === 'paid' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'
              }`}>
                Order #{selectedReceipt.id} • {selectedReceipt.payment?.status === 'paid' ? 'Payment received' : 'Pay at counter'}
              </div>
            </div>

            <div className="py-4 space-y-2 text-xs font-mono text-slate-600">
              <div className="flex justify-between">
                <span>Date:</span>
                <span className="text-slate-900">{new Date(selectedReceipt.created_at).toLocaleString()}</span>
              </div>
              <div className="flex justify-between">
                <span>Customer:</span>
                <span className="text-slate-900">{selectedReceipt.customer_name}</span>
              </div>
              <div className="flex justify-between">
                <span>Document:</span>
                <span className="text-slate-900 truncate max-w-[180px]">{selectedReceipt.files?.[0]?.original_name || 'Document'}</span>
              </div>
              <div className="flex justify-between">
                <span>Mode:</span>
                <span className="text-slate-900">
                  {selectedReceipt.print_config?.color_mode?.toUpperCase()} • {selectedReceipt.print_config?.sides?.toUpperCase()}
                </span>
              </div>
              <div className="pt-2 border-t border-slate-100 flex justify-between text-sm font-bold text-slate-900">
                <span>Total Amount:</span>
                <span className="text-blue-600">₹{selectedReceipt.pricing_breakdown?.total_amount}</span>
              </div>
            </div>

            <button
              onClick={() => window.print()}
              className="w-full py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-xl shadow-brand transition mt-2"
            >
              {selectedReceipt.payment?.status === 'paid' ? 'Print Receipt' : 'Print Order Summary'}
            </button>
          </div>
        </div>
      )}

      <CustomerAuthModal
        isOpen={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={() => fetchReports()}
      />
    </div>
  );
}
