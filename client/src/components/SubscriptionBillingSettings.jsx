import React, { useState, useEffect, useCallback } from 'react';
import {
  CheckCircle2, Lock, AlertTriangle, CreditCard, RefreshCw, ArrowUpRight, ShieldCheck
} from 'lucide-react';

export default function SubscriptionBillingSettings({ shopId, authHeaders = {}, onSubscriptionChanged }) {
  const [statusData, setStatusData] = useState(null);
  const [plans, setPlans] = useState([]);
  const [payments, setPayments] = useState([]);
  const [billingCycle, setBillingCycle] = useState('monthly');
  const [preview, setPreview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busyPlan, setBusyPlan] = useState('');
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
        const sorted = [...(plansJson.data || [])].sort(
          (a, b) => (Number(a.priceMonthly) || 0) - (Number(b.priceMonthly) || 0)
        );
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

  const handlePreviewChange = async (targetPlanName) => {
    try {
      const res = await fetch('/api/subscriptions/preview-change', {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ shop_id: shopId, plan_name: targetPlanName })
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.success) setPreview(json.data);
    } catch (_) {}
  };

  const handleSubscribe = async (planName) => {
    setBusyPlan(planName);
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/subscriptions/checkout', {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ shop_id: shopId, plan_name: planName, billing_cycle: billingCycle })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.message || 'Unable to start subscription checkout.');

      if (json.data?.freePlan) {
        setNotice(`Switched to ${planName} plan.`);
        setPreview(null);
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
          description: `${planName} (${billingCycle}) subscription`,
          order_id: json.data.orderId,
          handler: async (response) => {
            try {
              const verifyRes = await fetch('/api/subscriptions/verify', {
                method: 'POST',
                headers: { ...authHeaders, 'Content-Type': 'application/json' },
                body: JSON.stringify({ shop_id: shopId, ...response })
              });
              const verifyJson = await verifyRes.json().catch(() => ({}));
              if (!verifyRes.ok || !verifyJson.success) {
                throw new Error(verifyJson.message || 'Payment verification failed.');
              }
              setNotice(`${planName} subscription activated!`);
              setPreview(null);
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

  const handleCancel = async () => {
    if (!window.confirm('Cancel your active subscription? Your shop data and orders will be preserved safely.')) return;
    try {
      const res = await fetch('/api/subscriptions/cancel', {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ shop_id: shopId, reason: 'Cancelled by shop owner in Billing settings' })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.message || 'Unable to cancel subscription.');
      setNotice('Subscription cancelled. Existing shop data and orders remain safe.');
      await loadAll();
      onSubscriptionChanged?.();
    } catch (err) {
      setError(err.message);
    }
  };

  if (loading) {
    return <div className="p-8 text-center text-sm font-semibold text-slate-500">Loading Subscription &amp; Billing...</div>;
  }

  const sub = statusData?.subscription || {};
  const ent = statusData?.entitlements || {};
  const ordersUsage = ent.usage?.orders || { used: 0, limit: null, percentUsed: 0 };
  const pagesUsage = ent.usage?.print_pages || { used: 0, limit: null, percentUsed: 0 };
  const trialDaysLeft = sub.status === 'TRIALING' && sub.trialEndsAt
    ? Math.max(0, Math.ceil((new Date(sub.trialEndsAt).getTime() - Date.now()) / 86400000))
    : 0;

  return (
    <div className="space-y-6 max-w-5xl">
      {error && <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-800">{error}</div>}
      {notice && <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">{notice}</div>}

      {/* Current Subscription Summary */}
      <div className="rounded-3xl border border-slate-200 bg-white p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-indigo-600">Current Subscription</span>
            <h2 className="text-xl font-black text-slate-900">{sub.planName || 'Starter'} Plan</h2>
            <p className="text-xs text-slate-500">
              Status: <strong className="text-slate-800">{sub.status}</strong>
              {sub.status === 'TRIALING' && ` · ${trialDaysLeft} day(s) left`}
              {sub.periodEndsAt && ` · Next billing / expiry: ${new Date(sub.periodEndsAt).toLocaleDateString()}`}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={loadAll} className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 inline-flex items-center gap-1">
              <RefreshCw className="w-3.5 h-3.5" /> Refresh
            </button>
            {sub.status === 'ACTIVE' && (
              <button type="button" onClick={handleCancel} className="px-3 py-2 rounded-xl border border-rose-200 text-xs font-bold text-rose-700 hover:bg-rose-50">
                Cancel Plan
              </button>
            )}
          </div>
        </div>

        {/* Usage Meters with 80% / 100% Warnings */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
          {[
            { label: 'Monthly Orders', metric: ordersUsage },
            { label: 'Monthly Print Pages', metric: pagesUsage }
          ].map(({ label, metric }) => {
            const isZeroQuota = metric.limit === 0;
            const barWidth = metric.limit == null ? 15 : (isZeroQuota ? 0 : Math.min(100, metric.percentUsed || 0));
            return (
              <div key={label} className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-2">
                <div className="flex justify-between text-xs font-bold text-slate-700">
                  <span>{label}</span>
                  <span>{metric.used} / {metric.limit == null || metric.limit >= 999999 ? 'Unlimited' : metric.limit}</span>
                </div>
                <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                  <div
                    className={`h-full ${!isZeroQuota && metric.reached100 ? 'bg-red-600' : metric.warning80 ? 'bg-amber-500' : 'bg-indigo-600'}`}
                    style={{ width: `${barWidth}%` }}
                  />
                </div>
                {isZeroQuota && (
                  <p className="text-[11px] font-semibold text-amber-700 inline-flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5" /> Plan inactive — subscribe to a plan to enable quota.
                  </p>
                )}
                {!isZeroQuota && metric.reached100 && (
                  <p className="text-[11px] font-bold text-red-700 inline-flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5" /> 100% limit reached — upgrade plan to continue.
                  </p>
                )}
                {!isZeroQuota && !metric.reached100 && metric.warning80 && (
                  <p className="text-[11px] font-bold text-amber-700 inline-flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5" /> Over 80% used ({metric.percentUsed}%).
                  </p>
                )}
              </div>
            );
          })}
        </div>

        {/* Enabled vs Locked Features */}
        <div className="pt-2">
          <div className="text-xs font-extrabold text-slate-700 mb-2">Plan Feature Entitlements</div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {(ent.features || []).map((feat) => (
              <div
                key={feat.featureKey}
                className={`rounded-xl border px-2.5 py-2 text-[11px] flex items-center gap-1.5 ${
                  feat.enabled ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-slate-50 border-slate-200 text-slate-400'
                }`}
              >
                {feat.enabled ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-600" /> : <Lock className="w-3.5 h-3.5 shrink-0" />}
                <span className="truncate font-semibold">{feat.displayName}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Upgrade / Downgrade Plans */}
      <div className="rounded-3xl border border-slate-200 bg-white p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-black text-slate-900">Available Plans</h3>
            <p className="text-xs text-slate-500">All payments are verified on the server via Razorpay before entitlements activate.</p>
          </div>
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1 text-xs font-bold">
            <button
              type="button"
              onClick={() => setBillingCycle('monthly')}
              className={`px-3 py-1 rounded-lg ${billingCycle === 'monthly' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}`}
            >
              Monthly
            </button>
            <button
              type="button"
              onClick={() => setBillingCycle('yearly')}
              className={`px-3 py-1 rounded-lg ${billingCycle === 'yearly' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}`}
            >
              Yearly (Save ~17%)
            </button>
          </div>
        </div>

        {preview && (
          <div className="rounded-2xl border border-indigo-200 bg-indigo-50 p-4 text-xs space-y-1">
            <div className="font-extrabold text-indigo-900">Plan Change Preview: {preview.currentPlan} → {preview.targetPlan}</div>
            {preview.unlockedFeatures?.length > 0 && (
              <div className="text-emerald-800">Unlocks: {preview.unlockedFeatures.map(f => f.displayName).join(', ')}</div>
            )}
            {preview.restrictedFeatures?.length > 0 && (
              <div className="text-amber-800">Restricts: {preview.restrictedFeatures.map(f => f.displayName).join(', ')}</div>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {plans.map((p) => {
            const isCurrent = p.name === sub.planName && sub.status === 'ACTIVE';
            const displayPrice = billingCycle === 'yearly' ? (p.priceYearly || p.priceMonthly * 10) : p.priceMonthly;
            return (
              <div key={p.name} className={`rounded-2xl border-2 p-4 flex flex-col justify-between space-y-3 ${isCurrent ? 'border-indigo-600 bg-indigo-50/30' : 'border-slate-200'}`}>
                <div className="space-y-1">
                  <div className="text-sm font-black text-slate-900">{p.name}</div>
                  <div className="text-2xl font-black text-slate-900">
                    ₹{displayPrice}<span className="text-xs font-semibold text-slate-500">/{billingCycle === 'yearly' ? 'yr' : 'mo'}</span>
                  </div>
                  <p className="text-[11px] text-slate-600">
                    {p.description || `${p.maxOrders == null || p.maxOrders >= 999999 ? 'Unlimited' : p.maxOrders} orders · ${p.maxPrinters == null || p.maxPrinters >= 999 ? 'Unlimited' : p.maxPrinters} printers`}
                  </p>
                </div>
                <div className="space-y-1.5">
                  <button
                    type="button"
                    onClick={() => handlePreviewChange(p.name)}
                    className="w-full py-1.5 rounded-xl border border-slate-200 text-[11px] font-bold text-slate-600 hover:bg-slate-50"
                  >
                    Preview Features
                  </button>
                  <button
                    type="button"
                    disabled={isCurrent || busyPlan === p.name}
                    onClick={() => handleSubscribe(p.name)}
                    className="w-full py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 disabled:opacity-50 inline-flex items-center justify-center gap-1"
                  >
                    <CreditCard className="w-3.5 h-3.5" />
                    {isCurrent ? 'Current Plan' : (busyPlan === p.name ? 'Processing...' : 'Subscribe')}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Payment & Invoice History */}
      <div className="rounded-3xl border border-slate-200 bg-white p-6 space-y-3">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-indigo-600" />
          <h3 className="text-sm font-black text-slate-900">Subscription Payment History</h3>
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
                  <tr key={pay.id || pay.providerPaymentId} className="border-b border-slate-100">
                    <td className="py-2">{pay.paidAt ? new Date(pay.paidAt).toLocaleDateString() : '—'}</td>
                    <td className="py-2 font-bold">{pay.planName}</td>
                    <td className="py-2">₹{((pay.amountPaise || 0) / 100).toFixed(2)}</td>
                    <td className="py-2 font-mono">{pay.providerPaymentId || pay.providerOrderId}</td>
                    <td className="py-2 font-bold text-emerald-700">{pay.status}</td>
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
