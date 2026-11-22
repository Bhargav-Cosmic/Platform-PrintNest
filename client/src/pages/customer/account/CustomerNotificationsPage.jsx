import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useCustomerAuth } from '../../../context/CustomerAuthContext';
import CustomerLayout from '../../../components/CustomerLayout';
import { 
  Bell, CheckCircle2, Clock, Printer, Receipt, 
  ArrowRight, Check, AlertCircle, RefreshCw, Sparkles
} from 'lucide-react';

export default function CustomerNotificationsPage() {
  const { token } = useCustomerAuth();
  const navigate = useNavigate();
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const fetchNotifications = async (isManual = false) => {
    if (isManual) setRefreshing(true);
    try {
      const res = await fetch('/api/customer/notifications', {
        headers: { Authorization: `Bearer ${token}` }
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.message || 'Could not load notifications.');
      }
      setNotifications(json.data || []);
      setError('');
    } catch (err) {
      console.error(err);
      setError(err.message || 'Failed to load notifications.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    if (token) fetchNotifications();
  }, [token]);

  const handleMarkAsRead = async (id, orderId) => {
    try {
      await fetch(`/api/customer/notifications/${encodeURIComponent(id)}/read`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}` }
      });
      setNotifications(prev => prev.map(n => n.id === id ? { ...n, read: true } : n));
      if (orderId) {
        navigate(`/customer/orders`);
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await fetch('/api/customer/notifications/read-all', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` }
      });
      setNotifications(prev => prev.map(n => ({ ...n, read: true })));
    } catch (err) {
      console.error(err);
    }
  };

  const unreadCount = notifications.filter(n => !n.read).length;

  const getNotifIcon = (type, title = '') => {
    const t = (title + type).toLowerCase();
    if (t.includes('ready')) return <CheckCircle2 className="w-5 h-5 text-emerald-600" />;
    if (t.includes('printing')) return <Printer className="w-5 h-5 text-blue-600 animate-pulse" />;
    if (t.includes('payment')) return <Receipt className="w-5 h-5 text-orange-600" />;
    return <Clock className="w-5 h-5 text-blue-600" />;
  };

  return (
    <CustomerLayout>
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-6 rounded-3xl border border-slate-200/90 shadow-xs">
          <div>
            <div className="flex items-center gap-2">
              <span className="brand-badge text-[11px]">Real-Time Feed</span>
              {unreadCount > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-700 text-[10px] font-black">
                  {unreadCount} unread
                </span>
              )}
            </div>
            <h1 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight mt-1">
              Notification Center
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              Live updates for your documents, print dispatch, and payments.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => fetchNotifications(true)}
              disabled={refreshing}
              className="p-2.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 transition"
              title="Refresh Notifications"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-blue-600' : ''}`} />
            </button>

            {unreadCount > 0 && (
              <button
                onClick={handleMarkAllRead}
                className="px-4 py-2.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-extrabold text-xs transition flex items-center gap-1.5"
              >
                <Check className="w-4 h-4 text-emerald-600" />
                <span>Mark All as Read</span>
              </button>
            )}
          </div>
        </div>

        {/* Notifications List */}
        {loading ? (
          <div className="p-16 text-center bg-white rounded-3xl border border-slate-200 text-slate-400">
            <div className="w-7 h-7 border-3 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto mb-2"></div>
            <p className="text-xs font-bold">Loading notification alerts…</p>
          </div>
        ) : error ? (
          <div className="p-6 text-center bg-white rounded-3xl border border-red-200 text-red-600 text-xs font-bold">
            {error}
          </div>
        ) : notifications.length === 0 ? (
          <div className="p-16 text-center bg-white rounded-3xl border border-slate-200 text-slate-500">
            <Bell className="w-10 h-10 text-slate-300 mx-auto mb-2" />
            <h3 className="text-sm font-bold text-slate-800">No notifications yet</h3>
            <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
              Real-time print updates and counter alerts will appear here when you submit print jobs.
            </p>
          </div>
        ) : (
          <div className="bg-white rounded-3xl border border-slate-200/90 shadow-xs overflow-hidden">
            <div className="divide-y divide-slate-100">
              {notifications.map(n => (
                <div
                  key={n.id}
                  className={`p-5 flex items-start gap-4 transition ${
                    n.read ? 'bg-white hover:bg-slate-50/60' : 'bg-blue-50/40 hover:bg-blue-50/70'
                  }`}
                >
                  <div className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
                    n.read ? 'bg-slate-100' : 'bg-blue-100 shadow-xs'
                  }`}>
                    {getNotifIcon(n.type, n.title)}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <h4 className="text-xs font-bold text-slate-900">
                        {n.title}
                      </h4>
                      {!n.read && (
                        <span className="w-2 h-2 rounded-full bg-blue-600 shrink-0" />
                      )}
                      <span className="text-[10px] text-slate-400 font-mono ml-auto">
                        {new Date(n.created_at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}
                      </span>
                    </div>

                    <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                      {n.message}
                    </p>

                    <div className="flex items-center gap-3 mt-3">
                      {n.order_id && (
                        <Link
                          to={`/customer/orders`}
                          className="text-xs font-extrabold text-blue-600 hover:text-blue-800 flex items-center gap-1"
                        >
                          <span>View Order</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </Link>
                      )}

                      {!n.read && (
                        <button
                          type="button"
                          onClick={() => handleMarkAsRead(n.id)}
                          className="text-xs font-bold text-slate-500 hover:text-slate-800"
                        >
                          Mark as read
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </CustomerLayout>
  );
}
