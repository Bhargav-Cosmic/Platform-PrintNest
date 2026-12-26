import React, { useMemo, useState, useEffect, useCallback } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  Banknote, CreditCard, ArrowLeft, ArrowRight, ShieldCheck, RefreshCw,
  Receipt, AlertTriangle, FileText, ShoppingBag, Plus, Minus, Trash2,
  Tag, CheckCircle2, X, ShoppingCart, Search
} from 'lucide-react';
import CustomerNavbar from '../../components/CustomerNavbar';
import CustomerAuthModal from '../../components/CustomerAuthModal';
import CustomerOrderSteps from '../../components/CustomerOrderSteps';
import ProductDetailGalleryModal from '../../components/ProductDetailGalleryModal';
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
  const currentSlug = shopSlug || 'smart-printing';

  const [shop, setShop] = useState(null);
  const [shopProducts, setShopProducts] = useState([]);
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [showAllProducts, setShowAllProducts] = useState(false);
  const [productSearch, setProductSearch] = useState('');
  const [detailProduct, setDetailProduct] = useState(null);
  const [productCart, setProductCart] = useState(() => {
    try {
      const saved = sessionStorage.getItem(`printnest_bill_cart_${currentSlug}`);
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [submittingCash, setSubmittingCash] = useState(false);
  const [submittingOnline, setSubmittingOnline] = useState(false);
  const [paymentError, setPaymentError] = useState('');
  const [showPaymentMethodModal, setShowPaymentMethodModal] = useState(false);
  const [customerName, setCustomerName] = useState(() => {
    try { return JSON.parse(localStorage.getItem('printonlineqr_customer'))?.name || ''; } catch { return ''; }
  });
  const [customerPhone, setCustomerPhone] = useState(() => {
    try { return JSON.parse(localStorage.getItem('printonlineqr_customer'))?.phone || ''; } catch { return ''; }
  });

  // Coupon state
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState(null);
  const [couponError, setCouponError] = useState('');
  const [validatingCoupon, setValidatingCoupon] = useState(false);

  useEffect(() => {
    fetch(`/api/shops/${currentSlug}`)
      .then(async (res) => {
        const ct = res.headers.get('content-type') || '';
        return res.ok && ct.includes('application/json') ? res.json() : null;
      })
      .then((data) => {
        if (data?.success) setShop(data.data);
      })
      .catch(console.error);

    fetch(`/api/products/shop/${currentSlug}`)
      .then(async (res) => {
        const ct = res.headers.get('content-type') || '';
        return res.ok && ct.includes('application/json') ? res.json() : null;
      })
      .then((data) => {
        if (data?.success && Array.isArray(data.data)) {
          setShopProducts(data.data);
        }
      })
      .catch(console.error);
  }, [currentSlug]);

  useEffect(() => {
    try {
      sessionStorage.setItem(`printnest_bill_cart_${currentSlug}`, JSON.stringify(productCart));
    } catch (_) {}
  }, [productCart, currentSlug]);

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
          shopSlug: currentSlug,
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
  }, [shop, initialQuote, files.length, orderFiles, currentSlug]);

  const updateProductQty = (productId, delta) => {
    const prod = shopProducts.find((p) => p.id === productId);
    const maxStock = prod && Number.isFinite(Number(prod.stock)) ? Number(prod.stock) : 99;
    setProductCart((prev) => {
      const curr = prev[productId] || 0;
      const next = curr + delta;
      if (next <= 0) {
        const copy = { ...prev };
        delete copy[productId];
        return copy;
      }
      return { ...prev, [productId]: Math.min(maxStock, next) };
    });
  };

  const productCategories = useMemo(() => {
    const set = new Set(['All']);
    shopProducts.forEach((p) => {
      if (p.category) set.add(p.category.trim());
    });
    return Array.from(set);
  }, [shopProducts]);

  const visibleProducts = useMemo(() => {
    let list = shopProducts.filter((p) => Number(p.stock ?? 1) > 0 && p.available !== false);
    if (selectedCategory !== 'All') {
      list = list.filter((p) => p.category?.trim() === selectedCategory);
    }
    if (showAllProducts && productSearch.trim()) {
      const q = productSearch.trim().toLowerCase();
      list = list.filter(
        (p) =>
          p.name?.toLowerCase().includes(q) ||
          p.description?.toLowerCase().includes(q) ||
          p.category?.toLowerCase().includes(q)
      );
    }
    return list;
  }, [shopProducts, selectedCategory, showAllProducts, productSearch]);

  const initialShowcaseLimit = 4;
  const displayedProducts = useMemo(() => {
    return visibleProducts.slice(0, initialShowcaseLimit);
  }, [visibleProducts]);

  const selectedProductItems = useMemo(() => {
    return Object.entries(productCart)
      .map(([id, qty]) => {
        const prod = shopProducts.find((p) => p.id === id);
        if (!prod || qty <= 0) return null;
        const unitPrice = Number(prod.price) || 0;
        return {
          id: prod.id,
          name: prod.name,
          category: prod.category || 'Stationery',
          price: unitPrice,
          quantity: qty,
          subtotal: Number((unitPrice * qty).toFixed(2)),
          image: prod.image || ''
        };
      })
      .filter(Boolean);
  }, [productCart, shopProducts]);

  const printingSubtotal = Number(serverQuote?.total ?? calculations.reduce((sum, c) => sum + c.total, 0));
  const productSubtotal = Number(selectedProductItems.reduce((sum, item) => sum + item.subtotal, 0).toFixed(2));
  const itemsSubtotal = Number((printingSubtotal + productSubtotal).toFixed(2));
  const selectedPages = serverQuote?.totalPages ?? calculations.reduce((sum, c) => sum + c.count, 0);
  const totalSheets = calculations.reduce((sum, c) => sum + (c.billableSheets || 1), 0);

  const validateAndApplyCoupon = useCallback(async (codeOverride = null) => {
    const targetCode = String(codeOverride !== null ? codeOverride : couponInput).trim().toUpperCase();
    if (!targetCode) {
      setCouponError('Please enter a coupon code.');
      return;
    }
    setValidatingCoupon(true);
    setCouponError('');
    try {
      const res = await fetch('/api/orders/validate-coupon', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          shopId: shop?.id || shopSlug,
          shopSlug: currentSlug,
          couponCode: targetCode,
          printingSubtotal,
          productSubtotal,
          files: orderFiles.map((f) => ({
            storedName: f.storedName,
            originalName: f.originalName,
            pages: f.pages,
            settings: f.settings,
          })),
          products: selectedProductItems.map((p) => ({ id: p.id, quantity: p.quantity })),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setAppliedCoupon(null);
        setCouponError(data.message || 'Invalid coupon code.');
        return;
      }
      setAppliedCoupon(data.data);
      setCouponInput(data.data.coupon.code);
      setCouponError('');
    } catch (err) {
      setCouponError('Unable to validate coupon right now.');
    } finally {
      setValidatingCoupon(false);
    }
  }, [couponInput, shop, shopSlug, currentSlug, printingSubtotal, productSubtotal, orderFiles, selectedProductItems]);

  // Keep applied coupon synced cleanly whenever printing/products subtotals change
  useEffect(() => {
    if (!appliedCoupon?.coupon?.code || files.length === 0) return;
    const code = appliedCoupon.coupon.code;
    const timer = setTimeout(() => {
      void validateAndApplyCoupon(code);
    }, 150);
    return () => clearTimeout(timer);
  }, [printingSubtotal, productSubtotal]);

  if (files.length === 0 && selectedProductItems.length === 0) {
    return (
      <div className="pn-canvas min-h-screen pb-24 md:pb-8 flex flex-col">
        <CustomerNavbar shop={shop} onOpenAuth={() => setAuthModalOpen(true)} />
        <main className="flex-1 flex items-center justify-center p-4">
          <div className="pn-sheet rounded-3xl p-8 max-w-md w-full text-center">
            <div className="w-14 h-14 bg-amber-50 text-amber-600 border border-amber-200 rounded-2xl flex items-center justify-center mx-auto mb-4">
              <AlertTriangle className="w-7 h-7" />
            </div>
            <h1 className="text-xl font-black text-slate-900 mb-2">No order to review</h1>
            <p className="text-xs text-slate-600 mb-6">Your uploaded files are not available in this tab. Upload your documents to start again.</p>
            <button
              type="button"
              className="w-full py-3.5 px-6 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-extrabold transition"
              onClick={() => navigate(`/shop/${currentSlug}/upload`)}
            >
              Upload documents
            </button>
          </div>
        </main>
      </div>
    );
  }

  const couponDiscount = appliedCoupon ? Number(appliedCoupon.discountAmount || 0) : 0;
  const grandTotal = Number(Math.max(0, itemsSubtotal - couponDiscount).toFixed(2));
  const publicCoupons = Array.isArray(shop?.coupons) ? shop.coupons : [];

  const gw = shop?.payment_gateway || {};
  const onlineAvailable = Boolean(shop?.accept_online_payments && gw.pay_online_enabled && gw.razorpay_key_id);
  const counterAvailable = shop ? (shop.accept_cash_at_counter !== false) : true;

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
          shopSlug: currentSlug,
          jobId,
          customer_name: customerName || savedCustomer?.name || 'Walk-in Customer',
          customer_phone: customerPhone || savedCustomer?.phone || '',
          customer_email: savedCustomer?.email || '',
          customer_id: savedCustomer?.id || undefined,
          paymentMethod: 'cash',
          couponCode: appliedCoupon?.coupon?.code || '',
          files: orderFiles.map((f) => ({
            storedName: f.storedName,
            originalName: f.originalName,
            pages: f.pages,
            settings: f.settings,
          })),
          products: selectedProductItems.map((p) => ({
            id: p.id,
            quantity: p.quantity,
          })),
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to submit counter order.');
      }

      const finalOrderId = data.orderId || jobId;
      const finalOrderNumber = data.orderNumber || data.data?.order_number || finalOrderId;
      const trackingToken = data.trackingToken || data.data?.tracking_token || '';
      const orderSummary = {
        cashPending: true,
        paymentStatus: 'pay_at_counter',
        files: orderFiles,
        products: selectedProductItems,
        couponCode: appliedCoupon?.coupon?.code || null,
        couponDiscount,
        total: Number(data.amount ?? grandTotal),
        totalPages: Number(data.totalPages ?? selectedPages),
        jobId: finalOrderId,
        orderNumber: finalOrderNumber,
        trackingToken
      };
      try {
        sessionStorage.setItem('printnest_last_order_summary', JSON.stringify(orderSummary));
        sessionStorage.removeItem(`printnest_bill_cart_${currentSlug}`);
        if (trackingToken && finalOrderId) {
          sessionStorage.setItem(`printnest_track_${finalOrderId}`, trackingToken);
          localStorage.setItem(`printnest_track_${finalOrderId}`, trackingToken);
        }
        if (trackingToken && finalOrderNumber && finalOrderNumber !== finalOrderId) {
          sessionStorage.setItem(`printnest_track_${finalOrderNumber}`, trackingToken);
          localStorage.setItem(`printnest_track_${finalOrderNumber}`, trackingToken);
        }
      } catch (_) {}

      const isProductOnlyOrder = orderFiles.length === 0 && selectedProductItems.length > 0;
      navigate(
        isProductOnlyOrder
          ? `/shop/${currentSlug}/payment-success`
          : `/shop/${currentSlug}/track/${finalOrderId}${trackingToken ? `?token=${encodeURIComponent(trackingToken)}` : ''}`,
        { state: { trackingToken, ...orderSummary, orderSummary } }
      );
    } catch (err) {
      console.error('Counter order error:', err);
      window.alert(err.message || 'Could not process cash order. Please try again.');
    } finally {
      setSubmittingCash(false);
    }
  };

  const handleOnlineRazorpayOrder = async () => {
    try {
      setPaymentError('');
      setSubmittingOnline(true);

      if (typeof window.Razorpay !== 'function') {
        throw new Error('Razorpay checkout script could not load. Please check your connection or use Cash at Counter.');
      }

      const savedCustomer = (() => {
        try { return JSON.parse(localStorage.getItem('printonlineqr_customer')); } catch { return null; }
      })();
      const token = localStorage.getItem('printonlineqr_customer_token');
      const headers = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const createRes = await fetch('/api/payments/checkout/create-order', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          shopId: shop?.id || shopSlug,
          shopSlug: currentSlug,
          jobId,
          customer_name: customerName || savedCustomer?.name || 'Walk-in Customer',
          customer_phone: customerPhone || savedCustomer?.phone || '',
          customer_email: savedCustomer?.email || '',
          customer_id: savedCustomer?.id || undefined,
          paymentMethod: 'razorpay',
          couponCode: appliedCoupon?.coupon?.code || '',
          files: orderFiles.map((f) => ({
            storedName: f.storedName,
            originalName: f.originalName,
            pages: f.pages,
            settings: f.settings,
          })),
          products: selectedProductItems.map((p) => ({
            id: p.id,
            quantity: p.quantity,
          })),
        })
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
          name: customerName || savedCustomer?.name || undefined,
          contact: customerPhone || savedCustomer?.phone || undefined,
          email: savedCustomer?.email || undefined
        },
        theme: { color: '#2563eb' },
        handler: async (response) => {
          try {
            setSubmittingOnline(true);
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
            const finalOrderId = verifyData.orderId || createData.orderId;
            const finalOrderNumber = verifyData.orderNumber || createData.orderNumber || finalOrderId;
            const trackingToken = verifyData.trackingToken || createData.trackingToken || '';
            const orderSummary = {
              cashPending: false,
              paymentStatus: 'paid',
              files: orderFiles,
              products: selectedProductItems,
              couponCode: appliedCoupon?.coupon?.code || null,
              couponDiscount,
              total: Number(createData.amountInr ?? grandTotal),
              totalPages: Number(selectedPages),
              jobId: finalOrderId,
              orderNumber: finalOrderNumber,
              trackingToken
            };
            try {
              sessionStorage.setItem('printnest_last_order_summary', JSON.stringify(orderSummary));
              sessionStorage.removeItem(`printnest_bill_cart_${currentSlug}`);
              if (trackingToken && finalOrderId) {
                sessionStorage.setItem(`printnest_track_${finalOrderId}`, trackingToken);
                localStorage.setItem(`printnest_track_${finalOrderId}`, trackingToken);
              }
              if (trackingToken && finalOrderNumber && finalOrderNumber !== finalOrderId) {
                sessionStorage.setItem(`printnest_track_${finalOrderNumber}`, trackingToken);
                localStorage.setItem(`printnest_track_${finalOrderNumber}`, trackingToken);
              }
            } catch (_) {}
            const isProductOnlyOrder = orderFiles.length === 0 && selectedProductItems.length > 0;
      navigate(
        isProductOnlyOrder
          ? `/shop/${currentSlug}/payment-success`
          : `/shop/${currentSlug}/track/${finalOrderId}${trackingToken ? `?token=${encodeURIComponent(trackingToken)}` : ''}`,
        { state: { trackingToken, ...orderSummary, orderSummary } }
      );
          } catch (verifyErr) {
            setPaymentError(verifyErr.message || 'Could not verify Razorpay signature.');
            setSubmittingOnline(false);
          }
        },
        modal: {
          ondismiss: () => {
            setSubmittingOnline(false);
            setPaymentError('Payment window was closed before completion. Your print job has not been queued.');
          }
        }
      };

      const rzp = new window.Razorpay(options);
      rzp.on('payment.failed', (failEvent) => {
        setSubmittingOnline(false);
        const reason = failEvent?.error?.description || 'Transaction failed at Razorpay.';
        setPaymentError(`${reason} Your documents have NOT been sent for printing.`);
      });
      rzp.open();
    } catch (err) {
      console.error('Online checkout error:', err);
      setPaymentError(err.message || 'Unable to process online payment.');
      setSubmittingOnline(false);
    }
  };

  return (
    <div className="customer-page pn-canvas pb-28 md:pb-12 min-h-screen overflow-x-clip">
      <CustomerNavbar shop={shop} onOpenAuth={() => setAuthModalOpen(true)} />
      <CustomerAuthModal isOpen={authModalOpen} onClose={() => setAuthModalOpen(false)} />

      <main className="max-w-2xl mx-auto px-3 sm:px-4 pt-4 sm:pt-7 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <button
            type="button"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-blue-600 w-fit"
            onClick={() => navigate(-1)}
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to print settings</span>
          </button>
          <div className="sm:flex-1 sm:max-w-[440px]">
            <CustomerOrderSteps currentStep={3} />
          </div>
        </div>

        {/* Checkout Sheet (PrintOnlineQR-inspired layout in PrintNest clean styling) */}
        <article className="pn-sheet pn-enter rounded-3xl p-4 sm:p-6 space-y-4 overflow-x-clip">
          {/* Header */}
          <div className="flex items-start justify-between gap-3">
            <div>
              <h1 className="text-lg sm:text-xl font-black text-slate-900 tracking-tight">
                {shop?.name || 'Smart Printing'}
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">
                Shop {shop?.slug || currentSlug} · Checkout
              </p>
            </div>
            <span className="px-3 py-1 rounded-full bg-blue-50 text-blue-700 border border-blue-200 text-[11px] font-extrabold shrink-0">
              Step 3 of 4
            </span>
          </div>

          {/* 1. Your Documents Card */}
          {orderFiles.length > 0 && (
          <section className="space-y-2">
            <h2 className="text-xs font-extrabold text-slate-700">Your documents</h2>
            <div className="rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-4 space-y-3">
              <div className="space-y-2.5">
                {orderFiles.map((file, index) => {
                  const settings = file.settings;
                  const calculation = calculations[index] || {};
                  const isXerox = settings.printType === 'xerox';
                  const isDouble = settings.sides && settings.sides !== 'single';
                  const pps = Number(settings.pagesPerSheet || 1);

                  return (
                    <div
                      key={file.id || `${file.storedName}-${index}`}
                      className="flex items-start justify-between gap-3"
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-lg bg-blue-50 border border-blue-100 text-blue-600 flex items-center justify-center shrink-0 mt-0.5">
                          <FileText className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <h3 className="text-xs sm:text-sm font-bold text-slate-900 truncate" title={file.originalName}>
                            {getFileName(file)}
                          </h3>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            {calculation.count || file.pages || 1} pages · {settings.copies || 1} {(Number(settings.copies || 1) === 1 ? 'copy' : 'copies')} · {isXerox ? 'Xerox B&W' : settings.color === 'color' ? 'Colour' : 'B/W'}
                            {isDouble ? ' · Double-side' : ''}
                            {pps > 1 ? ` · ${pps}/sheet` : ''}
                          </p>
                        </div>
                      </div>
                      <strong className="text-xs sm:text-sm font-black font-mono text-slate-900 tabular-nums shrink-0">
                        {formatCurrency(calculation.total)}
                      </strong>
                    </div>
                  );
                })}
              </div>

              <div className="border-t border-dashed border-slate-200 pt-2.5 space-y-1">
                <p className="text-[11px] text-slate-500">
                  {orderFiles.length} document{orderFiles.length !== 1 ? 's' : ''} · {selectedPages} total pages ({totalSheets} physical sheet{totalSheets !== 1 ? 's' : ''})
                </p>
                <div className="flex items-center justify-between text-xs sm:text-sm">
                  <strong className="font-extrabold text-slate-900">Printing subtotal</strong>
                  <strong className="font-black font-mono text-slate-900 tabular-nums">{formatCurrency(printingSubtotal)}</strong>
                </div>
              </div>
            </div>
          </section>
          )}

          {/* 2. Add More Products (Main 4 Products + Highlighted Expand Products Button) */}
          {shopProducts.length > 0 && (
            <section className="space-y-3 pt-1">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-slate-100 border border-slate-200 text-slate-700 flex items-center justify-center shrink-0">
                    <ShoppingCart className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="text-xs sm:text-sm font-extrabold text-slate-900 leading-tight">
                      Add more products
                    </h2>
                    <p className="text-[11px] text-slate-500">
                      {visibleProducts.length > initialShowcaseLimit
                        ? `Showing top 4 of ${visibleProducts.length} items`
                        : `${visibleProducts.length} shop item${visibleProducts.length === 1 ? '' : 's'}`}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  data-testid="bill-view-all-products"
                  onClick={() => {
                    setShowAllProducts(true);
                    setSelectedCategory('All');
                    setProductSearch('');
                  }}
                  className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-[11px] sm:text-xs font-extrabold shadow-xs transition shrink-0"
                >
                  Expand Products ({visibleProducts.length})
                </button>
              </div>

              {false && (
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={productSearch}
                    onChange={(e) => setProductSearch(e.target.value)}
                    placeholder="Search stationery, notebooks, binding, pens..."
                    aria-label="Search shop products"
                    className="w-full pl-8 pr-8 py-2 rounded-xl border border-slate-300 bg-white text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                  {productSearch && (
                    <button
                      type="button"
                      onClick={() => setProductSearch('')}
                      aria-label="Clear search"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}

              {productCategories.length > 2 && (
                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 pn-no-scrollbar">
                  {productCategories.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setSelectedCategory(cat)}
                      className={`px-3 py-1 rounded-full text-[11px] font-bold border transition shrink-0 ${
                        selectedCategory === cat
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              )}

              {displayedProducts.length === 0 ? (
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-5 text-center text-xs text-slate-500">
                  No products match your current filter.
                </div>
              ) : (
                <>
                  <div data-testid="bill-products-grid" className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3">
                  {displayedProducts.map((prod) => {
                    const qty = productCart[prod.id] || 0;
                    const galleryCount = Array.isArray(prod.images) ? prod.images.length : (prod.image ? 1 : 0);
                    return (
                      <div
                        key={prod.id}
                        data-testid={`bill-product-card-${prod.id}`}
                        className={`rounded-2xl border p-2 sm:p-2.5 flex flex-col justify-between transition min-w-0 ${
                          qty > 0
                            ? 'border-blue-500 bg-blue-50/35 ring-1 ring-blue-200'
                            : 'border-slate-200 bg-white hover:border-slate-300 shadow-2xs'
                        }`}
                      >
                        <div>
                          <button
                            type="button"
                            onClick={() => setDetailProduct(prod)}
                            className="w-full aspect-square rounded-xl bg-slate-50 border border-slate-200/80 overflow-hidden flex items-center justify-center mb-1.5 relative group cursor-pointer"
                            aria-label={`View details for ${prod.name}`}
                          >
                            {prod.image ? (
                              <img src={prod.image} alt={prod.name} className="w-full h-full object-cover group-hover:scale-105 transition" />
                            ) : (
                              <ShoppingBag className="w-7 h-7 text-slate-300" />
                            )}
                            {galleryCount > 1 && (
                              <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded-md bg-slate-900/75 text-white text-[9px] font-bold">
                                {galleryCount} photos
                              </span>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => setDetailProduct(prod)}
                            className="text-left w-full"
                          >
                            <h3 className="text-[10.5px] sm:text-xs font-bold text-slate-900 line-clamp-2 leading-tight hover:text-blue-700" title={prod.name}>
                              {prod.name}
                            </h3>
                          </button>
                        </div>

                        <div className="flex items-center justify-between gap-1 mt-1.5 pt-1">
                          <strong className="text-[11px] sm:text-sm font-black font-mono text-slate-900 tabular-nums truncate">
                            ₹{Number(prod.price || 0)}
                          </strong>

                          {qty > 0 ? (
                            <div className="flex items-center gap-0.5 bg-blue-50 border border-blue-200 rounded-lg p-0.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => updateProductQty(prod.id, -1)}
                                aria-label={`Decrease ${prod.name}`}
                                className="w-5 h-5 sm:w-6 sm:h-6 rounded-md bg-white text-slate-700 hover:bg-slate-100 flex items-center justify-center shadow-2xs"
                              >
                                {qty === 1 ? <Trash2 className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-rose-500" /> : <Minus className="w-2.5 h-2.5 sm:w-3 sm:h-3" />}
                              </button>
                              <span className="w-4 sm:w-5 text-center text-[10px] sm:text-[11px] font-black font-mono text-blue-900 tabular-nums">
                                {qty}
                              </span>
                              <button
                                type="button"
                                onClick={() => updateProductQty(prod.id, 1)}
                                disabled={qty >= Number(prod.stock ?? 99)}
                                aria-label={`Increase ${prod.name}`}
                                className="w-5 h-5 sm:w-6 sm:h-6 rounded-md bg-blue-600 text-white hover:bg-blue-700 flex items-center justify-center disabled:opacity-40"
                              >
                                <Plus className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => updateProductQty(prod.id, 1)}
                              aria-label={`Add ${prod.name}`}
                              className="w-6 h-6 sm:w-7 sm:h-7 rounded-lg bg-blue-600 hover:bg-blue-700 text-white flex items-center justify-center shadow-xs transition shrink-0"
                            >
                              <Plus className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
                {visibleProducts.length > initialShowcaseLimit && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowAllProducts(true);
                      setSelectedCategory('All');
                      setProductSearch('');
                    }}
                    className="w-full py-2.5 px-4 rounded-2xl border-2 border-blue-400 bg-blue-50 hover:bg-blue-100 text-blue-800 text-xs font-black flex items-center justify-center gap-2 shadow-xs transition"
                  >
                    <ShoppingBag className="w-4 h-4 text-blue-600 shrink-0" />
                    <span>View All {visibleProducts.length} Products · Expand Catalogue</span>
                    <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                  </button>
                )}
              </>
              )}

              {selectedProductItems.length > 0 && (
                <div className="p-3 rounded-2xl bg-blue-50/50 border border-blue-200/80 space-y-1.5">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-blue-800 block">
                    Added Shop Products
                  </span>
                  {selectedProductItems.map((item) => (
                    <div key={item.id} className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-slate-700 font-semibold truncate">
                        {item.name} × {item.quantity}
                      </span>
                      <span className="font-mono font-bold text-slate-900 tabular-nums shrink-0">
                        {formatCurrency(item.subtotal)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* 3. Coupons & Promo Code Card */}
          <section className="rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-indigo-50 border border-indigo-100 text-indigo-600 flex items-center justify-center shrink-0">
                  <Tag className="w-3.5 h-3.5" />
                </div>
                <div>
                  <h2 className="text-xs font-extrabold text-slate-900">Apply Coupon / Promo Code</h2>
                  <p className="text-[11px] text-slate-500">Save on printing or stationery products</p>
                </div>
              </div>
              {appliedCoupon && (
                <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-extrabold whitespace-nowrap shrink-0">
                  −{formatCurrency(couponDiscount)} OFF
                </span>
              )}
            </div>

            {appliedCoupon ? (
              <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-emerald-50 border border-emerald-200">
                <div className="flex items-center gap-2 min-w-0">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <div className="min-w-0">
                    <span className="text-xs font-black font-mono text-emerald-900 block leading-snug">
                      {appliedCoupon.coupon.code} applied · You saved {formatCurrency(couponDiscount)}
                    </span>
                    {appliedCoupon.coupon.title && (
                      <span className="text-[10.5px] text-emerald-700 block truncate">{appliedCoupon.coupon.title}</span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setAppliedCoupon(null);
                    setCouponInput('');
                    setCouponError('');
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-emerald-200 text-[11px] font-bold text-rose-600 hover:bg-rose-50 shrink-0"
                >
                  <X className="w-3 h-3" />
                  <span>Remove</span>
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={couponInput}
                  onChange={(e) => {
                    setCouponInput(e.target.value.toUpperCase());
                    if (couponError) setCouponError('');
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void validateAndApplyCoupon();
                    }
                  }}
                  placeholder="ENTER COUPON CODE"
                  aria-label="Coupon code"
                  className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono font-bold uppercase text-slate-900 placeholder:text-slate-400"
                />
                <button
                  type="button"
                  disabled={validatingCoupon || !couponInput.trim()}
                  onClick={() => void validateAndApplyCoupon()}
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold transition shrink-0 disabled:opacity-45"
                >
                  {validatingCoupon ? 'Checking…' : 'Apply'}
                </button>
              </div>
            )}

            {couponError && (
              <p role="alert" className="text-[11px] font-bold text-rose-600">
                {couponError}
              </p>
            )}

            {publicCoupons.length > 0 && !appliedCoupon && (
              <div className="space-y-1.5 pt-1">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 block">
                  Available Shop Coupons
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {publicCoupons.map((c) => (
                    <button
                      key={c.id || c.code}
                      type="button"
                      onClick={() => void validateAndApplyCoupon(c.code)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-blue-50/70 hover:bg-blue-100 border border-dashed border-blue-300 text-left transition"
                    >
                      <span className="text-[11px] font-black font-mono text-blue-800">{c.code}</span>
                      <span className="text-[10px] font-bold text-slate-600">
                        · {c.discount_type === 'percent' ? `${c.discount_value}% OFF` : `₹${c.discount_value} OFF`}
                        {c.min_order_amount > 0 ? ` (Min ₹${c.min_order_amount})` : ''}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* 4. Bill Summary Card (Matches PrintOnlineQR Design) */}
          <section className="rounded-2xl border border-slate-200 bg-slate-50/60 p-4 space-y-2">
            <div className="flex items-center gap-2 pb-1">
              <Receipt className="w-4 h-4 text-slate-600" />
              <h2 className="text-xs sm:text-sm font-extrabold text-slate-900">Bill summary</h2>
            </div>

            <div className="space-y-1.5 text-xs">
              <div className="flex justify-between text-slate-600">
                <span>Printing Subtotal</span>
                <span className="font-mono font-bold text-slate-800 tabular-nums">{formatCurrency(printingSubtotal)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Products Subtotal</span>
                <span className="font-mono font-bold text-slate-800 tabular-nums">{formatCurrency(productSubtotal)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Items Subtotal</span>
                <span className="font-mono font-bold text-slate-800 tabular-nums">{formatCurrency(itemsSubtotal)}</span>
              </div>
              {couponDiscount > 0 && (
                <div className="flex justify-between text-emerald-700 font-bold">
                  <span>Coupon Discount ({appliedCoupon?.coupon?.code})</span>
                  <span className="font-mono tabular-nums">−{formatCurrency(couponDiscount)}</span>
                </div>
              )}
            </div>

            <div className="flex justify-between items-baseline pt-2.5 border-t border-slate-200">
              <strong className="text-sm font-extrabold text-slate-900">Total Payable</strong>
              <strong className="text-xl sm:text-2xl font-black font-mono text-slate-900 tabular-nums">
                {formatCurrency(grandTotal)}
              </strong>
            </div>
          </section>

          {/* 5. Pickup Details */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-2xl bg-slate-50/90 border border-slate-200/80">
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Pickup Name (Optional)</label>
              <input
                type="text"
                className="w-full px-3 py-2 rounded-xl text-xs"
                placeholder="Walk-in Customer"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Mobile Number (For Tracking)</label>
              <input
                type="tel"
                className="w-full px-3 py-2 rounded-xl text-xs"
                placeholder="e.g. 9876543210"
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
              />
            </div>
          </div>

          {/* 6. Continue to Payment CTA */}
          <div className="space-y-3 pt-1">
            {paymentError && (
              <div role="alert" className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-800 flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{paymentError}</span>
              </div>
            )}

            <div className="sticky bottom-[76px] md:bottom-3 z-30 -mx-2 sm:mx-0 p-2.5 sm:p-3 rounded-2xl bg-white/95 backdrop-blur-md border border-blue-200/80 shadow-lg shadow-slate-900/10 flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => navigate(-1)}
                className="px-3.5 sm:px-4 py-3 sm:py-3.5 rounded-xl sm:rounded-2xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-extrabold text-slate-700 inline-flex items-center gap-1.5 shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back</span>
              </button>
              <button
                type="button"
                disabled={submittingOnline || submittingCash || (!onlineAvailable && !counterAvailable)}
                onClick={() => {
                  setPaymentError('');
                  setShowPaymentMethodModal(true);
                }}
                className="flex-1 min-h-[46px] sm:min-h-[48px] px-4 sm:px-5 py-3 sm:py-3.5 rounded-xl sm:rounded-2xl text-xs sm:text-sm font-extrabold text-white bg-blue-600 hover:bg-blue-700 active:scale-[0.99] shadow-md shadow-blue-600/20 transition inline-flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {submittingOnline || submittingCash ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>{submittingOnline ? 'Opening Razorpay…' : 'Placing Order…'}</span>
                  </>
                ) : (
                  <>
                    <span>Confirm &amp; Pay · {formatCurrency(grandTotal)}</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </div>

            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/70 flex items-center justify-center gap-2 text-[11px] text-slate-500 text-center">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>Encrypted file handling · Documents deleted cleanly after pickup</span>
            </div>
          </div>
        </article>
      </main>

      <ProductDetailGalleryModal
        product={detailProduct}
        quantity={detailProduct ? (productCart[detailProduct.id] || 0) : 0}
        onUpdateQty={updateProductQty}
        onClose={() => setDetailProduct(null)}
        primaryButtonLabel="Add to Bill"
      />

      {showAllProducts && (
        <div className="fixed inset-0 z-[80] bg-slate-950/45 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-5" role="dialog" aria-modal="true" aria-label="All shop products">
          <div className="w-full sm:max-w-4xl max-h-[92vh] sm:max-h-[82vh] bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm sm:text-base font-black text-slate-900">All Shop Products</h2>
                <p className="text-[11px] text-slate-500">{visibleProducts.length} active items · Your bill is kept in place</p>
              </div>
              <button type="button" onClick={() => setShowAllProducts(false)} className="w-9 h-9 rounded-xl border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 flex items-center justify-center" aria-label="Close product catalogue">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-4 sm:px-5 py-3 border-b border-slate-100 space-y-2.5">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={productSearch}
                  onChange={(e) => setProductSearch(e.target.value)}
                  placeholder="Search products"
                  aria-label="Search all shop products"
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-300 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div className="flex gap-2 overflow-x-auto pn-no-scrollbar">
                {productCategories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    className={`px-3 py-1.5 rounded-full text-xs font-bold border shrink-0 ${selectedCategory === cat ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-slate-600 border-slate-200'}`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-y-auto p-3 sm:p-5">
              {visibleProducts.length === 0 ? (
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-8 text-center text-sm text-slate-500">No products match this view.</div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-4">
                  {visibleProducts.map((prod) => {
                    const qty = productCart[prod.id] || 0;
                    const maxStock = Number.isFinite(Number(prod.stock)) ? Number(prod.stock) : 99;
                    return (
                      <div key={prod.id} className="rounded-2xl border border-slate-200 p-2.5 sm:p-3 flex flex-col min-h-[220px] bg-white">
                        <button type="button" onClick={() => setDetailProduct(prod)} className="w-full aspect-square rounded-xl bg-slate-50 border border-slate-200 overflow-hidden flex items-center justify-center">
                          {prod.image ? <img src={prod.image} alt={prod.name} className="w-full h-full object-cover" /> : <ShoppingBag className="w-8 h-8 text-slate-300" />}
                        </button>
                        <h3 className="mt-2 text-xs sm:text-sm font-bold text-slate-900 line-clamp-2 min-h-[2.5em]">{prod.name}</h3>
                        <div className="mt-auto pt-2 flex items-center justify-between gap-2">
                          <strong className="text-sm font-black font-mono text-slate-900">{formatCurrency(Number(prod.price || 0))}</strong>
                          {qty > 0 ? (
                            <div className="flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 p-0.5">
                              <button type="button" onClick={() => updateProductQty(prod.id, -1)} className="w-7 h-7 rounded-md bg-white flex items-center justify-center" aria-label={`Decrease ${prod.name}`}>{qty === 1 ? <Trash2 className="w-3 h-3 text-rose-500" /> : <Minus className="w-3 h-3" />}</button>
                              <span className="w-5 text-center text-xs font-black text-blue-900">{qty}</span>
                              <button type="button" onClick={() => updateProductQty(prod.id, 1)} disabled={qty >= maxStock} className="w-7 h-7 rounded-md bg-blue-600 text-white flex items-center justify-center disabled:opacity-40" aria-label={`Increase ${prod.name}`}><Plus className="w-3 h-3" /></button>
                            </div>
                          ) : (
                            <button type="button" onClick={() => updateProductQty(prod.id, 1)} disabled={maxStock < 1} className="px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold disabled:opacity-40">Add</button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="px-4 sm:px-5 py-3 border-t border-slate-200 bg-white flex items-center justify-between gap-3">
              <div className="text-xs text-slate-600"><strong className="text-slate-900">{selectedProductItems.reduce((n, item) => n + item.quantity, 0)} items</strong><span className="mx-1">·</span>{formatCurrency(productSubtotal)}</div>
              <button type="button" onClick={() => setShowAllProducts(false)} className="px-4 py-2.5 rounded-xl bg-blue-600 text-white text-xs font-extrabold">Continue to Order</button>
            </div>
          </div>
        </div>
      )}

      {showPaymentMethodModal && (
        <div
          onClick={(e) => { if (e.target === e.currentTarget && !submittingOnline && !submittingCash) setShowPaymentMethodModal(false); }}
          className="fixed inset-0 z-[90] bg-slate-950/50 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Choose Payment Method"
        >
          <div className="w-full max-w-md bg-white rounded-3xl shadow-2xl border border-slate-200 p-6 relative space-y-5">
            <button
              type="button"
              onClick={() => setShowPaymentMethodModal(false)}
              disabled={submittingOnline || submittingCash}
              aria-label="Close payment method dialog"
              className="absolute right-4 top-4 w-8 h-8 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center transition"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="text-center space-y-2 pt-1">
              <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 border border-blue-100 flex items-center justify-center mx-auto">
                <CreditCard className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-black text-slate-900">Choose Payment Method</h3>
              <p className="text-xs text-slate-500">Select how you want to pay for your order.</p>
            </div>

            <div className="space-y-3">
              {onlineAvailable && grandTotal > 0 && (
                <button
                  type="button"
                  disabled={submittingOnline || submittingCash}
                  onClick={() => {
                    setShowPaymentMethodModal(false);
                    void handleOnlineRazorpayOrder();
                  }}
                  className="w-full p-4 rounded-2xl border-2 border-blue-500 bg-blue-50/30 hover:bg-blue-50/70 transition flex items-center justify-between gap-3 text-left group disabled:opacity-50"
                >
                  <div className="flex items-start gap-3.5 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-blue-100 text-blue-600 flex items-center justify-center shrink-0 mt-0.5">
                      <CreditCard className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-black text-slate-900">Online Payment</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">UPI, PhonePe, Google Pay, Paytm, Cards</div>
                      <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                        <span className="px-1.5 py-0.5 rounded bg-[#5f259f] text-white text-[9px] font-black">PhonePe</span>
                        <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-800 text-[9px] font-black">G Pay</span>
                        <span className="px-1.5 py-0.5 rounded bg-[#00baf2] text-white text-[9px] font-black">Paytm</span>
                        <span className="px-1.5 py-0.5 rounded bg-slate-800 text-white text-[9px] font-black">Cards</span>
                      </div>
                    </div>
                  </div>
                  <div className="w-8 h-8 rounded-full bg-blue-600 text-white flex items-center justify-center shrink-0 group-hover:scale-105 transition">
                    <ArrowRight className="w-4 h-4" />
                  </div>
                </button>
              )}

              {counterAvailable && (
                <button
                  type="button"
                  disabled={submittingCash || submittingOnline}
                  onClick={() => {
                    setShowPaymentMethodModal(false);
                    void handleCashOrder();
                  }}
                  className="w-full p-4 rounded-2xl border border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60 transition flex items-center justify-between gap-3 text-left group disabled:opacity-50"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 border border-emerald-100 flex items-center justify-center shrink-0">
                      <Banknote className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-black text-slate-900">Cash on Pickup</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">Pay at the shop when collecting your order.</div>
                    </div>
                  </div>
                  <div className="w-8 h-8 rounded-full border border-slate-200 text-slate-500 flex items-center justify-center shrink-0 group-hover:bg-slate-100 transition">
                    <ArrowRight className="w-4 h-4" />
                  </div>
                </button>
              )}
            </div>

            <div className="p-3.5 rounded-2xl bg-blue-50/70 border border-blue-100 flex items-center justify-between">
              <span className="text-xs font-bold text-slate-700">Total Amount</span>
              <span className="text-base font-black font-mono text-blue-600 tabular-nums">{formatCurrency(grandTotal)}</span>
            </div>

            <p className="text-[10.5px] text-slate-400 text-center leading-relaxed">
              Secure payment · Order confirmation after successful payment or cash order placement.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
