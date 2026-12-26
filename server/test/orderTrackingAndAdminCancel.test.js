import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import adminRouter, { summarizeShopOrders } from '../routes/admin.js';
import { store } from '../data/store.js';
import { localOrderRepository } from '../repositories/local/LocalOrderRepository.js';
import { registerCustomerOrderJoin } from '../services/customerSocketAccess.js';

test('localOrderRepository.getByTrackingIdentifier matches order_number case-insensitively with or without #', async () => {
  const uniqueSuffix = Date.now();
  const created = store.createOrder({
    id: `ORD-TEST-${uniqueSuffix}`,
    order_number: `PN-${String(uniqueSuffix).slice(-4)}`,
    shop_id: 'shop_smart_print',
    customer_id: 'cust_track_1',
    customer_name: 'Tracking Tester',
    status: 'queued',
    files: [],
    payment: { method: 'cash', status: 'pay_at_counter' }
  });

  try {
    const byUpper = await localOrderRepository.getByTrackingIdentifier(created.order_number);
    const byLowerWithHash = await localOrderRepository.getByTrackingIdentifier(`#${created.order_number.toLowerCase()}`);
    const byCanonicalId = await localOrderRepository.getByTrackingIdentifier(created.id);

    assert.equal(byUpper?.id, created.id);
    assert.equal(byLowerWithHash?.id, created.id);
    assert.equal(byCanonicalId?.id, created.id);
  } finally {
    const idx = store.orders.findIndex(o => o.id === created.id);
    if (idx !== -1) store.orders.splice(idx, 1);
  }
});

test('Socket.IO customer join resolves #PN order_number and joins canonical order room', async () => {
  let handler;
  const joinedRooms = [];
  const socket = {
    handshake: { auth: {} },
    on(event, callback) { if (event === 'customer:join_order') handler = callback; },
    join(room) { joinedRooms.push(room); }
  };

  registerCustomerOrderJoin(socket, {
    findCustomer: token => token === 'valid_tok' ? { id: 'cust_pn' } : null,
    findOrder: ref => String(ref).replace(/^#/, '').toUpperCase() === 'PN-9574'
      ? { id: 'ORD-REAL-9574', order_number: 'PN-9574', customer_id: 'cust_pn' }
      : null
  });

  const result = await new Promise(resolve => {
    socket.handshake.auth.customerToken = 'valid_tok';
    handler('#pn-9574', resolve);
  });

  assert.deepEqual(result, { success: true });
  assert.ok(joinedRooms.includes('order_ORD-REAL-9574'));
});

test('admin cancelling cash order restores stationery stock, excludes from counter due metrics, and blocks later collection', async t => {
  const uniqueSuffix = Date.now();
  const shopId = `shop_cancel_test_${uniqueSuffix}`;
  const productId = `prod_notebook_${uniqueSuffix}`;
  const testShop = store.createShop({
    id: shopId,
    name: 'Cancel Test Shop',
    slug: `cancel-test-${uniqueSuffix}`,
    email: `cancel_${uniqueSuffix}@example.com`,
    phone: '9000000011',
    products: [
      { id: productId, name: 'Spiral Notebook', price: 80, stock: 3, available: true, enabled: true }
    ]
  });

  const cashProductOrder = store.createOrder({
    id: `ORD-CASH-${uniqueSuffix}`,
    order_number: `PN-C${String(uniqueSuffix).slice(-3)}`,
    shop_id: shopId,
    customer_id: null,
    customer_name: 'Walk-in Cash Buyer',
    order_type: 'product_pickup',
    status: 'queued',
    files: [],
    products: [
      { id: productId, name: 'Spiral Notebook', quantity: 2, unit_price: 80, subtotal: 160 }
    ],
    pricing_breakdown: { total_amount: 160, stationery_subtotal: 160 },
    payment: { method: 'cash', status: 'pay_at_counter', amount: 160 }
  });

  const completedOrder = store.createOrder({
    id: `ORD-DONE-${uniqueSuffix}`,
    order_number: `PN-D${String(uniqueSuffix).slice(-3)}`,
    shop_id: shopId,
    customer_id: null,
    customer_name: 'Done Buyer',
    order_type: 'print',
    status: 'completed',
    files: [],
    pricing_breakdown: { total_amount: 40 },
    payment: { method: 'cash', status: 'paid', amount: 40 }
  });

  const app = express();
  app.use(express.json());
  app.use('/api/admin', (req, _res, next) => {
    req.shopAccount = { id: 'owner_test' };
    req.shopMembership = { shop_id: shopId, role: 'shop_owner', status: 'active' };
    next();
  }, adminRouter);

  const server = app.listen(0, '127.0.0.1');
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    for (const orderId of [cashProductOrder.id, completedOrder.id]) {
      const idx = store.orders.findIndex(o => o.id === orderId);
      if (idx !== -1) store.orders.splice(idx, 1);
    }
    const shopIdx = store.shops.findIndex(s => s.id === testShop.id);
    if (shopIdx !== -1) store.shops.splice(shopIdx, 1);
  });

  await new Promise(resolve => server.once('listening', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  // 1. Before cancel, counter_due includes cashProductOrder
  const beforeSummary = summarizeShopOrders([cashProductOrder, completedOrder]);
  assert.equal(beforeSummary.counter_due_count, 1);
  assert.equal(beforeSummary.counter_due_amount, 160);

  // 2. Cancel the cash product order
  const cancelRes = await fetch(`${baseUrl}/api/admin/orders/${cashProductOrder.id}/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'cancelled' })
  });
  const cancelBody = await cancelRes.json();
  assert.equal(cancelRes.status, 200);
  assert.equal(cancelBody.success, true);
  assert.equal(cancelBody.data.status, 'cancelled');

  // Stock was restored from 3 -> 5 on the shop catalog
  const updatedShop = store.getShopById(shopId);
  const updatedProduct = updatedShop.products.find(p => p.id === productId);
  assert.equal(updatedProduct.stock, 5);

  // Summary metrics exclude cancelled cash order
  const afterSummary = summarizeShopOrders([cancelBody.data, completedOrder]);
  assert.equal(afterSummary.counter_due_count, 0);
  assert.equal(afterSummary.counter_due_amount, 0);
  assert.equal(afterSummary.today_counter_due_count, 0);
  assert.equal(afterSummary.today_counter_due, 0);

  // 3. Subsequent cash collection on cancelled order returns 409
  const collectRes = await fetch(`${baseUrl}/api/admin/orders/${cashProductOrder.id}/payment`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'paid' })
  });
  assert.equal(collectRes.status, 409);

  // 4. Attempting to cancel an already completed order returns 409
  const cancelCompletedRes = await fetch(`${baseUrl}/api/admin/orders/${completedOrder.id}/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'cancelled' })
  });
  assert.equal(cancelCompletedRes.status, 409);
});
