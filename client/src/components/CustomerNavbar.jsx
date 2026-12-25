import React, { useState, useEffect } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { getLastShopSlug } from '../utils/customerShopSession';
import { 
  Printer, Upload, ShoppingBag, User, LogOut, FileText, QrCode, CreditCard,
  UserPlus, LogIn
} from 'lucide-react';

export default function CustomerNavbar({ shop, onOpenAuth }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { shopSlug: routeShopSlug } = useParams();
  const [customer, setCustomer] = useState(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem('printonlineqr_customer');
      if (saved) {
        setCustomer(JSON.parse(saved));
      }
    } catch (e) {
      setCustomer(null);
    }
  }, []);

  const handleLogout = () => {
    localStorage.removeItem('printonlineqr_customer');
    localStorage.removeItem('printonlineqr_customer_token');
    setCustomer(null);
    window.location.reload();
  };

  const slug = routeShopSlug || getLastShopSlug() || 'smart-printing';
  const activeShop = shop?.slug === slug ? shop : null;
  const shopName = activeShop?.name || (routeShopSlug ? 'Loading shop…' : 'Smart Printing & Xerox');
  const shopLogo = activeShop?.logo || activeShop?.logo_url;

  const navLinks = [
    { name: 'QR code', path: `/shop/${slug}/qr`, icon: QrCode, short: 'QR' },
    { name: 'Orders', path: `/shop/${slug}/orders`, icon: FileText, short: 'Orders' },
    { name: 'Print', path: `/shop/${slug}`, icon: Upload, short: 'Print', featured: true },
    { name: 'Shop', path: `/shop/${slug}/products`, icon: ShoppingBag, short: 'Shop' },
    { name: 'Pay', path: `/shop/${slug}/payments`, icon: CreditCard, short: 'Pay' }
  ];

  const handleAuthClick = (mode = 'login') => {
    if (typeof onOpenAuth === 'function') {
      onOpenAuth(mode);
    }
  };

  return (
    <>
      {/* Desktop & Mobile Top Header */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-slate-200/90 shadow-2xs">
        <div className="max-w-6xl mx-auto px-4 py-2.5 sm:py-0 min-h-[68px] sm:h-16 flex items-center justify-between gap-3">
          {/* Brand & Shop Branding */}
          <div className="flex items-center gap-3 min-w-0">
            <Link to={`/shop/${slug}`} className="flex items-center gap-2.5 group min-w-0">
              {shopLogo ? (
                <img 
                  src={shopLogo} 
                  alt={shopName} 
                  className="w-9 h-9 rounded-xl object-contain border border-slate-200 bg-white p-0.5 shrink-0" 
                />
              ) : (
                <div className="w-9 h-9 rounded-xl overflow-hidden bg-white border border-slate-200 shadow-sm shrink-0 group-hover:scale-[1.03] transition-transform">
                  <img src="/printme-logo.jpg?v=printtme" alt="PrinttMe" className="w-full h-full object-cover" />
                </div>
              )}
              <div className="min-w-0">
                <div className="text-lg font-black tracking-tight text-[#0B2252] leading-none">
                  Printt<span className="text-[#0070F3]">Me</span>
                </div>
                <div className="text-[11px] font-bold text-slate-500 truncate max-w-[140px] sm:max-w-[200px] mt-0.5">
                  {shopName}
                </div>
              </div>
            </Link>
          </div>

          {/* Desktop Nav Links */}
          <nav aria-label="Shop navigation" className="hidden md:flex items-center gap-1 bg-slate-100/70 p-1 rounded-2xl border border-slate-200/70">
            {navLinks.map((link) => {
              const isActive = location.pathname === link.path;
              const Icon = link.icon;
              return (
                <Link
                  key={link.name}
                  to={link.path}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all duration-150 ${
                    isActive
                      ? 'bg-white text-blue-700 shadow-xs border border-slate-200/70'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                  }`}
                >
                  <Icon className={`w-3.5 h-3.5 ${isActive ? 'text-blue-600' : 'text-slate-400'}`} />
                  {link.name}
                </Link>
              );
            })}
          </nav>

          {/* Customer Auth Profile / Login & Register Buttons */}
          <div className="hidden md:flex items-center gap-2">
            {customer ? (
              <div className="flex items-center gap-2.5 pl-3 border-l border-slate-200">
                <Link to="/customer/dashboard" className="flex items-center gap-2 group" title="Open Customer Dashboard">
                  <div className="w-8 h-8 rounded-full bg-blue-100 text-blue-700 font-extrabold text-xs flex items-center justify-center group-hover:bg-blue-600 group-hover:text-white transition">
                    {customer.name?.charAt(0) || 'C'}
                  </div>
                  <div className="text-left">
                    <div className="text-xs font-bold text-slate-900 group-hover:text-blue-600 transition truncate max-w-[120px]">{customer.name}</div>
                    <div className="text-[10px] text-slate-500">{customer.phone || customer.email}</div>
                  </div>
                </Link>
                <Link
                  to="/customer/dashboard"
                  className="px-2.5 py-1 text-[11px] font-extrabold rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200 transition"
                >
                  Dashboard
                </Link>
                <button
                  type="button"
                  onClick={handleLogout}
                  title="Log out"
                  className="p-1.5 text-slate-400 hover:text-red-500 rounded-lg hover:bg-slate-100 transition"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleAuthClick('login')}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-slate-700 hover:text-blue-600 rounded-xl border border-slate-300 hover:border-blue-400 bg-white transition cursor-pointer"
                >
                  <LogIn className="w-3.5 h-3.5 text-slate-500" />
                  Login
                </button>
                <button
                  type="button"
                  onClick={() => handleAuthClick('register')}
                  className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-extrabold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-sm transition cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  Register
                </button>
              </div>
            )}
          </div>

          {/* Mobile Right Action */}
          <div className="md:hidden flex items-center gap-1.5">
            {customer ? (
              <div className="flex items-center gap-1.5">
                <Link to="/customer/dashboard" className="w-7 h-7 rounded-full bg-blue-100 text-blue-700 font-bold text-xs flex items-center justify-center">
                  {customer.name?.charAt(0) || 'C'}
                </Link>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="p-1 text-slate-400 hover:text-red-500"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleAuthClick('login')}
                  className="px-2.5 py-1 text-slate-700 text-xs font-bold rounded-lg border border-slate-300 bg-white"
                >
                  Login
                </button>
                <button
                  type="button"
                  onClick={() => handleAuthClick('register')}
                  className="px-2.5 py-1 bg-blue-600 text-white text-xs font-bold rounded-lg"
                >
                  Register
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Mobile Bottom Navigation Bar (Persistent at bottom for phone users) */}
      <nav aria-label="Customer navigation" className="md:hidden fixed bottom-0 left-0 right-0 z-50 bg-white border-t border-slate-200 py-1.5 px-2 flex items-center justify-around shadow-lg">
        {navLinks.map((link) => {
          const isActive = location.pathname === link.path;
          const Icon = link.icon;
          return (
            <Link
              key={link.name}
              to={link.path}
              className={`relative flex flex-col items-center justify-center py-1 px-1 rounded-xl text-[10px] font-bold transition min-w-[48px] ${link.featured ? 'z-10 -mt-5 min-w-[60px]' : ''} ${
                isActive ? 'text-blue-600' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <span className={link.featured ? `flex h-14 w-14 items-center justify-center rounded-full border-[4px] border-white bg-gradient-to-br from-blue-500 to-indigo-700 text-white shadow-lg ring-2 ring-blue-200 transition-transform duration-300 ${isActive ? 'scale-105 animate-pulse' : 'hover:scale-105'}` : 'flex h-7 items-center justify-center'}>
                <Icon className={link.featured ? 'h-6 w-6' : `w-5 h-5 ${isActive ? 'text-blue-600' : 'text-slate-400'}`} />
              </span>
              <span className={link.featured ? 'mt-0.5 text-blue-700' : 'mt-0.5'}>{link.short}</span>
            </Link>
          );
        })}
      </nav>
    </>
  );
}
