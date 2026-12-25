import test from 'node:test';
import assert from 'node:assert/strict';
import ordersRouter from '../routes/orders.js';
import customerRouter from '../routes/customer.js';
import { customerOrder } from '../data/store.js';
import { customerOwnsOrder, customerOrderQueryMatches, shopMembershipMatches } from '../services/orderAccess.js';
import { registerCustomerOrderJoin } from '../services/customerSocketAccess.js';
import { parseTrustedOrigins, isTrustedOrigin } from '../services/trustedOrigins.js';

function invokeUnauthenticated(router, routePath, params = {}) {
  const route = router.stack.find(layer => layer.route?.path === routePath)?.route;
  assert.ok(route, `route ${routePath} should exist`);
  const firstHandler = route.stack[0].handle;
  const req = { params, headers: {}, get: () => '' };
  const res = {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
  firstHandler(req, res, () => { throw new Error('Unauthenticated request unexpectedly proceeded.'); });
  return res;
}

test('private order, tracking, receipt, and merchant order-list endpoints reject unauthenticated requests', () => {
  for (const [router, routePath, params] of [
    [ordersRouter, '/:id', { id: 'some-order' }],
    [ordersRouter, '/:id/track', { id: 'some-order' }],
    [ordersRouter, '/shop/:shop_id', { shop_id: 'another-shop' }],
    [ordersRouter, '/customer/:phone', { phone: '1234567890' }],
    [customerRouter, '/receipt/:id', { id: 'some-order' }]
  ]) {
    const response = invokeUnauthenticated(router, routePath, params);
    assert.equal(response.statusCode, 401, `${routePath} should reject anonymous access`);
    assert.equal(response.body.success, false);
  }
});

test('walk-in tracking token authorizes matching order tracking and rejects mismatched token', async () => {
  const trackRoute = ordersRouter.stack.find(layer => layer.route?.path === '/:id/track')?.route;
  assert.ok(trackRoute);
  const { store } = await import('../data/store.js');
  const walkinOrder = store.createOrder({
    id: `ORD-TRACK-${Date.now()}`,
    shop_id: 'shop_smart_print',
    customer_id: null,
    customer_name: 'Walk-in Guest',
    tracking_token: 'tok_walkin_secret_123456',
    status: 'queued',
    files: [],
    payment: { method: 'cash', status: 'pay_at_counter' }
  });
  const invoke = async (token) => {
    const req = { params: { id: walkinOrder.id }, query: { token }, headers: {}, get: () => '' };
    const res = {
      statusCode: 200,
      body: null,
      status(code) { this.statusCode = code; return this; },
      json(body) { this.body = body; return this; }
    };
    for (const layer of trackRoute.stack) {
      let nexted = false;
      await layer.handle(req, res, () => { nexted = true; });
      if (!nexted) break;
    }
    return res;
  };
  try {
    const badRes = await invoke('wrong_token');
    assert.equal(badRes.statusCode, 403);
    const okRes = await invoke('tok_walkin_secret_123456');
    assert.equal(okRes.statusCode, 200);
    assert.equal(okRes.body.success, true);
    assert.equal(okRes.body.data.id, walkinOrder.id);
    assert.equal('tracking_token' in okRes.body.data, false);
  } finally {
    const idx = store.orders.findIndex(o => o.id === walkinOrder.id);
    if (idx !== -1) store.orders.splice(idx, 1);
  }
});

test('customer ownership denies cross-customer order and receipt access', () => {
  const order = { id: 'order-a', customer_id: 'customer-a' };
  assert.equal(customerOwnsOrder(order, 'customer-a'), true);
  assert.equal(customerOwnsOrder(order, 'customer-b'), false);
  assert.equal(customerOwnsOrder({ ...order, customer_id: null }, 'customer-a'), false);
});

test('customer-facing order payload omits private customer and payment metadata', () => {
  const safe = customerOrder({
    id: 'order-a', customer_id: 'customer-a', customer_email: 'private@example.com',
    customer_phone: '1234567890', pricing_snapshot: { secret: true },
    payment: { method: 'upi', status: 'paid', transaction_id: 'private-txn' }, files: []
  });
  assert.equal('customer_id' in safe, false);
  assert.equal('customer_email' in safe, false);
  assert.equal('pricing_snapshot' in safe, false);
  assert.equal('customer_phone' in safe, false);
  assert.deepEqual(safe.payment, { method: 'upi', status: 'paid' });
});

test('customer order lookup only matches the authenticated account phone or email', () => {
  const customer = { phone: '1234567890', email: 'a@example.com' };
  assert.equal(customerOrderQueryMatches(customer, '1234567890'), true);
  assert.equal(customerOrderQueryMatches(customer, 'A@example.com'), true);
  assert.equal(customerOrderQueryMatches(customer, '9999999999'), false);
});

test('shop membership denies cross-shop order access and revoked memberships', () => {
  const membership = { shop_id: 'shop-a', status: 'active' };
  assert.equal(shopMembershipMatches(membership, 'shop-a'), true);
  assert.equal(shopMembershipMatches(membership, 'shop-b'), false);
  assert.equal(shopMembershipMatches({ ...membership, status: 'revoked' }, 'shop-a'), false);
});

test('Socket.IO order subscription rejects missing and cross-customer access', async () => {
  let handler;
  const joined = [];
  const socket = {
    handshake: { auth: {} },
    on(event, callback) { if (event === 'customer:join_order') handler = callback; },
    join(room) { joined.push(room); }
  };
  registerCustomerOrderJoin(socket, {
    findCustomer: token => token === 'valid' ? { id: 'customer-a' } : null,
    findOrder: id => id === 'order-a' ? { id, customer_id: 'customer-a' } : { id, customer_id: 'customer-b' }
  });
  const invoke = (id, token) => new Promise(resolve => {
    socket.handshake.auth.customerToken = token;
    handler(id, resolve);
  });
  assert.deepEqual(await invoke('order-a', ''), { success: false });
  assert.deepEqual(await invoke('order-b', 'valid'), { success: false });
  assert.deepEqual(await invoke('order-a', 'valid'), { success: true });
  assert.deepEqual(joined, ['order_order-a']);
});

test('CORS trusts configured origins and never accepts a wildcard', () => {
  const trusted = parseTrustedOrigins('https://print.example, https://admin.example', true);
  assert.equal(isTrustedOrigin('https://print.example', trusted), true);
  assert.equal(isTrustedOrigin('https://attacker.example', trusted), false);
  assert.equal(isTrustedOrigin('https://printme-oblq.onrender.com', trusted), true);
  assert.equal(isTrustedOrigin('https://printnest-gc3z.onrender.com', trusted), true);
  assert.equal(isTrustedOrigin('https://printnest.onrender.com', trusted), true);
  assert.equal(isTrustedOrigin('https://printtme.in', trusted), true);
  assert.equal(isTrustedOrigin('https://www.printtme.in', trusted), true);
  assert.equal(isTrustedOrigin('https://fake-printtme.in', trusted), false);
  assert.equal(isTrustedOrigin('https://evil.onrender.com', trusted), false);
  assert.equal(isTrustedOrigin('https://fake-printnest.otherdomain.com', trusted), false);
  assert.equal(parseTrustedOrigins('*', true).size, 0);
  assert.equal(parseTrustedOrigins('', true).size, 0);
});

test('order tracking preserves trackingToken with customer session, enforces shopSlug isolation, sets no-store headers, and returns 503 on repository error', async () => {
  const trackRoute = ordersRouter.stack.find(layer => layer.route?.path === '/:id/track')?.route;
  assert.ok(trackRoute);
  const { store } = await import('../data/store.js');
  const { customerSessions, CUSTOMER_SESSION_TTL_MS } = await import('../routes/auth.js');
  const { orderRepository } = await import('../repositories/index.js');

  const otherShop = store.createShop({
    id: `shop_other_${Date.now()}`,
    name: 'Other Print Shop',
    slug: `other-shop-${Date.now()}`,
    email: `other_${Date.now()}@example.com`,
    phone: '9000000001'
  });
  const walkinOrder = store.createOrder({
    id: `ORD-REG-${Date.now()}`,
    shop_id: 'shop_smart_print',
    customer_id: null,
    customer_name: 'Walk-in Guest',
    tracking_token: 'tok_reg_secret_987654',
    status: 'queued',
    files: [],
    payment: { method: 'cash', status: 'pay_at_counter' }
  });
  const custToken = `csess_test_${Date.now()}`;
  const testCust = store.createCustomer({
    id: `cust_reg_${Date.now()}`,
    name: 'Logged In Customer',
    phone: '9998887776',
    email: `reg_${Date.now()}@gmail.com`
  });
  customerSessions.set(custToken, { customerId: testCust.id, expiresAt: Date.now() + CUSTOMER_SESSION_TTL_MS });

  const invoke = async ({ id = walkinOrder.id, query = {}, headers = {} }) => {
    const responseHeaders = {};
    const lowerHeaders = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
    const req = {
      params: { id },
      query,
      headers: lowerHeaders,
      get: (name) => lowerHeaders[String(name).toLowerCase()] || ''
    };
    const res = {
      statusCode: 200,
      body: null,
      headers: responseHeaders,
      setHeader(k, v) { responseHeaders[k.toLowerCase()] = v; },
      status(code) { this.statusCode = code; return this; },
      json(body) { this.body = body; return this; }
    };
    for (const layer of trackRoute.stack) {
      let nexted = false;
      await layer.handle(req, res, () => { nexted = true; });
      if (!nexted) break;
    }
    return res;
  };

  const originalGetById = orderRepository.getById;
  try {
    // 1. Logged-in customer + valid trackingToken on walk-in order (customer_id: null) succeeds
    const resWithSessionAndToken = await invoke({
      query: { token: 'tok_reg_secret_987654', shopSlug: 'smart-printing' },
      headers: { Authorization: `Bearer ${custToken}` }
    });
    assert.equal(resWithSessionAndToken.statusCode, 200);
    assert.equal(resWithSessionAndToken.body.data.id, walkinOrder.id);
    assert.match(resWithSessionAndToken.headers['cache-control'] || '', /no-store/);

    // 2. Different shopSlug is rejected with 404
    const crossShopRes = await invoke({
      query: { token: 'tok_reg_secret_987654', shopSlug: otherShop.slug }
    });
    assert.equal(crossShopRes.statusCode, 404);

    // 3. Invalid order ID returns 404 JSON
    const missingRes = await invoke({
      id: 'ORD-DOES-NOT-EXIST',
      query: { token: 'tok_reg_secret_987654', shopSlug: 'smart-printing' }
    });
    assert.equal(missingRes.statusCode, 404);
    assert.equal(missingRes.body.success, false);

    // 4. Repository failure returns 503, not 404
    orderRepository.getById = async () => { throw new Error('Simulated DB outage'); };
    const dbErrRes = await invoke({
      query: { token: 'tok_reg_secret_987654', shopSlug: 'smart-printing' }
    });
    assert.equal(dbErrRes.statusCode, 503);
    assert.equal(dbErrRes.body.success, false);
  } finally {
    orderRepository.getById = originalGetById;
    customerSessions.delete(custToken);
    const oIdx = store.orders.findIndex(o => o.id === walkinOrder.id);
    if (oIdx !== -1) store.orders.splice(oIdx, 1);
    const sIdx = store.shops.findIndex(s => s.id === otherShop.id);
    if (sIdx !== -1) store.shops.splice(sIdx, 1);
    const cIdx = store.customers.findIndex(c => c.id === testCust.id);
    if (cIdx !== -1) store.customers.splice(cIdx, 1);
    store.persistOrders();
    store.persistShops();
    store.persistCustomers();
  }
});
