import React, { useState, useEffect } from 'react';
import { useParams, useLocation, useSearchParams, Link } from 'react-router-dom';
import io from 'socket.io-client';
import confetti from 'canvas-confetti';
import CustomerNavbar from '../../components/CustomerNavbar';
import CustomerAuthModal from '../../components/CustomerAuthModal';
import CustomerOrderSteps from '../../components/CustomerOrderSteps';
import { 
  Printer, CheckCircle2, Clock, MapPin, Phone, 
  ArrowLeft, ShieldCheck, Zap, AlertCircle, FileText, Download,
  CreditCard, RefreshCw, KeyRound, Copy, Check, Lock, Unlock, Eye, EyeOff,
  ShoppingBag, XCircle
} from 'lucide-react';

export default function OrderTracker() {
  const { shopSlug, orderId } = useParams();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const [order, setOrder] = useState(null);
  const [publicStatusOnly, setPublicStatusOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [accessState, setAccessState] = useState('ok'); // 'ok' | 'auth_required' | 'not_found' | 'unavailable'
  const [retryVersion, setRetryVersion] = useState(0);
  const [shop, setShop] = useState(null);
  const [simulating, setSimulating] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [showPrivacyPin, setShowPrivacyPin] = useState(false);
  const [privacyUpdating, setPrivacyUpdating] = useState(false);

  const handleToggleFilePrivacy = async (action) => {
    if (!order?.id) return;
    setPrivacyUpdating(true);
    try {
      const effectiveToken = trackingToken
        || searchParams.get('track')
        || sessionStorage.getItem(`printnest_track_${order.id}`)
        || localStorage.getItem(`printnest_track_${order.id}`)
        || '';
      const customerToken = localStorage.getItem('printonlineqr_customer_token') || '';
      const res = await fetch(`/api/orders/${encodeURIComponent(order.id)}/privacy-grant`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(effectiveToken ? { 'x-track-token': effectiveToken } : {}),
          ...(customerToken ? { Authorization: `Bearer ${customerToken}` } : {})
        },
        body: JSON.stringify({ action, trackingToken: effectiveToken })
      });
      const json = await res.json();
      if (res.ok && json.success && json.data) {
        setOrder(prev => ({ ...prev, ...json.data }));
      }
    } catch (_) {} finally {
      setPrivacyUpdating(false);
    }
  };
  const [phoneInput, setPhoneInput] = useState('');
  const [verifyError, setVerifyError] = useState('');
  const [verifyingPhone, setVerifyingPhone] = useState(false);
  const [copiedId, setCopiedId] = useState(false);

  const initialToken = searchParams.get('token')
    || location.state?.trackingToken
    || (() => {
      try {
        return sessionStorage.getItem(`printnest_track_${orderId}`)
          || localStorage.getItem(`printnest_track_${orderId}`)
          || '';
      } catch { return ''; }
    })();

  const [trackingToken, setTrackingToken] = useState(initialToken);
  const [customerToken, setCustomerToken] = useState(() => {
    try { return localStorage.getItem('printonlineqr_customer_token') || ''; } catch { return ''; }
  });

  useEffect(() => {
    setTrackingToken(initialToken);
  }, [initialToken]);

  useEffect(() => {
    if (trackingToken && orderId) {
      try {
        sessionStorage.setItem(`printnest_track_${orderId}`, trackingToken);
        localStorage.setItem(`printnest_track_${orderId}`, trackingToken);
      } catch (_) {}
    }
  }, [trackingToken, orderId]);

  const handleSimulatePayment = async () => {
    if (!order) return;
    setSimulating(true);
    try {
      const res = await fetch(`/api/orders/${order.id}/simulate-payment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      });
      const data = await res.json();
      if (data.success && data.data) {
        setOrder(prev => ({ ...prev, ...data.data }));
      }
    } catch (err) {
      console.error('Payment simulation error:', err);
    } finally {
      setSimulating(false);
    }
  };

  const handleVerifyPhone = async (e) => {
    e.preventDefault();
    const cleaned = phoneInput.replace(/[^0-9]/g, '');
    if (cleaned.length < 10) {
      setVerifyError('Enter the full mobile number used for this order.');
      return;
    }
    setVerifyingPhone(true);
    setVerifyError('');
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}/track-access`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: cleaned, shopSlug: shopSlug || undefined })
      });
      const data = await res.json();
      if (res.ok && data.success && data.trackingToken) {
        setTrackingToken(data.trackingToken);
        setAccessState('ok');
      } else {
        setVerifyError(data.message || 'Phone number did not match this order.');
      }
    } catch (_) {
      setVerifyError('Could not verify order phone number. Please try again.');
    } finally {
      setVerifyingPhone(false);
    }
  };

  useEffect(() => {
    fetch(`/api/shops/${shopSlug || 'smart-printing'}`)
      .then(async (r) => {
        if (!r.ok) return null;
        const ct = r.headers.get('content-type') || '';
        return ct.includes('application/json') ? r.json() : null;
      })
      .then(d => d?.success && setShop(d.data))
      .catch(() => {});

    async function fetchOrder() {
      try {
        setLoading(prev => (!order ? true : prev));
        const headers = {};
        if (customerToken) headers.Authorization = `Bearer ${customerToken}`;
        if (trackingToken) headers['x-track-token'] = trackingToken;
        const params = new URLSearchParams();
        if (trackingToken) params.set('token', trackingToken);
        if (shopSlug) params.set('shopSlug', shopSlug);
        const queryStr = params.toString();
        const trackUrl = customerToken || trackingToken
          ? `/api/orders/${encodeURIComponent(orderId)}/track${queryStr ? `?${queryStr}` : ''}`
          : `/api/orders/${encodeURIComponent(orderId)}/public-status?shopSlug=${encodeURIComponent(shopSlug || '')}`;
        let res = await fetch(trackUrl, { headers, cache: 'no-store' });
        if ((res.status === 401 || res.status === 403) && (customerToken || trackingToken)) {
          res = await fetch(`/api/orders/${encodeURIComponent(orderId)}/public-status?shopSlug=${encodeURIComponent(shopSlug || '')}`, { cache: 'no-store' });
        }
        if (res.status === 404) {
          setOrder(null);
          setAccessState('not_found');
          return;
        }
        if (res.status === 401 || res.status === 403) {
          setOrder(null);
          setAccessState('auth_required');
          return;
        }
        if (!res.ok) {
          setOrder(null);
          setAccessState('unavailable');
          return;
        }
        const data = await res.json();
        if (data.success && data.data) {
          setAccessState('ok');
          setPublicStatusOnly(Boolean(data.data.public_status));
          setOrder(data.data);
          if (data.data.status === 'ready' || data.data.status === 'completed') {
            confetti({ particleCount: 70, spread: 60, origin: { y: 0.6 } });
          }
        } else {
          setOrder(null);
          setAccessState('unavailable');
        }
      } catch (err) {
        console.error(err);
        setOrder(null);
        setAccessState('unavailable');
      } finally {
        setLoading(false);
      }
    }

    fetchOrder();

    const socket = (customerToken || trackingToken)
      ? io({ auth: { customerToken: customerToken || undefined, trackingToken: trackingToken || undefined } })
      : null;
    if (socket) {
      socket.emit('customer:join_order', trackingToken ? { orderId, trackingToken } : orderId);
    }

    socket?.on('ORDER_STATUS_CHANGED', (updatedOrder) => {
      setOrder(prev => ({ ...prev, ...updatedOrder }));
      if (updatedOrder.status === 'ready' || updatedOrder.status === 'completed') {
        confetti({ particleCount: 90, spread: 70, origin: { y: 0.6 } });
      }
    });

    const pollInterval = setInterval(fetchOrder, 4000);

    return () => {
      if (pollInterval) clearInterval(pollInterval);
      socket?.disconnect();
    };
  }, [orderId, shopSlug, trackingToken, customerToken, retryVersion]);

  if (loading || (accessState === 'ok' && !order)) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-slate-600">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 border-4 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
          <p className="text-xs font-bold font-mono text-slate-800">Tracking Live Print Status...</p>
        </div>
      </div>
    );
  }

  if (!order) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col text-slate-800">
        <CustomerNavbar shop={shop} onOpenAuth={() => setAuthModalOpen(true)} />
        <CustomerAuthModal
          isOpen={authModalOpen}
          onClose={() => setAuthModalOpen(false)}
          onSuccess={() => {
            try {
              setCustomerToken(localStorage.getItem('printonlineqr_customer_token') || '');
            } catch (_) {}
          }}
        />
        <main className="flex-1 flex items-center justify-center p-4">
          <div className="pn-sheet p-6 sm:p-8 rounded-3xl max-w-sm w-full text-center space-y-4">
            {accessState === 'auth_required' ? (
              <>
                <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mx-auto">
                  <KeyRound className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900">Verify Order Access</h3>
                  <p className="text-xs text-slate-600 mt-1">
                    Sign in to your account or enter the phone number linked to <span className="font-mono font-bold text-slate-900">#{orderId}</span>.
                  </p>
                </div>

                <form onSubmit={handleVerifyPhone} className="space-y-2.5 text-left">
                  <input
                    type="tel"
                    placeholder="Phone number used for order"
                    value={phoneInput}
                    onChange={(e) => setPhoneInput(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 bg-white"
                  />
                  {verifyError && <p className="text-[11px] font-bold text-red-600">{verifyError}</p>}
                  <button
                    type="submit"
                    disabled={verifyingPhone}
                    className="w-full btn-primary text-xs py-2.5"
                  >
                    {verifyingPhone ? 'Checking...' : 'Track with Phone Number'}
                  </button>
                </form>

                <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setAuthModalOpen(true)}
                    className="text-xs font-bold text-blue-600 hover:text-blue-700"
                  >
                    Customer Sign In →
                  </button>
                  <Link to={`/shop/${shopSlug || 'smart-printing'}`} className="text-xs font-bold text-slate-600 hover:text-slate-900">
                    Back to Shop
                  </Link>
                </div>
              </>
            ) : accessState === 'unavailable' ? (
              <>
                <RefreshCw className="w-10 h-10 text-amber-500 mx-auto mb-2" />
                <h3 className="text-base font-bold text-slate-900">Tracking Temporarily Unavailable</h3>
                <p className="text-xs text-slate-600 mt-1 mb-4">Your order may still exist. Please retry in a moment.</p>
                <button type="button" onClick={() => { setLoading(true); setRetryVersion(value => value + 1); }} className="btn-primary text-xs">Retry</button>
              </>
            ) : (
              <>
                <AlertCircle className="w-10 h-10 text-red-500 mx-auto mb-2" />
                <h3 className="text-base font-bold text-slate-900">Order Not Found</h3>
                <p className="text-xs text-slate-600 mt-1 mb-4">Could not retrieve order details for #{orderId}</p>
                <Link to={`/shop/${shopSlug || 'smart-printing'}`} className="btn-primary text-xs">Back to Shop</Link>
              </>
            )}
          </div>
        </main>
      </div>
    );
  }

  const orderProducts = Array.isArray(order.products) && order.products.length > 0
    ? order.products
    : (Array.isArray(order.pricing_breakdown?.products) ? order.pricing_breakdown.products : []);
  const orderFiles = Array.isArray(order.files) ? order.files : [];
  const isProductOnlyOrder = orderFiles.length === 0 && (order.type === 'product_pickup' || orderProducts.length > 0);
  const displayOrderId = order.order_number || order.id;
  const isCancelled = order.status === 'cancelled';

  const isAwaitingOnlinePay = order.status === 'awaiting_payment' || (order.payment?.status === 'pending' && order.payment?.method === 'razorpay');
  const isWaitingCash = !isCancelled && order.status === 'queued' && order.payment?.status === 'pay_at_counter';
  const steps = isProductOnlyOrder
    ? [
        {
          key: 'accepted',
          label: isAwaitingOnlinePay ? 'Awaiting Online Payment' : isWaitingCash ? 'Pay at Counter Pending' : 'Order & Payment Confirmed',
          desc: isAwaitingOnlinePay
            ? 'Complete online payment to confirm your product pickup'
            : isWaitingCash
            ? 'Pay cash at the counter to collect your products'
            : 'Payment verified and order sent to shop desk'
        },
        {
          key: 'queued',
          label: 'Preparing Your Items',
          desc: 'Shop team is packing your stationery products'
        },
        {
          key: 'completed',
          label: 'Ready for Pickup',
          desc: `Collect your items at ${order.shop_name || 'the counter'}`
        }
      ]
    : [
        {
          key: 'accepted',
          label: isAwaitingOnlinePay ? 'Awaiting Online Payment' : isWaitingCash ? 'Pay at Counter Pending' : 'Accepted & Payment Verified',
          desc: isAwaitingOnlinePay
            ? 'Complete Razorpay checkout to send your file to the printer'
            : isWaitingCash
            ? 'Pay cash at counter to start automatic printing'
            : 'Payment received & order accepted by shop'
        },
        {
          key: 'queued',
          label: 'Added to Print Queue',
          desc: 'Sent cleanly to desktop print spooler'
        },
        {
          key: 'printing',
          label: 'Processing & Printing',
          desc: 'Printing pages on shop hardware now'
        },
        {
          key: 'completed',
          label: 'Printing Completed',
          desc: `Ready for pickup at ${order.shop_name || 'the counter'}`
        }
      ];

  const getCurrentStepIndex = () => {
    if (isCancelled) return -1;
    if (isAwaitingOnlinePay || isWaitingCash) return 0;
    if (isProductOnlyOrder) {
      if (order.status === 'ready' || order.status === 'completed') return 2;
      return 1;
    }
    if (order.status === 'queued') return 1;
    if (order.status === 'printing') return 2;
    if (order.status === 'ready' || order.status === 'completed') return 3;
    return 1;
  };

  const currentIdx = getCurrentStepIndex();
  const waitingForPrinter = order.print_agent_status === 'waiting_for_printer'
    || order.print_agent?.status === 'waiting_for_printer';
  const printerWaitReason = order.print_wait_reason || order.print_agent?.wait_reason;
  const isNeedsAttention = order.status === 'needs_attention';
  const isFailed = order.status === 'failed';
  const agentErrorMsg = order.print_agent?.error_message || order.summary?.print_agent?.error_message || null;

  return (
    <div className="customer-page pn-canvas min-h-screen flex flex-col text-slate-900 pb-24">
      <CustomerNavbar shop={shop} onOpenAuth={() => setAuthModalOpen(true)} />

      <main className="max-w-lg w-full mx-auto px-4 pt-5 sm:pt-7 space-y-4 flex-1">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <Link to={`/shop/${shopSlug}`} className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-blue-600 w-fit">
            <ArrowLeft className="w-4 h-4" />
            <span>Back to shop</span>
          </Link>
        </div>

        <CustomerOrderSteps currentStep={4} />

        {/* Live Counter Print Timeline Card */}
        <div className="pn-sheet pn-enter rounded-3xl p-6 sm:p-7 text-center relative overflow-hidden">
          <div className={`relative w-16 h-16 rounded-2xl border flex items-center justify-center mx-auto mb-3.5 ${
            isCancelled || isFailed
              ? 'bg-red-50 border-red-200 text-red-600'
              : isNeedsAttention || waitingForPrinter
              ? 'bg-amber-50 border-amber-200 text-amber-600'
              : 'bg-blue-50 border-blue-100 text-blue-600'
          }`}>
            {(!isCancelled && (order.status === 'printing' || (!isAwaitingOnlinePay && !isWaitingCash && order.status === 'queued' && !waitingForPrinter))) && (
              <span className="absolute inset-0 rounded-2xl bg-blue-400/20 animate-ping" />
            )}
            {isCancelled ? (
              <XCircle className="w-9 h-9 text-red-600 relative z-10" />
            ) : order.status === 'ready' || order.status === 'completed' ? (
              <CheckCircle2 className="w-9 h-9 text-emerald-600 pn-pop relative z-10" />
            ) : isFailed ? (
              <AlertCircle className="w-9 h-9 text-red-600 relative z-10" />
            ) : isNeedsAttention || waitingForPrinter ? (
              <AlertCircle className="w-9 h-9 text-amber-600 relative z-10" />
            ) : isProductOnlyOrder ? (
              <ShoppingBag className="w-9 h-9 text-blue-600 relative z-10" />
            ) : order.status === 'printing' ? (
              <Printer className="w-9 h-9 text-blue-600 animate-pulse relative z-10" />
            ) : !isAwaitingOnlinePay && !isWaitingCash && order.status === 'queued' ? (
              <Zap className="w-9 h-9 text-blue-600 animate-pulse relative z-10" />
            ) : (
              <Clock className="w-9 h-9 text-amber-500 animate-pulse relative z-10" />
            )}
          </div>

          <h2 className="text-2xl font-black text-slate-900 tracking-tight transition-all duration-300">
            {isCancelled
              ? 'Order Cancelled'
              : order.status === 'completed'
              ? 'Order Completed!'
              : order.status === 'ready'
              ? (isProductOnlyOrder ? 'Ready for Pickup!' : 'Printing Completed!')
              : isFailed
              ? 'Print Job Failed'
              : isNeedsAttention
              ? 'Printer Attention Needed'
              : isProductOnlyOrder
              ? (isAwaitingOnlinePay ? 'Awaiting Online Payment' : isWaitingCash ? 'Awaiting Cash at Counter' : 'Order Confirmed · Preparing Items')
              : order.status === 'printing'
              ? 'Processing & Printing...'
              : isAwaitingOnlinePay
              ? 'Awaiting Online Payment'
              : isWaitingCash
              ? 'Awaiting Cash at Counter'
              : waitingForPrinter
              ? 'Waiting for a Printer'
              : 'In Print Queue'}
          </h2>
          <p className="text-xs text-slate-600 mt-1 font-medium">
            {isCancelled
              ? `Order #${displayOrderId} was cancelled by ${order.shop_name || 'the shop counter'}.`
              : order.status === 'ready' || order.status === 'completed'
              ? (isProductOnlyOrder
                  ? `Your stationery items are ready. Please collect at ${order.shop_name}.`
                  : `Your pages have printed. Please collect at ${order.shop_name}.`)
              : isFailed || isNeedsAttention
              ? (agentErrorMsg || `Please check with ${order.shop_name || 'the counter staff'} — the printer needs attention.`)
              : isProductOnlyOrder
              ? (isWaitingCash
                  ? (publicStatusOnly ? `Cash payment is pending at ${order.shop_name}.` : `Pay ₹${order.pricing_breakdown?.total_amount} at ${order.shop_name} desk to collect your products.`)
                  : `Order #${displayOrderId} is confirmed at ${order.shop_name}.`)
              : order.status === 'printing'
              ? `Printing your document on ${order.shop_name} hardware right now.`
              : isAwaitingOnlinePay
              ? (publicStatusOnly ? 'Online payment is still awaiting confirmation.' : `Complete online payment for ₹${order.pricing_breakdown?.total_amount} to start automatic printing.`)
              : isWaitingCash
              ? (publicStatusOnly ? `Cash payment is pending at ${order.shop_name}.` : `Pay ₹${order.pricing_breakdown?.total_amount} at ${order.shop_name} desk to start automatic printing.`)
              : waitingForPrinter
              ? 'Your order is safe in the queue. The shop needs to select or free a compatible printer.'
              : 'Accepted and queued — sending straight to the desktop print agent.'}
          </p>

          {waitingForPrinter && (
            <div role="status" className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-left">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <div>
                  <p className="text-xs font-extrabold text-amber-900">Waiting for a compatible printer</p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-amber-800">
                    {printerWaitReason || 'The shop has no selected online device for this print service yet.'}
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Animated Stepper Progress */}
          <div className="mt-7 pt-6 border-t border-slate-100 space-y-4 text-left">
            {steps.map((st, idx) => {
              const isPast = idx < currentIdx || (idx === steps.length - 1 && (order.status === 'ready' || order.status === 'completed'));
              const isCurrent = idx === currentIdx && !(idx === steps.length - 1 && (order.status === 'ready' || order.status === 'completed'));
              return (
                <div key={st.key} className={`flex items-start gap-3.5 transition-all duration-300 ${isCurrent ? 'translate-x-0.5' : ''}`}>
                  <div className="flex flex-col items-center">
                    <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-black transition-all duration-300 ${
                      isPast
                        ? 'bg-emerald-600 text-white shadow-sm'
                        : isCurrent
                        ? 'bg-blue-600 text-white shadow-sm ring-4 ring-blue-100 animate-pulse'
                        : 'bg-slate-100 text-slate-500'
                    }`}>
                      {isPast ? '✓' : idx + 1}
                    </div>
                    {idx < steps.length - 1 && (
                      <div className={`w-0.5 h-6 transition-all duration-300 ${isPast ? 'bg-emerald-500' : isCurrent ? 'bg-blue-400 animate-pulse' : 'bg-slate-200'}`}></div>
                    )}
                  </div>
                  <div className="pt-0.5">
                    <h4 className={`text-xs font-bold transition-colors ${isPast ? 'text-emerald-800' : isCurrent ? 'text-blue-700' : 'text-slate-500'}`}>
                      {st.label}
                    </h4>
                    <p className="text-[11px] text-slate-600">
                      {st.key === 'queued' && waitingForPrinter
                        ? 'Waiting for the shop to enable a compatible printer'
                        : st.desc}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Payment Verification Pending Notice */}
        {!publicStatusOnly && order.payment?.status === 'pending' && (
          <div className="pn-sheet rounded-2xl p-5 bg-amber-50/80 border-amber-200 space-y-3">
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <Clock className="w-4 h-4 animate-spin" />
              </div>
              <div className="flex-1">
                <h4 className="text-xs font-bold text-amber-900">Waiting for Payment Confirmation</h4>
                <p className="text-xs text-amber-800 mt-0.5 leading-relaxed">
                  We are waiting for Razorpay confirmation or counter staff verification. Your print job starts automatically once paid.
                </p>
              </div>
            </div>

            {import.meta.env.DEV && (
              <div className="pt-2 border-t border-amber-200/60 flex items-center justify-between">
                <span className="text-[11px] font-mono text-amber-800 font-semibold">
                  Amount Due: ₹{order.pricing_breakdown?.total_amount}
                </span>
                <button
                  type="button"
                  onClick={handleSimulatePayment}
                  disabled={simulating}
                  className="px-3 py-1.5 bg-amber-700 hover:bg-amber-800 text-white rounded-lg text-[11px] font-bold shadow-sm transition flex items-center gap-1.5 disabled:opacity-50"
                >
                  {simulating ? <RefreshCw className="w-3 h-3 animate-spin" /> : <Zap className="w-3 h-3" />}
                  [DEV ONLY] Simulate Payment Verification
                </button>
              </div>
            )}
          </div>
        )}

        {/* Pay at Counter Notice */}
        {!publicStatusOnly && !isCancelled && order.payment?.status === 'pay_at_counter' && (
          <div className="pn-sheet rounded-2xl p-5 bg-blue-50/70 border-blue-200 space-y-3">
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center shrink-0">
                <CreditCard className="w-4 h-4" />
              </div>
              <div className="flex-1">
                <h4 className="text-xs font-bold text-blue-900">Cash Payment at Counter</h4>
                <p className="text-xs text-blue-800 mt-0.5 leading-relaxed">
                  Visit the counter at <span className="font-bold">{order.shop_name}</span>, share Order ID <span className="font-mono font-bold">#{displayOrderId}</span>, and pay <span className="font-bold">₹{order.pricing_breakdown?.total_amount}</span> {isProductOnlyOrder ? 'to collect your items.' : 'to release your print job.'}
                </p>
              </div>
            </div>

            {import.meta.env.DEV && (
              <div className="pt-2 border-t border-blue-200/60 flex items-center justify-between">
                <span className="text-[11px] font-mono text-blue-800 font-semibold">
                  Collect at Desk: ₹{order.pricing_breakdown?.total_amount}
                </span>
                <button
                  type="button"
                  onClick={handleSimulatePayment}
                  disabled={simulating}
                  className="px-3 py-1.5 bg-blue-700 hover:bg-blue-800 text-white rounded-lg text-[11px] font-bold shadow-sm transition flex items-center gap-1.5 disabled:opacity-50"
                >
                  {simulating ? <RefreshCw className="w-3 h-3 animate-spin" /> : <Zap className="w-3 h-3" />}
                  [DEV ONLY] Simulate Payment Verification
                </button>
              </div>
            )}
          </div>
        )}

        {publicStatusOnly ? (
          <div className="pn-sheet rounded-2xl p-5 space-y-3">
            <h3 className="text-xs font-extrabold text-slate-900">Public order status</h3>
            <div className="flex items-center justify-between gap-3 text-xs">
              <span className="text-slate-600">Order ID</span>
              <span className="font-mono font-bold text-slate-900">#{displayOrderId}</span>
            </div>
            <p className="text-[11px] text-slate-500">For privacy, customer, document, payment amount, and receipt details are shown only to the signed-in owner.</p>
          </div>
        ) : (
        <div className="pn-sheet rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between pb-2.5 border-b border-slate-100">
            <h4 className="text-xs font-extrabold text-slate-900">Order Summary</h4>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(displayOrderId);
                setCopiedId(true);
                setTimeout(() => setCopiedId(false), 2000);
              }}
              className="inline-flex items-center gap-1.5 font-mono text-xs font-bold text-blue-700 bg-blue-50 px-2.5 py-1 rounded-full border border-blue-200 hover:bg-blue-100 transition"
            >
              <span>#{displayOrderId}</span>
              {copiedId ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
            </button>
          </div>
          
          <div className="text-xs space-y-2 font-mono text-slate-800">
            <div className="flex justify-between py-1 border-b border-slate-100">
              <span className="text-slate-600 font-sans font-medium">Order Status:</span>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                isCancelled
                  ? 'bg-rose-100 text-rose-800'
                  : order.status === 'completed' || order.status === 'ready'
                  ? 'bg-emerald-100 text-emerald-800'
                  : order.status === 'printing'
                  ? 'bg-blue-100 text-blue-800'
                  : 'bg-amber-100 text-amber-900'
              }`}>
                {order.status}
              </span>
            </div>
            <div className="flex justify-between py-1 border-b border-slate-100">
              <span className="text-slate-600 font-sans font-medium">Customer:</span>
              <span className="text-slate-900 font-bold font-sans">{order.customer_name || 'Walk-in Customer'}</span>
            </div>
            {orderFiles.length > 0 && (
              <>
                <div className="flex justify-between py-1 border-b border-slate-100">
                  <span className="text-slate-600 font-sans font-medium">Document:</span>
                  <span className="text-blue-700 font-bold truncate max-w-[200px]">
                    {orderFiles[0]?.original_name || orderFiles[0]?.name || 'Document'}
                  </span>
                </div>
                {order.print_config && (
                  <>
                    <div className="flex justify-between py-1 border-b border-slate-100">
                      <span className="text-slate-600 font-sans font-medium">Configuration:</span>
                      <span className="text-slate-900 font-bold">
                        {String(order.print_config.color_mode || 'bw').toUpperCase()} • {String(order.print_config.sides || 'single').toUpperCase()} • {order.print_config.copies || 1} Copy
                      </span>
                    </div>
                    <div className="flex justify-between py-1 border-b border-slate-100">
                      <span className="text-slate-600 font-sans font-medium">Layout &amp; Paper:</span>
                      <span className="text-slate-900 font-bold">
                        {order.print_config.paper_size || 'A4'} • {(order.print_config.orientation || 'portrait').toUpperCase()} • {order.print_config.pages_per_sheet || 1} pages/sheet
                      </span>
                    </div>
                  </>
                )}
              </>
            )}
            {orderProducts.length > 0 && (
              <div className="py-1.5 border-b border-slate-100 space-y-1.5 font-sans">
                <div className="text-slate-600 font-medium">
                  Stationery Products ({orderProducts.reduce((s, p) => s + (Number(p.quantity) || 1), 0)} items):
                </div>
                <div className="space-y-1">
                  {orderProducts.map((item, idx) => (
                    <div key={item.id || idx} className="flex items-center justify-between gap-2 text-[11px] bg-slate-50 rounded-lg px-2.5 py-1.5 border border-slate-100">
                      <span className="font-bold text-slate-900 truncate">
                        {item.name} × {item.quantity || 1}
                      </span>
                      <span className="font-mono font-bold text-slate-800 shrink-0">
                        ₹{Number(item.subtotal ?? ((Number(item.price || item.unit_price || 0)) * (Number(item.quantity) || 1))).toFixed(2)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <div className="flex justify-between py-1 font-bold pt-2">
              <span className="text-slate-800 font-sans">
                {order.payment?.status === 'paid' ? 'Amount Paid:' : 'Amount Due:'}
              </span>
              <div className="text-right">
                <span className="text-blue-700 text-sm font-black">₹{order.pricing_breakdown?.total_amount ?? 0}</span>
                <span className={`ml-2 text-[10px] px-2 py-0.5 rounded-full uppercase font-mono font-bold ${
                  order.payment?.status === 'paid' ? 'bg-emerald-100 text-emerald-900' : 'bg-amber-100 text-amber-900'
                }`}>
                  {order.payment?.status === 'pay_at_counter' ? 'PAY AT COUNTER' : order.payment?.status || 'PENDING'}
                </span>
              </div>
            </div>
          </div>
        </div>
        )}

        {/* Document Privacy Card (Option A: Customer-Approved Access) */}
        {!publicStatusOnly && !order.file_expired && Array.isArray(order.files) && order.files.length > 0 && (
          <div className="pn-sheet rounded-2xl p-4 sm:p-5 border border-slate-200/90 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                  order.file_access_unlocked ? 'bg-amber-50 text-amber-600' : 'bg-emerald-50 text-emerald-600'
                }`}>
                  {order.file_access_unlocked ? <Unlock className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
                </div>
                <div>
                  <h4 className="text-xs font-extrabold text-slate-900">Document Privacy</h4>
                  <p className="text-[11px] text-slate-500">
                    {order.file_access_unlocked
                      ? 'Temporarily shared with shop (10 min window)'
                      : 'Hidden from shop preview & download'}
                  </p>
                </div>
              </div>
              <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase ${
                order.file_access_unlocked
                  ? 'bg-amber-100 text-amber-800 border border-amber-200'
                  : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
              }`}>
                {order.file_access_unlocked ? 'Shared' : 'Protected'}
              </span>
            </div>

            {order.file_access_pin && (
              <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200/80">
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Counter Access PIN
                  </div>
                  <div className="text-sm font-black font-mono tracking-[0.25em] text-slate-900 mt-0.5">
                    {showPrivacyPin ? order.file_access_pin : '••••'}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setShowPrivacyPin(prev => !prev)}
                    className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-[11px] font-bold text-slate-700 hover:bg-slate-100 inline-flex items-center gap-1 transition"
                  >
                    {showPrivacyPin ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    <span>{showPrivacyPin ? 'Hide' : 'Reveal'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={privacyUpdating}
                    onClick={() => handleToggleFilePrivacy(order.file_access_unlocked ? 'revoke' : 'grant')}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-extrabold transition disabled:opacity-60 ${
                      order.file_access_unlocked
                        ? 'bg-slate-900 hover:bg-black text-white'
                        : 'bg-blue-600 hover:bg-blue-700 text-white'
                    }`}
                  >
                    {privacyUpdating
                      ? 'Updating...'
                      : order.file_access_unlocked
                      ? 'Lock Now'
                      : 'Share (10m)'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Shop Info */}
        <div className="brand-card p-4 flex items-center justify-between bg-white">
          <div>
            <h4 className="text-xs font-bold text-slate-900">{order.shop_name}</h4>
            <p className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
              <MapPin className="w-3.5 h-3.5 text-slate-400" />
              Counter Pickup Desk
            </p>
          </div>
          {order.shop_phone && (
            <a
              href={`tel:${order.shop_phone}`}
              className="p-2.5 rounded-xl bg-blue-50 text-blue-700 hover:bg-blue-100 transition"
            >
              <Phone className="w-4 h-4" />
            </a>
          )}
        </div>

        {/* Privacy Note */}
        <div className="text-center pt-2">
          <p className="text-[11px] text-slate-400 flex items-center justify-center gap-1.5 font-medium">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            Zero-Storage: Temporary files are shredded automatically upon print completion.
          </p>
        </div>
      </main>
    </div>
  );
}
