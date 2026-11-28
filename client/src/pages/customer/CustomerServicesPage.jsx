import React, { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { ArrowRight, Clock3, Phone, Wrench } from 'lucide-react';
import CustomerNavbar from '../../components/CustomerNavbar';
import CustomerAuthModal from '../../components/CustomerAuthModal';

export default function CustomerServicesPage() {
  const { shopSlug } = useParams();
  const [shop, setShop] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [authModalOpen, setAuthModalOpen] = useState(false);

  useEffect(() => {
    let active = true;
    fetch(`/api/shops/${encodeURIComponent(shopSlug || 'smart-printing')}`)
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.message || 'Could not load shop services.');
        if (active) setShop(result.data);
      })
      .catch((requestError) => {
        if (active) setError(requestError.message || 'Could not load shop services.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => { active = false; };
  }, [shopSlug]);

  const services = shop?.services || [];

  return (
    <div className="customer-page pn-canvas min-h-screen text-slate-800 pb-20 md:pb-10">
      <CustomerNavbar shop={shop} onOpenAuth={() => setAuthModalOpen(true)} />
      <main className="max-w-5xl mx-auto px-4 py-8">
        <div className="mb-6">
          <div className="inline-flex items-center gap-2 rounded-full bg-blue-50 px-3 py-1 text-xs font-bold text-blue-700">
            <Wrench className="w-4 h-4" /> Shop services
          </div>
          <h1 className="mt-3 text-2xl font-black tracking-tight text-slate-900">Services at {shop?.name || 'this shop'}</h1>
          <p className="mt-1 text-sm text-slate-500">Browse the services offered by this shop and contact the team to confirm availability.</p>
        </div>

        {loading ? (
          <div className="brand-card bg-white p-10 text-center text-slate-500">Loading services…</div>
        ) : error ? (
          <div role="alert" className="brand-card border-red-200 bg-red-50 p-5 text-sm text-red-700">{error}</div>
        ) : services.length === 0 ? (
          <div className="brand-card bg-white p-10 text-center">
            <Wrench className="mx-auto h-8 w-8 text-blue-500" />
            <h2 className="mt-3 font-bold text-slate-900">No services listed yet</h2>
            <p className="mt-1 text-sm text-slate-500">Check back later or ask the shop about available services.</p>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {services.map((service) => (
              <article key={service.id} className="brand-card flex flex-col bg-white p-5">
                <span className="w-fit rounded-full bg-blue-50 px-2.5 py-1 text-[11px] font-bold text-blue-700">
                  {service.category}
                </span>
                <h2 className="mt-3 text-base font-bold text-slate-900">{service.name}</h2>
                <div className="mt-4 flex items-center justify-between gap-3">
                  <span className="text-lg font-black text-blue-700">₹{service.price}</span>
                  {service.turnaround && (
                    <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                      <Clock3 className="h-3.5 w-3.5" /> {service.turnaround}
                    </span>
                  )}
                </div>
                <div className="mt-auto pt-5">
                  {shop.phone ? (
                    <a href={`tel:${shop.phone}`} className="inline-flex items-center gap-2 text-xs font-bold text-blue-700 hover:text-blue-800">
                      <Phone className="h-4 w-4" /> Confirm with shop <ArrowRight className="h-4 w-4" />
                    </a>
                  ) : (
                    <Link to={`/shop/${shop.slug}`} className="inline-flex items-center gap-2 text-xs font-bold text-blue-700 hover:text-blue-800">
                      Visit shop <ArrowRight className="h-4 w-4" />
                    </Link>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </main>
      <CustomerAuthModal isOpen={authModalOpen} onClose={() => setAuthModalOpen(false)} />
    </div>
  );
}
