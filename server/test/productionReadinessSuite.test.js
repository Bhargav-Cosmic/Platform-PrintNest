import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { once } from 'node:events';

import shopsRoutes from '../routes/shops.js';
import adminRoutes from '../routes/admin.js';
import ordersRoutes from '../routes/orders.js';
import superAdminRoutes from '../routes/superAdmin.js';
import { store, publicOrder } from '../data/store.js';
import { localFileStorage } from '../services/storage/localFileStorage.js';
import { subscriptionService } from '../services/subscriptions/index.js';
import { subscriptionEntitlementService, resolvePlanFeatureMap } from '../services/subscriptions/subscriptionEntitlementService.js';
import { activeSuperAdminSessions, SUPER_ADMIN_SESSION_TTL_MS } from '../middleware/platformAdmin.js';

function createTestPdfBuffer(label = 'PrintMe QA') {
  return Buffer.from(`%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n% ${label}\n%%EOF\n`, 'utf8');
}

function makeTestApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/shops', shopsRoutes);
  app.use('/api/orders', ordersRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/super-admin', superAdminRoutes);
  return app;
}

test('Unit & White-Box: Starter (1+1 + WhatsApp), Growth (2+2), and Pro (unlimited) plan consistency', async (t) => {
  const plans = await subscriptionService.listPlans();
  const byName = new Map(plans.map(p => [p.name, p]));

  assert.equal(byName.get('Starter').maxPrinters, 1);
  assert.equal(byName.get('Starter').maxXerox, 1);
  assert.equal(byName.get('Growth').maxPrinters, 2);
  assert.equal(byName.get('Growth').maxXerox, 2);
  assert.equal(byName.get('Professional').maxPrinters, 999);
  assert.equal(byName.get('Professional').maxXerox, 999);

  const starterStore = store.subscriptions.find(p => p.name === 'Starter');
  const growthStore = store.subscriptions.find(p => p.name === 'Growth');
  assert.equal(starterStore.max_printers, 1);
  assert.equal(starterStore.max_xerox, 1);
  assert.equal(growthStore.max_printers, 2);
  assert.equal(growthStore.max_xerox, 2);

  // Entitlement check: Starter now includes whatsapp_integration
  assert.equal(resolvePlanFeatureMap({ name: 'Starter' }).whatsapp_integration, true);
  assert.equal(resolvePlanFeatureMap({ name: 'Free' }).whatsapp_integration, false);
});

test('Black-Box & Security: GET /api/shops/search filters active shops and redacts internal secrets', async (t) => {
  const suspendedId = 'shop_search_suspended_tmp';
  store.createShop({
    id: suspendedId,
    name: 'Hidden Suspended Shop',
    slug: 'hidden-suspended-tmp',
    owner_name: 'Nobody',
    status: 'suspended',
    agent_token: 'secret_should_never_leak'
  });
  t.after(() => store.deleteShop(suspendedId));

  const app = makeTestApp();
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;

  // Search matching known shop by slug / id
  const smartRes = await fetch(`${base}/api/shops/search?q=smart`);
  assert.equal(smartRes.status, 200);
  const smartJson = await smartRes.json();
  assert.equal(smartJson.success, true);
  assert.equal(smartJson.data.some(s => s.slug === 'smart-printing'), true);
  for (const s of smartJson.data) {
    assert.equal('agent_token' in s, false);
    assert.equal('email' in s, false);
  }

  // Suspended shop excluded
  const suspRes = await fetch(`${base}/api/shops/search?q=Hidden%20Suspended`);
  const suspJson = await suspRes.json();
  assert.equal(suspJson.success, true);
  assert.equal(suspJson.data.length, 0);

  // Unmatched query returns empty list without 500
  const noneRes = await fetch(`${base}/api/shops/search?q=zzzzzz_nonexistent_shop_999`);
  assert.equal(noneRes.status, 200);
  const noneJson = await noneRes.json();
  assert.deepEqual(noneJson.data, []);
});

test('Integration & Security: Customer Doc PIN lock/unlock/preview & revoke across Shop Admin and SuperAdmin', async (t) => {
  const prevSuperToken = process.env.SUPER_ADMIN_TOKEN;
  process.env.SUPER_ADMIN_TOKEN = process.env.SUPER_ADMIN_TOKEN || 'test-super-secret';
  const superToken = `sat_test_${crypto.randomBytes(8).toString('hex')}`;
  activeSuperAdminSessions.set(superToken, Date.now() + SUPER_ADMIN_SESSION_TTL_MS);

  const fileName = `doc_qa_priv_${Date.now()}.pdf`;
  const pdfBytes = createTestPdfBuffer('Privacy Test PDF');
  const storageKey = `processing/${fileName}`;
  localFileStorage.uploadBuffer(storageKey, pdfBytes);

  const shopId = 'shop_smart_print';
  const orderId = `ORD-PRIV-QA-${Date.now()}`;
  const trackToken = `trk_${crypto.randomBytes(12).toString('hex')}`;
  const pin = '7391';
  const createdOrder = store.createOrder({
    id: orderId,
    order_number: `PN-${Date.now().toString().slice(-4)}`,
    shop_id: shopId,
    customer_name: 'QA Privacy Customer',
    customer_phone: '9999999999',
    type: 'print',
    status: 'queued',
    tracking_token: trackToken,
    file_expired: false,
    files: [
      {
        original_name: 'confidential-report.pdf',
        stored_name: fileName,
        storage_key: storageKey,
        page_count: 2,
        size_kb: 1
      }
    ],
    summary: {
      tracking_token: trackToken,
      file_privacy: {
        pin,
        unlocked_until: null,
        last_unlocked_by: null
      }
    },
    pricing_breakdown: { total_amount: 12 },
    payment: { method: 'cash', status: 'paid' },
    created_at: new Date().toISOString()
  });

  t.after(() => {
    activeSuperAdminSessions.delete(superToken);
    if (prevSuperToken === undefined) delete process.env.SUPER_ADMIN_TOKEN;
    else process.env.SUPER_ADMIN_TOKEN = prevSuperToken;
    try { localFileStorage.deleteObject(storageKey, fileName); } catch (_) {}
    store.orders = store.orders.filter(o => o.id !== orderId);
    store.persistOrders();
  });

  const app = makeTestApp();
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;

  // 1) Locked by default in Admin feed
  const adminHeaders = { 'Content-Type': 'application/json' };
  const adminDownloadLocked = await fetch(`${base}/api/admin/orders/${orderId}/files/0/download?inline=1`, { headers: adminHeaders });
  assert.equal(adminDownloadLocked.status, 403);
  const lockedJson = await adminDownloadLocked.json();
  assert.equal(lockedJson.code, 'CUSTOMER_FILE_LOCKED');

  // 2) Wrong PIN & malformed PIN rejected in Admin & SuperAdmin
  const badFormat = await fetch(`${base}/api/admin/orders/${orderId}/unlock-file`, {
    method: 'POST', headers: adminHeaders, body: JSON.stringify({ pin: '12a' })
  });
  assert.equal(badFormat.status, 400);

  const wrongPin = await fetch(`${base}/api/admin/orders/${orderId}/unlock-file`, {
    method: 'POST', headers: adminHeaders, body: JSON.stringify({ pin: '0000' })
  });
  assert.equal(wrongPin.status, 403);

  // 3) Admin Unlock with correct PIN -> streams PDF inline with no raw PIN leaked
  const adminUnlockOk = await fetch(`${base}/api/admin/orders/${orderId}/unlock-file`, {
    method: 'POST', headers: adminHeaders, body: JSON.stringify({ pin })
  });
  assert.equal(adminUnlockOk.status, 200);
  const adminUnlockJson = await adminUnlockOk.json();
  assert.equal(adminUnlockJson.data.file_access_unlocked, true);
  assert.equal(adminUnlockJson.data.summary?.file_privacy?.pin, undefined);

  const adminPreviewRes = await fetch(`${base}/api/admin/orders/${orderId}/files/0/download?inline=1`, { headers: adminHeaders });
  assert.equal(adminPreviewRes.status, 200);
  assert.equal(adminPreviewRes.headers.get('content-type'), 'application/pdf');
  const downloadedText = await adminPreviewRes.text();
  assert.match(downloadedText, /%PDF-1\.4/);

  // 4) Customer immediately revokes access -> SuperAdmin cannot preview until PIN is entered
  const revokeRes = await fetch(`${base}/api/orders/${orderId}/privacy-grant`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-track-token': trackToken },
    body: JSON.stringify({ action: 'revoke' })
  });
  assert.equal(revokeRes.status, 200);
  const revokeJson = await revokeRes.json();
  assert.equal(revokeJson.data.file_access_unlocked, false);
  assert.equal(revokeJson.data.file_access_pin, pin);

  const superHeaders = { Authorization: `Bearer ${superToken}`, 'Content-Type': 'application/json' };
  const superUnauth = await fetch(`${base}/api/super-admin/orders/${orderId}/files/0/download?inline=1`);
  assert.equal(superUnauth.status, 401);

  const superLocked = await fetch(`${base}/api/super-admin/orders/${orderId}/files/0/download?inline=1`, { headers: superHeaders });
  assert.equal(superLocked.status, 403);

  const superWrongPin = await fetch(`${base}/api/super-admin/orders/${orderId}/unlock-file`, {
    method: 'POST', headers: superHeaders, body: JSON.stringify({ pin: '1111' })
  });
  assert.equal(superWrongPin.status, 403);

  // 5) SuperAdmin unlocks with valid customer PIN -> inspect dashboard reflects unlocked & PDF streams cleanly
  const superUnlockOk = await fetch(`${base}/api/super-admin/orders/${orderId}/unlock-file`, {
    method: 'POST', headers: superHeaders, body: JSON.stringify({ pin })
  });
  assert.equal(superUnlockOk.status, 200);
  const superUnlockJson = await superUnlockOk.json();
  assert.equal(superUnlockJson.data.file_access_unlocked, true);

  const superPreviewRes = await fetch(`${base}/api/super-admin/orders/${orderId}/files/0/download?inline=1`, { headers: superHeaders });
  assert.equal(superPreviewRes.status, 200);
  assert.equal(superPreviewRes.headers.get('content-type'), 'application/pdf');
  const superPdfText = await superPreviewRes.text();
  assert.match(superPdfText, /%PDF-1\.4/);

  const inspectRes = await fetch(`${base}/api/super-admin/shops/${shopId}/dashboard`, { headers: superHeaders });
  assert.equal(inspectRes.status, 200);
  const inspectJson = await inspectRes.json();
  const inspectedOrder = inspectJson.data.orders.find(o => o.id === orderId);
  assert.equal(inspectedOrder.file_access_unlocked, true);
  assert.equal('storage_key' in inspectedOrder.files[0], false);

  // 6) Expired files return 410 Gone
  store.updateOrder(orderId, { file_expired: true });
  const expiredRes = await fetch(`${base}/api/super-admin/orders/${orderId}/files/0/download?inline=1`, { headers: superHeaders });
  assert.equal(expiredRes.status, 410);
});

test('Module Consistency: Stationery product order preserves ordered product items in Admin feed', async (t) => {
  const shopId = 'shop_smart_print';
  const orderId = `ORD-PROD-QA-${Date.now()}`;
  store.createOrder({
    id: orderId,
    order_number: 'PN-9099',
    shop_id: shopId,
    customer_name: 'Stationery Buyer',
    customer_phone: '9876543210',
    type: 'product_pickup',
    status: 'queued',
    files: [],
    products: [
      { id: 'prod_1', name: 'A4 Spiral Binding Cover Pair', category: 'Binding', price: 20, quantity: 2, subtotal: 40 },
      { id: 'prod_2', name: 'Classmate A4 Notebook', category: 'Notebooks', price: 55, quantity: 1, subtotal: 55 }
    ],
    pricing_breakdown: {
      total_amount: 95,
      products: [
        { id: 'prod_1', name: 'A4 Spiral Binding Cover Pair', category: 'Binding', price: 20, quantity: 2, subtotal: 40 },
        { id: 'prod_2', name: 'Classmate A4 Notebook', category: 'Notebooks', price: 55, quantity: 1, subtotal: 55 }
      ]
    },
    payment: { method: 'cash', status: 'pay_at_counter' },
    created_at: new Date().toISOString()
  });

  t.after(() => {
    store.orders = store.orders.filter(o => o.id !== orderId);
    store.persistOrders();
  });

  const app = makeTestApp();
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;

  const res = await fetch(`${base}/api/admin/orders`);
  assert.equal(res.status, 200);
  const json = await res.json();
  const order = json.data.find(o => o.id === orderId);
  assert.equal(order.type, 'product_pickup');
  assert.equal(order.products.length, 2);
  assert.deepEqual(order.products[0], {
    id: 'prod_1',
    name: 'A4 Spiral Binding Cover Pair',
    category: 'Binding',
    price: 20,
    quantity: 2,
    subtotal: 40
  });
  assert.equal(order.pricing_breakdown.total_amount, 95);
});
