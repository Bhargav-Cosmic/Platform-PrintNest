import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import http from 'http';
import express from 'express';

process.env.DATABASE_MODE = 'local';
process.env.PAYMENT_ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');
process.env.SUPER_ADMIN_TOKEN = process.env.SUPER_ADMIN_TOKEN || 'super_test_secret_token_for_suite';

const { store } = await import('../data/store.js');
const { localFileStorage } = await import('../services/storage/localFileStorage.js');
const { encryptPaymentSecret, decryptPaymentSecret } = await import('../services/paymentCrypto.js');
const { RazorpayProvider } = await import('../services/payments/razorpayProvider.js');
const { paymentRepository, sanitizePaymentConfigForAdmin, getShopPublicPaymentSummary } = await import('../services/payments/paymentRepository.js');
const { createPaymentService } = await import('../services/payments/paymentService.js');
const { default: ordersRouter, buildCanonicalOrderQuoteContext, finalizeCanonicalOrderCreation } = await import('../routes/orders.js');
const { default: adminRouter } = await import('../routes/admin.js');
const { createPaymentsRouter } = await import('../routes/payments.js');
const { createWebhooksRouter } = await import('../routes/webhooks.js');
const { default: shopsRouter } = await import('../routes/shops.js');
const { default: superAdminRouter } = await import('../routes/superAdmin.js');
const { SUPER_ADMIN_SESSION_TTL_MS, activeSuperAdminSessions } = await import('../middleware/platformAdmin.js');

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1')), '../..');
const PAYMENTS_JSON = path.join(ROOT, 'server/data/payments.json');
const ACCOUNTS_JSON = path.join(ROOT, 'server/data/accounts.json');

// Snapshot local data files so tests leave zero dirty state
const backupPayments = fs.existsSync(PAYMENTS_JSON) ? fs.readFileSync(PAYMENTS_JSON, 'utf8') : null;
const SHOPS_JSON = path.join(ROOT, 'server/data/shops.json');
const ORDERS_JSON = path.join(ROOT, 'server/data/orders.json');
const backupShops = fs.existsSync(SHOPS_JSON) ? fs.readFileSync(SHOPS_JSON, 'utf8') : null;
const backupOrders = fs.existsSync(ORDERS_JSON) ? fs.readFileSync(ORDERS_JSON, 'utf8') : null;
const backupAccounts = fs.existsSync(ACCOUNTS_JSON) ? fs.readFileSync(ACCOUNTS_JSON, 'utf8') : null;
const createdTestTempFiles = [];

function createMockFetch() {
  const createdOrders = [];
  const refundRequests = [];
  const validPairs = new Map([
    ['rzp_test_SHOPA111111:sec_test_shopA_111', { mode: 'test', ordersPrefix: 'order_shopA_' }],
    ['rzp_test_SHOPB222222:sec_test_shopB_222', { mode: 'test', ordersPrefix: 'order_shopB_' }],
    ['rzp_test_SHOPAROTATED9:sec_test_shopA_NEW999', { mode: 'test', ordersPrefix: 'order_shopA_rot_' }],
    ['rzp_live_SHOPBLIVE99:sec_live_shopB_999', { mode: 'live', ordersPrefix: 'order_shopB_live_' }]
  ]);
  const paymentStatuses = new Map();

  const fetchImpl = async (url, opts = {}) => {
    const authHeader = opts.headers?.Authorization || '';
    const decoded = authHeader.startsWith('Basic ')
      ? Buffer.from(authHeader.slice(6), 'base64').toString('utf8')
      : '';
    const pairInfo = validPairs.get(decoded);

    if (!pairInfo) {
      return {
        ok: false,
        status: 401,
        text: async () => JSON.stringify({ error: { code: 'BAD_REQUEST_ERROR', description: 'Authentication failed' } })
      };
    }

    const endpoint = String(url).replace('https://api.razorpay.com/v1', '');
    if (opts.method === 'GET' && endpoint.startsWith('/orders')) {
      return { ok: true, status: 200, text: async () => JSON.stringify({ entity: 'collection', count: 0, items: [] }) };
    }
    if (opts.method === 'POST' && endpoint === '/orders') {
      const body = JSON.parse(opts.body || '{}');
      const orderId = `${pairInfo.ordersPrefix}${createdOrders.length + 1}`;
      const rec = { id: orderId, amount: body.amount, currency: body.currency, receipt: body.receipt, keyIdUsed: decoded.split(':')[0] };
      createdOrders.push(rec);
      return { ok: true, status: 200, text: async () => JSON.stringify(rec) };
    }
    if (opts.method === 'GET' && endpoint.startsWith('/payments/')) {
      const payId = decodeURIComponent(endpoint.slice('/payments/'.length));
      const override = paymentStatuses.get(payId) || {};
      const matchOrder = createdOrders[createdOrders.length - 1];
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          id: payId,
          order_id: override.order_id || matchOrder?.id,
          amount: override.amount ?? matchOrder?.amount,
          currency: override.currency || 'INR',
          status: override.status || 'captured',
          method: override.method || 'upi',
          error_description: override.error_description || null
        })
      };
    }
    if (opts.method === 'POST' && /\/payments\/.+\/refund$/.test(endpoint)) {
      const body = JSON.parse(opts.body || '{}');
      const payId = endpoint.split('/')[2];
      const refRec = { id: `rfnd_${refundRequests.length + 1}`, payment_id: payId, amount: body.amount || 0, status: 'processed' };
      refundRequests.push({ ...refRec, keyIdUsed: decoded.split(':')[0] });
      return { ok: true, status: 200, text: async () => JSON.stringify(refRec) };
    }

    return { ok: false, status: 404, text: async () => JSON.stringify({ error: { description: 'Not found' } }) };
  };

  return { fetchImpl, createdOrders, refundRequests, paymentStatuses };
}

function createTempUploadedPdf(name = 'sample.pdf') {
  const fileName = `doc_test_${Date.now()}_${Math.random().toString(36).slice(2, 6)}_${name}`;
  const fullPath = localFileStorage.getPath(`temporary/${fileName}`);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, '%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n', 'utf8');
  createdTestTempFiles.push(fileName);
  return fileName;
}

function signRazorpayCheckout(orderId, paymentId, secret) {
  return crypto.createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex');
}

function signRazorpayWebhook(rawBody, secret) {
  return crypto.createHmac('sha256', secret).update(Buffer.from(rawBody, 'utf8')).digest('hex');
}

function buildTestServer(paymentService, emittedEvents = []) {
  const app = express();
  const fakeIo = {
    to(room) {
      return {
        emit(event, payload) {
          emittedEvents.push({ room, event, payload });
        }
      };
    }
  };
  app.set('io', fakeIo);
  app.use('/api/webhooks', createWebhooksRouter(paymentService));
  app.use(express.json());
  app.use('/api/orders', ordersRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api/payments', createPaymentsRouter(paymentService));
  app.use('/api/shops', shopsRouter);
  app.use('/api/super-admin', superAdminRouter);
  return app;
}

async function reqJson(baseUrl, method, route, { body = null, headers = {}, rawBody = null } = {}) {
  const resp = await fetch(`${baseUrl}${route}`, {
    method,
    headers: rawBody
      ? { 'Content-Type': 'application/json', ...headers }
      : { 'Content-Type': 'application/json', ...headers },
    body: rawBody !== null ? rawBody : (body !== null ? JSON.stringify(body) : undefined)
  });
  const data = await resp.json();
  return { status: resp.status, data };
}

test('Multi-Shop Payment System — End-to-End Test Suite (15 Mandatory Scenarios)', async (t) => {
  // Ensure clean isolated shops & state for test run
  paymentRepository.state = { configs: [], connections: [], transactions: [], webhook_events: [], refunds: [], audit_logs: [] };

  const shopA = store.getShopById('shop_smart_print');
  assert.ok(shopA, 'shop_smart_print must exist');
  shopA.subscription_plan = 'Starter'; // 0.1% commission
  shopA.subscription_status = 'active';

  let shopB = store.getShopById('shop_test_b');
  if (!shopB) {
    shopB = store.createShop({
      ...structuredClone(shopA),
      id: 'shop_test_b',
      name: 'Shop B Campus Print',
      slug: 'shop-b-campus',
      email: 'shopb@example.com',
      subscription_plan: 'Growth', // 0% commission
      subscription_status: 'active',
      agent_token: 'pn_agent_shopb_test_token'
    });
  }

  // Create authenticated shop admin sessions
  const { default: authRouter } = await import('../routes/auth.js');
  // Use /api/auth/register or register test session tokens directly on auth module via HTTP login isn't needed if we register shopB or sign in shopA:
  const appWithAuth = express();
  appWithAuth.use(express.json());
  appWithAuth.use('/api/auth', authRouter);
  const authSrv = http.createServer(appWithAuth);
  await new Promise(r => authSrv.listen(0, '127.0.0.1', r));
  const authUrl = `http://127.0.0.1:${authSrv.address().port}`;

  const loginA = await reqJson(authUrl, 'POST', '/api/auth/login', {
    body: { email: 'admin@smartprint.com', password: 'Password@123' }
  });
  assert.equal(loginA.status, 200);
  const tokenA = loginA.data.data.session_token;

  const regEmailB = `shopb_owner_${Date.now()}@example.com`;
  const regB = await reqJson(authUrl, 'POST', '/api/auth/register', {
    body: {
      shop_name: 'Shop B Payment Store',
      owner_name: 'Shop B Owner',
      email: regEmailB,
      phone: '9876501234',
      password: `Kite!River#${crypto.randomBytes(5).toString('hex')}@Mint!`
    }
  });
  assert.equal(regB.status, 201, `Expected 201 on register, got ${regB.status}: ${JSON.stringify(regB.data)}`);
  const shopBId = regB.data.data.shop.id;
  const shopBSlug = regB.data.data.shop.slug;
  const tokenB = regB.data.data.session_token;
  // Make shopB Growth plan for 0% commission vs Shop A Starter 0.1%
  store.updateShop(shopBId, { subscription_plan: 'Growth', subscription_status: 'active' });
  await new Promise(r => authSrv.close(r));

  const mock = createMockFetch();
  const emittedEvents = [];
  const provider = new RazorpayProvider({ fetchImpl: mock.fetchImpl });
  const paymentService = createPaymentService({
    provider,
    repo: paymentRepository,
    orderCtxBuilder: buildCanonicalOrderQuoteContext,
    orderFinalizer: finalizeCanonicalOrderCreation
  });

  const app = buildTestServer(paymentService, emittedEvents);
  const srv = http.createServer(app);
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const baseUrl = `http://127.0.0.1:${srv.address().port}`;

  const superToken = `sup_test_${crypto.randomBytes(12).toString('hex')}`;
  activeSuperAdminSessions.set(superToken, Date.now() + SUPER_ADMIN_SESSION_TTL_MS);

  t.after(async () => {
    activeSuperAdminSessions.delete(superToken);
    await new Promise(r => srv.close(r));
    for (const f of createdTestTempFiles) {
      try { localFileStorage.deleteObject(`temporary/${f}`); } catch (_) {}
      try { localFileStorage.deleteObject(`processing/${f}`); } catch (_) {}
    }
    if (backupPayments !== null) fs.writeFileSync(PAYMENTS_JSON, backupPayments, 'utf8');
    else if (fs.existsSync(PAYMENTS_JSON)) fs.unlinkSync(PAYMENTS_JSON);
    if (backupShops !== null) fs.writeFileSync(SHOPS_JSON, backupShops, 'utf8');
    if (backupOrders !== null) fs.writeFileSync(ORDERS_JSON, backupOrders, 'utf8');
    if (backupAccounts !== null) fs.writeFileSync(ACCOUNTS_JSON, backupAccounts, 'utf8');
    paymentRepository.reloadFromDisk();
    store.reload?.();
  });

  // 1. Encryption at rest sanity check
  await t.test('0. Encryption at rest uses AES-256-GCM ciphertext and never stores plaintext', () => {
    const enc = encryptPaymentSecret('sec_test_shopA_111');
    assert.ok(enc.startsWith('v1:'), 'Expected versioned AES-256-GCM payload');
    assert.ok(!enc.includes('sec_test_shopA_111'));
    assert.equal(decryptPaymentSecret(enc), 'sec_test_shopA_111');
  });

  // 2. Test 1 & 2: Shop A and Shop B configure completely separate Test Mode Razorpay credentials & never leak secrets
  await t.test('1. Shop A & Shop B save isolated Razorpay Test credentials and test connections cleanly', async () => {
    const testA = await reqJson(baseUrl, 'POST', '/api/payments/admin/test-connection', {
      headers: { Authorization: `Bearer ${tokenA}` },
      body: {
        shop_id: shopA.id,
        mode: 'test',
        key_id: 'rzp_test_SHOPA111111',
        key_secret: 'sec_test_shopA_111',
        webhook_secret: 'whsec_test_shopA_111'
      }
    });
    assert.equal(testA.status, 200);
    assert.equal(testA.data.data.connected, true);

    const saveA = await reqJson(baseUrl, 'PUT', '/api/payments/admin/config', {
      headers: { Authorization: `Bearer ${tokenA}` },
      body: {
        shop_id: shopA.id,
        active_mode: 'test',
        pay_online_enabled: true,
        pay_at_counter_enabled: true
      }
    });
    assert.equal(saveA.status, 200);
    assert.equal(saveA.data.data.config.pay_online_enabled, true);
    assert.equal(JSON.stringify(saveA.data).includes('sec_test_shopA_111'), false, 'Secret must NEVER appear in admin JSON response');
    assert.equal(JSON.stringify(saveA.data).includes('whsec_test_shopA_111'), false, 'Webhook secret must NEVER appear in admin JSON response');

    // Shop B connects its own credentials
    const testB = await reqJson(baseUrl, 'POST', '/api/payments/admin/test-connection', {
      headers: { Authorization: `Bearer ${tokenB}` },
      body: {
        shop_id: shopBId,
        mode: 'test',
        key_id: 'rzp_test_SHOPB222222',
        key_secret: 'sec_test_shopB_222',
        webhook_secret: 'whsec_test_shopB_222'
      }
    });
    assert.equal(testB.status, 200);
    assert.equal(testB.data.data.connected, true);

    const saveB = await reqJson(baseUrl, 'PUT', '/api/payments/admin/config', {
      headers: { Authorization: `Bearer ${tokenB}` },
      body: { shop_id: shopBId, active_mode: 'test', pay_online_enabled: true, pay_at_counter_enabled: true }
    });
    assert.equal(saveB.status, 200);

    // Public shop endpoints must expose ONLY keyId and never secrets
    const pubA = await reqJson(baseUrl, 'GET', `/api/shops/${shopA.slug}`);
    assert.equal(pubA.status, 200);
    assert.equal(pubA.data.data.payment_gateway.razorpay_key_id, 'rzp_test_SHOPA111111');
    assert.equal(JSON.stringify(pubA.data).includes('sec_test_'), false);
  });

  // 3. Invalid credentials rejection
  await t.test('2. Invalid credentials fail connection check and block enabling online payments', async () => {
    const badRes = await reqJson(baseUrl, 'POST', '/api/payments/admin/test-connection', {
      headers: { Authorization: `Bearer ${tokenB}` },
      body: {
        shop_id: shopBId,
        mode: 'test',
        key_id: 'rzp_test_INVALID999',
        key_secret: 'wrong_secret'
      }
    });
    assert.equal(badRes.status, 200);
    assert.equal(badRes.data.data.connected, false);
    assert.equal(badRes.data.data.status, 'invalid_credentials');

    const enableAttempt = await reqJson(baseUrl, 'PUT', '/api/payments/admin/config', {
      headers: { Authorization: `Bearer ${tokenB}` },
      body: { shop_id: shopBId, active_mode: 'test', pay_online_enabled: true }
    });
    assert.equal(enableAttempt.status, 400);

    // Restore valid Shop B credentials
    await reqJson(baseUrl, 'POST', '/api/payments/admin/test-connection', {
      headers: { Authorization: `Bearer ${tokenB}` },
      body: {
        shop_id: shopBId,
        mode: 'test',
        key_id: 'rzp_test_SHOPB222222',
        key_secret: 'sec_test_shopB_222',
        webhook_secret: 'whsec_test_shopB_222'
      }
    });
    await reqJson(baseUrl, 'PUT', '/api/payments/admin/config', {
      headers: { Authorization: `Bearer ${tokenB}` },
      body: { shop_id: shopBId, active_mode: 'test', pay_online_enabled: true }
    });
  });

  let orderA = null;
  let paymentAId = 'pay_test_shopA_001';
  let orderB = null;
  let paymentBId = 'pay_test_shopB_001';

  // 4. Multi-shop checkout order creation uses strictly each shop's own key & does NOT dispatch print before payment
  await t.test('3. Shop A & Shop B checkouts use their own credentials and withhold agent print dispatch before payment', async () => {
    emittedEvents.length = 0;

    const fileA = createTempUploadedPdf('docA.pdf');
    const cA = await reqJson(baseUrl, 'POST', '/api/payments/checkout/create-order', {
      body: {
        shopId: shopA.id,
        shopSlug: shopA.slug,
        customer_name: 'Alice',
        customer_phone: '9999911111',
        files: [{ storedName: fileA, originalName: 'docA.pdf', pages: 3, settings: { color: 'bw', copies: 2 } }]
      }
    });
    assert.equal(cA.status, 201);
    assert.equal(cA.data.keyId, 'rzp_test_SHOPA111111');
    assert.ok(cA.data.razorpayOrderId.startsWith('order_shopA_'));
    orderA = cA.data;

    // Must NOT emit NEW_PRINT_JOB for unpaid order!
    assert.equal(emittedEvents.filter(e => e.event === 'NEW_PRINT_JOB').length, 0);

    const fileB = createTempUploadedPdf('docB.pdf');
    const cB = await reqJson(baseUrl, 'POST', '/api/payments/checkout/create-order', {
      body: {
        shopId: shopBId,
        shopSlug: shopBSlug,
        customer_name: 'Bob',
        customer_phone: '9999922222',
        files: [{ storedName: fileB, originalName: 'docB.pdf', pages: 2, settings: { color: 'color', copies: 1 } }]
      }
    });
    assert.equal(cB.status, 201);
    assert.equal(cB.data.keyId, 'rzp_test_SHOPB222222');
    assert.ok(cB.data.razorpayOrderId.startsWith('order_shopB_'));
    orderB = cB.data;

    assert.equal(emittedEvents.filter(e => e.event === 'NEW_PRINT_JOB').length, 0);
  });

  // 5. Invalid checkout signature rejected & cross-tenant order check rejected
  await t.test('4. Invalid checkout signature is rejected and never releases print job', async () => {
    emittedEvents.length = 0;
    const badVerify = await reqJson(baseUrl, 'POST', '/api/payments/checkout/verify', {
      body: {
        orderId: orderA.orderId,
        shopId: shopA.id,
        razorpay_order_id: orderA.razorpayOrderId,
        razorpay_payment_id: paymentAId,
        razorpay_signature: 'deadbeef_tampered_signature'
      }
    });
    assert.equal(badVerify.status, 400);
    assert.equal(emittedEvents.filter(e => e.event === 'NEW_PRINT_JOB').length, 0);

    // Signing Shop A order with Shop B's secret must also fail!
    const wrongTenantSig = signRazorpayCheckout(orderA.razorpayOrderId, paymentAId, 'sec_test_shopB_222');
    const crossVerify = await reqJson(baseUrl, 'POST', '/api/payments/checkout/verify', {
      body: {
        orderId: orderA.orderId,
        shopId: shopA.id,
        razorpay_order_id: orderA.razorpayOrderId,
        razorpay_payment_id: paymentAId,
        razorpay_signature: wrongTenantSig
      }
    });
    assert.equal(crossVerify.status, 400);
    assert.equal(emittedEvents.filter(e => e.event === 'NEW_PRINT_JOB').length, 0);
  });

  // 6. Valid checkout verification releases print ONCE + Shop A webhook signature
  await t.test('5. Valid checkout verification releases print ONCE to Shop A agent room', async () => {
    emittedEvents.length = 0;
    mock.paymentStatuses.set(paymentAId, {
      order_id: orderA.razorpayOrderId,
      amount: orderA.amountPaise,
      currency: 'INR',
      status: 'captured',
      method: 'upi'
    });

    const sigA = signRazorpayCheckout(orderA.razorpayOrderId, paymentAId, 'sec_test_shopA_111');
    const verifyRes = await reqJson(baseUrl, 'POST', '/api/payments/checkout/verify', {
      body: {
        orderId: orderA.orderId,
        shopId: shopA.id,
        razorpay_order_id: orderA.razorpayOrderId,
        razorpay_payment_id: paymentAId,
        razorpay_signature: sigA
      }
    });
    assert.equal(verifyRes.status, 200);
    assert.equal(verifyRes.data.paymentStatus, 'paid');
    assert.equal(verifyRes.data.dispatchedNow, true);

    const printEvents = emittedEvents.filter(e => e.event === 'NEW_PRINT_JOB');
    assert.equal(printEvents.length, 1);
    assert.equal(printEvents[0].room, `agent_${shopA.id}`);

    // Repeating verify must NOT dispatch twice
    const replayRes = await reqJson(baseUrl, 'POST', '/api/payments/checkout/verify', {
      body: {
        orderId: orderA.orderId,
        shopId: shopA.id,
        razorpay_order_id: orderA.razorpayOrderId,
        razorpay_payment_id: paymentAId,
        razorpay_signature: sigA
      }
    });
    assert.equal(replayRes.status, 200);
    assert.equal(replayRes.data.dispatchedNow, false);
    assert.equal(emittedEvents.filter(e => e.event === 'NEW_PRINT_JOB').length, 1);
  });

  // 7. Webhook verification (invalid rejected, valid captured on Shop B, duplicate ignored cleanly)
  await t.test('6. Raw webhook rejects invalid signature, processes valid Shop B capture, and deduplicates replays', async () => {
    emittedEvents.length = 0;
    const rawEventB = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: paymentBId,
            order_id: orderB.razorpayOrderId,
            amount: orderB.amountPaise,
            currency: 'INR',
            status: 'captured',
            method: 'upi'
          }
        }
      }
    });

    // Invalid signature -> 400 & no print
    const badWh = await reqJson(baseUrl, 'POST', `/api/webhooks/razorpay/${shopBId}`, {
      rawBody: rawEventB,
      headers: { 'x-razorpay-signature': 'invalid_sig', 'x-razorpay-event-id': 'evt_shopB_001' }
    });
    assert.equal(badWh.status, 400);
    assert.equal(emittedEvents.filter(e => e.event === 'NEW_PRINT_JOB').length, 0);

    // Valid Shop B webhook signature -> 200 & dispatches Shop B print ONCE
    const sigB = signRazorpayWebhook(rawEventB, 'whsec_test_shopB_222');
    const okWh = await reqJson(baseUrl, 'POST', `/api/webhooks/razorpay/${shopBId}`, {
      rawBody: rawEventB,
      headers: { 'x-razorpay-signature': sigB, 'x-razorpay-event-id': 'evt_shopB_001' }
    });
    assert.equal(okWh.status, 200);
    assert.equal(okWh.data.duplicate, false);
    assert.equal(okWh.data.dispatchedNow, true);

    const printEvents = emittedEvents.filter(e => e.event === 'NEW_PRINT_JOB');
    assert.equal(printEvents.length, 1);
    assert.equal(printEvents[0].room, `agent_${shopBId}`);

    // Duplicate webhook replay -> 200 duplicate:true & NO second print dispatch
    const dupWh = await reqJson(baseUrl, 'POST', `/api/webhooks/razorpay/${shopBId}`, {
      rawBody: rawEventB,
      headers: { 'x-razorpay-signature': sigB, 'x-razorpay-event-id': 'evt_shopB_001' }
    });
    assert.equal(dupWh.status, 200);
    assert.equal(dupWh.data.duplicate, true);
    assert.equal(emittedEvents.filter(e => e.event === 'NEW_PRINT_JOB').length, 1);
  });

  // 8. Failed payment NEVER releases print job
  await t.test('7. Failed Razorpay payment marks failed and never dispatches to agent', async () => {
    emittedEvents.length = 0;
    const fileFail = createTempUploadedPdf('fail.pdf');
    const cFail = await reqJson(baseUrl, 'POST', '/api/payments/checkout/create-order', {
      body: {
        shopId: shopA.id,
        shopSlug: shopA.slug,
        customer_name: 'FailUser',
        files: [{ storedName: fileFail, originalName: 'fail.pdf', pages: 1, settings: { color: 'bw', copies: 1 } }]
      }
    });
    assert.equal(cFail.status, 201);

    const failPayId = 'pay_fail_001';
    const rawFail = JSON.stringify({
      event: 'payment.failed',
      payload: {
        payment: {
          entity: {
            id: failPayId,
            order_id: cFail.data.razorpayOrderId,
            amount: cFail.data.amountPaise,
            currency: 'INR',
            status: 'failed',
            error_description: 'UPI collect expired'
          }
        }
      }
    });
    const whRes = await reqJson(baseUrl, 'POST', `/api/webhooks/razorpay/${shopA.id}`, {
      rawBody: rawFail,
      headers: { 'x-razorpay-signature': signRazorpayWebhook(rawFail, 'whsec_test_shopA_111'), 'x-razorpay-event-id': 'evt_fail_1' }
    });
    assert.equal(whRes.status, 200);
    assert.equal(store.getOrderById(cFail.data.orderId).payment.status, 'failed');
    assert.equal(emittedEvents.filter(e => e.event === 'NEW_PRINT_JOB').length, 0);
  });

  // 9. Cross-tenant isolation: Shop A cannot read/modify/refund Shop B transactions
  await t.test('8. Strict multi-tenant isolation blocks cross-shop config & refund access', async () => {
    const crossCfg = await reqJson(baseUrl, 'GET', `/api/payments/admin/config?shop_id=${shopBId}`, {
      headers: { Authorization: `Bearer ${tokenA}` }
    });
    assert.equal(crossCfg.status, 403);

    const txB = paymentRepository.findTransactionByOrderId(orderB.orderId);
    const crossRefund = await reqJson(baseUrl, 'POST', '/api/payments/admin/refunds', {
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { shop_id: shopA.id, transactionId: txB.id, reason: 'Cross tenant attack' }
    });
    assert.equal(crossRefund.status, 403);
  });

  // 10. Refund accuracy + commission ledger + Super Admin secret isolation
  await t.test('9. Refunds update ledger & Super Admin sees commission reports with zero secrets', async () => {
    const txA = paymentRepository.findTransactionByOrderId(orderA.orderId);
    assert.ok(txA);
    assert.equal(txA.platform_commission_rate, 0.1, 'Starter plan commission should be 0.1%');

    const refRes = await reqJson(baseUrl, 'POST', '/api/payments/admin/refunds', {
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { shop_id: shopA.id, transactionId: txA.id, amountPaise: txA.amount_paise, reason: 'Paper jam refund' }
    });
    assert.equal(refRes.status, 201);
    assert.equal(refRes.data.data.transaction.status, 'refunded');
    assert.equal(store.getOrderById(orderA.orderId).payment.refund_status, 'refunded');

    const superRes = await reqJson(baseUrl, 'GET', '/api/super-admin/payments/overview', {
      headers: { Authorization: `Bearer ${superToken}` }
    });
    assert.equal(superRes.status, 200);
    assert.ok(superRes.data.data.metrics.captured_count >= 1);
    assert.equal(superRes.data.data.metrics.refund_count, 1);
    const serialized = JSON.stringify(superRes.data);
    assert.equal(serialized.includes('sec_test_shopA_111'), false);
    assert.equal(serialized.includes('sec_test_shopB_222'), false);
    assert.equal(serialized.includes('whsec_test_shop'), false);
  });

  // 11. Credential rotation & persistence across repository reload without secret leakage
  await t.test('10. Credential rotation and reload from disk preserve encrypted credentials', async () => {
    const rot = await reqJson(baseUrl, 'POST', '/api/payments/admin/test-connection', {
      headers: { Authorization: `Bearer ${tokenA}` },
      body: {
        shop_id: shopA.id,
        mode: 'test',
        key_id: 'rzp_test_SHOPAROTATED9',
        key_secret: 'sec_test_shopA_NEW999'
      }
    });
    assert.equal(rot.status, 200);
    assert.equal(rot.data.data.connected, true);

    paymentRepository.reloadFromDisk();
    const afterReload = paymentRepository.getConfigSync(shopA.id);
    assert.equal(afterReload.test_key_id, 'rzp_test_SHOPAROTATED9');
    const creds = paymentRepository.getDecryptedCredentials(shopA.id, 'test');
    assert.equal(creds.keySecret, 'sec_test_shopA_NEW999');
  });

  // 12. Disconnecting gateway disables online checkout cleanly while Pay at Counter keeps working!
  await t.test('11. Disconnected gateway blocks online checkout while Pay at Counter remains available', async () => {
    const disc = await reqJson(baseUrl, 'POST', '/api/payments/admin/disconnect', {
      headers: { Authorization: `Bearer ${tokenB}` },
      body: { shop_id: shopBId, mode: 'test' }
    });
    assert.equal(disc.status, 200);
    assert.equal(disc.data.data.config.pay_online_enabled, false);
    assert.equal(disc.data.data.config.pay_at_counter_enabled, true);

    const pubB = getShopPublicPaymentSummary(shopBId);
    assert.equal(pubB.pay_online_enabled, false);
    assert.equal(pubB.pay_at_counter_enabled, true);

    const fileBlocked = createTempUploadedPdf('blocked.pdf');
    const onlineBlocked = await reqJson(baseUrl, 'POST', '/api/payments/checkout/create-order', {
      body: {
        shopId: shopBId,
        shopSlug: shopBSlug,
        files: [{ storedName: fileBlocked, originalName: 'blocked.pdf', pages: 1, settings: { color: 'bw', copies: 1 } }]
      }
    });
    assert.equal(onlineBlocked.status, 409);

    // Pay at Counter STILL works on Shop B even though Razorpay is disconnected!
    emittedEvents.length = 0;
    const fileCounter = createTempUploadedPdf('counter.pdf');
    const cashOrder = await reqJson(baseUrl, 'POST', '/api/orders', {
      body: {
        shopId: shopBId,
        shopSlug: shopBSlug,
        customer_name: 'WalkInCounter',
        paymentMethod: 'cash',
        files: [{ storedName: fileCounter, originalName: 'counter.pdf', pages: 2, settings: { color: 'bw', copies: 1 } }]
      }
    });
    assert.equal(cashOrder.status, 201);
    assert.equal(cashOrder.data.paymentStatus, 'pay_at_counter');
    assert.equal(emittedEvents.filter(e => e.event === 'NEW_PRINT_JOB').length, 0, 'Cash order waits until counter payment collected');
  });

  // 13. Black-box: Guest tracks live order status WITHOUT customer login using trackingToken
  await t.test('12. Guest order tracking loads without login via trackingToken & enforces shop isolation', async () => {
    const noLoginTrack = await reqJson(baseUrl, 'GET', `/api/orders/${orderA.orderId}/track?token=${encodeURIComponent(orderA.trackingToken)}&shopSlug=${encodeURIComponent(shopA.slug)}`);
    assert.equal(noLoginTrack.status, 200);
    assert.equal(noLoginTrack.data.success, true);
    assert.equal(noLoginTrack.data.data.id, orderA.orderId);

    // Cross-shop tracking attempt returns 404
    const crossTrack = await reqJson(baseUrl, 'GET', `/api/orders/${orderA.orderId}/track?token=${encodeURIComponent(orderA.trackingToken)}&shopSlug=${encodeURIComponent(shopBSlug)}`);
    assert.equal(crossTrack.status, 404);

    // Tampered tracking token without login returns 403
    const badTrack = await reqJson(baseUrl, 'GET', `/api/orders/${orderA.orderId}/track?token=tampered_tok&shopSlug=${encodeURIComponent(shopA.slug)}`);
    assert.equal(badTrack.status, 403);
  });

  // 14. Black-box & White-box: Client cannot tamper total/amountPaise during online checkout
  await t.test('13. Checkout ignores client-tampered total/amountPaise and enforces server canonical pricing', async () => {
    const fileTamper = createTempUploadedPdf('tamper.pdf');
    const res = await reqJson(baseUrl, 'POST', '/api/payments/checkout/create-order', {
      body: {
        shopId: shopA.id,
        shopSlug: shopA.slug,
        amount: 0.01,
        amountPaise: 1,
        total: 1,
        files: [{ storedName: fileTamper, originalName: 'tamper.pdf', pages: 5, settings: { color: 'color', copies: 2 } }]
      }
    });
    assert.equal(res.status, 201);
    assert.ok(res.data.amountPaise > 100, `Expected canonical paise > 100, got ${res.data.amountPaise}`);
  });

  // 15. White-box: Partial refund keeps tx partially_refunded & over-refund is rejected
  await t.test('14. Partial refund updates ledger accurately and blocks over-refunding', async () => {
    const txB = paymentRepository.findTransactionByOrderId(orderB.orderId);
    assert.ok(txB);
    const halfPaise = Math.max(100, Math.floor(txB.amount_paise / 2));

    // Reconnect Shop B for refund authorization (using valid test credentials for that tx mode)
    await reqJson(baseUrl, 'POST', '/api/payments/admin/test-connection', {
      headers: { Authorization: `Bearer ${tokenB}` },
      body: { shop_id: shopBId, mode: 'test', key_id: 'rzp_test_SHOPB222222', key_secret: 'sec_test_shopB_222' }
    });

    const partial = await reqJson(baseUrl, 'POST', '/api/payments/admin/refunds', {
      headers: { Authorization: `Bearer ${tokenB}` },
      body: { shop_id: shopBId, transactionId: txB.id, amountPaise: halfPaise, reason: 'Partial print defect' }
    });
    assert.equal(partial.status, 201);
    assert.equal(partial.data.data.transaction.status, 'partially_refunded');

    // Attempt over-refund beyond remaining balance -> 400
    const over = await reqJson(baseUrl, 'POST', '/api/payments/admin/refunds', {
      headers: { Authorization: `Bearer ${tokenB}` },
      body: { shop_id: shopBId, transactionId: txB.id, amountPaise: txB.amount_paise, reason: 'Excess refund' }
    });
    assert.equal(over.status, 400);
  });

  // 16. Live Mode activation strictly requires Key ID, Key Secret, Webhook Secret, and passing connection test
  await t.test('15. Live mode blocks enabling online payments if webhook secret is missing', async () => {
    const testLiveNoWh = await reqJson(baseUrl, 'POST', '/api/payments/admin/test-connection', {
      headers: { Authorization: `Bearer ${tokenB}` },
      body: {
        shop_id: shopBId,
        mode: 'live',
        key_id: 'rzp_live_SHOPBLIVE99',
        key_secret: 'sec_live_shopB_999'
      }
    });
    assert.equal(testLiveNoWh.status, 200);
    assert.equal(testLiveNoWh.data.data.connected, true);

    const activateMissingWh = await reqJson(baseUrl, 'PUT', '/api/payments/admin/config', {
      headers: { Authorization: `Bearer ${tokenB}` },
      body: { shop_id: shopBId, active_mode: 'live', pay_online_enabled: true }
    });
    assert.equal(activateMissingWh.status, 400);
    assert.match(activateMissingWh.data.message, /Webhook Secret/i);

    const activateWithWh = await reqJson(baseUrl, 'PUT', '/api/payments/admin/config', {
      headers: { Authorization: `Bearer ${tokenB}` },
      body: {
        shop_id: shopBId,
        active_mode: 'live',
        mode: 'live',
        webhook_secret: 'whsec_live_shopB_999',
        pay_online_enabled: true
      }
    });
    assert.equal(activateWithWh.status, 200);
    assert.equal(activateWithWh.data.data.config.pay_online_enabled, true);
  });
});
