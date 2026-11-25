import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import ErrorBoundary from './components/ErrorBoundary';
import LandingPage from './pages/LandingPage';
import FaqPage from './pages/FaqPage';
import AuthPage from './pages/AuthPage';
import CustomerHome from './pages/customer/CustomerHome';
import UploadPage from './pages/customer/UploadPage';
import PrintSettingsPage from './pages/customer/PrintSettingsPage';
import BillPage from './pages/customer/BillPage';
import PaymentPage from './pages/customer/PaymentPage';
import PaymentSuccessPage from './pages/customer/PaymentSuccessPage';
import CustomerOrdersPage from './pages/customer/CustomerOrdersPage';
import CustomerReportsPage from './pages/customer/CustomerReportsPage';
import CustomerStationeryPage from './pages/customer/CustomerStationeryPage';
import CustomerQrPage from './pages/customer/CustomerQrPage';
import CustomerServicesPage from './pages/customer/CustomerServicesPage';
import ShopCustomerProfilePage from './pages/customer/CustomerProfilePage';
import OrderTracker from './pages/customer/OrderTracker';
import AdminDashboard from './pages/admin/AdminDashboard';
import SuperAdminLogin from './pages/super/SuperAdminLogin';
import SuperAdmin from './pages/super/SuperAdmin';

// Phase 2B Customer Portal Imports
import { CustomerAuthProvider } from './context/CustomerAuthContext';
import CustomerProtectedRoute from './components/CustomerProtectedRoute';
import CustomerDashboardPage from './pages/customer/account/CustomerDashboardPage';
import CustomerOrdersListPage from './pages/customer/account/CustomerOrdersListPage';
import CustomerTransactionsPage from './pages/customer/account/CustomerTransactionsPage';
import CustomerNotificationsPage from './pages/customer/account/CustomerNotificationsPage';
import CustomerProfilePage from './pages/customer/account/CustomerProfilePage';
import CustomerSupportPage from './pages/customer/account/CustomerSupportPage';
import CustomerReceiptPage from './pages/customer/account/CustomerReceiptPage';
import ToastNotificationContainer from './components/ToastNotificationContainer';

export default function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <CustomerAuthProvider>
          <Routes>
            {/* Landing & Platform Marketing */}
            <Route path="/" element={<LandingPage />} />
            <Route path="/faqs" element={<FaqPage />} />
            
            {/* Merchant & Customer Authentication */}
            <Route path="/login" element={<AuthPage mode="login" />} />
            <Route path="/register" element={<AuthPage mode="register" />} />

            {/* Customer Account & Dashboard Portal (Phase 2B) */}
            <Route path="/customer" element={<Navigate to="/customer/dashboard" replace />} />
            <Route 
              path="/customer/dashboard" 
              element={
                <CustomerProtectedRoute>
                  <CustomerDashboardPage />
                </CustomerProtectedRoute>
              } 
            />
            <Route 
              path="/customer/orders" 
              element={
                <CustomerProtectedRoute>
                  <CustomerOrdersListPage />
                </CustomerProtectedRoute>
              } 
            />
            <Route 
              path="/customer/transactions" 
              element={
                <CustomerProtectedRoute>
                  <CustomerTransactionsPage />
                </CustomerProtectedRoute>
              } 
            />
            <Route 
              path="/customer/notifications" 
              element={
                <CustomerProtectedRoute>
                  <CustomerNotificationsPage />
                </CustomerProtectedRoute>
              } 
            />
            <Route 
              path="/customer/profile" 
              element={
                <CustomerProtectedRoute>
                  <CustomerProfilePage />
                </CustomerProtectedRoute>
              } 
            />
            <Route 
              path="/customer/support" 
              element={
                <CustomerProtectedRoute>
                  <CustomerSupportPage />
                </CustomerProtectedRoute>
              } 
            />
            <Route 
              path="/customer/receipt/:orderId" 
              element={
                <CustomerProtectedRoute>
                  <CustomerReceiptPage />
                </CustomerProtectedRoute>
              } 
            />
            
            {/* Customer Multi-Step Order Flow (PrintNest Multi-Step Flow matching 4s-smart-printing) */}
            <Route path="/shop/:shopSlug" element={<CustomerHome />} />
            <Route path="/shop/:shopSlug/upload" element={<UploadPage />} />
            <Route path="/shop/:shopSlug/settings" element={<PrintSettingsPage />} />
            <Route path="/shop/:shopSlug/bill" element={<BillPage />} />
            <Route path="/shop/:shopSlug/payment" element={<PaymentPage />} />
            <Route path="/shop/:shopSlug/payment-success" element={<PaymentSuccessPage />} />
            <Route path="/shop/:shopSlug/track/:orderId" element={<OrderTracker />} />
            <Route path="/shop/:shopSlug/orders" element={<CustomerOrdersPage />} />
            <Route path="/shop/:shopSlug/reports" element={<CustomerReportsPage />} />
            <Route path="/shop/:shopSlug/payments" element={<CustomerReportsPage />} />
            <Route path="/shop/:shopSlug/products" element={<CustomerStationeryPage />} />
            <Route path="/shop/:shopSlug/qr" element={<CustomerQrPage />} />
            <Route path="/shop/:shopSlug/services" element={<CustomerServicesPage />} />
            <Route path="/shop/:shopSlug/profile" element={<ShopCustomerProfilePage />} />
            <Route path="/order-status" element={<CustomerOrdersPage />} />

            {/* Alias routes for /s/:shopSlug compatibility */}
            <Route path="/s/:shopSlug" element={<CustomerHome />} />
            <Route path="/s/:shopSlug/upload" element={<UploadPage />} />
            <Route path="/s/:shopSlug/settings" element={<PrintSettingsPage />} />
            <Route path="/s/:shopSlug/bill" element={<BillPage />} />
            <Route path="/s/:shopSlug/payment" element={<PaymentPage />} />
            <Route path="/s/:shopSlug/payment-success" element={<PaymentSuccessPage />} />
            <Route path="/s/:shopSlug/track/:orderId" element={<OrderTracker />} />
            <Route path="/s/:shopSlug/orders" element={<CustomerOrdersPage />} />
            <Route path="/s/:shopSlug/reports" element={<CustomerReportsPage />} />
            <Route path="/s/:shopSlug/payments" element={<CustomerReportsPage />} />
            <Route path="/s/:shopSlug/products" element={<CustomerStationeryPage />} />
            <Route path="/s/:shopSlug/qr" element={<CustomerQrPage />} />
            <Route path="/s/:shopSlug/services" element={<CustomerServicesPage />} />
            <Route path="/s/:shopSlug/profile" element={<ShopCustomerProfilePage />} />

            {/* Merchant Admin Dashboard */}
            <Route path="/admin" element={<AdminDashboard />} />

            {/* SuperAdmin Master Console */}
            <Route path="/super-admin/login" element={<SuperAdminLogin />} />
            <Route path="/super-admin" element={<SuperAdmin />} />

            {/* Fallback */}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          <ToastNotificationContainer />
        </CustomerAuthProvider>
      </BrowserRouter>
    </ErrorBoundary>
  );
}