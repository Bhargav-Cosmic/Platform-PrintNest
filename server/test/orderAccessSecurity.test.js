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
  assert.equal(isTrustedOrigin('https://printnest-a56o.onrender.com', trusted), true);
  assert.equal(isTrustedOrigin('https://printnest.onrender.com', trusted), true);
  assert.equal(isTrustedOrigin('https://evil.onrender.com', trusted), false);
  assert.equal(isTrustedOrigin('https://fake-printnest.otherdomain.com', trusted), false);
  assert.equal(parseTrustedOrigins('*', true).size, 0);
  assert.equal(parseTrustedOrigins('', true).size, 0);
});
