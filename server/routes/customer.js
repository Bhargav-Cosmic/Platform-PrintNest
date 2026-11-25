import express from 'express';
import { promisify } from 'util';
import { scrypt as scryptCallback, timingSafeEqual } from 'crypto';
import { store, customerOrder } from '../data/store.js';
import { verifyCustomerSession, optionalCustomerSession, hashPassword, isEmailUsedAnywhere, isPasswordUsedAnywhere } from './auth.js';
import { validateEmail, validateStrongPassword } from '../services/validation.js';

const router = express.Router();
const scrypt = promisify(scryptCallback);

export function getCustomerFinancialSummary(orders) {
  const paidOrders = orders.filter(order => order.payment?.status === 'paid');
  const counterOrders = orders.filter(order => order.payment?.status === 'pay_at_counter');
  const totalSpent = paidOrders.reduce((sum, order) => sum + (order.pricing_breakdown?.total_amount || 0), 0);
  const counterDue = counterOrders.reduce((sum, order) => sum + (order.pricing_breakdown?.total_amount || 0), 0);
  const totalPages = paidOrders.reduce(
    (sum, order) => sum + (order.pricing_breakdown?.pages || 1) * (order.print_config?.copies || 1),
    0
  );

  return {
    total_spent: Math.round(totalSpent),
    counter_due: Math.round(counterDue),
    total_pages: totalPages,
    total_orders: orders.length,
    paid_orders_count: paidOrders.length,
    counter_due_count: counterOrders.length
  };
}

function attachShopMetadata(order) {
  const safe = customerOrder(order);
  const shop = store.getShopById(order.shop_id);
  return {
    ...safe,
    shop_id: order.shop_id,
    shop_name: shop ? shop.name : 'Smart Printing & Xerox',
    shop_slug: shop ? shop.slug : 'smart-printing',
    shop_phone: shop ? shop.phone : '+91 98765 43210',
    shop_address: shop ? shop.address : 'Main Counter Desk, Bengaluru',
    shop_city: shop ? shop.city : 'Bengaluru',
    shop_logo: shop ? (shop.logo || shop.logo_url || '') : ''
  };
}

/**
 * GET /api/customer/me
 * Profile Information (Protected)
 */
router.get('/me', verifyCustomerSession, (req, res) => {
  const { id, name, phone, email, created_at } = req.customer;
  return res.json({
    success: true,
    data: { id, name, phone, email, created_at }
  });
});

/**
 * PUT /api/customer/profile
 * Update Profile Details (Protected)
 */
router.put('/profile', verifyCustomerSession, async (req, res) => {
  const name = String(req.body.name || req.body.fullName || '').trim();
  const phone = String(req.body.phone || req.body.mobile || '').trim();

  if (name.length < 2) {
    return res.status(400).json({ success: false, message: 'Name must be at least 2 characters long.' });
  }

  const cleanPhone = phone.replace(/[^0-9]/g, '');
  if (phone && cleanPhone.length < 10) {
    return res.status(400).json({ success: false, message: 'Please enter a valid 10-digit mobile number.' });
  }

  let email = req.customer.email || '';
  if (req.body.email !== undefined && String(req.body.email).trim()) {
    const emailCheck = validateEmail(req.body.email);
    if (!emailCheck.valid) {
      return res.status(400).json({ success: false, message: emailCheck.message });
    }
    email = emailCheck.email;
  }

  // Duplicate checks against other customers and merchants
  if (cleanPhone) {
    const existingPhone = store.customers.find(c => c.id !== req.customer.id && c.phone && c.phone.replace(/[^0-9]/g, '') === cleanPhone);
    if (existingPhone) {
      return res.status(409).json({ success: false, message: 'Another account already uses this mobile number.' });
    }
  }

  if (email && await isEmailUsedAnywhere(email, req.customer.id)) {
    return res.status(409).json({ success: false, message: 'Another account already uses this email address.' });
  }

  const updates = { name };
  if (cleanPhone) updates.phone = cleanPhone;
  if (email) updates.email = email;

  const updated = store.updateCustomer(req.customer.id, updates);
  if (!updated) {
    return res.status(500).json({ success: false, message: 'Could not update profile.' });
  }

  return res.json({
    success: true,
    message: 'Profile updated successfully.',
    data: {
      id: updated.id,
      name: updated.name,
      phone: updated.phone,
      email: updated.email,
      created_at: updated.created_at
    }
  });
});

/**
 * PUT /api/customer/password
 * Change Password (Protected)
 */
router.put('/password', verifyCustomerSession, async (req, res) => {
  const currentPassword = String(req.body.currentPassword || req.body.oldPassword || '');
  const newPassword = String(req.body.newPassword || '');
  const confirmPassword = String(req.body.confirmPassword || '');

  if (!currentPassword) {
    return res.status(400).json({ success: false, message: 'Please enter your current password.' });
  }

  const pwdCheck = validateStrongPassword(newPassword, { email: req.customer.email, phone: req.customer.phone });
  if (!pwdCheck.valid) {
    return res.status(400).json({ success: false, message: pwdCheck.message });
  }

  if (newPassword !== confirmPassword) {
    return res.status(400).json({ success: false, message: 'New passwords do not match.' });
  }

  if (newPassword === currentPassword || await isPasswordUsedAnywhere(newPassword, req.customer.id)) {
    return res.status(409).json({ success: false, message: 'New password must be unique and not match your current or any existing account password.' });
  }

  // Verify current password
  if (!req.customer.salt || !req.customer.hash) {
    return res.status(400).json({ success: false, message: 'No current password set on this account.' });
  }

  const supplied = await scrypt(currentPassword, req.customer.salt, 64);
  const expected = Buffer.from(req.customer.hash, 'hex');
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) {
    return res.status(401).json({ success: false, message: 'Current password is incorrect.' });
  }

  // Hash new password
  const credentials = await hashPassword(newPassword);
  store.updateCustomer(req.customer.id, credentials);

  return res.json({
    success: true,
    message: 'Password changed successfully.'
  });
});

/**
 * GET /api/customer/dashboard
 * Customer Dashboard Overview & Real Metrics (Protected)
 */
router.get('/dashboard', verifyCustomerSession, (req, res) => {
  const customer = req.customer;
  // Strictly query orders owned by this customer's authenticated identity
  const orders = store.getOrdersByCustomerId(customer.id);

  const completedOrders = orders.filter(o => o.status === 'completed');
  const activeOrders = orders.filter(o => o.status === 'queued' || o.status === 'printing' || o.status === 'ready');
  const paidOrders = orders.filter(o => o.payment?.status === 'paid');
  const counterDueOrders = orders.filter(o => o.payment?.status === 'pay_at_counter' || o.payment?.status === 'pending');

  const totalSpent = paidOrders.reduce((sum, o) => sum + (o.pricing_breakdown?.total_amount || 0), 0);
  const pendingAmount = counterDueOrders.reduce((sum, o) => sum + (o.pricing_breakdown?.total_amount || 0), 0);

  const notifications = store.getNotificationsByCustomerId(customer.id);
  const unreadCount = notifications.filter(n => !n.read).length;

  const recentOrders = orders.slice(0, 5).map(attachShopMetadata);

  const recentTransactions = orders
    .slice(0, 5)
    .map(o => {
      const shop = store.getShopById(o.shop_id);
      return {
        transaction_id: o.payment?.transaction_id || `TXN-${o.id}`,
        order_id: o.id,
        order_number: o.order_number || o.id,
        shop_name: shop ? shop.name : 'Smart Printing & Xerox',
        shop_slug: shop ? shop.slug : 'smart-printing',
        date: o.created_at,
        amount: o.pricing_breakdown?.total_amount || 0,
        payment_method: o.payment?.method || 'cash',
        payment_status: o.payment?.status || 'pending',
        verified_at: o.payment?.verified_at || null
      };
    });

  return res.json({
    success: true,
    data: {
      customer: {
        id: customer.id,
        name: customer.name,
        phone: customer.phone,
        email: customer.email,
        created_at: customer.created_at
      },
      metrics: {
        total_orders: orders.length,
        active_orders: activeOrders.length,
        completed_orders: completedOrders.length,
        pending_payments_count: counterDueOrders.length,
        pending_payments_amount: pendingAmount,
        total_spent: Math.round(totalSpent)
      },
      unread_notifications_count: unreadCount,
      recent_orders: recentOrders,
      recent_transactions: recentTransactions
    }
  });
});

/**
 * GET /api/customer/orders
 * Customer Orders List with Search & Filtering (Protected)
 */
router.get('/orders', verifyCustomerSession, (req, res) => {
  // Primary security rule: customer only sees orders attached to their authenticated customer_id
  let orders = store.getOrdersByCustomerId(req.customer.id);

  // Search filter
  const search = String(req.query.search || '').trim().toLowerCase();
  if (search) {
    orders = orders.filter(o => {
      const matchId = String(o.id || '').toLowerCase().includes(search);
      const matchNum = String(o.order_number || '').toLowerCase().includes(search);
      const matchDoc = (o.files || []).some(f => String(f.original_name || '').toLowerCase().includes(search));
      const matchShop = String(o.shop_id || '').toLowerCase().includes(search);
      return matchId || matchNum || matchDoc || matchShop;
    });
  }

  // Status filter
  const statusFilter = String(req.query.status || 'all').toLowerCase();
  if (statusFilter !== 'all') {
    if (statusFilter === 'active') {
      orders = orders.filter(o => o.status === 'queued' || o.status === 'printing' || o.status === 'ready');
    } else {
      orders = orders.filter(o => o.status === statusFilter);
    }
  }

  // Payment filter
  const paymentFilter = String(req.query.payment_status || 'all').toLowerCase();
  if (paymentFilter !== 'all') {
    orders = orders.filter(o => (o.payment?.status || 'pending') === paymentFilter);
  }

  // Timeframe filter
  const timeframe = String(req.query.timeframe || 'all').toLowerCase();
  if (timeframe !== 'all') {
    const now = Date.now();
    if (timeframe === 'today') {
      const startOfDay = new Date();
      startOfDay.setHours(0, 0, 0, 0);
      orders = orders.filter(o => new Date(o.created_at) >= startOfDay);
    } else if (timeframe === 'week') {
      const startOfWeek = new Date(now - 7 * 24 * 3600 * 1000);
      orders = orders.filter(o => new Date(o.created_at) >= startOfWeek);
    } else if (timeframe === 'month') {
      const startOfMonth = new Date(now - 30 * 24 * 3600 * 1000);
      orders = orders.filter(o => new Date(o.created_at) >= startOfMonth);
    }
  }

  return res.json({
    success: true,
    data: orders.map(attachShopMetadata)
  });
});

/**
 * GET /api/customer/orders/:id
 * Single Order Detail with Ownership Enforcement (Protected)
 */
router.get('/orders/:id', verifyCustomerSession, (req, res) => {
  const { id } = req.params;
  const order = store.getOrderById(id);
  if (!order) {
    return res.status(404).json({ success: false, message: 'Order not found.' });
  }

  // Strict authenticated ownership enforcement
  if (!order.customer_id || order.customer_id !== req.customer.id) {
    return res.status(403).json({ success: false, message: 'You are not authorized to view this order.' });
  }

  return res.json({
    success: true,
    data: attachShopMetadata(order)
  });
});

/**
 * POST /api/customer/orders/link
 * Safe Account-Linking Mechanism (Protected)
 */
router.post('/orders/link', verifyCustomerSession, (req, res) => {
  const orderId = String(req.body.order_id || req.body.orderId || '').trim();
  if (!orderId) {
    return res.status(400).json({ success: false, message: 'Order ID is required.' });
  }

  const order = store.getOrderById(orderId);
  if (!order) {
    return res.status(404).json({ success: false, message: 'Order not found.' });
  }

  // If already owned by this customer
  if (order.customer_id === req.customer.id) {
    return res.json({
      success: true,
      message: 'This order is already linked to your account.',
      data: attachShopMetadata(order)
    });
  }

  // If already owned by another customer
  if (order.customer_id && order.customer_id !== req.customer.id) {
    return res.status(403).json({
      success: false,
      message: 'This order is linked to another customer account and cannot be claimed.'
    });
  }

  // Unverified guest order (no customer_id)
  // Per security specification: without active OTP verification, guest orders cannot be linked automatically by phone/email
  return res.status(400).json({
    success: false,
    code: 'OTP_VERIFICATION_REQUIRED',
    message: 'Secure OTP phone verification is required to link historical guest orders to your account. This feature will be enabled once SMS verification is configured.'
  });
});

/**
 * GET /api/customer/transactions
 * Transaction & Payment History (Real data only, Protected)
 */
router.get('/transactions', verifyCustomerSession, (req, res) => {
  // Only orders strictly belonging to authenticated customer
  const orders = store.getOrdersByCustomerId(req.customer.id);

  const paymentFilter = String(req.query.status || 'all').toLowerCase();
  let transactions = orders.map(o => {
    const shop = store.getShopById(o.shop_id);
    return {
      transaction_id: o.payment?.transaction_id || `TXN-${o.id}`,
      order_id: o.id,
      order_number: o.order_number || o.id,
      shop_id: o.shop_id,
      shop_name: shop ? shop.name : 'Smart Printing & Xerox',
      shop_slug: shop ? shop.slug : 'smart-printing',
      date: o.created_at,
      amount: o.pricing_breakdown?.total_amount || 0,
      payment_method: o.payment?.method || 'cash',
      payment_status: o.payment?.status || 'pending',
      verified_at: o.payment?.verified_at || null
    };
  });

  if (paymentFilter !== 'all') {
    transactions = transactions.filter(t => t.payment_status === paymentFilter);
  }

  return res.json({
    success: true,
    data: transactions
  });
});

/**
 * GET /api/customer/receipt/:id
 * Official Printable Invoice / Digital Receipt (Protected)
 */
router.get('/receipt/:id', verifyCustomerSession, (req, res) => {
  const { id } = req.params;
  const order = store.getOrderById(id);
  if (!order) return res.status(404).json({ success: false, message: 'Order not found.' });

  // Strict ownership enforcement
  if (!order.customer_id || order.customer_id !== req.customer.id) {
    return res.status(403).json({ success: false, message: 'You are not authorized to view this receipt.' });
  }

  const shop = store.getShopById(order.shop_id);
  return res.json({
    success: true,
    data: {
      receipt_id: `RCP-${order.order_number || order.id}`,
      order_id: order.id,
      order_number: order.order_number || order.id,
      date: order.created_at,
      shop: {
        name: shop ? shop.name : 'Smart Printing & Xerox',
        address: shop ? shop.address : 'Main College Road, Tech Zone',
        city: shop ? shop.city : 'Bengaluru',
        phone: shop ? shop.phone : '+91 98765 43210',
        upi_id: shop?.settings?.upi_id || ''
      },
      customer: {
        name: order.customer_name || 'Customer',
        phone: order.customer_phone ? `XXXXXX${order.customer_phone.slice(-4)}` : ''
      },
      documents: (order.files || []).map(f => ({
        original_name: f.original_name,
        pages: f.pages || 1,
        settings: f.settings || order.print_config
      })),
      print_config: order.print_config,
      pricing: {
        pages: order.pricing_breakdown?.pages || 1,
        copies: order.pricing_breakdown?.copies || 1,
        subtotal: order.pricing_breakdown?.total_amount || 0,
        discount: order.pricing_breakdown?.discount_amount || 0,
        tax: 0,
        total: order.pricing_breakdown?.total_amount || 0,
        items: order.pricing_breakdown?.items || []
      },
      payment: {
        method: order.payment?.method || 'cash',
        status: order.payment?.status || 'pending',
        verified_at: order.payment?.verified_at || null
      },
      order_status: order.status
    }
  });
});

/**
 * GET /api/customer/notifications
 * Notification Center List (Protected)
 */
router.get('/notifications', verifyCustomerSession, (req, res) => {
  const notifs = store.getNotificationsByCustomerId(req.customer.id);
  const unreadCount = notifs.filter(n => !n.read).length;
  return res.json({
    success: true,
    data: notifs,
    unread_count: unreadCount
  });
});

/**
 * PATCH /api/customer/notifications/:id/read
 * Mark Single Notification Read (Protected)
 */
router.patch('/notifications/:id/read', verifyCustomerSession, (req, res) => {
  const updated = store.markNotificationRead(req.params.id, req.customer.id);
  if (!updated) {
    return res.status(404).json({ success: false, message: 'Notification not found or unauthorized.' });
  }
  return res.json({ success: true, data: updated });
});

/**
 * POST /api/customer/notifications/read-all
 * Mark All Notifications Read (Protected)
 */
router.post('/notifications/read-all', verifyCustomerSession, (req, res) => {
  store.markAllNotificationsRead(req.customer.id);
  return res.json({ success: true, message: 'All notifications marked as read.' });
});

/**
 * GET /api/customer/support
 * List Support Inquiries & Active Shops (Protected)
 */
router.get('/support', verifyCustomerSession, (req, res) => {
  const tickets = store.getSupportRequestsByCustomerId(req.customer.id);

  // Collect shops customer has ordered from strictly via their authenticated orders
  const orders = store.getOrdersByCustomerId(req.customer.id);
  const shopIds = [...new Set(orders.map(o => o.shop_id))];
  const customerShops = shopIds.map(id => {
    const s = store.getShopById(id);
    return s ? { id: s.id, name: s.name, phone: s.phone, address: s.address, city: s.city, slug: s.slug } : null;
  }).filter(Boolean);

  if (customerShops.length === 0) {
    const def = store.getShopById('shop_smart_print');
    if (def) customerShops.push({ id: def.id, name: def.name, phone: def.phone, address: def.address, city: def.city, slug: def.slug });
  }

  const faqs = [
    {
      question: 'How do I collect my prints at the shop?',
      answer: 'Once your order status changes to "Ready", visit the shop counter, mention your Order ID or registered mobile number, and your freshly printed and bound documents will be handed to you.'
    },
    {
      question: 'How does Pay at Counter work?',
      answer: 'When you choose "Pay Cash at Shop Counter", your order is queued and printed immediately. You simply hand cash to the counter operator upon picking up your print package.'
    },
    {
      question: 'Can I re-download receipts or view past bills?',
      answer: 'Yes! Navigate to "Transactions" or "My Orders" in your customer portal, click any order, and select "Digital Receipt" to print or save a PDF tax invoice.'
    },
    {
      question: 'What happens if my file had incorrect page orientation or layout?',
      answer: 'Contact the print shop counter directly using the phone number listed above before printing begins, or submit a support ticket here with your Order ID.'
    }
  ];

  return res.json({
    success: true,
    data: {
      tickets,
      recent_tickets: tickets,
      shops: customerShops,
      connected_shops: customerShops,
      faqs,
      platform_support: {
        email: 'support@printnest.local',
        phone: '+91 80 4000 1234',
        hours: 'Monday – Saturday: 8:00 AM – 9:00 PM IST'
      }
    }
  });
});

/**
 * POST /api/customer/support
 * Submit a Support Request (Protected)
 */
router.post('/support', verifyCustomerSession, (req, res) => {
  const subject = String(req.body.subject || '').trim();
  const message = String(req.body.message || '').trim();
  const orderId = req.body.order_id || req.body.orderId || null;

  if (subject.length < 3) {
    return res.status(400).json({ success: false, message: 'Please provide a subject (minimum 3 characters).' });
  }

  if (message.length < 5) {
    return res.status(400).json({ success: false, message: 'Please provide message details (minimum 5 characters).' });
  }

  const ticket = store.createSupportRequest({
    customer_id: req.customer.id,
    customer_name: req.customer.name,
    customer_phone: req.customer.phone,
    customer_email: req.customer.email,
    order_id: orderId,
    subject,
    message
  });

  return res.status(201).json({
    success: true,
    message: 'Your inquiry has been submitted. Our team will get back to you shortly.',
    data: ticket
  });
});

/**
 * Customer Spending & Print Reports (Backward compatible)
 */
router.get('/reports', (req, res) => {
  const phone = String(req.query.phone || '').trim();
  const email = String(req.query.email || '').trim().toLowerCase();

  if (!phone && !email) {
    return res.status(400).json({ success: false, message: 'Customer phone or email is required to view reports.' });
  }

  const orders = store.getOrdersByCustomer(phone || email);
  const financialSummary = getCustomerFinancialSummary(orders);
  const paidOrders = orders.filter(order => order.payment?.status === 'paid');

  const monthly = {};
  paidOrders.forEach(order => {
    const month = order.created_at ? order.created_at.slice(0, 7) : '2026-11';
    monthly[month] = (monthly[month] || 0) + (order.pricing_breakdown?.total_amount || 0);
  });

  return res.json({
    success: true,
    data: {
      ...financialSummary,
      monthly_breakdown: Object.entries(monthly).map(([month, amount]) => ({ month, amount: Math.round(amount) })),
      recent_orders: orders.slice(0, 10).map(attachShopMetadata)
    }
  });
});

export default router;
