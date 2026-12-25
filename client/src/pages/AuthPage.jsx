import React, { useState, useEffect } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { 
  Printer, Store, User, Mail, Lock, Phone, 
  ArrowRight, ShieldCheck, CheckCircle2, AlertCircle, ArrowLeft,
  Eye, EyeOff, Sparkles
} from 'lucide-react';

import { useCustomerAuth } from '../context/CustomerAuthContext';
import PrintMeLogo from '../components/PrintMeLogo';
import { ShopSearchBox, ShopQrScannerModal } from '../components/ShopFinderAndQrModal';
import { saveLastShopSlug } from '../utils/customerShopSession';

export default function AuthPage({ mode: initialMode = 'login' }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { login: customerLogin, register: customerRegister } = useCustomerAuth();
  const [role, setRole] = useState(() => {
    if (location.state?.from?.pathname?.startsWith('/customer') || location.search.includes('role=customer')) {
      return 'customer';
    }
    return 'merchant';
  });
  const [mode, setMode] = useState(initialMode); // 'login' or 'register'
  const isRegister = mode === 'register';

  // Form State
  const [form, setForm] = useState({ 
    shop_name: '', 
    owner_name: '', 
    name: '',
    email: '', 
    phone: '', 
    password: '' 
  });
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [selectedCustomerShop, setSelectedCustomerShop] = useState(() => {
    const params = new URLSearchParams(location.search);
    const shopParam = params.get('shop')?.trim();
    return shopParam ? { slug: shopParam, name: shopParam } : null;
  });
  const [qrScannerOpen, setQrScannerOpen] = useState(false);

  useEffect(() => {
    setMode(initialMode);
    setError('');
  }, [initialMode]);

  const passwordChecks = [
    { label: 'At least 8 characters', ok: form.password.length >= 8 },
    { label: '1 uppercase letter (A-Z)', ok: /[A-Z]/.test(form.password) },
    { label: '1 lowercase letter (a-z)', ok: /[a-z]/.test(form.password) },
    { label: '1 number (0-9)', ok: /[0-9]/.test(form.password) },
    { label: '1 special character (@#$!%...)', ok: /[^A-Za-z0-9\s]/.test(form.password) },
    { label: 'No spaces', ok: form.password.length > 0 && !/\s/.test(form.password) }
  ];

  const isEmailFormatValid = (val) => /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(String(val || '').trim());

  const onSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const trimmedEmail = form.email.trim().toLowerCase();
    if (role === 'merchant' || isRegister || trimmedEmail.includes('@')) {
      if (!isEmailFormatValid(trimmedEmail)) {
        setError('Please enter a valid email address including @ and domain (e.g. name@gmail.com).');
        return;
      }
    }

    if (isRegister) {
      if (role === 'customer' && form.phone.replace(/[^0-9]/g, '').length < 10) {
        setError('Please enter a valid 10-digit mobile number.');
        return;
      }
      const failedRule = passwordChecks.find(rule => !rule.ok);
      if (failedRule) {
        setError(`Strong password required: ${failedRule.label}.`);
        return;
      }
    }

    setLoading(true);

    try {
      if (role === 'merchant') {
        const endpoint = isRegister ? '/api/auth/register' : '/api/auth/login';
        const body = {
          shop_name: form.shop_name,
          owner_name: form.owner_name,
          email: trimmedEmail,
          phone: form.phone,
          password: form.password
        };

        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body)
        });

        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.message || 'Authentication failed. Please check your credentials.');
        }

        localStorage.setItem('printnest_admin_token', data.data.session_token);
        localStorage.setItem('printqr_admin_token', data.data.session_token);
        sessionStorage.setItem('printqr_admin_token', data.data.session_token);
        localStorage.setItem('printniq_session', JSON.stringify(data.data));
        navigate('/admin');
      } else {
        // Customer Auth via CustomerAuthContext so protected routes update immediately
        if (isRegister) {
          await customerRegister({
            name: (form.name || form.owner_name || '').trim(),
            phone: form.phone.trim(),
            email: trimmedEmail,
            password: form.password
          });
        } else {
          await customerLogin(trimmedEmail || form.phone.trim(), form.password);
        }
        if (selectedCustomerShop?.slug) {
          saveLastShopSlug(selectedCustomerShop.slug);
          navigate(`/shop/${selectedCustomerShop.slug}`, { replace: true });
        } else {
          const destination = location.state?.from?.pathname || '/customer/dashboard';
          navigate(destination, { replace: true });
        }
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const update = (k) => (e) => setForm(prev => ({ ...prev, [k]: e.target.value }));

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center py-10 sm:px-6 lg:px-8 text-slate-900 selection:bg-blue-600 selection:text-white">
      {/* Brand Header */}
      <div className="sm:mx-auto sm:w-full sm:max-w-md text-center px-4">
        <Link to="/" className="inline-flex items-center mb-3 group">
          <PrintMeLogo size="lg" />
        </Link>
        <h1 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
          {role === 'merchant'
            ? (isRegister ? 'Register Your Print Shop' : 'Merchant Admin Sign In')
            : (isRegister ? 'Create Customer Account' : 'Customer Sign In')}
        </h1>
        <p className="mt-1 text-xs sm:text-sm font-medium text-slate-600">
          {role === 'merchant'
            ? (isRegister ? '3-Day Free Trial included. Automatic QR & desktop agent setup.' : 'Access your live queue, orders, pricing, and print agent.')
            : (isRegister ? 'Save your print orders and download receipts anytime.' : 'Access your print jobs, order history, and receipts.')}
        </p>
      </div>

      <div className="mt-6 sm:mx-auto sm:w-full sm:max-w-md px-4">
        <div className="bg-white py-8 px-6 sm:px-8 shadow-xl border border-slate-200/90 rounded-3xl">
          {/* Account Type Selector (Merchant vs Customer) */}
          <div className="flex items-center justify-center gap-2 mb-4 p-1 bg-slate-100 rounded-xl border border-slate-200 text-xs font-bold">
            <button
              type="button"
              onClick={() => { setRole('merchant'); setError(''); }}
              className={`flex-1 py-1.5 rounded-lg transition ${
                role === 'merchant' ? 'bg-white text-blue-700 shadow-xs border border-slate-200' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Shop Merchant
            </button>
            <button
              type="button"
              onClick={() => { setRole('customer'); setError(''); }}
              className={`flex-1 py-1.5 rounded-lg transition ${
                role === 'customer' ? 'bg-white text-blue-700 shadow-xs border border-slate-200' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Print Customer
            </button>
          </div>

          {/* Mode Selector Tabs (Sign In vs Register) */}
          <div className="flex p-1 bg-slate-100 rounded-xl mb-6 border border-slate-200">
            <button
              type="button"
              onClick={() => { setMode('login'); setError(''); }}
              className={`flex-1 py-2 text-xs font-bold rounded-lg transition ${
                mode === 'login'
                  ? 'bg-white text-blue-700 shadow-xs border border-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => { setMode('register'); setError(''); }}
              className={`flex-1 py-2 text-xs font-bold rounded-lg transition ${
                mode === 'register'
                  ? 'bg-white text-blue-700 shadow-xs border border-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {role === 'merchant' ? 'Register Shop (Trial)' : 'Create Account'}
            </button>
          </div>

          {error && (
            <div className="mb-5 p-3.5 bg-red-50 border border-red-200 rounded-xl flex items-center gap-2.5 text-xs text-red-700 font-bold">
              <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={onSubmit} className="space-y-4">
            {/* Merchant-only shop name */}
            {isRegister && role === 'merchant' && (
              <div>
                <label className="block text-xs font-bold text-slate-800 uppercase tracking-wider mb-1.5">
                  Print Shop Name
                </label>
                <div className="relative">
                  <Store className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    required
                    placeholder="e.g. Vinayaka Xerox &amp; Prints"
                    value={form.shop_name}
                    onChange={update('shop_name')}
                    className="w-full pl-10 pr-4 py-2.5 bg-white border border-slate-300 rounded-xl text-sm font-semibold text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100 transition"
                  />
                </div>
              </div>
            )}

            {/* Name field for Register */}
            {isRegister && (
              <div>
                <label className="block text-xs font-bold text-slate-800 uppercase tracking-wider mb-1.5">
                  {role === 'merchant' ? 'Owner Full Name' : 'Customer Name'}
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    required
                    placeholder="e.g. Nani Kumar"
                    value={role === 'merchant' ? form.owner_name : form.name}
                    onChange={update(role === 'merchant' ? 'owner_name' : 'name')}
                    className="w-full pl-10 pr-4 py-2.5 bg-white border border-slate-300 rounded-xl text-sm font-semibold text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100 transition"
                  />
                </div>
              </div>
            )}

            {/* Email or Identifier field */}
            <div>
              <label className="block text-xs font-bold text-slate-800 uppercase tracking-wider mb-1.5">
                {role === 'merchant' || isRegister ? 'Unique Email Address' : 'Email Address or Mobile'}
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type={role === 'merchant' || isRegister ? 'email' : 'text'}
                  required
                  placeholder={role === 'merchant' || isRegister ? 'name@gmail.com' : 'name@gmail.com or 9876543210'}
                  value={form.email}
                  onChange={update('email')}
                  className="w-full pl-10 pr-4 py-2.5 bg-white border border-slate-300 rounded-xl text-sm font-semibold text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100 transition"
                />
              </div>
            </div>

            {/* Phone on register (for both Merchant and Customer) */}
            {isRegister && (
              <div>
                <label className="block text-xs font-bold text-slate-800 uppercase tracking-wider mb-1.5">
                  {role === 'merchant' ? 'Mobile Phone (For WhatsApp Orders)' : 'Mobile Phone (10 Digits)'}
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="tel"
                    required={role === 'customer'}
                    placeholder="9876543210"
                    value={form.phone}
                    onChange={update('phone')}
                    className="w-full pl-10 pr-4 py-2.5 bg-white border border-slate-300 rounded-xl text-sm font-semibold text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100 transition"
                  />
                </div>
              </div>
            )}

            {/* Password with Eye Toggle */}
            <div>
              <label className="block text-xs font-bold text-slate-800 uppercase tracking-wider mb-1.5">
                {isRegister ? 'Unique Strong Password' : 'Password'}
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={isRegister ? 8 : 1}
                  placeholder="••••••••"
                  value={form.password}
                  onChange={update('password')}
                  className="w-full pl-10 pr-11 py-2.5 bg-white border border-slate-300 rounded-xl text-sm font-semibold text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100 transition"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1"
                  tabIndex={-1}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              {isRegister && (
                <div className="mt-2.5 p-3 bg-slate-50 rounded-xl border border-slate-200/80 grid grid-cols-1 xs:grid-cols-2 gap-1.5">
                  {passwordChecks.map((rule) => (
                    <div key={rule.label} className={`flex items-center gap-1.5 text-[11px] font-semibold ${rule.ok ? 'text-emerald-700' : 'text-slate-500'}`}>
                      <CheckCircle2 className={`w-3.5 h-3.5 shrink-0 ${rule.ok ? 'text-emerald-600' : 'text-slate-300'}`} />
                      <span>{rule.label}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {role === 'customer' && (
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  Print Shop (Optional — Name, ID, or QR)
                </label>
                <ShopSearchBox
                  placeholder="Enter shop name or ID to open after login..."
                  initialValue={selectedCustomerShop?.name || ''}
                  selectedShop={selectedCustomerShop}
                  onClearSelected={() => setSelectedCustomerShop(null)}
                  onSelectShop={(shop) => setSelectedCustomerShop(shop)}
                  onOpenQrScanner={() => setQrScannerOpen(true)}
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Leave blank to open your Customer Dashboard, or pick/scan a shop to redirect there directly.
                </p>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3.5 bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-sm rounded-xl shadow-md flex items-center justify-center gap-2 transition disabled:opacity-60 cursor-pointer mt-2"
            >
              {loading ? (
                <>
                  <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  <span>Authenticating...</span>
                </>
              ) : (
                <>
                  <span>
                    {role === 'merchant'
                      ? (isRegister ? 'Start 3-Day Free Trial' : 'Sign In to Dashboard')
                      : (isRegister ? 'Create Customer Account' : 'Sign In to PrinttMe')}
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>

          {/* Bottom helper */}
          <div className="mt-6 text-center pt-4 border-t border-slate-200 text-xs text-slate-600 font-medium">
            {isRegister ? (
              <span>
                Already have an account?{' '}
                <button
                  type="button"
                  onClick={() => { setMode('login'); setError(''); }}
                  className="font-bold text-blue-700 hover:underline"
                >
                  Sign In
                </button>
              </span>
            ) : (
              <span>
                Don't have an account yet?{' '}
                <button
                  type="button"
                  onClick={() => { setMode('register'); setError(''); }}
                  className="font-bold text-blue-700 hover:underline"
                >
                  Create one here
                </button>
              </span>
            )}
          </div>
        </div>

        <div className="mt-5 text-center">
          <Link to="/" className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-blue-700 transition">
            <ArrowLeft className="w-3.5 h-3.5" /> Back to PrinttMe Home
          </Link>
        </div>
      </div>

      <ShopQrScannerModal
        isOpen={qrScannerOpen}
        onClose={() => setQrScannerOpen(false)}
        onShopDetected={(shop) => setSelectedCustomerShop(shop)}
      />
    </div>
  );
}
