import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SUBSCRIPTION_STATUSES,
  createSubscriptionService
} from '../services/subscriptions/subscriptionService.js';

class AtomicTestRepository {
  constructor() {
    this.subscriptions = new Map();
    this.reservations = new Map();
    this.used = new Map();
    this.queue = Promise.resolve();
  }

  async getSubscription(shopId) {
    return this.subscriptions.get(shopId) || null;
  }

  async createSubscription(subscription) {
    if (this.subscriptions.has(subscription.shopId)) {
      const error = new Error('Subscription already exists');
      error.code = 'SUBSCRIPTION_EXISTS';
      throw error;
    }
    this.subscriptions.set(subscription.shopId, subscription);
    return subscription;
  }

  async updateSubscriptionStatus({ shopId, status, updatedAt }) {
    const subscription = this.subscriptions.get(shopId);
    if (!subscription) return null;
    const updated = { ...subscription, status, updatedAt };
    this.subscriptions.set(shopId, updated);
    return updated;
  }

  async setSubscriptionPlan(input) {
    const subscription = {
      shopId: input.shopId,
      planName: input.planName,
      status: input.status,
      periodStartedAt: input.updatedAt,
      periodEndsAt: new Date(new Date(input.updatedAt).getTime() + 30 * 86400000).toISOString(),
      updatedAt: input.updatedAt,
      reason: input.reason,
      actorId: input.actorId
    };
    this.subscriptions.set(input.shopId, subscription);
    return subscription;
  }

  async reserveQuota(input) {
    // Model the repository transaction/unique-key lock contract for the tests.
    const operation = this.queue.then(() => {
      const key = [input.shopId, input.quotaType, input.scopeKey, input.idempotencyKey].join(':');
      const previous = this.reservations.get(key);
      if (previous) {
        if (previous.quantity !== input.quantity) {
          return { allowed: false, reason: 'idempotency_conflict' };
        }
        if (previous.reservationStatus === 'RELEASED') {
          return { allowed: false, reason: 'reservation_released' };
        }
        return { ...previous, alreadyReserved: true };
      }
      if (!input.eligible) {
        return { allowed: false, reason: 'subscription_inactive', status: input.status };
      }

      const usageKey = [input.shopId, input.quotaType, input.scopeKey].join(':');
      const currentUsage = this.used.get(usageKey) || 0;
      if (input.limit !== null && currentUsage + input.quantity > input.limit) {
        return { allowed: false, reason: 'quota_exceeded', used: currentUsage, limit: input.limit };
      }

      const reservation = {
        allowed: true,
        reservationId: input.reservationId,
        shopId: input.shopId,
        quotaType: input.quotaType,
        scopeKey: input.scopeKey,
        idempotencyKey: input.idempotencyKey,
        quantity: input.quantity,
        used: currentUsage + input.quantity,
        limit: input.limit,
        reservationStatus: 'RESERVED'
      };
      this.reservations.set(key, reservation);
      this.used.set(usageKey, currentUsage + input.quantity);
      return reservation;
    });
    this.queue = operation.then(() => undefined);
    return operation;
  }

  async commitQuotaReservation({ shopId, reservationId }) {
    const match = [...this.reservations.entries()].find(([, reservation]) =>
      reservation.shopId === shopId && reservation.reservationId === reservationId
    );
    if (!match) return { committed: false };
    const [key, reservation] = match;
    if (reservation.reservationStatus === 'COMMITTED') {
      return { committed: true, alreadyCommitted: true };
    }
    this.reservations.set(key, { ...reservation, reservationStatus: 'COMMITTED' });
    return { committed: true, alreadyCommitted: false };
  }

  async releaseQuotaReservation({ shopId, reservationId }) {
    const match = [...this.reservations.entries()].find(([, reservation]) =>
      reservation.shopId === shopId && reservation.reservationId === reservationId
    );
    if (!match) return { released: false };
    const [key, reservation] = match;
    if (reservation.reservationStatus !== 'RESERVED') return { released: false };
    this.reservations.set(key, { ...reservation, reservationStatus: 'RELEASED' });
    const usageKey = [shopId, reservation.quotaType, reservation.scopeKey].join(':');
    this.used.set(usageKey, Math.max(0, (this.used.get(usageKey) || 0) - reservation.quantity));
    return { released: true };
  }
}

function fixture(now = '2026-11-30T06:00:00.000Z') {
  let time = new Date(now);
  const repository = new AtomicTestRepository();
  const service = createSubscriptionService({
    repository,
    clock: () => new Date(time)
  });
  return {
    repository,
    service,
    setTime(value) {
      time = new Date(value);
    }
  };
}

test('exposes the established monthly plan pricing and quota limits', async () => {
  const { service } = fixture();
  assert.deepEqual(
    (await service.listPlans()).map(({ name, priceMonthly, maxPrinters, maxOrders, commissionRate }) => ({
      name, priceMonthly, maxPrinters, maxOrders, commissionRate
    })),
    [
      { name: 'Starter', priceMonthly: 99, maxPrinters: 10, maxOrders: 300, commissionRate: 0.1 },
      { name: 'Growth', priceMonthly: 249, maxPrinters: 25, maxOrders: 1500, commissionRate: 0.1 },
      { name: 'Professional', priceMonthly: 499, maxPrinters: 100, maxOrders: 5000, commissionRate: 0 },
      { name: 'Business', priceMonthly: 999, maxPrinters: 999, maxOrders: 999999, commissionRate: 0 }
    ]
  );
});

test('starts a UTC trial with an exact 72-hour interval and expires at the endpoint', async () => {
  const { service, setTime } = fixture('2026-11-30T06:07:08.123Z');
  const trial = await service.startTrial({ shopId: 'shop-1', planName: 'Growth' });

  assert.equal(trial.status, 'TRIALING');
  assert.equal(trial.trialStartedAt, '2026-11-30T06:07:08.123Z');
  assert.equal(trial.trialEndsAt, '2026-12-03T06:07:08.123Z');
  setTime('2026-12-03T06:07:08.122Z');
  assert.equal((await service.getSubscription('shop-1')).status, 'TRIALING');
  setTime('2026-12-03T06:07:08.123Z');
  assert.equal((await service.getSubscription('shop-1')).status, 'EXPIRED');
});

test('validates explicit statuses and gates plan capabilities and agent methods', async () => {
  const { service } = fixture();
  assert.deepEqual(SUBSCRIPTION_STATUSES, [
    'TRIALING', 'ACTIVE', 'PAYMENT_PENDING', 'EXPIRED', 'SUSPENDED', 'CANCELLED'
  ]);
  await service.startTrial({ shopId: 'shop-2', planName: 'Starter' });
  assert.equal(await service.hasCapability('shop-2', 'orderProcessing'), true);
  assert.equal(await service.isAgentMethodAllowed('shop-2', 'agent:heartbeat'), true);
  assert.equal(await service.isAgentMethodAllowed('shop-2', 'agent:root_shell'), false);

  await service.setStatus('shop-2', 'PAYMENT_PENDING');
  assert.equal(await service.hasCapability('shop-2', 'orderProcessing'), false);
  assert.equal(await service.isAgentMethodAllowed('shop-2', 'agent:heartbeat'), false);
  await assert.rejects(service.setStatus('shop-2', 'UNKNOWN'), /Invalid subscription status/);
});

test('records an audited platform plan override', async () => {
  const { service } = fixture();
  const subscription = await service.setPlan({
    shopId: 'shop-admin',
    planName: 'Growth',
    reason: 'Approved contract upgrade',
    actorId: 'admin@example.test'
  });

  assert.equal(subscription.planName, 'Growth');
  assert.equal(subscription.status, 'ACTIVE');
  assert.equal(subscription.reason, 'Approved contract upgrade');
  assert.equal(subscription.actorId, 'admin@example.test');
  await assert.rejects(
    service.setPlan({ shopId: 'shop-admin', planName: 'Growth', reason: ' ' }),
    /reason is required/
  );
});

test('reserves order quota atomically with idempotent retries and rejects concurrent overage', async () => {
  const { service } = fixture();
  await service.startTrial({ shopId: 'shop-3', planName: 'Starter' });

  const first = await service.reserveQuota({
    shopId: 'shop-3', quotaType: 'orders', quantity: 200, idempotencyKey: 'order-batch-1'
  });
  const replay = await service.reserveQuota({
    shopId: 'shop-3', quotaType: 'orders', quantity: 200, idempotencyKey: 'order-batch-1'
  });
  assert.equal(first.allowed, true);
  assert.equal(replay.alreadyReserved, true);
  assert.equal(replay.reservationId, first.reservationId);
  assert.equal(first.scopeKey, '2026-11');

  const attempts = await Promise.all([
    service.reserveQuota({ shopId: 'shop-3', quotaType: 'orders', quantity: 60, idempotencyKey: 'batch-2' }),
    service.reserveQuota({ shopId: 'shop-3', quotaType: 'orders', quantity: 60, idempotencyKey: 'batch-3' })
  ]);
  assert.equal(attempts.filter(result => result.allowed).length, 1);
  assert.equal(attempts.filter(result => result.reason === 'quota_exceeded').length, 1);

  await service.setStatus('shop-3', 'SUSPENDED');
  const replayAfterSuspension = await service.reserveQuota({
    shopId: 'shop-3', quotaType: 'orders', quantity: 200, idempotencyKey: 'order-batch-1'
  });
  assert.equal(replayAfterSuspension.alreadyReserved, true);
  assert.equal((await service.reserveQuota({
    shopId: 'shop-3', quotaType: 'orders', quantity: 201, idempotencyKey: 'order-batch-1'
  })).reason, 'idempotency_conflict');
  assert.equal((await service.reserveQuota({
    shopId: 'shop-3', quotaType: 'orders', quantity: 1, idempotencyKey: 'new-while-suspended'
  })).reason, 'subscription_inactive');
});

test('validates quota inputs and releases reservations through the repository contract', async () => {
  const { service } = fixture();
  assert.equal((await service.reserveQuota({
    shopId: 'missing-shop',
    quotaType: 'orders',
    quantity: 1,
    idempotencyKey: 'not-subscribed'
  })).reason, 'subscription_inactive');
  await service.startTrial({ shopId: 'shop-4', planName: 'Starter' });
  await assert.rejects(
    service.reserveQuota({ shopId: 'shop-4', quotaType: 'orders', quantity: 1 }),
    /idempotencyKey is required/
  );
  await assert.rejects(
    service.reserveQuota({ shopId: 'shop-4', quotaType: 'printers', quantity: 0, idempotencyKey: 'bad' }),
    /quantity must be a positive integer/
  );

  const reservation = await service.reserveQuota({
    shopId: 'shop-4', quotaType: 'printers', quantity: 1, idempotencyKey: 'printer-1'
  });
  const committedReservation = await service.reserveQuota({
    shopId: 'shop-4', quotaType: 'printers', quantity: 1, idempotencyKey: 'printer-2'
  });
  assert.equal(reservation.scopeKey, 'current');
  assert.deepEqual(await service.commitQuotaReservation({
    shopId: 'shop-4', reservationId: committedReservation.reservationId
  }), { committed: true, alreadyCommitted: false });
  assert.deepEqual(await service.commitQuotaReservation({
    shopId: 'shop-4', reservationId: committedReservation.reservationId
  }), { committed: true, alreadyCommitted: true });
  assert.deepEqual(await service.releaseQuotaReservation({
    shopId: 'shop-4', reservationId: committedReservation.reservationId
  }), { released: false });
  assert.deepEqual(await service.releaseQuotaReservation({
    shopId: 'shop-4', reservationId: reservation.reservationId
  }), { released: true });
  assert.deepEqual(await service.releaseQuotaReservation({
    shopId: 'shop-4', reservationId: reservation.reservationId
  }), { released: false });
  assert.equal((await service.reserveQuota({
    shopId: 'shop-4',
    quotaType: 'printers',
    quantity: 1,
    idempotencyKey: 'printer-1'
  })).reason, 'reservation_released');
});

test('records print-page usage monthly without inventing a default plan cap', async () => {
  const { service, setTime } = fixture('2026-11-30T06:00:00.000Z');
  await service.startTrial({ shopId: 'shop-5', planName: 'Starter' });

  const november = await service.reserveQuota({
    shopId: 'shop-5',
    quotaType: 'print_pages',
    quantity: 1200,
    idempotencyKey: 'order-1-pages'
  });
  assert.equal(november.allowed, true);
  assert.equal(november.scopeKey, '2026-11');
  assert.equal(november.limit, null);

  setTime('2026-12-01T00:00:00.000Z');
  const december = await service.reserveQuota({
    shopId: 'shop-5',
    quotaType: 'print_pages',
    quantity: 1200,
    idempotencyKey: 'order-1-pages'
  });
  assert.equal(december.allowed, true);
  assert.equal(december.scopeKey, '2026-12');
  assert.notEqual(december.reservationId, november.reservationId);
});

test('uses managed plan updates for quota enforcement and hides inactive plans', async () => {
  const { repository } = fixture();
  const plans = new Map([
    ['Starter', {
      name: 'Starter',
      priceMonthly: 99,
      maxPrinters: 10,
      maxOrders: 300,
      maxPrintPages: null,
      durationDays: 30,
      trialDays: 3,
      maxStaffAccounts: null,
      storageAllowanceBytes: null,
      commissionRate: 0.1,
      capabilities: { orderProcessing: true },
      allowedAgentTypes: ['A', 'B'],
      allowedAgentMethods: []
    }]
  ]);
  const plansRepository = {
    async getPlan(name) { return plans.get(name) || null; },
    async listPlans() { return [...plans.values()]; },
    async upsertPlan(plan) {
      plans.set(plan.name, plan);
      return plan;
    }
  };
  const service = createSubscriptionService({ repository, plansRepository });
  await service.startTrial({ shopId: 'shop-managed-plan' });

  await service.upsertPlan({
    name: 'Starter',
    priceMonthly: 109,
    maxOrders: 2,
    maxPrinters: 10,
    maxPrintPages: null,
    isActive: false
  });

  assert.deepEqual(await service.listPlans(), []);
  const quota = await service.reserveQuota({
    shopId: 'shop-managed-plan',
    quotaType: 'orders',
    quantity: 3,
    idempotencyKey: 'over-new-plan-limit'
  });
  assert.equal(quota.reason, 'quota_exceeded');
  assert.equal(quota.limit, 2);
});
