import React, { useState, useEffect } from 'react';
import { useParams, useLocation, useSearchParams, Link } from 'react-router-dom';
import io from 'socket.io-client';
import confetti from 'canvas-confetti';
import CustomerNavbar from '../../components/CustomerNavbar';
import { 
  Printer, CheckCircle2, Clock, MapPin, Phone, 
  ArrowLeft, ShieldCheck, Zap, AlertCircle, FileText, Download,
  CreditCard, RefreshCw
} from 'lucide-react';

export default function OrderTracker() {
  const { shopSlug, orderId } = useParams();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  const [shop, setShop] = useState(null);
  const [simulating, setSimulating] = useState(false);

  const trackingToken = searchParams.get('token')
    || location.state?.trackingToken
    || (() => { try { return sessionStorage.getItem(`printnest_track_${orderId}`) || ''; } catch { return ''; } })();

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

  useEffect(() => {
    fetch(`/api/shops/${shopSlug || 'smart-printing'}`)
      .then(r => r.json())
      .then(d => d.success && setShop(d.data));

    const customerToken = localStorage.getItem('printonlineqr_customer_token');

    async function fetchOrder() {
      try {
        if (!customerToken && !trackingToken) return;
        const headers = {};
        if (customerToken) headers.Authorization = `Bearer ${customerToken}`;
        if (trackingToken) headers['x-track-token'] = trackingToken;
        const trackUrl = `/api/orders/${orderId}/track${trackingToken ? `?token=${encodeURIComponent(trackingToken)}` : ''}`;
        const res = await fetch(trackUrl, { headers });
        if (!res.ok) return;
        const data = await res.json();
        if (data.success) {
          setOrder(data.data);
          if (data.data.status === 'ready' || data.data.status === 'completed') {
            confetti({ particleCount: 70, spread: 60, origin: { y: 0.6 } });
          }
        }
      } catch (err) {
        console.error(err);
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

    const pollInterval = (customerToken || trackingToken)
      ? setInterval(fetchOrder, 5000)
      : null;

    return () => {
      if (pollInterval) clearInterval(pollInterval);
      socket?.disconnect();
    };
  }, [orderId, shopSlug, trackingToken]);

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-slate-500">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 border-4 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
          <p className="text-xs font-bold font-mono">Tracking Live Print Status...</p>
        </div>
      </div>
    );
  }

  if (!order) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="brand-card p-8 rounded-2xl max-w-sm text-center">
          <AlertCircle className="w-10 h-10 text-red-500 mx-auto mb-2" />
          <h3 className="text-base font-bold text-slate-900">Order Not Found</h3>
          <p className="text-xs text-slate-500 mt-1 mb-4">Could not retrieve order details for #{orderId}</p>
          <Link to={`/shop/${shopSlug || 'smart-printing'}`} className="btn-primary text-xs">Back to Shop</Link>
        </div>
      </div>
    );
  }

  const steps = [
    { key: 'queued', label: 'Order Queued', desc: 'Payment verified & in print line' },
    { key: 'printing', label: 'Printing to Hardware', desc: 'Desktop print agent spooling' },
    { key: 'ready', label: 'Ready for Counter Pickup', desc: 'Collect your printout at the desk' }
  ];

  const getCurrentStepIndex = () => {
    if (order.status === 'queued') return 0;
    if (order.status === 'printing') return 1;
    if (order.status === 'ready' || order.status === 'completed') return 2;
    return 0;
  };

  const currentIdx = getCurrentStepIndex();

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col text-slate-800 pb-20">
      <CustomerNavbar shop={shop} />

      <main className="max-w-md w-full mx-auto px-4 pt-6 space-y-5 flex-1">
        <Link to={`/shop/${shopSlug}`} className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-500 hover:text-blue-600">
          <ArrowLeft className="w-4 h-4" />
          Back to Shop
        </Link>

        {/* Status Card */}
        <div className="brand-card p-6 sm:p-8 text-center shadow-brand relative overflow-hidden bg-white">
          <div className="w-16 h-16 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mx-auto mb-3 shadow-brand">
            {order.status === 'ready' || order.status === 'completed' ? (
              <CheckCircle2 className="w-9 h-9 text-emerald-600 animate-bounce" />
            ) : order.status === 'printing' ? (
              <Printer className="w-9 h-9 text-blue-600 animate-pulse" />
            ) : (
              <Clock className="w-9 h-9 text-amber-500" />
            )}
          </div>

          <h2 className="text-2xl font-black text-slate-900 tracking-tight">
            {order.status === 'ready' || order.status === 'completed'
              ? 'Ready at Counter!'
              : order.status === 'printing'
              ? 'Printing Now...'
              : 'Order Queued'}
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            {order.status === 'ready' || order.status === 'completed'
              ? `Your pages have printed. Please collect at ${order.shop_name}.`
              : 'Our Windows print agent has received your job.'}
          </p>

          {/* Stepper Progress */}
          <div className="mt-8 pt-6 border-t border-slate-100 space-y-5 text-left">
            {steps.map((st, idx) => {
              const isPast = idx < currentIdx;
              const isCurrent = idx === currentIdx;
              return (
                <div key={st.key} className="flex items-start gap-3.5">
                  <div className="flex flex-col items-center">
                    <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-black transition ${
                      isPast || isCurrent
                        ? 'bg-blue-600 text-white shadow-brand'
                        : 'bg-slate-100 text-slate-400'
                    }`}>
                      {isPast ? '✓' : idx + 1}
                    </div>
                    {idx < steps.length - 1 && (
                      <div className={`w-0.5 h-7 ${isPast ? 'bg-blue-600' : 'bg-slate-200'}`}></div>
                    )}
                  </div>
                  <div>
                    <h4 className={`text-xs font-bold ${isPast || isCurrent ? 'text-slate-900' : 'text-slate-400'}`}>
                      {st.label}
                    </h4>
                    <p className="text-[11px] text-slate-500">{st.desc}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Payment Verification Pending Notice */}
        {order.payment?.status === 'pending' && (
          <div className="brand-card p-5 bg-amber-50/70 border border-amber-200 space-y-3">
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <Clock className="w-4 h-4 animate-spin" />
              </div>
              <div className="flex-1">
                <h4 className="text-xs font-bold text-amber-900">Payment Verification Pending at Counter</h4>
                <p className="text-xs text-amber-700 mt-0.5 leading-relaxed">
                  Your UPI / Online payment reference has been recorded. Please show the transaction receipt to the shop counter, or the shopkeeper will verify it to dispatch your print job.
                </p>
              </div>
            </div>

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
          </div>
        )}

        {/* Pay at Counter Notice */}
        {order.payment?.status === 'pay_at_counter' && (
          <div className="brand-card p-5 bg-blue-50/70 border border-blue-200 space-y-3">
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center shrink-0">
                <CreditCard className="w-4 h-4" />
              </div>
              <div className="flex-1">
                <h4 className="text-xs font-bold text-blue-900">Cash Payment at Counter</h4>
                <p className="text-xs text-blue-700 mt-0.5 leading-relaxed">
                  Please visit the cash desk at <span className="font-bold">{order.shop_name}</span>. Provide your Order ID <span className="font-mono font-bold">#{order.id}</span> and pay <span className="font-bold">₹{order.pricing_breakdown?.total_amount}</span> to start printing.
                </p>
              </div>
            </div>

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
          </div>
        )}

        {/* Order Details Card */}
        <div className="brand-card p-5 space-y-3 bg-white">
          <div className="flex items-center justify-between pb-2 border-b border-slate-100">
            <h4 className="text-xs font-bold text-slate-800">Order Summary</h4>
            <span className="font-mono text-xs font-bold text-blue-700 bg-blue-50 px-2.5 py-0.5 rounded-full">
              #{order.id}
            </span>
          </div>
          
          <div className="text-xs space-y-2 font-mono text-slate-600">
            <div className="flex justify-between py-1 border-b border-slate-50">
              <span className="text-slate-400 font-sans">Customer:</span>
              <span className="text-slate-800 font-bold font-sans">{order.customer_name}</span>
            </div>
            <div className="flex justify-between py-1 border-b border-slate-50">
              <span className="text-slate-400 font-sans">Document:</span>
              <span className="text-blue-700 truncate max-w-[180px]">
                {order.files?.[0]?.original_name || 'Document'}
              </span>
            </div>
            {order.print_config && (
              <div className="flex justify-between py-1 border-b border-slate-50">
                <span className="text-slate-400 font-sans">Configuration:</span>
                <span className="text-slate-800 font-bold">
                  {order.print_config.color_mode?.toUpperCase()} • {order.print_config.sides?.toUpperCase()} • {order.print_config.copies} Copy
                </span>
              </div>
            )}
            <div className="flex justify-between py-1 font-bold pt-2">
              <span className="text-slate-700 font-sans">
                {order.payment?.status === 'paid' ? 'Amount Paid:' : 'Amount Due:'}
              </span>
              <div className="text-right">
                <span className="text-blue-600 text-sm">₹{order.pricing_breakdown?.total_amount}</span>
                <span className={`ml-2 text-[10px] px-2 py-0.5 rounded-full uppercase font-mono ${
                  order.payment?.status === 'paid' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                }`}>
                  {order.payment?.status === 'pay_at_counter' ? 'PAY AT COUNTER' : order.payment?.status || 'PENDING'}
                </span>
              </div>
            </div>
          </div>
        </div>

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
