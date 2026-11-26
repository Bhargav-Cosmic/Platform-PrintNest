import React from 'react';
import { Link } from 'react-router-dom';
import { 
  X, Printer, CheckCircle2, Clock, MapPin, Phone, 
  MessageCircle, Receipt, ArrowRight, ShieldCheck, FileText, Layers
} from 'lucide-react';

export default function CustomerOrderDetailModal({ order, onClose, onViewReceipt }) {
  if (!order) return null;

  const config = order.print_config || {};
  const pricing = order.pricing_breakdown || {};
  const isPaid = order.payment?.status === 'paid';
  const isCashDue = order.payment?.status === 'pay_at_counter';

  const cleanPhone = (order.shop_phone || '').replace(/[^0-9]/g, '');
  const cleanWhatsapp = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;
  const whatsappUrl = cleanWhatsapp
    ? `https://wa.me/${cleanWhatsapp}?text=Hi%2C%20I%20have%20an%20inquiry%20regarding%20Order%20%23${order.order_number || order.id}`
    : null;

  const steps = [
    { key: 'queued', label: 'Order Queued', desc: isCashDue ? 'Cash due at pickup' : 'Payment confirmed' },
    { key: 'printing', label: 'Printing Hardware', desc: 'Desktop print agent spooling' },
    { key: 'ready', label: 'Ready for Collection', desc: 'At shop counter' },
    { key: 'completed', label: 'Handed Over', desc: 'Completed' }
  ];

  const getStepIndex = () => {
    if (order.status === 'completed') return 3;
    if (order.status === 'ready') return 2;
    if (order.status === 'printing') return 1;
    return 0;
  };
  const currentStep = getStepIndex();

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div 
        className="bg-white rounded-3xl max-w-xl w-full border border-slate-200 shadow-2xl overflow-hidden my-6 flex flex-col max-h-[90vh]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="order-details-title"
      >
        {/* Modal Top Bar */}
        <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-sm font-black text-slate-900">
                #{order.order_number || order.id}
              </span>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                order.status === 'completed' || order.status === 'ready'
                  ? 'bg-emerald-100 text-emerald-800'
                  : order.status === 'printing'
                  ? 'bg-blue-100 text-blue-800'
                  : 'bg-amber-100 text-amber-800'
              }`}>
                {order.status === 'queued' ? 'In Queue' : order.status}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Placed on {new Date(order.created_at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
            </p>
          </div>

          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Scrollable Body */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-5 flex-1">
          {/* Shop Card */}
          <div className="p-4 rounded-2xl bg-blue-50/60 border border-blue-100 flex items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-1.5 text-xs font-black text-blue-900">
                <MapPin className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                <span>{order.shop_name}</span>
              </div>
              <p className="text-[11px] text-blue-700 mt-0.5">{order.shop_address || 'Pickup at Shop Desk'}</p>
            </div>

            <div className="flex items-center gap-1.5">
              {order.shop_phone && (
                <a
                  href={`tel:${order.shop_phone}`}
                  className="p-2 rounded-xl bg-white text-blue-700 hover:bg-blue-100 border border-blue-200 transition"
                  title="Call Shop"
                >
                  <Phone className="w-3.5 h-3.5" />
                </a>
              )}
              {whatsappUrl && (
                <a
                  href={whatsappUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="p-2 rounded-xl bg-white text-emerald-700 hover:bg-emerald-50 border border-emerald-200 transition"
                  title="WhatsApp"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                </a>
              )}
            </div>
          </div>

          {/* Stepper Timeline */}
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80">
            <h4 className="text-[11px] font-black uppercase tracking-wider text-slate-400 mb-3">Order Progress</h4>
            <div className="grid grid-cols-4 gap-2 text-center">
              {steps.map((st, idx) => {
                const isPassed = idx <= currentStep;
                return (
                  <div key={st.key} className="space-y-1">
                    <div className={`h-1.5 rounded-full transition ${isPassed ? 'bg-blue-600' : 'bg-slate-200'}`} />
                    <div className={`text-[10px] font-bold ${isPassed ? 'text-slate-900' : 'text-slate-400'}`}>
                      {st.label}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Ordered Documents & Print Specifications */}
          <div className="space-y-3">
            <h4 className="text-[11px] font-black uppercase tracking-wider text-slate-400">Documents &amp; Print Options</h4>
            {(order.files || []).map((file, idx) => (
              <div key={idx} className="p-4 rounded-2xl border border-slate-200 bg-white space-y-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center font-bold text-xs shrink-0">
                    <FileText className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-slate-900 truncate">
                      {file.original_name || 'Document'}
                    </div>
                    <div className="text-[11px] text-slate-400 font-mono">
                      {file.pages || 1} printable page{(file.pages || 1) !== 1 ? 's' : ''}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-100 text-[11px]">
                  <div className="p-2 rounded-lg bg-slate-50">
                    <span className="text-slate-400 block text-[10px]">Color Mode</span>
                    <strong className="text-slate-800">{config.color_mode === 'color' ? '🌈 Color' : '⚫ B&W'}</strong>
                  </div>
                  <div className="p-2 rounded-lg bg-slate-50">
                    <span className="text-slate-400 block text-[10px]">Sides</span>
                    <strong className="text-slate-800">{config.sides === 'double' ? '🔄 Duplex' : '📄 Single'}</strong>
                  </div>
                  <div className="p-2 rounded-lg bg-slate-50">
                    <span className="text-slate-400 block text-[10px]">Paper Size</span>
                    <strong className="text-slate-800 uppercase">{config.paper_size || 'A4'}</strong>
                  </div>
                  <div className="p-2 rounded-lg bg-slate-50">
                    <span className="text-slate-400 block text-[10px]">Copies</span>
                    <strong className="text-slate-800">{config.copies || 1}</strong>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Pricing Breakdown */}
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2 text-xs">
            <h4 className="text-[11px] font-black uppercase tracking-wider text-slate-400 mb-2">Itemized Bill</h4>
            <div className="flex justify-between text-slate-600">
              <span>Print Pages × Copies</span>
              <span className="font-mono">{pricing.pages || 1} pages × {pricing.copies || 1} copies</span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>Convenience Fee</span>
              <span className="font-bold text-emerald-600">FREE (₹0.00)</span>
            </div>
            {pricing.discount_amount > 0 && (
              <div className="flex justify-between text-emerald-700 font-bold">
                <span>Volume Discount</span>
                <span>−₹{pricing.discount_amount}</span>
              </div>
            )}
            <div className="flex justify-between items-baseline pt-2 border-t border-slate-200 text-sm font-black text-slate-900">
              <span>Total Bill Amount</span>
              <span className="text-lg text-blue-600 font-mono">₹{pricing.total_amount || 0}</span>
            </div>
            <div className="flex justify-between items-center pt-1 text-[11px]">
              <span className="text-slate-400">Payment Status:</span>
              <span className={`px-2 py-0.5 rounded-full font-bold uppercase ${
                isPaid ? 'bg-emerald-100 text-emerald-800' : 'bg-orange-100 text-orange-800'
              }`}>
                {isPaid ? 'Paid Online' : isCashDue ? 'Pay Cash at Counter' : 'Payment Pending'}
              </span>
            </div>
          </div>

          <div className="text-center">
            <p className="text-[11px] text-slate-400 flex items-center justify-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
              <span>Zero-Storage Guarantee: Temporary files are auto-shredded upon printing.</span>
            </p>
          </div>
        </div>

        {/* Modal Bottom Actions */}
        <div className="p-4 border-t border-slate-100 bg-white flex flex-wrap items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={() => onViewReceipt(order.id)}
            className="px-4 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold transition flex items-center gap-1.5"
          >
            <Receipt className="w-3.5 h-3.5" />
            <span>Digital Receipt</span>
          </button>

          <Link
            to={`/shop/${order.shop_slug || 'smart-printing'}/track/${order.id}${(() => {
              try {
                const t = sessionStorage.getItem(`printnest_track_${order.id}`) || localStorage.getItem(`printnest_track_${order.id}`) || '';
                return t ? `?token=${encodeURIComponent(t)}` : '';
              } catch { return ''; }
            })()}`}
            className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold shadow-sm transition flex items-center gap-1.5"
          >
            <span>Live Hardware Spooler</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>
    </div>
  );
}
