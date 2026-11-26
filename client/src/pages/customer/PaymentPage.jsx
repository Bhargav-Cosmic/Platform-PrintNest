import React, { useState, useEffect } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import CustomerNavbar from '../../components/CustomerNavbar';
import CustomerAuthModal from '../../components/CustomerAuthModal';
import { formatCurrency } from '../../utils/order';

export default function PaymentPage() {
  const { shopSlug } = useParams();
  const location = useLocation();
  const navigate = useNavigate();

  const [shop, setShop] = useState(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [paymentError, setPaymentError] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('upi'); // 'upi' or 'cash'

  const [customerName, setCustomerName] = useState(() => {
    try { return JSON.parse(localStorage.getItem('printonlineqr_customer'))?.name || ''; } catch { return ''; }
  });
  const [customerPhone, setCustomerPhone] = useState(() => {
    try { return JSON.parse(localStorage.getItem('printonlineqr_customer'))?.phone || ''; } catch { return ''; }
  });

  useEffect(() => {
    fetch(`/api/shops/${shopSlug || 'smart-printing'}`)
      .then(res => res.json())
      .then(data => {
        if (data.success) setShop(data.data);
      })
      .catch(console.error);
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

  // Shop UPI details
  const shopUpi = shop?.settings?.upi_id || '9876543210@upi';
  const shopNameEncoded = encodeURIComponent(shop?.name || 'PrintNest Shop');
  const upiUrl = `upi://pay?pa=${shopUpi}&pn=${shopNameEncoded}&am=${displayTotal.toFixed(2)}&cu=INR&tn=Order-${jobId}`;

  const handleSubmitOrder = async (isCash = false) => {
    try {
      setPaymentError('');
      setLoading(true);

      // Canonical /api/orders endpoint with fallback to /api/payment/cash or confirm
      const savedCustomer = (() => {
        try { return JSON.parse(localStorage.getItem('printonlineqr_customer')); } catch { return null; }
      })();
      const token = localStorage.getItem('printonlineqr_customer_token');
      const orderHeaders = { 'Content-Type': 'application/json' };
      if (token) orderHeaders['Authorization'] = `Bearer ${token}`;

      let response = await fetch('/api/orders', {
        method: 'POST',
        headers: orderHeaders,
        body: JSON.stringify({
          shopId: shop?.id || shopSlug,
          shopSlug: shopSlug || 'smart-printing',
          jobId,
          customer_name: customerName || savedCustomer?.name || 'Walk-in Customer',
          customer_phone: customerPhone || savedCustomer?.phone || '',
          customer_email: savedCustomer?.email || '',
          customer_id: savedCustomer?.id || undefined,
          paymentMethod: isCash ? 'cash' : 'upi',
          files: files.map((file) => ({
            storedName: file.storedName,
            originalName: file.originalName,
            pages: file.pages,
            settings: file.settings,
          })),
        }),
      });

      if (!response.ok && response.status === 404) {
        // Fallback for transition
        const endpoint = isCash ? '/api/payment/cash' : '/api/payment/confirm';
        response = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            shopId: shop?.id || shopSlug,
            shopSlug: shopSlug || 'smart-printing',
            jobId,
            customer_name: customerName || 'Walk-in Customer',
            customer_phone: customerPhone || '',
            paymentMethod: isCash ? 'cash' : 'upi',
            files: files.map((file) => ({
              storedName: file.storedName,
              originalName: file.originalName,
              pages: file.pages,
              settings: file.settings,
            })),
          }),
        });
      }

      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.message || 'Payment processing failed.');
      }

      const createdOrderId = data.orderId || jobId;
      const trackingToken = data.trackingToken || data.data?.tracking_token || '';
      const orderSummary = {
        cashPending: isCash,
        paymentStatus: data.paymentStatus || (isCash ? 'pay_at_counter' : 'pending'),
        files,
        total: Number(data.amount ?? displayTotal),
        totalPages: Number(data.totalPages ?? totalPages),
        jobId: createdOrderId,
        orderNumber: data.orderNumber || createdOrderId,
        trackingToken
      };
      try {
        sessionStorage.setItem('printnest_last_order_summary', JSON.stringify(orderSummary));
        if (trackingToken && createdOrderId) {
          sessionStorage.setItem(`printnest_track_${createdOrderId}`, trackingToken);
          localStorage.setItem(`printnest_track_${createdOrderId}`, trackingToken);
        }
      } catch (_) {}

      navigate(`/shop/${shopSlug || 'smart-printing'}/payment-success`, {
        state: orderSummary,
      });
    } catch (error) {
      console.error('Order creation error:', error);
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
          <span className="status-badge">Secure Payment</span>
          <h1 className="text-2xl font-black mt-2">Complete your payment</h1>
          <p className="text-xs text-slate-500 mb-6">
            Your documents will be sent to <strong>{shop?.name || 'this shop'}</strong>'s print agent immediately upon order confirmation.
          </p>

          {paymentError && (
            <div className="payment-error" role="alert">
              <strong>Order failed</strong>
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

          {/* Payment Method Selector */}
          <div className="mb-6">
            <h3 className="text-xs font-bold uppercase text-slate-500 tracking-wider mb-2">Select Payment Method</h3>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setPaymentMethod('upi')}
                className={`p-3.5 rounded-xl border text-left font-bold text-xs transition ${
                  paymentMethod === 'upi'
                    ? 'border-blue-600 bg-blue-50 text-blue-700 shadow-sm'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                📱 Instant UPI QR
                <span className="block text-[10px] font-normal text-slate-500 mt-1">GPay, PhonePe, Paytm</span>
              </button>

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
            </div>
          </div>

          {/* UPI QR Display */}
          {paymentMethod === 'upi' && (
            <div className="my-6 p-6 rounded-2xl bg-white border-2 border-blue-100 text-center shadow-sm">
              <span className="brand-badge text-[11px] mb-2">Scan & Pay on Mobile</span>
              <div className="my-3 p-3 bg-slate-50 rounded-xl inline-block border border-slate-200">
                <QRCodeSVG value={upiUrl} size={180} level="M" />
              </div>
              <p className="text-xs font-bold text-slate-700">UPI ID: <span className="font-mono text-blue-700">{shopUpi}</span></p>
              <p className="text-[11px] text-slate-400 mt-1">Amount to pay: <strong>{formatCurrency(displayTotal)}</strong></p>
            </div>
          )}

          {/* Cash Payment Notice */}
          {paymentMethod === 'cash' && (
            <div className="my-6 p-5 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
              <strong>Pay at counter before printing starts:</strong>
              <p className="mt-1 text-slate-700">
                Your order will be held in the shop queue. Once you pay <strong>{formatCurrency(displayTotal)}</strong> at the counter and the shop owner marks cash as collected, your job will start printing automatically.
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
            disabled={loading}
            onClick={() => handleSubmitOrder(paymentMethod === 'cash')}
          >
            {loading
              ? 'Sending order to shop print agent…'
              : paymentMethod === 'cash'
              ? `Confirm & Pay at Counter (${formatCurrency(displayTotal)})`
              : `I Have Paid ${formatCurrency(displayTotal)} — Submit Print`}
          </button>

          <button className="bill-back mt-3" onClick={() => navigate(-1)}>
            ← Back to Bill
          </button>
        </div>
      </main>
    </div>
  );
}
