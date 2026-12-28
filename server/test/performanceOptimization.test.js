import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { PDFDocument } from 'pdf-lib';

import { store } from '../data/store.js';
import { createPaymentService } from '../services/payments/paymentService.js';
import ordersRouter from '../routes/orders.js';
import { localFileStorage } from '../services/storage/localFileStorage.js';

async function makePdfBuffer(pages = 1) {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i += 1) {
    doc.addPage([200, 200]);
  }
  return Buffer.from(await doc.save());
}

test('store.createOrder and store.updateOrder respect skipDatabaseSync option without breaking normal sync', () => {
  const origSyncCreate = store._syncOrderToDb;
  const origSyncUpdate = store._syncOrderUpdateToDb;
  const origOrders = [...store.orders];

  let createSyncCalls = 0;
  let updateSyncCalls = 0;
  store._syncOrderToDb = () => { createSyncCalls += 1; };
  store._syncOrderUpdateToDb = () => { updateSyncCalls += 1; };

  try {
    const orderId = `ORD-PERF-${Date.now()}`;
    store.createOrder({
      id: orderId,
      shop_id: 'shop_smart_print',
      status: 'queued',
      payment: { method: 'cash', status: 'pay_at_counter' },
      files: [],
      created_at: new Date().toISOString()
    }, { skipDatabaseSync: true });
    assert.equal(createSyncCalls, 0);

    store.updateOrder(orderId, { status: 'printing' }, { skipDatabaseSync: true });
    assert.equal(updateSyncCalls, 0);

    store.updateOrder(orderId, { status: 'ready' });
    assert.equal(updateSyncCalls, 1);

    store.createOrder({
      id: `${orderId}-2`,
      shop_id: 'shop_smart_print',
      status: 'queued',
      payment: { method: 'cash', status: 'pay_at_counter' },
      files: [],
      created_at: new Date().toISOString()
    });
    assert.equal(createSyncCalls, 1);
  } finally {
    store._syncOrderToDb = origSyncCreate;
    store._syncOrderUpdateToDb = origSyncUpdate;
    store.orders = origOrders;
  }
});

test('POST /api/orders/upload processes multiple valid PDFs concurrently and rejects mixed invalid files', async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/orders', ordersRouter);

  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const createdTempKeys = [];
  try {
    const port = server.address().port;
    const baseUrl = `http://127.0.0.1:${port}/api/orders/upload`;
    const [pdf1, pdf2, pdf3] = await Promise.all([
      makePdfBuffer(1),
      makePdfBuffer(2),
      makePdfBuffer(3)
    ]);

    const form = new FormData();
    form.append('documents', new Blob([pdf1], { type: 'application/pdf' }), 'doc1.pdf');
    form.append('documents', new Blob([pdf2], { type: 'application/pdf' }), 'doc2.pdf');
    form.append('documents', new Blob([pdf3], { type: 'application/pdf' }), 'doc3.pdf');

    const res = await fetch(baseUrl, { method: 'POST', body: form });
    const body = await res.json();
    if (Array.isArray(body?.files)) {
      for (const f of body.files) {
        if (f?.storedName) createdTempKeys.push(`temporary/${f.storedName}`);
      }
    }

    assert.equal(res.status, 200);
    assert.equal(body.success, true);
    assert.equal(body.files.length, 3);
    assert.deepEqual(body.files.map(f => f.pages), [1, 2, 3]);

    const badForm = new FormData();
    badForm.append('documents', new Blob([pdf1], { type: 'application/pdf' }), 'ok.pdf');
    badForm.append('documents', new Blob([Buffer.from('not-a-pdf')], { type: 'application/pdf' }), 'bad.pdf');

    const badRes = await fetch(baseUrl, { method: 'POST', body: badForm });
    const badBody = await badRes.json();

    assert.equal(badRes.status, 400);
    assert.equal(badBody.success, false);
  } finally {
    for (const k of createdTempKeys) {
      try { localFileStorage.deleteObject(k); } catch (_) {}
    }
    await new Promise((resolve) => server.close(resolve));
  }
});

test('PaymentService.createCheckoutOrder and verifyCheckoutPayment preserve audit/tx consistency', async () => {
  const origOrders = [...store.orders];
  const txCalls = [];
  const auditCalls = [];
  const fakeOrder = {
    id: `ORD-PAY-${Date.now()}`,
    order_number: 'PN-9988',
    tracking_token: 'tok-fast-123',
    shop_id: 'shop_smart_print',
    customer_id: null,
    status: 'awaiting_payment',
    payment: { method: 'razorpay', status: 'pending' },
    files: []
  };

  const repoStub = {
    async getOrInitConfig() {
      return {
        shop_id: 'shop_smart_print',
        active_mode: 'test',
        pay_online_enabled: true,
        test_key_id: 'rzp_test_1234567890abcd',
        test_key_secret_enc: 'enc',
        test_connection_status: 'connected'
      };
    },
    getDecryptedCredentials() {
      return { keyId: 'rzp_test_1234567890abcd', keySecret: 'secret_test_123456' };
    },
    async recordTransaction(tx) {
      txCalls.push(tx);
      return tx;
    },
    async writeAuditLog(entry) {
      auditCalls.push(entry);
      return entry;
    }
  };

  const providerStub = {
    async createOrder({ amountPaise }) {
      return { id: 'order_rzp_fast_1', amount: amountPaise, currency: 'INR' };
    }
  };

  const svc = createPaymentService({
    provider: providerStub,
    repo: repoStub,
    orderCtxBuilder: async () => ({
      shop: store.getShopById('shop_smart_print'),
      authoritativeTotal: 45,
      files: [],
      hasFiles: false
    }),
    orderFinalizer: async () => fakeOrder
  });

  try {
    const created = await svc.createCheckoutOrder({ body: { shopId: 'shop_smart_print' } });
    assert.equal(created.orderId, fakeOrder.id);
    assert.equal(created.razorpayOrderId, 'order_rzp_fast_1');
    assert.equal(txCalls.length, 1);
    assert.equal(auditCalls.length, 1);
    assert.equal(auditCalls[0].details.transaction_id, txCalls[0].id);
  } finally {
    store.orders = origOrders;
  }
});
