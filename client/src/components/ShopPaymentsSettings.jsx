import React, { useState, useEffect, useCallback } from 'react';
import {
  CreditCard, CheckCircle2, AlertTriangle, XCircle,
  Copy, Check, RefreshCw, Eye, EyeOff, Zap, RotateCcw, Unplug, ExternalLink, LogIn, BookOpen
} from 'lucide-react';
import RazorpaySetupGuide from './RazorpaySetupGuide';

const STATUS_BADGES = {
  connected: { label: 'Connected & Live', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  not_configured: { label: 'Not Set Up', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
  not_tested: { label: 'Saved — Test Required', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
  invalid_credentials: { label: 'Invalid Credentials', cls: 'bg-red-50 text-red-700 border-red-200' },
  live_mode_not_activated: { label: 'Live Mode Not Activated', cls: 'bg-red-50 text-red-700 border-red-200' },
  disconnected: { label: 'Disconnected', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
  connection_error: { label: 'Connection Error', cls: 'bg-red-50 text-red-700 border-red-200' }
};

const CANONICAL_WEBHOOK_ORIGIN = (
  import.meta.env.VITE_PUBLIC_APP_URL
  || (typeof window !== 'undefined' && !/^(localhost|127\.0\.0\.1)$/i.test(window.location.hostname) ? window.location.origin : '')
).replace(/\/+$/, '');

export default function ShopPaymentsSettings({ shopId, authHeaders = {}, onPaymentConfigUpdated }) {
  const [state, setState] = useState(null);
  const [loading, setLoading] = useState(true);
  const [authExpired, setAuthExpired] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [copiedWebhook, setCopiedWebhook] = useState(false);
  const [copiedWebhookSecret, setCopiedWebhookSecret] = useState(false);

  const [mode, setMode] = useState('test');
  const [keyId, setKeyId] = useState('');
  const [keySecret, setKeySecret] = useState('');
  const [webhookSecret, setWebhookSecret] = useState('');
  const [showKeySecret, setShowKeySecret] = useState(false);
  const [showWebhookSecret, setShowWebhookSecret] = useState(false);
  const [payOnlineEnabled, setPayOnlineEnabled] = useState(false);
  const [payAtCounterEnabled, setPayAtCounterEnabled] = useState(true);

  // Refund modal
  const [refundTarget, setRefundTarget] = useState(null);
  const [refundAmountInr, setRefundAmountInr] = useState('');
  const [refundReason, setRefundReason] = useState('Customer requested cancellation');
  const [issuingRefund, setIssuingRefund] = useState(false);
  const [txFilter, setTxFilter] = useState('all');
  const [subTab, setSubTab] = useState('config'); // 'config' | 'guide'

  const fetchPaymentState = useCallback(async () => {
    try {
      setLoading(true);
      const q = shopId ? `?shop_id=${encodeURIComponent(shopId)}` : '';
      const res = await fetch(`/api/payments/admin/config${q}`, { headers: authHeaders });
      const contentType = res.headers.get('content-type') || '';
      const json = contentType.includes('application/json') ? await res.json() : null;
      if (res.status === 401 || res.status === 403) {
        setAuthExpired(true);
        throw new Error(json?.message || 'Your shop session expired. Please log in again to view or save gateway keys.');
      }
      if (!res.ok || !json?.success) {
        throw new Error(json?.message || `Could not load payment settings (${res.status}).`);
      }
      setAuthExpired(false);
      const data = json.data;
      setState(data);
      const currentMode = data.config?.active_mode === 'live' ? 'live' : 'test';
      setMode(currentMode);
      setKeyId(data.config?.[currentMode]?.key_id || '');
      setKeySecret('');
      setWebhookSecret(data.generated_webhook_secret || '');
      setPayOnlineEnabled(Boolean(data.config?.pay_online_enabled));
      setPayAtCounterEnabled(data.config?.pay_at_counter_enabled !== false);
      setError('');
    } catch (err) {
      setError(err.message || 'Could not load payment settings.');
    } finally {
      setLoading(false);
    }
  }, [shopId]);

  useEffect(() => {
    fetchPaymentState();
  }, [fetchPaymentState]);

  const fallbackWebhookUrl = shopId
    ? `${CANONICAL_WEBHOOK_ORIGIN}/api/webhooks/razorpay/${shopId}`
    : `${CANONICAL_WEBHOOK_ORIGIN}/api/webhooks/razorpay/your-shop-id`;
  const webhookUrl = state?.webhook_url || state?.config?.webhook_url || fallbackWebhookUrl;

  const handleModeChange = (nextMode) => {
    setMode(nextMode);
    setKeyId(state?.config?.[nextMode]?.key_id || '');
    setKeySecret('');
    setWebhookSecret(nextMode === (state?.config?.active_mode || 'test') ? (state?.generated_webhook_secret || '') : '');
    setError('');
    setNotice('');
  };

  const handleSaveConfig = async (overrides = {}) => {
    try {
      setSaving(true);
      setError('');
      setNotice('');
      const targetPayOnline = overrides.pay_online_enabled !== undefined ? overrides.pay_online_enabled : payOnlineEnabled;
      const targetPayCounter = overrides.pay_at_counter_enabled !== undefined ? overrides.pay_at_counter_enabled : payAtCounterEnabled;

      const res = await fetch('/api/payments/admin/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          shop_id: shopId,
          active_mode: mode,
          mode,
          key_id: keyId.trim(),
          key_secret: keySecret.trim() || undefined,
          webhook_secret: webhookSecret.trim() || undefined,
          pay_online_enabled: targetPayOnline,
          pay_at_counter_enabled: targetPayCounter
        })
      });
      const json = await res.json();
      if (res.status === 401 || res.status === 403) setAuthExpired(true);
      if (!res.ok || !json.success) {
        throw new Error(json.message || 'Could not save payment configuration.');
      }
      setNotice('Razorpay payment settings saved cleanly.');
      await fetchPaymentState();
      if (onPaymentConfigUpdated) onPaymentConfigUpdated(json.data);
    } catch (err) {
      setError(err.message || 'Could not save payment configuration.');
    } finally {
      setSaving(false);
    }
  };

  const handleTestConnection = async () => {
    try {
      setTesting(true);
      setError('');
      setNotice('');
      const res = await fetch('/api/payments/admin/test-connection', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          shop_id: shopId,
          mode,
          key_id: keyId.trim(),
          key_secret: keySecret.trim() || undefined,
          webhook_secret: webhookSecret.trim() || undefined
        })
      });
      const json = await res.json();
      if (res.status === 401 || res.status === 403) setAuthExpired(true);
      if (!res.ok || !json.success) {
        throw new Error(json.message || 'Connection test failed.');
      }
      const result = json.data;
      if (result.connected) {
        setNotice(result.message || `Razorpay ${mode.toUpperCase()} credentials verified!`);
      } else {
        setError(result.message || 'Razorpay rejected these credentials.');
      }
      await fetchPaymentState();
      if (onPaymentConfigUpdated) onPaymentConfigUpdated(result);
    } catch (err) {
      setError(err.message || 'Could not test Razorpay connection.');
    } finally {
      setTesting(false);
    }
  };

  const handleDisconnect = async () => {
    if (!window.confirm('Disconnect Razorpay credentials for this shop? Pay at Counter will stay active.')) return;
    try {
      setDisconnecting(true);
      setError('');
      setNotice('');
      const res = await fetch('/api/payments/admin/disconnect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({ shop_id: shopId, mode })
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message || 'Failed to disconnect.');
      setNotice('Razorpay disconnected. Pay at Counter stays active.');
      await fetchPaymentState();
      if (onPaymentConfigUpdated) onPaymentConfigUpdated(json.data);
    } catch (err) {
      setError(err.message);
    } finally {
      setDisconnecting(false);
    }
  };

  const handleCopyWebhook = async () => {
    if (!webhookUrl) return;
    try {
      await navigator.clipboard.writeText(webhookUrl);
      setCopiedWebhook(true);
      setTimeout(() => setCopiedWebhook(false), 2000);
    } catch (_) {}
  };

  const handleCopyWebhookSecret = async () => {
    if (!webhookSecret) return;
    try {
      await navigator.clipboard.writeText(webhookSecret);
      setCopiedWebhookSecret(true);
      setTimeout(() => setCopiedWebhookSecret(false), 2000);
    } catch (_) {}
  };

  const handleSubmitRefund = async (e) => {
    e.preventDefault();
    if (!refundTarget) return;
    try {
      setIssuingRefund(true);
      setError('');
      const paise = refundAmountInr ? Math.round(Number(refundAmountInr) * 100) : null;
      const res = await fetch('/api/payments/admin/refunds', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          shop_id: shopId,
          transactionId: refundTarget.id,
          amountPaise: paise,
          reason: refundReason
        })
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message || 'Refund failed.');
      setNotice(`Refund processed for order ${refundTarget.order_id}.`);
      setRefundTarget(null);
      await fetchPaymentState();
    } catch (err) {
      setError(err.message);
    } finally {
      setIssuingRefund(false);
    }
  };

  if (loading && !state) {
    return (
      <div className="p-6 rounded-2xl bg-white border border-slate-200 text-sm font-semibold text-slate-600 flex items-center gap-2">
        <RefreshCw className="w-4 h-4 animate-spin text-blue-600" /> Loading payment settings…
      </div>
    );
  }

  const cfg = state?.config || {};
  const modeInfo = cfg[mode] || {};
  const summary = state?.summary || {};
  const statusBadge = STATUS_BADGES[modeInfo.connection_status] || STATUS_BADGES.not_configured;
  const isConnected = modeInfo.connection_status === 'connected';

  const filteredTxs = (state?.transactions || []).filter(tx => {
    if (txFilter === 'all') return true;
    return tx.status === txFilter;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setSubTab('config')}
          className={`px-4 py-2 rounded-xl text-xs font-bold border transition ${subTab === 'config' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'}`}
        >
          Gateway Configuration
        </button>
        <button
          type="button"
          onClick={() => setSubTab('guide')}
          className={`px-4 py-2 rounded-xl text-xs font-bold border transition inline-flex items-center gap-1.5 ${subTab === 'guide' ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-indigo-700 border-indigo-200 hover:bg-indigo-50'}`}
        >
          <BookOpen className="w-3.5 h-3.5" /> Razorpay Setup Guide (Step-by-Step · తెలుగు / English)
        </button>
      </div>

      {subTab === 'guide' ? (
        <RazorpaySetupGuide shopId={shopId} authHeaders={authHeaders} onSaved={fetchPaymentState} />
      ) : (
        <>
      {/* Header + Summary */}
      <div className="p-6 rounded-2xl bg-white border border-slate-200 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
              <CreditCard className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-lg font-black text-slate-900">Razorpay Payments</h3>
              <p className="text-sm text-slate-500">
                Online customer payments settle straight to your own Razorpay bank account.
              </p>
            </div>
          </div>
          <span className={`text-xs font-bold px-3 py-1 rounded-full border ${statusBadge.cls}`}>
            {statusBadge.label}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
            <span className="text-xs font-bold uppercase text-slate-400">Online Collections</span>
            <p className="text-2xl font-black text-slate-900 mt-1">₹{summary.total_gross_inr ?? 0}</p>
            <span className="text-xs text-slate-500">{summary.captured_count ?? 0} successful payments</span>
          </div>
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
            <span className="text-xs font-bold uppercase text-slate-400">Refunds & Failures</span>
            <p className="text-2xl font-black text-slate-900 mt-1">₹{summary.total_refunded_inr ?? 0}</p>
            <span className="text-xs text-slate-500">{summary.refund_count ?? 0} refunds • {summary.failed_count ?? 0} failed</span>
          </div>
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
            <span className="text-xs font-bold uppercase text-slate-400">Net to Your Bank</span>
            <p className="text-2xl font-black text-emerald-700 mt-1">₹{summary.net_shop_collections_inr ?? 0}</p>
            <span className="text-xs text-slate-500">{state?.subscription_plan || 'Starter'} plan ({state?.commission_rate_percent ?? 0}% platform fee)</span>
          </div>
        </div>

        {error && (
          <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm font-bold text-red-700 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <XCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
            {authExpired && (
              <a
                href="/admin/login"
                className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <LogIn className="w-3.5 h-3.5" /> Sign In Again
              </a>
            )}
          </div>
        )}
        {notice && (
          <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm font-bold text-emerald-700 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}
      </div>

      {/* Razorpay mode and merchant key setup */}
      <div className="p-6 rounded-2xl bg-white border border-slate-200 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h4 className="text-base font-black text-slate-900">How to Connect Your Razorpay Account</h4>
            <p className="text-sm text-slate-500">Switch between Live Mode (real customer payments) and Test Mode (sandbox testing).</p>
          </div>
          <a
            href="https://dashboard.razorpay.com/app/website-app-settings/api-keys"
            target="_blank"
            rel="noreferrer"
            className="text-sm font-bold text-blue-600 hover:underline inline-flex items-center gap-1"
          >
            Open Razorpay Dashboard <ExternalLink className="w-4 h-4" />
          </a>
        </div>

        {/* Payment Mode Tabs: Live Mode vs Test Mode */}
        <div className="grid grid-cols-2 gap-2 p-1.5 rounded-2xl bg-slate-100 border border-slate-200 max-w-md" role="tablist" aria-label="Razorpay payment mode">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'live'}
            onClick={() => handleModeChange('live')}
            className={`flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-extrabold transition ${
              mode === 'live'
                ? 'bg-white text-emerald-700 shadow-sm border border-emerald-200'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <span className={`w-2 h-2 rounded-full ${mode === 'live' ? 'bg-emerald-500' : 'bg-slate-300'}`} />
            <span>Live Mode</span>
            <span className="hidden sm:inline font-mono text-[10px] opacity-75">(rzp_live)</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'test'}
            onClick={() => handleModeChange('test')}
            className={`flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-extrabold transition ${
              mode === 'test'
                ? 'bg-white text-amber-700 shadow-sm border border-amber-200'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <span className={`w-2 h-2 rounded-full ${mode === 'test' ? 'bg-amber-500' : 'bg-slate-300'}`} />
            <span>Test Mode</span>
            <span className="hidden sm:inline font-mono text-[10px] opacity-75">(rzp_test)</span>
          </button>
        </div>

        <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-4 text-sm text-slate-700">
          <div className="flex items-start gap-3">
            <span className="w-6 h-6 rounded-full bg-blue-600 text-white text-xs font-black flex items-center justify-center shrink-0 mt-0.5">1</span>
            <div className="space-y-1">
              <p><strong className="text-slate-900">Complete KYC &amp; Website Verification:</strong> Log in to <strong className="text-slate-900">razorpay.com</strong> and complete PAN + Bank Account KYC.</p>
              <p className="text-xs text-slate-600">When Razorpay asks <em>&ldquo;Submit details for verification&rdquo;</em>: select <strong className="text-slate-800">Website</strong>, enter <code className="font-mono bg-white px-1.5 py-0.5 rounded border text-slate-900">{typeof window !== 'undefined' ? window.location.origin : 'https://printnest-gc3z.onrender.com'}</code> as your website link (do <strong>not</strong> paste the webhook URL here), and choose <strong className="text-slate-800">No</strong> for login required.</p>
            </div>
          </div>
          <div className="flex items-start gap-3">
            <span className="w-6 h-6 rounded-full bg-blue-600 text-white text-xs font-black flex items-center justify-center shrink-0 mt-0.5">2</span>
            <div className="space-y-1">
              <p><strong className="text-slate-900">Generate {mode === 'live' ? 'Live' : 'Test'} API Keys:</strong> In Razorpay Dashboard, switch the top/side toggle to <strong className="text-slate-900">{mode === 'live' ? 'Live Mode' : 'Test Mode'}</strong> → <strong className="text-slate-900">Account &amp; Settings → API Keys → Generate Key</strong>.</p>
              <p className="text-xs text-slate-600">Copy the <strong className="text-slate-800">Key ID</strong> (<code className="font-mono bg-white px-1.5 py-0.5 rounded border">rzp_{mode}_...</code>) and <strong className="text-slate-800">Key Secret</strong> into the fields below.</p>
            </div>
          </div>
          <div className="flex items-start gap-3">
            <span className="w-6 h-6 rounded-full bg-blue-600 text-white text-xs font-black flex items-center justify-center shrink-0 mt-0.5">3</span>
            <div className="space-y-1">
              <p><strong className="text-slate-900">Create Webhook in Razorpay:</strong> Go to <strong className="text-slate-900">Account &amp; Settings → Webhooks → + Add New Webhook</strong> and fill the popup:</p>
              <ul className="text-xs text-slate-600 list-disc pl-4 space-y-0.5">
                <li><strong>Webhook URL:</strong> Paste <em>Your Shop Webhook URL</em> shown below.</li>
                <li><strong>Secret:</strong> Paste your Webhook Secret (same value saved below).</li>
                <li><strong>Alert Email:</strong> Enter your shop email for failure alerts.</li>
                <li><strong>Active Events:</strong> Tick <code className="font-mono bg-white px-1 rounded border">payment.captured</code>, <code className="font-mono bg-white px-1 rounded border">payment.failed</code>, and <code className="font-mono bg-white px-1 rounded border">order.paid</code>, then click <strong>Create Webhook</strong>.</li>
              </ul>
            </div>
          </div>
          <div className="flex items-start gap-3">
            <span className="w-6 h-6 rounded-full bg-blue-600 text-white text-xs font-black flex items-center justify-center shrink-0 mt-0.5">4</span>
            <p><strong className="text-slate-900">Verify &amp; Enable:</strong> Click <strong className="text-slate-900">Test &amp; Verify Connection</strong>, click <strong className="text-slate-900">Save Settings</strong>, and turn on <strong className="text-slate-900">Accept Online Payments</strong>.</p>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block sm:col-span-2">
            <span className="mb-1.5 block text-sm font-bold text-slate-800">Razorpay {mode === 'live' ? 'Live' : 'Test'} Key ID (<code className="font-mono">rzp_{mode}_...</code>)</span>
            <input
              type="text"
              placeholder={`rzp_${mode}_xxxxxxxxxxxxxx`}
              value={keyId}
              onChange={e => {
                const val = e.target.value;
                setKeyId(val);
                const trimmed = val.trim();
                if (trimmed.startsWith('rzp_live_') && mode !== 'live') setMode('live');
                else if (trimmed.startsWith('rzp_test_') && mode !== 'test') setMode('test');
              }}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-mono font-bold text-slate-900 focus:bg-white focus:outline-none focus:border-blue-500"
            />
          </label>

          <label className="block">
            <span className="mb-1.5 flex items-center justify-between text-sm font-bold text-slate-800">
              <span>Razorpay Key Secret</span>
              {modeInfo.has_key_secret && (
                <span className="text-xs font-semibold text-emerald-700">Encrypted & saved</span>
              )}
            </span>
            <div className="relative">
              <input
                type={showKeySecret ? 'text' : 'password'}
                placeholder={modeInfo.has_key_secret ? '•••••••••••• (leave blank to keep)' : 'Paste Key Secret from Razorpay'}
                value={keySecret}
                onChange={e => setKeySecret(e.target.value)}
                autoComplete="new-password"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 pr-10 text-sm font-mono font-bold text-slate-900 focus:bg-white focus:outline-none focus:border-blue-500"
              />
              <button
                type="button"
                onClick={() => setShowKeySecret(s => !s)}
                aria-label="Toggle key secret visibility"
                className="absolute right-3 top-3 text-slate-400 hover:text-slate-700"
              >
                {showKeySecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <span className="block text-xs text-slate-500 mt-1">Shown once by Razorpay when generating API keys.</span>
          </label>

          <label className="block">
            <span className="mb-1.5 flex items-center justify-between text-sm font-bold text-slate-800">
              <span>Server-Generated Webhook Secret</span>
              {modeInfo.has_webhook_secret && (
                <span className="text-xs font-semibold text-emerald-700">
                  {modeInfo.webhook_status === 'verified' ? 'Verified' : 'Saved'}
                </span>
              )}
            </span>
            <div className="relative">
              <input
                type={showWebhookSecret ? 'text' : 'password'}
                placeholder={modeInfo.has_webhook_secret ? '•••••••••••• (hidden after saving)' : `Generated when ${mode === 'live' ? 'Live' : 'Test'} API keys are saved`}
                value={webhookSecret}
                onChange={e => setWebhookSecret(e.target.value)}
                autoComplete="new-password"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 pr-10 text-sm font-mono font-bold text-slate-900 focus:bg-white focus:outline-none focus:border-blue-500"
              />
              <button
                type="button"
                onClick={() => setShowWebhookSecret(s => !s)}
                aria-label="Toggle webhook secret visibility"
                className="absolute right-3 top-3 text-slate-400 hover:text-slate-700"
              >
                {showWebhookSecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
              {webhookSecret && (
                <button
                  type="button"
                  onClick={handleCopyWebhookSecret}
                  className="absolute right-10 top-2.5 px-1.5 py-1 rounded-md text-slate-500 hover:text-blue-700"
                  aria-label="Copy generated webhook secret"
                >
                  {copiedWebhookSecret ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                </button>
              )}
            </div>
            <span className="block text-xs text-slate-500 mt-1">Any strong secret string — must match the Secret box inside Razorpay Webhook.</span>
          </label>
        </div>

        {/* Production Shop Webhook URL (always visible — never blank) */}
        <div>
          <span className="mb-1.5 block text-sm font-bold text-slate-800">
            Your Shop Webhook URL (Copy &amp; Paste into Razorpay Dashboard)
          </span>
          <div className="flex gap-2">
            <input
              type="text"
              readOnly
              value={webhookUrl}
              className="flex-1 rounded-xl border border-slate-200 bg-slate-100 px-3.5 py-2.5 text-sm font-mono font-semibold text-slate-800 select-all"
            />
            <button
              type="button"
              onClick={handleCopyWebhook}
              className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-sm font-bold text-slate-700 flex items-center gap-1.5 shrink-0"
            >
              {copiedWebhook ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
              {copiedWebhook ? 'Copied!' : 'Copy URL'}
            </button>
          </div>
          <p className="text-xs text-slate-500 mt-1.5">
            Unique for this shop. Razorpay sends automatic payment confirmation here even if a customer closes the tab after paying.
          </p>
        </div>

        {cfg.last_error && (
          <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-sm font-semibold text-amber-800 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{cfg.last_error}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            type="button"
            disabled={testing || saving}
            onClick={handleTestConnection}
            className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-bold flex items-center gap-1.5 disabled:opacity-60"
          >
            <Zap className={`w-4 h-4 ${testing ? 'animate-pulse' : ''}`} />
            {testing ? 'Verifying…' : 'Test & Verify Connection'}
          </button>

          <button
            type="button"
            disabled={saving || testing}
            onClick={() => handleSaveConfig()}
            className="btn-primary text-sm"
          >
            {saving ? 'Saving…' : 'Save Settings'}
          </button>

          {(modeInfo.key_id || modeInfo.has_key_secret) && (
            <button
              type="button"
              disabled={disconnecting}
              onClick={handleDisconnect}
              className="ml-auto px-4 py-2.5 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-sm font-bold flex items-center gap-1.5"
            >
              <Unplug className="w-4 h-4" />
              {disconnecting ? 'Disconnecting…' : 'Disconnect'}
            </button>
          )}
        </div>
      </div>

      {/* Payment Methods Customers See */}
      <div className="p-6 rounded-2xl bg-white border border-slate-200 space-y-3">
        <div>
          <h4 className="font-black text-slate-900 text-base">Payment Methods Customers See</h4>
          <p className="text-sm text-slate-500">Pay at Counter stays available independently at all times.</p>
        </div>

        <div className="grid gap-3.5 sm:grid-cols-2">
          <label className={`flex items-start justify-between gap-3 rounded-xl border p-4 ${
            isConnected ? 'border-slate-200 bg-slate-50/50 cursor-pointer' : 'border-amber-200 bg-amber-50/40 opacity-85 cursor-not-allowed'
          }`}>
            <div>
              <span className="block text-sm font-black text-slate-800">Pay Online (Razorpay)</span>
              <span className="block text-xs text-slate-500 mt-0.5">UPI, GPay, PhonePe, Paytm, Cards &amp; NetBanking</span>
              {!isConnected && (
                <span className="block text-xs font-bold text-amber-700 mt-1">
                  Verify your Live Razorpay keys above first.
                </span>
              )}
            </div>
            <input
              type="checkbox"
              disabled={!isConnected || saving}
              checked={payOnlineEnabled && isConnected}
              onChange={e => {
                const next = e.target.checked;
                setPayOnlineEnabled(next);
                handleSaveConfig({ pay_online_enabled: next });
              }}
              className="w-4 h-4 accent-blue-600 mt-1"
            />
          </label>

          <label className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/50 p-4 cursor-pointer">
            <div>
              <span className="block text-sm font-black text-slate-800">Pay at Counter</span>
              <span className="block text-xs text-slate-500 mt-0.5">Cash or desk QR verified by staff</span>
            </div>
            <input
              type="checkbox"
              disabled={saving}
              checked={payAtCounterEnabled}
              onChange={e => {
                const next = e.target.checked;
                setPayAtCounterEnabled(next);
                handleSaveConfig({ pay_at_counter_enabled: next });
              }}
              className="w-4 h-4 accent-blue-600 mt-1"
            />
          </label>
        </div>
      </div>

      {/* Transactions & Refunds Ledger */}
      <div className="p-6 rounded-2xl bg-white border border-slate-200 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h4 className="font-black text-slate-900 text-base">Recent Transactions &amp; Refunds</h4>
            <p className="text-sm text-slate-500">Customer payments settled to your shop.</p>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            {[
              ['all', 'All'],
              ['captured', 'Paid'],
              ['failed', 'Failed'],
              ['refunded', 'Refunded']
            ].map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setTxFilter(val)}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition ${
                  txFilter === val ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {filteredTxs.length === 0 ? (
          <div className="p-6 rounded-xl bg-slate-50 border border-dashed border-slate-200 text-center text-sm text-slate-500">
            No online payments recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-[11px] uppercase text-slate-400">
                <tr>
                  <th className="py-2 pr-3">Order</th>
                  <th className="py-2 pr-3">Razorpay IDs</th>
                  <th className="py-2 pr-3">Amount</th>
                  <th className="py-2 pr-3">Fee</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredTxs.map(tx => (
                  <tr key={tx.id}>
                    <td className="py-2.5 pr-3 font-bold text-slate-800">{tx.order_id}</td>
                    <td className="py-2.5 pr-3 font-mono text-[11px] text-slate-600">
                      <div>{tx.provider_order_id || '—'}</div>
                      {tx.provider_payment_id && <div className="text-slate-400">{tx.provider_payment_id}</div>}
                    </td>
                    <td className="py-2.5 pr-3 font-black text-slate-900">₹{tx.amount_inr}</td>
                    <td className="py-2.5 pr-3 text-slate-600">₹{tx.platform_commission_amount ?? 0}</td>
                    <td className="py-2.5 pr-3">
                      <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold capitalize ${
                        tx.status === 'captured'
                          ? 'bg-emerald-50 text-emerald-700'
                          : tx.status === 'failed'
                          ? 'bg-red-50 text-red-700'
                          : 'bg-slate-100 text-slate-700'
                      }`}>
                        {tx.status}
                      </span>
                    </td>
                    <td className="py-2.5 text-right">
                      {['captured', 'partially_refunded'].includes(tx.status) && (
                        <button
                          type="button"
                          onClick={() => {
                            setRefundTarget(tx);
                            const remaining = ((tx.amount_paise - (tx.refunded_amount_paise || 0)) / 100).toFixed(2);
                            setRefundAmountInr(remaining);
                          }}
                          className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold inline-flex items-center gap-1"
                        >
                          <RotateCcw className="w-3 h-3" /> Refund
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Refund Modal */}
      {refundTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={handleSubmitRefund} className="bg-white rounded-2xl max-w-md w-full p-5 space-y-4 border border-slate-200 shadow-xl">
            <h4 className="text-base font-black text-slate-900">Issue Razorpay Refund</h4>
            <p className="text-xs text-slate-500">
              Order <strong>{refundTarget.order_id}</strong> ({refundTarget.provider_payment_id})
            </p>
            <label className="block">
              <span className="text-xs font-bold text-slate-700 block mb-1">Refund Amount (₹)</span>
              <input
                type="number"
                step="0.01"
                min="1"
                required
                value={refundAmountInr}
                onChange={e => setRefundAmountInr(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold"
              />
            </label>
            <label className="block">
              <span className="text-xs font-bold text-slate-700 block mb-1">Reason</span>
              <input
                type="text"
                required
                value={refundReason}
                onChange={e => setRefundReason(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </label>
            <div className="flex gap-2 justify-end pt-2">
              <button type="button" onClick={() => setRefundTarget(null)} className="px-4 py-2 rounded-xl bg-slate-100 text-sm font-bold text-slate-700">
                Cancel
              </button>
              <button type="submit" disabled={issuingRefund} className="btn-primary text-sm">
                {issuingRefund ? 'Processing Refund…' : 'Confirm Refund'}
              </button>
            </div>
          </form>
        </div>
      )}
        </>
      )}
    </div>
  );
}
