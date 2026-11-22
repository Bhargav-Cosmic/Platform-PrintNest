import React, { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import { Copy, ExternalLink, QrCode } from 'lucide-react';
import CustomerNavbar from '../../components/CustomerNavbar';
import CustomerAuthModal from '../../components/CustomerAuthModal';

export default function CustomerQrPage() {
  const { shopSlug } = useParams();
  const [shop, setShop] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    fetch(`/api/shops/${encodeURIComponent(shopSlug || 'smart-printing')}`)
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.message || 'Could not load this shop.');
        if (active) setShop(result.data);
      })
      .catch((requestError) => {
        if (active) setError(requestError.message || 'Could not load this shop.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => { active = false; };
  }, [shopSlug]);

  const shopUrl = shop
    ? `${(import.meta.env.VITE_PUBLIC_APP_URL || window.location.origin).replace(/\/$/, '')}/shop/${encodeURIComponent(shop.slug)}`
    : '';

  const copyShopUrl = async () => {
    try {
      await navigator.clipboard.writeText(shopUrl);
      setCopied(true);
    } catch (copyError) {
      setError(copyError.message || 'Clipboard access is unavailable in this browser.');
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 pb-20 md:pb-0">
      <CustomerNavbar shop={shop} onOpenAuth={() => setAuthModalOpen(true)} />
      <main className="max-w-3xl mx-auto px-4 py-10">
        <div className="text-center mb-7">
          <div className="inline-flex items-center gap-2 rounded-full bg-blue-50 px-3 py-1 text-xs font-bold text-blue-700">
            <QrCode className="w-4 h-4" /> Shop QR
          </div>
          <h1 className="mt-3 text-2xl font-black tracking-tight text-slate-900">Share this shop</h1>
          <p className="mt-2 text-sm text-slate-500">Scan the code to open this shop’s PrintNest customer page.</p>
        </div>

        {loading ? (
          <div className="brand-card bg-white p-10 text-center text-slate-500">Loading shop QR…</div>
        ) : error && !shop ? (
          <div role="alert" className="brand-card border-red-200 bg-red-50 p-5 text-sm text-red-700">{error}</div>
        ) : shop ? (
          <section className="brand-card mx-auto max-w-md bg-white p-6 text-center shadow-modal sm:p-8">
            <h2 className="text-lg font-bold text-slate-900">{shop.name}</h2>
            <p className="mt-1 text-xs text-slate-500">{shop.address}{shop.city ? ` · ${shop.city}` : ''}</p>
            <div className="my-6 inline-block rounded-2xl border border-slate-200 bg-white p-3">
              <QRCodeSVG value={shopUrl} size={220} level="M" includeMargin />
            </div>
            <label htmlFor="shop-customer-url" className="sr-only">Customer page URL</label>
            <input
              id="shop-customer-url"
              readOnly
              value={shopUrl}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-center text-xs text-slate-600"
            />
            {error && <p role="alert" className="mt-2 text-xs text-red-600">{error}</p>}
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <button onClick={copyShopUrl} className="btn-primary text-xs">
                <Copy className="w-4 h-4" /> {copied ? 'Copied' : 'Copy link'}
              </button>
              <Link to={`/shop/${shop.slug}`} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">
                Open shop <ExternalLink className="w-4 h-4" />
              </Link>
            </div>
          </section>
        ) : null}
      </main>
      <CustomerAuthModal isOpen={authModalOpen} onClose={() => setAuthModalOpen(false)} />
    </div>
  );
}
