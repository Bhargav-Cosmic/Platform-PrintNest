import React, { useEffect, useState, useMemo } from 'react';
import { useParams, useNavigate, useSearchParams, Link } from 'react-router-dom';
import {
  ArrowLeft, ArrowRight, Clock3, Wrench, IdCard, CreditCard, ShieldCheck,
  Sparkles, FileCheck2, Upload, X, CheckCircle2, AlertCircle, ExternalLink,
  Info, Shield, Phone, User, FileText, Copy, Check
} from 'lucide-react';
import CustomerNavbar from '../../components/CustomerNavbar';
import CustomerAuthModal from '../../components/CustomerAuthModal';
import { resolveClientServiceTemplate } from '../../utils/serviceCatalogTemplates';

function ServiceVisualBadge({ category = '', name = '' }) {
  const txt = `${category} ${name}`.toLowerCase();
  if (/pvc|card|voter|epic/.test(txt)) {
    return (
      <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-indigo-50 border border-indigo-100 text-indigo-600 flex items-center justify-center shrink-0">
        <IdCard className="w-5 h-5" />
      </div>
    );
  }
  if (/pan/.test(txt)) {
    return (
      <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-blue-50 border border-blue-100 text-blue-600 flex items-center justify-center shrink-0">
        <CreditCard className="w-5 h-5" />
      </div>
    );
  }
  if (/aadhaar|aadhar/.test(txt)) {
    return (
      <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-sky-50 border border-sky-100 text-sky-600 flex items-center justify-center shrink-0">
        <FileCheck2 className="w-5 h-5" />
      </div>
    );
  }
  if (/health|ayushman|welfare/.test(txt)) {
    return (
      <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-emerald-50 border border-emerald-100 text-emerald-600 flex items-center justify-center shrink-0">
        <ShieldCheck className="w-5 h-5" />
      </div>
    );
  }
  return (
    <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-violet-50 border border-violet-100 text-violet-600 flex items-center justify-center shrink-0">
      <Sparkles className="w-5 h-5" />
    </div>
  );
}

const TWELVE_DIGIT_AADHAAR_RE = /\b\d{4}[-\s]?\d{4}[-\s]?\d{4}\b/;
const SENSITIVE_KEY_WORDS = /\b(otp|password|mpin|pin|secret)\b/i;

export default function CustomerServicesPage() {
  const { shopSlug, serviceId: paramServiceId } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const currentSlug = shopSlug || 'smart-printing';
  const queryServiceParam = paramServiceId || searchParams.get('service') || '';

  const [shop, setShop] = useState(null);
  const [services, setServices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [authModalOpen, setAuthModalOpen] = useState(false);

  // Selected service & request form state
  const [selectedService, setSelectedService] = useState(null);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerNote, setCustomerNote] = useState('');
  const [formData, setFormData] = useState({});
  const [attachments, setAttachments] = useState([]); // { file, requirementKey, requirementLabel }
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedRequest, setSubmittedRequest] = useState(null);
  const [copiedId, setCopiedId] = useState(false);

  // Load saved customer profile if logged in
  const loadCustomerDefaults = () => {
    try {
      const saved = localStorage.getItem('printonlineqr_customer') || localStorage.getItem('printnest_customer');
      if (saved) {
        const c = JSON.parse(saved);
        if (c.name) setCustomerName((prev) => prev || c.name);
        if (c.phone) setCustomerPhone((prev) => prev || c.phone);
        if (c.email) setCustomerEmail((prev) => prev || c.email);
      }
    } catch (_) {}
  };

  useEffect(() => {
    loadCustomerDefaults();
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');

    Promise.all([
      fetch(`/api/shops/${encodeURIComponent(currentSlug)}`).then(r => r.json()),
      fetch(`/api/services/shop/${encodeURIComponent(currentSlug)}`).then(r => r.json()).catch(() => null)
    ])
      .then(([shopRes, srvRes]) => {
        if (!active) return;
        if (!shopRes?.success) {
          throw new Error(shopRes?.message || 'Could not load shop services.');
        }
        setShop(shopRes.data);
        const list = Array.isArray(srvRes?.data?.services)
          ? srvRes.data.services
          : (shopRes.data?.services || []).filter(s => s.enabled !== false);
        setServices(list);
      })
      .catch((requestError) => {
        if (active) setError(requestError.message || 'Could not load shop services.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => { active = false; };
  }, [currentSlug]);

  // Pre-select service when navigating via /services/:serviceId or ?service=...
  useEffect(() => {
    if (!services.length) return;
    if (!queryServiceParam) {
      setSelectedService(null);
      return;
    }
    const decoded = decodeURIComponent(queryServiceParam).toLowerCase();
    const match = services.find(
      (s) => String(s.id || '').toLowerCase() === decoded || String(s.name || '').toLowerCase() === decoded
    );
    if (match) {
      initializeServiceForm(match);
    }
  }, [queryServiceParam, services]);

  const initializeServiceForm = (service) => {
    const template = service.template || resolveClientServiceTemplate(service);
    const initialFields = {};
    (template.fields || []).forEach((f) => {
      if (f.type === 'select' && Array.isArray(f.options) && f.options.length > 0) {
        initialFields[f.name] = f.options[0];
      } else if (f.type === 'number') {
        initialFields[f.name] = f.defaultValue ?? 1;
      } else {
        initialFields[f.name] = '';
      }
    });
    setSelectedService(service);
    setFormData(initialFields);
    setAttachments([]);
    setCustomerNote('');
    setFormError('');
    setSubmittedRequest(null);
  };

  const activeTemplate = useMemo(() => {
    if (!selectedService) return null;
    return selectedService.template || resolveClientServiceTemplate(selectedService);
  }, [selectedService]);

  const handleOpenService = (service) => {
    initializeServiceForm(service);
    navigate(`/shop/${currentSlug}/services/${encodeURIComponent(service.id)}`);
  };

  const handleBackToList = () => {
    setSelectedService(null);
    setSubmittedRequest(null);
    setFormError('');
    navigate(`/shop/${currentSlug}/services`);
  };

  const handleFilePick = (file, requirementKey, requirementLabel) => {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      setFormError(`${file.name} exceeds 10 MB file size limit.`);
      return;
    }
    setFormError('');
    setAttachments((prev) => {
      const next = [...prev.filter(a => a.requirementKey !== requirementKey), { file, requirementKey, requirementLabel }];
      return next.slice(0, 5);
    });
  };

  const handleSubmitRequest = async (e) => {
    e.preventDefault();
    if (!selectedService || !activeTemplate) return;
    setFormError('');

    const cleanName = customerName.trim();
    const digits = customerPhone.replace(/[^0-9]/g, '');
    if (cleanName.length < 2) {
      setFormError('Please enter your full name (at least 2 characters).');
      return;
    }
    if (digits.length < 10) {
      setFormError('Please enter a valid 10-digit mobile number.');
      return;
    }

    for (const field of activeTemplate.fields || []) {
      const rawVal = formData[field.name];
      if (field.type === 'number') {
        const n = Number(rawVal);
        if (field.required && (!Number.isFinite(n) || n < (field.min ?? 1) || n > (field.max ?? 100))) {
          setFormError(`${field.label} must be between ${field.min ?? 1} and ${field.max ?? 100}.`);
          return;
        }
        continue;
      }
      const strVal = String(rawVal ?? '').trim();
      if (field.required && !strVal) {
        setFormError(`${field.label} is required.`);
        return;
      }
      if (TWELVE_DIGIT_AADHAAR_RE.test(strVal)) {
        setFormError('For your security, do not type a full 12-digit Aadhaar number. Enter only the last 4 digits if asked.');
        return;
      }
      if (SENSITIVE_KEY_WORDS.test(strVal) && /otp\s*[:=]?\s*\d{4,6}/i.test(strVal)) {
        setFormError('Never share OTPs or passwords in service requests.');
        return;
      }
      if (strVal && field.pattern && !(new RegExp(field.pattern)).test(strVal)) {
        setFormError(`Please check format for "${field.label}".`);
        return;
      }
    }

    const requiredDocs = (activeTemplate.documentRequirements || []).filter((d) => d.required);
    if (requiredDocs.length > 0 && attachments.length === 0) {
      setFormError(`Please attach the required supporting document (${requiredDocs[0].label}).`);
      return;
    }

    setSubmitting(true);
    try {
      const payload = new FormData();
      payload.append('service_id', selectedService.id);
      payload.append('customer_name', cleanName);
      payload.append('customer_phone', digits.slice(-10));
      if (customerEmail.trim()) payload.append('customer_email', customerEmail.trim());
      if (customerNote.trim()) payload.append('customer_note', customerNote.trim());
      payload.append('form_data', JSON.stringify(formData));
      payload.append('document_keys', JSON.stringify(attachments.map((a) => a.requirementKey)));
      attachments.forEach((a) => payload.append('documents', a.file));

      const token = localStorage.getItem('printonlineqr_customer_token') || '';
      const res = await fetch(`/api/services/shop/${encodeURIComponent(currentSlug)}/requests`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: payload
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.message || 'Could not submit service request.');
      }

      // Persist local tracking reference so guest & signed-in customers see it in Orders & Services
      try {
        const existingRaw = localStorage.getItem('printnest_service_requests');
        const existing = existingRaw ? JSON.parse(existingRaw) : [];
        const updatedList = [
          {
            id: json.data.id,
            request_number: json.data.request_number,
            tracking_token: json.data.tracking_token,
            shop_slug: currentSlug,
            service_name: json.data.service_name,
            price: json.data.price,
            status: json.data.status,
            created_at: json.data.created_at
          },
          ...existing.filter((item) => item.id !== json.data.id)
        ].slice(0, 30);
        localStorage.setItem('printnest_service_requests', JSON.stringify(updatedList));
      } catch (_) {}

      setSubmittedRequest(json.data);
    } catch (err) {
      setFormError(err.message || 'Failed to submit service request.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="customer-page pn-canvas min-h-screen text-slate-800 pb-24 md:pb-12 overflow-x-hidden">
      <CustomerNavbar shop={shop} onOpenAuth={() => setAuthModalOpen(true)} />

      <main className="max-w-5xl w-full mx-auto px-3.5 sm:px-4 py-5 sm:py-8">
        {loading ? (
          <div className="brand-card bg-white p-10 text-center text-xs font-semibold text-slate-500">
            Loading services…
          </div>
        ) : error ? (
          <div role="alert" className="brand-card border-rose-200 bg-rose-50 p-5 text-xs font-semibold text-rose-700">
            {error}
          </div>
        ) : submittedRequest ? (
          /* Request Submitted Confirmation Screen */
          <section className="max-w-xl mx-auto pn-sheet rounded-3xl p-6 sm:p-8 text-center space-y-5">
            <div className="w-16 h-16 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-600 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-8 h-8" />
            </div>

            <div>
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-extrabold">
                Service Request Submitted
              </span>
              <h1 className="text-xl sm:text-2xl font-black text-slate-900 mt-2">
                {submittedRequest.service_name}
              </h1>
              <p className="text-xs text-slate-500 mt-1">
                Sent to <strong>{shop?.name || 'the shop'}</strong>. The shop team will review your details and update your status.
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5 text-left text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-500 font-semibold">Request ID</span>
                <div className="flex items-center gap-2">
                  <strong className="font-mono text-sm font-black text-blue-700">{submittedRequest.request_number}</strong>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(submittedRequest.request_number);
                      setCopiedId(true);
                      setTimeout(() => setCopiedId(false), 2000);
                    }}
                    className="p-1 rounded-md bg-white border border-slate-200 text-slate-600 hover:bg-slate-100"
                    title="Copy Request ID"
                  >
                    {copiedId ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500 font-semibold">Service Fee</span>
                <strong className="font-mono font-black text-slate-900">₹{Number(submittedRequest.price || 0)} (Counter / Review)</strong>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500 font-semibold">Estimated Time</span>
                <strong className="text-slate-800">{submittedRequest.turnaround || 'Shop will confirm'}</strong>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500 font-semibold">Attached Files</span>
                <strong className="text-slate-800">{submittedRequest.documents?.length || 0} document(s)</strong>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              <Link
                to={`/shop/${currentSlug}/orders?tab=services`}
                className="flex-1 py-3 px-4 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 shadow-sm transition"
              >
                <FileText className="w-4 h-4" />
                <span>View in My Service Requests</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
              <button
                type="button"
                onClick={handleBackToList}
                className="py-3 px-4 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition"
              >
                All Services
              </button>
            </div>
          </section>
        ) : selectedService && activeTemplate ? (
          /* Service-Specific Request Form Page */
          <section className="max-w-2xl mx-auto space-y-4">
            <button
              type="button"
              onClick={handleBackToList}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-slate-900 transition"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back to all services</span>
            </button>

            <div className="pn-sheet rounded-3xl p-4 sm:p-6 space-y-5">
              {/* Header */}
              <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-100">
                <div className="flex items-start gap-3 min-w-0">
                  <ServiceVisualBadge category={selectedService.category} name={selectedService.name} />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-100 text-[10px] font-extrabold">
                        {selectedService.category}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-bold">
                        {activeTemplate.badge}
                      </span>
                    </div>
                    <h1 className="text-lg sm:text-xl font-black text-slate-900 mt-1">{selectedService.name}</h1>
                    {selectedService.turnaround && (
                      <div className="inline-flex items-center gap-1 text-xs text-slate-500 mt-0.5">
                        <Clock3 className="w-3.5 h-3.5 text-blue-600" />
                        <span>Estimated time: {selectedService.turnaround}</span>
                      </div>
                    )}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Service Fee</span>
                  <strong className="text-xl font-black font-mono text-blue-700">₹{Number(selectedService.price || 0)}</strong>
                </div>
              </div>

              {/* Shop Role Disclaimer + Official Portal Links */}
              <div className="p-3.5 rounded-2xl bg-blue-50/70 border border-blue-200/80 space-y-2 text-xs text-blue-950">
                <div className="flex items-start gap-2">
                  <Shield className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                  <p className="leading-relaxed">
                    <strong>Shop-Assisted Request:</strong> {activeTemplate.disclaimer}
                  </p>
                </div>
                {activeTemplate.instructions?.length > 0 && (
                  <ul className="pl-6 list-disc space-y-0.5 text-[11px] text-blue-900/90">
                    {activeTemplate.instructions.map((step, i) => (
                      <li key={i}>{step}</li>
                    ))}
                  </ul>
                )}
                {activeTemplate.officialLinks?.length > 0 && (
                  <div className="pt-1 flex flex-wrap gap-2 pl-6">
                    {activeTemplate.officialLinks.map((lnk) => (
                      <a
                        key={lnk.url}
                        href={lnk.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-blue-200 text-[11px] font-bold text-blue-700 hover:bg-blue-50"
                      >
                        <span>{lnk.label}</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    ))}
                  </div>
                )}
              </div>

              {/* Form */}
              <form onSubmit={handleSubmitRequest} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block">
                    <span className="text-xs font-bold text-slate-700 block mb-1">Your Full Name *</span>
                    <input
                      type="text"
                      required
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="Enter your name"
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-xs font-medium text-slate-900 bg-white focus:border-blue-600 focus:outline-none"
                    />
                  </label>

                  <label className="block">
                    <span className="text-xs font-bold text-slate-700 block mb-1">Mobile Number *</span>
                    <input
                      type="tel"
                      required
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="10-digit WhatsApp / contact number"
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-xs font-mono font-medium text-slate-900 bg-white focus:border-blue-600 focus:outline-none"
                    />
                  </label>

                  <label className="block sm:col-span-2">
                    <span className="text-xs font-bold text-slate-700 block mb-1">Email (Optional, for receipts)</span>
                    <input
                      type="email"
                      value={customerEmail}
                      onChange={(e) => setCustomerEmail(e.target.value)}
                      placeholder="name@example.com"
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-xs text-slate-900 bg-white focus:border-blue-600 focus:outline-none"
                    />
                  </label>
                </div>

                {/* Service-Specific Fields */}
                <div className="pt-2 border-t border-slate-100 space-y-3">
                  <h2 className="text-xs font-black uppercase tracking-wider text-slate-500">
                    Service Details
                  </h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {(activeTemplate.fields || []).map((field) => (
                      <label
                        key={field.name}
                        className={`block ${field.type === 'textarea' ? 'sm:col-span-2' : ''}`}
                      >
                        <span className="text-xs font-bold text-slate-700 block mb-1">
                          {field.label}{field.required ? ' *' : ''}
                        </span>
                        {field.type === 'select' ? (
                          <select
                            required={field.required}
                            value={formData[field.name] ?? ''}
                            onChange={(e) => setFormData((prev) => ({ ...prev, [field.name]: e.target.value }))}
                            className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 bg-white focus:border-blue-600 focus:outline-none"
                          >
                            {(field.options || []).map((opt) => (
                              <option key={opt} value={opt}>{opt}</option>
                            ))}
                          </select>
                        ) : field.type === 'textarea' ? (
                          <textarea
                            rows={3}
                            required={field.required}
                            maxLength={field.maxLength}
                            placeholder={field.placeholder || ''}
                            value={formData[field.name] ?? ''}
                            onChange={(e) => setFormData((prev) => ({ ...prev, [field.name]: e.target.value }))}
                            className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-xs text-slate-900 bg-white focus:border-blue-600 focus:outline-none"
                          />
                        ) : (
                          <input
                            type={field.type || 'text'}
                            required={field.required}
                            min={field.min}
                            max={field.max}
                            maxLength={field.maxLength}
                            placeholder={field.placeholder || ''}
                            value={formData[field.name] ?? ''}
                            onChange={(e) => {
                              const v = field.transform === 'upper' ? e.target.value.toUpperCase() : e.target.value;
                              setFormData((prev) => ({ ...prev, [field.name]: v }));
                            }}
                            className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-xs text-slate-900 bg-white focus:border-blue-600 focus:outline-none"
                          />
                        )}
                      </label>
                    ))}
                  </div>
                </div>

                {/* Document Uploaders */}
                <div className="pt-2 border-t border-slate-100 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-xs font-black uppercase tracking-wider text-slate-500">
                      Supporting Documents (PDF, JPG, PNG · Max 10MB)
                    </h2>
                  </div>

                  <div className="space-y-2.5">
                    {(activeTemplate.documentRequirements || []).map((reqDoc) => {
                      const matched = attachments.find((a) => a.requirementKey === reqDoc.key);
                      return (
                        <div
                          key={reqDoc.key}
                          className="p-3 rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-bold text-slate-800">
                              {reqDoc.label} {reqDoc.required && <span className="text-rose-600">*</span>}
                            </div>
                            {matched ? (
                              <div className="inline-flex items-center gap-1.5 mt-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-lg border border-emerald-200 max-w-full">
                                <span className="truncate">{matched.file.name}</span>
                                <span className="text-emerald-600 shrink-0">
                                  ({Math.max(1, Math.round(matched.file.size / 1024))} KB)
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setAttachments((prev) => prev.filter((a) => a.requirementKey !== reqDoc.key))}
                                  className="text-rose-600 hover:text-rose-800 shrink-0"
                                  aria-label="Remove file"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ) : (
                              <div className="text-[11px] text-slate-400 mt-0.5">No file chosen yet</div>
                            )}
                          </div>

                          <label className="px-3.5 py-2 rounded-xl bg-white border border-slate-300 hover:border-blue-500 text-xs font-bold text-blue-700 inline-flex items-center gap-1.5 cursor-pointer shrink-0 shadow-2xs">
                            <Upload className="w-3.5 h-3.5" />
                            <span>{matched ? 'Replace' : 'Upload File'}</span>
                            <input
                              type="file"
                              accept=".pdf,image/jpeg,image/png,image/webp"
                              className="sr-only"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                handleFilePick(file, reqDoc.key, reqDoc.label);
                                e.target.value = '';
                              }}
                            />
                          </label>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <label className="block">
                  <span className="text-xs font-bold text-slate-700 block mb-1">Additional Instructions (Optional)</span>
                  <input
                    type="text"
                    maxLength={500}
                    value={customerNote}
                    onChange={(e) => setCustomerNote(e.target.value)}
                    placeholder="Any pickup or formatting note for the shop..."
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-xs text-slate-900 bg-white focus:border-blue-600 focus:outline-none"
                  />
                </label>

                {formError && (
                  <div role="alert" className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{formError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-3.5 px-5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-sm transition disabled:opacity-50"
                >
                  <span>{submitting ? 'Submitting Request…' : `Submit Service Request · ₹${Number(selectedService.price || 0)}`}</span>
                  {!submitting && <ArrowRight className="w-4 h-4" />}
                </button>
              </form>
            </div>
          </section>
        ) : (
          /* Services Catalog Grid (Clean 2-Column Mobile Grid -> Responsive Desktop) */
          <div className="space-y-5">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <div className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 border border-blue-100 px-3 py-1 text-[11px] font-bold text-blue-700">
                  <Wrench className="w-3.5 h-3.5" />
                  <span>Shop Assisted Services</span>
                </div>
                <h1 className="mt-2.5 text-xl sm:text-2xl font-black tracking-tight text-slate-900">
                  Services at {shop?.name || 'this shop'}
                </h1>
                <p className="mt-1 text-xs sm:text-sm text-slate-500">
                  Select any service to submit your details &amp; documents securely to the shop counter.
                </p>
              </div>

              <Link
                to={`/shop/${currentSlug}/orders?tab=services`}
                className="px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-xs font-extrabold text-blue-700 inline-flex items-center gap-1.5 shrink-0 shadow-2xs"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>My Service Requests</span>
              </Link>
            </div>

            {services.length === 0 ? (
              <div className="brand-card bg-white p-10 text-center">
                <Wrench className="mx-auto h-8 w-8 text-blue-500" />
                <h2 className="mt-3 font-bold text-slate-900">No services listed yet</h2>
                <p className="mt-1 text-xs sm:text-sm text-slate-500">Check back later or ask the shop about available services.</p>
              </div>
            ) : (
              <div
                data-testid="services-grid"
                className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-4"
              >
                {services.map((service) => (
                  <article
                    key={service.id}
                    data-testid={`service-card-${service.id}`}
                    onClick={() => handleOpenService(service)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleOpenService(service);
                      }
                    }}
                    className="rounded-2xl bg-white border border-slate-200/90 hover:border-blue-400 p-3 sm:p-4 flex flex-col justify-between h-full shadow-2xs hover:shadow-md transition-all cursor-pointer group"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <ServiceVisualBadge category={service.category} name={service.name} />
                        <span className="rounded-full bg-blue-50 border border-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-700 truncate max-w-[92px]">
                          {service.category}
                        </span>
                      </div>

                      <h2 className="text-xs sm:text-sm font-extrabold text-slate-900 leading-snug line-clamp-2 min-h-[2.4em] group-hover:text-blue-700 transition">
                        {service.name}
                      </h2>
                    </div>

                    <div className="mt-3 pt-2.5 border-t border-slate-100 space-y-2.5">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="text-base sm:text-lg font-black font-mono text-blue-700">₹{service.price}</span>
                        {service.turnaround && (
                          <span className="inline-flex items-center gap-1 text-[10px] sm:text-[11px] font-medium text-slate-500 truncate">
                            <Clock3 className="h-3 w-3 shrink-0 text-slate-400" />
                            <span className="truncate">{service.turnaround}</span>
                          </span>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleOpenService(service);
                        }}
                        className="w-full py-2 px-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-[11px] sm:text-xs font-extrabold inline-flex items-center justify-center gap-1 transition"
                      >
                        <span>Request Service</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}
      </main>

      <CustomerAuthModal
        isOpen={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={() => loadCustomerDefaults()}
      />
    </div>
  );
}
