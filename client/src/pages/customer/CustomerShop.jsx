import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import CustomerNavbar from '../../components/CustomerNavbar';
import CustomerAuthModal from '../../components/CustomerAuthModal';
import { 
  Printer, Upload, FileText, CheckCircle2, ShieldCheck, Zap, 
  Clock, MapPin, Phone, Layers, Sparkles, CreditCard, ChevronRight, AlertCircle, ArrowLeft
} from 'lucide-react';

export default function CustomerShop() {
  const { shopSlug } = useParams();
  const navigate = useNavigate();

  const [shop, setShop] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Active Tab: 'print' or 'services'
  const [activeTab, setActiveTab] = useState('print');

  // Customer Auth
  const [authModalOpen, setAuthModalOpen] = useState(false);

  // Print Order State
  const [files, setFiles] = useState([]);
  const [pageCount, setPageCount] = useState(1);
  const [copies, setCopies] = useState(1);
  const [colorMode, setColorMode] = useState('bw'); // 'bw' or 'color'
  const [sides, setSides] = useState('single'); // 'single' or 'double'
  const [paperSize, setPaperSize] = useState('A4');
  const [selectedFinishing, setSelectedFinishing] = useState([]);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [notes, setNotes] = useState('');

  // Live Pricing Quote
  const [quote, setQuote] = useState(null);
  const [calculating, setCalculating] = useState(false);

  // Payment Modal
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [currentOrder, setCurrentOrder] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  // Selected Citizen Service
  const [selectedService, setSelectedService] = useState(null);

  // Fetch Shop Info
  useEffect(() => {
    async function fetchShop() {
      try {
        setLoading(true);
        const res = await fetch(`/api/shops/${shopSlug || 'smart-printing'}`);
        const data = await res.json();
        if (data.success) {
          setShop(data.data);
        } else {
          setError(data.message || 'Shop not found');
        }
      } catch (err) {
        setError('Failed to connect to PrintOnlineQR server.');
      } finally {
        setLoading(false);
      }
    }
    fetchShop();

    // Auto-populate from logged in customer
    const saved = localStorage.getItem('printonlineqr_customer');
    if (saved) {
      try {
        const c = JSON.parse(saved);
        setCustomerName(c.name || '');
        setCustomerPhone(c.phone || '');
      } catch (e) {}
    }
  }, [shopSlug]);

  // Recalculate price whenever print options change
  useEffect(() => {
    if (!shop) return;

    async function recalculate() {
      setCalculating(true);
      try {
        const res = await fetch('/api/orders/calculate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            shop_id: shop.id,
            page_count: pageCount,
            copies,
            color_mode: colorMode,
            sides,
            paper_size: paperSize,
            finishing: selectedFinishing
          })
        });
        const data = await res.json();
        if (data.success) {
          setQuote(data.data);
        }
      } catch (err) {
        console.error('Calculation error:', err);
      } finally {
        setCalculating(false);
      }
    }

    recalculate();
  }, [shop, pageCount, copies, colorMode, sides, paperSize, selectedFinishing]);

  // Handle File Upload
  const handleFileChange = (e) => {
    const selected = Array.from(e.target.files);
    if (selected.length === 0) return;
    setFiles(selected);

    // Rough page count heuristic (adjusted by user)
    const estimatedPages = selected.reduce((sum, f) => {
      if (f.name.endsWith('.pdf')) {
        return sum + Math.max(1, Math.round(f.size / (150 * 1024)));
      }
      return sum + 1;
    }, 0);

    setPageCount(Math.min(estimatedPages, 100));
  };

  const toggleFinishing = (key) => {
    setSelectedFinishing(prev => 
      prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key]
    );
  };

  // Submit Order & Open Payment
  const handleProceedToPayment = async (e) => {
    e.preventDefault();
    if (activeTab === 'print' && files.length === 0) {
      alert('Please upload at least one document or photo to print.');
      return;
    }

    setSubmitting(true);
    try {
      const formData = new FormData();
      formData.append('shop_id', shop.id);
      formData.append('customer_name', customerName || 'Walk-in Customer');
      formData.append('customer_phone', customerPhone || '');
      formData.append('type', activeTab);

      if (activeTab === 'print') {
        files.forEach(f => formData.append('files', f));
        formData.append('page_count', pageCount);
        formData.append('copies', copies);
        formData.append('color_mode', colorMode);
        formData.append('sides', sides);
        formData.append('paper_size', paperSize);
        formData.append('finishing', JSON.stringify(selectedFinishing));
        formData.append('notes', notes);
      } else if (activeTab === 'service' && selectedService) {
        files.forEach(f => formData.append('files', f));
        formData.append('service_id', selectedService.id);
        formData.append('notes', notes);
      }

      const res = await fetch('/api/orders/create', {
        method: 'POST',
        body: formData
      });

      const data = await res.json();
      if (data.success) {
        // Keep the one-time tracking bearer token returned with order creation.
        // The payment confirmation response intentionally contains only safe order data.
        setCurrentOrder({ ...data.data, trackingToken: data.trackingToken || '' });
        setShowPaymentModal(true);
      } else {
        alert(data.message || 'Order creation failed.');
      }
    } catch (err) {
      alert('Network error while creating order.');
    } finally {
      setSubmitting(false);
    }
  };

  // Complete Payment (Simulated UPI or Cash)
  const handleConfirmPayment = async (method) => {
    if (!currentOrder) return;
    try {
      const res = await fetch(`/api/orders/${currentOrder.id}/pay`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          payment_method: method,
          transaction_id: method === 'upi' ? `UPI_${Date.now()}` : 'CASH_COUNTER'
        })
      });

      const data = await res.json();
      if (data.success) {
        const tok = data.trackingToken || data.data?.tracking_token || currentOrder.trackingToken || '';
        if (tok) {
          try {
            sessionStorage.setItem(`printnest_track_${currentOrder.id}`, tok);
            localStorage.setItem(`printnest_track_${currentOrder.id}`, tok);
          } catch (_) {}
        }
        navigate(`/shop/${shop.slug}/track/${currentOrder.id}${tok ? `?token=${encodeURIComponent(tok)}` : ''}`, {
          state: tok ? { trackingToken: tok } : undefined
        });
      }
    } catch (err) {
      alert('Payment confirmation error.');
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-500">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 border-4 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
          <p className="text-xs font-bold tracking-wide">Connecting to Shop...</p>
        </div>
      </div>
    );
  }

  if (error || !shop) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 p-4">
        <div className="brand-card p-8 rounded-2xl max-w-md w-full text-center">
          <AlertCircle className="w-12 h-12 text-red-500 mx-auto mb-3" />
          <h2 className="text-xl font-bold text-slate-900 mb-2">Shop Offline or Not Found</h2>
          <p className="text-slate-500 text-xs mb-6">{error || "Please scan a valid PrintOnlineQR counter QR code."}</p>
          <button 
            onClick={() => navigate('/')}
            className="btn-primary w-full text-xs"
          >
            Go to Platform Homepage
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col text-slate-800 pb-20">
      <CustomerNavbar shop={shop} onOpenAuth={() => setAuthModalOpen(true)} />

      {/* Main Container */}
      <main className="max-w-2xl w-full mx-auto px-4 pt-6 flex-1">
        {/* Hero Banner */}
        <div className="text-center mb-6">
          <div className="brand-badge mb-2">
            ⚡ Fast & Easy Online Printing
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold text-slate-900 tracking-tight leading-tight">
            Print smarter.<br /><span className="text-blue-600">Skip the counter queue.</span>
          </h1>
          <p className="text-xs text-slate-500 mt-2 max-w-sm mx-auto">
            Upload documents, choose print options, pay online and collect at {shop.name}.
          </p>
        </div>

        {/* Tab Toggle: Print vs Services */}
        <div className="flex p-1 bg-white border border-slate-200 rounded-xl mb-6 shadow-sm">
          <button
            onClick={() => { setActiveTab('print'); setSelectedService(null); }}
            className={`flex-1 py-2.5 rounded-lg text-xs font-bold flex items-center justify-center gap-2 transition ${
              activeTab === 'print'
                ? 'bg-blue-600 text-white shadow-brand'
                : 'text-slate-600 hover:text-blue-600'
            }`}
          >
            <Printer className="w-4 h-4" />
            Upload & Print Documents
          </button>
          <button
            onClick={() => setActiveTab('services')}
            className={`flex-1 py-2.5 rounded-lg text-xs font-bold flex items-center justify-center gap-2 transition ${
              activeTab === 'services'
                ? 'bg-blue-600 text-white shadow-brand'
                : 'text-slate-600 hover:text-blue-600'
            }`}
          >
            <Sparkles className="w-4 h-4" />
            Government & ID Services
          </button>
        </div>

        {/* TAB 1: PRINT DOCUMENTS */}
        {activeTab === 'print' && (
          <form onSubmit={handleProceedToPayment} className="space-y-5">
            {/* 1. File Upload Dropzone */}
            <div className="brand-card p-6 border-dashed border-2 border-blue-300 hover:border-blue-600 bg-white transition cursor-pointer">
              <input
                type="file"
                id="file-upload"
                multiple
                accept=".pdf,.doc,.docx,.png,.jpg,.jpeg"
                onChange={handleFileChange}
                className="hidden"
              />
              <label htmlFor="file-upload" className="cursor-pointer flex flex-col items-center text-center">
                <div className="w-14 h-14 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mb-3 shadow-brand">
                  <Upload className="w-7 h-7" />
                </div>
                <h3 className="text-sm font-bold text-slate-900 mb-1">
                  {files.length > 0 ? `${files.length} document(s) attached` : 'Click to select or drop files here'}
                </h3>
                <p className="text-xs text-slate-500 max-w-xs">
                  PDF, Word, or Photo documents. Instant automatic hardware printing upon payment.
                </p>

                {files.length > 0 && (
                  <div className="mt-3 inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-blue-50 text-xs text-blue-700 font-mono font-bold border border-blue-200">
                    <FileText className="w-3.5 h-3.5" />
                    {files.map(f => f.name).join(', ')}
                  </div>
                )}
              </label>
            </div>

            {/* 2. Page & Copy Counters */}
            <div className="grid grid-cols-2 gap-3">
              <div className="brand-card p-4">
                <label className="text-xs font-bold text-slate-500 block mb-1.5 uppercase font-mono">Number of Pages</label>
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => setPageCount(p => Math.max(1, p - 1))}
                    className="w-8 h-8 rounded-lg bg-slate-100 text-slate-700 font-bold flex items-center justify-center hover:bg-slate-200 transition"
                  >
                    -
                  </button>
                  <span className="text-lg font-mono font-black text-slate-900">{pageCount}</span>
                  <button
                    type="button"
                    onClick={() => setPageCount(p => p + 1)}
                    className="w-8 h-8 rounded-lg bg-slate-100 text-slate-700 font-bold flex items-center justify-center hover:bg-slate-200 transition"
                  >
                    +
                  </button>
                </div>
              </div>

              <div className="brand-card p-4">
                <label className="text-xs font-bold text-slate-500 block mb-1.5 uppercase font-mono">Number of Copies</label>
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => setCopies(c => Math.max(1, c - 1))}
                    className="w-8 h-8 rounded-lg bg-slate-100 text-slate-700 font-bold flex items-center justify-center hover:bg-slate-200 transition"
                  >
                    -
                  </button>
                  <span className="text-lg font-mono font-black text-slate-900">{copies}</span>
                  <button
                    type="button"
                    onClick={() => setCopies(c => c + 1)}
                    className="w-8 h-8 rounded-lg bg-slate-100 text-slate-700 font-bold flex items-center justify-center hover:bg-slate-200 transition"
                  >
                    +
                  </button>
                </div>
              </div>
            </div>

            {/* 3. Color Mode & Print Sides */}
            <div className="brand-card p-5 space-y-4">
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-2">Print Color Mode</label>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setColorMode('bw')}
                    className={`py-2.5 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 transition ${
                      colorMode === 'bw'
                        ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                        : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <span className="w-2.5 h-2.5 rounded-full bg-slate-400"></span>
                    Black & White (₹{shop.pricing?.bw_single}/page)
                  </button>

                  <button
                    type="button"
                    onClick={() => setColorMode('color')}
                    className={`py-2.5 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 transition ${
                      colorMode === 'color'
                        ? 'bg-blue-600 text-white border-blue-600 shadow-brand'
                        : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <span className="w-2.5 h-2.5 rounded-full bg-yellow-400"></span>
                    Full Color (₹{shop.pricing?.color_single}/page)
                  </button>
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-2">Print Sides</label>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setSides('single')}
                    className={`py-2 px-3 rounded-xl border text-xs font-bold transition ${
                      sides === 'single'
                        ? 'bg-blue-50 text-blue-700 border-blue-300'
                        : 'bg-white text-slate-600 border-slate-200'
                    }`}
                  >
                    Single-Sided
                  </button>

                  <button
                    type="button"
                    onClick={() => setSides('double')}
                    className={`py-2 px-3 rounded-xl border text-xs font-bold transition ${
                      sides === 'double'
                        ? 'bg-blue-50 text-blue-700 border-blue-300'
                        : 'bg-white text-slate-600 border-slate-200'
                    }`}
                  >
                    Back-to-Back (Duplex)
                  </button>
                </div>
              </div>
            </div>

            {/* 4. Customer Details */}
            <div className="brand-card p-5 space-y-3">
              <label className="text-xs font-bold text-slate-700 block">Customer Pickup Details</label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  placeholder="Your Name (for order bill)"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 focus:bg-white focus:outline-none focus:border-blue-500"
                />
                <input
                  type="tel"
                  placeholder="Mobile Phone (for pickup SMS)"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  className="bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 focus:bg-white focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>

            {/* Live Pricing Breakdown Bar */}
            {quote && (
              <div className="brand-card p-5 bg-gradient-to-br from-white to-blue-50/60 border-blue-200 shadow-brand">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold text-slate-500 uppercase font-mono">Calculated Total</span>
                  <div className="text-right">
                    <span className="text-3xl font-black font-mono text-blue-700">
                      ₹{quote.finalTotal}
                    </span>
                  </div>
                </div>

                <div className="text-[11px] text-slate-500 flex flex-wrap gap-x-3 gap-y-1 pt-2 border-t border-slate-100 font-mono">
                  <span>{quote.totalImpressions} page impressions</span>
                  <span>•</span>
                  <span>Rate: ₹{quote.effectivePerPageRate}/page</span>
                  {quote.discountAmount > 0 && (
                    <span className="text-emerald-600 font-bold">• Bulk Saved: ₹{quote.discountAmount}</span>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="btn-primary w-full mt-4 text-sm"
                >
                  <CreditCard className="w-4 h-4" />
                  {submitting ? 'Preparing Order...' : `Proceed to Pay ₹${quote.finalTotal}`}
                </button>
              </div>
            )}
          </form>
        )}

        {/* TAB 2: GOVERNMENT & ID SERVICES */}
        {activeTab === 'services' && (
          <div className="space-y-4">
            <p className="text-xs text-slate-500">
              Select any document service below to submit your application directly to the shop counter.
            </p>

            <div className="grid grid-cols-1 gap-3">
              {(shop.services || []).map((srv) => (
                <div
                  key={srv.id}
                  onClick={() => {
                    setSelectedService(srv);
                    setQuote({ finalTotal: srv.price });
                  }}
                  className={`brand-card p-4 cursor-pointer border transition flex items-center justify-between ${
                    selectedService?.id === srv.id
                      ? 'border-blue-600 bg-blue-50/60 shadow-brand'
                      : 'hover:border-slate-300'
                  }`}
                >
                  <div>
                    <span className="text-[10px] font-mono font-bold text-blue-700 bg-blue-50 px-2.5 py-0.5 rounded-full border border-blue-200">
                      {srv.category}
                    </span>
                    <h4 className="text-sm font-bold text-slate-900 mt-1">{srv.name}</h4>
                    <p className="text-xs text-slate-500 flex items-center gap-1.5 mt-0.5">
                      <Clock className="w-3 h-3 text-slate-400" />
                      Turnaround: {srv.turnaround}
                    </p>
                  </div>
                  <div className="text-right">
                    <span className="text-lg font-black font-mono text-blue-700">₹{srv.price}</span>
                    <ChevronRight className="w-4 h-4 text-slate-400 ml-auto mt-1" />
                  </div>
                </div>
              ))}
            </div>

            {selectedService && (
              <form onSubmit={handleProceedToPayment} className="brand-card p-5 space-y-3 mt-4 border-blue-300">
                <h4 className="text-xs font-bold text-slate-900">Apply for: {selectedService.name}</h4>
                <input
                  type="text"
                  required
                  placeholder="Applicant Full Name"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 focus:bg-white focus:outline-none focus:border-blue-500"
                />
                <input
                  type="tel"
                  required
                  placeholder="Mobile Phone Number"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 focus:bg-white focus:outline-none focus:border-blue-500"
                />
                <div>
                  <label className="text-[11px] text-slate-500 block mb-1 font-bold">Attach Supporting Document (PDF / Photo)</label>
                  <input
                    type="file"
                    onChange={handleFileChange}
                    className="text-xs text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:bg-blue-50 file:text-blue-700 cursor-pointer"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="btn-primary w-full text-xs"
                >
                  <CreditCard className="w-4 h-4" />
                  {submitting ? 'Submitting Request...' : `Submit & Pay ₹${selectedService.price}`}
                </button>
              </form>
            )}
          </div>
        )}
      </main>

      {/* PAYMENT MODAL (UPI & CASH) */}
      {showPaymentModal && currentOrder && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white max-w-sm w-full p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-modal relative text-center">
            <button
              onClick={() => setShowPaymentModal(false)}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-700 text-sm font-bold"
            >
              ✕
            </button>

            <span className="brand-badge text-[11px]">
              Order #{currentOrder.id}
            </span>
            <h3 className="text-xl font-black text-slate-900 mt-2">Scan & Pay via UPI</h3>
            <p className="text-xs text-slate-500 mt-0.5">GPay • PhonePe • Paytm • Any Bank App</p>

            {/* Simulated Dynamic UPI QR */}
            <div className="bg-white p-4 border border-slate-200 rounded-2xl mx-auto w-48 h-48 flex items-center justify-center shadow-sm my-4">
              <div className="text-center text-slate-900">
                <svg className="w-40 h-40 mx-auto text-slate-900" viewBox="0 0 100 100" fill="currentColor">
                  <path d="M0,0 h30 v30 h-30 z M10,10 h10 v10 h-10 z M70,0 h30 v30 h-30 z M80,10 h10 v10 h-10 z M0,70 h30 v30 h-30 z M10,80 h10 v10 h-10 z M40,10 h20 v10 h-20 z M40,40 h20 v20 h-20 z M10,40 h10 v20 h-10 z M70,50 h10 v10 h-10 z M80,70 h20 v10 h-20 z M60,80 h10 v20 h-10 z M80,90 h20 v10 h-20 z" />
                </svg>
                <span className="text-[11px] font-bold tracking-wider block mt-1 text-blue-700 font-mono">
                  UPI: ₹{currentOrder.pricing_breakdown?.total_amount}
                </span>
              </div>
            </div>

            <div className="space-y-2">
              <button
                onClick={() => handleConfirmPayment('upi')}
                className="btn-primary w-full text-xs shadow-brand"
              >
                <Zap className="w-4 h-4" />
                I Have Paid via UPI (Auto Print)
              </button>

              <button
                onClick={() => handleConfirmPayment('cash')}
                className="btn-secondary w-full text-xs"
              >
                Pay Cash at Counter
              </button>
            </div>

            <p className="text-[10px] text-slate-400 text-center mt-4">
              🔒 100% Privacy: Files are securely spooled to the printer and deleted automatically after print completion.
            </p>
          </div>
        </div>
      )}

      <CustomerAuthModal
        isOpen={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={(c) => { setCustomerName(c.name); setCustomerPhone(c.phone); }}
      />
    </div>
  );
}
