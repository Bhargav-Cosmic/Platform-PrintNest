import React, { useState, useEffect } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import CustomerNavbar from '../../components/CustomerNavbar';
import CustomerAuthModal from '../../components/CustomerAuthModal';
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
    try { return JSON.parse(localStorage.getItem('printonlineqr_customer'))?.name || ''; } catch { return ''; }
  });
  const [customerPhone, setCustomerPhone] = useState(() => {
    try { return JSON.parse(localStorage.getItem('printonlineqr_customer'))?.phone || ''; } catch { return ''; }
  });

  useEffect(() => {
    setLoadingShop(true);
    fetch(`/api/shops/${shopSlug || 'smart-printing'}`)
      .then(res => res.json())
      .then(data => {
        if (data.success && data.data) {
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
      <div className="payment-page empty-state-page pb-24 md:pb-8">
        <CustomerNavbar shop={shop} onOpenAuth={() => setAuthModalOpen(true)} />
        <main className="empty-state mt-12">
          <h1>Order information is missing.</h1>
          <p>Please return to the bill and continue to payment again.</p>
          <button className="continue-button" onClick={() => navigate(`/shop/${shopSlug || 'smart-printing'}/bill`)}>
            ← Back to Bill
          </button>
        </main>
      </div>
    );
  }

  const { files, totalPages, total, jobId } = orderData;
  const displayTotal = Number(total);

  const gw = shop?.payment_gateway || {};
  const onlineAvailable = Boolean(shop?.accept_online_payments && gw.pay_online_enabled && gw.razorpay_key_id);
  const counterAvailable = shop ? (shop.accept_cash_at_counter !== false) : true;

  const saveTrackingAndNavigate = ({ orderId, orderNumber, trackingToken, cashPending, paymentStatus, serverAmount, serverPages }) => {
    const orderSummary = {
      cashPending,
      paymentStatus,
      files,
      total: Number(serverAmount ?? displayTotal),
      totalPages: Number(serverPages ?? totalPages),
      jobId: orderId,
      orderNumber: orderNumber || orderId,
      trackingToken: trackingToken || ''
    };
    try {
      sessionStorage.setItem('printnest_last_order_summary', JSON.stringify(orderSummary));
      if (trackingToken && orderId) {
        sessionStorage.setItem(`printnest_track_${orderId}`, trackingToken);
        localStorage.setItem(`printnest_track_${orderId}`, trackingToken);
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
      files: files.map((file) => ({
        storedName: file.storedName,
        originalName: file.originalName,
        pages: file.pages,
        settings: file.settings,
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
    <div className="payment-page pb-24 md:pb-8">
      <CustomerNavbar shop={shop} onOpenAuth={() => setAuthModalOpen(true)} />
      <CustomerAuthModal isOpen={authModalOpen} onClose={() => setAuthModalOpen(false)} />

      <main className="bill-container">
        <div className="bill-card">
          <span className="status-badge">Secure Checkout</span>
          <h1 className="text-2xl font-black mt-2">Complete your payment</h1>
          <p className="text-xs text-slate-500 mb-6">
            Print jobs at <strong>{shop?.name || 'this shop'}</strong> start automatically once payment is verified by the gateway or collected at the counter.
          </p>

          {paymentError && (
            <div className="payment-error" role="alert">
              <strong>Payment not completed</strong>
              <span>{paymentError}</span>
              <small>Your documents have not been sent for printing yet.</small>
            </div>
          )}

          {/* Customer Details */}
          <div className="mb-6 p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
            <h3 className="text-xs font-bold uppercase text-slate-500 tracking-wider">Your Details (For Pickup)</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold text-slate-600 block mb-1">Your Name</label>
                <input
                  type="text"
                  placeholder="e.g. Rahul Sharma"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-600 block mb-1">Mobile Number</label>
                <input
                  type="tel"
                  placeholder="e.g. 9876543210"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white"
                />
              </div>
            </div>
          </div>

          {/* Payment Method Selector (Only shows genuinely configured & active methods) */}
          <div className="mb-6">
            <h3 className="text-xs font-bold uppercase text-slate-500 tracking-wider mb-2">Select Payment Method</h3>
            {loadingShop ? (
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-500">
                Checking available payment methods for {shop?.name || 'this shop'}…
              </div>
            ) : !onlineAvailable && !counterAvailable ? (
              <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 font-semibold">
                No payment methods are currently enabled by this shop. Please speak to the shop counter.
              </div>
            ) : (
              <div className={`grid gap-3 ${onlineAvailable && counterAvailable ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'}`}>
                {onlineAvailable && (
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('razorpay')}
                    className={`p-3.5 rounded-xl border text-left font-bold text-xs transition ${
                      paymentMethod === 'razorpay'
                        ? 'border-blue-600 bg-blue-50 text-blue-700 shadow-sm'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    💳 Pay Online (Razorpay{gw.mode === 'test' ? ' — Test Mode' : ''})
                    <span className="block text-[10px] font-normal text-slate-500 mt-1">
                      UPI (GPay, PhonePe, Paytm), Cards & NetBanking
                    </span>
                  </button>
                )}

                {counterAvailable && (
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('cash')}
                    className={`p-3.5 rounded-xl border text-left font-bold text-xs transition ${
                      paymentMethod === 'cash'
                        ? 'border-blue-600 bg-blue-50 text-blue-700 shadow-sm'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    💵 Pay at Counter
                    <span className="block text-[10px] font-normal text-slate-500 mt-1">Cash or Counter UPI</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {paymentMethod === 'razorpay' && onlineAvailable && (
            <div className="my-5 p-4 rounded-2xl bg-blue-50 border border-blue-200 text-xs text-blue-950">
              <strong>Verified Gateway Settlement:</strong>
              <p className="mt-1 text-slate-700">
                Clicking Pay Online opens <strong>{shop?.name}&apos;s</strong> verified Razorpay Checkout. Supports UPI QR/apps, Cards & NetBanking. Printing starts automatically upon verified signature.
              </p>
            </div>
          )}

          {paymentMethod === 'cash' && counterAvailable && (
            <div className="my-5 p-4 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
              <strong>Pay at counter before printing starts:</strong>
              <p className="mt-1 text-slate-700">
                Your order will stay held until you pay <strong>{formatCurrency(displayTotal)}</strong> at the counter and staff mark cash as collected.
              </p>
            </div>
          )}

          {/* Order Summary Recap */}
          <div className="bill-section border-t border-slate-100 pt-4">
            <div className="bill-details">
              <div>
                <span>Documents</span>
                <strong>{files.length}</strong>
              </div>
              <div>
                <span>Selected Pages</span>
                <strong>{totalPages}</strong>
              </div>
              <div>
                <span>Total Amount</span>
                <strong className="text-blue-700">{formatCurrency(displayTotal)}</strong>
              </div>
            </div>
          </div>

          <button
            className="continue-button mt-6"
            disabled={loading || loadingShop || paymentMethod === 'none'}
            onClick={() => (paymentMethod === 'razorpay' ? handlePayOnlineRazorpay() : handlePayAtCounter())}
          >
            {loading
              ? 'Processing payment…'
              : paymentMethod === 'razorpay'
              ? `Pay Online Securely (${formatCurrency(displayTotal)})`
              : `Confirm & Pay at Counter (${formatCurrency(displayTotal)})`}
          </button>

          <button className="bill-back mt-3" onClick={() => navigate(-1)}>
            ← Back to Bill
          </button>
        </div>
      </main>
    </div>
  );
}
