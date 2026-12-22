import React, { useState, useEffect, useCallback } from 'react';
import { Check, AlertTriangle, CreditCard, RefreshCw, ShieldCheck, Award } from 'lucide-react';

const PLAN_PRESENTATION = {
  Starter: {
    subtitle: 'For single-printer & Xerox counters getting started',
    cta: 'Get Starter',
    features: [
      '1 Printer + 1 Xerox machine',
      'WhatsApp support & order allowance',
      'Unlimited print jobs',
      'Silent Print Agent (PDF, Office, Images)',
      'Online Razorpay & Counter Cash',
      'Order history & Sales analytics'
    ]
  },
  Growth: {
    subtitle: 'For busy shops running multiple printers + Xerox together',
    badge: 'POPULAR',
    cta: 'Upgrade to Growth',
    features: [
      '2 Printers + 2 Xerox machines',
      'Unlimited print jobs',
      'Everything in Starter (₹99)',
      'WhatsApp support & Stationery store',
      'Advanced reports & Custom branding'
    ]
  },
  Professional: {
    subtitle: 'For high-volume print hubs with unlimited devices',
    cta: 'Upgrade to Pro',
    features: [
      'Unlimited Printers & Xerox machines',
      'Unlimited print jobs & pages',
      'Everything in Growth (₹299)',
      'Team member staff accounts',
      '0% platform commission & all features'
    ]
  }
};

export default function SubscriptionBillingSettings({ shopId, authHeaders = {}, onSubscriptionChanged }) {
  const [statusData, setStatusData] = useState(null);
  const [plans, setPlans] = useState([]);
  const [payments, setPayments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyPlan, setBusyPlan] = useState('');
  const [billingCycle, setBillingCycle] = useState('monthly'); // 'monthly' | 'yearly'
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadAll = useCallback(async () => {
    try {
      setLoading(true);
      const q = shopId ? `?shop_id=${encodeURIComponent(shopId)}` : '';
      const [statusRes, plansRes, payRes] = await Promise.all([
        fetch(`/api/subscriptions/status${q}`, { headers: authHeaders }),
        fetch(`/api/subscriptions/plans${q}`, { headers: authHeaders }),
        fetch(`/api/subscriptions/payments${q}`, { headers: authHeaders })
      ]);
      const [statusJson, plansJson, payJson] = await Promise.all([
        statusRes.json().catch(() => ({})),
        plansRes.json().catch(() => ({})),
        payRes.json().catch(() => ({}))
      ]);
      if (statusRes.ok && statusJson.success) setStatusData(statusJson.data);
      else throw new Error(statusJson.message || 'Unable to load subscription status.');
      if (plansRes.ok && plansJson.success) {
        const sorted = [...(plansJson.data || [])]
          .filter(p => Number(p.priceMonthly) > 0)
          .sort((a, b) => (Number(a.priceMonthly) || 0) - (Number(b.priceMonthly) || 0));
        setPlans(sorted);
      }
      if (payRes.ok && payJson.success) setPayments(payJson.data || []);
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [shopId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleSubscribe = async (planName) => {
    setBusyPlan(planName);
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/subscriptions/checkout', {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ shop_id: shopId, plan_name: planName, billing_cycle: billingCycle, auto_renew: true })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.message || 'Unable to start subscription checkout.');

      if (json.data?.freePlan) {
        setNotice(`Switched to ${planName} plan.`);
        await loadAll();
        onSubscriptionChanged?.();
        return;
      }

      if (typeof window.Razorpay !== 'function') {
        throw new Error('Razorpay Checkout script is not loaded. Refresh and retry.');
      }
      await new Promise((resolve, reject) => {
        const rz = new window.Razorpay({
          key: json.data.keyId,
          amount: json.data.amount,
          currency: json.data.currency || 'INR',
          name: 'PrintNest',
          description: `${planName} (${billingCycle === 'yearly' ? 'Yearly · 365d' : 'Monthly · 30d'} Auto-Renew) subscription`,
          order_id: json.data.orderId,
          handler: async (response) => {
            try {
              const verifyRes = await fetch('/api/subscriptions/verify', {
                method: 'POST',
                headers: { ...authHeaders, 'Content-Type': 'application/json' },
                body: JSON.stringify({ shop_id: shopId, ...response, auto_renew: true })
              });
              const verifyJson = await verifyRes.json().catch(() => ({}));
              if (!verifyRes.ok || !verifyJson.success) {
                throw new Error(verifyJson.message || 'Payment verification failed.');
              }
              setNotice(`${planName} ${billingCycle} plan activated (${billingCycle === 'yearly' ? '365 days' : '30 days'}).`);
              await loadAll();
              onSubscriptionChanged?.();
              resolve();
            } catch (e) {
              reject(e);
            }
          },
          modal: { ondismiss: () => resolve() }
        });
        rz.open();
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyPlan('');
    }
  };

  if (loading) {
    return (
      <div className="p-8 rounded-3xl bg-white border border-slate-200 text-center text-xs text-slate-500">
        <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-slate-700" />
        Loading plans &amp; billing...
      </div>
    );
  }

  const sub = statusData?.subscription || {};
  const isExpired = !['TRIALING', 'ACTIVE'].includes(sub.status);
  const periodEndIso = sub.currentPeriodEnd || sub.periodEndsAt || sub.trialEndAt || sub.trialEndsAt || null;
  const daysRemaining = periodEndIso ? Math.max(0, Math.ceil((new Date(periodEndIso).getTime() - Date.now()) / 86400000)) : 0;
  const renewsOn = periodEndIso
    ? new Date(periodEndIso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
    : '—';

  return (
    <div className="space-y-6 max-w-5xl">
      {error && (
        <div className="p-3.5 rounded-2xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="p-3.5 rounded-2xl bg-slate-900 text-white text-xs font-semibold flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0 text-emerald-400" />
          <span>{notice}</span>
        </div>
      )}

      {/* Clean Current Plan Summary */}
      <div className="rounded-3xl border border-slate-200 bg-white p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <h2 className="text-lg font-black text-slate-900">{sub.planName || 'Starter'} Plan</h2>
            <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
              sub.status === 'ACTIVE'
                ? 'bg-slate-900 text-white'
                : sub.status === 'TRIALING'
                  ? 'bg-slate-100 text-slate-800 border border-slate-200'
                  : 'bg-red-100 text-red-700'
            }`}>
              {sub.status || 'TRIALING'}
            </span>
          </div>
          <p className="text-xs text-slate-500">
            {isExpired
              ? 'Your plan has expired. Choose a monthly or yearly plan below to resume accepting print orders.'
              : `${(sub.billingCycle || 'monthly') === 'yearly' ? 'Yearly' : 'Monthly'} billing · ${daysRemaining} days left · Renews on ${renewsOn}`}
          </p>
        </div>
        <button
          type="button"
          onClick={loadAll}
          className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </button>
      </div>

      {/* ChatGPT-style 3-Column Pricing Grid with Monthly / Yearly Tabs */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-1">
          <div>
            <h3 className="text-xl font-black tracking-tight text-slate-900">Simple PrintNest Plans</h3>
            <p className="text-xs text-slate-500">Unlimited prints on every plan. Switch between Monthly (30d) and Yearly (365d · Save 2 months).</p>
          </div>
          <div className="inline-flex rounded-2xl bg-slate-100 p-1 border border-slate-200 self-start" role="tablist" aria-label="Billing cycle">
            <button
              type="button"
              role="tab"
              aria-selected={billingCycle === 'monthly'}
              onClick={() => setBillingCycle('monthly')}
              className={`px-4 py-2 rounded-xl text-xs font-extrabold transition ${billingCycle === 'monthly' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}
            >
              Monthly (30 Days)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={billingCycle === 'yearly'}
              onClick={() => setBillingCycle('yearly')}
              className={`px-4 py-2 rounded-xl text-xs font-extrabold transition ${billingCycle === 'yearly' ? 'bg-white text-emerald-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}
            >
              Yearly (365 Days · Save 17%)
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5 items-stretch">
          {plans.map((p) => {
            const isCurrent = p.name === sub.planName && sub.status === 'ACTIVE' && (sub.billingCycle || 'monthly') === billingCycle;
            const displayPrice = billingCycle === 'yearly'
              ? (Number(p.priceYearly) > 0 ? Number(p.priceYearly) : Number(p.priceMonthly) * 10)
              : Number(p.priceMonthly);
            const planDays = billingCycle === 'yearly' ? 365 : (Number(p.durationDays) || 30);
            const meta = PLAN_PRESENTATION[p.name] || {
              subtitle: p.description || 'Monthly cloud printing plan',
              cta: `Choose ${p.name}`,
              features: [
                `${p.maxPrinters >= 999 ? 'Unlimited' : p.maxPrinters} Printer(s)`,
                `${(p.maxXerox ?? 0) >= 999 ? 'Unlimited' : (p.maxXerox ?? 0)} Xerox Machine(s)`,
                'Unlimited print jobs'
              ]
            };
            const isFeatured = Boolean(p.popular || meta.badge);

            return (
              <div
                key={p.name}
                className={`rounded-3xl p-6 flex flex-col justify-between transition ${
                  isFeatured
                    ? 'bg-slate-900 text-white shadow-xl ring-1 ring-slate-900'
                    : 'bg-white text-slate-900 border border-slate-200 shadow-xs'
                }`}
              >
                <div className="space-y-5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h4 className="text-base font-black">{p.name}</h4>
                      <p className={`text-xs mt-0.5 ${isFeatured ? 'text-slate-300' : 'text-slate-500'}`}>
                        {meta.subtitle}
                      </p>
                    </div>
                    {meta.badge && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-white/15 text-white border border-white/20 shrink-0">
                        <Award className="w-3 h-3" /> {meta.badge}
                      </span>
                    )}
                  </div>

                  <div className="flex items-baseline gap-1">
                    <span className="text-3xl font-black tracking-tight">₹{displayPrice.toLocaleString('en-IN')}</span>
                    <span className={`text-xs font-semibold ${isFeatured ? 'text-slate-300' : 'text-slate-500'}`}>
                      / {billingCycle === 'yearly' ? 'year' : 'month'} · {planDays} days
                    </span>
                  </div>

                  <button
                    type="button"
                    disabled={isCurrent || busyPlan === p.name}
                    onClick={() => handleSubscribe(p.name)}
                    className={`w-full py-2.5 px-4 rounded-xl text-xs font-extrabold transition inline-flex items-center justify-center gap-1.5 disabled:opacity-55 ${
                      isFeatured
                        ? 'bg-white text-slate-900 hover:bg-slate-100'
                        : 'bg-slate-900 text-white hover:bg-slate-800'
                    }`}
                  >
                    <CreditCard className="w-3.5 h-3.5" />
                    {isCurrent ? 'Your Current Plan' : (busyPlan === p.name ? 'Opening Razorpay...' : meta.cta)}
                  </button>

                  <ul className="space-y-2.5 pt-1">
                    {meta.features.map((item) => (
                      <li key={item} className="flex items-start gap-2 text-xs">
                        <Check className={`w-4 h-4 shrink-0 mt-0.5 ${isFeatured ? 'text-emerald-400' : 'text-slate-900'}`} />
                        <span className={isFeatured ? 'text-slate-200' : 'text-slate-700'}>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Compact Payment History */}
      <div className="rounded-3xl border border-slate-200 bg-white p-6 space-y-3">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-slate-700" />
          <h3 className="text-sm font-black text-slate-900">Billing &amp; Payment History</h3>
        </div>
        {payments.length === 0 ? (
          <p className="text-xs text-slate-500">No subscription payments recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2">Date</th>
                  <th className="py-2">Plan</th>
                  <th className="py-2">Amount</th>
                  <th className="py-2">Payment ID</th>
                  <th className="py-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {payments.map((pay) => (
                  <tr key={pay.id} className="border-b border-slate-100">
                    <td className="py-2">{pay.createdAt ? new Date(pay.createdAt).toLocaleDateString() : '—'}</td>
                    <td className="py-2 font-bold">{pay.planName}</td>
                    <td className="py-2">₹{((Number(pay.amountPaise) || 0) / 100).toFixed(0)}</td>
                    <td className="py-2 font-mono text-[11px]">{pay.providerPaymentId || pay.providerOrderId || '—'}</td>
                    <td className="py-2">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        pay.status === 'CAPTURED' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-700'
                      }`}>{pay.status}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
