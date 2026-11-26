import React, { useState, useEffect } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import CustomerNavbar from '../../components/CustomerNavbar';
import CustomerAuthModal from '../../components/CustomerAuthModal';
import { 
  Printer, Upload, Clock, MapPin, Phone, MessageCircle, 
  CheckCircle2, ShieldCheck, Zap, FileText, ArrowRight, 
  Sparkles, Layers, BookOpen, Search, ShoppingBag, Plus, 
  Tag, Check, ChevronRight
} from 'lucide-react';

export default function CustomerHome() {
  const { shopSlug } = useParams();
  const navigate = useNavigate();
  const [shop, setShop] = useState(null);
  const [products, setProducts] = useState([]);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState('login');
  const [isOnline, setIsOnline] = useState(true);
  const [trackOrderId, setTrackOrderId] = useState('');

  useEffect(() => {
    fetch(`/api/shops/${shopSlug || 'smart-printing'}`)
      .then((res) => res.json())
      .then((data) => {
        if (data.success) {
          setShop(data.data);
          setIsOnline(data.data.agent_online !== false);
        }
      })
      .catch(console.error);

    fetch(`/api/products/shop/${shopSlug || 'smart-printing'}`)
      .then((res) => res.json())
      .then((data) => {
        if (data.success) {
          setProducts(data.data || []);
        }
      })
      .catch(console.error)
      .finally(() => setLoadingProducts(false));
  }, [shopSlug]);

  const handleStartPrinting = () => {
    navigate(`/shop/${shopSlug || 'smart-printing'}/upload`);
  };

  const handleTrackSubmit = (e) => {
    e.preventDefault();
    const cleanId = trackOrderId.trim().replace(/^#/, '');
    if (cleanId) {
      let savedToken = '';
      try {
        savedToken = sessionStorage.getItem(`printnest_track_${cleanId}`) || localStorage.getItem(`printnest_track_${cleanId}`) || '';
      } catch (_) {}
      navigate(`/shop/${shopSlug || 'smart-printing'}/track/${encodeURIComponent(cleanId)}${savedToken ? `?token=${encodeURIComponent(savedToken)}` : ''}`, {
        state: savedToken ? { trackingToken: savedToken } : undefined
      });
    }
  };

  const cleanPhone = (shop?.phone || '').replace(/[^0-9]/g, '');
  const cleanWhatsapp = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;
  const whatsappUrl = cleanWhatsapp
    ? `https://wa.me/${cleanWhatsapp}?text=Hi%20${encodeURIComponent(shop?.name || 'Smart Printing')}%2C%20I%20want%20to%20send%20documents%20for%20printing`
    : null;

  const pricing = shop?.pricing || {
    bw_single: 2,
    bw_double: 3,
    color_single: 10,
    color_double: 18,
  };

  return (
    <div className="customer-page pb-24 md:pb-12 bg-slate-50 min-h-screen text-slate-800 overflow-x-hidden">
      {/* Top Navbar */}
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

      <main className="max-w-4xl mx-auto px-4 pt-6 sm:pt-8 space-y-6">
        {/* Shop Identity & Hero Banner */}
        <section className="brand-card bg-white border border-slate-200/90 rounded-3xl p-6 sm:p-8 shadow-sm">
          {/* Shop Header Pill */}
          <div className="flex flex-wrap items-center justify-between gap-3 mb-6 pb-5 border-b border-slate-100">
            <div className="flex items-center gap-3">
              {shop?.logo ? (
                <img 
                  src={shop.logo} 
                  alt={shop.name} 
                  className="w-12 h-12 rounded-2xl object-cover border border-slate-200" 
                />
              ) : (
                <div className="w-12 h-12 rounded-2xl bg-blue-600 text-white flex items-center justify-center font-black text-xl shadow-sm">
                  {shop?.name?.charAt(0) || 'P'}
                </div>
              )}
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-lg sm:text-xl font-black text-slate-900 leading-tight">
                    {shop?.name || 'Smart Printing & Xerox'}
                  </h1>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                    <CheckCircle2 className="w-3 h-3 text-blue-600" />
                    Verified Counter
                  </span>
                </div>
                <p className="text-xs text-slate-500 flex items-center gap-1.5 mt-0.5">
                  <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>{shop?.address ? `${shop.address}, ${shop.city || ''}` : 'Main Counter Desk, Bengaluru'}</span>
                </p>
              </div>
            </div>

            {/* Shop Availability Badge (Phase 3D Status Banner) */}
            <div className="flex flex-col sm:items-end gap-1">
              <span className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold border ${
                shop?.availability?.open && shop?.availability?.accepting_orders
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : shop?.availability?.reason === 'temporary_closure'
                  ? 'bg-purple-50 text-purple-800 border-purple-200'
                  : shop?.availability?.reason === 'orders_disabled'
                  ? 'bg-red-50 text-red-800 border-red-200'
                  : 'bg-amber-50 text-amber-800 border-amber-200'
              }`}>
                <span className={`w-2 h-2 rounded-full ${
                  shop?.availability?.open && shop?.availability?.accepting_orders
                    ? 'bg-emerald-500 animate-pulse'
                    : 'bg-amber-500'
                }`} />
                <span>
                  {shop?.availability?.status_banner || (isOnline ? 'Open – Accepting Orders' : 'Closed')}
                </span>
              </span>
              {shop?.availability?.hours_today && (
                <span className="text-[10.5px] text-slate-500 font-mono">
                  Today's Hours: {shop.availability.hours_today}
                </span>
              )}
            </div>
          </div>

          {/* Hero Pitch */}
          <div className="text-center max-w-2xl mx-auto mb-8">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-50 border border-blue-200 text-blue-700 text-xs font-extrabold mb-3">
              <Zap className="w-3.5 h-3.5 text-blue-600" />
              <span>Instant Counter Dispatch · Zero Queue Waiting</span>
            </span>

            <h2 className="text-3xl sm:text-4xl md:text-5xl font-black text-slate-900 tracking-tight leading-tight mb-3">
              Print Smarter.<br />
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-blue-600 to-indigo-600">
                Skip The Counter Queue.
              </span>
            </h2>

            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed max-w-lg mx-auto">
              Upload documents straight from your phone or PC, select exact print options, preview your itemized bill, and collect prints instantly at <strong>{shop?.name || 'our counter'}</strong>.
            </p>
          </div>

          {/* Primary Action Buttons */}
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3.5 max-w-md mx-auto mb-6">
            <button
              onClick={handleStartPrinting}
              className="w-full sm:w-auto flex-1 inline-flex items-center justify-center gap-2.5 px-7 py-3.5 rounded-2xl text-sm font-extrabold text-white bg-blue-600 hover:bg-blue-700 shadow-md shadow-blue-500/25 transition-all hover:-translate-y-0.5 active:translate-y-0"
            >
              <Upload className="w-4 h-4" />
              <span>Upload &amp; Print Documents</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            {whatsappUrl && (
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-2xl text-xs font-extrabold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 transition-all"
                title="Send via WhatsApp"
              >
                <MessageCircle className="w-4 h-4 text-emerald-600" />
                <span>WhatsApp Print</span>
              </a>
            )}
          </div>

          {/* Quick Track Order Pill (Responsive & Never Cut Off) */}
          <div className="pt-4 border-t border-slate-100 w-full max-w-md mx-auto">
            <form 
              onSubmit={handleTrackSubmit}
              className="w-full flex items-center gap-2 bg-slate-50 hover:bg-slate-100/80 p-1.5 rounded-2xl border border-slate-200/90 transition shadow-2xs"
            >
              <div className="flex items-center gap-1.5 pl-2.5 text-slate-500 shrink-0">
                <Search className="w-4 h-4 text-blue-600" />
                <span className="text-[11px] font-extrabold text-slate-700 hidden sm:inline">Track Order:</span>
              </div>
              <input
                type="text"
                value={trackOrderId}
                onChange={(e) => setTrackOrderId(e.target.value)}
                placeholder="Enter Order # or Job ID"
                className="flex-1 min-w-0 px-2 py-1.5 text-xs font-mono font-bold bg-transparent border-0 focus:outline-none text-slate-900 placeholder:text-slate-400"
              />
              <button
                type="submit"
                className="px-4 py-2 bg-slate-900 hover:bg-black text-white text-xs font-extrabold rounded-xl transition shrink-0 flex items-center gap-1.5 shadow-xs"
              >
                <span>Track</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>
        </section>

        {/* Transparent Rates Grid */}
        <section className="brand-card bg-white border border-slate-200/90 rounded-3xl p-5 sm:p-6 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">Standard Printing Rates</h3>
              <p className="text-[11px] text-slate-500">Official counter rates for {shop?.name || 'this shop'}. No hidden fees.</p>
            </div>
            <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 text-[10px] font-black uppercase">
              75 GSM Standard Paper
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 text-center">
              <span className="text-[11px] font-bold text-slate-500 uppercase block">B&amp;W Single</span>
              <div className="text-xl font-black text-slate-900 mt-1">₹{pricing.bw_single}</div>
              <span className="text-[10px] text-slate-400">per page</span>
            </div>

            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 text-center">
              <span className="text-[11px] font-bold text-slate-500 uppercase block">B&amp;W Duplex</span>
              <div className="text-xl font-black text-slate-900 mt-1">₹{pricing.bw_double}</div>
              <span className="text-[10px] text-slate-400">per double sheet</span>
            </div>

            <div className="p-3.5 rounded-2xl bg-purple-50/60 border border-purple-200/80 text-center">
              <span className="text-[11px] font-bold text-purple-700 uppercase block">Color Single</span>
              <div className="text-xl font-black text-purple-900 mt-1">₹{pricing.color_single}</div>
              <span className="text-[10px] text-purple-600">per page</span>
            </div>

            <div className="p-3.5 rounded-2xl bg-purple-50/60 border border-purple-200/80 text-center">
              <span className="text-[11px] font-bold text-purple-700 uppercase block">Color Duplex</span>
              <div className="text-xl font-black text-purple-900 mt-1">₹{pricing.color_double}</div>
              <span className="text-[10px] text-purple-600">per double sheet</span>
            </div>
          </div>
        </section>

        {/* Available Shop Products & Stationery Catalogue */}
        {products.length > 0 && (
          <section className="brand-card bg-white border border-slate-200/90 rounded-3xl p-5 sm:p-6 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-5 pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                  <ShoppingBag className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-black text-slate-900">Stationery &amp; Store Items</h3>
                  <p className="text-[11px] text-slate-500">Pick up notebooks, pens, folders, and reams instantly at our counter.</p>
                </div>
              </div>

              <Link
                to={`/shop/${shopSlug || 'smart-printing'}/products`}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-600 hover:text-blue-700 hover:underline"
              >
                <span>View Full Catalogue ({products.length})</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </Link>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3.5">
              {products.slice(0, 4).map((prod) => (
                <div
                  key={prod.id}
                  className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 flex flex-col justify-between hover:bg-white hover:shadow-xs transition"
                >
                  <div>
                    {/* Image / Thumbnail */}
                    <div className="w-full aspect-square rounded-xl bg-white border border-slate-200 mb-2.5 overflow-hidden flex items-center justify-center">
                      {prod.image ? (
                        <img src={prod.image} alt={prod.name} className="w-full h-full object-cover" />
                      ) : (
                        <ShoppingBag className="w-8 h-8 text-slate-300" />
                      )}
                    </div>

                    <span className="text-[9px] font-bold uppercase tracking-wider text-blue-600 bg-blue-50 px-2 py-0.5 rounded-full border border-blue-100 block w-fit mb-1">
                      {prod.category}
                    </span>

                    <h4 className="text-xs font-bold text-slate-900 line-clamp-1 leading-snug" title={prod.name}>
                      {prod.name}
                    </h4>

                    {prod.description && (
                      <p className="text-[10px] text-slate-400 line-clamp-1 mt-0.5">
                        {prod.description}
                      </p>
                    )}
                  </div>

                  <div className="mt-2.5 pt-2 border-t border-slate-200/60 flex items-center justify-between gap-1">
                    <div>
                      <div className="flex items-baseline gap-1">
                        <span className="text-xs font-black text-slate-900 font-mono">₹{prod.price}</span>
                        {prod.original_price && prod.original_price > prod.price && (
                          <span className="text-[9px] text-slate-400 line-through font-mono">₹{prod.original_price}</span>
                        )}
                      </div>
                      <span className={`text-[9px] font-bold block ${prod.stock > 0 ? 'text-emerald-600' : 'text-rose-500'}`}>
                        {prod.stock > 0 ? 'In Stock' : 'Out of Stock'}
                      </span>
                    </div>

                    <Link
                      to={`/shop/${shopSlug || 'smart-printing'}/products`}
                      className="px-2.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold text-[10px] rounded-lg shadow-2xs transition flex items-center gap-1 shrink-0"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Buy</span>
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Simple 3-Step Process */}
        <section className="brand-card bg-white border border-slate-200/90 rounded-3xl p-6 sm:p-7 shadow-sm">
          <div className="text-center mb-6">
            <span className="px-3 py-1 rounded-full bg-slate-100 text-slate-700 font-extrabold text-[10px] uppercase tracking-wider">
              How It Works
            </span>
            <h3 className="text-base sm:text-lg font-black text-slate-900 mt-1">Fast 3-Step Ordering</h3>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-left">
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/70 relative">
              <div className="w-8 h-8 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center font-black text-xs mb-3">
                1
              </div>
              <h4 className="text-xs font-black text-slate-900 mb-1">Upload Documents</h4>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                Drop your PDF, Word, PowerPoint, Excel, or Photo files directly from any device.
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/70 relative">
              <div className="w-8 h-8 rounded-xl bg-indigo-100 text-indigo-700 flex items-center justify-center font-black text-xs mb-3">
                2
              </div>
              <h4 className="text-xs font-black text-slate-900 mb-1">Customize &amp; Bill Preview</h4>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                Select B&amp;W or Color, Single or Double-Sided, N-Up layout, and review your itemized receipt.
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/70 relative">
              <div className="w-8 h-8 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center font-black text-xs mb-3">
                3
              </div>
              <h4 className="text-xs font-black text-slate-900 mb-1">Pay Online or at Desk</h4>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                Pay via UPI QR (GPay/PhonePe/Paytm) or choose "Pay Cash at Counter" upon collection.
              </p>
            </div>
          </div>
        </section>

        {/* Shop Features & Security Guarantee */}
        <section className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-left">
          <div className="p-3.5 rounded-2xl bg-white border border-slate-200 shadow-xs flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
              <Zap className="w-4 h-4" />
            </div>
            <div>
              <h5 className="text-xs font-bold text-slate-900">Zero Wait</h5>
              <p className="text-[10px] text-slate-400">Direct printer spool</p>
            </div>
          </div>

          <div className="p-3.5 rounded-2xl bg-white border border-slate-200 shadow-xs flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div>
              <h5 className="text-xs font-bold text-slate-900">100% Private</h5>
              <p className="text-[10px] text-slate-400">Auto-deleted after print</p>
            </div>
          </div>

          <div className="p-3.5 rounded-2xl bg-white border border-slate-200 shadow-xs flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center shrink-0">
              <FileText className="w-4 h-4" />
            </div>
            <div>
              <h5 className="text-xs font-bold text-slate-900">All Formats</h5>
              <p className="text-[10px] text-slate-400">PDF, Word, PPT &amp; Img</p>
            </div>
          </div>

          <div className="p-3.5 rounded-2xl bg-white border border-slate-200 shadow-xs flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
              <Printer className="w-4 h-4" />
            </div>
            <div>
              <h5 className="text-xs font-bold text-slate-900">Laser Quality</h5>
              <p className="text-[10px] text-slate-400">Crisp monochrome &amp; color</p>
            </div>
          </div>
        </section>

        {/* Shop Info & Hours Footer */}
        <footer className="text-center pt-6 pb-4 border-t border-slate-200 text-xs text-slate-500 space-y-2">
          <p className="font-bold text-slate-700">
            {shop?.name || 'Smart Printing & Xerox'} • {shop?.address || 'Bengaluru'}
          </p>
          <div className="flex items-center justify-center gap-3 text-[11px] text-slate-400">
            {shop?.phone && <span>📞 Phone: {shop.phone}</span>}
            <span>•</span>
            <span>🕒 Open Mon–Sat 8:30 AM – 9:30 PM</span>
          </div>
          <p className="text-[10px] text-slate-400">
            Powered by PrintNest Platform • End-to-End Encrypted Print Dispatcher
          </p>
        </footer>
      </main>
    </div>
  );
}
