import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';

const REQUIRED_ENV = Object.freeze([
  'PLATFORM_RAZORPAY_KEY_ID',
  'PLATFORM_RAZORPAY_KEY_SECRET',
  'PLATFORM_RAZORPAY_WEBHOOK_SECRET'
]);
const SUPPORTED_EVENTS = Object.freeze({
  'payment.captured': 'captured',
  'payment.failed': 'failed'
});

class SubscriptionBillingError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'SubscriptionBillingError';
    this.code = code;
    this.statusCode = code === 'MISSING_PLATFORM_RAZORPAY_CONFIG' || code === 'BILLING_STORAGE_ERROR'
      ? 503
      : code === 'ORDER_NOT_FOUND'
        ? 404
        : code === 'SHOP_MISMATCH'
          ? 403
          : ['PROVIDER_ERROR', 'PLAN_LOOKUP_FAILED'].includes(code)
            ? 502
            : ['PAYMENT_NOT_CAPTURED', 'PAYMENT_MISMATCH'].includes(code)
              ? 409
              : 400;
  }
}

function fail(code, message) {
  throw new SubscriptionBillingError(code, message);
}

function requiredText(value, label) {
  if (typeof value !== 'string' || value.trim() === '') {
    fail('INVALID_INPUT', `${label} is required.`);
  }
  return value.trim();
}

function readClock(clock) {
  const value = clock();
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (!Number.isFinite(date.getTime())) {
    throw new TypeError('clock must return a valid date');
  }
  return date;
}

function safeEqualHex(expected, supplied) {
  if (typeof supplied !== 'string') return false;
  const normalized = supplied.trim().toLowerCase();
  if (!/^[\da-f]{64}$/i.test(normalized)) return false;
  const expectedBuffer = Buffer.from(expected, 'ascii');
  const suppliedBuffer = Buffer.from(normalized, 'ascii');
  return expectedBuffer.length === suppliedBuffer.length
    && timingSafeEqual(expectedBuffer, suppliedBuffer);
}

function checkoutSignatureIsValid(orderId, paymentId, signature, secret) {
  if (!orderId || !paymentId || !signature) return false;
  const expected = createHmac('sha256', secret)
    .update(`${orderId}|${paymentId}`, 'utf8')
    .digest('hex');
  return safeEqualHex(expected, signature);
}

function webhookSignatureIsValid(rawBody, signature, secret) {
  if (!Buffer.isBuffer(rawBody) || !signature) return false;
  const expected = createHmac('sha256', secret).update(rawBody).digest('hex');
  return safeEqualHex(expected, signature);
}

export function resolvePlatformRazorpayEnv(env = process.env) {
  const keyId = String(env?.PLATFORM_RAZORPAY_KEY_ID || env?.RAZORPAY_KEY_ID || '').trim();
  const keySecret = String(env?.PLATFORM_RAZORPAY_KEY_SECRET || env?.RAZORPAY_KEY_SECRET || '').trim();
  const webhookSecret = String(env?.PLATFORM_RAZORPAY_WEBHOOK_SECRET || env?.RAZORPAY_WEBHOOK_SECRET || '').trim();
  const mode = String(env?.RAZORPAY_MODE || (keyId.startsWith('rzp_live_') ? 'live' : 'test')).trim().toLowerCase() === 'live' ? 'live' : 'test';
  const missing = [];
  if (!keyId) missing.push('PLATFORM_RAZORPAY_KEY_ID / RAZORPAY_KEY_ID');
  if (!keySecret) missing.push('PLATFORM_RAZORPAY_KEY_SECRET / RAZORPAY_KEY_SECRET');
  if (!webhookSecret) missing.push('PLATFORM_RAZORPAY_WEBHOOK_SECRET / RAZORPAY_WEBHOOK_SECRET');
  return { keyId, keySecret, webhookSecret, mode, missing };
}

function priceToPaise(plan, billingCycle = 'monthly') {
  const isYearly = String(billingCycle || 'monthly').toLowerCase() === 'yearly';
  const price = isYearly
    ? (typeof plan?.priceYearly === 'number' && plan.priceYearly > 0 ? plan.priceYearly : Number(plan?.priceMonthly || 0) * 10)
    : plan?.priceMonthly;
  if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) {
    fail('INVALID_PLAN_PRICE', 'The selected subscription plan has an invalid price.');
  }
  const amountPaise = Math.round(price * 100);
  if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0
      || Math.abs(price * 100 - amountPaise) > 1e-7) {
    fail('INVALID_PLAN_PRICE', 'The selected subscription plan has an invalid price.');
  }
  return amountPaise;
}

function validateStoredOrder(order, providerOrderId) {
  if (!order
      || order.providerOrderId !== providerOrderId
      || typeof order.shopId !== 'string'
      || order.shopId.trim() === ''
      || !Number.isSafeInteger(order.amountPaise)
      || order.amountPaise <= 0
      || order.currency !== 'INR'
      || typeof order.planName !== 'string'
      || order.planName.trim() === '') {
    fail('ORDER_NOT_FOUND', 'No valid subscription checkout order was found.');
  }
  return order;
}

function isProviderPaymentValid(payment, { paymentId, orderId, amountPaise }) {
  return payment
    && payment.status === 'captured'
    && payment.id === paymentId
    && payment.order_id === orderId
    && payment.amount === amountPaise
    && payment.currency === 'INR';
}

/**
 * Construct the platform-owned subscription payment service.
 *
 * Repository contract (all methods are required):
 * - getPlan(planName) returns the current validated plan, including `name` and
 *   `priceMonthly` in INR, or null. It must not accept client-supplied prices.
 * - createCheckoutOrder(record) durably associates the provider order ID with
 *   the shop, plan, exact amount in paise, and currency before returning.
 * - getCheckoutOrderByProviderOrderId(providerOrderId) returns that trusted
 *   checkout association or null.
 * - activateSubscriptionFromPayment(input) is one atomic, idempotent
 *   transaction: record the captured payment and activate/update the shop's
 *   subscription together. Deduplicate by provider payment/order identity and
 *   return `{ alreadyProcessed: boolean }`; never activate a different shop
 *   from the stored order association.
 * - processSubscriptionWebhookEvent(input) is one atomic idempotent operation
 *   keyed by `eventId`. Record every accepted captured/failed event; a captured
 *   event must record payment and activate/update the associated subscription
 *   in the same transaction. Return `{ alreadyProcessed: boolean }` on both
 *   first processing and retries.
 *
 * Provider contract: `createOrder({keyId,keySecret,amountPaise,currency,
 * receipt,notes})` and `fetchPayment({keyId,keySecret,paymentId})`, following
 * the Razorpay provider interface. Credentials are exclusively the platform
 * environment values and are never returned by this service.
 */
export function createSubscriptionBillingService({
  provider,
  repository,
  syncShopSubscription = null,
  env = process.env,
  clock = () => new Date()
} = {}) {
  const resolvedEnv = resolvePlatformRazorpayEnv(env);
  if (resolvedEnv.missing.length) {
    const error = new SubscriptionBillingError(
      'MISSING_PLATFORM_RAZORPAY_CONFIG',
      `Missing required platform Razorpay configuration: ${resolvedEnv.missing.join(', ')}.`
    );
    throw error;
  }

  if (!provider || typeof provider.createOrder !== 'function'
      || typeof provider.fetchPayment !== 'function') {
    throw new TypeError('provider must implement createOrder and fetchPayment');
  }
  const repositoryMethods = [
    'getPlan',
    'createCheckoutOrder',
    'getCheckoutOrderByProviderOrderId',
    'activateSubscriptionFromPayment',
    'processSubscriptionWebhookEvent'
  ];
  if (!repository || repositoryMethods.some(method => typeof repository[method] !== 'function')) {
    throw new TypeError(`repository must implement: ${repositoryMethods.join(', ')}`);
  }
  if (typeof clock !== 'function') throw new TypeError('clock must be a function');
  if (syncShopSubscription !== null && typeof syncShopSubscription !== 'function') {
    throw new TypeError('syncShopSubscription must be a function when provided');
  }

  const { keyId, keySecret, webhookSecret } = resolvedEnv;

  async function getStoredOrder(providerOrderId) {
    let order;
    try {
      order = await repository.getCheckoutOrderByProviderOrderId(providerOrderId);
    } catch {
      fail('BILLING_STORAGE_ERROR', 'Could not verify the subscription checkout order.');
    }
    return validateStoredOrder(order, providerOrderId);
  }

  return Object.freeze({
    async createCheckoutOrder({ shopId, planName, billingCycle = 'monthly' } = {}) {
      const cleanShopId = requiredText(shopId, 'shopId');
      const cleanPlanName = requiredText(planName, 'planName');
      const cleanCycle = String(billingCycle || 'monthly').toLowerCase() === 'yearly' ? 'yearly' : 'monthly';
      let plan;
      try {
        plan = await repository.getPlan(cleanPlanName);
      } catch {
        fail('PLAN_LOOKUP_FAILED', 'Could not validate the subscription plan.');
      }
      if (!plan || plan.name !== cleanPlanName || plan.isActive === false) {
        fail('PLAN_NOT_FOUND', 'The selected subscription plan is not available.');
      }
      const amountPaise = priceToPaise(plan, cleanCycle);
      const receipt = `sub-${randomUUID()}`;
      let providerOrder;
      try {
        providerOrder = await provider.createOrder({
          keyId,
          keySecret,
          amountPaise,
          currency: 'INR',
          receipt,
          notes: { shop_id: cleanShopId, plan_name: cleanPlanName, billing_cycle: cleanCycle }
        });
      } catch {
        fail('PROVIDER_ERROR', 'Could not create the subscription checkout order.');
      }
      const providerOrderId = typeof providerOrder?.id === 'string'
        ? providerOrder.id.trim()
        : '';
      if (!providerOrderId) {
        fail('PROVIDER_ERROR', 'Could not create the subscription checkout order.');
      }
      const createdAt = readClock(clock).toISOString();
      const record = {
        shopId: cleanShopId,
        planName: cleanPlanName,
        billingCycle: cleanCycle,
        amountPaise,
        currency: 'INR',
        provider: 'razorpay',
        providerOrderId,
        createdAt
      };
      try {
        await repository.createCheckoutOrder(record);
      } catch {
        fail('BILLING_STORAGE_ERROR', 'Could not save the subscription checkout order.');
      }
      return {
        status: 'created',
        orderId: providerOrderId,
        amount: amountPaise,
        currency: 'INR'
      };
    },

    async verifyCheckoutPayment({
      shopId: rawShopId,
      razorpay_order_id: rawOrderId,
      razorpay_payment_id: rawPaymentId,
      razorpay_signature: signature
    } = {}) {
      const shopId = requiredText(rawShopId, 'shopId');
      const orderId = requiredText(rawOrderId, 'razorpay_order_id');
      const paymentId = requiredText(rawPaymentId, 'razorpay_payment_id');
      if (!checkoutSignatureIsValid(orderId, paymentId, signature, keySecret)) {
        fail('INVALID_CHECKOUT_SIGNATURE', 'The checkout payment signature is invalid.');
      }

      const order = await getStoredOrder(orderId);
      if (order.shopId !== shopId) {
        fail('SHOP_MISMATCH', 'The subscription checkout order does not belong to this shop.');
      }
      let payment;
      try {
        payment = await provider.fetchPayment({ keyId, keySecret, paymentId });
      } catch {
        fail('PROVIDER_ERROR', 'Could not verify the subscription payment.');
      }
      if (payment?.status !== 'captured') {
        fail('PAYMENT_NOT_CAPTURED', 'The subscription payment has not been captured.');
      }
      if (!isProviderPaymentValid(payment, { paymentId, orderId, amountPaise: order.amountPaise })) {
        fail('PAYMENT_MISMATCH', 'The subscription payment details do not match the checkout order.');
      }

      let activation;
      try {
        activation = await repository.activateSubscriptionFromPayment({
          shopId: order.shopId,
          planName: order.planName,
          provider: 'razorpay',
          providerOrderId: orderId,
          providerPaymentId: paymentId,
          amountPaise: order.amountPaise,
          currency: 'INR',
          paidAt: readClock(clock).toISOString()
        });
      } catch {
        fail('BILLING_STORAGE_ERROR', 'Could not activate the paid subscription.');
      }
      if (syncShopSubscription) {
        try {
          await syncShopSubscription({
            shopId: order.shopId,
            planName: order.planName,
            status: 'active',
            updatedAt: readClock(clock).toISOString()
          });
        } catch {
          fail('BILLING_STORAGE_ERROR', 'The subscription was activated but shop compatibility data could not be updated.');
        }
      }
      return {
        status: 'activated',
        alreadyProcessed: activation?.alreadyProcessed === true
      };
    },

    async processWebhook({ rawBody, signature, eventId: headerEventId } = {}) {
      if (!Buffer.isBuffer(rawBody)
          || !webhookSignatureIsValid(rawBody, signature, webhookSecret)) {
        fail('INVALID_WEBHOOK_SIGNATURE', 'The subscription webhook signature is invalid.');
      }

      let payload;
      try {
        payload = JSON.parse(rawBody.toString('utf8'));
      } catch {
        fail('INVALID_WEBHOOK', 'The subscription webhook payload is invalid.');
      }
      const eventType = payload?.event;
      const paymentStatus = SUPPORTED_EVENTS[eventType];
      if (!paymentStatus) {
        fail('UNSUPPORTED_WEBHOOK_EVENT', 'The subscription webhook event is not supported.');
      }
      const payloadEventId = payload?.event_id || payload?.id;
      const cleanHeaderEventId = typeof headerEventId === 'string' ? headerEventId.trim() : '';
      const cleanPayloadEventId = typeof payloadEventId === 'string' ? payloadEventId.trim() : '';
      if (cleanHeaderEventId && cleanPayloadEventId
          && cleanHeaderEventId !== cleanPayloadEventId) {
        fail('INVALID_WEBHOOK_EVENT_ID', 'The subscription webhook event ID is invalid.');
      }
      const stableEventId = cleanHeaderEventId || cleanPayloadEventId;
      if (!stableEventId || stableEventId.length > 255) {
        fail('INVALID_WEBHOOK_EVENT_ID', 'A stable subscription webhook event ID is required.');
      }

      const payment = payload?.payload?.payment?.entity;
      const providerOrderId = typeof payment?.order_id === 'string' ? payment.order_id.trim() : '';
      const paymentId = typeof payment?.id === 'string' ? payment.id.trim() : '';
      if (!providerOrderId || !paymentId || payment.status !== paymentStatus
          || !Number.isSafeInteger(payment.amount) || payment.amount <= 0
          || payment.currency !== 'INR') {
        fail('INVALID_WEBHOOK_PAYMENT', 'The subscription webhook payment is invalid.');
      }
      const order = await getStoredOrder(providerOrderId);
      if (payment.amount !== order.amountPaise || payment.currency !== order.currency) {
        fail('PAYMENT_MISMATCH', 'The subscription payment details do not match the checkout order.');
      }

      const paymentShopId = payment.notes?.shop_id || payment.notes?.shopId;
      if (paymentShopId !== undefined && paymentShopId !== order.shopId) {
        fail('SHOP_MISMATCH', 'The subscription payment shop does not match the checkout order.');
      }
      let result;
      try {
        result = await repository.processSubscriptionWebhookEvent({
          eventId: stableEventId,
          eventType,
          paymentStatus,
          shopId: order.shopId,
          planName: order.planName,
          provider: 'razorpay',
          providerOrderId,
          providerPaymentId: paymentId,
          amountPaise: order.amountPaise,
          currency: 'INR',
          receivedAt: readClock(clock).toISOString()
        });
      } catch {
        fail('BILLING_STORAGE_ERROR', 'Could not process the subscription webhook event.');
      }
      if (paymentStatus === 'captured' && syncShopSubscription) {
        try {
          await syncShopSubscription({
            shopId: order.shopId,
            planName: order.planName,
            status: 'active',
            updatedAt: readClock(clock).toISOString()
          });
        } catch {
          fail('BILLING_STORAGE_ERROR', 'The payment was processed but shop compatibility data could not be updated.');
        }
      }
      return {
        status: 'processed',
        duplicate: result?.alreadyProcessed === true
      };
    }
  });
}
