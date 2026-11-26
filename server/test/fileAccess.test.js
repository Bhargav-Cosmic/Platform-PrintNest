import test from 'node:test';
import assert from 'node:assert/strict';
import { createAgentFileGrantStore } from '../services/fileAccess.js';
import { publicOrder } from '../data/store.js';

function makeOrder(overrides = {}) {
  return {
    id: 'ORD-TEST-01',
    shop_id: 'shop-test',
    status: 'queued',
    payment: { status: 'pay_at_counter' },
    files: [{ stored_name: 'doc_123_ab12.pdf', original_name: 'assignment.pdf' }],
    ...overrides
  };
}

test('agent PDF grant is private, payment-gated, and one-use', () => {
  const order = makeOrder({ payment: { status: 'paid' } });
  const grants = createAgentFileGrantStore({ findOrder: id => id === order.id ? order : null });
  const payload = grants.createJobPayload(order);
  const token = payload.files[0].url.split('/').at(-1);

  assert.match(payload.files[0].url, /^\/api\/files\/[a-f0-9]{64}$/);
  assert.equal(grants.consume(token)?.fileName, 'doc_123_ab12.pdf');
  assert.equal(grants.consume(token), null);
});

test('cash-at-counter grants remain unusable until the shop records collection', () => {
  const order = makeOrder();
  const grants = createAgentFileGrantStore({ findOrder: id => id === order.id ? order : null });
  const token = grants.createJobPayload(order).files[0].url.split('/').at(-1);

  assert.equal(grants.consume(token), null);
});

test('agent PDF grant cannot be used before authorization or after link expiry', () => {
  const pendingOrder = makeOrder({ payment: { status: 'pending' } });
  let now = 1_000;
  const grants = createAgentFileGrantStore({ findOrder: id => id === pendingOrder.id ? pendingOrder : null, now: () => now, ttlMs: 100 });
  const token = grants.createJobPayload(pendingOrder).files[0].url.split('/').at(-1);

  assert.equal(grants.consume(token), null);
  pendingOrder.payment.status = 'paid';
  const retryToken = grants.createJobPayload(pendingOrder).files[0].url.split('/').at(-1);
  now += 101;
  assert.equal(grants.consume(retryToken), null);
});

test('agent grant refuses paths outside the upload naming scheme', () => {
  const order = makeOrder({ files: [{ stored_name: '..\\secret.pdf', original_name: 'secret.pdf' }] });
  const grants = createAgentFileGrantStore({ findOrder: () => order });
  assert.deepEqual(grants.createJobPayload(order).files, []);
});

test('customer-facing order data does not expose server upload paths or download links', () => {
  const safe = publicOrder(makeOrder({ files: [{ stored_name: 'doc_123_ab12.pdf', stored_path: 'D:/private/file.pdf', url: '/uploads/private.pdf', original_name: 'assignment.pdf', page_count: 2, size_kb: 40 }] }));
  assert.deepEqual(safe.files, [{ original_name: 'assignment.pdf', page_count: 2, size_kb: 40 }]);
});
