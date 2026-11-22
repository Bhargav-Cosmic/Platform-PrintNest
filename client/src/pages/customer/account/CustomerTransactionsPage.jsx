import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useCustomerAuth } from '../../../context/CustomerAuthContext';
import CustomerLayout from '../../../components/CustomerLayout';
import CustomerReceiptView from './CustomerReceiptView';
import { 
  CreditCard, Receipt, CheckCircle2, Clock, 
  AlertCircle, RefreshCw, Filter, MapPin
} from 'lucide-react';

export default function CustomerTransactionsPage() {
  const { token } = useCustomerAuth();
  const [transactions, setTransactions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [receiptOrderId, setReceiptOrderId] = useState(null);
  const [refreshing, setRefreshing] = useState(false);

  const fetchTransactions = async (isManual = false) => {
    if (isManual) setRefreshing(true);
    try {
      const url = statusFilter === 'all' 
        ? '/api/customer/transactions' 
        : `/api/customer/transactions?status=${encodeURIComponent(statusFilter)}`;

      const res = await fetch(url, {
        headers: token ? { Authorization: `Bearer ${token}` } : {}
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.message || 'Could not load transactions.');
      }
      setTransactions(json.data || []);
      setError('');
    } catch (err) {
      console.error(err);
      setError(err.message || 'Failed to fetch transactions.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchTransactions();
  }, [token, statusFilter]);

  const paidTotal = transactions
    .filter(t => t.payment_status === 'paid')
    .reduce((sum, t) => sum + (t.amount || 0), 0);

  const pendingTotal = transactions
    .filter(t => t.payment_status === 'pay_at_counter' || t.payment_status === 'pending')
    .reduce((sum, t) => sum + (t.amount || 0), 0);

  return (
    <CustomerLayout>
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-6 rounded-3xl border border-slate-200/90 shadow-xs">
          <div>
            <div className="flex items-center gap-2">
              <span className="brand-badge text-[11px]">Payment Ledgers</span>
              <span className="text-xs text-slate-400 font-mono">({transactions.length} records)</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight mt-1">
              Transactions &amp; Payments
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              Genuine payment records confirmed by shop counters or UPI gateways.
            </p>
          </div>

          <button
            onClick={() => fetchTransactions(true)}
            disabled={refreshing}
            className="self-start sm:self-auto p-2.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 transition"
            title="Refresh Transactions"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-blue-600' : ''}`} />
          </button>
        </div>

        {/* Financial Highlights */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="p-5 rounded-2xl bg-white border border-slate-200/90 shadow-xs flex items-center justify-between">
            <div>
              <span className="text-xs font-bold uppercase text-slate-400">Total Settled (Paid)</span>
              <div className="text-2xl font-black text-emerald-600 font-mono mt-1">₹{paidTotal}</div>
              <p className="text-[11px] text-slate-400 mt-0.5">Verified payment receipts</p>
            </div>
            <div className="w-10 h-10 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <CheckCircle2 className="w-5 h-5" />
            </div>
          </div>

          <div className="p-5 rounded-2xl bg-white border border-slate-200/90 shadow-xs flex items-center justify-between">
            <div>
              <span className="text-xs font-bold uppercase text-slate-400">Counter Cash Due</span>
              <div className="text-2xl font-black text-orange-600 font-mono mt-1">₹{pendingTotal}</div>
              <p className="text-[11px] text-slate-400 mt-0.5">To pay in cash upon document pickup</p>
            </div>
            <div className="w-10 h-10 rounded-2xl bg-orange-50 text-orange-600 flex items-center justify-center">
              <Clock className="w-5 h-5" />
            </div>
          </div>
        </div>

        {/* Filter Pills */}
        <div className="p-3 bg-white rounded-2xl border border-slate-200/90 shadow-xs flex items-center gap-2 overflow-x-auto text-xs">
          <span className="text-[11px] font-black uppercase text-slate-400 tracking-wider flex items-center gap-1 pl-2">
            <Filter className="w-3 h-3" /> Filter By:
          </span>

          {[
            { key: 'all', label: 'All Transactions' },
            { key: 'paid', label: '✓ Paid / Verified' },
            { key: 'pay_at_counter', label: '💵 Cash at Counter' },
            { key: 'pending', label: '⏳ Verification Pending' }
          ].map(f => (
            <button
              key={f.key}
              onClick={() => setStatusFilter(f.key)}
              className={`px-3 py-1.5 rounded-xl font-bold transition whitespace-nowrap text-xs ${
                statusFilter === f.key
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {/* Transactions Table / Cards */}
        {loading ? (
          <div className="p-16 text-center bg-white rounded-3xl border border-slate-200 text-slate-400">
            <div className="w-7 h-7 border-3 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto mb-2"></div>
            <p className="text-xs font-bold">Loading payment ledger…</p>
          </div>
        ) : error ? (
          <div className="p-6 text-center bg-white rounded-3xl border border-red-200 text-red-600 text-xs font-bold">
            {error}
          </div>
        ) : transactions.length === 0 ? (
          <div className="p-16 text-center bg-white rounded-3xl border border-slate-200 text-slate-500">
            <CreditCard className="w-10 h-10 text-slate-300 mx-auto mb-2" />
            <h3 className="text-sm font-bold text-slate-800">No payment transactions found</h3>
            <p className="text-xs text-slate-400 mt-1">
              {statusFilter !== 'all' ? 'Try changing your payment filter.' : 'Completed payments and counter receipts will show here.'}
            </p>
          </div>
        ) : (
          <div className="bg-white rounded-3xl border border-slate-200/90 shadow-xs overflow-hidden">
            <div className="divide-y divide-slate-100">
              {transactions.map(txn => {
                const isPaid = txn.payment_status === 'paid';
                const isCounter = txn.payment_status === 'pay_at_counter';

                return (
                  <div
                    key={txn.transaction_id}
                    className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-50/60 transition"
                  >
                    <div className="flex items-start gap-3.5 min-w-0">
                      <div className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
                        isPaid ? 'bg-emerald-50 text-emerald-600' : 'bg-orange-50 text-orange-600'
                      }`}>
                        <Receipt className="w-5 h-5" />
                      </div>

                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono text-xs font-black text-slate-900">
                            {txn.transaction_id}
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[10px] font-bold flex items-center gap-1">
                            <MapPin className="w-3 h-3 text-slate-400" />
                            {txn.shop_name}
                          </span>
                        </div>

                        <div className="text-xs font-bold text-slate-600 mt-1">
                          Order Ref: <span className="font-mono text-slate-900">#{txn.order_number}</span>
                        </div>

                        <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                          {new Date(txn.date).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })} · Method: {txn.payment_method?.toUpperCase()}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-4 pt-3 sm:pt-0 border-t sm:border-t-0 border-slate-100">
                      <div className="text-left sm:text-right">
                        <div className="text-lg font-black text-slate-900 font-mono">
                          ₹{txn.amount}
                        </div>
                        <span className={`text-[10px] font-bold uppercase block ${
                          isPaid ? 'text-emerald-600' : 'text-orange-600'
                        }`}>
                          {isPaid ? '✓ Verified & Settled' : isCounter ? 'Pay at Counter' : 'Pending Verification'}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => setReceiptOrderId(txn.order_id)}
                        className="px-3.5 py-2 rounded-xl border border-slate-200 hover:bg-white text-slate-700 text-xs font-bold transition flex items-center gap-1.5 shadow-xs"
                      >
                        <Receipt className="w-3.5 h-3.5" />
                        <span>Receipt</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Receipt Modal */}
      {receiptOrderId && (
        <CustomerReceiptView
          orderId={receiptOrderId}
          onClose={() => setReceiptOrderId(null)}
        />
      )}
    </CustomerLayout>
  );
}
