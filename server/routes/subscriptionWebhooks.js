import express from 'express';
import { shopRepository } from '../repositories/index.js';
import { defaultRazorpayProvider } from '../services/payments/razorpayProvider.js';
import { subscriptionRepository } from '../services/subscriptions/index.js';
import { createSubscriptionBillingService } from '../services/subscriptions/subscriptionBillingService.js';

export function createSubscriptionWebhookRouter(billingServiceFactory = null, shops = shopRepository) {
  const router = express.Router();
  let resolvedBillingService = null;

  function getBillingService() {
    if (!resolvedBillingService) {
      resolvedBillingService = billingServiceFactory
        ? billingServiceFactory()
        : createSubscriptionBillingService({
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

  router.post('/subscriptions/razorpay', express.raw({ type: 'application/json' }), async (req, res) => {
    try {
      const result = await getBillingService().processWebhook({
        rawBody: req.body,
        signature: req.get('x-razorpay-signature') || '',
        eventId: req.get('x-razorpay-event-id') || ''
      });
      return res.status(200).json({ success: true, data: result });
    } catch (error) {
      return res.status(error.statusCode || 500).json({
        success: false,
        message: error.message || 'Subscription webhook processing failed.'
      });
    }
  });

  return router;
}

export default createSubscriptionWebhookRouter();
