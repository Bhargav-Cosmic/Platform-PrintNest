import React, { useState, useEffect } from 'react';
import CustomerLayout from '../../../components/CustomerLayout';
import { useCustomerAuth } from '../../../context/CustomerAuthContext';
import { 
  HelpCircle, MessageSquare, Store, Mail, Phone, Clock,
  ChevronDown, ChevronUp, Send, CheckCircle2, AlertCircle, FileText
} from 'lucide-react';

export default function CustomerSupportPage() {
  const { token, customer } = useCustomerAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Ticket Form State
  const [category, setCategory] = useState('Order Issue');
  const [shopId, setShopId] = useState('');
  const [orderId, setOrderId] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitSuccess, setSubmitSuccess] = useState('');
  const [submitError, setSubmitError] = useState('');

  // FAQ Accordion State
  const [openFaq, setOpenFaq] = useState(null);

  const fetchSupportData = async () => {
    try {
      const res = await fetch('/api/customer/support', {
        headers: { Authorization: `Bearer ${token}` }
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.message || 'Could not load support information.');
      }
      setData(json.data);
      if (json.data?.connected_shops?.length > 0 && !shopId) {
        setShopId(json.data.connected_shops[0].id);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (token) fetchSupportData();
  }, [token]);

  const handleSubmitTicket = async (e) => {
    e.preventDefault();
    setSubmitError('');
    setSubmitSuccess('');
    setSubmitting(true);

    try {
      if (!subject.trim()) throw new Error('Please enter a ticket subject.');
      if (!message.trim()) throw new Error('Please enter your query details.');

      const res = await fetch('/api/customer/support', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          category,
          shop_id: shopId || undefined,
          order_id: orderId.trim() || undefined,
          subject: subject.trim(),
          message: message.trim()
        })
      });

      const resJson = await res.json();
      if (!res.ok || !resJson.success) {
        throw new Error(resJson.message || 'Failed to submit support request.');
      }

      setSubmitSuccess('Your support ticket has been logged. Our team and the partner shop will review it promptly.');
      setSubject('');
      setMessage('');
      setOrderId('');
      // Refresh tickets
      fetchSupportData();
    } catch (err) {
      setSubmitError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <CustomerLayout>
      <div className="space-y-8 animate-fade-in max-w-5xl mx-auto">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-200 pb-5">
          <div>
            <h1 className="text-2xl font-black text-slate-900 tracking-tight flex items-center gap-2.5">
              <HelpCircle className="w-7 h-7 text-blue-600" />
              Help & Support Center
            </h1>
            <p className="text-sm font-medium text-slate-500 mt-1">
              Direct shop contacts, platform support desk, and quick answers to common questions.
            </p>
          </div>
        </div>

        {error && (
          <div className="p-4 bg-red-50 border border-red-200 rounded-2xl flex items-center gap-3 text-sm font-bold text-red-800">
            <AlertCircle className="w-5 h-5 text-red-600 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Top Grid: Connected Shops & Platform Contacts */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Connected Shops */}
          <div className="lg:col-span-2 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-black text-slate-900 flex items-center gap-2">
                <Store className="w-5 h-5 text-blue-600" />
                Your Connected Print Shops
              </h2>
              <span className="text-xs font-bold text-slate-500">
                {data?.connected_shops?.length || 0} shop{data?.connected_shops?.length === 1 ? '' : 's'}
              </span>
            </div>

            {loading ? (
              <div className="bg-white border-2 border-slate-200 rounded-2xl p-8 text-center">
                <div className="w-6 h-6 border-3 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto mb-2"></div>
                <p className="text-xs font-semibold text-slate-500">Loading shop contacts...</p>
              </div>
            ) : data?.connected_shops?.length === 0 ? (
              <div className="bg-white border-2 border-slate-200 rounded-2xl p-6 text-center">
                <p className="text-xs font-medium text-slate-600">
                  You have not placed an order with any shop yet. When you do, their direct counter phone and desk details will appear here.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {data?.connected_shops?.map((shop) => (
                  <div key={shop.id} className="bg-white border-2 border-slate-200 rounded-2xl p-5 shadow-xs flex flex-col justify-between">
                    <div>
                      <div className="flex items-start justify-between gap-2 mb-2">
                        <h3 className="text-sm font-black text-slate-900">{shop.name}</h3>
                        <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 text-[10px] font-extrabold uppercase">
                          Partner
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 font-medium mb-3">
                        {shop.address || 'Local print counter'}{shop.city ? `, ${shop.city}` : ''}
                      </p>
                    </div>

                    <div className="border-t border-slate-100 pt-3 space-y-2 text-xs">
                      {shop.phone && (
                        <div className="flex items-center gap-2 font-semibold text-slate-700">
                          <Phone className="w-3.5 h-3.5 text-blue-600" />
                          <a href={`tel:${shop.phone}`} className="hover:text-blue-600">{shop.phone}</a>
                        </div>
                      )}
                      {shop.email && (
                        <div className="flex items-center gap-2 font-semibold text-slate-700 truncate">
                          <Mail className="w-3.5 h-3.5 text-blue-600" />
                          <a href={`mailto:${shop.email}`} className="hover:text-blue-600 truncate">{shop.email}</a>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Platform Support Desk */}
          <div className="space-y-4">
            <h2 className="text-base font-black text-slate-900 flex items-center gap-2">
              <Mail className="w-5 h-5 text-blue-600" />
              PrintNest Support Desk
            </h2>

            <div className="bg-white border-2 border-slate-200 rounded-2xl p-5 shadow-xs space-y-4">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                  <Mail className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">Email Helpdesk</h4>
                  <a href={`mailto:${data?.platform_support?.email || 'support@printnest.local'}`} className="text-sm font-bold text-blue-600 hover:underline">
                    {data?.platform_support?.email || 'support@printnest.local'}
                  </a>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                  <Clock className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">Support Hours</h4>
                  <p className="text-xs font-bold text-slate-800">
                    {data?.platform_support?.hours || 'Mon – Sat: 9:00 AM – 8:00 PM IST'}
                  </p>
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100 text-[11px] font-medium text-slate-500 leading-relaxed">
                For order delivery, paper quality, or print status, contacting your specific shop counter directly gets you the fastest turnaround.
              </div>
            </div>
          </div>
        </div>

        {/* Ticket Submission Form & User Tickets */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* New Support Ticket */}
          <div className="bg-white border-2 border-slate-200 rounded-2xl p-6 shadow-xs">
            <div className="border-b border-slate-100 pb-4 mb-5">
              <h2 className="text-base font-black text-slate-900 flex items-center gap-2">
                <MessageSquare className="w-5 h-5 text-blue-600" />
                Send a Support Request
              </h2>
              <p className="text-xs text-slate-500 font-medium mt-0.5">
                Have a query or dispute? Log a support ticket directly with our team.
              </p>
            </div>

            {submitSuccess && (
              <div className="mb-4 p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center gap-2.5 text-xs font-bold text-emerald-800">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{submitSuccess}</span>
              </div>
            )}

            {submitError && (
              <div className="mb-4 p-3.5 bg-red-50 border border-red-200 rounded-xl flex items-center gap-2.5 text-xs font-bold text-red-800">
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                <span>{submitError}</span>
              </div>
            )}

            <form onSubmit={handleSubmitTicket} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-extrabold uppercase tracking-wider text-slate-700 mb-1.5">
                    Category
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    <option value="Order Issue">Order Issue</option>
                    <option value="Payment Query">Payment / Counter Query</option>
                    <option value="Print Quality">Print Quality Issue</option>
                    <option value="Account / Login">Account / Login Problem</option>
                    <option value="Other">Other Inquiry</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-extrabold uppercase tracking-wider text-slate-700 mb-1.5">
                    Related Shop (Optional)
                  </label>
                  <select
                    value={shopId}
                    onChange={(e) => setShopId(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    <option value="">General Platform Inquiry</option>
                    {data?.connected_shops?.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-extrabold uppercase tracking-wider text-slate-700 mb-1.5">
                  Order ID (Optional)
                </label>
                <input
                  type="text"
                  value={orderId}
                  onChange={(e) => setOrderId(e.target.value)}
                  placeholder="e.g. ORD-MWDN8G60-5377"
                  className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div>
                <label className="block text-xs font-extrabold uppercase tracking-wider text-slate-700 mb-1.5">
                  Subject <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Summary of your inquiry"
                  className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div>
                <label className="block text-xs font-extrabold uppercase tracking-wider text-slate-700 mb-1.5">
                  Message Description <span className="text-red-500">*</span>
                </label>
                <textarea
                  required
                  rows={4}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Please describe what happened, your order number, or the shop location..."
                  className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 resize-none"
                />
              </div>

              <div className="pt-2 flex justify-end">
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-xs shadow-sm transition disabled:opacity-50"
                >
                  <Send className="w-4 h-4" />
                  {submitting ? 'Submitting Ticket...' : 'Submit Support Ticket'}
                </button>
              </div>
            </form>
          </div>

          {/* Ticket History */}
          <div className="bg-white border-2 border-slate-200 rounded-2xl p-6 shadow-xs flex flex-col justify-between">
            <div>
              <div className="border-b border-slate-100 pb-4 mb-4">
                <h2 className="text-base font-black text-slate-900 flex items-center gap-2">
                  <FileText className="w-5 h-5 text-blue-600" />
                  Your Submitted Tickets
                </h2>
                <p className="text-xs text-slate-500 font-medium mt-0.5">
                  Track status and updates for your queries.
                </p>
              </div>

              {(!data?.recent_tickets || data.recent_tickets.length === 0) ? (
                <div className="py-12 text-center text-slate-500">
                  <HelpCircle className="w-10 h-10 mx-auto text-slate-300 mb-2" />
                  <p className="text-xs font-bold text-slate-600">No support tickets submitted yet</p>
                  <p className="text-[11px] text-slate-400 mt-1">If you ever encounter an issue with a shop or payment, submit a ticket anytime.</p>
                </div>
              ) : (
                <div className="space-y-3 max-h-[380px] overflow-y-auto pr-1">
                  {data.recent_tickets.map((t) => (
                    <div key={t.id} className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-black text-slate-900 truncate">
                          {t.subject}
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase bg-amber-50 text-amber-700 border border-amber-200">
                          {t.status || 'open'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 font-medium line-clamp-2">
                        {t.message}
                      </p>
                      <div className="flex items-center justify-between text-[10px] text-slate-400 font-mono">
                        <span>Ticket #{t.id.slice(-8)}</span>
                        <span>{new Date(t.created_at).toLocaleDateString('en-IN')}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* FAQs Accordion Section */}
        <div className="bg-white border-2 border-slate-200 rounded-2xl p-6 shadow-xs">
          <div className="border-b border-slate-100 pb-4 mb-4">
            <h2 className="text-base font-black text-slate-900 flex items-center gap-2">
              <HelpCircle className="w-5 h-5 text-blue-600" />
              Frequently Asked Questions (FAQ)
            </h2>
            <p className="text-xs text-slate-500 font-medium mt-0.5">
              Quick answers about orders, counter payments, and printing.
            </p>
          </div>

          <div className="divide-y divide-slate-100">
            {data?.faqs?.map((faq, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div key={idx} className="py-3">
                  <button
                    type="button"
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    className="w-full flex items-center justify-between text-left gap-4 hover:text-blue-600 transition"
                  >
                    <span className="text-xs sm:text-sm font-bold text-slate-800">
                      {faq.question}
                    </span>
                    {isOpen ? (
                      <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                    )}
                  </button>
                  {isOpen && (
                    <div className="mt-2 text-xs text-slate-600 font-medium leading-relaxed animate-fade-in pl-1">
                      {faq.answer}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </CustomerLayout>
  );
}