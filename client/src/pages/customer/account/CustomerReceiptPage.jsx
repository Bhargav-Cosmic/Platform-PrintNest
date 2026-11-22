import React from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import CustomerReceiptView from './CustomerReceiptView';

export default function CustomerReceiptPage() {
  const { orderId } = useParams();
  const navigate = useNavigate();

  return (
    <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
      <CustomerReceiptView
        orderId={orderId}
        onClose={() => navigate('/customer/orders')}
      />
    </div>
  );
}