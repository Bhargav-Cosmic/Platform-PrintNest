import React, { useState, useEffect, useCallback } from 'react';
import {
  CheckCircle2, Copy, Check, ExternalLink, ZoomIn, X, Play,
  ShieldCheck, AlertTriangle, RefreshCw, Languages, ArrowRight, KeyRound
} from 'lucide-react';
import guideManifest from '../assets/razorpay-guide/manifest.json';

const DOC_STEPS = [
  {
    id: 1,
    titleEn: 'Sign Up & Complete KYC (PAN + Bank Account)',
    titleTe: 'Razorpay ఖాతా & KYC (PAN + బ్యాంక్ వివరాలు) పూర్తి చేయండి',
    image: '/razorpay-guide/step1-pan-kyc.png',
    imageAlt: 'Razorpay Onboarding PAN and KYC verification screen',
    link: { label: 'Open Razorpay Signup', url: 'https://dashboard.razorpay.com/signup' },
    actionsEn: [
      'Create a Razorpay account with your business email and mobile number.',
      'Enter your Personal PAN, Business details, and Bank Account details where customer payments should settle.',
      'Click Continue to complete KYC verification.'
    ],
    actionsTe: [
      'మీ బిజినెస్ ఇమెయిల్ మరియు మొబైల్ నంబర్‌తో Razorpay ఖాతా సృష్టించండి.',
      'మీ Personal PAN, బిజినెస్ వివరాలు మరియు డబ్బు జమ కావాల్సిన బ్యాంక్ ఖాతా వివరాలు నమోదు చేయండి.',
      'KYC పూర్తి చేయడానికి Continue క్లిక్ చేయండి.'
    ]
  },
  {
    id: 2,
    titleEn: 'Open Account & Settings → Website and App Settings',
    titleTe: 'Account & Settings → Website and app settings తెరవండి',
    image: '/razorpay-guide/step2-account-settings.png',
    imageAlt: 'Razorpay Account & Settings showing Business website detail, API keys, and Webhooks',
    link: { label: 'Open Account & Settings', url: 'https://dashboard.razorpay.com/app/website-app-settings' },
    actionsEn: [
      'In the left sidebar of Razorpay Dashboard, click Account & Settings (bottom-left).',
      'Locate the Website and app settings card (highlighted in blue): you will use Business website detail, API keys, and Webhooks from here.'
    ],
    actionsTe: [
      'Razorpay డాష్‌బోర్డ్ ఎడమ వైపు కింద Account & Settings పై క్లిక్ చేయండి.',
      'Website and app settings కార్డులో ఉన్న Business website detail, API keys, మరియు Webhooks లను మనం ఉపయోగిస్తాము.'
    ]
  },
  {
    id: 3,
    titleEn: 'Click "+ Add additional website/app"',
    titleTe: '"+ Add additional website/app" బటన్ క్లిక్ చేయండి',
    image: '/razorpay-guide/step3-website-details.png',
    imageAlt: 'Razorpay Business website details page highlighting + Add additional website/app button',
    actionsEn: [
      'Open Business website detail under Website and app settings.',
      'Click the blue + Add additional website/app button (highlighted in red).'
    ],
    actionsTe: [
      'Website and app settings లో Business website detail తెరవండి.',
      'ఎరుపు బాక్స్‌లో చూపిన + Add additional website/app బటన్‌ను క్లిక్ చేయండి.'
    ]
  },
  {
    id: 4,
    titleEn: 'Enter Website Link, Choose "No" for Login & Submit',
    titleTe: 'వెబ్‌సైట్ లింక్ ఇచ్చి, Login వద్ద "No" ఎంచుకుని Submit చేయండి',
    image: '/razorpay-guide/step4-website-verify-modal.png',
    imageAlt: 'Razorpay Submit details for verification modal with Website URL and No selected',
    showWebsiteCopy: true,
    actionsEn: [
      'Select Website under "Where do you want to accept payments?".',
      'Paste the PrintMe Website Link shown below into "Add your website link" (do NOT paste the webhook URL here).',
      'Under "Does your website require users to login to complete a payment?", select No (walk-in customers pay without logging in).',
      'Click Submit and wait for Approved / Verified status.'
    ],
    actionsTe: [
      '"Where do you want to accept payments?" వద్ద Website ఎంచుకోండి.',
      '"Add your website link" బాక్స్‌లో కింద ఉన్న PrintMe Website Link పేస్ట్ చేయండి (Webhook URL ఇక్కడ వేయకండి).',
      'Login required ప్రశ్న వద్ద No ఎంచుకోండి.',
      'Submit పై క్లిక్ చేయండి.'
    ]
  },
  {
    id: 5,
    titleEn: 'Generate Live API Key ID & Key Secret',
    titleTe: 'Live API Key ID & Key Secret జనరేట్ చేయండి',
    image: '/razorpay-guide/step5-api-keys.png',
    imageAlt: 'Razorpay API Keys page highlighting Public keys and + Generate secret button',
    link: { label: 'Open API Keys', url: 'https://dashboard.razorpay.com/app/website-app-settings/api-keys' },
    actionsEn: [
      'Make sure Test Mode toggle (bottom-left) is OFF for Live payments (or ON only while testing with rzp_test_ keys).',
      'Go to Account & Settings → API keys and click + Generate secret (or Generate Key).',
      'Copy the Key ID (rzp_live_...) and Key Secret immediately — Razorpay shows the Key Secret only once.'
    ],
    actionsTe: [
      'నిజమైన పేమెంట్స్ కోసం Test Mode టోగుల్ OFF లో ఉంచండి.',
      'Account & Settings → API keys లో + Generate secret క్లిక్ చేయండి.',
      'వచ్చిన Key ID (rzp_live_...) మరియు Key Secret ను కాపీ చేసుకోండి (Key Secret ఒక్కసారి మాత్రమే కనిపిస్తుంది).'
    ]
  },
  {
    id: 6,
    titleEn: 'Open Webhooks Tab & Click "+ Add New Webhook"',
    titleTe: 'Webhooks ట్యాబ్ తెరిచి "+ Add New Webhook" క్లిక్ చేయండి',
    image: '/razorpay-guide/step6-webhooks-tab.png',
    imageAlt: 'Razorpay Webhooks page highlighting + Add New Webhook button',
    link: { label: 'Open Webhooks', url: 'https://dashboard.razorpay.com/app/webhooks' },
    actionsEn: [
      'Go to Account & Settings → Webhooks.',
      'Click the blue + Add New Webhook button on the top right.'
    ],
    actionsTe: [
      'Account & Settings → Webhooks లోకి వెళ్ళండి.',
      'కుడి వైపు పైన ఉన్న + Add New Webhook బటన్ క్లిక్ చేయండి.'
    ]
  },
  {
    id: 7,
    titleEn: 'Paste Shop Webhook URL, Secret, Events & Click Create Webhook',
    titleTe: 'Shop Webhook URL, Secret, Events ఇచ్చి Create Webhook క్లిక్ చేయండి',
    image: '/razorpay-guide/step7-webhook-modal.png',
    imageAlt: 'Razorpay Webhook Setup popup showing Webhook URL, Secret, Alert Email, Events, and Create Webhook button',
    showWebhookCopy: true,
    actionsEn: [
      'Webhook URL: Copy Your Shop Webhook URL below and paste it in the first box.',
      'Secret: Type any strong secret string (you will paste the exact same secret in Gateway Configuration).',
      'Alert Email: Enter your shop email address.',
      'Active Events: Search and tick payment.captured, payment.failed, and order.paid.',
      'Click Create Webhook to save.'
    ],
    actionsTe: [
      'Webhook URL: కింద ఉన్న మీ షాప్ Webhook URL కాపీ చేసి మొదటి బాక్స్‌లో పేస్ట్ చేయండి.',
      'Secret: ఒక స్ట్రాంగ్ సీక్రెట్ టైప్ చేసి, అదే సీక్రెట్‌ను Gateway Configuration లో కూడా సేవ్ చేయండి.',
      'Alert Email: మీ షాప్ ఇమెయిల్ ఇవ్వండి.',
      'Active Events: payment.captured, payment.failed, order.paid టిక్ చేసి Create Webhook క్లిక్ చేయండి.'
    ]
  }
];

function ScreenshotViewer({ src, alt }) {
  const [zoomed, setZoomed] = useState(false);

  useEffect(() => {
    if (!zoomed) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setZoomed(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [zoomed]);

  return (
    <>
      <div className="relative rounded-xl border border-slate-200 bg-slate-50 overflow-hidden group">
        <img src={src} alt={alt} className="w-full h-auto block" loading="lazy" />
        <button
          type="button"
          onClick={() => setZoomed(true)}
          className="absolute bottom-2.5 right-2.5 px-2.5 py-1.5 rounded-lg bg-slate-900/85 hover:bg-slate-900 text-white text-[11px] font-bold inline-flex items-center gap-1 shadow-sm"
        >
          <ZoomIn className="w-3.5 h-3.5" /> Zoom Image
        </button>
      </div>

      {zoomed && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setZoomed(false)}
        >
          <div
            className="bg-white rounded-2xl max-w-5xl w-full p-3 space-y-2 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-between items-center px-1">
              <span className="text-xs font-extrabold text-slate-800">{alt}</span>
              <button
                type="button"
                onClick={() => setZoomed(false)}
                className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img src={src} alt={alt} className="w-full h-auto rounded-xl border border-slate-200" />
          </div>
        </div>
      )}
    </>
  );
}

export default function RazorpaySetupGuide({ shopId, authHeaders, onSaved, onOpenConfig }) {
  const [lang, setLang] = useState('en');
  const [webhookStatus, setWebhookStatus] = useState(null);
  const [copiedKey, setCopiedKey] = useState('');
  const [testing, setTesting] = useState(false);
  const [webhookCheck, setWebhookCheck] = useState(null);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const loadStatus = useCallback(async () => {
    try {
      const q = shopId ? `?shop_id=${encodeURIComponent(shopId)}` : '';
      const res = await fetch(`/api/payments/admin/webhook-status${q}`, { headers: authHeaders });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.success) setWebhookStatus(json.data);
    } catch (_) {}
  }, [shopId, authHeaders]);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  const publicOrigin = typeof window !== 'undefined' ? window.location.origin : 'https://printme-oblq.onrender.com';
  const websiteUrl = publicOrigin.includes('localhost') ? 'https://printme-oblq.onrender.com' : publicOrigin;
  const webhookUrl = webhookStatus?.webhook_url || `${publicOrigin}/api/webhooks/razorpay/${shopId || 'your_shop'}`;

  const copyValue = (key, value) => {
    navigator.clipboard?.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(''), 2000);
  };

  const handleWebhookCheck = async () => {
    setErr('');
    setMsg('');
    setTesting(true);
    try {
      const q = shopId ? `?shop_id=${encodeURIComponent(shopId)}` : '';
      const res = await fetch(`/api/payments/admin/test-webhook-check${q}`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.message || 'Check failed.');
      setWebhookCheck(json.data);
      setMsg('Gateway readiness status refreshed.');
      onSaved?.();
    } catch (e) {
      setErr(e.message);
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl bg-indigo-50 border border-indigo-200">
        <div>
          <h3 className="text-base font-black text-slate-900">
            {lang === 'te' ? 'Razorpay సెటప్ డాక్యుమెంటేషన్' : 'Razorpay Setup Guide (Step-by-Step Visual Documentation)'}
          </h3>
          <p className="text-xs text-slate-600 mt-0.5">
            {lang === 'te'
              ? 'క్రింది స్టెప్స్ మరియు రియల్ Razorpay స్క్రీన్‌షాట్‌లను ఫాలో అయ్యి మీ ఖాతాను కనెక్ట్ చేయండి.'
              : 'Follow Steps 1 to 7 below in order, then paste your keys in Gateway Configuration to enable Online Payments.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setLang(lang === 'te' ? 'en' : 'te')}
            className="px-3 py-1.5 rounded-xl bg-white border border-indigo-300 text-xs font-extrabold text-indigo-800 inline-flex items-center gap-1.5"
          >
            <Languages className="w-4 h-4" />
            {lang === 'te' ? 'Switch to English' : 'తెలుగులో చూడండి'}
          </button>
          {onOpenConfig && (
            <button
              type="button"
              onClick={onOpenConfig}
              className="px-3.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              <KeyRound className="w-3.5 h-3.5" />
              {lang === 'te' ? 'Gateway Configuration తెరవండి' : 'Go to Gateway Configuration'}
            </button>
          )}
        </div>
      </div>

      {/* Vertical Documentation Steps */}
      <div className="space-y-4">
        {DOC_STEPS.map((s) => (
          <div key={s.id} className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3.5 shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="w-7 h-7 rounded-full bg-blue-600 text-white text-xs font-black flex items-center justify-center shrink-0">
                  {s.id}
                </span>
                <h4 className="text-sm sm:text-base font-black text-slate-900">
                  {lang === 'te' ? s.titleTe : s.titleEn}
                </h4>
              </div>
              {s.link && (
                <a
                  href={s.link.url}
                  target="_blank"
                  rel="noreferrer"
                  className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  {s.link.label} <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>

            <ul className="space-y-1.5 text-xs sm:text-sm text-slate-700 list-disc pl-5">
              {(lang === 'te' ? s.actionsTe : s.actionsEn).map((line, i) => (
                <li key={i} className="leading-relaxed">{line}</li>
              ))}
            </ul>

            {s.showWebsiteCopy && (
              <div className="rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <div className="text-[11px] font-extrabold text-blue-900 uppercase">Website Link to Paste</div>
                  <code className="text-xs font-mono text-slate-900 break-all">{websiteUrl}</code>
                </div>
                <button
                  type="button"
                  onClick={() => copyValue('website', websiteUrl)}
                  className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1"
                >
                  {copiedKey === 'website' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedKey === 'website' ? 'Copied' : 'Copy Link'}
                </button>
              </div>
            )}

            {s.showWebhookCopy && (
              <div className="rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5 min-w-0 flex-1">
                  <div className="text-[11px] font-extrabold text-indigo-900 uppercase">Your Shop Webhook URL</div>
                  <code className="text-xs font-mono text-slate-900 break-all">{webhookUrl}</code>
                </div>
                <button
                  type="button"
                  onClick={() => copyValue('webhook', webhookUrl)}
                  className="shrink-0 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1"
                >
                  {copiedKey === 'webhook' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedKey === 'webhook' ? 'Copied' : 'Copy Webhook URL'}
                </button>
              </div>
            )}

            <ScreenshotViewer src={s.image} alt={s.imageAlt} />
          </div>
        ))}

        {/* Final Step 8: Connect & Enable */}
        <div className="rounded-2xl border-2 border-emerald-200 bg-emerald-50/60 p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="w-7 h-7 rounded-full bg-emerald-600 text-white text-xs font-black flex items-center justify-center shrink-0">
                8
              </span>
              <h4 className="text-sm sm:text-base font-black text-slate-900">
                {lang === 'te'
                  ? 'Gateway Configuration లో వివరాలు సేవ్ చేసి Online Payments ఆన్ చేయండి'
                  : 'Paste Keys in Gateway Configuration & Enable Online Payments'}
              </h4>
            </div>
            {onOpenConfig && (
              <button
                type="button"
                onClick={onOpenConfig}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5"
              >
                Open Gateway Configuration <ArrowRight className="w-4 h-4" />
              </button>
            )}
          </div>
          <ul className="space-y-1 text-xs sm:text-sm text-slate-700 list-disc pl-5">
            <li>Open the <strong>Gateway Configuration</strong> tab and choose <strong>Live Mode</strong>.</li>
            <li>Paste your <strong>Key ID</strong> (<code>rzp_live_...</code>), <strong>Key Secret</strong>, and <strong>Webhook Secret</strong>.</li>
            <li>Click <strong>Test &amp; Verify Connection</strong>, click <strong>Save Settings</strong>, and toggle on <strong>Accept Online Payments</strong>.</li>
          </ul>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              disabled={testing}
              onClick={handleWebhookCheck}
              className="px-3.5 py-2 rounded-xl bg-white border border-slate-300 text-slate-800 text-xs font-bold hover:bg-slate-50 inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              {testing ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />}
              Check Current Setup Readiness
            </button>
            {msg && <span className="text-xs font-bold text-emerald-700">{msg}</span>}
            {err && <span className="text-xs font-bold text-red-700">{err}</span>}
          </div>
          {webhookCheck && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs pt-1">
              <div className={`p-2.5 rounded-xl border ${webhookCheck.checks?.keys_connected ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-amber-50 border-amber-200 text-amber-800'}`}>
                API Keys: <strong>{webhookCheck.checks?.keys_connected ? 'Connected' : 'Pending'}</strong>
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
      </div>

      {/* Telugu Video Tutorials Section */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Play className="w-4 h-4 text-rose-600" />
          <h4 className="text-sm font-black text-slate-900">
            {lang === 'te' ? 'తెలుగు వీడియో ట్యుటోరియల్స్ (YouTube)' : 'Telugu Video Tutorials (YouTube)'}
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
      </div>

      {/* Common Errors & Solutions */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-2">
        <div className="flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-600" />
          <h4 className="text-sm font-black text-slate-900">Quick Troubleshooting</h4>
        </div>
        <ul className="text-xs text-slate-600 space-y-1.5 list-disc pl-5">
          <li><strong>Key ID vs Key Secret</strong>: Key ID starts with <code>rzp_test_</code> or <code>rzp_live_</code>; Key Secret is shown only once when generated.</li>
          <li><strong>Webhook signature mismatch</strong>: Make sure the Webhook Secret inside Razorpay Webhooks matches the Webhook Secret saved in Gateway Configuration.</li>
          <li><strong>Website link vs Webhook URL</strong>: Use <code>{websiteUrl}</code> for Website Verification, and use <code>Your Shop Webhook URL</code> only inside Webhooks.</li>
        </ul>
      </div>
    </div>
  );
}
