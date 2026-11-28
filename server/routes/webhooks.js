import express from 'express';
import { defaultPaymentService } from './payments.js';

export function createWebhooksRouter(paymentService = defaultPaymentService) {
  const router = express.Router();

  const handleRazorpayWebhook = async (req, res) => {
    try {
      const signature = req.get('x-razorpay-signature') || '';
      const eventIdHeader = req.get('x-razorpay-event-id') || '';
      const rawBody = req.body;

      const result = await paymentService.processRazorpayWebhook({
        shopIdHint: req.params.shopId || null,
        rawBody,
        signature,
        eventIdHeader,
        io: req.app?.get ? req.app.get('io') : null,
        ipAddress: req.ip || null
      });

      return res.status(200).json({ success: true, ...result });
    } catch (error) {
      return res.status(error.statusCode || 500).json({
        success: false,
        message: error.message || 'Webhook processing error'
      });
    }
  };

  router.post('/razorpay/:shopId', express.raw({ type: 'application/json' }), handleRazorpayWebhook);
  router.post('/razorpay', express.raw({ type: 'application/json' }), handleRazorpayWebhook);

  return router;
}

export default createWebhooksRouter(defaultPaymentService);
