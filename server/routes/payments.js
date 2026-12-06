import express from 'express';
import { verifyShopSession, findCustomerSession } from './auth.js';
import { store } from '../data/store.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { buildCanonicalOrderQuoteContext, finalizeCanonicalOrderCreation } from './orders.js';
import { createPaymentService } from '../services/payments/paymentService.js';
import { getShopPublicPaymentSummary } from '../services/payments/paymentRepository.js';
import { resolvePublicServerUrl } from '../services/publicUrl.js';

function getBaseUrl(req) {
  if (process.env.NODE_ENV === 'production') {
    return resolvePublicServerUrl(req);
  }
  const resolved = resolvePublicServerUrl(req);
  if (resolved && !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(resolved)) {
    return resolved;
  }
  // In local dev without an explicit public webhook tunnel, show the configured production domain for Razorpay dashboard entry
  return (process.env.WEBHOOK_BASE_URL || process.env.PRODUCTION_URL || '').trim().replace(/\/+$/, '')
    || resolvePublicServerUrl(null, { ...process.env, NODE_ENV: 'production' });
}

function resolveShopId(req) {
  return req.shopMembership?.shop_id || req.query.shop_id || req.body?.shop_id || 'shop_smart_print';
}

export function createPaymentsRouter(paymentService) {
  const router = express.Router();

  // Public customer-safe shop payment capability endpoint
  router.get('/public/:slugOrId', (req, res) => {
    const key = String(req.params.slugOrId || '').trim();
    const shop = store.getShopById(key) || store.getShopBySlug(key);
    if (!shop) {
      return res.status(404).json({ success: false, message: 'Shop not found' });
    }
    return res.json({
      success: true,
      data: getShopPublicPaymentSummary(shop.id)
    });
  });

  // Customer checkout: create server-priced order + Razorpay order in paise
  router.post('/checkout/create-order', rateLimit({ windowMs: 60_000, max: 30, keyPrefix: 'pay-create-order' }), async (req, res) => {
    try {
      const getHeader = (h) => (typeof req.get === 'function' ? req.get(h) : (req.headers?.[h.toLowerCase()])) || '';
      const authorization = getHeader('authorization');
      const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : getHeader('x-customer-token');
      const authenticatedCustomer = token ? findCustomerSession(token) : null;

      const result = await paymentService.createCheckoutOrder({
        body: req.body,
        authenticatedCustomer,
        app: req.app,
        baseUrl: getBaseUrl(req)
      });

      return res.status(201).json({
        success: true,
        ...result
      });
    } catch (error) {
      return res.status(error.statusCode || 500).json({
        success: false,
        message: error.message || 'Unable to initiate online checkout.'
      });
    }
  });

  // Customer checkout: verify Razorpay signature & release print job once
  router.post('/checkout/verify', rateLimit({ windowMs: 60_000, max: 40, keyPrefix: 'pay-verify' }), async (req, res) => {
    try {
      const result = await paymentService.verifyCheckoutPayment({
        orderId: req.body?.orderId,
        shopId: req.body?.shopId || null,
        razorpay_order_id: req.body?.razorpay_order_id,
        razorpay_payment_id: req.body?.razorpay_payment_id,
        razorpay_signature: req.body?.razorpay_signature,
        io: req.app?.get ? req.app.get('io') : null,
        ipAddress: req.ip || null
      });
      return res.json({
        success: true,
        ...result
      });
    } catch (error) {
      return res.status(error.statusCode || 500).json({
        success: false,
        message: error.message || 'Payment verification failed.'
      });
    }
  });

  // Admin payment management routes (strict tenant & role enforcement)
  const adminMiddleware = [
    (req, res, next) => {
      const requestedShopId = req.query.shop_id || req.body?.shop_id || null;
      return verifyShopSession(req, res, next, requestedShopId);
    },
    (req, res, next) => {
      const role = req.shopMembership?.role || 'shop_owner';
      const canView = ['shop_owner', 'shop_manager', 'platform_admin'].includes(role);
      if (!canView) {
        return res.status(403).json({ success: false, message: 'Only shop owners and managers can access payment gateway settings.' });
      }
      return next();
    }
  ];

  router.get('/admin/config', ...adminMiddleware, async (req, res) => {
    try {
      const shopId = resolveShopId(req);
      const data = await paymentService.getAdminPaymentState(shopId, { baseUrl: getBaseUrl(req) });
      return res.json({ success: true, data });
    } catch (error) {
      return res.status(error.statusCode || 500).json({ success: false, message: error.message });
    }
  });

  router.put('/admin/config', ...adminMiddleware, async (req, res) => {
    try {
      const shopId = resolveShopId(req);
      const result = await paymentService.updateAdminPaymentConfig(shopId, req.body || {}, {
        actorId: req.shopAccount?.id || 'shop-admin',
        ipAddress: req.ip || null,
        baseUrl: getBaseUrl(req)
      });
      return res.json({ success: true, data: result });
    } catch (error) {
      return res.status(error.statusCode || 500).json({
        success: false,
        message: error.message,
        config: error.config || undefined
      });
    }
  });

  router.post('/admin/test-connection', ...adminMiddleware, async (req, res) => {
    try {
      const shopId = resolveShopId(req);
      const result = await paymentService.testAdminConnection(shopId, req.body || {}, {
        actorId: req.shopAccount?.id || 'shop-admin',
        ipAddress: req.ip || null,
        baseUrl: getBaseUrl(req)
      });
      return res.json({ success: true, data: result });
    } catch (error) {
      return res.status(error.statusCode || 500).json({ success: false, message: error.message });
    }
  });

  router.post('/admin/disconnect', ...adminMiddleware, async (req, res) => {
    try {
      const shopId = resolveShopId(req);
      const result = await paymentService.disconnectGateway(shopId, {
        mode: req.body?.mode || null,
        actorId: req.shopAccount?.id || 'shop-admin',
        ipAddress: req.ip || null,
        baseUrl: getBaseUrl(req)
      });
      return res.json({ success: true, data: result });
    } catch (error) {
      return res.status(error.statusCode || 500).json({ success: false, message: error.message });
    }
  });

  router.post('/admin/refunds', ...adminMiddleware, async (req, res) => {
    try {
      const shopId = resolveShopId(req);
      const result = await paymentService.issueRefund({
        shopId,
        transactionId: req.body?.transactionId,
        amountPaise: req.body?.amountPaise ? Number(req.body.amountPaise) : null,
        reason: req.body?.reason || 'Merchant refund',
        actorId: req.shopAccount?.id || 'shop-admin',
        ipAddress: req.ip || null
      });
      return res.status(201).json({ success: true, data: result });
    } catch (error) {
      return res.status(error.statusCode || 500).json({ success: false, message: error.message });
    }
  });

  router.get('/admin/webhook-status', ...adminMiddleware, async (req, res) => {
    try {
      const shopId = resolveShopId(req);
      const state = await paymentService.getAdminPaymentState(shopId, { baseUrl: getBaseUrl(req) });
      const activeMode = state.config?.active_mode === 'live' ? 'live' : 'test';
      const modeState = state.config?.[activeMode] || {};
      const webhookUrl = state.webhook_url || `${getBaseUrl(req)}/api/webhooks/razorpay/${shopId}`;
      const isLocalhost = /^https?:\/\/(localhost|127\.0\.0\.1)/i.test(webhookUrl);
      return res.json({
        success: true,
        data: {
          shop_id: shopId,
          active_mode: activeMode,
          webhook_url: webhookUrl,
          is_public_https: /^https:\/\//i.test(webhookUrl) && !isLocalhost,
          is_localhost: isLocalhost,
          webhook_secret_configured: Boolean(modeState.has_webhook_secret || modeState.webhook_secret_set),
          gateway_connected: modeState.connection_status === 'connected',
          connection_status: modeState.connection_status || 'not_configured',
          last_verified_at: modeState.last_tested_at || null
        }
      });
    } catch (error) {
      return res.status(error.statusCode || 500).json({ success: false, message: error.message });
    }
  });

  router.post('/admin/test-webhook-check', ...adminMiddleware, async (req, res) => {
    try {
      const shopId = resolveShopId(req);
      const state = await paymentService.getAdminPaymentState(shopId, { baseUrl: getBaseUrl(req) });
      const activeMode = state.config?.active_mode === 'live' ? 'live' : 'test';
      const modeState = state.config?.[activeMode] || {};
      const webhookUrl = state.webhook_url || `${getBaseUrl(req)}/api/webhooks/razorpay/${shopId}`;
      const checks = {
        keys_connected: modeState.connection_status === 'connected',
        webhook_secret_saved: Boolean(modeState.has_webhook_secret || modeState.webhook_secret_set),
        https_reachable_url: /^https:\/\//i.test(webhookUrl) && !/^https?:\/\/(localhost|127\.0\.0\.1)/i.test(webhookUrl)
      };
      return res.json({
        success: true,
        data: {
          ready: checks.keys_connected && checks.webhook_secret_saved && checks.https_reachable_url,
          checks,
          webhook_url: webhookUrl,
          active_mode: activeMode
        }
      });
    } catch (error) {
      return res.status(error.statusCode || 500).json({ success: false, message: error.message });
    }
  });

  return router;
}

export const defaultPaymentService = createPaymentService({
  orderCtxBuilder: buildCanonicalOrderQuoteContext,
  orderFinalizer: finalizeCanonicalOrderCreation
});

export default createPaymentsRouter(defaultPaymentService);
