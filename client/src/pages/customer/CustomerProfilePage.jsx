import React, { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { LogOut, Mail, Phone, UserRound } from 'lucide-react';
import CustomerNavbar from '../../components/CustomerNavbar';
import CustomerAuthModal from '../../components/CustomerAuthModal';

function readSavedCustomer() {
  try {
    return JSON.parse(localStorage.getItem('printonlineqr_customer') || 'null');
  } catch {
    return null;
  }
}

export default function CustomerProfilePage() {
  const { shopSlug } = useParams();
  const [shop, setShop] = useState(null);
  const [customer, setCustomer] = useState(readSavedCustomer);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [shopLoading, setShopLoading] = useState(true);
  const [shopError, setShopError] = useState('');

  useEffect(() => {
    let active = true;
    fetch(`/api/shops/${encodeURIComponent(shopSlug || 'smart-printing')}`)
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.message || 'Could not load this shop.');
        if (active) setShop(result.data);
      })
      .catch((error) => {
        if (active) setShopError(error.message || 'Could not load shop profile context.');
      })
      .finally(() => {
        if (active) setShopLoading(false);
      });

    return () => { active = false; };
  }, [shopSlug]);

  const handleLogout = () => {
    localStorage.removeItem('printonlineqr_customer');
    localStorage.removeItem('printonlineqr_customer_token');
    window.location.reload();
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 pb-20 md:pb-0">
      <CustomerNavbar shop={shop} onOpenAuth={() => setAuthModalOpen(true)} />
      <main className="max-w-2xl mx-auto px-4 py-10">
        <div className="mb-6 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-50 text-blue-700">
            <UserRound className="h-7 w-7" />
          </div>
          <h1 className="mt-3 text-2xl font-black tracking-tight text-slate-900">Your profile</h1>
          <p className="mt-1 text-sm text-slate-500">
            {shopLoading ? 'Loading shop details…' : `Manage your customer account for ${shop?.name || 'this shop'}.`}
          </p>
        </div>

        {shopError && <p role="alert" className="mb-4 text-center text-sm text-red-700">{shopError}</p>}

        {customer ? (
          <section className="brand-card bg-white p-6 shadow-modal sm:p-8">
            <div className="flex items-center gap-4 border-b border-slate-100 pb-5">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-blue-100 font-bold text-blue-700">
                {customer.name?.charAt(0) || 'C'}
              </div>
              <div>
                <h2 className="text-lg font-bold text-slate-900">{customer.name || 'Customer'}</h2>
                <p className="text-xs text-slate-500">PrintNest customer account</p>
              </div>
            </div>
            <dl className="space-y-4 py-5 text-sm">
              {customer.phone && (
                <div className="flex items-center gap-3">
                  <Phone className="h-4 w-4 text-blue-600" />
                  <div><dt className="text-xs text-slate-500">Phone</dt><dd className="font-medium text-slate-800">{customer.phone}</dd></div>
                </div>
              )}
              {customer.email && (
                <div className="flex items-center gap-3">
                  <Mail className="h-4 w-4 text-blue-600" />
                  <div><dt className="text-xs text-slate-500">Email</dt><dd className="font-medium text-slate-800">{customer.email}</dd></div>
                </div>
              )}
            </dl>
            <div className="flex flex-wrap gap-3 border-t border-slate-100 pt-5">
              <Link to={`/shop/${shopSlug || 'smart-printing'}/orders`} className="btn-primary text-xs">View my orders</Link>
              <button onClick={handleLogout} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">
                <LogOut className="h-4 w-4" /> Sign out
              </button>
            </div>
          </section>
        ) : (
          <section className="brand-card bg-white p-8 text-center">
            <h2 className="font-bold text-slate-900">Sign in to your account</h2>
            <p className="mt-1 text-sm text-slate-500">Access your saved customer details and order history.</p>
            <button onClick={() => setAuthModalOpen(true)} className="btn-primary mt-5 text-xs">Sign in or register</button>
          </section>
        )}
      </main>
      <CustomerAuthModal
        isOpen={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={setCustomer}
      />
    </div>
  );
}
