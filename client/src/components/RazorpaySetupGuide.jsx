import React, { useState, useEffect, useCallback } from 'react';
import {
  CheckCircle2, ChevronLeft, ChevronRight, Copy, Check, ExternalLink,
  ZoomIn, X, Play, ShieldCheck, AlertTriangle, RefreshCw, Languages, BookOpen
} from 'lucide-react';
import guideManifest from '../assets/razorpay-guide/manifest.json';

function AnnotatedIllustration({ stepId, webhookUrl, lang }) {
  const [zoomed, setZoomed] = useState(false);

  const renderSvg = (large = false) => {
    const cls = large ? 'w-full max-w-3xl h-auto' : 'w-full h-auto';
    if (stepId <= 2) {
      return (
        <svg viewBox="0 0 640 300" className={cls} role="img" aria-label="Razorpay Account Illustration">
          <rect width="640" height="300" rx="16" fill="#f8fafc" stroke="#cbd5e1" strokeWidth="2" />
          <rect x="0" y="0" width="640" height="44" rx="16" fill="#0f172a" />
          <text x="20" y="27" fill="#ffffff" fontSize="14" fontWeight="700">Illustration — Razorpay Dashboard</text>
          <rect x="24" y="64" width="160" height="210" rx="10" fill="#ffffff" stroke="#e2e8f0" />
          <text x="38" y="92" fill="#475569" fontSize="12" fontWeight="700">Home</text>
          <text x="38" y="118" fill="#475569" fontSize="12">Transactions</text>
          <rect x="30" y="132" width="148" height="30" rx="6" fill="#eef2ff" stroke="#ef4444" strokeWidth="2.5" />
          <text x="38" y="151" fill="#3730a3" fontSize="12" fontWeight="700">Account &amp; Settings</text>
          <rect x="206" y="64" width="410" height="210" rx="10" fill="#ffffff" stroke="#e2e8f0" />
          <text x="226" y="96" fill="#0f172a" fontSize="15" fontWeight="800">
            {stepId === 1 ? '1. Sign Up at razorpay.com & Verify Email' : '2. Complete KYC & Website Activation'}
          </text>
          <rect x="226" y="116" width="368" height="54" rx="8" fill="#fef3c7" stroke="#f59e0b" />
          <text x="240" y="140" fill="#92400e" fontSize="12" fontWeight="700">
            {stepId === 1 ? 'Business PAN / Bank Account / Contact Details' : 'Test Mode works immediately; Live Mode needs KYC approval'}
          </text>
          <text x="240" y="158" fill="#78350f" fontSize="11">
            {lang === 'te' ? 'ముందుగా Test Mode లో setup పూర్తి చేయండి.' : 'Complete Test Mode verification before enabling Live Mode.'}
          </text>
          <path d="M 195 147 L 178 147" stroke="#ef4444" strokeWidth="3" markerEnd="url(#arrowRed)" />
          <defs>
            <marker id="arrowRed" markerWidth="10" markerHeight="10" refX="6" refY="3" orient="auto">
              <path d="M0,0 L0,6 L9,3 z" fill="#ef4444" />
            </marker>
          </defs>
        </svg>
      );
    }
    if (stepId === 3 || stepId === 4) {
      return (
        <svg viewBox="0 0 640 300" className={cls} role="img" aria-label="Razorpay API Keys Illustration">
          <rect width="640" height="300" rx="16" fill="#f8fafc" stroke="#cbd5e1" strokeWidth="2" />
          <rect x="0" y="0" width="640" height="44" rx="16" fill="#0f172a" />
          <text x="20" y="27" fill="#ffffff" fontSize="14" fontWeight="700">Illustration — Account &amp; Settings → API Keys</text>
          <rect x="440" y="9" width="120" height="26" rx="13" fill="#f59e0b" stroke="#ef4444" strokeWidth="2.5" />
          <text x="466" y="26" fill="#ffffff" fontSize="12" fontWeight="800">Test Mode</text>
          <rect x="30" y="66" width="580" height="210" rx="12" fill="#ffffff" stroke="#e2e8f0" />
          <text x="50" y="96" fill="#0f172a" fontSize="14" fontWeight="800">Website and app settings → API Keys</text>
          <rect x="50" y="114" width="250" height="36" rx="8" fill="#f1f5f9" stroke="#cbd5e1" />
          <text x="62" y="137" fill="#334155" fontSize="12" fontWeight="700">Key ID: rzp_test_xxxxxxxx</text>
          <rect x="320" y="114" width="260" height="36" rx="8" fill="#fef2f2" stroke="#ef4444" strokeWidth="2" />
          <text x="332" y="137" fill="#991b1b" fontSize="12" fontWeight="700">Key Secret (shown once — copy!)</text>
          <rect x="50" y="172" width="180" height="38" rx="8" fill="#2563eb" stroke="#ef4444" strokeWidth="2.5" />
          <text x="86" y="196" fill="#ffffff" fontSize="13" fontWeight="800">Generate Key</text>
          <text x="250" y="196" fill="#ef4444" fontSize="12" fontWeight="800">← Click here to generate Test Key ID &amp; Secret</text>
        </svg>
      );
    }
    return (
      <svg viewBox="0 0 640 310" className={cls} role="img" aria-label="Razorpay Webhooks Illustration">
        <rect width="640" height="310" rx="16" fill="#f8fafc" stroke="#cbd5e1" strokeWidth="2" />
        <rect x="0" y="0" width="640" height="44" rx="16" fill="#0f172a" />
        <text x="20" y="27" fill="#ffffff" fontSize="14" fontWeight="700">Illustration — Accounts &amp; Settings → Webhooks → + Add New Webhook</text>
        <rect x="30" y="62" width="580" height="226" rx="12" fill="#ffffff" stroke="#e2e8f0" />
        <text x="50" y="88" fill="#334155" fontSize="11" fontWeight="700">1. Webhook URL (HTTPS required, no localhost):</text>
        <rect x="50" y="96" width="530" height="30" rx="6" fill="#eef2ff" stroke="#ef4444" strokeWidth="2" />
        <text x="60" y="115" fill="#1e3a8a" fontSize="11" fontWeight="700">{(webhookUrl || 'https://your-domain/api/webhooks/razorpay/shop_id').slice(0, 68)}</text>
        <text x="50" y="148" fill="#334155" fontSize="11" fontWeight="700">2. Secret (different from API Key Secret):</text>
        <rect x="50" y="156" width="530" height="28" rx="6" fill="#fef2f2" stroke="#ef4444" strokeWidth="2" />
        <text x="60" y="174" fill="#991b1b" fontSize="11" fontWeight="700">Enter your Webhook Secret here AND paste the exact same secret in PrintNest</text>
        <text x="50" y="206" fill="#334155" fontSize="11" fontWeight="700">3. Active Events (select all 4):</text>
        <rect x="50" y="214" width="530" height="30" rx="6" fill="#ecfdf5" stroke="#10b981" />
        <text x="60" y="233" fill="#065f46" fontSize="11" fontWeight="700">☑ payment.authorized   ☑ payment.captured   ☑ payment.failed   ☑ order.paid</text>
        <rect x="50" y="254" width="160" height="26" rx="6" fill="#2563eb" stroke="#ef4444" strokeWidth="2" />
        <text x="80" y="271" fill="#ffffff" fontSize="11" fontWeight="800">Create Webhook</text>
      </svg>
    );
  };

  useEffect(() => {
    if (!zoomed) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setZoomed(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [zoomed]);

  return (
    <div className="space-y-2">
      <div className="relative rounded-2xl border border-slate-200 bg-white p-2 overflow-hidden">
        {renderSvg(false)}
        <button
          type="button"
          onClick={() => setZoomed(true)}
          className="absolute top-4 right-4 px-2.5 py-1 rounded-lg bg-slate-900/80 text-white text-[11px] font-bold inline-flex items-center gap-1 hover:bg-slate-900"
        >
          <ZoomIn className="w-3.5 h-3.5" /> Zoom
        </button>
      </div>
      {zoomed && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Step ${stepId} illustration preview`}
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          onClick={() => setZoomed(false)}
        >
          <div className="bg-white rounded-2xl p-5 max-w-4xl w-full mx-auto space-y-3 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold text-slate-700">Step {stepId} — Instructional Illustration</span>
              <button
                type="button"
                aria-label="Close zoom preview"
                onClick={() => setZoomed(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="w-full flex justify-center">
              {renderSvg(true)}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function RazorpaySetupGuide({ shopId, authHeaders = {}, onSaved }) {
  const [step, setStep] = useState(1);
  const [lang, setLang] = useState('en'); // 'te' | 'en'
  const [completedSteps, setCompletedSteps] = useState(() => new Set());
  const [webhookStatus, setWebhookStatus] = useState(null);
  const [webhookCheck, setWebhookCheck] = useState(null);
  const [copiedUrl, setCopiedUrl] = useState(false);

  // Embedded Step 4/6 form state
  const [mode, setMode] = useState('test');
  const [keyId, setKeyId] = useState('');
  const [keySecret, setKeySecret] = useState('');
  const [webhookSecret, setWebhookSecret] = useState('');
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const loadStatus = useCallback(async () => {
    try {
      const q = shopId ? `?shop_id=${encodeURIComponent(shopId)}` : '';
      const res = await fetch(`/api/payments/admin/webhook-status${q}`, { headers: authHeaders });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.success) {
        setWebhookStatus(json.data);
        setMode(json.data.active_mode === 'live' ? 'live' : 'test');
      }
    } catch (_) {}
  }, [shopId]);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  const webhookUrl = webhookStatus?.webhook_url || `${window.location.origin}/api/webhooks/razorpay/${shopId || 'SHOP_ID'}`;

  const STEPS = [
    {
      id: 1,
      titleEn: 'Create a Razorpay Account',
      titleTe: 'Razorpay అకౌంట్ క్రియేట్ చేయండి',
      descEn: 'Visit the official Razorpay website, register with your business email & mobile number, and verify your contact details.',
      descTe: 'అధికారిక Razorpay వెబ్‌సైట్ (razorpay.com) ఓపెన్ చేసి మీ బిజినెస్ ఇమెయిల్ మరియు మొబైల్ నంబర్‌తో Sign Up అవ్వండి.',
      expectedEn: 'You can log in to the Razorpay Dashboard.',
      expectedTe: 'మీరు Razorpay Dashboard లోకి లాగిన్ అవ్వగలరు.',
      link: { label: 'Open Razorpay Signup', url: 'https://razorpay.com/' }
    },
    {
      id: 2,
      titleEn: 'Activate Your Account (KYC) & Website Details',
      titleTe: 'మీ అకౌంట్ Activate (KYC) & Website వివరాలు ఇవ్వండి',
      descEn: `Complete PAN & bank account in Account & Settings. When Razorpay opens "Submit details for verification", select Website, enter ${window.location.origin} as your website link (never paste the webhook URL here), and choose "No" for login required.`,
      descTe: `Account & Settings లో మీ PAN మరియు బ్యాంక్ అకౌంట్ ఇవ్వండి. "Submit details for verification" పాప్‌అప్‌లో Website ఎంచుకుని ${window.location.origin} లింక్ ఇవ్వండి (webhook URL ఇవ్వకూడదు) మరియు login required కు "No" ఎంచుకోండి.`,
      expectedEn: 'Website verification is submitted cleanly and Test Mode is unlocked immediately.',
      expectedTe: 'Website verification పూర్తవుతుంది మరియు Test Mode వెంటనే సిద్ధంగా ఉంటుంది.',
      link: { label: 'Razorpay API Keys Docs', url: 'https://razorpay.com/docs/payments/dashboard/account-settings/api-keys/' }
    },
    {
      id: 3,
      titleEn: 'Generate Test API Keys',
      titleTe: 'Test API Keys Generate చేయండి',
      descEn: 'Open Razorpay Dashboard → switch ribbon to Test Mode → go to Account & Settings → API Keys (under Website and app settings) → click Generate Key. Copy Key ID and Key Secret (shown once).',
      descTe: 'Razorpay Dashboard open చేసి ముందుగా Test Mode select చేయండి → Account & Settings → API Keys మీద click చేసి Generate Key నొక్కండి. Key ID మరియు Key Secret copy చేయండి.',
      expectedEn: 'You have a rzp_test_... Key ID and its Key Secret.',
      expectedTe: 'మీ వద్ద rzp_test_... Key ID మరియు Key Secret ఉంటాయి.',
      link: { label: 'Official API Keys Guide', url: 'https://razorpay.com/docs/payments/dashboard/account-settings/api-keys/' }
    },
    {
      id: 4,
      titleEn: 'Enter API Keys in PrintNest',
      titleTe: 'PrintNest లో API Keys Save చేయండి',
      descEn: 'Paste your Key ID and Key Secret below. Key ID is public; Key Secret must stay private (stored encrypted on our server and never shown again).',
      descTe: 'కింద ఉన్న ఫారమ్‌లో మీ Key ID మరియు Key Secret ఎంటర్ చేసి Save & Test Connection click చేయండి. Key Secret ఎవరికీ షేర్ చేయవద్దు.',
      expectedEn: 'Test Connection reports "Connected".',
      expectedTe: 'Test Connection "Connected" అని చూపిస్తుంది.'
    },
    {
      id: 5,
      titleEn: 'Configure Shop Webhook in Razorpay',
      titleTe: 'Razorpay లో Webhook Setup చేయండి',
      descEn: 'In Razorpay Dashboard → Account & Settings → Webhooks → + Add New Webhook: paste your PrintNest Webhook URL, enter a Secret, add your Alert Email, tick 3 Active Events (payment.captured, payment.failed, order.paid), and click Create Webhook.',
      descTe: 'Razorpay Dashboard లో Account & Settings → Webhooks → + Add New Webhook click చేసి: Webhook URL, Secret, Alert Email ఎంటర్ చేయండి. Active Events లో payment.captured, payment.failed, order.paid ఎంచుకుని Create Webhook నొక్కండి.',
      expectedEn: 'Webhook is created & Enabled in Razorpay (Note: localhost URLs are rejected by Razorpay; use your live HTTPS domain).',
      expectedTe: 'Razorpay లో Webhook Enabled అవుతుంది (గమనిక: localhost URL పనిచేయదు, HTTPS domain కావాలి).',
      link: { label: 'Official Webhooks Docs', url: 'https://razorpay.com/docs/payments/dashboard/account-settings/webhooks/' }
    },
    {
      id: 6,
      titleEn: 'Enter Webhook Secret in PrintNest',
      titleTe: 'PrintNest లో Webhook Secret Save చేయండి',
      descEn: 'Enter the exact Webhook Secret you configured in Razorpay. Remember: API Key Secret and Webhook Secret are different.',
      descTe: 'Razorpay Webhook లో మీరు ఇచ్చిన అదే Webhook Secret ని ఇక్కడ enter చేయండి. API Key Secret మరియు Webhook Secret వేర్వేరు అని గుర్తుంచుకోండి.',
      expectedEn: 'Webhook Secret is saved encrypted on the server.',
      expectedTe: 'Webhook Secret సురక్షితంగా Save అవుతుంది.'
    },
    {
      id: 7,
      titleEn: 'Verify Connection & Test Payment',
      titleTe: 'Integration & Webhook Verify చేయండి',
      descEn: 'Run Test Connection and Webhook Check below, then complete one Test Mode order on your shop page to confirm payment.captured arrives.',
      descTe: 'కింద Test Connection & Webhook Check నొక్కండి. తర్వాత మీ shop page లో ఒక Test Mode ఆర్డర్ చేసి payment.captured వచ్చిందో చూడండి.',
      expectedEn: 'All verification checks pass.',
      expectedTe: 'అన్ని verification checks PASS అవుతాయి.',
      link: { label: 'Webhook Validation Docs', url: 'https://razorpay.com/docs/webhooks/validate-test/' }
    },
    {
      id: 8,
      titleEn: 'Switch to Live Payments',
      titleTe: 'Live Payments On చేయండి',
      descEn: 'Only after Test Mode succeeds: switch Razorpay Dashboard to Live Mode, generate Live API Keys (rzp_live_...), create a Live Webhook with a Live Secret, save them in Live Mode, and enable Online Payments.',
      descTe: 'Test Mode విజయవంతమైన తర్వాత మాత్రమే: Razorpay లో Live Mode కి మార్చి Live API Keys & Live Webhook Secret ఇక్కడ Save చేసి Online Payments ON చేయండి.',
      expectedEn: 'Customers can pay online safely to your Razorpay account.',
      expectedTe: 'కస్టమర్లు మీ Razorpay అకౌంట్‌కు ఆన్‌లైన్ చెల్లింపులు చేయగలరు.'
    }
  ];

  const current = STEPS[step - 1];

  const handleSaveKeys = async (e) => {
    e?.preventDefault?.();
    setSaving(true);
    setErr('');
    setMsg('');
    try {
      const q = shopId ? `?shop_id=${encodeURIComponent(shopId)}` : '';
      const res = await fetch(`/api/payments/admin/config${q}`, {
        method: 'PUT',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          active_mode: mode,
          mode,
          key_id: keyId.trim(),
          key_secret: keySecret.trim() || undefined,
          webhook_secret: webhookSecret.trim() || undefined
        })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.message || 'Could not save Razorpay settings.');
      setKeySecret('');
      setWebhookSecret('');
      setMsg('Credentials saved securely (secrets masked).');
      setCompletedSteps(prev => new Set([...prev, step]));
      await loadStatus();
      onSaved?.();
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setSaving(false);
    }
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setErr('');
    setMsg('');
    try {
      const q = shopId ? `?shop_id=${encodeURIComponent(shopId)}` : '';
      const res = await fetch(`/api/payments/admin/test-connection${q}`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.message || 'Connection test failed.');
      setMsg(`Connection verified in ${mode.toUpperCase()} mode!`);
      setCompletedSteps(prev => new Set([...prev, 4, 7]));
      await loadStatus();
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setTesting(false);
    }
  };

  const handleWebhookCheck = async () => {
    setErr('');
    try {
      const q = shopId ? `?shop_id=${encodeURIComponent(shopId)}` : '';
      const res = await fetch(`/api/payments/admin/test-webhook-check${q}`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.success) setWebhookCheck(json.data);
    } catch (_) {}
  };

  return (
    <div className="space-y-6">
      {/* Header & Language Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl bg-indigo-50 border border-indigo-200">
        <div>
          <h3 className="text-base font-black text-slate-900">
            {lang === 'te' ? 'Razorpay సెటప్ గైడ్ (దశలవారీగా)' : 'Razorpay Setup Guide (Step-by-Step)'}
          </h3>
          <p className="text-xs text-slate-600">
            {lang === 'te'
              ? 'మీ కస్టమర్ల నుండి ఆన్‌లైన్ పేమెంట్స్ స్వీకరించడానికి మీ స్వంత Razorpay అకౌంట్ కనెక్ట్ చేయండి.'
              : 'Connect your own Razorpay account to accept online payments from your customers.'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setLang(lang === 'te' ? 'en' : 'te')}
            className="px-3 py-1.5 rounded-xl bg-white border border-indigo-300 text-xs font-extrabold text-indigo-800 inline-flex items-center gap-1.5"
          >
            <Languages className="w-4 h-4" />
            {lang === 'te' ? 'Switch to English' : 'తెలుగులో చూడండి'}
          </button>
        </div>
      </div>

      {/* Progress Bar & Step Pills */}
      <div className="space-y-2">
        <div className="flex justify-between text-xs font-bold text-slate-600">
          <span>Step {step} of {STEPS.length}</span>
          <span>{Math.round((step / STEPS.length) * 100)}%</span>
        </div>
        <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
          <div className="h-full bg-indigo-600 transition-all" style={{ width: `${(step / STEPS.length) * 100}%` }} />
        </div>
        <div className="grid grid-cols-4 sm:grid-cols-8 gap-1.5 pt-1">
          {STEPS.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setStep(s.id)}
              className={`py-1.5 px-2 rounded-lg text-[11px] font-bold border transition ${
                step === s.id
                  ? 'bg-indigo-600 text-white border-indigo-600'
                  : completedSteps.has(s.id)
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {completedSteps.has(s.id) ? `✓ ${s.id}` : `Step ${s.id}`}
            </button>
          ))}
        </div>
      </div>

      {err && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-800">{err}</div>
      )}
      {msg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-800">{msg}</div>
      )}

      {/* Active Step Card */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-lg font-black text-slate-900">
            Step {current.id}: {lang === 'te' ? current.titleTe : current.titleEn}
          </h4>
          {current.link && (
            <a
              href={current.link.url}
              target="_blank"
              rel="noreferrer"
              className="px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              {current.link.label} <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
        </div>

        <p className="text-sm text-slate-700 leading-relaxed">
          {lang === 'te' ? current.descTe : current.descEn}
        </p>

        <AnnotatedIllustration stepId={current.id} webhookUrl={webhookUrl} lang={lang} />

        <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs text-emerald-900">
          <strong>{lang === 'te' ? 'ఫలితం:' : 'Expected Result:'}</strong> {lang === 'te' ? current.expectedTe : current.expectedEn}
        </div>

        {/* Interactive Form for Steps 4, 5, 6, 7, 8 */}
        {(step === 4 || step === 6 || step === 8) && (
          <form onSubmit={handleSaveKeys} className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-3">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setMode('test')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${mode === 'test' ? 'bg-amber-500 text-white border-amber-500' : 'bg-white text-slate-700 border-slate-300'}`}
              >
                Test Mode (rzp_test_...)
              </button>
              <button
                type="button"
                onClick={() => setMode('live')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${mode === 'live' ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-slate-700 border-slate-300'}`}
              >
                Live Mode (rzp_live_...)
              </button>
            </div>
            {(step === 4 || step === 8) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={keyId}
                  onChange={(e) => {
                    const val = e.target.value;
                    setKeyId(val);
                    const trimmed = val.trim();
                    if (trimmed.startsWith('rzp_live_') && mode !== 'live') setMode('live');
                    else if (trimmed.startsWith('rzp_test_') && mode !== 'test') setMode('test');
                  }}
                  placeholder={mode === 'live' ? 'rzp_live_xxxxxxxxxxxx' : 'rzp_test_xxxxxxxxxxxx'}
                  className="rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
                />
                <input
                  type="password"
                  value={keySecret}
                  onChange={(e) => setKeySecret(e.target.value)}
                  placeholder="API Key Secret (never shared publicly)"
                  className="rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
                />
              </div>
            )}
            {(step === 6 || step === 8) && (
              <input
                type="password"
                value={webhookSecret}
                onChange={(e) => setWebhookSecret(e.target.value)}
                placeholder="Webhook Secret (different from API Key Secret)"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
              />
            )}
            <div className="flex flex-wrap gap-2">
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 disabled:opacity-50">
                {saving ? 'Saving...' : 'Save Configuration'}
              </button>
              <button type="button" disabled={testing} onClick={handleTestConnection} className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 disabled:opacity-50">
                {testing ? 'Testing...' : 'Test Connection'}
              </button>
            </div>
          </form>
        )}

        {step === 5 && (
          <div className="rounded-2xl border border-indigo-200 bg-indigo-50 p-4 space-y-2">
            <div className="text-xs font-extrabold text-indigo-900">Your Shop-Specific Webhook URL:</div>
            <div className="flex items-center justify-between gap-2 bg-white rounded-xl border border-indigo-200 px-3 py-2">
              <code className="text-xs font-mono text-slate-800 break-all">{webhookUrl}</code>
              <button
                type="button"
                onClick={() => { navigator.clipboard?.writeText(webhookUrl); setCopiedUrl(true); setTimeout(() => setCopiedUrl(false), 2000); }}
                className="shrink-0 px-2.5 py-1 rounded-lg bg-indigo-600 text-white text-[11px] font-bold inline-flex items-center gap-1"
              >
                {copiedUrl ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedUrl ? 'Copied' : 'Copy'}
              </button>
            </div>
            {webhookStatus?.is_localhost && (
              <p className="text-[11px] text-amber-800 font-semibold">
                Note: Localhost URLs cannot receive Razorpay webhooks directly. Use your public HTTPS URL in production.
              </p>
            )}
          </div>
        )}

        {step === 7 && (
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-3">
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={handleTestConnection} className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold inline-flex items-center gap-1.5">
                <RefreshCw className="w-3.5 h-3.5" /> Run Test Connection
              </button>
              <button type="button" onClick={handleWebhookCheck} className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold inline-flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5" /> Check Webhook Readiness
              </button>
            </div>
            {webhookCheck && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                <div className={`p-2.5 rounded-xl border ${webhookCheck.checks?.keys_connected ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-amber-50 border-amber-200 text-amber-800'}`}>
                  API Keys: <strong>{webhookCheck.checks?.keys_connected ? 'Connected' : 'Not Tested'}</strong>
                </div>
                <div className={`p-2.5 rounded-xl border ${webhookCheck.checks?.webhook_secret_saved ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-amber-50 border-amber-200 text-amber-800'}`}>
                  Webhook Secret: <strong>{webhookCheck.checks?.webhook_secret_saved ? 'Saved' : 'Missing'}</strong>
                </div>
                <div className={`p-2.5 rounded-xl border ${webhookCheck.checks?.https_reachable_url ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-amber-50 border-amber-200 text-amber-800'}`}>
                  HTTPS URL: <strong>{webhookCheck.checks?.https_reachable_url ? 'Public HTTPS' : 'Localhost / HTTP'}</strong>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Navigation */}
        <div className="flex items-center justify-between pt-2 border-t border-slate-100">
          <button
            type="button"
            disabled={step === 1}
            onClick={() => setStep(s => Math.max(1, s - 1))}
            className="px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 disabled:opacity-40 inline-flex items-center gap-1"
          >
            <ChevronLeft className="w-4 h-4" /> Previous
          </button>
          <button
            type="button"
            onClick={() => {
              setCompletedSteps(prev => new Set([...prev, step]));
              if (step < STEPS.length) setStep(step + 1);
            }}
            className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 inline-flex items-center gap-1"
          >
            {step < STEPS.length ? 'Mark Done & Next' : 'Finish Checklist'} <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Telugu Video Tutorials Section */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Play className="w-4 h-4 text-rose-600" />
          <h4 className="text-sm font-black text-slate-900">
            {lang === 'te' ? 'తెలుగు వీడియో ట్యుటోరియల్స్ (YouTube)' : 'Verified Telugu Video Tutorials (YouTube)'}
          </h4>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {guideManifest.teluguVideos.map((vid) => (
            <div key={vid.id} className="rounded-xl border border-slate-200 p-3 space-y-2">
              <div className="text-xs font-extrabold text-slate-900">{vid.title}</div>
              <div className="text-[11px] text-slate-500">Channel: {vid.channel} · Language: {vid.language}</div>
              <p className="text-[11px] text-slate-600">{vid.summary}</p>
              <a
                href={vid.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 text-white text-[11px] font-bold hover:bg-rose-700"
              >
                <Play className="w-3 h-3" /> Open Video on YouTube
              </a>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap gap-2 pt-1">
          {guideManifest.youtubeSearchFallbacks.map((fb) => (
            <a key={fb.url} href={fb.url} target="_blank" rel="noreferrer" className="text-[11px] font-bold text-indigo-700 hover:underline inline-flex items-center gap-1">
              <BookOpen className="w-3.5 h-3.5" /> {fb.label}
            </a>
          ))}
        </div>
      </div>

      {/* Common Errors & Solutions */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-2">
        <div className="flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-600" />
          <h4 className="text-sm font-black text-slate-900">Common Errors &amp; Solutions</h4>
        </div>
        <ul className="text-xs text-slate-600 space-y-1.5 list-disc pl-5">
          <li><strong>Key ID vs Key Secret</strong>: Key ID starts with <code>rzp_test_</code> or <code>rzp_live_</code>; Key Secret is shown only once when generated.</li>
          <li><strong>Webhook signature mismatch</strong>: Ensure your Webhook Secret in PrintNest matches the Webhook Secret in Razorpay (not the API Key Secret).</li>
          <li><strong>Localhost webhooks</strong>: Razorpay rejects <code>localhost</code> URLs; use your live Render HTTPS domain in production.</li>
        </ul>
      </div>
    </div>
  );
}
