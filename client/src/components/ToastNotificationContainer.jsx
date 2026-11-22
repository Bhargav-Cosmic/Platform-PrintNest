import React, { useState, useEffect } from 'react';
import { createSocket } from '../utils/socket';
import { Bell, CheckCircle, AlertCircle, ShoppingBag, X, ArrowRight } from 'lucide-react';

export default function ToastNotificationContainer() {
  const [toasts, setToasts] = useState([]);

  useEffect(() => {
    // If the merchant is already on /admin, AdminDashboard manages its own real-time socket events
    if (window.location.pathname.startsWith('/admin')) {
      return;
    }

    // Determine token or identity for socket room
    const adminToken = localStorage.getItem('printnest_admin_token') || sessionStorage.getItem('printqr_admin_token') || localStorage.getItem('printqr_admin_token');
    const customerToken = localStorage.getItem('printnest_customer_token');

    let socket;
    try {
      socket = createSocket({
        auth: {
          token: adminToken || customerToken || null,
        },
      });

      const addToast = (type, title, message, link) => {
        const id = `${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
        setToasts((prev) => [
          ...prev.slice(-4), // Keep at most 5 toasts
          { id, type, title, message, link, timestamp: Date.now() },
        ]);

        // Auto remove after 6 seconds
        setTimeout(() => {
          setToasts((prev) => prev.filter((t) => t.id !== id));
        }, 6000);
      };

      socket.on('connect', () => {
        // Connected to notification pipeline
      });

      socket.on('order:new', (payload) => {
        const orderId = payload?.order?.id || payload?.id || 'Order';
        const total = payload?.order?.total || payload?.total || '';
        const name = payload?.order?.customer_name || payload?.customer_name || 'Customer';
        addToast(
          'new_order',
          '🔔 New Order Received',
          `${name} placed an order ${total ? `(₹${total})` : ''}`,
          `/admin`
        );
      });

      socket.on('order:paid', (payload) => {
        const orderId = payload?.order?.id || payload?.id || 'Order';
        const total = payload?.order?.total || payload?.total || '';
        addToast(
          'paid',
          '💰 Payment Received',
          `Order #${orderId.slice(-6)} is marked paid ${total ? `(₹${total})` : ''}`,
          `/admin`
        );
      });

      socket.on('order:ready', (payload) => {
        const orderId = payload?.order?.id || payload?.id || 'Order';
        addToast(
          'ready',
          '✅ Order Ready',
          `Order #${orderId.slice(-6)} is ready for pickup!`,
          null
        );
      });

      socket.on('order:status', (payload) => {
        const orderId = payload?.order?.id || payload?.id || 'Order';
        const status = payload?.status || payload?.order?.status || 'updated';
        addToast(
          'status',
          '📦 Order Status Update',
          `Order #${orderId.slice(-6)} is now ${status}`,
          null
        );
      });
    } catch (_) {}

    return () => {
      if (socket) {
        socket.off();
        socket.disconnect();
      }
    };
  }, []);

  const removeToast = (id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none p-2">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className="pointer-events-auto bg-white/95 backdrop-blur-md border border-slate-200/90 rounded-2xl p-3.5 shadow-xl flex items-start gap-3 transition-all transform animate-in slide-in-from-bottom-5 duration-200"
        >
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
              toast.type === 'new_order'
                ? 'bg-blue-100 text-blue-700'
                : toast.type === 'paid'
                ? 'bg-emerald-100 text-emerald-700'
                : toast.type === 'ready'
                ? 'bg-purple-100 text-purple-700'
                : 'bg-amber-100 text-amber-700'
            }`}
          >
            {toast.type === 'new_order' && <ShoppingBag className="w-4 h-4" />}
            {toast.type === 'paid' && <CheckCircle className="w-4 h-4" />}
            {toast.type === 'ready' && <CheckCircle className="w-4 h-4" />}
            {toast.type === 'status' && <Bell className="w-4 h-4" />}
          </div>

          <div className="flex-1 min-w-0">
            <h5 className="text-xs font-black text-slate-900 leading-tight">{toast.title}</h5>
            <p className="text-[11px] text-slate-600 mt-0.5 leading-snug">{toast.message}</p>
            {toast.link && (
              <a
                href={toast.link}
                className="inline-flex items-center gap-1 text-[10.5px] font-bold text-blue-600 hover:text-blue-700 mt-1.5"
              >
                <span>View Details</span>
                <ArrowRight className="w-3 h-3" />
              </a>
            )}
          </div>

          <button
            type="button"
            onClick={() => removeToast(toast.id)}
            className="w-6 h-6 flex items-center justify-center text-slate-400 hover:text-slate-600 rounded-lg shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
