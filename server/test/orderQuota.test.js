import test from 'node:test';
import assert from 'node:assert/strict';
import {
  commitOrderQuota,
  ensureSubscription,
  reserveOrderQuota,
  settlePrintPageQuota
} from '../services/subscriptions/orderQuota.js';

function fakeService({ pageAllowed = true, eligible = true, pageLimit = null } = {}) {
  const reservations = [];
  const released = [];
  const committed = [];
  const states = new Map();
  return {
    reservations,
    released,
    committed,
    async getSubscription() {
      return eligible ? { status: 'TRIALING', planName: 'Starter' } : { status: 'EXPIRED', planName: 'Starter' };
    },
    async getPlan() {
      return { name: 'Starter' };
    },
    async reserveQuota(input) {
      if (!eligible) return { allowed: false, reason: 'subscription_inactive' };
      if (input.quotaType === 'print_pages') {
        const used = reservations
          .filter(item => item.quotaType === 'print_pages' && states.get(item.reservationId) !== 'RELEASED')
          .reduce((total, item) => total + item.quantity, 0);
        if (!pageAllowed || (pageLimit !== null && used + input.quantity > pageLimit)) {
          return { allowed: false, reason: 'quota_exceeded' };
        }
      }
      reservations.push(input);
      states.set(input.reservationId, 'RESERVED');
      return { allowed: true, reservationId: input.reservationId };
    },
    async releaseQuotaReservation({ reservationId }) {
      if (states.get(reservationId) !== 'RESERVED') return { released: false };
      states.set(reservationId, 'RELEASED');
      released.push(reservationId);
      return { released: true };
    },
    async commitQuotaReservation({ reservationId }) {
      if (states.get(reservationId) === 'COMMITTED') return { committed: true };
      if (states.get(reservationId) !== 'RESERVED') return { committed: false };
      states.set(reservationId, 'COMMITTED');
      committed.push(reservationId);
      return { committed: true };
    }
  };
}

test('reserves one order and the actual selected pages multiplied by copies', async () => {
  const service = fakeService();
  const reservationIds = await reserveOrderQuota({
    shop: { id: 'shop-a' },
    orderId: 'ORD-1',
    hasFiles: true,
    quote: {
      items: [
        { selectedPagesCount: 2, copies: 3 },
        { selectedPagesCount: 4, copies: 1 }
      ]
    },
    service
  });

  assert.deepEqual(service.reservations.map(item => [item.quotaType, item.quantity]), [
    ['orders', 1],
    ['print_pages', 10]
  ]);
  assert.deepEqual(reservationIds, ['ORD-1:orders', 'ORD-1:pages']);
});

test('rejects invalid page and copy counts before reserving quota', async () => {
  const service = fakeService();
  await assert.rejects(
    reserveOrderQuota({
      shop: { id: 'shop-a' },
      orderId: 'ORD-invalid-counts',
      hasFiles: true,
      quote: {
        items: [
          { selectedPagesCount: 2, copies: 1 },
          { selectedPagesCount: 2, copies: 0 }
        ]
      },
      service
    }),
    /copy count must be a positive integer/
  );
  assert.equal(service.reservations.length, 0);
});

test('page quota admits exactly the limit and rejects the next page', async () => {
  const service = fakeService({ pageLimit: 10 });
  await reserveOrderQuota({
    shop: { id: 'shop-a' },
    orderId: 'ORD-at-limit',
    hasFiles: true,
    quote: { items: [{ selectedPagesCount: 5, copies: 2, printOrder: 'reverse' }] },
    service
  });
  await assert.rejects(
    reserveOrderQuota({
      shop: { id: 'shop-a' },
      orderId: 'ORD-over-limit',
      hasFiles: true,
      quote: { items: [{ selectedPagesCount: 1, copies: 1 }] },
      service
    }),
    error => error.code === 'SUBSCRIPTION_QUOTA_EXCEEDED'
  );
  assert.deepEqual(service.released, ['ORD-over-limit:orders']);
});

test('zero selected pages reserve no print-page usage', async () => {
  const service = fakeService();
  const reservationIds = await reserveOrderQuota({
    shop: { id: 'shop-a' },
    orderId: 'ORD-zero-pages',
    hasFiles: true,
    quote: { items: [{ selectedPagesCount: 0, copies: 1 }] },
    service
  });
  assert.deepEqual(reservationIds, ['ORD-zero-pages:orders']);
});

test('print-page reservations are held until print success and released on failure', async () => {
  const service = fakeService();
  const order = {
    id: 'ORD-settle-pages',
    shop_id: 'shop-a',
    summary: { subscription_quota_reservations: ['ORD-settle-pages:orders', 'ORD-settle-pages:pages'] }
  };

  await reserveOrderQuota({
    shop: { id: 'shop-a' },
    orderId: order.id,
    hasFiles: true,
    quote: { items: [{ selectedPagesCount: 2, copies: 3 }] },
    service
  });
  await commitOrderQuota({
    shopId: order.shop_id,
    reservationIds: order.summary.subscription_quota_reservations,
    service
  });
  assert.deepEqual(service.committed, ['ORD-settle-pages:orders']);

  assert.deepEqual(await settlePrintPageQuota({ order, outcome: 'printed', service }), {
    settled: true,
    action: 'committed'
  });
  assert.deepEqual(await settlePrintPageQuota({ order, outcome: 'failed', service }), {
    settled: false,
    action: 'released'
  });
  assert.deepEqual(service.committed, ['ORD-settle-pages:orders', 'ORD-settle-pages:pages']);
  assert.deepEqual(service.released, []);

  const failedService = fakeService();
  const failedOrder = {
    id: 'ORD-failed-pages',
    shop_id: 'shop-a',
    summary: { subscription_quota_reservations: ['ORD-failed-pages:orders', 'ORD-failed-pages:pages'] }
  };
  await reserveOrderQuota({
    shop: { id: 'shop-a' },
    orderId: failedOrder.id,
    hasFiles: true,
    quote: { items: [{ selectedPagesCount: 1, copies: 1 }] },
    service: failedService
  });
  assert.deepEqual(await settlePrintPageQuota({
    order: failedOrder,
    outcome: 'failed',
    service: failedService
  }), { settled: true, action: 'released' });
  assert.deepEqual(failedService.released, ['ORD-failed-pages:pages']);
  assert.deepEqual(await settlePrintPageQuota({
    order: failedOrder,
    outcome: 'printed',
    service: failedService
  }), { settled: false, action: 'committed' });
});

test('releases the order reservation if print-page quota rejects the order', async () => {
  const service = fakeService({ pageAllowed: false });
  await assert.rejects(
    reserveOrderQuota({
      shop: { id: 'shop-a' },
      orderId: 'ORD-2',
      hasFiles: true,
      quote: { items: [{ selectedPagesCount: 2, copies: 1 }] },
      service
    }),
    error => error.code === 'SUBSCRIPTION_QUOTA_EXCEEDED' && error.statusCode === 409
  );
  assert.deepEqual(service.released, ['ORD-2:orders']);
});

test('does not reserve order usage for an inactive subscription', async () => {
  const service = fakeService({ eligible: false });
  await assert.rejects(
    reserveOrderQuota({
      shop: { id: 'shop-a' },
      orderId: 'ORD-3',
      service
    }),
    error => error.code === 'SUBSCRIPTION_INACTIVE' && error.statusCode === 403
  );
  assert.equal(service.reservations.length, 0);
});

test('provisions an active legacy shop as active instead of expiring it', async () => {
  let subscription = null;
  const service = {
    async getSubscription() { return subscription; },
    async getPlan() { return { name: 'Growth', durationDays: 30 }; },
    async provisionSubscription(input) {
      subscription = input;
      return input;
    }
  };

  const result = await ensureSubscription({
    id: 'legacy-active-shop',
    subscription_plan: 'Growth',
    subscription_status: 'active'
  }, service);

  assert.equal(result.status, 'ACTIVE');
  assert.equal(result.planName, 'Growth');
  assert.ok(new Date(result.periodEndsAt).getTime() > Date.now());
});
