import React, { useState, useEffect } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { CreditCard, Banknote, ShieldCheck, Lock, AlertCircle, ArrowLeft, ArrowRight, RefreshCw } from 'lucide-react';
import CustomerNavbar from '../../components/CustomerNavbar';
import CustomerAuthModal from '../../components/CustomerAuthModal';
import CustomerOrderSteps from '../../components/CustomerOrderSteps';
import { formatCurrency } from '../../utils/order';

export default function PaymentPage() {
  const { shopSlug } = useParams();
  const location = useLocation();
  const navigate = useNavigate();

  const [shop, setShop] = useState(null);
  const [loadingShop, setLoadingShop] = useState(true);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [paymentError, setPaymentError] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('cash'); // 'razorpay' | 'cash' | 'none'

  const [customerName, setCustomerName] = useState(() => {
    if (location.state?.customerName) return location.state.customerName;
    try { return JSON.parse(localStorage.getItem('printonlineqr_customer'))?.name || ''; } catch { return ''; }
  });
  const [customerPhone, setCustomerPhone] = useState(() => {
    if (location.state?.customerPhone) return location.state.customerPhone;
    try { return JSON.parse(localStorage.getItem('printonlineqr_customer'))?.phone || ''; } catch { return ''; }
  });

  useEffect(() => {
    setLoadingShop(true);
    fetch(`/api/shops/${shopSlug || 'smart-printing'}`)
      .then(async (res) => {
        const ct = res.headers.get('content-type') || '';
        return res.ok && ct.includes('application/json') ? res.json() : null;
      })
      .then(data => {
        if (data?.success && data.data) {
          setShop(data.data);
          const gw = data.data.payment_gateway || {};
          const onlineOk = Boolean(data.data.accept_online_payments && gw.pay_online_enabled && gw.razorpay_key_id);
          const counterOk = data.data.accept_cash_at_counter !== false;
          if (onlineOk) setPaymentMethod('razorpay');
          else if (counterOk) setPaymentMethod('cash');
          else setPaymentMethod('none');
        }
      })
      .catch(console.error)
      .finally(() => setLoadingShop(false));
  }, [shopSlug]);

  const orderData = location.state;

  const hasOrderData =
    orderData &&
    Array.isArray(orderData.files) &&
    orderData.files.length > 0 &&
    orderData.jobId &&
    Number.isFinite(Number(orderData.total)) &&
    Number(orderData.total) > 0;

  if (!hasOrderData) {
    return (
      <div className="pn-canvas min-h-screen pb-24 md:pb-8 flex flex-col">
        <CustomerNavbar shop={shop} onOpenAuth={() => setAuthModalOpen(true)} />
        <main className="flex-1 flex items-center justify-center p-4">
          <div className="pn-sheet rounded-3xl p-8 max-w-md w-full text-center">
            <div className="w-14 h-14 bg-amber-50 text-amber-600 border border-amber-200 rounded-2xl flex items-center justify-center mx-auto mb-4">
              <AlertCircle className="w-7 h-7" />
            </div>
            <h1 className="text-xl font-black text-slate-900 mb-2">Order information is missing.</h1>
            <p className="text-xs text-slate-600 mb-6">Please return to the bill and continue to payment again.</p>
            <button
              type="button"
              className="w-full py-3.5 px-6 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-extrabold transition"
              onClick={() => navigate(`/shop/${shopSlug || 'smart-printing'}/bill`)}
            >
              ← Back to Bill
            </button>
          </div>
        </main>
      </div>
    );
  }

  const { files, totalPages, total, jobId } = orderData;
  const products = Array.isArray(orderData.products) ? orderData.products : [];
  const couponCode = String(orderData.couponCode || '').trim();
  const couponDiscount = Number(orderData.couponDiscount || 0);
  const displayTotal = Number(total);

  const gw = shop?.payment_gateway || {};
  const onlineAvailable = Boolean(shop?.accept_online_payments && gw.pay_online_enabled && gw.razorpay_key_id);
  const counterAvailable = shop ? (shop.accept_cash_at_counter !== false) : true;

  const saveTrackingAndNavigate = ({ orderId, orderNumber, trackingToken, cashPending, paymentStatus, serverAmount, serverPages }) => {
    const finalOrderNumber = orderNumber || orderId;
    const orderSummary = {
      cashPending,
      paymentStatus,
      files,
      products,
      couponCode: couponCode || null,
      couponDiscount,
      total: Number(serverAmount ?? displayTotal),
      totalPages: Number(serverPages ?? totalPages),
      jobId: orderId,
      orderNumber: finalOrderNumber,
      trackingToken: trackingToken || ''
    };
    try {
      sessionStorage.setItem('printnest_last_order_summary', JSON.stringify(orderSummary));
      sessionStorage.removeItem(`printnest_bill_cart_${shopSlug || 'smart-printing'}`);
      if (trackingToken && orderId) {
        sessionStorage.setItem(`printnest_track_${orderId}`, trackingToken);
        localStorage.setItem(`printnest_track_${orderId}`, trackingToken);
      }
      if (trackingToken && finalOrderNumber && finalOrderNumber !== orderId) {
        sessionStorage.setItem(`printnest_track_${finalOrderNumber}`, trackingToken);
        localStorage.setItem(`printnest_track_${finalOrderNumber}`, trackingToken);
      }
    } catch (_) {}

    navigate(`/shop/${shopSlug || 'smart-printing'}/payment-success`, {
      state: orderSummary
    });
  };

  const buildOrderPayload = (method) => {
    const savedCustomer = (() => {
      try { return JSON.parse(localStorage.getItem('printonlineqr_customer')); } catch { return null; }
    })();
    const token = localStorage.getItem('printonlineqr_customer_token');
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;

    const body = {
      shopId: shop?.id || shopSlug,
      shopSlug: shopSlug || 'smart-printing',
      jobId,
      customer_name: customerName || savedCustomer?.name || 'Walk-in Customer',
      customer_phone: customerPhone || savedCustomer?.phone || '',
      customer_email: savedCustomer?.email || '',
      customer_id: savedCustomer?.id || undefined,
      paymentMethod: method,
      couponCode: couponCode || undefined,
      files: files.map((file) => ({
        storedName: file.storedName,
        originalName: file.originalName,
        pages: file.pages,
        settings: file.settings,
      })),
      products: products.map((p) => ({
        id: p.id,
        quantity: p.quantity,
      })),
    };
    return { headers, body };
  };

  const handlePayOnlineRazorpay = async () => {
    try {
      setPaymentError('');
      setLoading(true);

      if (typeof window.Razorpay !== 'function') {
        throw new Error('Razorpay checkout script could not load. Please check your connection or use Pay at Counter.');
      }

      const { headers, body } = buildOrderPayload('razorpay');
      const createRes = await fetch('/api/payments/checkout/create-order', {
        method: 'POST',
        headers,
        body: JSON.stringify(body)
      });
      const createData = await createRes.json();
      if (!createRes.ok || !createData.success) {
        throw new Error(createData.message || 'Unable to start Razorpay checkout.');
      }

      const options = {
        key: createData.keyId,
        amount: createData.amountPaise,
        currency: createData.currency || 'INR',
        name: createData.shopName || shop?.name || 'PrintNest Shop',
        description: `Print Order ${createData.orderNumber || createData.orderId}`,
        order_id: createData.razorpayOrderId,
        prefill: {
          name: body.customer_name || undefined,
          contact: body.customer_phone || undefined,
          email: body.customer_email || undefined
        },
        theme: { color: '#2563eb' },
        handler: async (response) => {
          try {
            setLoading(true);
            const verifyRes = await fetch('/api/payments/checkout/verify', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                orderId: createData.orderId,
                shopId: createData.shopId || shop?.id,
                razorpay_order_id: response.razorpay_order_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_signature: response.razorpay_signature
              })
            });
            const verifyData = await verifyRes.json();
            if (!verifyRes.ok || !verifyData.success) {
              throw new Error(verifyData.message || 'Payment verification failed.');
            }
            saveTrackingAndNavigate({
              orderId: verifyData.orderId || createData.orderId,
              orderNumber: verifyData.orderNumber || createData.orderNumber,
              trackingToken: verifyData.trackingToken || createData.trackingToken,
              cashPending: false,
              paymentStatus: 'paid',
              serverAmount: createData.amountInr,
              serverPages: totalPages
            });
          } catch (verifyErr) {
            setPaymentError(verifyErr.message || 'Could not verify Razorpay signature.');
            setLoading(false);
          }
        },
        modal: {
          ondismiss: () => {
            setLoading(false);
            setPaymentError('Payment window was closed before completion. Your print job has not been queued.');
          }
        }
      };

      const rzp = new window.Razorpay(options);
      rzp.on('payment.failed', (failEvent) => {
        setLoading(false);
        const reason = failEvent?.error?.description || 'Transaction failed at Razorpay.';
        setPaymentError(`${reason} Your documents have NOT been sent for printing.`);
      });
      rzp.open();
    } catch (error) {
      console.error('Online checkout error:', error);
      setPaymentError(error.message || 'Unable to process online payment.');
      setLoading(false);
    }
  };

  const handlePayAtCounter = async () => {
    try {
      setPaymentError('');
      setLoading(true);

      const { headers, body } = buildOrderPayload('cash');
      const response = await fetch('/api/orders', {
        method: 'POST',
        headers,
        body: JSON.stringify(body)
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.message || 'Could not place counter order.');
      }

      saveTrackingAndNavigate({
        orderId: data.orderId || jobId,
        orderNumber: data.orderNumber || data.orderId || jobId,
        trackingToken: data.trackingToken || data.data?.tracking_token || '',
        cashPending: true,
        paymentStatus: data.paymentStatus || 'pay_at_counter',
        serverAmount: data.amount,
        serverPages: data.totalPages
      });
    } catch (error) {
      console.error('Counter order creation error:', error);
      setPaymentError(error.message || 'Unable to place print order.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="customer-page pn-canvas pb-24 md:pb-12 min-h-screen">
      <CustomerNavbar shop={shop} onOpenAuth={() => setAuthModalOpen(true)} />
      <CustomerAuthModal isOpen={authModalOpen} onClose={() => setAuthModalOpen(false)} />

      <main className="max-w-xl mx-auto px-4 pt-5 sm:pt-7 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <button
            type="button"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-blue-600 w-fit"
            onClick={() => navigate(-1)}
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to bill</span>
          </button>
          <div className="sm:flex-1 sm:max-w-[420px]">
            <CustomerOrderSteps currentStep={3} />
          </div>
        </div>

        <section className="pn-sheet pn-enter rounded-3xl p-5 sm:p-7 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-100">
            <div>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 border border-blue-200/80 text-[11px] font-bold">
                <Lock className="w-3 h-3" />
                Secure Checkout
              </span>
              <h1 className="text-2xl font-black text-slate-900 tracking-tight mt-2">Complete payment</h1>
              <p className="text-xs text-slate-500 mt-1">
                Print jobs at <strong className="text-slate-800">{shop?.name || 'this counter'}</strong> dispatch as soon as payment confirms.
              </p>
            </div>
            <div className="px-3.5 py-2 rounded-2xl bg-slate-900 text-white text-right shrink-0">
              <span className="text-[10px] uppercase tracking-wider text-slate-400 block">Payable</span>
              <strong className="text-lg font-black font-mono tabular-nums">{formatCurrency(displayTotal)}</strong>
            </div>
          </div>

          {paymentError && (
            <div className="p-3.5 rounded-2xl bg-red-50 border border-red-200 text-xs text-red-800 space-y-1" role="alert">
              <div className="flex items-center gap-2 font-extrabold text-red-900">
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                <span>Payment not completed</span>
              </div>
              <p>{paymentError}</p>
              <p className="text-[11px] text-red-700">Your documents have not been sent for printing yet.</p>
            </div>
          )}

          {/* Customer Details */}
          <div className="p-4 rounded-2xl bg-slate-50/90 border border-slate-200/80 space-y-3">
            <h3 className="text-xs font-extrabold text-slate-700">Pickup Details</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-bold text-slate-600 block mb-1">Your Name</label>
                <input
                  type="text"
                  placeholder="e.g. Rahul Sharma"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl text-xs"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-slate-600 block mb-1">Mobile Number</label>
                <input
                  type="tel"
                  placeholder="e.g. 9876543210"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl text-xs"
                />
              </div>
            </div>
          </div>

          {/* Payment Method Selector */}
          <div className="space-y-2.5">
            <h3 className="text-xs font-extrabold text-slate-700">Select Payment Method</h3>
            {loadingShop ? (
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-slate-500 flex items-center gap-2">
                <RefreshCw className="w-4 h-4 animate-spin text-blue-600" />
                <span>Checking available payment methods for {shop?.name || 'this shop'}…</span>
              </div>
            ) : !onlineAvailable && !counterAvailable ? (
              <div className="p-4 rounded-2xl bg-red-50 border border-red-200 text-xs text-red-700 font-semibold">
                No payment methods are currently enabled by this shop. Please speak to the shop counter.
              </div>
            ) : (
              <div className={`grid gap-3 ${onlineAvailable && counterAvailable ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'}`}>
                {onlineAvailable && (
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('razorpay')}
                    className={`p-4 rounded-2xl border-2 text-left transition-all ${
                      paymentMethod === 'razorpay'
                        ? 'border-blue-600 bg-blue-50/70 ring-2 ring-blue-100'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center gap-2 font-extrabold text-xs text-slate-900">
                      <CreditCard className={`w-4 h-4 ${paymentMethod === 'razorpay' ? 'text-blue-600' : 'text-slate-500'}`} />
                      <span>Pay Online (Razorpay{gw.mode === 'test' ? ' Test' : ''})</span>
                    </div>
                    <span className="block text-[11px] text-slate-500 mt-1.5">
                      UPI (GPay, PhonePe, Paytm), Cards &amp; NetBanking
                    </span>
                  </button>
                )}

                {counterAvailable && (
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('cash')}
                    className={`p-4 rounded-2xl border-2 text-left transition-all ${
                      paymentMethod === 'cash'
                        ? 'border-blue-600 bg-blue-50/70 ring-2 ring-blue-100'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center gap-2 font-extrabold text-xs text-slate-900">
                      <Banknote className={`w-4 h-4 ${paymentMethod === 'cash' ? 'text-blue-600' : 'text-slate-500'}`} />
                      <span>Pay at Counter</span>
                    </div>
                    <span className="block text-[11px] text-slate-500 mt-1.5">Cash or UPI at shop desk</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {paymentMethod === 'razorpay' && onlineAvailable && (
            <div className="p-3.5 rounded-2xl bg-blue-50/80 border border-blue-200 text-xs text-blue-950 flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-blue-600 mt-0.5 shrink-0" />
              <p>
                Opens <strong>{shop?.name}&apos;s</strong> verified Razorpay checkout. Printing begins automatically upon signature verification.
              </p>
            </div>
          )}

          {paymentMethod === 'cash' && counterAvailable && (
            <div className="p-3.5 rounded-2xl bg-amber-50/80 border border-amber-200 text-xs text-amber-900">
              Your job stays queued until you pay <strong className="font-mono">{formatCurrency(displayTotal)}</strong> at the counter and staff mark it collected.
            </div>
          )}

          <div className={`p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 grid gap-2 text-center text-xs ${products.length > 0 ? 'grid-cols-4' : 'grid-cols-3'}`}>
            <div>
              <span className="text-[10px] font-bold text-slate-500 uppercase block">Files</span>
              <strong className="font-black text-slate-900 font-mono">{files.length}</strong>
            </div>
            <div>
              <span className="text-[10px] font-bold text-slate-500 uppercase block">Pages</span>
              <strong className="font-black text-slate-900 font-mono">{totalPages}</strong>
            </div>
            {products.length > 0 && (
              <div>
                <span className="text-[10px] font-bold text-slate-500 uppercase block">Items</span>
                <strong className="font-black text-slate-900 font-mono">{products.reduce((s, p) => s + (p.quantity || 1), 0)}</strong>
              </div>
            )}
            <div>
              <span className="text-[10px] font-bold text-slate-500 uppercase block">Total</span>
              <strong className="font-black text-blue-700 font-mono tabular-nums">{formatCurrency(displayTotal)}</strong>
            </div>
          </div>

          <div className="sticky bottom-[76px] md:bottom-3 z-30 -mx-1 sm:mx-0 p-2.5 sm:p-3 rounded-2xl bg-white/95 backdrop-blur-md border border-blue-200/80 shadow-lg shadow-slate-900/10">
            <button
              type="button"
              disabled={loading || loadingShop || paymentMethod === 'none'}
              onClick={() => (paymentMethod === 'razorpay' ? handlePayOnlineRazorpay() : handlePayAtCounter())}
              className="w-full py-3.5 px-6 rounded-xl sm:rounded-2xl font-extrabold text-sm text-white bg-blue-600 hover:bg-blue-700 active:scale-[0.985] shadow-md shadow-blue-600/20 flex items-center justify-center gap-2 transition disabled:opacity-45"
            >
              {loading ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>Processing payment…</span>
                </>
              ) : (
                <>
                  <span>
                    {paymentMethod === 'razorpay'
                      ? `Confirm & Pay Online (${formatCurrency(displayTotal)})`
                      : `Confirm Counter Order (${formatCurrency(displayTotal)})`}
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </div>
        </section>
      </main>
    </div>
  );
}
