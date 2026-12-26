import React, { useState, useEffect } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { CheckCircle2, Clock, Copy, Check, ArrowRight, Home } from 'lucide-react';
import CustomerNavbar from '../../components/CustomerNavbar';
import CustomerAuthModal from '../../components/CustomerAuthModal';
import CustomerOrderSteps from '../../components/CustomerOrderSteps';
import { formatCurrency } from '../../utils/order';

export default function PaymentSuccessPage() {
  const { shopSlug } = useParams();
  const location = useLocation();
  const navigate = useNavigate();

  const [shop, setShop] = useState(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [copiedId, setCopiedId] = useState(false);

  useEffect(() => {
    fetch(`/api/shops/${shopSlug || 'smart-printing'}`)
      .then(async (res) => {
        const ct = res.headers.get('content-type') || '';
        return res.ok && ct.includes('application/json') ? res.json() : null;
      })
      .then(data => {
        if (data?.success) setShop(data.data);
      })
      .catch(console.error);
  }, [shopSlug]);

  const savedSummary = (() => {
    try {
      const raw = sessionStorage.getItem('printnest_last_order_summary');
      return raw ? JSON.parse(raw) : null;
    } catch { return null; }
  })();

  const orderData = location.state || savedSummary || {};
  const isCash = Boolean(orderData?.cashPending);
  const total = orderData?.total || 0;
  const totalPages = orderData?.totalPages || 0;
  const jobId = orderData?.jobId || '';
  const displayOrderNumber = orderData?.orderNumber || jobId || 'PENDING';
  const trackOrderRef = orderData?.orderNumber || jobId;
  const trackingToken = orderData?.trackingToken || (() => {
    try {
      return sessionStorage.getItem(`printnest_track_${jobId}`)
        || localStorage.getItem(`printnest_track_${jobId}`)
        || sessionStorage.getItem(`printnest_track_${displayOrderNumber}`)
        || localStorage.getItem(`printnest_track_${displayOrderNumber}`)
        || '';
    } catch { return ''; }
  })();

  const files = Array.isArray(orderData?.files) ? orderData.files : [];
  const products = Array.isArray(orderData?.products) ? orderData.products : [];
  const isProductOnly = files.length === 0 && products.length > 0;
  const couponCode = orderData?.couponCode || null;
  const couponDiscount = Number(orderData?.couponDiscount || 0);

  useEffect(() => {
    if (trackingToken && jobId) {
      try {
        sessionStorage.setItem(`printnest_track_${jobId}`, trackingToken);
        localStorage.setItem(`printnest_track_${jobId}`, trackingToken);
      } catch (_) {}
    }
    if (trackingToken && displayOrderNumber && displayOrderNumber !== jobId) {
      try {
        sessionStorage.setItem(`printnest_track_${displayOrderNumber}`, trackingToken);
        localStorage.setItem(`printnest_track_${displayOrderNumber}`, trackingToken);
      } catch (_) {}
    }
    if (!isProductOnly && trackOrderRef) {
      const timer = setTimeout(() => {
        navigate(`/shop/${shopSlug || 'smart-printing'}/track/${encodeURIComponent(trackOrderRef)}${trackingToken ? `?token=${encodeURIComponent(trackingToken)}` : ''}`, {
          replace: true,
          state: { trackingToken }
        });
      }, 1200);
      return () => clearTimeout(timer);
    }
  }, [trackingToken, jobId, displayOrderNumber, trackOrderRef, shopSlug, navigate, isProductOnly]);

  const handleCopyOrder = () => {
    navigator.clipboard?.writeText(displayOrderNumber);
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 2000);
  };

  return (
    <div className="customer-page pn-canvas pb-24 md:pb-12 min-h-screen">
      <CustomerNavbar shop={shop} onOpenAuth={() => setAuthModalOpen(true)} />
      <CustomerAuthModal isOpen={authModalOpen} onClose={() => setAuthModalOpen(false)} />

      <main className="max-w-lg mx-auto px-4 pt-5 sm:pt-7 space-y-4">
        <CustomerOrderSteps currentStep={4} />

        <article className="pn-sheet pn-enter rounded-3xl p-6 sm:p-8 text-center overflow-hidden">
          <div className={`pn-pop w-16 h-16 rounded-2xl mx-auto flex items-center justify-center border ${
            isCash
              ? 'bg-amber-50 text-amber-600 border-amber-200'
              : 'bg-emerald-50 text-emerald-600 border-emerald-200'
          }`}>
            {isCash ? <Clock className="w-8 h-8" /> : <CheckCircle2 className="w-8 h-8" />}
          </div>

          <h1 className="text-2xl font-black text-slate-900 tracking-tight mt-4">
            {isCash
              ? 'Order queued for counter payment'
              : (isProductOnly ? 'Payment successful! Products ordered' : 'Payment & order confirmed')}
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 mt-1.5 max-w-sm mx-auto leading-relaxed">
            {isCash
              ? `Show this reference ID at ${shop?.name || 'the counter'} and pay ${formatCurrency(total)} to collect your items.`
              : (isProductOnly
                  ? `Your payment succeeded! Show order #${orderData?.orderNumber || jobId} at ${shop?.name || 'the counter'} to pick up your products.`
                  : `Your payment succeeded and files are being sent straight to ${shop?.name || 'the shop'}'s printer queue.`)}
          </p>

          <div className="mt-4 flex justify-center">
            <span className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-extrabold border ${
              isCash
                ? 'bg-amber-50 text-amber-800 border-amber-200'
                : 'bg-emerald-50 text-emerald-800 border-emerald-200'
            }`}>
              {isCash ? 'Awaiting cash collection at desk' : (isProductOnly ? 'Paid — Ready for Counter Pickup' : 'Paid — Dispatched to Print Agent')}
            </span>
          </div>

          <div className="text-3xl font-black font-mono text-slate-900 tabular-nums mt-4 mb-5">
            {formatCurrency(total)}
          </div>

          <div className="pn-ticket-divider my-4" />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 my-5 text-left">
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Order Reference</span>
                <button
                  type="button"
                  onClick={handleCopyOrder}
                  className="inline-flex items-center gap-1 text-[10px] font-bold text-blue-600 hover:underline"
                >
                  {copiedId ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                  {copiedId ? 'Copied' : 'Copy'}
                </button>
              </div>
              <strong className="block mt-1 text-sm sm:text-base font-black font-mono text-slate-900 break-all">
                #{displayOrderNumber}
              </strong>
            </div>

            {!isProductOnly && (
              <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80">
                <span className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Printable Pages</span>
                <strong className="block mt-1 text-sm sm:text-base font-black text-slate-900 tabular-nums">
                  {totalPages} {totalPages === 1 ? 'page' : 'pages'}
                </strong>
              </div>
            )}

            {isProductOnly && (
              <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80">
                <span className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Items Purchased</span>
                <strong className="block mt-1 text-sm sm:text-base font-black text-slate-900 tabular-nums">
                  {products.reduce((s, p) => s + Number(p.quantity || 1), 0)} item(s)
                </strong>
              </div>
            )}

            {files.length > 0 && (
              <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 sm:col-span-2">
                <span className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Documents ({files.length})</span>
                <strong className="block mt-1 text-xs font-bold text-slate-900 truncate">
                  {files.map((f) => f.originalName || f.name || 'Document').join(', ')}
                </strong>
              </div>
            )}
            {products.length > 0 && (
              <div className="rounded-2xl bg-slate-50 border border-slate-200/80 sm:col-span-2 overflow-hidden">
                <div className="px-3.5 py-2 bg-slate-100/80 border-b border-slate-200 flex justify-between text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                  <span>Purchased Products ({products.reduce((s, p) => s + Number(p.quantity || 1), 0)})</span>
                  <span>Subtotal</span>
                </div>
                <div className="divide-y divide-slate-200">
                  {products.map((p, idx) => (
                    <div key={p.id || idx} className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <strong className="block text-slate-900 truncate">{p.name}</strong>
                        <span className="text-[11px] text-slate-500">
                          {formatCurrency(p.price || p.unit_price || 0)} × {p.quantity || 1}
                        </span>
                      </div>
                      <span className="font-mono font-extrabold text-slate-900 shrink-0">
                        {formatCurrency(p.subtotal ?? (Number(p.price || p.unit_price || 0) * Number(p.quantity || 1)))}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {couponCode && couponDiscount > 0 && (
              <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 sm:col-span-2">
                <span className="block text-[10px] font-bold text-emerald-700 uppercase tracking-wider">Coupon Savings</span>
                <strong className="block mt-1 text-xs font-bold font-mono text-emerald-900">
                  {couponCode} applied (−{formatCurrency(couponDiscount)})
                </strong>
              </div>
            )}
          </div>

          <div className="space-y-2.5">
            {isProductOnly ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    if (trackOrderRef) {
                      navigate(`/shop/${shopSlug || 'smart-printing'}/track/${encodeURIComponent(trackOrderRef)}${trackingToken ? `?token=${encodeURIComponent(trackingToken)}` : ''}`, {
                        state: { trackingToken }
                      });
                    } else {
                      navigate(`/shop/${shopSlug || 'smart-printing'}/orders`);
                    }
                  }}
                  className="w-full py-3.5 px-6 rounded-2xl font-extrabold text-sm text-white bg-blue-600 hover:bg-blue-700 active:scale-[0.985] shadow-md shadow-blue-600/20 flex items-center justify-center gap-2 transition"
                >
                  <span>Track Pickup Order</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => navigate(`/shop/${shopSlug || 'smart-printing'}/products`)}
                  className="w-full py-3 px-6 rounded-2xl font-bold text-xs text-slate-800 bg-slate-100 hover:bg-slate-200/80 flex items-center justify-center gap-1.5 transition"
                >
                  <span>Buy More Products</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => navigate(`/shop/${shopSlug || 'smart-printing'}/track/${encodeURIComponent(trackOrderRef)}${trackingToken ? `?token=${encodeURIComponent(trackingToken)}` : ''}`, {
                  state: { trackingToken }
                })}
                className="w-full py-3.5 px-6 rounded-2xl font-extrabold text-sm text-white bg-blue-600 hover:bg-blue-700 active:scale-[0.985] shadow-md shadow-blue-600/20 flex items-center justify-center gap-2 transition"
              >
                <span>Track Live Print Status</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            )}

            <button
              type="button"
              onClick={() => navigate(`/shop/${shopSlug || 'smart-printing'}`)}
              className="w-full py-3 px-6 rounded-2xl font-bold text-xs text-slate-700 bg-slate-100 hover:bg-slate-200/80 flex items-center justify-center gap-1.5 transition"
            >
              <Home className="w-3.5 h-3.5" />
              <span>Back to Shop Home</span>
            </button>
          </div>
        </article>
      </main>
    </div>
  );
}
