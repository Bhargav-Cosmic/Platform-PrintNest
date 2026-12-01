import React, { useState, useEffect, useCallback } from 'react';
import {
  FileText, Download, RefreshCw, CheckCircle2, Clock, AlertCircle,
  Search, X, User, Phone, Mail, ShieldCheck, XCircle
} from 'lucide-react';

const STATUS_META = {
  received: { label: 'Received', badge: 'bg-sky-50 text-sky-700 border-sky-200' },
  under_review: { label: 'Under Review', badge: 'bg-amber-50 text-amber-700 border-amber-200' },
  processing: { label: 'Processing', badge: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  ready: { label: 'Ready', badge: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  completed: { label: 'Completed', badge: 'bg-emerald-100 text-emerald-900 border-emerald-300' },
  rejected: { label: 'Rejected', badge: 'bg-rose-50 text-rose-700 border-rose-200' },
  cancelled: { label: 'Cancelled', badge: 'bg-slate-100 text-slate-600 border-slate-300' }
};

const NEXT_FLOW_OPTIONS = ['received', 'under_review', 'processing', 'ready', 'completed', 'rejected', 'cancelled'];

export default function ShopServiceRequestsManager({ shopId, authHeaders, socket }) {
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selected, setSelected] = useState(null);

  // Editor state for opened request
  const [editStatus, setEditStatus] = useState('received');
  const [editPaymentStatus, setEditPaymentStatus] = useState('pay_at_counter');
  const [internalNotes, setInternalNotes] = useState('');
  const [customerUpdate, setCustomerUpdate] = useState('');
  const [rejectionReason, setRejectionReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [actionMsg, setActionMsg] = useState('');
  const [downloadingDocId, setDownloadingDocId] = useState('');

  const loadRequests = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/admin/service-requests?shop_id=${encodeURIComponent(shopId || 'shop_smart_print')}`, {
        headers: authHeaders
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message || 'Could not load service requests.');
      setRequests(Array.isArray(json.data) ? json.data : []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [shopId]);

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  useEffect(() => {
    if (!socket) return;
    const onCreated = (reqItem) => {
      if (reqItem?.shop_id && shopId && reqItem.shop_id !== shopId) return;
      setRequests((prev) => [reqItem, ...prev.filter((r) => r.id !== reqItem.id)]);
    };
    const onUpdated = (reqItem) => {
      if (reqItem?.shop_id && shopId && reqItem.shop_id !== shopId) return;
      setRequests((prev) => prev.map((r) => (r.id === reqItem.id ? reqItem : r)));
      setSelected((prev) => (prev?.id === reqItem.id ? reqItem : prev));
    };
    socket.on('SERVICE_REQUEST_CREATED', onCreated);
    socket.on('SERVICE_REQUEST_UPDATED', onUpdated);
    return () => {
      socket.off('SERVICE_REQUEST_CREATED', onCreated);
      socket.off('SERVICE_REQUEST_UPDATED', onUpdated);
    };
  }, [socket, shopId]);

  const openDetails = (item) => {
    setSelected(item);
    setEditStatus(item.status || 'received');
    setEditPaymentStatus(item.payment_status || 'pay_at_counter');
    setInternalNotes(item.internal_notes || '');
    setCustomerUpdate(item.customer_update || '');
    setRejectionReason(item.rejection_reason || '');
    setActionMsg('');
    setError('');
  };

  const handleSaveUpdate = async (e) => {
    e.preventDefault();
    if (!selected) return;
    if (['rejected', 'cancelled'].includes(editStatus) && rejectionReason.trim().length < 3) {
      setError('Please provide a clear reason when rejecting or cancelling a request.');
      return;
    }
    setSaving(true);
    setError('');
    setActionMsg('');
    try {
      const res = await fetch(`/api/admin/service-requests/${selected.id}?shop_id=${encodeURIComponent(shopId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...(authHeaders || {}) },
        body: JSON.stringify({
          status: editStatus,
          payment_status: editPaymentStatus,
          internal_notes: internalNotes,
          customer_update: customerUpdate,
          rejection_reason: ['rejected', 'cancelled'].includes(editStatus) ? rejectionReason : ''
        })
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message || 'Could not update service request.');
      setRequests((prev) => prev.map((r) => (r.id === json.data.id ? json.data : r)));
      setSelected(json.data);
      setActionMsg('Status & customer notification updated.');
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleSecureDownload = async (reqItem, doc) => {
    setDownloadingDocId(doc.id);
    setError('');
    try {
      const res = await fetch(
        `/api/admin/service-requests/${reqItem.id}/documents/${doc.id}?shop_id=${encodeURIComponent(shopId)}`,
        { headers: authHeaders }
      );
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.message || `Download failed (${res.status}).`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = doc.original_name || `${doc.id}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (err) {
      setError(err.message);
    } finally {
      setDownloadingDocId('');
    }
  };

  const filtered = requests.filter((r) => {
    if (statusFilter !== 'all' && r.status !== statusFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        r.request_number?.toLowerCase().includes(q) ||
        r.customer_name?.toLowerCase().includes(q) ||
        r.customer_phone?.toLowerCase().includes(q) ||
        r.service_name?.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const openCount = requests.filter((r) => ['received', 'under_review', 'processing'].includes(r.status)).length;
  const readyCount = requests.filter((r) => r.status === 'ready').length;

  return (
    <div className="space-y-5">
      {/* Stats Row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-xs">
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Total Requests</span>
          <div className="text-2xl font-black text-slate-900 mt-0.5">{requests.length}</div>
          <span className="text-[10px] text-slate-500">shop-scoped service requests</span>
        </div>
        <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-xs">
          <span className="text-[10px] font-bold text-amber-600 uppercase tracking-wider block">In Progress / New</span>
          <div className="text-2xl font-black text-amber-700 mt-0.5">{openCount}</div>
          <span className="text-[10px] text-slate-500">need review or filing</span>
        </div>
        <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-xs">
          <span className="text-[10px] font-bold text-emerald-600 uppercase tracking-wider block">Ready for Pickup</span>
          <div className="text-2xl font-black text-emerald-700 mt-0.5">{readyCount}</div>
          <span className="text-[10px] text-slate-500">awaiting customer collection</span>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
          <div className="relative flex-1 min-w-[180px] max-w-xs">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search SR-ID, name, phone, service..."
              className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:outline-none focus:border-blue-500"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700"
          >
            <option value="all">All Statuses</option>
            {NEXT_FLOW_OPTIONS.map((st) => (
              <option key={st} value={st}>{STATUS_META[st]?.label || st}</option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={() => void loadRequests()}
          className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 inline-flex items-center gap-1.5"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {error && (
        <div role="alert" className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* List & Detail Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className={`${selected ? 'lg:col-span-6' : 'lg:col-span-12'} rounded-2xl bg-white border border-slate-200 shadow-xs overflow-hidden`}>
          {loading ? (
            <div className="p-10 text-center text-xs text-slate-400">Loading service requests...</div>
          ) : filtered.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <FileText className="w-9 h-9 text-slate-300 mx-auto" />
              <p className="text-sm font-bold text-slate-700">No service requests found</p>
              <p className="text-xs text-slate-400">Customer requests submitted from your Services page will appear here.</p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {filtered.map((item) => {
                const meta = STATUS_META[item.status] || STATUS_META.received;
                const isSelected = selected?.id === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => openDetails(item)}
                    className={`w-full text-left p-4 hover:bg-slate-50 transition flex items-start justify-between gap-3 ${
                      isSelected ? 'bg-blue-50/70 ring-1 ring-inset ring-blue-200' : ''
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-black text-slate-900">{item.request_number}</span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${meta.badge}`}>
                          {meta.label}
                        </span>
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                          {item.service_category}
                        </span>
                      </div>
                      <div className="text-sm font-bold text-slate-900 truncate">{item.service_name}</div>
                      <div className="text-xs text-slate-500">
                        {item.customer_name} · {item.customer_phone} · {item.documents?.length || 0} file(s)
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="text-sm font-black font-mono text-blue-700">₹{Number(item.price || 0)}</div>
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        {new Date(item.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                      </div>
                      <div className={`text-[10px] font-bold mt-0.5 ${item.payment_status === 'paid' ? 'text-emerald-600' : 'text-amber-600'}`}>
                        {item.payment_status === 'paid' ? 'Paid' : 'Counter Pay'}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {selected && (
          <div className="lg:col-span-6 rounded-2xl bg-white border border-slate-200 shadow-sm p-5 space-y-4">
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-black px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-200">
                    {selected.request_number}
                  </span>
                  <span className="text-xs text-slate-400">{new Date(selected.created_at).toLocaleString('en-IN')}</span>
                </div>
                <h4 className="text-base font-black text-slate-900 mt-1">{selected.service_name}</h4>
                <p className="text-xs text-slate-500">
                  {selected.service_category} · ₹{Number(selected.price || 0)} {selected.turnaround ? `· ${selected.turnaround}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Customer Contact */}
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              <div className="flex items-center gap-1.5 font-bold text-slate-800">
                <User className="w-3.5 h-3.5 text-blue-600" />
                <span>{selected.customer_name}</span>
              </div>
              <div className="flex items-center gap-1.5 font-mono text-slate-700">
                <Phone className="w-3.5 h-3.5 text-blue-600" />
                <span>{selected.customer_phone}</span>
              </div>
              {selected.customer_email && (
                <div className="flex items-center gap-1.5 text-slate-600 sm:col-span-2">
                  <Mail className="w-3.5 h-3.5 text-blue-600" />
                  <span>{selected.customer_email}</span>
                </div>
              )}
            </div>

            {/* Submitted Form Fields */}
            <div className="space-y-1.5">
              <h5 className="text-[11px] font-black uppercase tracking-wider text-slate-500">Submitted Details</h5>
              <div className="p-3 rounded-xl border border-slate-200 bg-white space-y-1.5 text-xs">
                {Object.entries(selected.form_data || {}).length === 0 ? (
                  <p className="text-slate-400">No form fields submitted.</p>
                ) : (
                  Object.entries(selected.form_data || {}).map(([k, v]) => (
                    <div key={k} className="flex items-start justify-between gap-3 py-1 border-b border-slate-100 last:border-b-0">
                      <span className="text-slate-500 capitalize">{k.replace(/_/g, ' ')}</span>
                      <span className="font-bold text-slate-900 text-right break-all">{String(v)}</span>
                    </div>
                  ))
                )}
                {selected.customer_note && (
                  <div className="pt-1.5 border-t border-slate-100">
                    <span className="text-slate-500 block">Customer Note:</span>
                    <p className="font-medium text-slate-800 mt-0.5">{selected.customer_note}</p>
                  </div>
                )}
              </div>
            </div>

            {/* Uploaded Documents */}
            <div className="space-y-1.5">
              <h5 className="text-[11px] font-black uppercase tracking-wider text-slate-500">
                Uploaded Documents ({selected.documents?.length || 0})
              </h5>
              {(!selected.documents || selected.documents.length === 0) ? (
                <p className="text-xs text-slate-400 p-3 rounded-xl bg-slate-50 border border-slate-200">No files attached.</p>
              ) : (
                <div className="space-y-2">
                  {selected.documents.map((doc) => (
                    <div key={doc.id} className="flex items-center justify-between gap-3 p-2.5 rounded-xl border border-slate-200 bg-slate-50/70">
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-800 truncate">{doc.original_name}</div>
                        <div className="text-[10px] text-slate-400 font-mono">
                          {Math.max(1, Math.round((doc.size_bytes || 0) / 1024))} KB · {doc.mime_type}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={downloadingDocId === doc.id}
                        onClick={() => void handleSecureDownload(selected, doc)}
                        className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold inline-flex items-center gap-1.5 shrink-0 disabled:opacity-50"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>{downloadingDocId === doc.id ? 'Downloading…' : 'Download'}</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Status & Notes Form */}
            <form onSubmit={handleSaveUpdate} className="space-y-3 pt-2 border-t border-slate-100">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-[11px] font-bold text-slate-600 block mb-1">Request Status</span>
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 bg-white"
                  >
                    {NEXT_FLOW_OPTIONS.map((st) => (
                      <option key={st} value={st}>{STATUS_META[st]?.label || st}</option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <span className="text-[11px] font-bold text-slate-600 block mb-1">Payment Status</span>
                  <select
                    value={editPaymentStatus}
                    onChange={(e) => setEditPaymentStatus(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 bg-white"
                  >
                    <option value="pay_at_counter">Counter Pay Due</option>
                    <option value="paid">Paid / Collected</option>
                    <option value="pending">Pending</option>
                    <option value="refunded">Refunded</option>
                  </select>
                </label>
              </div>

              {['rejected', 'cancelled'].includes(editStatus) && (
                <label className="block">
                  <span className="text-[11px] font-bold text-rose-700 block mb-1">Rejection / Cancellation Reason *</span>
                  <input
                    type="text"
                    required
                    value={rejectionReason}
                    onChange={(e) => setRejectionReason(e.target.value)}
                    placeholder="Explain missing document or reason to customer..."
                    className="w-full px-3 py-2 rounded-xl border border-rose-300 bg-rose-50/40 text-xs text-slate-900"
                  />
                </label>
              )}

              <label className="block">
                <span className="text-[11px] font-bold text-slate-600 block mb-1">Customer-Facing Update (sent in notification)</span>
                <textarea
                  rows={2}
                  value={customerUpdate}
                  onChange={(e) => setCustomerUpdate(e.target.value)}
                  placeholder="e.g. Form verified! Ready for pickup after 5 PM."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs text-slate-900"
                />
              </label>

              <label className="block">
                <span className="text-[11px] font-bold text-slate-600 block mb-1">Internal Staff Notes (private to shop)</span>
                <textarea
                  rows={2}
                  value={internalNotes}
                  onChange={(e) => setInternalNotes(e.target.value)}
                  placeholder="Internal acknowledgment number, counter shelf, staff notes..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-800"
                />
              </label>

              {actionMsg && (
                <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-700 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{actionMsg}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={saving}
                className="w-full py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold transition disabled:opacity-50"
              >
                {saving ? 'Updating & Notifying Customer…' : 'Save Update & Notify Customer'}
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
