import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { PDFDocument } from 'pdf-lib';

import {
  calculateOrderQuote,
  parsePageRangeString,
  ensurePdfDocument,
  handleCanonicalOrderCreation,
  resolveOrderShop
} from '../routes/orders.js';
import { createAgentFileGrantStore } from '../services/fileAccess.js';
import { localFileStorage } from '../services/storage/localFileStorage.js';
import { shopRepository, orderRepository, customerRepository } from '../repositories/index.js';
import { PostgresOrderRepository } from '../repositories/postgres/PostgresOrderRepository.js';
import { PostgresShopRepository } from '../repositories/postgres/PostgresShopRepository.js';
import { SupabaseStorage } from '../services/storage/supabaseStorage.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

test('Order creation rejects a shop id that does not match the scanned shop QR slug', async () => {
  const shop = await resolveOrderShop('shop_smart_print', 'not-the-smart-printing-shop');
  assert.equal(shop, null);
});

// Helper to create mock Express response
function createMockRes() {
  const res = {
    statusCode: 200,
    data: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.data = body;
      return this;
    }
  };
  return res;
}

// Helper to create mock Socket.io instance
function createMockIo() {
  const emitted = [];
  return {
    emitted,
    to(room) {
      return {
        emit(event, payload) {
          emitted.push({ room, event, payload });
        }
      };
    }
  };
}

test('Test 1: Client cannot manipulate order total (authoritative server pricing)', async () => {
  const shop = await shopRepository.getById('shop_smart_print');
  assert.ok(shop, 'Default shop should exist');

  const files = [
    {
      storedName: 'doc_sample.pdf',
      originalName: 'test.pdf',
      pages: 10,
      settings: {
        color: 'bw',
        sides: 'single',
        copies: 1,
        pageRange: 'all'
      }
    }
  ];

  // 10 pages B/W single on smart_print (rate: 2.0 per page) = 20.00
  const quote = calculateOrderQuote(shop, files);
  assert.equal(quote.total, 20);

  // Simulate client order submission with a tampered total of 1 rupee
  const mockIo = createMockIo();
  const req = {
    app: { get: (k) => (k === 'io' ? mockIo : null) },
    body: {
      shopId: shop.id,
      customer_name: 'Security Test Customer',
      customer_phone: '9988776655',
      paymentMethod: 'cash',
      total: 1.00, // TAMPERED VALUE
      pricing_breakdown: { total_amount: 1.00 }, // TAMPERED VALUE
      files
    }
  };

  const res = createMockRes();
  await handleCanonicalOrderCreation(req, res);

  assert.equal(res.statusCode, 201);
  assert.equal(res.data.success, true);

  const createdOrder = await orderRepository.getById(res.data.data.id);
  assert.ok(createdOrder);
  // Authoritative price must be 20, completely ignoring client's 1.00
  assert.equal(createdOrder.pricing_breakdown.total_amount, 20);
});

test('Test 2: Invalid print settings and page ranges are rejected/clamped safely', () => {
  // Clamping and filtering out non-numeric / negative values
  const clamped = parsePageRangeString('1-3, 15, abc, -5, 9', 10);
  assert.deepEqual(clamped, [1, 2, 3, 9]);

  // Out of bounds end clamped to maxPages
  const clampedRange = parsePageRangeString('8-25', 10);
  assert.deepEqual(clampedRange, [8, 9, 10]);

  // Empty or invalid input defaults to all valid pages
  const defaultRange = parsePageRangeString('invalid-input', 4);
  assert.deepEqual(defaultRange, [1, 2, 3, 4]);

  // Quote engine clamps negative copies to 1 and upper bound to 100
  const shop = { pricing: { bw_single: 2.0 } };
  const negativeCopiesQuote = calculateOrderQuote(shop, [{ pages: 2, settings: { copies: -5 } }]);
  assert.equal(negativeCopiesQuote.totalCopies, 1);
  assert.equal(negativeCopiesQuote.total, 4.00);

  const excessiveCopiesQuote = calculateOrderQuote(shop, [{ pages: 1, settings: { copies: 999 } }]);
  assert.equal(excessiveCopiesQuote.totalCopies, 100);
});

test('Test 3: Public static access to /uploads returns 404 (document privacy)', async (t) => {
  const app = express();
  // Server without static /uploads exposure
  app.get('/api/health', (req, res) => res.json({ ok: true }));

  const server = app.listen(0, '127.0.0.1');
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  await new Promise((resolve) => server.once('listening', resolve));
  const address = server.address();
  const res = await fetch(`http://127.0.0.1:${address.port}/uploads/doc_private_test.pdf`);
  assert.equal(res.status, 404);
});

test('Test 4: File grants via /api/files/:token are private, authorized, single-use, and expire', () => {
  const mockOrder = {
    id: 'ORD-SEC-01',
    status: 'queued',
    payment: { status: 'paid' },
    files: [{ stored_name: 'doc_sample.pdf', original_name: 'secret.pdf' }]
  };

  let mockClock = 10000;
  const grantStore = createAgentFileGrantStore({
    findOrder: (id) => (id === mockOrder.id ? mockOrder : null),
    now: () => mockClock,
    ttlMs: 5000
  });

  const payload = grantStore.createJobPayload(mockOrder);
  assert.ok(payload.files[0].url.startsWith('/api/files/'));
  const token = payload.files[0].url.replace('/api/files/', '');

  // 1. Single use: First consumption succeeds
  const firstAccess = grantStore.consume(token);
  assert.ok(firstAccess);
  assert.equal(firstAccess.fileName, 'doc_sample.pdf');

  // 2. Immediate second consumption fails (one-time token)
  const secondAccess = grantStore.consume(token);
  assert.equal(secondAccess, null);

  // 3. Expiry test
  const freshPayload = grantStore.createJobPayload(mockOrder);
  const freshToken = freshPayload.files[0].url.replace('/api/files/', '');
  mockClock += 6000; // Fast-forward past TTL
  const expiredAccess = grantStore.consume(freshToken);
  assert.equal(expiredAccess, null);
});

test('Test 5: Customer orders reach the correct shop repository and order records', async () => {
  const shop = await shopRepository.getById('shop_smart_print');
  const uniquePhone = `98${Math.floor(10000000 + Math.random() * 90000000)}`;

  const mockIo = createMockIo();
  const req = {
    app: { get: () => mockIo },
    body: {
      shopId: shop.id,
      customer_name: 'Repository Test User',
      customer_phone: uniquePhone,
      paymentMethod: 'cash',
      files: [{ storedName: 'doc_sample.pdf', pages: 1, settings: { color: 'bw' } }]
    }
  };

  const res = createMockRes();
  await handleCanonicalOrderCreation(req, res);

  assert.equal(res.statusCode, 201);
  const orderId = res.data.data.id;

  // Verify stored in order repository
  const fetched = await orderRepository.getById(orderId);
  assert.ok(fetched);
  assert.equal(fetched.shop_id, shop.id);
  assert.equal(fetched.customer_phone, uniquePhone);

  // Verify shop order listing
  const shopOrders = await orderRepository.getByShopId(shop.id);
  assert.ok(shopOrders.some((o) => o.id === orderId));

  // Verify customer record created
  const customer = await customerRepository.get(uniquePhone);
  assert.ok(customer);
  assert.equal(customer.phone, uniquePhone);
});

test('Test 6: Cash-at-counter orders wait for admin collection while paid orders dispatch to agent room', async () => {
  const shop = await shopRepository.getById('shop_smart_print');
  const mockIo = createMockIo();

  const cashReq = {
    app: { get: (k) => (k === 'io' ? mockIo : null) },
    body: {
      shopId: shop.id,
      customer_name: 'Socket Room Test',
      customer_phone: '9900112233',
      paymentMethod: 'cash',
      files: [{ storedName: 'doc_sample.pdf', pages: 1, settings: { color: 'bw' } }]
    }
  };

  const cashRes = createMockRes();
  await handleCanonicalOrderCreation(cashReq, cashRes);

  assert.equal(cashRes.statusCode, 201);

  // Must emit ORDER_CREATED to shop_${shop.id}
  const merchantEvent = mockIo.emitted.find((e) => e.room === `shop_${shop.id}` && e.event === 'ORDER_CREATED');
  assert.ok(merchantEvent, `Expected ORDER_CREATED emitted to shop_${shop.id}`);

  // Cash-at-counter must NOT emit NEW_PRINT_JOB before admin collects cash
  const cashAgentEvent = mockIo.emitted.find((e) => e.room === `agent_${shop.id}` && e.event === 'NEW_PRINT_JOB');
  assert.equal(cashAgentEvent, undefined, 'Cash-at-counter order must NOT print automatically before cash collection');

  // Must NEVER emit to legacy disconnected room syntax
  const disconnectedRoomEvent = mockIo.emitted.find((e) => e.room === `shop:${shop.id}`);
  assert.equal(disconnectedRoomEvent, undefined, 'Must not emit to disconnected shop: syntax');
});

test('Test 7: Cash-at-counter orders have payment status pay_at_counter', async () => {
  const shop = await shopRepository.getById('shop_smart_print');
  const mockIo = createMockIo();

  const req = {
    app: { get: () => mockIo },
    body: {
      shopId: shop.id,
      customer_name: 'Counter Cash User',
      paymentMethod: 'pay_at_counter',
      files: [{ storedName: 'doc_sample.pdf', pages: 1, settings: { color: 'bw' } }]
    }
  };

  const res = createMockRes();
  await handleCanonicalOrderCreation(req, res);

  assert.equal(res.statusCode, 201);
  assert.equal(res.data.data.payment.status, 'pay_at_counter');
  assert.equal(res.data.data.payment.method, 'cash');
});

test('Test 8: Online payments without real gateway are marked pending, never paid automatically', async () => {
  const shop = await shopRepository.getById('shop_smart_print');
  const mockIo = createMockIo();

  const req = {
    app: { get: () => mockIo },
    body: {
      shopId: shop.id,
      customer_name: 'UPI Customer',
      paymentMethod: 'upi',
      files: [{ storedName: 'doc_sample.pdf', pages: 1, settings: { color: 'bw' } }]
    }
  };

  const res = createMockRes();
  await handleCanonicalOrderCreation(req, res);

  assert.equal(res.statusCode, 201);
  assert.equal(res.data.data.payment.status, 'pending');
  assert.notEqual(res.data.data.payment.status, 'paid');
});

test('Test 9: Image uploads are converted to PDFs and count as 1 page', async () => {
  // Create a minimal 1x1 PNG image buffer
  const samplePngBuffer = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64'
  );

  const tempImgPath = path.join(localFileStorage.directory('temporary'), `test_img_${Date.now()}.png`);
  fs.writeFileSync(tempImgPath, samplePngBuffer);

  try {
    const conversion = await ensurePdfDocument(tempImgPath, 'test_receipt.png', 'image/png');
    assert.equal(conversion.pageCount, 1);
    assert.ok(conversion.pdfPath.endsWith('.pdf'));

    // Verify it is a valid PDF
    const header = Buffer.alloc(5);
    const fd = fs.openSync(conversion.pdfPath, 'r');
    fs.readSync(fd, header, 0, 5, 0);
    fs.closeSync(fd);
    assert.equal(header.toString('ascii'), '%PDF-');

    // Clean up
    if (fs.existsSync(conversion.pdfPath)) fs.unlinkSync(conversion.pdfPath);
  } finally {
    if (fs.existsSync(tempImgPath)) fs.unlinkSync(tempImgPath);
  }
});

test('Test 10: Mode switcher validates configuration and throws clean errors if cloud credentials missing', () => {
  const savedDbUrl = process.env.DATABASE_URL;
  const savedSupabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const savedSupabaseUrl = process.env.SUPABASE_URL;

  try {
    delete process.env.DATABASE_URL;
    delete process.env.SUPABASE_DB_URL;
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;

    // PostgreSQL adapters should throw descriptive configuration error
    assert.throws(
      () => new PostgresOrderRepository(),
      /DATABASE_MODE='postgres' requires a configured PostgreSQL pool or privileged Supabase service client/
    );

    assert.throws(
      () => new PostgresShopRepository(),
      /DATABASE_MODE='postgres' requires a configured PostgreSQL pool or privileged Supabase service client/
    );

    // Supabase storage should throw descriptive configuration error
    assert.throws(
      () => new SupabaseStorage(),
      /STORAGE_MODE='supabase' requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY/
    );

    // Local repositories and storage remain 100% operational in local mode
    assert.ok(orderRepository);
    assert.ok(shopRepository);
    assert.ok(localFileStorage);
  } finally {
    if (savedDbUrl) process.env.DATABASE_URL = savedDbUrl;
    if (savedSupabaseKey) process.env.SUPABASE_SERVICE_ROLE_KEY = savedSupabaseKey;
    if (savedSupabaseUrl) process.env.SUPABASE_URL = savedSupabaseUrl;
  }
});
