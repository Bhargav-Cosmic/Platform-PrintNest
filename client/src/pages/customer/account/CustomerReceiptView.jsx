import React, { useState, useEffect } from 'react';
import { X, Printer, Download, CheckCircle2, AlertCircle } from 'lucide-react';
import { useCustomerAuth } from '../../../context/CustomerAuthContext';

export default function CustomerReceiptView({ orderId, onClose }) {
  const { token } = useCustomerAuth();
  const [receipt, setReceipt] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    fetch(`/api/customer/receipt/${encodeURIComponent(orderId)}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {}
    })
      .then(res => res.json())
      .then(json => {
        if (!active) return;
        if (json.success && json.data) {
          setReceipt(json.data);
        } else {
          throw new Error(json.message || 'Could not load receipt.');
        }
      })
      .catch(err => {
        if (active) setError(err.message || 'Failed to load receipt.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => { active = false; };
  }, [orderId, token]);

  const handlePrint = () => {
    window.print();
  };

  if (!orderId) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div 
        className="bg-white rounded-3xl max-w-xl w-full border border-slate-200 shadow-2xl overflow-hidden my-6 flex flex-col max-h-[95vh]"
        role="dialog"
        aria-modal="true"
      >
        {/* Modal Header */}
        <div className="p-4 border-b border-slate-100 flex items-center justify-between bg-slate-50 print:hidden">
          <div className="flex items-center gap-2">
            <span className="text-xs font-black uppercase tracking-wider text-slate-700">Digital Receipt / Invoice</span>
            <span className="font-mono text-xs text-slate-400">#{orderId}</span>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handlePrint}
              disabled={loading || !receipt}
              className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition flex items-center gap-1.5 shadow-xs disabled:opacity-50"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print / Save PDF</span>
            </button>
            <button
              onClick={onClose}
              className="w-8 h-8 rounded-full bg-slate-200 hover:bg-slate-300 text-slate-600 flex items-center justify-center transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Printable Receipt Body */}
        <div className="p-6 sm:p-8 overflow-y-auto flex-1 font-sans text-slate-800" id="print-area">
          {loading ? (
            <div className="p-12 text-center text-slate-400">
              <div className="w-7 h-7 border-3 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto mb-2"></div>
              <p className="text-xs font-bold">Generating Tax Invoice Receipt…</p>
            </div>
          ) : error ? (
            <div className="p-6 text-center text-red-600">
              <AlertCircle className="w-8 h-8 mx-auto mb-2 text-red-500" />
              <p className="text-xs font-bold">{error}</p>
            </div>
          ) : receipt ? (
            <div className="space-y-6">
              {/* Receipt Header */}
              <div className="flex items-start justify-between pb-6 border-b border-slate-200">
                <div>
                  <div className="text-xl font-black text-slate-900 tracking-tight flex items-center gap-1.5">
                    <span>Print</span><span className="text-blue-600">Nest</span>
                  </div>
                  <p className="text-[11px] text-slate-400 uppercase font-bold tracking-wider mt-0.5">
                    Multi-Shop Automated Printing Platform
                  </p>
                </div>

                <div className="text-right">
                  <div className="text-sm font-black text-slate-900 font-mono">
                    {receipt.receipt_id}
                  </div>
                  <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                    {new Date(receipt.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                  </div>
                </div>
              </div>

              {/* Shop & Customer Metadata */}
              <div className="grid grid-cols-2 gap-4 text-xs">
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-100">
                  <span className="text-[10px] font-black uppercase text-slate-400 tracking-wider block mb-1">
                    Fulfillment Shop
                  </span>
                  <strong className="text-slate-900 text-xs block">{receipt.shop?.name}</strong>
                  <p className="text-[11px] text-slate-500 mt-0.5">{receipt.shop?.address}, {receipt.shop?.city}</p>
                  <p className="text-[11px] text-slate-500 font-mono mt-0.5">Phone: {receipt.shop?.phone}</p>
                </div>

                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-100">
                  <span className="text-[10px] font-black uppercase text-slate-400 tracking-wider block mb-1">
                    Customer Details
                  </span>
                  <strong className="text-slate-900 text-xs block">{receipt.customer?.name || 'Walk-in Customer'}</strong>
                  {receipt.customer?.phone && (
                    <p className="text-[11px] text-slate-500 font-mono mt-0.5">Mobile: {receipt.customer.phone}</p>
                  )}
                  <p className="text-[11px] text-slate-500 font-mono mt-0.5">Order Ref: #{receipt.order_number || receipt.order_id}</p>
                </div>
              </div>

              {/* Documents & Printing Line Items */}
              <div>
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-400 font-black text-[10px] uppercase">
                      <th className="py-2">Item / Document</th>
                      <th className="py-2 text-center">Pages</th>
                      <th className="py-2 text-center">Specs</th>
                      <th className="py-2 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(receipt.documents || []).map((doc, idx) => (
                      <tr key={idx} className="text-xs">
                        <td className="py-3">
                          <strong className="text-slate-900 block truncate max-w-[200px]">{doc.original_name}</strong>
                          <span className="text-[10px] text-slate-400 font-mono">Laser Printed Document</span>
                        </td>
                        <td className="py-3 text-center font-mono">
                          {doc.pages}p × {receipt.print_config?.copies || 1}c
                        </td>
                        <td className="py-3 text-center text-[11px] text-slate-600">
                          {receipt.print_config?.color_mode?.toUpperCase()} · {receipt.print_config?.sides} · {receipt.print_config?.paper_size}
                        </td>
                        <td className="py-3 text-right font-mono font-bold text-slate-900">
                          ₹{receipt.pricing?.subtotal || 0}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Totals Breakdown */}
              <div className="pt-3 border-t border-slate-200 space-y-1.5 text-xs text-slate-600">
                <div className="flex justify-between">
                  <span>Gross Subtotal</span>
                  <span className="font-mono">₹{receipt.pricing?.subtotal || 0}</span>
                </div>
                <div className="flex justify-between">
                  <span>Platform Convenience Fee</span>
                  <span className="font-bold text-emerald-600">FREE (₹0.00)</span>
                </div>
                {receipt.pricing?.discount > 0 && (
                  <div className="flex justify-between text-emerald-700 font-bold">
                    <span>Discount Applied</span>
                    <span>−₹{receipt.pricing.discount}</span>
                  </div>
                )}
                <div className="flex justify-between items-baseline pt-2 border-t border-slate-200 text-base font-black text-slate-900">
                  <span>Total Amount Paid / Due</span>
                  <span className="text-xl text-blue-600 font-mono">₹{receipt.pricing?.total || 0}</span>
                </div>
              </div>

              {/* Payment Status Pill in Receipt */}
              <div className={`p-4 rounded-2xl border text-xs flex items-center justify-between ${
                receipt.payment?.status === 'paid'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-orange-50 border-orange-200 text-orange-900'
              }`}>
                <div>
                  <span className="font-extrabold uppercase text-[10px] tracking-wider block">
                    Payment Status
                  </span>
                  <strong className="text-sm">
                    {receipt.payment?.status === 'paid' ? '✓ Verified & Settled' : '💵 Pay Cash at Counter Desk'}
                  </strong>
                  <p className="text-[11px] mt-0.5 opacity-90">
                    Method: {receipt.payment?.method?.toUpperCase() || 'CASH'}
                    {receipt.payment?.verified_at ? ` · Verified on ${new Date(receipt.payment.verified_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}
                  </p>
                </div>
                <div className="font-mono text-xl font-black">
                  ₹{receipt.pricing?.total || 0}
                </div>
              </div>

              {/* Footer Note */}
              <div className="pt-4 border-t border-slate-100 text-center text-[10px] text-slate-400 space-y-1">
                <p>This is a computer-generated tax invoice receipt for PrintNest orders.</p>
                <p>For questions regarding printouts, please contact {receipt.shop?.name} at {receipt.shop?.phone}.</p>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
