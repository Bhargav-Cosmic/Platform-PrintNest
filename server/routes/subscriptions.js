import express from 'express';
import { verifyShopSession } from './auth.js';
import { shopRepository } from '../repositories/index.js';
import { defaultRazorpayProvider } from '../services/payments/razorpayProvider.js';
import {
  subscriptionRepository,
  subscriptionService
} from '../services/subscriptions/index.js';
import { ensureSubscription } from '../services/subscriptions/orderQuota.js';
import {
  createSubscriptionBillingService,
  resolvePlatformRazorpayEnv
} from '../services/subscriptions/subscriptionBillingService.js';
import {
  FEATURE_CATALOG,
  comparePlanChanges,
  createSubscriptionEntitlementService,
  resolvePlanFeatureMap
} from '../services/subscriptions/subscriptionEntitlementService.js';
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
  const entitlementService = createSubscriptionEntitlementService({ service });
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
      const plans = await service.listPlans();
      return res.json({
        success: true,
        data: plans.map(plan => ({
          ...plan,
          priceYearly: typeof plan.priceYearly === 'number' && plan.priceYearly > 0 ? plan.priceYearly : Math.round((plan.priceMonthly || 0) * 10),
          featureEntitlements: resolvePlanFeatureMap(plan)
        })),
        featuresCatalog: FEATURE_CATALOG
      });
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
      const entitlements = await entitlementService.getShopEntitlements(shopId);
      const rzEnv = resolvePlatformRazorpayEnv();
      return res.json({
        success: true,
        data: {
          subscription,
          plan,
          entitlements,
          eligible: eligibleStatus(subscription.status),
          razorpayConfigured: rzEnv.missing.length === 0,
          razorpayMode: rzEnv.mode
        }
      });
    } catch (error) {
      return subscriptionErrorResponse(res, error, 'Unable to load subscription status.');
    }
  });

  router.get('/entitlements', requireShopSession, async (req, res) => {
    try {
      const shopId = req.shopMembership?.shop_id || req.query.shop_id || 'shop_smart_print';
      await getOrProvisionSubscription(shopId);
      const entitlements = await entitlementService.getShopEntitlements(shopId);
      return res.json({ success: true, data: entitlements });
    } catch (error) {
      return subscriptionErrorResponse(res, error, 'Unable to load shop entitlements.');
    }
  });

  router.post('/preview-change', requireShopSession, async (req, res) => {
    try {
      const shopId = req.shopMembership?.shop_id || req.body?.shop_id || 'shop_smart_print';
      const subscription = await getOrProvisionSubscription(shopId);
      if (!subscription) {
        return res.status(404).json({ success: false, message: 'Shop not found.' });
      }
      const targetPlanName = String(req.body?.plan_name || req.body?.planName || '').trim();
      const [currentPlan, targetPlan] = await Promise.all([
        service.getPlan(subscription.planName),
        service.getPlan(targetPlanName)
      ]);
      if (!targetPlan) {
        return res.status(404).json({ success: false, message: 'Target subscription plan not found.' });
      }
      const diff = comparePlanChanges(currentPlan, targetPlan);
      return res.json({
        success: true,
        data: {
          currentPlan: currentPlan?.name || subscription.planName,
          targetPlan: targetPlan.name,
          ...diff
        }
      });
    } catch (error) {
      return subscriptionErrorResponse(res, error, 'Unable to preview plan change.');
    }
  });

  router.post('/checkout', requireShopSession, async (req, res) => {
    try {
      const shopId = req.shopMembership?.shop_id || req.body?.shop_id || 'shop_smart_print';
      const subscription = await getOrProvisionSubscription(shopId);
      if (!subscription) {
        return res.status(404).json({ success: false, message: 'Shop not found.' });
      }
      const planName = req.body?.plan_name || req.body?.planName;
      const billingCycle = String(req.body?.billing_cycle || req.body?.billingCycle || 'monthly').toLowerCase() === 'yearly' ? 'yearly' : 'monthly';
      const targetPlan = await service.getPlan(planName);
      if (targetPlan && Number(targetPlan.priceMonthly) === 0 && Number(targetPlan.priceYearly || 0) === 0) {
        await service.assignPlatformPlan({
          shopId,
          planName: targetPlan.name,
          status: 'ACTIVE',
          reason: 'Shop owner switched to Free plan',
          actorId: shopId
        });
        const entitlements = await entitlementService.refreshShopEntitlements(shopId);
        return res.status(200).json({
          success: true,
          data: {
            status: 'activated',
            freePlan: true,
            entitlements
          }
        });
      }
      const result = await getBillingService().createCheckoutOrder({
        shopId,
        planName,
        billingCycle
      });
      return res.status(201).json({
        success: true,
        data: {
          ...result,
          keyId: resolvePlatformRazorpayEnv().keyId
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
      const entitlements = await entitlementService.refreshShopEntitlements(shopId);
      return res.json({
        success: true,
        data: {
          ...result,
          subscription,
          entitlements
        }
      });
    } catch (error) {
      return subscriptionErrorResponse(res, error, 'Unable to verify subscription payment.');
    }
  });

  router.post('/cancel', requireShopSession, async (req, res) => {
    try {
      const shopId = req.shopMembership?.shop_id || req.body?.shop_id || 'shop_smart_print';
      const subscription = await getOrProvisionSubscription(shopId);
      if (!subscription) {
        return res.status(404).json({ success: false, message: 'Shop not found.' });
      }
      const reason = String(req.body?.reason || 'Cancelled by shop owner').trim();
      const updated = await service.assignPlatformPlan({
        shopId,
        planName: subscription.planName,
        status: 'CANCELLED',
        reason: reason.length >= 8 ? reason : 'Cancelled by shop owner',
        actorId: shopId
      });
      await shops.update(shopId, { subscription_status: 'cancelled', updated_at: new Date().toISOString() }).catch(() => {});
      const entitlements = await entitlementService.refreshShopEntitlements(shopId);
      return res.json({ success: true, data: { subscription: updated, entitlements } });
    } catch (error) {
      return subscriptionErrorResponse(res, error, 'Unable to cancel subscription.');
    }
  });

  router.get('/payments', requireShopSession, async (req, res) => {
    try {
      const shopId = req.shopMembership?.shop_id || req.query.shop_id || 'shop_smart_print';
      const state = typeof subscriptionRepository.readLocalState === 'function'
        ? await subscriptionRepository.readLocalState().catch(() => null)
        : null;
      const payments = (state?.subscriptionPayments || []).filter(p => p.shopId === shopId);
      return res.json({ success: true, data: payments });
    } catch (error) {
      return subscriptionErrorResponse(res, error, 'Unable to load subscription payment history.');
    }
  });

  return router;
}

export default createSubscriptionsRouter();
