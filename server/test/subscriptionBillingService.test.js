import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createSubscriptionBillingService } from '../services/subscriptions/subscriptionBillingService.js';

const PLATFORM_ENV = Object.freeze({
  PLATFORM_RAZORPAY_KEY_ID: 'platform_key_id',
  PLATFORM_RAZORPAY_KEY_SECRET: 'platform_key_secret',
  PLATFORM_RAZORPAY_WEBHOOK_SECRET: 'platform_webhook_secret'
});

function hmac(secret, value) {
  return createHmac('sha256', secret).update(value).digest('hex');
}

function fixture() {
  const calls = {
    createOrder: [],
    fetchPayment: [],
    activate: [],
    webhook: [],
    shopSync: []
  };
  const checkoutOrders = new Map();
  const processedEvents = new Set();
  let nextOrder = 1;
  const repository = {
    async getPlan(planName) {
      return planName === 'Growth' ? { name: 'Growth', priceMonthly: 249 } : null;
    },
    async createCheckoutOrder(record) {
      checkoutOrders.set(record.providerOrderId, record);
      return record;
    },
    async getCheckoutOrderByProviderOrderId(providerOrderId) {
      return checkoutOrders.get(providerOrderId) || null;
    },
    async activateSubscriptionFromPayment(input) {
      calls.activate.push(input);
      return { alreadyProcessed: false };
    },
    async processSubscriptionWebhookEvent(input) {
      calls.webhook.push(input);
      const duplicate = processedEvents.has(input.eventId);
      processedEvents.add(input.eventId);
      return { alreadyProcessed: duplicate };
    }
  };
  const provider = {
    async createOrder(input) {
      calls.createOrder.push(input);
      return { id: `order_${nextOrder++}` };
    },
    async fetchPayment(input) {
      calls.fetchPayment.push(input);
      return {
        id: input.paymentId,
        order_id: 'order_1',
        amount: 24900,
        currency: 'INR',
        status: 'captured'
      };
    }
  };
  const service = createSubscriptionBillingService({
    provider,
    repository,
    syncShopSubscription: async input => calls.shopSync.push(input),
    env: PLATFORM_ENV,
    clock: () => new Date('2026-11-30T06:00:00.000Z')
  });
  return { service, provider, repository, calls, checkoutOrders };
}

test('creates an order using platform credentials and the current validated plan price', async () => {
  const { service, calls, repository } = fixture();
  repository.getPlan = async () => ({ name: 'Growth', priceMonthly: 301 });

  const result = await service.createCheckoutOrder({ shopId: 'shop-1', planName: 'Growth' });

  assert.deepEqual(result, {
    status: 'created',
    orderId: 'order_1',
    amount: 30100,
    currency: 'INR'
  });
  assert.equal(calls.createOrder[0].keyId, PLATFORM_ENV.PLATFORM_RAZORPAY_KEY_ID);
  assert.equal(calls.createOrder[0].keySecret, PLATFORM_ENV.PLATFORM_RAZORPAY_KEY_SECRET);
  assert.equal(calls.createOrder[0].amountPaise, 30100);
  assert.equal(calls.createOrder[0].currency, 'INR');
  assert.equal(JSON.stringify(result).includes('platform_'), false);
});

test('verifies checkout signature, fetches captured payment and activates idempotently', async () => {
  const { service, calls } = fixture();
  await service.createCheckoutOrder({ shopId: 'shop-1', planName: 'Growth' });
  const signature = hmac(
    PLATFORM_ENV.PLATFORM_RAZORPAY_KEY_SECRET,
    'order_1|pay_1'
  );

  const result = await service.verifyCheckoutPayment({
    shopId: 'shop-1',
    razorpay_order_id: 'order_1',
    razorpay_payment_id: 'pay_1',
    razorpay_signature: signature
  });

  assert.deepEqual(result, { status: 'activated', alreadyProcessed: false });
  assert.equal(calls.fetchPayment[0].keyId, PLATFORM_ENV.PLATFORM_RAZORPAY_KEY_ID);
  assert.equal(calls.fetchPayment[0].keySecret, PLATFORM_ENV.PLATFORM_RAZORPAY_KEY_SECRET);
  assert.equal(calls.activate.length, 1);
  assert.deepEqual(calls.shopSync, [{
    shopId: 'shop-1',
    planName: 'Growth',
    status: 'active',
    updatedAt: '2026-11-30T06:00:00.000Z'
  }]);
  assert.equal(calls.activate[0].shopId, 'shop-1');
  assert.equal(calls.activate[0].amountPaise, 24900);
});

test('rejects invalid checkout signature without fetching or activating payment', async () => {
  const { service, calls } = fixture();
  await service.createCheckoutOrder({ shopId: 'shop-1', planName: 'Growth' });

  await assert.rejects(
    service.verifyCheckoutPayment({
      shopId: 'shop-1',
      razorpay_order_id: 'order_1',
      razorpay_payment_id: 'pay_1',
      razorpay_signature: '0'.repeat(64)
    }),
    error => error.code === 'INVALID_CHECKOUT_SIGNATURE'
  );
  assert.equal(calls.fetchPayment.length, 0);
  assert.equal(calls.activate.length, 0);
});

test('prevents a valid checkout response from being verified under another shop session', async () => {
  const { service, calls } = fixture();
  await service.createCheckoutOrder({ shopId: 'shop-1', planName: 'Growth' });

  await assert.rejects(
    service.verifyCheckoutPayment({
      shopId: 'shop-2',
      razorpay_order_id: 'order_1',
      razorpay_payment_id: 'pay_1',
      razorpay_signature: hmac(
        PLATFORM_ENV.PLATFORM_RAZORPAY_KEY_SECRET,
        'order_1|pay_1'
      )
    }),
    error => error.code === 'SHOP_MISMATCH'
  );
  assert.equal(calls.fetchPayment.length, 0);
  assert.equal(calls.activate.length, 0);
});

test('rejects non-captured and amount-mismatched payments', async () => {
  const { service, provider, calls } = fixture();
  await service.createCheckoutOrder({ shopId: 'shop-1', planName: 'Growth' });
  const request = {
    shopId: 'shop-1',
    razorpay_order_id: 'order_1',
    razorpay_payment_id: 'pay_1',
    razorpay_signature: hmac(PLATFORM_ENV.PLATFORM_RAZORPAY_KEY_SECRET, 'order_1|pay_1')
  };

  provider.fetchPayment = async () => ({ id: 'pay_1', order_id: 'order_1', amount: 24900, currency: 'INR', status: 'authorized' });
  await assert.rejects(
    service.verifyCheckoutPayment(request),
    error => error.code === 'PAYMENT_NOT_CAPTURED'
  );

  provider.fetchPayment = async () => ({ id: 'pay_1', order_id: 'order_1', amount: 24899, currency: 'INR', status: 'captured' });
  await assert.rejects(
    service.verifyCheckoutPayment(request),
    error => error.code === 'PAYMENT_MISMATCH'
  );
  assert.equal(calls.activate.length, 0);
});

test('validates webhook signature and processes captured duplicate events idempotently', async () => {
  const { service, calls } = fixture();
  await service.createCheckoutOrder({ shopId: 'shop-1', planName: 'Growth' });
  const rawBody = Buffer.from(JSON.stringify({
    event: 'payment.captured',
    id: 'evt_1',
    payload: {
      payment: {
        entity: {
          id: 'pay_1',
          order_id: 'order_1',
          amount: 24900,
          currency: 'INR',
          status: 'captured',
          notes: { shop_id: 'shop-1' }
        }
      }
    }
  }));
  const signature = hmac(PLATFORM_ENV.PLATFORM_RAZORPAY_WEBHOOK_SECRET, rawBody);

  await assert.rejects(
    service.processWebhook({ rawBody, signature: 'invalid' }),
    error => error.code === 'INVALID_WEBHOOK_SIGNATURE'
  );
  assert.equal(calls.webhook.length, 0);

  const first = await service.processWebhook({ rawBody, signature, eventId: 'evt_1' });
  const replay = await service.processWebhook({ rawBody, signature, eventId: 'evt_1' });
  assert.deepEqual(first, { status: 'processed', duplicate: false });
  assert.deepEqual(replay, { status: 'processed', duplicate: true });
  assert.equal(calls.webhook.length, 2);
  assert.equal(calls.webhook[0].shopId, 'shop-1');
  assert.equal(calls.webhook[0].eventType, 'payment.captured');
  assert.equal(calls.shopSync.length, 2);
});

test('requires all platform Razorpay configuration at construction', () => {
  assert.throws(
    () => createSubscriptionBillingService({
      provider: {},
      repository: {},
      env: {},
      clock: () => new Date()
    }),
    error => error.code === 'MISSING_PLATFORM_RAZORPAY_CONFIG'
      && /PLATFORM_RAZORPAY_KEY_ID/.test(error.message)
      && /PLATFORM_RAZORPAY_WEBHOOK_SECRET/.test(error.message)
  );
});
