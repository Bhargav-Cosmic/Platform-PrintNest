import express from 'express';
import { verifyShopSession } from './auth.js';
import { shopRepository } from '../repositories/index.js';
import { defaultRazorpayProvider } from '../services/payments/razorpayProvider.js';
import {
  subscriptionRepository,
  subscriptionService
} from '../services/subscriptions/index.js';
import { ensureSubscription } from '../services/subscriptions/orderQuota.js';
import { createSubscriptionBillingService } from '../services/subscriptions/subscriptionBillingService.js';
import { isSubscriptionSchemaMissing, subscriptionUnavailableDetails } from '../services/subscriptions/errors.js';

function requireShopSession(req, res, next) {
  const requestedShopId = req.query.shop_id || req.body?.shop_id || null;
  return verifyShopSession(req, res, next, requestedShopId);
}

function eligibleStatus(status) {
  return status === 'TRIALING' || status === 'ACTIVE';
}

function subscriptionErrorResponse(res, error, fallbackMessage) {
  if (isSubscriptionSchemaMissing(error)) {
    const details = subscriptionUnavailableDetails(error);
    return res.status(details.status).json({ success: false, code: details.code, message: details.message });
  }
  return res.status(error.statusCode || 500).json({
    success: false,
    message: error.message || fallbackMessage
  });
}

export function createSubscriptionsRouter(
  service = subscriptionService,
  shops = shopRepository,
  billingService = null
) {
  const router = express.Router();
  let resolvedBillingService = billingService;

  function getBillingService() {
    if (!resolvedBillingService) {
      resolvedBillingService = createSubscriptionBillingService({
        provider: defaultRazorpayProvider,
        repository: subscriptionRepository,
        syncShopSubscription: async ({ shopId, planName, status, updatedAt }) => {
          const updated = await shops.update(shopId, {
            subscription_plan: planName,
            subscription_status: status,
            trial_days_left: 0,
            updated_at: updatedAt
          });
          if (!updated) throw new Error('Shop compatibility record was not found.');
        }
      });
    }
    return resolvedBillingService;
  }

  async function getOrProvisionSubscription(shopId) {
    const shop = await shops.getById(shopId);
    if (!shop) return null;
    return ensureSubscription(shop, service);
  }

  router.get('/plans', requireShopSession, async (_req, res) => {
    try {
      return res.json({ success: true, data: await service.listPlans() });
    } catch (error) {
      return subscriptionErrorResponse(res, error, 'Unable to load subscription plans.');
    }
  });

  router.get('/status', requireShopSession, async (req, res) => {
    try {
      const shopId = req.shopMembership?.shop_id || req.query.shop_id || 'shop_smart_print';
      const subscription = await getOrProvisionSubscription(shopId);
      if (!subscription) {
        return res.status(404).json({ success: false, message: 'Shop not found.' });
      }
      const plan = await service.getPlan(subscription.planName);
      return res.json({
        success: true,
        data: {
          subscription,
          plan,
          eligible: eligibleStatus(subscription.status)
        }
      });
    } catch (error) {
      return subscriptionErrorResponse(res, error, 'Unable to load subscription status.');
    }
  });

  router.post('/checkout', requireShopSession, async (req, res) => {
    try {
      const shopId = req.shopMembership?.shop_id || req.body?.shop_id || 'shop_smart_print';
      const subscription = await getOrProvisionSubscription(shopId);
      if (!subscription) {
        return res.status(404).json({ success: false, message: 'Shop not found.' });
      }
      const result = await getBillingService().createCheckoutOrder({
        shopId,
        planName: req.body?.plan_name || req.body?.planName
      });
      return res.status(201).json({
        success: true,
        data: {
          ...result,
          keyId: String(process.env.PLATFORM_RAZORPAY_KEY_ID || '').trim()
        }
      });
    } catch (error) {
      return subscriptionErrorResponse(res, error, 'Unable to create subscription checkout.');
    }
  });

  router.post('/verify', requireShopSession, async (req, res) => {
    try {
      const shopId = req.shopMembership?.shop_id || req.body?.shop_id || 'shop_smart_print';
      const result = await getBillingService().verifyCheckoutPayment({
        shopId,
        razorpay_order_id: req.body?.razorpay_order_id,
        razorpay_payment_id: req.body?.razorpay_payment_id,
        razorpay_signature: req.body?.razorpay_signature
      });
      const subscription = await service.getSubscription(shopId);
      return res.json({
        success: true,
        data: {
          ...result,
          subscription
        }
      });
    } catch (error) {
      return subscriptionErrorResponse(res, error, 'Unable to verify subscription payment.');
    }
  });

  return router;
}

export default createSubscriptionsRouter();
