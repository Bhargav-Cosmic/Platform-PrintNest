import React, { useState, useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useCustomerAuth } from '../context/CustomerAuthContext';
import { 
  Printer, LayoutDashboard, FileText, CreditCard, Bell, 
  User, HelpCircle, LogOut, Upload, Plus, ChevronRight, Menu, X, QrCode, ArrowRight
} from 'lucide-react';
import { getLastShopSlug, parseShopSlugFromInput, saveLastShopSlug } from '../utils/customerShopSession';

export default function CustomerLayout({ children }) {
  const { customer, logout, token } = useCustomerAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [shopQrPromptOpen, setShopQrPromptOpen] = useState(false);
  const [shopCodeInput, setShopCodeInput] = useState('');
  const [shopCodeError, setShopCodeError] = useState('');

  // Poll or fetch unread notifications count
  useEffect(() => {
    let active = true;
    if (token) {
      fetch('/api/customer/notifications', {
        headers: { Authorization: `Bearer ${token}` }
      })
        .then(r => r.json())
        .then(d => {
          if (active && d.success) {
            setUnreadNotifications(d.unread_count || 0);
          }
        })
        .catch(() => {});
    }
    return () => { active = false; };
  }, [token, location.pathname]);

  const navItems = [
    { name: 'Dashboard', path: '/customer/dashboard', icon: LayoutDashboard },
    { name: 'My Orders', path: '/customer/orders', icon: FileText },
    { name: 'Transactions', path: '/customer/transactions', icon: CreditCard },
    { 
      name: 'Notifications', 
      path: '/customer/notifications', 
      icon: Bell, 
      badge: unreadNotifications > 0 ? unreadNotifications : null 
    },
    { name: 'Profile', path: '/customer/profile', icon: User },
    { name: 'Help & Support', path: '/customer/support', icon: HelpCircle }
  ];

  const handleStartNewPrint = () => {
    const lastSlug = getLastShopSlug();
    if (lastSlug) {
      navigate(`/shop/${lastSlug}`);
      return;
    }
    setShopCodeInput('');
    setShopCodeError('');
    setShopQrPromptOpen(true);
  };

  const handleOpenShopFromPrompt = (e) => {
    e.preventDefault();
    const parsedSlug = parseShopSlugFromInput(shopCodeInput);
    if (!parsedSlug) {
      setShopCodeError('Scan the shop QR code with your phone camera, or paste the shop link / shop code (e.g. sagar-xerox).');
      return;
    }
    saveLastShopSlug(parsedSlug);
    setShopQrPromptOpen(false);
    navigate(`/shop/${parsedSlug}`);
  };

  const handleLogout = async () => {
    await logout();
    navigate('/');
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col text-slate-800">
      {/* Top Navbar */}
      <header className="sticky top-0 z-40 bg-white border-b border-slate-200 shadow-xs h-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-full flex items-center justify-between">
          {/* Brand */}
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="md:hidden p-2 text-slate-600 hover:text-slate-900 rounded-xl hover:bg-slate-100"
              aria-label="Toggle navigation menu"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>

            <Link to="/customer/dashboard" className="flex items-center gap-2 group">
              <div className="w-9 h-9 rounded-xl bg-blue-600 flex items-center justify-center text-white shadow-brand">
                <Printer className="w-5 h-5" />
              </div>
              <div>
                <span className="text-lg font-black tracking-tight text-slate-900 leading-none">
                  Print<span className="text-blue-600">Nest</span>
                </span>
                <span className="hidden sm:inline-block ml-2 px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 font-extrabold text-[10px] uppercase tracking-wider">
                  Customer Portal
                </span>
              </div>
            </Link>
          </div>

          {/* Right Action Icons */}
          <div className="flex items-center gap-3">
            {/* Start New Print CTA */}
            <button
              onClick={handleStartNewPrint}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-xs shadow-sm transition"
            >
              <Plus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Start New Print</span>
              <span className="sm:hidden">Print</span>
            </button>

            {/* Notification Bell */}
            <Link
              to="/customer/notifications"
              className="p-2 text-slate-500 hover:text-blue-600 hover:bg-slate-50 rounded-xl relative transition"
              title="Notifications"
            >
              <Bell className="w-5 h-5" />
              {unreadNotifications > 0 && (
                <span className="absolute top-1.5 right-1.5 w-4 h-4 rounded-full bg-red-500 text-white text-[9px] font-black flex items-center justify-center shadow-xs animate-pulse">
                  {unreadNotifications > 9 ? '9+' : unreadNotifications}
                </span>
              )}
            </Link>

            {/* Profile Avatar & Name */}
            <div className="hidden sm:flex items-center gap-2 pl-3 border-l border-slate-200">
              <div className="w-8 h-8 rounded-full bg-blue-100 text-blue-700 font-extrabold text-xs flex items-center justify-center">
                {customer?.name?.charAt(0) || 'C'}
              </div>
              <div className="text-left">
                <div className="text-xs font-bold text-slate-900 truncate max-w-[120px]">
                  {customer?.name || 'Customer'}
                </div>
                <div className="text-[10px] text-slate-400 font-mono">
                  {customer?.phone || customer?.email}
                </div>
              </div>
            </div>

            {/* Logout button */}
            <button
              onClick={handleLogout}
              className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-xl transition"
              title="Sign Out"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Body with Sidebar */}
      <div className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 flex gap-6">
        {/* Desktop Sidebar Navigation */}
        <aside className="hidden md:flex flex-col w-60 shrink-0 space-y-6">
          {/* Quick CTA Box */}
          <div className="p-4 rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-700 text-white shadow-sm">
            <h3 className="text-xs font-black uppercase tracking-wider text-blue-200">Express Printing</h3>
            <p className="text-xs text-white/90 mt-1 mb-3">Upload your files &amp; print without queueing.</p>
            <button
              onClick={handleStartNewPrint}
              className="w-full py-2 bg-white text-blue-700 hover:bg-blue-50 rounded-xl font-extrabold text-xs shadow-xs transition flex items-center justify-center gap-1.5"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>New Print Order</span>
            </button>
          </div>

          {/* Navigation Links */}
          <nav className="space-y-1.5 bg-white p-3 rounded-2xl border border-slate-200/80 shadow-xs">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = location.pathname === item.path || (item.path !== '/customer/dashboard' && location.pathname.startsWith(item.path));
              return (
                <Link
                  key={item.name}
                  to={item.path}
                  className={`flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold transition ${
                    isActive
                      ? 'bg-blue-50 text-blue-700 shadow-xs'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <Icon className={`w-4 h-4 ${isActive ? 'text-blue-600' : 'text-slate-400'}`} />
                    <span>{item.name}</span>
                  </div>
                  {item.badge && (
                    <span className="px-2 py-0.5 rounded-full bg-red-500 text-white text-[10px] font-black">
                      {item.badge}
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>

          {/* Customer Summary Mini Card */}
          <div className="p-4 rounded-2xl bg-white border border-slate-200/80 shadow-xs text-xs space-y-2 mt-auto">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-blue-100 text-blue-700 font-extrabold flex items-center justify-center">
                {customer?.name?.charAt(0) || 'C'}
              </div>
              <div className="min-w-0 flex-1">
                <div className="font-bold text-slate-900 truncate">{customer?.name}</div>
                <div className="text-[10px] text-slate-400 font-mono truncate">{customer?.phone || customer?.email}</div>
              </div>
            </div>
            <button
              onClick={handleLogout}
              className="w-full mt-2 py-1.5 text-center text-xs font-bold text-red-600 hover:bg-red-50 rounded-lg transition flex items-center justify-center gap-1.5"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Log out</span>
            </button>
          </div>
        </aside>

        {/* Mobile Slide-down / Dropdown Menu */}
        {mobileMenuOpen && (
          <div className="md:hidden fixed inset-x-0 top-16 z-30 bg-white border-b border-slate-200 shadow-lg p-4 space-y-2">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = location.pathname === item.path;
              return (
                <Link
                  key={item.name}
                  to={item.path}
                  onClick={() => setMobileMenuOpen(false)}
                  className={`flex items-center justify-between px-4 py-3 rounded-xl text-xs font-bold ${
                    isActive ? 'bg-blue-50 text-blue-700' : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <Icon className="w-4 h-4 text-slate-400" />
                    <span>{item.name}</span>
                  </div>
                  {item.badge && (
                    <span className="px-2 py-0.5 rounded-full bg-red-500 text-white text-[10px] font-black">
                      {item.badge}
                    </span>
                  )}
                </Link>
              );
            })}
            <button
              onClick={() => { setMobileMenuOpen(false); handleLogout(); }}
              className="w-full flex items-center gap-3 px-4 py-3 rounded-xl text-xs font-bold text-red-600 hover:bg-red-50"
            >
              <LogOut className="w-4 h-4" />
              <span>Log out</span>
            </button>
          </div>
        )}

        {/* Content View */}
        <main className="flex-1 min-w-0 pb-16 md:pb-6">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar */}
      <nav aria-label="Customer mobile bar" className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white border-t border-slate-200 py-1.5 px-3 flex items-center justify-around shadow-lg">
        {navItems.slice(0, 5).map((item) => {
          const Icon = item.icon;
          const isActive = location.pathname === item.path || (item.path !== '/customer/dashboard' && location.pathname.startsWith(item.path));
          return (
            <Link
              key={item.name}
              to={item.path}
              className={`flex flex-col items-center justify-center py-1 px-1 rounded-xl text-[10px] font-bold transition min-w-[48px] relative ${
                isActive ? 'text-blue-600' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <Icon className={`w-5 h-5 ${isActive ? 'text-blue-600' : 'text-slate-400'}`} />
              <span className="mt-0.5 text-[9px]">{item.name.replace('My ', '')}</span>
              {item.badge && (
                <span className="absolute top-0 right-1 w-3.5 h-3.5 rounded-full bg-red-500 text-white text-[8px] font-black flex items-center justify-center">
                  {item.badge}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      {/* Shop QR / Code Prompt when no shop is selected yet */}
      {shopQrPromptOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Scan Shop QR Code"
          onClick={() => setShopQrPromptOpen(false)}
        >
          <form
            onSubmit={handleOpenShopFromPrompt}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl bg-white border border-slate-200 shadow-2xl p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-blue-50 text-blue-600 border border-blue-200 flex items-center justify-center shrink-0">
                  <QrCode className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900">Select Your Print Shop</h3>
                  <p className="text-xs text-slate-500">Scan the shop&apos;s counter QR code to open that shop directly.</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShopQrPromptOpen(false)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3.5 text-xs text-slate-600 leading-relaxed">
              Point your phone camera at the <strong>PrinttMe QR code</strong> on your print shop&apos;s counter to jump straight to their store, or paste their shop link/code below:
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                Shop Link or Shop Code
              </label>
              <input
                type="text"
                value={shopCodeInput}
                onChange={(e) => { setShopCodeInput(e.target.value); setShopCodeError(''); }}
                placeholder="e.g. sagar-xerox or https://.../shop/sagar-xerox"
                autoFocus
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              {shopCodeError && (
                <p className="mt-1.5 text-xs font-semibold text-red-600">{shopCodeError}</p>
              )}
            </div>

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShopQrPromptOpen(false)}
                className="flex-1 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="flex-1 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5"
              >
                <span>Open Shop</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
