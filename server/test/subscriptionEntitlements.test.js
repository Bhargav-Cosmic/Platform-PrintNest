import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  comparePlanChanges,
  createSubscriptionEntitlementService,
  resolvePlanFeatureMap
} from '../services/subscriptions/subscriptionEntitlementService.js';
import {
  createSubscriptionBillingService,
  resolvePlatformRazorpayEnv
} from '../services/subscriptions/subscriptionBillingService.js';

test('resolvePlatformRazorpayEnv supports RAZORPAY_* and PLATFORM_RAZORPAY_* env vars', () => {
  const rz = resolvePlatformRazorpayEnv({
    RAZORPAY_KEY_ID: 'rzp_test_123456',
    RAZORPAY_KEY_SECRET: 'sec_123',
    RAZORPAY_WEBHOOK_SECRET: 'wh_123',
    RAZORPAY_MODE: 'test'
  });
  assert.equal(rz.keyId, 'rzp_test_123456');
  assert.equal(rz.mode, 'test');
  assert.deepEqual(rz.missing, []);
});

test('entitlement service enforces features by plan and blocks expired/free shops safely', async () => {
  const mockService = {
    async getSubscription(shopId) {
      if (shopId === 'shop_free') return { shopId, planName: 'Free', status: 'ACTIVE' };
      if (shopId === 'shop_expired') return { shopId, planName: 'Growth', status: 'EXPIRED' };
      return { shopId, planName: 'Growth', status: 'ACTIVE', periodStartedAt: '2026-12-01T00:00:00Z' };
    },
    async getPlan(name) {
      if (name === 'Free') return { name: 'Free', maxOrders: 50, maxPrinters: 1, maxAgents: 1 };
      return { name: 'Growth', maxOrders: 1500, maxPrinters: 25, maxAgents: 5 };
    }
  };
  const mockRepo = {
    async getUsage({ quotaType }) {
      return quotaType === 'orders' ? 1250 : 0; // >80% of 1500
    }
  };
  const ent = createSubscriptionEntitlementService({ service: mockService, repository: mockRepo });

  assert.equal(await ent.hasFeature('shop_growth', 'whatsapp_integration'), true);
  assert.equal(await ent.hasFeature('shop_free', 'whatsapp_integration'), false);
  await assert.rejects(() => ent.enforceFeatureAccess('shop_free', 'print_agent'), err => err.code === 'FEATURE_NOT_IN_PLAN');
  await assert.rejects(() => ent.enforceFeatureAccess('shop_expired', 'print_agent'), err => err.code === 'SUBSCRIPTION_INACTIVE');

  const limitCheck = await ent.checkUsageLimit('shop_growth', 'max_orders', 1);
  assert.equal(limitCheck.warning80, true);
  assert.equal(limitCheck.reached100, false);
  assert.equal(limitCheck.allowed, true);
});

test('comparePlanChanges identifies unlocked and restricted features on upgrade/downgrade', () => {
  const freePlan = { name: 'Free', featureEntitlements: resolvePlanFeatureMap({ name: 'Free' }) };
  const growthPlan = { name: 'Growth', featureEntitlements: resolvePlanFeatureMap({ name: 'Growth' }) };

  const upgrade = comparePlanChanges(freePlan, growthPlan);
  assert.ok(upgrade.unlockedFeatures.some(f => f.featureKey === 'whatsapp_integration'));
  assert.equal(upgrade.restrictedFeatures.length, 0);

  const downgrade = comparePlanChanges(growthPlan, freePlan);
  assert.ok(downgrade.restrictedFeatures.some(f => f.featureKey === 'whatsapp_integration'));
});

test('billing service supports yearly billingCycle checkout using RAZORPAY_* env vars', async () => {
  const orders = [];
  const billing = createSubscriptionBillingService({
    env: {
      RAZORPAY_KEY_ID: 'rzp_test_999999',
      RAZORPAY_KEY_SECRET: 'secret_999',
      RAZORPAY_WEBHOOK_SECRET: 'wh_999',
      RAZORPAY_MODE: 'test'
    },
    provider: {
      async createOrder({ amountPaise }) {
        return { id: `order_${amountPaise}` };
      },
      async fetchPayment() {
        return {};
      }
    },
    repository: {
      async getPlan() {
        return { name: 'Growth', priceMonthly: 249, priceYearly: 2490, isActive: true };
      },
      async createCheckoutOrder(rec) {
        orders.push(rec);
      },
      async getCheckoutOrderByProviderOrderId() { return null; },
      async activateSubscriptionFromPayment() {},
      async processSubscriptionWebhookEvent() {}
    }
  });

  const res = await billing.createCheckoutOrder({ shopId: 'shop_1', planName: 'Growth', billingCycle: 'yearly' });
  assert.equal(res.amount, 249000);
  assert.equal(orders[0].billingCycle, 'yearly');
});
