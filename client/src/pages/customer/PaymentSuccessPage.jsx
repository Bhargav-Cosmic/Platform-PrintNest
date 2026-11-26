import React, { useState, useEffect } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import CustomerNavbar from '../../components/CustomerNavbar';
import CustomerAuthModal from '../../components/CustomerAuthModal';
import { formatCurrency } from '../../utils/order';

export default function PaymentSuccessPage() {
  const { shopSlug } = useParams();
  const location = useLocation();
  const navigate = useNavigate();

  const [shop, setShop] = useState(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  useEffect(() => {
    fetch(`/api/shops/${shopSlug || 'smart-printing'}`)
      .then(res => res.json())
      .then(data => {
        if (data.success) setShop(data.data);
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
  const jobId = orderData?.jobId || 'ORD-' + Math.floor(1000 + Math.random() * 9000);
  const trackingToken = orderData?.trackingToken || (() => {
    try { return sessionStorage.getItem(`printnest_track_${jobId}`) || ''; } catch { return ''; }
  })();
  const files = Array.isArray(orderData?.files) ? orderData.files : [];

  return (
    <div className="payment-page pb-24 md:pb-8">
      <CustomerNavbar shop={shop} onOpenAuth={() => setAuthModalOpen(true)} />
      <CustomerAuthModal isOpen={authModalOpen} onClose={() => setAuthModalOpen(false)} />

      <main className="bill-container">
        <div className="bill-card text-center">
          <div className="payment-status-card verified">
            <div className="payment-status-icon">✓</div>
            <h1 className="text-2xl font-black text-slate-900 mt-3">
              {isCash ? 'Order Sent to Counter!' : 'Payment & Order Confirmed!'}
            </h1>
            <p className="text-xs text-slate-600 mt-1 max-w-sm mx-auto">
              {isCash
                ? `Your documents have been dispatched to ${shop?.name || 'the shop'}'s print agent. Please pay ${formatCurrency(total)} upon pickup.`
                : `Your documents have been dispatched to ${shop?.name || 'the shop'}'s print agent for immediate printing.`}
            </p>

            <span className="payment-confirmed-amount text-emerald-700 font-mono font-black my-4 block">
              {formatCurrency(total)}
            </span>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 my-6 text-left">
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                <span className="block text-xs font-bold text-slate-500 uppercase tracking-wide">Order Reference</span>
                <strong className="block mt-1 text-base sm:text-lg font-black font-mono text-slate-900 break-all">#{jobId}</strong>
              </div>
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                <span className="block text-xs font-bold text-slate-500 uppercase tracking-wide">Printable Pages</span>
                <strong className="block mt-1 text-base sm:text-lg font-black text-slate-900">{totalPages} {totalPages === 1 ? 'page' : 'pages'}</strong>
              </div>
            </div>

            <div className="space-y-3">
              <button
                className="continue-button"
                onClick={() => navigate(`/shop/${shopSlug || 'smart-printing'}/track/${jobId}${trackingToken ? `?token=${encodeURIComponent(trackingToken)}` : ''}`, {
                  state: { trackingToken }
                })}
              >
                Track Live Print Status →
              </button>

              <button
                className="bill-back"
                onClick={() => navigate(`/shop/${shopSlug || 'smart-printing'}`)}
              >
                Done / Back to Shop Home
              </button>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
