import React, { useState, useEffect, useMemo } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import CustomerNavbar from '../../components/CustomerNavbar';
import CustomerAuthModal from '../../components/CustomerAuthModal';
import ProductDetailGalleryModal from '../../components/ProductDetailGalleryModal';
import { saveLastShopSlug } from '../../utils/customerShopSession';
import { 
  ShoppingBag, Plus, Minus, Trash2, CheckCircle2, 
  CreditCard, ArrowRight, PackageCheck, AlertCircle,
  Search, Filter, X, Eye, Sparkles, Tag, ChevronRight,
  ArrowLeft, Clock, ShieldCheck, Printer, Check
} from 'lucide-react';

export default function CustomerStationeryPage() {
  const { shopSlug } = useParams();
  const navigate = useNavigate();
  const [shop, setShop] = useState(null);
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState(['All']);
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  
  // Cart state: { [productId]: quantity }
  const [cart, setCart] = useState({});
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('counter');
  const [orderNotes, setOrderNotes] = useState('');

  // UI state
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [orderSuccess, setOrderSuccess] = useState(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [cartDrawerOpen, setCartDrawerOpen] = useState(false);
  const [detailProduct, setDetailProduct] = useState(null);
  const [fetchError, setFetchError] = useState('');
  const [checkoutError, setCheckoutError] = useState('');
  const [cartPulseKey, setCartPulseKey] = useState(0);
  const [addedToast, setAddedToast] = useState(null);

  const currentSlug = shopSlug || 'smart-printing';
  const gw = shop?.payment_gateway || {};
  const onlineAvailable = Boolean(shop?.accept_online_payments && gw.pay_online_enabled && gw.razorpay_key_id);
  const counterAvailable = shop ? shop.accept_cash_at_counter !== false : true;

  useEffect(() => {
    if (paymentMethod === 'upi' && !onlineAvailable && counterAvailable) {
      setPaymentMethod('counter');
    }
  }, [onlineAvailable, counterAvailable, paymentMethod]);

  const loadShopAndProducts = async () => {
    setLoading(true);
    setFetchError('');
    try {
      const [shopRes, prodRes] = await Promise.all([
        fetch(`/api/shops/${currentSlug}`),
        fetch(`/api/products/shop/${currentSlug}`)
      ]);

      const shopData = await shopRes.json();
      if (shopData.success) {
        setShop(shopData.data);
      }

      const prodData = await prodRes.json();
      if (prodData.success) {
        setProducts(prodData.data || []);
        if (Array.isArray(prodData.categories) && prodData.categories.length > 0) {
          setCategories(prodData.categories);
        } else {
          const cats = new Set(['All']);
          (prodData.data || []).forEach(p => p.category && cats.add(p.category));
          setCategories(Array.from(cats));
        }
      } else {
        setFetchError(prodData.message || 'Failed to load shop products.');
      }
    } catch (err) {
      setFetchError('Network error while connecting to shop catalogue.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (shopSlug) saveLastShopSlug(shopSlug);
    loadShopAndProducts();

    // Load customer profile from local storage if available
    const saved = localStorage.getItem('printonlineqr_customer') || localStorage.getItem('printnest_customer');
    if (saved) {
      try {
        const c = JSON.parse(saved);
        setCustomerName(c.name || '');
        setCustomerPhone(c.phone || '');
        setCustomerEmail(c.email || '');
      } catch (e) {}
    }
  }, [currentSlug]);

  const updateQuantity = (productId, delta) => {
    const prod = products.find(p => p.id === productId);
    const maxStock = prod ? Number(prod.stock) : 999;

    setCart(prev => {
      const current = prev[productId] || 0;
      const next = current + delta;
      if (next <= 0) {
        const copy = { ...prev };
        delete copy[productId];
        return copy;
      }
      if (next > maxStock) {
        return prev;
      }
      if (delta > 0 && prod) {
        setCartPulseKey(k => k + 1);
        setAddedToast({ id: prod.id, name: prod.name, ts: Date.now() });
      }
      return { ...prev, [productId]: next };
    });
  };

  useEffect(() => {
    if (!addedToast) return;
    const timer = setTimeout(() => setAddedToast(null), 1600);
    return () => clearTimeout(timer);
  }, [addedToast]);

  const removeFromCart = (productId) => {
    setCart(prev => {
      const copy = { ...prev };
      delete copy[productId];
      return copy;
    });
  };

  // Filter products by category and search
  const filteredProducts = useMemo(() => {
    return products.filter(p => {
      // Category filter
      if (selectedCategory !== 'All' && p.category?.toLowerCase() !== selectedCategory.toLowerCase()) {
        return false;
      }
      // Search filter
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesName = p.name?.toLowerCase().includes(q);
        const matchesDesc = p.description?.toLowerCase().includes(q);
        const matchesCat = p.category?.toLowerCase().includes(q);
        return matchesName || matchesDesc || matchesCat;
      }
      return true;
    });
  }, [products, selectedCategory, searchQuery]);

  const cartItems = useMemo(() => {
    return Object.entries(cart).map(([id, qty]) => {
      const prod = products.find(p => p.id === id);
      return {
        ...prod,
        quantity: qty,
        subtotal: Number(((prod?.price || 0) * qty).toFixed(2))
      };
    }).filter(item => item.id);
  }, [cart, products]);

  const totalCartCount = useMemo(() => {
    return cartItems.reduce((sum, item) => sum + item.quantity, 0);
  }, [cartItems]);

  const cartTotal = useMemo(() => {
    return Number(cartItems.reduce((sum, item) => sum + item.subtotal, 0).toFixed(2));
  }, [cartItems]);

  const navigateToSuccessReceipt = ({ orderId, orderNumber, trackingToken, cashPending, total, items }) => {
    const resolvedOrderNumber = orderNumber || orderId;
    const orderSummary = {
      cashPending,
      paymentStatus: cashPending ? 'pay_at_counter' : 'paid',
      files: [],
      products: items,
      total: Number(total ?? cartTotal),
      totalPages: 0,
      jobId: orderId,
      orderNumber: resolvedOrderNumber,
      trackingToken: trackingToken || ''
    };
    try {
      sessionStorage.setItem('printnest_last_order_summary', JSON.stringify(orderSummary));
      if (trackingToken && orderId) {
        sessionStorage.setItem(`printnest_track_${orderId}`, trackingToken);
        localStorage.setItem(`printnest_track_${orderId}`, trackingToken);
      }
      if (trackingToken && resolvedOrderNumber && resolvedOrderNumber !== orderId) {
        sessionStorage.setItem(`printnest_track_${resolvedOrderNumber}`, trackingToken);
        localStorage.setItem(`printnest_track_${resolvedOrderNumber}`, trackingToken);
      }
    } catch (_) {}
    setCart({});
    setCartDrawerOpen(false);
    navigate(`/shop/${currentSlug}/payment-success`, {
      state: { trackingToken: trackingToken || '', ...orderSummary, orderSummary }
    });
  };

  const handleCheckout = async (e) => {
    e.preventDefault();
    if (cartItems.length === 0) return;
    setCheckoutError('');

    const savedCustomer = (() => {
      try { return JSON.parse(localStorage.getItem('printonlineqr_customer') || localStorage.getItem('printnest_customer')); } catch { return null; }
    })();
    const token = localStorage.getItem('printonlineqr_customer_token');

    if (paymentMethod === 'upi') {
      if (!onlineAvailable) {
        setCheckoutError('Online / UPI payment is not enabled by this shop yet. Choose Pay at Counter.');
        return;
      }
      if (typeof window.Razorpay !== 'function') {
        setCheckoutError('Razorpay checkout script could not load. Please check your connection or choose Pay at Counter.');
        return;
      }

      setSubmitting(true);
      try {
        const headers = { 'Content-Type': 'application/json' };
        if (token) headers['Authorization'] = `Bearer ${token}`;

        const createRes = await fetch('/api/payments/checkout/create-order', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            shopId: shop?.id || currentSlug,
            shopSlug: currentSlug,
            customer_name: customerName || savedCustomer?.name || 'Walk-in Customer',
            customer_phone: customerPhone || savedCustomer?.phone || '',
            customer_email: customerEmail || savedCustomer?.email || '',
            customer_id: savedCustomer?.id || undefined,
            paymentMethod: 'razorpay',
            notes: orderNotes || '',
            files: [],
            products: cartItems.map(item => ({ id: item.id, quantity: item.quantity }))
          })
        });
        const createData = await createRes.json().catch(() => ({}));
        if (!createRes.ok || !createData.success) {
          throw new Error(createData.message || 'Unable to start Razorpay UPI checkout.');
        }

        const rzp = new window.Razorpay({
          key: createData.keyId,
          amount: createData.amountPaise,
          currency: createData.currency || 'INR',
          name: createData.shopName || shop?.name || 'PrinttMe Shop',
          description: `Stationery Order ${createData.orderNumber || createData.orderId}`,
          order_id: createData.razorpayOrderId,
          prefill: {
            name: customerName || savedCustomer?.name || undefined,
            contact: customerPhone || savedCustomer?.phone || undefined,
            email: customerEmail || savedCustomer?.email || undefined
          },
          theme: { color: '#2563eb' },
          handler: async (response) => {
            try {
              setSubmitting(true);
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
              const verifyData = await verifyRes.json().catch(() => ({}));
              if (!verifyRes.ok || !verifyData.success) {
                throw new Error(verifyData.message || 'Payment verification failed.');
              }
              navigateToSuccessReceipt({
                orderId: verifyData.orderId || createData.orderId,
                orderNumber: verifyData.orderNumber || createData.orderNumber,
                trackingToken: verifyData.trackingToken || createData.trackingToken || '',
                cashPending: false,
                total: createData.amountInr ?? cartTotal,
                items: cartItems
              });
            } catch (verifyErr) {
              setCheckoutError(verifyErr.message || 'Could not verify Razorpay payment.');
              setSubmitting(false);
            }
          },
          modal: {
            ondismiss: () => {
              setSubmitting(false);
              setCheckoutError('Payment window was closed before completion. Your items are still in your cart.');
            }
          }
        });
        rzp.on('payment.failed', (failEvent) => {
          setSubmitting(false);
          setCheckoutError(failEvent?.error?.description || 'Transaction failed at Razorpay. Please try again.');
        });
        rzp.open();
      } catch (err) {
        setCheckoutError(err.message || 'Unable to start online payment.');
        setSubmitting(false);
      }
      return;
    }

    setSubmitting(true);
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          shopId: shop?.id || currentSlug,
          shopSlug: currentSlug,
          customer_name: customerName || savedCustomer?.name || 'Walk-in Customer',
          customer_phone: customerPhone || savedCustomer?.phone || '',
          customer_email: customerEmail || savedCustomer?.email || '',
          customer_id: savedCustomer?.id || undefined,
          paymentMethod: 'cash',
          notes: orderNotes || '',
          files: [],
          products: cartItems.map(item => ({ id: item.id, quantity: item.quantity }))
        })
      });

      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        const finalOrderId = data.orderId || data.data?.id;
        navigateToSuccessReceipt({
          orderId: finalOrderId,
          orderNumber: data.orderNumber || data.data?.order_number || finalOrderId,
          trackingToken: data.trackingToken || data.data?.tracking_token || '',
          cashPending: true,
          total: data.amount ?? data.data?.pricing_breakdown?.total_amount ?? cartTotal,
          items: cartItems
        });
      } else {
        setCheckoutError(data.message || 'Could not place order. Please check item stock.');
      }
    } catch (err) {
      setCheckoutError('Network error while placing order.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col text-slate-800 pb-28 md:pb-12">
      <CustomerNavbar shop={shop} onOpenAuth={() => setAuthModalOpen(true)} />

      <main className="max-w-6xl w-full mx-auto px-4 py-6 sm:py-8 flex-1 space-y-6">
        {/* Shop Storefront Header */}
        <section className="bg-white border border-slate-200/90 rounded-3xl p-6 sm:p-8 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 mb-1.5">
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                  <ShoppingBag className="w-3 h-3 text-blue-600" />
                  Stationery &amp; Store
                </span>
                <span className="text-xs text-slate-400 font-bold font-mono">
                  {shop?.name || 'Smart Printing & Xerox'}
                </span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
                Shop Supplies &amp; Stationery
              </h1>
              <p className="text-xs sm:text-sm text-slate-500 mt-1 max-w-xl">
                Order notebooks, pens, reams, and files for instant counter pickup. Skip the waiting queue.
              </p>
            </div>

            {/* Quick Switch to Print Documents */}
            <Link
              to={`/shop/${currentSlug}`}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition"
            >
              <Printer className="w-4 h-4 text-slate-500" />
              <span>Need Document Printing?</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </section>

        {/* Order Success View (Clean Product Receipt — no Track Order redirect) */}
        {orderSuccess ? (
          <div className="max-w-lg mx-auto p-6 sm:p-8 bg-white rounded-3xl border border-slate-200 shadow-md space-y-5">
            <div className="text-center">
              <div className="w-16 h-16 bg-emerald-50 text-emerald-600 rounded-3xl flex items-center justify-center mx-auto mb-4 border border-emerald-200">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <h2 className="text-2xl font-black text-slate-900">
                {orderSuccess.payment?.method === 'cash' ? 'Order Confirmed!' : 'Payment & Order Confirmed!'}
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 mt-1">
                Order <strong className="font-mono text-slate-800">#{orderSuccess.order_number || orderSuccess.id}</strong> at <strong>{shop?.name || 'the shop'}</strong>
              </p>
              <span className="inline-flex items-center gap-1.5 mt-3 px-3 py-1 rounded-full text-xs font-extrabold bg-emerald-50 text-emerald-800 border border-emerald-200">
                {orderSuccess.payment?.method === 'cash' ? '💵 Pay Cash at Counter on Pickup' : '✅ Paid Successfully (UPI / Online)'}
              </span>
            </div>

            <div className="rounded-2xl bg-slate-50 border border-slate-200 overflow-hidden">
              <div className="px-4 py-2.5 bg-slate-100/80 border-b border-slate-200 flex items-center justify-between text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
                <span>Purchased Products ({(orderSuccess.items || []).reduce((s, it) => s + Number(it.quantity || 1), 0)} items)</span>
                <span>Amount</span>
              </div>
              <div className="divide-y divide-slate-200">
                {(orderSuccess.items || []).map((item, idx) => (
                  <div key={item.id || idx} className="px-4 py-3 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900 truncate">{item.name}</p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        ₹{Number(item.price || item.unit_price || 0).toFixed(2)} × {item.quantity || 1}
                      </p>
                    </div>
                    <span className="font-mono font-extrabold text-slate-900 shrink-0">
                      ₹{Number(item.subtotal ?? ((Number(item.price || item.unit_price || 0)) * Number(item.quantity || 1))).toFixed(2)}
                    </span>
                  </div>
                ))}
              </div>
              <div className="px-4 py-3 bg-white border-t border-slate-200 flex items-center justify-between">
                <span className="text-xs font-extrabold text-slate-700">Total Amount</span>
                <span className="text-lg font-black font-mono text-blue-600">
                  ₹{Number(orderSuccess.pricing_breakdown?.total_amount || 0).toFixed(2)}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
              <Link
                to={`/shop/${currentSlug}/track/${encodeURIComponent(orderSuccess.order_number || orderSuccess.id)}`}
                className="w-full py-3 bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-xs rounded-xl shadow-sm flex items-center justify-center gap-2 transition"
              >
                <PackageCheck className="w-4 h-4" />
                <span>Track Order</span>
              </Link>
              <button
                type="button"
                onClick={() => setOrderSuccess(null)}
                className="w-full py-3 bg-slate-900 hover:bg-black text-white font-extrabold text-xs rounded-xl shadow-sm flex items-center justify-center gap-2 transition"
              >
                <ShoppingBag className="w-4 h-4" />
                <span>Buy More</span>
              </button>
              <Link
                to={`/shop/${currentSlug}`}
                className="w-full py-3 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs rounded-xl flex items-center justify-center gap-2 transition"
              >
                <Printer className="w-4 h-4" />
                <span>Shop Home</span>
              </Link>
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Search Bar & Category Carousel */}
            <div className="space-y-3">
              {/* Search Box */}
              <div className="relative max-w-md">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Search notebooks, pens, folders, paper..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-10 pr-9 py-2.5 bg-white border border-slate-200 rounded-2xl text-xs font-medium shadow-2xs focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Category Pills (Horizontal Scroll) */}
              <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
                {categories.map((cat) => {
                  const isSelected = selectedCategory.toLowerCase() === cat.toLowerCase();
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setSelectedCategory(cat)}
                      className={`px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition shadow-2xs ${
                        isSelected
                          ? 'bg-blue-600 text-white shadow-sm'
                          : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {cat}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Error State */}
            {fetchError && (
              <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center justify-between">
                <span>{fetchError}</span>
                <button
                  onClick={loadShopAndProducts}
                  className="font-bold underline ml-2"
                >
                  Retry
                </button>
              </div>
            )}

            {/* Products Grid */}
            {loading ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                {[1, 2, 3, 4, 5, 6].map((n) => (
                  <div key={n} className="bg-white rounded-3xl p-4 border border-slate-200/90 shadow-xs animate-pulse space-y-3">
                    <div className="w-full aspect-square bg-slate-200 rounded-2xl" />
                    <div className="h-4 bg-slate-200 rounded-full w-3/4" />
                    <div className="h-3 bg-slate-200 rounded-full w-1/2" />
                    <div className="h-8 bg-slate-200 rounded-xl" />
                  </div>
                ))}
              </div>
            ) : filteredProducts.length === 0 ? (
              <div className="p-12 text-center bg-white rounded-3xl border border-slate-200 shadow-xs">
                <ShoppingBag className="w-12 h-12 mx-auto text-slate-300 mb-2" />
                <h3 className="text-sm font-bold text-slate-700">No products found</h3>
                <p className="text-xs text-slate-400 mt-1">
                  {searchQuery || selectedCategory !== 'All' 
                    ? 'Try clearing your filters or search keywords.' 
                    : 'This shop has not listed any stationery items yet.'}
                </p>
                {(searchQuery || selectedCategory !== 'All') && (
                  <button
                    onClick={() => { setSearchQuery(''); setSelectedCategory('All'); }}
                    className="mt-3 px-4 py-1.5 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700"
                  >
                    Clear Filters
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-4">
                {filteredProducts.map((prod) => {
                  const qty = cart[prod.id] || 0;
                  const inStock = prod.stock > 0;
                  const discountPercent = prod.original_price && prod.original_price > prod.price
                    ? Math.round(((prod.original_price - prod.price) / prod.original_price) * 100)
                    : 0;

                  return (
                    <div
                      key={prod.id}
                      className="bg-white rounded-2xl sm:rounded-3xl p-2.5 sm:p-4 border border-slate-200/90 shadow-xs hover:shadow-md transition-all flex flex-col justify-between group"
                    >
                      {/* Product Image & Badges */}
                      <div>
                        <div
                          onClick={() => setDetailProduct(prod)}
                          className="w-full aspect-square rounded-2xl bg-slate-50 border border-slate-100 mb-3 relative overflow-hidden cursor-pointer flex items-center justify-center group-hover:scale-[1.01] transition"
                        >
                          {prod.image ? (
                            <img
                              src={prod.image}
                              alt={prod.name}
                              className="w-full h-full object-cover"
                              loading="lazy"
                            />
                          ) : (
                            <div className="text-slate-300 flex flex-col items-center">
                              <ShoppingBag className="w-10 h-10" />
                              <span className="text-[10px] mt-1 font-semibold text-slate-400">Stationery</span>
                            </div>
                          )}

                          {/* Category Tag */}
                          <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full text-[10px] font-bold bg-white/95 text-blue-700 border border-slate-200 shadow-2xs">
                            {prod.category}
                          </span>

                          {/* Discount Badge */}
                          {discountPercent > 0 && (
                            <span className="absolute top-2 right-2 px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-600 text-white shadow-xs">
                              {discountPercent}% OFF
                            </span>
                          )}

                          {/* Stock Status Badge */}
                          {!inStock && (
                            <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-2xs flex items-center justify-center">
                              <span className="px-3 py-1 bg-rose-600 text-white text-xs font-black rounded-xl">
                                Out of Stock
                              </span>
                            </div>
                          )}
                        </div>

                        {/* Title & SKU */}
                        <h4
                          onClick={() => setDetailProduct(prod)}
                          className="text-xs font-bold text-slate-900 line-clamp-2 leading-snug cursor-pointer hover:text-blue-600 transition"
                          title={prod.name}
                        >
                          {prod.name}
                        </h4>

                        {prod.description && (
                          <p className="text-[11px] text-slate-400 line-clamp-1 mt-0.5">
                            {prod.description}
                          </p>
                        )}
                      </div>

                      {/* Pricing & Add to Cart Controls */}
                      <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                        <div>
                          <div className="flex items-baseline gap-1.5">
                            <span className="text-base font-black text-slate-900 font-mono">₹{prod.price}</span>
                            {prod.original_price && prod.original_price > prod.price && (
                              <span className="text-[11px] text-slate-400 line-through font-mono">
                                ₹{prod.original_price}
                              </span>
                            )}
                          </div>
                          <span className={`text-[10px] font-bold block ${inStock ? (prod.stock <= 5 ? 'text-amber-600' : 'text-emerald-600') : 'text-rose-500'}`}>
                            {inStock ? (prod.stock <= 5 ? `Only ${prod.stock} left!` : 'In Stock') : 'Unavailable'}
                          </span>
                        </div>

                        {/* Quantity Controls */}
                        {inStock && (
                          <div className="shrink-0">
                            <AnimatePresence mode="wait" initial={false}>
                              {qty > 0 ? (
                                <motion.div
                                  key="qty-stepper"
                                  initial={{ scale: 0.85, opacity: 0 }}
                                  animate={{ scale: 1, opacity: 1 }}
                                  exit={{ scale: 0.85, opacity: 0 }}
                                  transition={{ type: 'spring', stiffness: 450, damping: 26 }}
                                  className="inline-flex items-center bg-blue-50/90 border border-blue-300 rounded-xl p-0.5 shadow-2xs gap-1"
                                >
                                  <motion.button
                                    whileTap={{ scale: 0.82 }}
                                    type="button"
                                    onClick={() => updateQuantity(prod.id, -1)}
                                    aria-label="Decrease quantity"
                                    className="w-7 h-7 bg-white hover:bg-slate-50 text-slate-700 hover:text-rose-600 rounded-lg flex items-center justify-center font-bold shadow-2xs"
                                  >
                                    {qty === 1 ? <Trash2 className="w-3.5 h-3.5 text-rose-500" /> : <Minus className="w-3.5 h-3.5" />}
                                  </motion.button>
                                  <motion.span
                                    key={qty}
                                    initial={{ scale: 1.35, color: '#2563EB' }}
                                    animate={{ scale: 1, color: '#1E3A8A' }}
                                    transition={{ duration: 0.2 }}
                                    className="font-mono font-black text-xs px-1.5 min-w-[20px] text-center select-none"
                                  >
                                    {qty}
                                  </motion.span>
                                  <motion.button
                                    whileTap={{ scale: 0.82 }}
                                    type="button"
                                    onClick={() => updateQuantity(prod.id, 1)}
                                    disabled={qty >= prod.stock}
                                    aria-label="Increase quantity"
                                    className="w-7 h-7 bg-white hover:bg-slate-50 text-slate-700 hover:text-blue-600 rounded-lg flex items-center justify-center font-bold shadow-2xs disabled:opacity-35"
                                  >
                                    <Plus className="w-3.5 h-3.5" />
                                  </motion.button>
                                </motion.div>
                              ) : (
                                <motion.button
                                  key="add-btn"
                                  initial={{ scale: 0.88, opacity: 0 }}
                                  animate={{ scale: 1, opacity: 1 }}
                                  exit={{ scale: 0.88, opacity: 0 }}
                                  whileHover={{ scale: 1.04 }}
                                  whileTap={{ scale: 0.9 }}
                                  transition={{ type: 'spring', stiffness: 450, damping: 24 }}
                                  type="button"
                                  onClick={() => updateQuantity(prod.id, 1)}
                                  aria-label={`Add ${prod.name} to cart`}
                                  className="inline-flex min-h-9 min-w-[62px] items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 px-3 py-1.5 text-xs font-extrabold text-white shadow-sm hover:from-blue-700 hover:to-indigo-700 hover:shadow-md group select-none cursor-pointer"
                                >
                                  <Plus className="w-3.5 h-3.5 group-hover:rotate-90 transition-transform duration-200" />
                                  <span>Add</span>
                                </motion.button>
                              )}
                            </AnimatePresence>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Product Detail & Multi-Image Gallery Modal */}
        <ProductDetailGalleryModal
          product={detailProduct}
          quantity={detailProduct ? (cart[detailProduct.id] || 0) : 0}
          onUpdateQty={updateQuantity}
          onClose={() => setDetailProduct(null)}
          primaryButtonLabel="Add to Pickup Cart"
        />

        {/* Added-to-Cart Toast Feedback */}
        <AnimatePresence>
          {addedToast && (
            <motion.div
              key={addedToast.ts}
              initial={{ opacity: 0, y: 18, scale: 0.92 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -12, scale: 0.94 }}
              transition={{ type: 'spring', stiffness: 420, damping: 26 }}
              className="fixed bottom-40 md:bottom-24 inset-x-0 z-40 pointer-events-none flex justify-center px-4"
            >
              <div className="max-w-full px-3.5 py-2 rounded-full bg-emerald-600 text-white text-xs font-extrabold shadow-lg flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Added {addedToast.name} to cart</span>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Floating Cart Pill (Mobile & Desktop) */}
        <AnimatePresence>
          {totalCartCount > 0 && !cartDrawerOpen && (
            <motion.div
              initial={{ opacity: 0, y: 36, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 36, scale: 0.94 }}
              transition={{ type: 'spring', stiffness: 380, damping: 26 }}
              className="fixed bottom-20 md:bottom-6 inset-x-0 z-40 pointer-events-none flex justify-center px-3 sm:px-4"
            >
              <motion.button
                key={cartPulseKey}
                animate={{ scale: [1, 1.03, 1] }}
                transition={{ duration: 0.28 }}
                type="button"
                onClick={() => setCartDrawerOpen(true)}
                className="pointer-events-auto w-full max-w-md p-3.5 sm:p-4 bg-slate-900 hover:bg-black text-white rounded-2xl shadow-xl flex items-center justify-between gap-3 transition-colors"
              >
                <div className="flex items-center gap-3">
                  <motion.div
                    key={`badge-${totalCartCount}`}
                    initial={{ scale: 0.6, rotate: -12 }}
                    animate={{ scale: 1, rotate: 0 }}
                    transition={{ type: 'spring', stiffness: 500, damping: 20 }}
                    className="w-8 h-8 rounded-xl bg-blue-600 text-white flex items-center justify-center font-bold text-xs"
                  >
                    {totalCartCount}
                  </motion.div>
                  <div className="text-left">
                    <div className="text-xs font-bold">Stationery Pickup Cart</div>
                    <div className="text-[11px] text-slate-400">{cartItems.length} unique item(s)</div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <span className="font-mono font-bold text-sm text-emerald-400">₹{cartTotal}</span>
                  <ChevronRight className="w-4 h-4 text-slate-400" />
                </div>
              </motion.button>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Cart Slide-Over / Modal Drawer */}
        {cartDrawerOpen && (
          <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex justify-end">
            <div className="bg-white w-full max-w-md h-full flex flex-col shadow-2xl animate-in slide-in-from-right duration-200">
              {/* Drawer Header */}
              <div className="p-4 sm:p-5 border-b border-slate-100 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <ShoppingBag className="w-5 h-5 text-blue-600" />
                  <h3 className="font-black text-slate-900 text-base">Pickup Cart ({totalCartCount})</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setCartDrawerOpen(false)}
                  className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Cart Items List */}
              <div className="flex-1 overflow-y-auto p-4 sm:p-5 divide-y divide-slate-100">
                {cartItems.length === 0 ? (
                  <div className="text-center py-12 text-slate-400 text-xs">
                    Your cart is empty. Add items from the catalogue.
                  </div>
                ) : (
                  cartItems.map((item) => (
                    <div key={item.id} className="py-3 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        {item.image ? (
                          <img src={item.image} alt={item.name} className="w-12 h-12 rounded-xl object-cover border border-slate-200 bg-white shrink-0" />
                        ) : (
                          <div className="w-12 h-12 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400 shrink-0">
                            <ShoppingBag className="w-5 h-5" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <h5 className="font-bold text-xs text-slate-900 truncate max-w-[160px]">{item.name}</h5>
                          <div className="text-[11px] text-slate-400 font-mono">₹{item.price} each</div>
                        </div>
                      </div>

                      {/* Stepper & Subtotal */}
                      <div className="flex items-center gap-3 shrink-0">
                        <div className="flex items-center gap-1 bg-slate-50 border border-slate-200 p-1 rounded-xl">
                          <button
                            type="button"
                            onClick={() => updateQuantity(item.id, -1)}
                            className="w-5 h-5 bg-white text-slate-700 rounded-lg flex items-center justify-center font-bold text-xs hover:bg-slate-100 shadow-2xs"
                          >
                            <Minus className="w-2.5 h-2.5" />
                          </button>
                          <span className="font-mono font-bold text-xs text-slate-900 px-1">{item.quantity}</span>
                          <button
                            type="button"
                            onClick={() => updateQuantity(item.id, 1)}
                            disabled={item.quantity >= item.stock}
                            className="w-5 h-5 bg-white text-slate-700 rounded-lg flex items-center justify-center font-bold text-xs hover:bg-slate-100 disabled:opacity-50 shadow-2xs"
                          >
                            <Plus className="w-2.5 h-2.5" />
                          </button>
                        </div>

                        <div className="text-right min-w-[50px]">
                          <span className="font-mono font-bold text-xs text-slate-900 block">₹{item.subtotal}</span>
                          <button
                            type="button"
                            onClick={() => removeFromCart(item.id)}
                            className="text-[10px] text-rose-500 hover:underline"
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Checkout Form & Total */}
              {cartItems.length > 0 && (
                <form onSubmit={handleCheckout} className="p-4 sm:p-5 border-t border-slate-200 bg-slate-50/70 space-y-3.5">
                  <div className="space-y-1.5 text-xs font-mono">
                    <div className="flex justify-between text-slate-500">
                      <span>Stationery Products Subtotal:</span>
                      <span>₹{cartTotal}</span>
                    </div>
                    <div className="flex justify-between text-slate-500">
                      <span>Printing Charges:</span>
                      <span>₹0.00</span>
                    </div>
                    <div className="flex justify-between font-bold text-sm text-slate-900 pt-1.5 border-t border-slate-200">
                      <span>Grand Total:</span>
                      <span className="text-blue-600 text-base">₹{cartTotal}</span>
                    </div>
                  </div>

                  <div className="space-y-2 pt-1">
                    <input
                      type="text"
                      required
                      placeholder="Your Full Name *"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-medium focus:outline-none focus:border-blue-500"
                    />
                    <input
                      type="tel"
                      required
                      placeholder="Mobile Phone Number *"
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-medium focus:outline-none focus:border-blue-500"
                    />
                    <input
                      type="text"
                      placeholder="Order Notes (Optional)"
                      value={orderNotes}
                      onChange={(e) => setOrderNotes(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs focus:outline-none focus:border-blue-500"
                    />
                  </div>

                  {/* Payment Method Selector */}
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    {counterAvailable && (
                      <button
                        type="button"
                        onClick={() => { setPaymentMethod('counter'); setCheckoutError(''); }}
                        className={`p-2.5 rounded-xl border text-xs font-bold text-center transition ${
                          paymentMethod === 'counter'
                            ? 'bg-blue-50 border-blue-600 text-blue-700'
                            : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        💵 Pay at Counter
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={!onlineAvailable}
                      onClick={() => { setPaymentMethod('upi'); setCheckoutError(''); }}
                      className={`p-2.5 rounded-xl border text-xs font-bold text-center transition ${
                        !onlineAvailable
                          ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                          : paymentMethod === 'upi'
                          ? 'bg-blue-50 border-blue-600 text-blue-700'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                      }`}
                      title={onlineAvailable ? 'Pay online using UPI, PhonePe, GPay, Paytm, or Card via Razorpay' : 'Online payment is not enabled by this shop'}
                    >
                      📱 {onlineAvailable ? 'Pay via UPI / Online' : 'UPI Unavailable'}
                    </button>
                  </div>

                  {checkoutError && (
                    <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-[11px] font-bold text-red-700 flex items-start gap-1.5">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{checkoutError}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full py-3 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-xl shadow-brand flex items-center justify-center gap-2 transition disabled:opacity-50"
                  >
                    <PackageCheck className="w-4 h-4" />
                    <span>
                      {submitting
                        ? (paymentMethod === 'upi' ? 'Opening Razorpay...' : 'Placing Order...')
                        : paymentMethod === 'upi'
                        ? `Pay ₹${cartTotal} via Razorpay`
                        : `Reserve for Pickup (₹${cartTotal})`}
                    </span>
                  </button>
                </form>
              )}
            </div>
          </div>
        )}
      </main>

      <CustomerAuthModal
        isOpen={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={(c) => { 
          setCustomerName(c.name || ''); 
          setCustomerPhone(c.phone || ''); 
          setCustomerEmail(c.email || '');
        }}
      />
    </div>
  );
}
