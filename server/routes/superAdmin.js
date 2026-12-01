import express from 'express';
import { randomBytes } from 'crypto';
import { v4 as uuidv4 } from 'uuid';
import { store } from '../data/store.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { paymentRepository, sanitizePaymentConfigForAdmin } from '../services/payments/paymentRepository.js';
import { shopRepository } from '../repositories/index.js';
import { subscriptionService } from '../services/subscriptions/index.js';
import { ensureSubscription } from '../services/subscriptions/orderQuota.js';
import { createSubscriptionSchemaError, isSubscriptionSchemaMissing, subscriptionUnavailableDetails } from '../services/subscriptions/errors.js';
import {
  requirePlatformAdmin,
  activeSuperAdminSessions,
  getSuperAdminToken,
  matchesSuperAdminToken,
  purgeExpiredSuperAdminSessions,
  SUPER_ADMIN_SESSION_TTL_MS
} from '../middleware/platformAdmin.js';

const router = express.Router();
router.use(requirePlatformAdmin);

export { isSubscriptionSchemaMissing };

export async function loadPlatformSubscriptionOverview(shops, service) {
  try {
    const [subscriptions, plans] = await Promise.all([
      Promise.all(shops.map(shop => ensureSubscription(shop, service))),
      service.listPlans()
    ]);
    return { subscriptions, plans, schemaReady: true };
  } catch (error) {
    if (!isSubscriptionSchemaMissing(error)) throw error;
    throw createSubscriptionSchemaError(error);
  }
}

async function verifySubscriptionSchema() {
  const shops = store.getAllShops();
  const checks = [subscriptionService.listPlans()];
  if (shops[0]) checks.push(subscriptionService.getSubscription(shops[0].id));
  await Promise.all(checks);
}

function subscriptionUnavailableResponse(res, error) {
  const details = subscriptionUnavailableDetails(error);
  return res.status(503).json({
    success: false,
    code: details.code,
    message: details.message
  });
}

export function serializePlatformShop(shop) {
  const safeShop = { ...shop };
  delete safeShop.agent_token;
  return safeShop;
}

export function serializePlatformOrder(order) {
  return {
    id: order.id,
    customer_name: order.customer_name,
    type: order.type,
    files: (order.files || []).map(file => ({ original_name: file.original_name })),
    pricing_breakdown: order.pricing_breakdown,
    payment: order.payment ? { method: order.payment.method, status: order.payment.status } : null,
    status: order.status,
    created_at: order.created_at
  };
}

/**
 * Super Admin Login
 */
router.post('/login', rateLimit({ windowMs: 15 * 60 * 1000, max: 5, keyPrefix: 'platform-admin-login' }), (req, res) => {
  const { email, username, password } = req.body;
  const identifier = String(email || username || '').trim().toLowerCase();
  const pwd = String(password || '');
  const configuredToken = getSuperAdminToken();
  const configuredEmail = (process.env.SUPER_ADMIN_EMAIL || 'superadmin').trim().toLowerCase();

  if (!configuredToken) {
    return res.status(503).json({ success: false, message: 'Platform administrator access is not configured.' });
  }
  if (identifier !== configuredEmail || !matchesSuperAdminToken(pwd, configuredToken)) {
    return res.status(401).json({ success: false, message: 'Invalid SuperAdmin username or password.' });
  }

  purgeExpiredSuperAdminSessions();
  const token = `satok_${randomBytes(24).toString('hex')}`;
  activeSuperAdminSessions.set(token, Date.now() + SUPER_ADMIN_SESSION_TTL_MS);

  return res.json({
    success: true,
    data: {
      token,
      user: {
        role: 'platform_super_admin',
        name: 'Platform Super Admin',
        email: configuredEmail
      }
    }
  });
});

router.post('/logout', (req, res) => {
  const authorization = req.get('authorization') || '';
  const supplied = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
  activeSuperAdminSessions.delete(supplied);
  return res.json({ success: true });
});

/**
 * Super Admin Overview Metrics
 */
router.get('/overview', async (req, res) => {
  const shops = store.getAllShops();
  let subscriptionOverview;
  try {
    subscriptionOverview = await loadPlatformSubscriptionOverview(
      shops,
      subscriptionService
    );
  } catch (error) {
    return subscriptionUnavailableResponse(res, error);
  }
  const { subscriptions, plans } = subscriptionOverview;
  const subscriptionByShopId = new Map(
    shops.map((shop, index) => [shop.id, subscriptions[index]])
  );
  const totalOrders = store.orders.length;
  const activeShops = shops.filter(s => s.status === 'active').length;
  const suspendedShops = shops.filter(s => s.status === 'suspended').length;
  const onlineAgents = shops.filter(s => s.agent_status?.connected).length;

  const totalPlatformVolume = store.orders
    .filter(o => o.payment && (o.payment.status === 'paid' || o.payment.status === 'pay_at_counter'))
    .reduce((sum, o) => sum + (o.pricing_breakdown?.total_amount || 0), 0);
  const activeSubscriptions = subscriptions.filter(subscription => subscription?.status === 'ACTIVE').length;
  const trialShops = subscriptions.filter(subscription => subscription?.status === 'TRIALING').length;

  return res.json({
    success: true,
    data: {
      metrics: {
        total_shops: shops.length,
        active_shops: activeShops,
        suspended_shops: suspendedShops,
        online_agents: onlineAgents,
        total_orders_processed: totalOrders,
        total_platform_volume: Math.round(totalPlatformVolume),
        active_subscriptions: activeSubscriptions,
        trial_shops: trialShops
      },
      subscription_plans: plans,
      shops: shops.map(s => {
        const shopOrders = store.orders.filter(o => o.shop_id === s.id);
        const revenue = shopOrders
          .filter(o => o.payment?.status === 'paid')
          .reduce((sum, o) => sum + (o.pricing_breakdown?.total_amount || 0), 0);
        const counterDue = shopOrders
          .filter(o => o.payment?.status === 'pay_at_counter')
          .reduce((sum, o) => sum + (o.pricing_breakdown?.total_amount || 0), 0);
        const subscription = subscriptionByShopId.get(s.id);
        const trialDaysLeft = subscription?.status === 'TRIALING'
          ? (subscription.trialEndsAt
            ? Math.max(0, Math.ceil((new Date(subscription.trialEndsAt).getTime() - Date.now()) / 86400000))
            : Math.max(0, Number(s.trial_days_left) || 0))
          : 0;

        return {
          id: s.id,
          name: s.name,
          slug: s.slug,
          owner_name: s.owner_name,
          email: s.email,
          phone: s.phone,
          city: s.city,
          address: s.address || '',
          upi_id: s.upi_id || '',
          accepting_orders: s.accepting_orders !== false,
          plan: subscription?.planName || s.subscription_plan || 'Starter',
          status: s.status || 'active',
          subscription_status: (subscription?.status || s.subscription_status || 'trial').toLowerCase(),
          trial_days_left: trialDaysLeft,
          agent_connected: Boolean(s.agent_status?.connected),
          agent_version: s.agent_status?.version || 'N/A',
          printers_count: s.agent_status?.detected_printers?.length || 0,
          total_revenue: Math.round(revenue),
          counter_due: Math.round(counterDue),
          orders_count: shopOrders.length
        };
      })
    }
  });
});

function emitShopUpdate(req, shop) {
  const io = req.app.get('io');
  if (io && shop?.id) {
    io.to(`shop_${shop.id}`).emit('SHOP_UPDATED', serializePlatformShop(shop));
  }
}

/**
 * Toggle Shop Status (Active vs Suspended)
 */
router.patch('/shops/:id/status', (req, res) => {
  const { id } = req.params;
  const { status } = req.body;

  if (!['active', 'suspended'].includes(status)) {
    return res.status(400).json({ success: false, message: 'Status must be active or suspended.' });
  }

  const updated = store.updateShop(id, { status });
  if (!updated) return res.status(404).json({ success: false, message: 'Shop not found' });

  emitShopUpdate(req, updated);
  return res.json({ success: true, data: { id: updated.id, status: updated.status } });
});

/**
 * Update Shop Details from SuperAdmin (Reflects directly in Shop & Storefront)
 */
router.patch('/shops/:id', (req, res) => {
  const { id } = req.params;
  const shop = store.getShopById(id);
  if (!shop) return res.status(404).json({ success: false, message: 'Shop not found' });

  const updates = {};
  const { name, owner_name, email, phone, city, address, upi_id, accepting_orders } = req.body || {};

  if (typeof name === 'string' && name.trim()) updates.name = name.trim();
  if (typeof owner_name === 'string' && owner_name.trim()) updates.owner_name = owner_name.trim();
  if (typeof email === 'string') updates.email = email.trim();
  if (typeof phone === 'string') updates.phone = phone.trim();
  if (typeof city === 'string') updates.city = city.trim();
  if (typeof address === 'string') updates.address = address.trim();
  if (typeof upi_id === 'string') updates.upi_id = upi_id.trim();
  if (typeof accepting_orders === 'boolean') updates.accepting_orders = accepting_orders;

  if (Object.keys(updates).length === 0) {
    return res.status(400).json({ success: false, message: 'No valid shop fields provided to update.' });
  }

  const updated = store.updateShop(id, updates);
  emitShopUpdate(req, updated);
  return res.json({ success: true, data: serializePlatformShop(updated) });
});

/**
 * Extend or Set Shop Free Trial
 */
router.patch('/shops/:id/trial', async (req, res) => {
  const { id } = req.params;
  const { trial_days_left, add_days, subscription_status } = req.body;
  const shop = store.getShopById(id);
  if (!shop) return res.status(404).json({ success: false, message: 'Shop not found' });
  try {
    await verifySubscriptionSchema();
  } catch (error) {
    return subscriptionUnavailableResponse(res, error);
  }

  const updates = {};
  if (typeof add_days === 'number' && Number.isFinite(add_days) && add_days > 0) {
    updates.trial_days_left = Math.max(0, shop.trial_days_left || 0) + Math.round(add_days);
  } else if (typeof trial_days_left === 'number' && Number.isFinite(trial_days_left)) {
    updates.trial_days_left = Math.max(0, Math.round(trial_days_left));
  }
  if (subscription_status) updates.subscription_status = subscription_status;

  const updated = store.updateShop(id, updates);
  emitShopUpdate(req, updated);

  return res.json({
    success: true,
    data: {
      id: updated.id,
      trial_days_left: updated.trial_days_left,
      subscription_status: updated.subscription_status
    }
  });
});

/**
 * Upgrade or Change Shop Subscription Plan
 */
router.patch('/shops/:id/plan', async (req, res) => {
  const { id } = req.params;
  const { plan, reason } = req.body;
  if (typeof reason !== 'string' || reason.trim().length < 8) {
    return res.status(400).json({ success: false, message: 'Provide an audit reason of at least 8 characters.' });
  }
  let selectedPlan;
  let shop;
  try {
    selectedPlan = await subscriptionService.getPlan(plan);
    shop = await shopRepository.getById(id);
  } catch (error) {
    if (isSubscriptionSchemaMissing(error)) return subscriptionUnavailableResponse(res, error);
    return res.status(503).json({ success: false, message: error.message || 'Subscription plan lookup failed.' });
  }
  if (!selectedPlan || selectedPlan.isActive === false) {
    return res.status(400).json({ success: false, message: 'Invalid plan selected' });
  }
  if (!shop) {
    return res.status(404).json({ success: false, message: 'Shop not found' });
  }

  let subscription;
  try {
    subscription = await subscriptionService.setPlan({
      shopId: id,
      planName: selectedPlan.name,
      reason,
      actorId: (process.env.SUPER_ADMIN_EMAIL || 'platform_super_admin').trim()
    });
  } catch (error) {
    const statusCode = error.code === 'SHOP_NOT_FOUND' ? 404
      : error.code === 'SUBSCRIPTION_PLAN_NOT_FOUND' ? 400
        : error.code === 'SUBSCRIPTION_OVERRIDE_INVALID' ? 400
          : 503;
    return res.status(statusCode)
      .json({ success: false, code: error.code, message: error.message });
  }
  const updates = {
    subscription_plan: subscription.planName,
    subscription_status: 'active',
    trial_days_left: 0,
    updated_at: subscription.updatedAt
  };

  // Clamp selected printers if the downgraded plan allows fewer machines
  const currentPrinters = shop.agent_status?.selected_printers || [];
  if (selectedPlan.maxPrinters !== null && currentPrinters.length > selectedPlan.maxPrinters) {
    updates.agent_status = {
      ...shop.agent_status,
      selected_printers: currentPrinters.slice(0, selectedPlan.maxPrinters)
    };
  }

  let updated;
  try {
    updated = await shopRepository.update(id, updates);
  } catch (error) {
    return res.status(503).json({ success: false, message: error.message || 'Shop subscription could not be refreshed.' });
  }
  if (!updated) return res.status(404).json({ success: false, message: 'Shop not found' });
  emitShopUpdate(req, updated);

  return res.json({
    success: true,
    data: {
      id: updated.id,
      subscription_plan: subscription.planName,
      subscription_status: updated.subscription_status,
      trial_days_left: updated.trial_days_left,
      printer_limit: selectedPlan.maxPrinters,
      period_ends_at: subscription.periodEndsAt,
      audit_reason: reason.trim()
    }
  });
});

/**
 * Delete Shop
 */
router.delete('/shops/:id', (req, res) => {
  const { id } = req.params;
  if (id === 'shop_smart_print') {
    return res.status(400).json({ success: false, message: 'Default demo shop cannot be deleted.' });
  }

  const deleted = store.deleteShop(id);
  if (!deleted) return res.status(404).json({ success: false, message: 'Shop not found' });

  return res.json({ success: true, message: 'Shop permanently deleted.' });
});

/**
 * Create New Shop from SuperAdmin
 */
router.post('/shops', async (req, res) => {
  const { name, owner_name, email, phone, city, address, plan = 'Starter' } = req.body;
  if (!name?.trim() || !owner_name?.trim()) {
    return res.status(400).json({ success: false, message: 'Shop name and owner name are required.' });
  }
  try {
    await verifySubscriptionSchema();
  } catch (error) {
    return subscriptionUnavailableResponse(res, error);
  }

  const validPlans = ['Starter', 'Growth', 'Professional', 'Business'];
  const selectedPlan = validPlans.includes(plan) ? plan : 'Starter';

  const id = `shop_${uuidv4().replaceAll('-', '').slice(0, 12)}`;
  const baseShop = store.getShopById('shop_smart_print') || store.getAllShops()[0] || {};
  const slugBase = name.trim().toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 35) || 'print-shop';
  let slug = slugBase;
  while (store.getShopBySlug(slug)) slug = `${slugBase}-${randomBytes(2).toString('hex')}`;

  const shop = structuredClone(baseShop);
  Object.assign(shop, {
    id,
    name: name.trim(),
    slug,
    owner_name: owner_name.trim(),
    email: (email || '').trim(),
    phone: (phone || '').trim(),
    address: (address || 'Counter Pickup Point').trim(),
    city: (city || 'City').trim(),
    state: '',
    pincode: '',
    accepting_orders: true,
    subscription_plan: selectedPlan,
    subscription_status: 'trial',
    trial_days_left: 3,
    agent_token: `pn_agent_${randomBytes(16).toString('hex')}`,
    status: 'active',
    agent_status: { connected: false, version: 'v1.2.0', detected_printers: [], selected_printers: [] }
  });

  store.createShop(shop);
  return res.status(201).json({ success: true, data: serializePlatformShop(shop) });
});

/**
 * Inspect Specific Shop Dashboard
 */
router.get('/shops/:id/dashboard', (req, res) => {
  const { id } = req.params;
  const shop = store.getShopById(id);
  if (!shop) return res.status(404).json({ success: false, message: 'Shop not found' });

  const shopOrders = store.getOrdersByShopId(id);
  const revenue = shopOrders
    .filter(o => o.payment?.status === 'paid')
    .reduce((sum, o) => sum + (o.pricing_breakdown?.total_amount || 0), 0);
  const counterDue = shopOrders
    .filter(o => o.payment?.status === 'pay_at_counter')
    .reduce((sum, o) => sum + (o.pricing_breakdown?.total_amount || 0), 0);

  return res.json({
    success: true,
    data: {
      shop: serializePlatformShop(shop),
      orders: shopOrders.map(serializePlatformOrder),
      metrics: {
        total_revenue: Math.round(revenue),
        counter_due: Math.round(counterDue),
        orders_count: shopOrders.length,
        active_queue: shopOrders.filter(o => o.status === 'queued' || o.status === 'printing').length
      }
    }
  });
});

/**
 * Super Admin Multi-Shop Payments, Gateway Statuses & Commission Reporting
 * Strictly zero secret visibility across all shops.
 */
router.get('/payments/overview', async (req, res) => {
  let subscriptionSchemaReady = true;
  try {
    await verifySubscriptionSchema();
  } catch (error) {
    if (!isSubscriptionSchemaMissing(error)) throw error;
    subscriptionSchemaReady = false;
  }

  const shops = store.getAllShops();
  const allTxs = paymentRepository.getAllTransactions();
  const allRefunds = paymentRepository.getAllRefunds();
  const allAudits = paymentRepository.getAllAuditLogs().slice(0, 50);

  const capturedTxs = allTxs.filter(t => ['captured', 'partially_refunded', 'refunded'].includes(t.status));
  const testCaptured = capturedTxs.filter(t => t.mode !== 'live');
  const liveCaptured = capturedTxs.filter(t => t.mode === 'live');
  const failedTxs = allTxs.filter(t => t.status === 'failed');

  const shopReports = shops.map(shop => {
    const cfg = paymentRepository.getConfigSync(shop.id);
    const sanitized = sanitizePaymentConfigForAdmin(cfg);
    const shopTxs = allTxs.filter(t => t.shop_id === shop.id);
    const shopCaptured = shopTxs.filter(t => ['captured', 'partially_refunded', 'refunded'].includes(t.status));
    const shopFailed = shopTxs.filter(t => t.status === 'failed');
    const shopRefunds = allRefunds.filter(r => r.shop_id === shop.id);

    const grossInr = Number(shopCaptured.reduce((s, t) => s + Number(t.amount_inr || 0), 0).toFixed(2));
    const commissionInr = Number(shopCaptured.reduce((s, t) => s + Number(t.platform_commission_amount || 0), 0).toFixed(2));
    const refundedInr = Number(shopRefunds.reduce((s, r) => s + Number(r.amount_inr || 0), 0).toFixed(2));

    return {
      shop_id: shop.id,
      shop_name: shop.name,
      shop_slug: shop.slug,
      subscription_plan: shop.subscription_plan || 'Starter',
      provider: sanitized?.provider || 'razorpay',
      active_mode: sanitized?.active_mode || 'test',
      connected: Boolean(sanitized?.connected),
      pay_online_enabled: Boolean(sanitized?.pay_online_enabled),
      pay_at_counter_enabled: sanitized ? sanitized.pay_at_counter_enabled : true,
      test_connection_status: sanitized?.test?.connection_status || 'not_configured',
      live_connection_status: sanitized?.live?.connection_status || 'not_configured',
      key_id_masked: sanitized?.active_mode === 'live' ? (sanitized?.live?.key_id_masked || '') : (sanitized?.test?.key_id_masked || ''),
      captured_count: shopCaptured.length,
      failed_count: shopFailed.length,
      refund_count: shopRefunds.length,
      gross_collections_inr: grossInr,
      refunded_inr: refundedInr,
      accrued_commission_inr: commissionInr
    };
  });

  const safeTransactions = allTxs.slice(0, 60).map(t => {
    const shop = store.getShopById(t.shop_id);
    return {
      id: t.id,
      shop_id: t.shop_id,
      shop_name: shop?.name || t.shop_id,
      order_id: t.order_id,
      provider: t.provider,
      provider_order_id: t.provider_order_id,
      provider_payment_id: t.provider_payment_id,
      amount_inr: t.amount_inr,
      currency: t.currency,
      status: t.status,
      mode: t.mode,
      payment_method_detail: t.payment_method_detail,
      signature_verified: Boolean(t.signature_verified),
      webhook_verified: Boolean(t.webhook_verified),
      platform_commission_rate: t.platform_commission_rate,
      platform_commission_amount: t.platform_commission_amount,
      shop_net_amount: t.shop_net_amount,
      created_at: t.created_at
    };
  });

  return res.json({
    success: true,
    data: {
      metrics: {
        total_online_collections_inr: Number(capturedTxs.reduce((s, t) => s + Number(t.amount_inr || 0), 0).toFixed(2)),
        test_mode_collections_inr: Number(testCaptured.reduce((s, t) => s + Number(t.amount_inr || 0), 0).toFixed(2)),
        live_mode_collections_inr: Number(liveCaptured.reduce((s, t) => s + Number(t.amount_inr || 0), 0).toFixed(2)),
        total_commission_inr: Number(capturedTxs.reduce((s, t) => s + Number(t.platform_commission_amount || 0), 0).toFixed(2)),
        total_refunded_inr: Number(allRefunds.reduce((s, r) => s + Number(r.amount_inr || 0), 0).toFixed(2)),
        captured_count: capturedTxs.length,
        failed_count: failedTxs.length,
        refund_count: allRefunds.length,
        connected_shops_count: shopReports.filter(s => s.connected).length,
        total_shops_count: shops.length
      },
      subscription_schema_ready: subscriptionSchemaReady,
      subscription_schema_warning: subscriptionSchemaReady
        ? null
        : 'Subscription database tables are not installed. Existing shops and orders are shown, but plan changes and subscription controls are disabled until the migration history is reconciled and subscription migrations are safely applied.',
      shops: shopReports,
      recent_transactions: safeTransactions,
      audit_logs: allAudits
    }
  });
});

export default router;
