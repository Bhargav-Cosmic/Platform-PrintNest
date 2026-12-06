  import React, { useState, useEffect } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import CustomerNavbar from '../../components/CustomerNavbar';
import CustomerAuthModal from '../../components/CustomerAuthModal';
import {
  Printer, Copy, Upload, Clock, MapPin, Phone,
  CheckCircle2, ShieldCheck, Zap, FileText, ArrowRight,
  Layers, Search, ShoppingBag, Plus, ChevronRight,
  Camera, CreditCard, IdCard, Sparkles, ExternalLink
} from 'lucide-react';

function WhatsAppLogo({ className = 'w-5 h-5' }) {
  return <img src="/icons/whatsapp.svg" alt="" className={className} aria-hidden="true" />;
}

function getGreeting() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export default function CustomerHome() {
  const { shopSlug } = useParams();
  const navigate = useNavigate();
  const [shop, setShop] = useState(null);
  const [products, setProducts] = useState([]);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState('login');
  const [isOnline, setIsOnline] = useState(true);
  const [shopNotFound, setShopNotFound] = useState(false);
  const [offlineModalOpen, setOfflineModalOpen] = useState(false);
  const [trackOrderId, setTrackOrderId] = useState('');
  const [trackError, setTrackError] = useState('');
  const [lastOrder, setLastOrder] = useState(() => {
    try {
      const raw = sessionStorage.getItem('printnest_last_order_summary');
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });

  useEffect(() => {
    const slug = shopSlug;
    setShopNotFound(false);
    fetch(`/api/shops/${slug}`)
      .then(async (res) => {
        if (res.status === 404) {
          setShopNotFound(true);
          return null;
        }
        const ct = res.headers.get('content-type') || '';
        return res.ok && ct.includes('application/json') ? res.json() : null;
      })
      .then((data) => {
        if (data?.success && data.data) {
          setShop(data.data);
          const accepting = data.data.availability
            ? Boolean(data.data.availability.open || data.data.availability.accepting_orders || data.data.availability.available)
            : data.data.agent_online !== false;
          setIsOnline(accepting);
          if (!accepting) setOfflineModalOpen(true);
        }
      })
      .catch(console.error);

    fetch(`/api/products/shop/${slug}`)
      .then(async (res) => {
        const ct = res.headers.get('content-type') || '';
        return res.ok && ct.includes('application/json') ? res.json() : null;
      })
      .then((data) => {
        if (data?.success) {
          setProducts(data.data || []);
        }
      })
      .catch(console.error)
      .finally(() => setLoadingProducts(false));
  }, [shopSlug]);

  const slug = shopSlug || 'smart-printing';

  const handleStartPrinting = () => {
    if (shop && !isShopAccepting) {
      setOfflineModalOpen(true);
      return;
    }
    navigate(`/shop/${slug}/upload`);
  };

  const handleTrackSubmit = (e) => {
    e.preventDefault();
    const cleanId = trackOrderId.trim().replace(/^#/, '');
    if (!cleanId) {
      setTrackError('Please enter your Order ID (e.g. PN-1234) to check status.');
      return;
    }
    setTrackError('');
    let savedToken = '';
    try {
      savedToken = sessionStorage.getItem(`printnest_track_${cleanId}`) || localStorage.getItem(`printnest_track_${cleanId}`) || '';
    } catch (_) {}
    navigate(`/shop/${slug}/track/${encodeURIComponent(cleanId)}${savedToken ? `?token=${encodeURIComponent(savedToken)}` : ''}`, {
      state: savedToken ? { trackingToken: savedToken } : undefined
    });
  };

  const cleanWhatsapp = String(shop?.whatsapp_number || '').replace(/[^0-9]/g, '');
  const normalizedWhatsapp = cleanWhatsapp && (cleanWhatsapp.length === 10 ? `91${cleanWhatsapp}` : cleanWhatsapp);
  const cleanPhone = (shop?.phone || '').replace(/[^0-9]/g, '');
  const whatsappUrl = normalizedWhatsapp
    ? `https://wa.me/${normalizedWhatsapp}?text=${encodeURIComponent(`Hi ${shop?.name || 'Smart Printing'}, I want to send documents for printing.`)}`
    : null;

  const mapsQuery = encodeURIComponent([shop?.name, shop?.address, shop?.city].filter(Boolean).join(', '));
  const mapsUrl = mapsQuery ? `https://www.google.com/maps/search/?api=1&query=${mapsQuery}` : null;

  // Resolve authoritative Printer & Xerox rates matching shop pricing engine
  const p = shop?.pricing || {};
  const printerBwSingle = Number(p.sides?.printer?.bw?.single ?? p.services?.printer_base ?? 3);
  const printerBwDouble = Number(p.sides?.printer?.bw?.double_long ?? printerBwSingle ?? 3);
  const printerColorSingle = Number(p.sides?.printer?.color?.single ?? p.color_single ?? 10);
  const printerColorDouble = Number(p.sides?.printer?.color?.double_long ?? printerColorSingle ?? 10);
  const xeroxBwSingle = Number(p.sides?.xerox?.bw?.single ?? p.services?.xerox_base ?? p.bw_single ?? 2);
  const xeroxBwDouble = Number(p.sides?.xerox?.bw?.double_long ?? xeroxBwSingle ?? 2);

  const isShopAccepting = shop?.availability
    ? Boolean((shop.availability.open ?? shop.availability.available) && (shop.availability.accepting_orders ?? shop.availability.available))
    : isOnline;

  if (shopNotFound) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-6 text-center">
        <div className="max-w-md w-full bg-white rounded-3xl border border-slate-200 p-8 shadow-sm space-y-4">
          <h1 className="text-xl font-black text-slate-900">Shop Not Found</h1>
          <p className="text-xs text-slate-500">
            We couldn&apos;t find a print shop matching <span className="font-mono font-bold text-slate-700">{slug}</span>.
          </p>
          <Link to="/" className="inline-flex items-center justify-center px-5 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-slate-800">
            Back to PrintNest Home
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="customer-page pn-canvas pb-24 md:pb-12 min-h-screen text-slate-800 overflow-x-hidden">
      <CustomerNavbar
        shop={shop}
        onOpenAuth={(mode) => {
          setAuthModalMode(mode || 'login');
          setAuthModalOpen(true);
        }}
      />

      <CustomerAuthModal
        isOpen={authModalOpen}
        initialMode={authModalMode}
        onClose={() => setAuthModalOpen(false)}
      />

      <main className="max-w-5xl mx-auto px-3 sm:px-4 pt-3 sm:pt-6 space-y-3 sm:space-y-5">
        {/* 1. Branded Counter Welcome & Shop Location Hero Card */}
        <section className="relative overflow-hidden rounded-2xl sm:rounded-3xl bg-gradient-to-br from-blue-600 via-blue-700 to-indigo-700 text-white p-3.5 sm:p-6 shadow-lg shadow-blue-900/15 pn-enter">
          <div className="pointer-events-none absolute -top-16 -right-16 w-48 h-48 rounded-full bg-white/10 blur-2xl" aria-hidden="true" />
          <div className="pointer-events-none absolute -bottom-16 -left-12 w-40 h-40 rounded-full bg-sky-300/15 blur-2xl" aria-hidden="true" />

          <div className="relative flex items-center justify-between gap-2 mb-2.5 sm:mb-3.5">
            <p className="text-[11px] sm:text-sm font-bold text-blue-100">
              {getGreeting()} · Instant Print Desk
            </p>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/15 border border-white/25 text-[10px] sm:text-[11px] font-bold text-white backdrop-blur-xs">
              <CheckCircle2 className="w-3 h-3 text-emerald-300" />
              Verified Counter
            </span>
          </div>

          <div className="relative rounded-2xl bg-white/15 backdrop-blur-md border border-white/25 p-3 sm:p-4.5 flex items-center justify-between gap-3">
            <div className="min-w-0 space-y-1.5">
              <div className="flex items-center gap-2 min-w-0">
                {shop?.logo ? (
                  <img
                    src={shop.logo}
                    alt={shop.name}
                    className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl object-cover bg-white border border-white/40 shrink-0"
                  />
                ) : null}
                <h1 className="text-base sm:text-2xl font-black text-white tracking-tight truncate">
                  {shop?.name || 'Smart Printing & Xerox'}
                </h1>
              </div>

              <div className="inline-flex items-center gap-1.5 bg-white text-slate-900 px-2.5 py-1 rounded-full text-[10.5px] sm:text-xs font-extrabold shadow-xs max-w-full">
                <span className={`w-2 h-2 rounded-full shrink-0 ${isShopAccepting ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'}`} />
                <span className="shrink-0">{isShopAccepting ? 'Open now' : 'Station update'}</span>
                <span className="text-slate-400 hidden sm:inline">·</span>
                <span className="font-semibold text-slate-600 truncate hidden sm:inline">
                  {shop?.availability?.hours_today || shop?.availability?.status_banner || 'Accepting orders'}
                </span>
              </div>

              {shop?.address && (
                <p className="text-[11px] sm:text-xs text-blue-100/95 flex items-center gap-1 truncate">
                  <MapPin className="w-3 h-3 text-blue-200 shrink-0" />
                  <span className="truncate">{shop.address}{shop.city ? `, ${shop.city}` : ''}</span>
                </p>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {mapsUrl && (
                <a
                  href={mapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex flex-col items-center gap-0.5 group"
                >
                  <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl sm:rounded-2xl bg-white text-blue-600 flex items-center justify-center shadow-sm group-hover:scale-105 transition">
                    <MapPin className="w-4 h-4 sm:w-5 sm:h-5" />
                  </div>
                  <span className="text-[10px] font-bold text-white inline-flex items-center gap-0.5">
                    Location <ExternalLink className="w-2.5 h-2.5 opacity-80" />
                  </span>
                </a>
              )}
              {whatsappUrl && (
                <Link
                  to={`/shop/${slug}/upload?tab=whatsapp`}
                  className="flex flex-col items-center gap-0.5 group"
                >
                  <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl sm:rounded-2xl bg-emerald-500 text-white flex items-center justify-center shadow-sm group-hover:scale-105 transition">
                    <WhatsAppLogo className="w-5 h-5 sm:w-6 sm:h-6" />
                  </div>
                  <span className="text-[10px] font-bold text-white">WhatsApp</span>
                </Link>
              )}
            </div>
          </div>
        </section>

        {/* 3. Featured Upload & Print + Dual Quick Actions */}
        <section className="space-y-2.5 sm:space-y-4">
          {/* Main Upload & Print Banner Card (Dashed Inset + Crisp Printer Vector) */}
          <div
            onClick={handleStartPrinting}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                handleStartPrinting();
              }
            }}
            className="rounded-2xl sm:rounded-3xl bg-gradient-to-br from-blue-600 via-blue-700 to-indigo-700 p-1.5 shadow-lg shadow-blue-900/15 cursor-pointer group hover:brightness-[1.03] transition"
          >
            <div className="rounded-[18px] sm:rounded-[20px] border-2 border-dashed border-white/45 p-3.5 sm:p-6 flex items-center justify-between gap-3">
              <div className="space-y-1.5 sm:space-y-2 min-w-0">
                <h2 className="text-lg sm:text-3xl font-black text-white tracking-tight leading-none">
                  Upload &amp; Print
                </h2>
                <p className="text-[11px] sm:text-sm font-medium text-blue-100">
                  Tap to choose files · PDF · Word · PPT · Excel · JPG · PNG
                </p>
                <div className="pt-1 flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 px-3.5 sm:px-5 py-2 sm:py-2.5 rounded-full bg-white text-blue-700 text-xs sm:text-sm font-black shadow-sm group-hover:scale-[1.02] transition">
                    <Upload className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                    <span>Choose Files</span>
                  </span>
                  {whatsappUrl && (
                    <Link
                      to={`/shop/${slug}/upload?tab=whatsapp`}
                      onClick={(e) => e.stopPropagation()}
                      className="inline-flex items-center gap-1 px-3 sm:px-4 py-2 sm:py-2.5 rounded-full bg-white/15 hover:bg-white/25 border border-white/30 text-white text-[11px] sm:text-xs font-extrabold transition"
                    >
                      <span>WhatsApp Desk</span>
                      <ArrowRight className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                    </Link>
                  )}
                </div>
              </div>

              {/* Clean Printer Vector Graphic */}
              <div className="shrink-0 flex items-center justify-center" aria-hidden="true">
                <svg width="96" height="86" viewBox="0 0 96 86" fill="none" className="w-16 h-14 sm:w-24 sm:h-24 drop-shadow-md">
                  <rect x="26" y="6" width="44" height="22" rx="4" fill="#DBEAFE" />
                  <rect x="10" y="24" width="76" height="36" rx="10" fill="#FFFFFF" />
                  <circle cx="72" cy="36" r="3.5" fill="#2563EB" />
                  <circle cx="62" cy="36" r="2.5" fill="#10B981" />
                  <rect x="22" y="48" width="52" height="30" rx="5" fill="#EFF6FF" stroke="#BFDBFE" strokeWidth="2" />
                  <rect x="30" y="55" width="10" height="8" rx="1.5" fill="#3B82F6" />
                  <rect x="43" y="55" width="10" height="8" rx="1.5" fill="#10B981" />
                  <rect x="56" y="55" width="10" height="8" rx="1.5" fill="#F59E0B" />
                  <rect x="30" y="66" width="36" height="4" rx="2" fill="#93C5FD" />
                </svg>
              </div>
            </div>
          </div>

          {/* Quick actions for documents and the shop catalogue */}
          <div className="grid grid-cols-2 gap-2.5 sm:gap-4">
            <Link
              to={`/shop/${slug}/upload?scan=1`}
              className="rounded-2xl sm:rounded-3xl bg-gradient-to-br from-sky-600 to-blue-700 p-1 sm:p-1.5 shadow-md hover:brightness-105 transition group"
            >
              <div className="h-full rounded-[16px] sm:rounded-[20px] border-2 border-dashed border-white/40 px-2.5 py-3 sm:p-5 flex flex-col items-center justify-center text-center text-white space-y-1.5">
                <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl sm:rounded-2xl bg-white/20 flex items-center justify-center group-hover:scale-105 transition">
                  <Camera className="w-4 h-4 sm:w-5 sm:h-5" />
                </div>
                <div>
                  <h3 className="text-xs sm:text-sm font-black leading-tight">Scan Documents</h3>
                  <p className="text-[10px] sm:text-[11px] text-sky-100 mt-0.5">Use your camera</p>
                </div>
              </div>
            </Link>

            <Link to={`/shop/${slug}/products`} className="rounded-2xl sm:rounded-3xl bg-gradient-to-br from-indigo-600 to-violet-700 p-1 sm:p-1.5 shadow-md hover:brightness-105 transition group">
              <div className="h-full rounded-[16px] sm:rounded-[20px] border-2 border-dashed border-white/40 px-2.5 py-3 sm:p-5 flex flex-col items-center justify-center text-center text-white space-y-1.5">
                <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl sm:rounded-2xl bg-white/20 flex items-center justify-center group-hover:scale-105 transition">
                  <ShoppingBag className="w-4 h-4 sm:w-5 sm:h-5" />
                </div>
                <div>
                  <h3 className="text-xs sm:text-sm font-black leading-tight">Shop Products</h3>
                  <p className="text-[10px] sm:text-[11px] text-indigo-100 mt-0.5">Browse the shop catalogue</p>
                </div>
              </div>
            </Link>
          </div>
        </section>

        {/* 4. Order Lookup & Live Counter Rate Card */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left: Track Order & Recent Activity */}
          <div className="lg:col-span-6 pn-sheet rounded-3xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-black text-slate-900">Track Order Status</h3>
                <p className="text-[11px] text-slate-500">Check live print queue or pickup readiness</p>
              </div>
              <Link to={`/shop/${slug}/orders`} className="text-xs font-bold text-blue-600 hover:underline">
                All orders →
              </Link>
            </div>

            <form
              onSubmit={handleTrackSubmit}
              className="flex items-center gap-2 bg-slate-50 p-1.5 rounded-2xl border border-slate-200 focus-within:border-blue-500 focus-within:bg-white transition"
            >
              <div className="flex items-center gap-1.5 pl-3 text-slate-500 shrink-0">
                <Search className="w-4 h-4 text-blue-600" />
              </div>
              <input
                type="text"
                value={trackOrderId}
                onChange={(e) => {
                  setTrackOrderId(e.target.value);
                  if (trackError) setTrackError('');
                }}
                placeholder="Enter Order ID"
                aria-label="Order ID"
                className="flex-1 min-w-0 px-2 py-2 text-xs font-mono font-bold !bg-transparent !border-0 focus:!outline-none text-slate-900 placeholder:text-slate-400"
              />
              <button
                type="submit"
                className="px-3.5 sm:px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold rounded-xl transition shrink-0 inline-flex items-center gap-1.5"
              >
                <span className="hidden sm:inline">Check Status</span>
                <span className="sm:hidden">Track</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </form>
            {trackError && (
              <p className="text-[11px] font-semibold text-red-600 px-1">{trackError}</p>
            )}

            {lastOrder?.jobId && (
              <div className="p-3.5 rounded-2xl bg-blue-50/70 border border-blue-200/80 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-blue-700 block">
                    Recent Order
                  </span>
                  <p className="text-xs font-black font-mono text-slate-900 truncate">
                    #{lastOrder.orderNumber || lastOrder.jobId} · ₹{Number(lastOrder.total || 0).toFixed(2)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate(`/shop/${slug}/track/${encodeURIComponent(lastOrder.jobId)}${lastOrder.trackingToken ? `?token=${encodeURIComponent(lastOrder.trackingToken)}` : ''}`, {
                    state: lastOrder.trackingToken ? { trackingToken: lastOrder.trackingToken } : undefined
                  })}
                  className="px-3 py-1.5 rounded-xl bg-blue-600 text-white text-[11px] font-extrabold hover:bg-blue-700 transition shrink-0"
                >
                  Track Live
                </button>
              </div>
            )}
          </div>

          {/* Right: Live Counter Rate Card */}
          <aside className="lg:col-span-6 pn-sheet rounded-3xl p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
              <div>
                <h3 className="text-sm font-black text-slate-900">Counter Rate Card</h3>
                <p className="text-[11px] text-slate-500">Live A4 prices for {shop?.name || 'this shop'}</p>
              </div>
              <span className="px-2.5 py-1 rounded-full bg-slate-100 border border-slate-200 text-[11px] font-bold text-slate-700">
                Per printed sheet
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Printer Rates */}
              <div className="p-3.5 rounded-2xl bg-slate-50/80 border border-slate-200/80 space-y-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-slate-900">
                  <Printer className="w-3.5 h-3.5 text-blue-600" />
                  Printer Devices (A4)
                </span>
                <div className="space-y-1.5 text-xs font-mono tabular-nums">
                  <div className="flex items-center justify-between bg-white px-2.5 py-1.5 rounded-lg border border-slate-200/70">
                    <span className="font-sans font-bold text-slate-600 text-[11px]">Black &amp; White</span>
                    <span className="font-black text-slate-900">
                      ₹{printerBwSingle}{printerBwDouble !== printerBwSingle ? ` / ₹${printerBwDouble}` : ''}
                    </span>
                  </div>
                  <div className="flex items-center justify-between bg-blue-50/70 px-2.5 py-1.5 rounded-lg border border-blue-200/70">
                    <span className="font-sans font-bold text-blue-800 text-[11px]">Full Color</span>
                    <span className="font-black text-blue-950">
                      ₹{printerColorSingle}{printerColorDouble !== printerColorSingle ? ` / ₹${printerColorDouble}` : ''}
                    </span>
                  </div>
                </div>
              </div>

              {/* Xerox Rates */}
              <div className="p-3.5 rounded-2xl bg-slate-50/80 border border-slate-200/80 space-y-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-slate-900">
                  <Copy className="w-3.5 h-3.5 text-violet-600" />
                  Xerox Machine (A4)
                </span>
                <div className="space-y-1.5 text-xs font-mono tabular-nums">
                  <div className="flex items-center justify-between bg-violet-50/60 px-2.5 py-1.5 rounded-lg border border-violet-200/70">
                    <span className="font-sans font-bold text-violet-900 text-[11px]">Single Sided</span>
                    <span className="font-black text-violet-950">₹{xeroxBwSingle}</span>
                  </div>
                  <div className="flex items-center justify-between bg-violet-50/60 px-2.5 py-1.5 rounded-lg border border-violet-200/70">
                    <span className="font-sans font-bold text-violet-900 text-[11px]">Double Sided</span>
                    <span className="font-black text-violet-950">₹{xeroxBwDouble}</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 text-[11px] text-slate-600">
              <Layers className="w-3.5 h-3.5 text-blue-600 shrink-0" />
              <span>Multi-page (2–16 pages per sheet) bills strictly per physical sheet printed.</span>
            </div>
          </aside>
        </section>

        {/* 5. Stationery & Storefront Catalogue */}
        {!loadingProducts && products.length > 0 && (
          <section className="pn-sheet rounded-3xl p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-5 pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 border border-blue-100 flex items-center justify-center">
                  <ShoppingBag className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-black text-slate-900">Stationery &amp; Store Items</h3>
                  <p className="text-xs text-slate-500">Pick up notebooks, pens, folders, and reams with your prints.</p>
                </div>
              </div>

              <Link
                to={`/shop/${slug}/products`}
                className="inline-flex items-center gap-1 text-xs font-bold text-blue-600 hover:text-blue-700 hover:underline"
              >
                <span>Browse catalogue ({products.length})</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </Link>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3.5">
              {products.slice(0, 4).map((prod) => (
                <div
                  key={prod.id}
                  className="p-3.5 rounded-2xl bg-slate-50/70 border border-slate-200/80 flex flex-col justify-between hover:bg-white hover:border-blue-300 transition"
                >
                  <div>
                    <div className="w-full aspect-square rounded-xl bg-white border border-slate-200 mb-2.5 overflow-hidden flex items-center justify-center">
                      {prod.image ? (
                        <img src={prod.image} alt={prod.name} className="w-full h-full object-cover" />
                      ) : (
                        <ShoppingBag className="w-8 h-8 text-slate-300" />
                      )}
                    </div>

                    <span className="text-[10px] font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-full border border-blue-100 inline-block mb-1">
                      {prod.category}
                    </span>

                    <h4 className="text-xs font-bold text-slate-900 line-clamp-1" title={prod.name}>
                      {prod.name}
                    </h4>

                    {prod.description && (
                      <p className="text-[11px] text-slate-500 line-clamp-1 mt-0.5">
                        {prod.description}
                      </p>
                    )}
                  </div>

                  <div className="mt-3 pt-2.5 border-t border-slate-200/70 flex items-center justify-between gap-1.5">
                    <div>
                      <div className="flex items-baseline gap-1 font-mono tabular-nums">
                        <span className="text-xs font-black text-slate-900">₹{prod.price}</span>
                        {prod.original_price && prod.original_price > prod.price && (
                          <span className="text-[10px] text-slate-400 line-through">₹{prod.original_price}</span>
                        )}
                      </div>
                      <span className={`text-[10px] font-bold block ${prod.stock > 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                        {prod.stock > 0 ? 'In stock' : 'Out of stock'}
                      </span>
                    </div>

                    <Link
                      to={`/shop/${slug}/products`}
                      className="px-2.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold text-[11px] rounded-xl transition flex items-center gap-1 shrink-0"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Add</span>
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* 6. Guarantees Strip */}
        <section className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { icon: Zap, tone: 'bg-blue-50 text-blue-600', title: 'Direct Spool', desc: 'Sent to print desk' },
            { icon: ShieldCheck, tone: 'bg-emerald-50 text-emerald-600', title: 'Private', desc: 'Deleted after print' },
            { icon: FileText, tone: 'bg-indigo-50 text-indigo-600', title: 'All Formats', desc: 'PDF, Office & images' },
            { icon: Printer, tone: 'bg-amber-50 text-amber-600', title: 'Crisp Output', desc: 'B&W & Color queues' }
          ].map((item) => {
            const Icon = item.icon;
            return (
              <div key={item.title} className="p-3.5 rounded-2xl bg-white border border-slate-200/90 flex items-start sm:items-center gap-2.5 shadow-2xs">
                <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${item.tone}`}>
                  <Icon className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h5 className="text-xs font-extrabold text-slate-900 leading-tight">{item.title}</h5>
                  <p className="text-[11px] text-slate-500 leading-snug mt-0.5">{item.desc}</p>
                </div>
              </div>
            );
          })}
        </section>

        {/* Clean Shop Footer */}
        <footer className="text-center pt-5 pb-4 border-t border-slate-200/80 text-xs text-slate-500 space-y-2">
          <p className="font-bold text-slate-800">
            {shop?.name || 'Smart Printing & Xerox'}{shop?.address ? ` · ${shop.address}` : ''}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-4 text-[11px] text-slate-500">
            {shop?.phone && (
              <span className="inline-flex items-center gap-1">
                <Phone className="w-3.5 h-3.5 text-slate-400" />
                {shop.phone}
              </span>
            )}
            <span className="inline-flex items-center gap-1">
              <Clock className="w-3.5 h-3.5 text-slate-400" />
              {shop?.availability?.hours_today || 'Mon–Sat 8:30 AM – 9:30 PM'}
            </span>
          </div>
          <p className="text-[11px] text-slate-400">
            Powered by PrintNest · Encrypted Counter Print Dispatch
          </p>
        </footer>
      </main>

      {offlineModalOpen && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-sm w-full p-6 shadow-2xl border border-slate-200 text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center mx-auto">
              <Clock className="w-6 h-6" />
            </div>
            <div className="space-y-1.5">
              <h3 className="text-lg font-black text-slate-900">Shop is Offline</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                {shop?.availability?.reason || 'The print station is currently offline or no printer/Xerox device is active. Please try to come back again.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setOfflineModalOpen(false)}
              className="w-full py-2.5 rounded-xl bg-slate-900 text-white text-xs font-extrabold hover:bg-slate-800"
            >
              OK, Got It
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
