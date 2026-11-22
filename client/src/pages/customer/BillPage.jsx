import React, { useMemo, useState, useEffect } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import CustomerNavbar from '../../components/CustomerNavbar';
import CustomerAuthModal from '../../components/CustomerAuthModal';
import { calculateFilePrice, createDefaultSettings, formatCurrency, getFileName } from '../../utils/order';

function readableRange(settings) {
  if (settings.pageRange === 'all') return 'All pages';
  if (settings.pageRange === 'custom') return settings.pageRangeInput ? `Pages ${settings.pageRangeInput}` : 'Custom range';
  return settings.pageRange;
}

export default function BillPage() {
  const { shopSlug } = useParams();
  const location = useLocation();
  const navigate = useNavigate();

  const [shop, setShop] = useState(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [submittingCash, setSubmittingCash] = useState(false);
  const [customerName, setCustomerName] = useState(() => {
    try { return JSON.parse(localStorage.getItem('printonlineqr_customer'))?.name || ''; } catch { return ''; }
  });
  const [customerPhone, setCustomerPhone] = useState(() => {
    try { return JSON.parse(localStorage.getItem('printonlineqr_customer'))?.phone || ''; } catch { return ''; }
  });

  useEffect(() => {
    fetch(`/api/shops/${shopSlug || 'smart-printing'}`)
      .then((res) => res.json())
      .then((data) => {
        if (data.success) setShop(data.data);
      })
      .catch(console.error);
  }, [shopSlug]);

  const files = location.state?.files || [];
  const jobId = location.state?.jobId || `JOB-${Date.now().toString(36).toUpperCase()}`;
  const initialQuote = location.state?.quote || null;
  const [serverQuote, setServerQuote] = useState(initialQuote);

  const orderFiles = useMemo(() => files.map((file) => ({
    ...file,
    settings: { ...createDefaultSettings(), ...file.settings },
  })), [files]);

  const calculations = useMemo(() => {
    return orderFiles.map((file, idx) => {
      const fallback = calculateFilePrice(file, file.settings, shop?.pricing);
      if (serverQuote?.items?.[idx]) {
        const item = serverQuote.items[idx];
        return {
          ...fallback,
          count: item.selectedPages ?? item.count ?? fallback.count,
          billableUnits: item.billableUnits ?? item.billableSheets ?? fallback.billableUnits,
          billableSheets: item.billableSheets ?? item.billableUnits ?? fallback.billableSheets,
          pricePerUnit: item.pricePerUnit ?? fallback.pricePerUnit,
          total: item.total ?? fallback.total,
          calculation: item.calculation || fallback.calculation,
        };
      }
      return fallback;
    });
  }, [orderFiles, serverQuote, shop]);

  useEffect(() => {
    if (!initialQuote && files.length > 0 && shop) {
      fetch('/api/orders/quote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          shopId: shop.id,
          shopSlug: shopSlug || 'smart-printing',
          files: orderFiles.map((f) => ({
            storedName: f.storedName,
            originalName: f.originalName,
            pages: f.pages,
            settings: f.settings,
          })),
        }),
      })
        .then((r) => r.json())
        .then((d) => {
          if (d.success) setServerQuote(d.quote || d.data);
        })
        .catch(console.error);
    }
  }, [shop, initialQuote, files.length, orderFiles, shopSlug]);

  if (files.length === 0) {
    return (
      <div className="bill-page empty-state-page pb-24 md:pb-8">
        <CustomerNavbar shop={shop} onOpenAuth={() => setAuthModalOpen(true)} />
        <main className="empty-state mt-12 text-center max-w-md mx-auto p-8 brand-card">
          <div className="w-14 h-14 bg-amber-50 text-amber-600 rounded-2xl flex items-center justify-center mx-auto mb-4 text-2xl">
            ⚠️
          </div>
          <h1 className="text-xl font-extrabold text-slate-900 mb-2">No order to review</h1>
          <p className="text-sm text-slate-600 mb-6">Your order details are not available. Please upload documents and start again.</p>
          <button className="continue-button w-full" onClick={() => navigate(`/shop/${shopSlug || 'smart-printing'}/upload`)}>
            Upload documents
          </button>
        </main>
      </div>
    );
  }

  const subtotal = serverQuote?.total ?? calculations.reduce((sum, c) => sum + c.total, 0);
  const selectedPages = serverQuote?.totalPages ?? calculations.reduce((sum, c) => sum + c.count, 0);

  // One-click cash order creation (dispatches order directly to connected shop admin counter)
  const handleCashOrder = async () => {
    try {
      setSubmittingCash(true);
      const savedCustomer = (() => {
        try { return JSON.parse(localStorage.getItem('printonlineqr_customer')); } catch { return null; }
      })();
      const token = localStorage.getItem('printonlineqr_customer_token');
      const headers = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const res = await fetch('/api/orders', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          shopId: shop?.id || shopSlug,
          shopSlug: shopSlug || 'smart-printing',
          jobId,
          customer_name: customerName || savedCustomer?.name || 'Walk-in Customer',
          customer_phone: customerPhone || savedCustomer?.phone || '',
          customer_email: savedCustomer?.email || '',
          customer_id: savedCustomer?.id || undefined,
          paymentMethod: 'cash',
          files: orderFiles.map((f) => ({
            storedName: f.storedName,
            originalName: f.originalName,
            pages: f.pages,
            settings: f.settings,
          })),
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to submit counter order.');
      }

      navigate(`/shop/${shopSlug || 'smart-printing'}/payment-success`, {
        state: {
          cashPending: true,
          paymentStatus: 'pay_at_counter',
          files: orderFiles,
          total: subtotal,
          totalPages: selectedPages,
          jobId: data.orderId || jobId,
          orderNumber: data.orderNumber || data.orderId || jobId,
        },
      });
    } catch (err) {
      console.error('Counter order error:', err);
      window.alert(err.message || 'Could not process cash order. Please try again.');
    } finally {
      setSubmittingCash(false);
    }
  };

  // Navigate to online UPI payment screen
  const handleProceedToUpi = () => {
    const paymentOrderData = {
      shopId: shop?.id || shopSlug,
      shopSlug: shopSlug || 'smart-printing',
      jobId,
      files: orderFiles,
      quote: serverQuote,
      total: subtotal,
      totalPages: selectedPages,
    };
    navigate(`/shop/${shopSlug || 'smart-printing'}/payment`, { state: paymentOrderData });
  };

  return (
    <div className="bill-page pb-24 md:pb-12 bg-slate-50 min-h-screen">
      <CustomerNavbar shop={shop} onOpenAuth={() => setAuthModalOpen(true)} />
      <CustomerAuthModal isOpen={authModalOpen} onClose={() => setAuthModalOpen(false)} />

      <main className="bill-container max-w-2xl mx-auto px-4 pt-4">
        {/* Navigation & Stepper */}
        <div className="flex items-center justify-between mb-3">
          <button
            type="button"
            className="back-button inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-blue-600"
            onClick={() => navigate(-1)}
          >
            ← Back to Print Settings
          </button>
          <div className="brand-badge text-xs font-bold">
            Step 3 of 3 · Bill &amp; Payment Review
          </div>
        </div>

        {/* ── Official Bill Preview Receipt Card ── */}
        <div className="bill-card brand-card bg-white border border-slate-200/90 rounded-2xl p-5 md:p-6 shadow-sm mb-4">
          {/* Receipt Top Header */}
          <div className="bill-receipt-header flex items-start justify-between pb-4 border-b border-slate-100 mb-4">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <span className="text-xl">🧾</span>
                <h1 className="text-xl font-black text-slate-900 tracking-tight">Print Order Bill Preview</h1>
              </div>
              <p className="text-xs text-slate-500">
                Shop: <strong className="text-slate-800">{shop?.name || 'Smart Printing'}</strong>
                {shop?.city ? ` · ${shop.city}` : ''}
              </p>
              {shop?.phone && (
                <p className="text-[11px] text-slate-400">Phone: {shop.phone}</p>
              )}
            </div>
            <div className="text-right">
              <span className="text-[11px] font-mono text-slate-400 block">Ref: #{jobId.slice(0, 12)}</span>
              <span className="text-[10px] text-slate-400 block">{new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
            </div>
          </div>

          {/* Customer Details Inputs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4 p-3 rounded-xl bg-slate-50 border border-slate-200/70">
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Customer Name (Optional)</label>
              <input
                type="text"
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-semibold text-slate-900 bg-white focus:outline-none focus:border-blue-600"
                placeholder="Walk-in Customer"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">WhatsApp / Phone (For SMS Updates)</label>
              <input
                type="tel"
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-semibold text-slate-900 bg-white focus:outline-none focus:border-blue-600"
                placeholder="e.g. 9876543210"
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
              />
            </div>
          </div>

          {/* Document Breakdown */}
          <div className="space-y-3 mb-5">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-400">
              Document Print Details ({orderFiles.length})
            </h2>

            {orderFiles.map((file, index) => {
              const settings = file.settings;
              const calculation = calculations[index] || {};
              const isXerox = settings.printType === 'xerox';

              return (
                <section
                  className="bill-file-breakdown p-3.5 rounded-xl bg-slate-50/80 border border-slate-200/80"
                  key={file.id || `${file.storedName}-${index}`}
                >
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                      Doc {index + 1} · {settings.paperSize} · {isXerox ? 'Xerox' : 'Printer'}
                    </span>
                    <strong className="text-sm font-black text-blue-600">
                      {formatCurrency(calculation.total)}
                    </strong>
                  </div>

                  <h3 className="text-xs font-bold text-slate-900 truncate mb-1">
                    {getFileName(file)}
                  </h3>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[11px] py-1.5 border-t border-b border-slate-200/60 my-1.5 text-slate-600">
                    <div><span className="text-slate-400">Color:</span> <strong className="text-slate-700">{isXerox ? 'B&W' : settings.color === 'color' ? 'Color' : 'B&W'}</strong></div>
                    <div><span className="text-slate-400">Sides:</span> <strong className="text-slate-700">{settings.sides === 'double' ? 'Double' : 'Single'}</strong></div>
                    <div><span className="text-slate-400">Copies:</span> <strong className="text-slate-700">{settings.copies}</strong></div>
                    <div><span className="text-slate-400">Sheets:</span> <strong className="text-slate-700">{calculation.billableSheets || 1}</strong></div>
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-slate-500 pt-0.5">
                    <span>Formula:</span>
                    <strong className="text-slate-700 font-mono">
                      {calculation.calculation || `${calculation.billableSheets} sheets × ${calculation.copies} copies × ${formatCurrency(calculation.pricePerUnit)}`}
                    </strong>
                  </div>
                </section>
              );
            })}
          </div>

          {/* Pricing Summary Box */}
          <section className="bill-price p-3.5 rounded-xl bg-blue-50/70 border border-blue-100 space-y-1.5 mb-5">
            <div className="flex justify-between text-xs text-slate-600">
              <span>Total Printable Pages</span>
              <strong className="text-slate-800">{selectedPages} pages</strong>
            </div>
            <div className="flex justify-between text-xs text-slate-600">
              <span>Convenience Fee</span>
              <strong className="text-emerald-600 font-bold">FREE (₹0.00)</strong>
            </div>
            <div className="flex justify-between items-baseline pt-2 border-t border-blue-200">
              <span className="text-sm font-extrabold text-slate-900">Total Payable Amount</span>
              <strong className="text-2xl font-black text-blue-600">{formatCurrency(subtotal)}</strong>
            </div>
          </section>

          {/* Payment Selection & Creation Cards */}
          <div className="space-y-3">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-400">
              Choose Payment Method
            </h2>

            {/* Option 1: Pay Cash at Shop Counter */}
            <div className="p-3.5 rounded-xl border-2 border-slate-200 hover:border-blue-600 bg-white transition-all flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="text-2xl">💵</span>
                <div>
                  <h3 className="text-xs font-extrabold text-slate-900">Pay Cash at Counter</h3>
                  <p className="text-[11px] text-slate-500">
                    Immediately queues your print job. Pay {formatCurrency(subtotal)} cash when collecting at counter.
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="px-4 py-2.5 rounded-lg text-xs font-extrabold text-white bg-blue-600 hover:bg-blue-700 shadow-sm whitespace-nowrap transition-all disabled:opacity-50"
                disabled={submittingCash}
                onClick={handleCashOrder}
              >
                {submittingCash ? 'Queueing…' : 'Order & Pay at Counter →'}
              </button>
            </div>

            {/* Option 2: Pay via UPI QR */}
            <div className="p-3.5 rounded-xl border-2 border-slate-200 hover:border-emerald-600 bg-white transition-all flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="text-2xl">📱</span>
                <div>
                  <h3 className="text-xs font-extrabold text-slate-900">Pay Online via UPI</h3>
                  <p className="text-[11px] text-slate-500">
                    Instant scan &amp; pay via Google Pay, PhonePe, Paytm, or BHIM UPI QR.
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="px-4 py-2.5 rounded-lg text-xs font-extrabold text-white bg-emerald-600 hover:bg-emerald-700 shadow-sm whitespace-nowrap transition-all"
                onClick={handleProceedToUpi}
              >
                Pay with UPI QR →
              </button>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
