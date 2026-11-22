import test from 'node:test';
import assert from 'node:assert/strict';
import { store } from '../data/store.js';
import { hashPassword, findCustomerSession, customerSessions } from '../routes/auth.js';
import customerRouter from '../routes/customer.js';
import authRouter from '../routes/auth.js';

// Helper to simulate Express route calls
function mockReq(options = {}) {
  const headers = options.headers || {};
  return {
    method: options.method || 'GET',
    url: options.url || '/',
    params: options.params || {},
    query: options.query || {},
    body: options.body || {},
    headers: { ...headers },
    customer: options.customer || null,
    get(h) {
      return headers[h.toLowerCase()] || headers[h] || '';
    }
  };
}

function mockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(data) {
      this.body = data;
      return this;
    }
  };
}

// Find a registered Express route handler
function getRouteHandler(router, method, path) {
  const layer = router.stack.find(s => s.route && s.route.path === path && s.route.methods[method.toLowerCase()]);
  if (!layer) throw new Error(`Route not found: ${method} ${path}`);
  // Return composite runner for middleware chain
  return async (req, res) => {
    for (const fn of layer.route.stack) {
      let nextCalled = false;
      let nextError = null;
      await fn.handle(req, res, (err) => {
        nextCalled = true;
        nextError = err;
      });
      if (nextError) throw nextError;
      if (!nextCalled) break; // Response was sent by middleware
    }
    return res;
  };
}

test('Security Audit: Unauthenticated access to customer endpoints is rejected with 401', async () => {
  const getOrders = getRouteHandler(customerRouter, 'GET', '/orders');
  const getOrderDetail = getRouteHandler(customerRouter, 'GET', '/orders/:id');
  const getReceipt = getRouteHandler(customerRouter, 'GET', '/receipt/:id');
  const getTransactions = getRouteHandler(customerRouter, 'GET', '/transactions');
  const getDashboard = getRouteHandler(customerRouter, 'GET', '/dashboard');

  // 1. /orders
  const res1 = mockRes();
  await getOrders(mockReq(), res1);
  assert.equal(res1.statusCode, 401, 'Unauthenticated /orders must be 401');

  // 2. /orders/:id
  const res2 = mockRes();
  await getOrderDetail(mockReq({ params: { id: 'ORD-123' } }), res2);
  assert.equal(res2.statusCode, 401, 'Unauthenticated /orders/:id must be 401');

  // 3. /receipt/:id
  const res3 = mockRes();
  await getReceipt(mockReq({ params: { id: 'ORD-123' } }), res3);
  assert.equal(res3.statusCode, 401, 'Unauthenticated /receipt/:id must be 401');

  // 4. /transactions
  const res4 = mockRes();
  await getTransactions(mockReq(), res4);
  assert.equal(res4.statusCode, 401, 'Unauthenticated /transactions must be 401');

  // 5. /dashboard
  const res5 = mockRes();
  await getDashboard(mockReq(), res5);
  assert.equal(res5.statusCode, 401, 'Unauthenticated /dashboard must be 401');
});

test('Customer Order Ownership: Unverified guest orders are NOT automatically linked on registration', async () => {
  const victimPhone = '9900011122';

  // Seed a guest order with victim's phone (e.g. walk-in order, customer_id is empty)
  const guestOrderId = `ORD-GUEST-${Date.now()}`;
  store.createOrder({
    id: guestOrderId,
    order_number: 'GUEST-1',
    shop_id: 'shop_smart_print',
    customer_name: 'Guest Walkin',
    customer_phone: victimPhone,
    customer_id: '',
    files: [{ original_name: 'Confidential_Thesis.pdf' }],
    pricing_breakdown: { total_amount: 50 },
    payment: { method: 'cash', status: 'paid' },
    status: 'completed',
    created_at: new Date().toISOString()
  });

  // An attacker registers an account claiming victim's phone number
  const attacker = {
    id: `cust_attacker_${Date.now()}`,
    name: 'Attacker Account',
    phone: victimPhone,
    email: 'attacker@evil.local'
  };
  store.createCustomer(attacker);

  const token = `csess_test_attacker_${Date.now()}`;
  customerSessions.set(token, { customerId: attacker.id, expiresAt: Date.now() + 60000 });

  // Attacker fetches their orders
  const getOrders = getRouteHandler(customerRouter, 'GET', '/orders');
  const res = mockRes();
  await getOrders(mockReq({ headers: { authorization: `Bearer ${token}` } }), res);

  assert.equal(res.statusCode, 200);
  const returnedOrderIds = res.body.data.map(o => o.id);
  assert.ok(
    !returnedOrderIds.includes(guestOrderId),
    'Attacker MUST NOT see unverified guest orders simply by registering with the phone number'
  );

  // Attacker checks dashboard
  const getDashboard = getRouteHandler(customerRouter, 'GET', '/dashboard');
  const resDash = mockRes();
  await getDashboard(mockReq({ headers: { authorization: `Bearer ${token}` } }), resDash);
  assert.equal(resDash.body.data.metrics.total_orders, 0, 'Dashboard total_orders must not count unverified guest orders');

  // Attacker attempts to link guest order without OTP
  const linkOrder = getRouteHandler(customerRouter, 'POST', '/orders/link');
  const resLink = mockRes();
  await linkOrder(mockReq({
    headers: { authorization: `Bearer ${token}` },
    body: { order_id: guestOrderId }
  }), resLink);
  assert.equal(resLink.statusCode, 400);
  assert.equal(resLink.body.code, 'OTP_VERIFICATION_REQUIRED');
});

test('Cross-Customer Isolation: Customer B cannot view Customer A orders, receipts or transactions', async () => {
  // Customer A
  const custA = {
    id: `cust_A_${Date.now()}`,
    name: 'Alice Customer',
    phone: '9111111111',
    email: 'alice@example.local'
  };
  store.createCustomer(custA);
  const tokenA = `csess_A_${Date.now()}`;
  customerSessions.set(tokenA, { customerId: custA.id, expiresAt: Date.now() + 60000 });

  // Customer B
  const custB = {
    id: `cust_B_${Date.now()}`,
    name: 'Bob Customer',
    phone: '9222222222',
    email: 'bob@example.local'
  };
  store.createCustomer(custB);
  const tokenB = `csess_B_${Date.now()}`;
  customerSessions.set(tokenB, { customerId: custB.id, expiresAt: Date.now() + 60000 });

  // Order belonging to Customer A
  const orderA_Id = `ORD-ALICE-${Date.now()}`;
  store.createOrder({
    id: orderA_Id,
    order_number: 'ALICE-01',
    shop_id: 'shop_smart_print',
    customer_id: custA.id,
    customer_name: custA.name,
    customer_phone: custA.phone,
    files: [{ original_name: 'Alice_Private_Records.pdf' }],
    pricing_breakdown: { total_amount: 120 },
    payment: { method: 'upi', status: 'paid', transaction_id: 'TXN-ALICE-123' },
    status: 'ready',
    created_at: new Date().toISOString()
  });

  // 1. Customer B attempts to get Customer A's single order detail
  const getOrderDetail = getRouteHandler(customerRouter, 'GET', '/orders/:id');
  const resDetail = mockRes();
  await getOrderDetail(mockReq({
    headers: { authorization: `Bearer ${tokenB}` },
    params: { id: orderA_Id }
  }), resDetail);
  assert.equal(resDetail.statusCode, 403, 'Customer B MUST be rejected with 403 on Customer A order');

  // 2. Customer B attempts to get Customer A's digital receipt
  const getReceipt = getRouteHandler(customerRouter, 'GET', '/receipt/:id');
  const resReceipt = mockRes();
  await getReceipt(mockReq({
    headers: { authorization: `Bearer ${tokenB}` },
    params: { id: orderA_Id }
  }), resReceipt);
  assert.equal(resReceipt.statusCode, 403, 'Customer B MUST be rejected with 403 on Customer A receipt');

  // 3. Customer B attempts to claim Customer A's order
  const linkOrder = getRouteHandler(customerRouter, 'POST', '/orders/link');
  const resLink = mockRes();
  await linkOrder(mockReq({
    headers: { authorization: `Bearer ${tokenB}` },
    body: { order_id: orderA_Id }
  }), resLink);
  assert.equal(resLink.statusCode, 403, 'Customer B MUST be rejected with 403 when claiming Customer A order');

  // 4. Customer B views orders list: Order A must NOT appear
  const getOrders = getRouteHandler(customerRouter, 'GET', '/orders');
  const resOrders = mockRes();
  await getOrders(mockReq({ headers: { authorization: `Bearer ${tokenB}` } }), resOrders);
  const returnedIds = resOrders.body.data.map(o => o.id);
  assert.ok(!returnedIds.includes(orderA_Id), 'Order A must not appear in Customer B orders list');

  // 5. Customer A views their own order: MUST SUCCEED
  const resAliceDetail = mockRes();
  await getOrderDetail(mockReq({
    headers: { authorization: `Bearer ${tokenA}` },
    params: { id: orderA_Id }
  }), resAliceDetail);
  assert.equal(resAliceDetail.statusCode, 200, 'Customer A can view their own order');
  assert.equal(resAliceDetail.body.data.id, orderA_Id);

  // 6. Customer A views their own receipt: MUST SUCCEED
  const resAliceReceipt = mockRes();
  await getReceipt(mockReq({
    headers: { authorization: `Bearer ${tokenA}` },
    params: { id: orderA_Id }
  }), resAliceReceipt);
  assert.equal(resAliceReceipt.statusCode, 200, 'Customer A can view their own receipt');
  assert.equal(resAliceReceipt.body.data.order_id, orderA_Id);
});

test('Customer Data Isolation: Notifications and Support Tickets are strictly isolated', async () => {
  const custA = { id: `cust_NA_${Date.now()}`, name: 'Notif Customer A' };
  const custB = { id: `cust_NB_${Date.now()}`, name: 'Notif Customer B' };
  store.createCustomer(custA);
  store.createCustomer(custB);

  const tokenA = `csess_NA_${Date.now()}`;
  const tokenB = `csess_NB_${Date.now()}`;
  customerSessions.set(tokenA, { customerId: custA.id, expiresAt: Date.now() + 60000 });
  customerSessions.set(tokenB, { customerId: custB.id, expiresAt: Date.now() + 60000 });

  // Notification for Customer A
  const notifA = store.createNotification({
    customer_id: custA.id,
    title: 'Order Ready',
    message: 'Your documents are ready for pickup.'
  });

  // Customer B reads notifications
  const getNotifs = getRouteHandler(customerRouter, 'GET', '/notifications');
  const resNotifsB = mockRes();
  await getNotifs(mockReq({ headers: { authorization: `Bearer ${tokenB}` } }), resNotifsB);
  const bNotifIds = resNotifsB.body.data.map(n => n.id);
  assert.ok(!bNotifIds.includes(notifA.id), 'Customer B must not see Customer A notifications');

  // Customer B attempts to mark Customer A notification as read
  const readNotif = getRouteHandler(customerRouter, 'PATCH', '/notifications/:id/read');
  const resReadB = mockRes();
  await readNotif(mockReq({
    headers: { authorization: `Bearer ${tokenB}` },
    params: { id: notifA.id }
  }), resReadB);
  assert.equal(resReadB.statusCode, 404, 'Customer B cannot mark Customer A notification read');

  // Support ticket for Customer A
  const ticketA = store.createSupportRequest({
    customer_id: custA.id,
    subject: 'Paper Query',
    message: 'Private query from Alice'
  });

  // Customer B reads tickets
  const getSupport = getRouteHandler(customerRouter, 'GET', '/support');
  const resSuppB = mockRes();
  await getSupport(mockReq({ headers: { authorization: `Bearer ${tokenB}` } }), resSuppB);
  const bTicketIds = resSuppB.body.data.tickets.map(t => t.id);
  assert.ok(!bTicketIds.includes(ticketA.id), 'Customer B must not see Customer A support tickets');
});

test('Authentication Security: Session invalidation on logout and password hashing verification', async () => {
  const customer = {
    id: `cust_auth_${Date.now()}`,
    name: 'Auth Test User',
    phone: '9333333333',
    email: `authtest_${Date.now()}@example.local`
  };
  const hashed = await hashPassword('OriginalPassword123');
  Object.assign(customer, hashed);
  store.createCustomer(customer);

  // Verify scrypt hash properties
  assert.ok(customer.salt && customer.salt.length === 32, 'Salt must be 16 random bytes (32 hex chars)');
  assert.ok(customer.hash && customer.hash.length === 128, 'Hash must be 64 derived bytes (128 hex chars)');
  assert.ok(!customer.password, 'Plain text password must never be stored');

  const token = `csess_logout_test_${Date.now()}`;
  customerSessions.set(token, { customerId: customer.id, expiresAt: Date.now() + 60000 });

  // Valid session can fetch profile
  const getMe = getRouteHandler(authRouter, 'GET', '/customer/me');
  const resMe = mockRes();
  await getMe(mockReq({ headers: { authorization: `Bearer ${token}` } }), resMe);
  assert.equal(resMe.statusCode, 200);
  assert.equal(resMe.body.data.id, customer.id);

  // Logout invalidates session
  const logout = getRouteHandler(authRouter, 'POST', '/customer/logout');
  const resLogout = mockRes();
  await logout(mockReq({ headers: { authorization: `Bearer ${token}` } }), resLogout);
  assert.equal(resLogout.statusCode, 200);

  // Reusing invalidated token returns 401
  const resMeAfter = mockRes();
  await getMe(mockReq({ headers: { authorization: `Bearer ${token}` } }), resMeAfter);
  assert.equal(resMeAfter.statusCode, 401, 'Logged out session must be rejected with 401');
});

test('Multi-Shop Isolation: Customer responses never expose shop credentials or private server paths', async () => {
  const cust = { id: `cust_iso_${Date.now()}`, name: 'Iso Customer' };
  store.createCustomer(cust);
  const token = `csess_iso_${Date.now()}`;
  customerSessions.set(token, { customerId: cust.id, expiresAt: Date.now() + 60000 });

  const orderId = `ORD-ISO-${Date.now()}`;
  store.createOrder({
    id: orderId,
    order_number: 'ISO-01',
    shop_id: 'shop_smart_print',
    customer_id: cust.id,
    files: [{
      original_name: 'test.pdf',
      stored_name: 'doc_12345_secret.pdf',
      storage_key: 'private/uploads/2026/doc_12345_secret.pdf'
    }],
    pricing_breakdown: { total_amount: 15 },
    payment: { method: 'cash', status: 'pay_at_counter' },
    status: 'queued',
    created_at: new Date().toISOString()
  });

  // Verify order details response
  const getOrderDetail = getRouteHandler(customerRouter, 'GET', '/orders/:id');
  const res = mockRes();
  await getOrderDetail(mockReq({
    headers: { authorization: `Bearer ${token}` },
    params: { id: orderId }
  }), res);

  assert.equal(res.statusCode, 200);
  const jsonStr = JSON.stringify(res.body);

  // Check that sensitive fields are never in the customer response
  assert.ok(!jsonStr.includes('api_key'), 'Response must not contain api_key');
  assert.ok(!jsonStr.includes('pairing_code'), 'Response must not contain pairing_code');
  assert.ok(!jsonStr.includes('private/uploads'), 'Response must not expose internal storage paths');
  assert.ok(!jsonStr.includes('storage_key'), 'Response must not expose storage keys');

  // Verify receipt response
  const getReceipt = getRouteHandler(customerRouter, 'GET', '/receipt/:id');
  const resR = mockRes();
  await getReceipt(mockReq({
    headers: { authorization: `Bearer ${token}` },
    params: { id: orderId }
  }), resR);

  assert.equal(resR.statusCode, 200);
  const receiptJson = JSON.stringify(resR.body);
  assert.ok(!receiptJson.includes('api_key'), 'Receipt must not contain api_key');
  assert.ok(!receiptJson.includes('pairing_code'), 'Receipt must not contain pairing_code');
  assert.ok(!receiptJson.includes('private/uploads'), 'Receipt must not expose internal storage paths');
});
