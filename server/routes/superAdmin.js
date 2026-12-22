import express from 'express';
import path from 'path';
import fs from 'fs';
import { randomBytes, timingSafeEqual } from 'crypto';
import { v4 as uuidv4 } from 'uuid';
import { store } from '../data/store.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { paymentRepository, sanitizePaymentConfigForAdmin } from '../services/payments/paymentRepository.js';
import { shopRepository, orderRepository, activeDatabaseMode } from '../repositories/index.js';
import { localFileStorage, fileStorage, activeStorageMode } from '../services/storage/index.js';
import { writeAuditEvent } from '../services/auditLog.js';
import { subscriptionRepository, subscriptionService } from '../services/subscriptions/index.js';
import { ensureSubscription } from '../services/subscriptions/orderQuota.js';
import {
  FEATURE_CATALOG,
  resolvePlanFeatureMap,
  subscriptionEntitlementService
} from '../services/subscriptions/subscriptionEntitlementService.js';
import { createSubscriptionSchemaError, isSubscriptionSchemaMissing, subscriptionUnavailableDetails } from '../services/subscriptions/errors.js';
import {
  requirePlatformAdmin,
  activeSuperAdminSessions,
  revokeSuperAdminSession,
  createSignedSuperAdminSession,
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
    const [plans, existingList] = await Promise.all([
      service.listPlans(),
      typeof service.listSubscriptions === 'function' ? service.listSubscriptions() : Promise.resolve(null)
    ]);

    const byShopId = new Map(
      Array.isArray(existingList) ? existingList.map(sub => [sub.shopId, sub]) : []
    );

    const missingShops = shops.filter(shop => !byShopId.has(shop.id));
    const BATCH_SIZE = 4;
    for (let i = 0; i < missingShops.length; i += BATCH_SIZE) {
      const batch = missingShops.slice(i, i + BATCH_SIZE);
      const created = await Promise.all(batch.map(shop => ensureSubscription(shop, service)));
      batch.forEach((shop, idx) => {
        if (created[idx]) byShopId.set(shop.id, created[idx]);
      });
    }

    const subscriptions = shops.map(shop => byShopId.get(shop.id) || null);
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
  const token = createSignedSuperAdminSession(SUPER_ADMIN_SESSION_TTL_MS) || `satok_${randomBytes(24).toString('hex')}`;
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
  revokeSuperAdminSession(supplied);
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
          billing_cycle: subscription?.billingCycle || 'monthly',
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
  const { trial_days_left, add_days, subscription_status } = req.body || {};
  const shop = store.getShopById(id);
  if (!shop) return res.status(404).json({ success: false, message: 'Shop not found' });
  try {
    await verifySubscriptionSchema();
  } catch (error) {
    return subscriptionUnavailableResponse(res, error);
  }

  let updatedSub = null;
  try {
    await ensureSubscription(shop, subscriptionService);
    const hasAdd = typeof add_days === 'number' && Number.isFinite(add_days) && add_days > 0;
    const hasSet = typeof trial_days_left === 'number' && Number.isFinite(trial_days_left);
    if (!hasAdd && !hasSet) {
      return res.status(400).json({ success: false, message: 'Provide a valid positive add_days or trial_days_left value.' });
    }
    const targetStatus = subscription_status && String(subscription_status).toUpperCase() === 'EXPIRED' ? 'EXPIRED' : 'TRIALING';
    updatedSub = await subscriptionService.extendTrial(id, {
      addDays: hasAdd ? Math.round(add_days) : null,
      setDays: !hasAdd && hasSet ? Math.max(0, Math.round(trial_days_left)) : null,
      status: targetStatus
    });
    await subscriptionEntitlementService.refreshShopEntitlements(id).catch(() => {});
  } catch (error) {
    return res.status(503).json({ success: false, message: error.message || 'Could not update shop trial in database.' });
  }

  const nextTrialEndsAt = updatedSub?.trialEndsAt || null;
  const nextDaysLeft = nextTrialEndsAt
    ? Math.max(0, Math.ceil((new Date(nextTrialEndsAt).getTime() - Date.now()) / 86400000))
    : 0;
  const nextStatus = updatedSub?.status === 'TRIALING' ? 'trial' : String(updatedSub?.status || 'expired').toLowerCase();

  const updated = store.updateShop(id, {
    trial_days_left: nextDaysLeft,
    trial_ends_at: nextTrialEndsAt,
    subscription_status: nextStatus
  });
  emitShopUpdate(req, updated);

  return res.json({
    success: true,
    data: {
      id: updated.id,
      trial_days_left: nextDaysLeft,
      trial_ends_at: nextTrialEndsAt,
      subscription_status: nextStatus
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

  // Clamp selected printers separately by role if the downgraded plan allows fewer machines
  const detected = Array.isArray(shop.agent_status?.detected_printers) ? shop.agent_status.detected_printers : [];
  const configs = shop.agent_status?.device_configs || {};
  const detectedNames = new Set(detected.map(p => p.name));
  const rawPrinters = Array.isArray(shop.agent_status?.selected_printers) ? shop.agent_status.selected_printers : [];
  const currentPrinters = detected.length > 0 ? rawPrinters.filter(n => detectedNames.has(n)) : rawPrinters;
  const maxPrinters = selectedPlan.maxPrinters ?? 999;
  const maxXerox = selectedPlan.maxXerox ?? (maxPrinters >= 999 ? 999 : maxPrinters);
  if (maxPrinters < 999 || maxXerox < 999) {
    let pCount = 0;
    let xCount = 0;
    const clamped = [];
    for (const name of currentPrinters) {
      const role = configs[name]?.device_type || detected.find(p => p.name === name)?.device_type || 'printer';
      if (role === 'xerox') {
        if (xCount < maxXerox) { clamped.push(name); xCount += 1; }
      } else if (pCount < maxPrinters) {
        clamped.push(name);
        pCount += 1;
      }
    }
    if (clamped.length !== rawPrinters.length) {
      updates.agent_status = {
        ...shop.agent_status,
        selected_printers: clamped,
        default_printer: clamped.includes(shop.agent_status?.default_printer) ? shop.agent_status.default_printer : (clamped[0] || null)
      };
    }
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

  const validPlans = ['Starter', 'Growth', 'Professional'];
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
router.get('/shops/:id/dashboard', async (req, res) => {
  const { id } = req.params;
  const shop = store.getShopById(id);
  if (!shop) return res.status(404).json({ success: false, message: 'Shop not found' });

  const shopOrders = activeDatabaseMode !== 'local'
    ? (await orderRepository.getByShopId(id).catch(() => null)) || store.getOrdersByShopId(id)
    : store.getOrdersByShopId(id);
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
      orders: shopOrders.map((order) => {
        const unlockedUntil = order.summary?.file_privacy?.unlocked_until || null;
        const unlocked = Boolean(unlockedUntil && Number.isFinite(Date.parse(unlockedUntil)) && Date.parse(unlockedUntil) > Date.now());
        return {
          ...serializePlatformOrder(order),
          file_expired: Boolean(order.file_expired),
          file_access_unlocked: unlocked
        };
      }),
      metrics: {
        total_revenue: Math.round(revenue),
        counter_due: Math.round(counterDue),
        orders_count: shopOrders.length,
        active_queue: shopOrders.filter(o => o.status === 'queued' || o.status === 'printing').length
      }
    }
  });
});

async function resolveSuperAdminOrder(orderId) {
  if (activeDatabaseMode !== 'local') {
    const dbOrder = await orderRepository.getById(orderId).catch(() => null);
    if (dbOrder) return dbOrder;
  }
  return store.getOrderById(orderId) || (await orderRepository.getById(orderId).catch(() => null));
}

/**
 * Unlock Customer Document Preview for SuperAdmin (requires customer's 4-digit Access PIN)
 * POST /api/super-admin/orders/:id/unlock-file
 */
router.post('/orders/:id/unlock-file', rateLimit({ windowMs: 15 * 60 * 1000, max: 10, keyPrefix: 'superadmin-file-unlock' }), async (req, res) => {
  try {
    const order = await resolveSuperAdminOrder(req.params.id);
    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found.' });
    }
    if (order.file_expired) {
      return res.status(410).json({ success: false, message: 'Order files expired after the retention window.' });
    }

    const expectedPin = String(order.summary?.file_privacy?.pin || '').trim();
    const suppliedPin = String(req.body?.pin || '').trim();
    if (!expectedPin) {
      return res.status(400).json({ success: false, message: 'This order does not have a customer privacy PIN. Ask the customer to open Track Order first.' });
    }
    if (!/^\d{4}$/.test(suppliedPin)) {
      return res.status(400).json({ success: false, message: 'Enter the valid 4-digit customer Access PIN.' });
    }

    const a = Buffer.from(expectedPin, 'utf8');
    const b = Buffer.from(suppliedPin, 'utf8');
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      writeAuditEvent({
        shopId: order.shop_id,
        actorType: 'platform_super_admin',
        actorId: 'super_admin',
        action: 'ORDER_FILE_UNLOCK_FAILED',
        details: { order_id: order.id }
      });
      return res.status(403).json({ success: false, message: 'Incorrect 4-digit Access PIN. Ask the customer to check their Track Order screen.' });
    }

    const unlockedUntil = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    const updatedAt = new Date().toISOString();
    const updatedSummary = {
      ...(order.summary || {}),
      file_privacy: {
        ...(order.summary?.file_privacy || { pin: expectedPin }),
        unlocked_until: unlockedUntil,
        last_unlocked_by: 'platform_super_admin'
      }
    };

    const updatedInRepo = await orderRepository.update(order.id, {
      summary: updatedSummary,
      updated_at: updatedAt
    }).catch(() => null);
    const updatedInStore = store.updateOrder(order.id, {
      summary: updatedSummary,
      updated_at: updatedAt
    });
    const updated = updatedInRepo || updatedInStore || { ...order, summary: updatedSummary, updated_at: updatedAt };

    writeAuditEvent({
      shopId: order.shop_id,
      actorType: 'platform_super_admin',
      actorId: 'super_admin',
      action: 'ORDER_FILE_UNLOCKED',
      details: { order_id: order.id, unlocked_until: unlockedUntil }
    });

    return res.json({
      success: true,
      data: {
        ...serializePlatformOrder(updated),
        file_expired: Boolean(updated.file_expired),
        file_access_unlocked: true,
        file_access_unlocked_until: unlockedUntil
      },
      message: 'Document unlocked for 10 minutes.'
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message || 'Unable to unlock document.' });
  }
});

/**
 * Authenticated SuperAdmin Preview / Download for PIN-unlocked Customer Documents
 * GET /api/super-admin/orders/:id/files/:fileIndex/download
 */
router.get('/orders/:id/files/:fileIndex/download', async (req, res) => {
  const order = await resolveSuperAdminOrder(req.params.id);
  if (!order) {
    return res.status(404).json({ success: false, message: 'Order not found.' });
  }
  if (order.file_expired) {
    return res.status(410).json({ success: false, message: 'Order files expired after the retention window.' });
  }
  const unlockedUntil = order.summary?.file_privacy?.unlocked_until || null;
  const isUnlocked = Boolean(unlockedUntil && Number.isFinite(Date.parse(unlockedUntil)) && Date.parse(unlockedUntil) > Date.now());
  if (!isUnlocked) {
    return res.status(403).json({
      success: false,
      code: 'CUSTOMER_FILE_LOCKED',
      message: 'Customer document is privacy-locked. Enter the customer 4-digit Access PIN to unlock.'
    });
  }

  const idx = Math.max(0, parseInt(req.params.fileIndex, 10) || 0);
  const file = (order.files || [])[idx];
  if (!file) {
    return res.status(404).json({ success: false, message: 'Requested document not found in this order.' });
  }

  const safeBase = path.basename(file.original_name || file.stored_name || 'Document.pdf').replace(/[^a-zA-Z0-9_.\- ]+/g, '_');
  const downloadName = safeBase.toLowerCase().endsWith('.pdf') ? safeBase : `${safeBase}.pdf`;
  const disposition = req.query.inline === '1' ? 'inline' : 'attachment';

  try {
    let localPath = null;
    try {
      localPath = localFileStorage.resolveForRead(file.storage_key || null, file.stored_name);
    } catch (_) {}

    if (!localPath || !fs.existsSync(localPath)) {
      if (file.stored_name) {
        const cleanStored = path.basename(file.stored_name);
        const candidates = [
          path.join(localFileStorage.directory('processing'), cleanStored),
          path.join(localFileStorage.directory('temporary'), cleanStored),
          path.join(localFileStorage.root, cleanStored)
        ];
        localPath = candidates.find(p => fs.existsSync(p)) || null;
      }
    }

    if (localPath && fs.existsSync(localPath)) {
      res.setHeader('Cache-Control', 'no-store, private');
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `${disposition}; filename="${downloadName}"`);
      return res.sendFile(localPath);
    }

    if (activeStorageMode === 'supabase' && file.storage_key) {
      const buffer = await fileStorage.downloadBuffer(file.storage_key);
      res.setHeader('Cache-Control', 'no-store, private');
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `${disposition}; filename="${downloadName}"`);
      return res.send(buffer);
    }

    return res.status(404).json({ success: false, message: 'Document file is no longer available on disk or cloud storage.' });
  } catch (err) {
    return res.status(404).json({ success: false, message: 'Could not retrieve document file.' });
  }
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

/**
 * Super Admin Subscription & Entitlements Overview
 * GET /api/super-admin/subscriptions/overview
 */
router.get('/subscriptions/overview', async (_req, res) => {
  try {
    const shops = store.getAllShops();
    const { subscriptions, plans } = await loadPlatformSubscriptionOverview(shops, subscriptionService);
    const planByName = new Map(plans.map(p => [p.name, p]));
    const localState = typeof subscriptionRepository.readLocalState === 'function'
      ? await subscriptionRepository.readLocalState().catch(() => null)
      : null;

    let activeCount = 0;
    let freeCount = 0;
    let trialCount = 0;
    let expiredCount = 0;
    let cancelledCount = 0;
    let mrrInr = 0;
    let yearlyRevenueInr = 0;
    const upcomingRenewals = [];

    const shopRows = shops.map((shop, idx) => {
      const sub = subscriptions[idx];
      const plan = planByName.get(sub?.planName) || null;
      const status = String(sub?.status || 'EXPIRED').toUpperCase();
      if (status === 'ACTIVE') {
        activeCount += 1;
        if (plan?.priceMonthly === 0) freeCount += 1;
        else {
          mrrInr += Number(plan?.priceMonthly || 0);
          yearlyRevenueInr += Number(plan?.priceYearly || (plan?.priceMonthly || 0) * 10);
        }
      } else if (status === 'TRIALING') {
        trialCount += 1;
      } else if (status === 'CANCELLED') {
        cancelledCount += 1;
      } else {
        expiredCount += 1;
      }
      if (sub?.periodEndsAt && status === 'ACTIVE') {
        const daysLeft = Math.ceil((new Date(sub.periodEndsAt).getTime() - Date.now()) / 86400000);
        if (daysLeft >= 0 && daysLeft <= 7) {
          upcomingRenewals.push({ shop_id: shop.id, shop_name: shop.name, plan_name: sub.planName, period_ends_at: sub.periodEndsAt, days_left: daysLeft });
        }
      }
      return {
        shop_id: shop.id,
        shop_name: shop.name,
        slug: shop.slug,
        plan_name: sub?.planName || shop.subscription_plan || 'Starter',
        status,
        billing_cycle: sub?.billingCycle || 'monthly',
        trial_ends_at: sub?.trialEndsAt || null,
        period_ends_at: sub?.periodEndsAt || null
      };
    });

    const payments = localState?.subscriptionPayments || [];
    const failedPayments = payments.filter(p => p.status === 'failed').length;

    return res.json({
      success: true,
      data: {
        metrics: {
          total_shops: shops.length,
          active_subscriptions: activeCount,
          free_plans: freeCount,
          trial_subscriptions: trialCount,
          expired_subscriptions: expiredCount,
          cancelled_subscriptions: cancelledCount,
          mrr_inr: mrrInr,
          yearly_revenue_inr: yearlyRevenueInr,
          failed_payments: failedPayments,
          upcoming_renewals: upcomingRenewals.length
        },
        upcoming_renewals: upcomingRenewals,
        plans: plans.map(p => ({
          ...p,
          priceYearly: typeof p.priceYearly === 'number' && p.priceYearly > 0 ? p.priceYearly : Math.round((p.priceMonthly || 0) * 10),
          featureEntitlements: resolvePlanFeatureMap(p)
        })),
        features_catalog: FEATURE_CATALOG,
        shop_subscriptions: shopRows,
        payments: payments.slice(-50).reverse(),
        events: (localState?.webhookEvents || []).slice(-50).reverse(),
        audit_logs: (localState?.subscriptionAuditLogs || []).slice(-50).reverse()
      }
    });
  } catch (error) {
    if (isSubscriptionSchemaMissing(error)) return subscriptionUnavailableResponse(res, error);
    return res.status(500).json({ success: false, message: error.message || 'Unable to load subscription overview.' });
  }
});

/**
 * Super Admin Create or Update Subscription Plan + Feature Matrix
 * POST /api/super-admin/subscriptions/plans
 */
router.post('/subscriptions/plans', async (req, res) => {
  try {
    const name = String(req.body?.name || '').trim();
    if (!name) return res.status(400).json({ success: false, message: 'Plan name is required.' });
    const existing = await subscriptionService.getPlan(name).catch(() => null);
    const base = existing || {
      name,
      priceMonthly: 0,
      priceYearly: 0,
      durationDays: 30,
      trialDays: 3,
      maxPrinters: 10,
      maxOrders: 300,
      maxPrintPages: null,
      maxAgents: 2,
      isActive: true,
      capabilities: {}
    };
    const mergedFeatures = {
      ...resolvePlanFeatureMap(base),
      ...(req.body?.featureEntitlements && typeof req.body.featureEntitlements === 'object' ? req.body.featureEntitlements : {})
    };
    const nextPlan = {
      ...base,
      name,
      description: req.body?.description ?? base.description ?? '',
      priceMonthly: req.body?.priceMonthly !== undefined ? Number(req.body.priceMonthly) : base.priceMonthly,
      priceYearly: req.body?.priceYearly !== undefined ? Number(req.body.priceYearly) : (base.priceYearly || 0),
      currency: String(req.body?.currency || base.currency || 'INR'),
      planType: String(req.body?.planType || base.planType || 'monthly'),
      visibility: String(req.body?.visibility || base.visibility || 'public'),
      trialDays: req.body?.trialDays !== undefined ? Number(req.body.trialDays) : base.trialDays,
      maxOrders: req.body?.maxOrders !== undefined ? (req.body.maxOrders === '' || req.body.maxOrders === null ? null : Number(req.body.maxOrders)) : base.maxOrders,
      maxPrintPages: req.body?.maxPrintPages !== undefined ? (req.body.maxPrintPages === '' || req.body.maxPrintPages === null ? null : Number(req.body.maxPrintPages)) : base.maxPrintPages,
      maxPrinters: req.body?.maxPrinters !== undefined ? (req.body.maxPrinters === '' || req.body.maxPrinters === null ? null : Number(req.body.maxPrinters)) : base.maxPrinters,
      maxXerox: req.body?.maxXerox !== undefined ? (req.body.maxXerox === '' || req.body.maxXerox === null ? null : Number(req.body.maxXerox)) : (base.maxXerox ?? null),
      maxAgents: req.body?.maxAgents !== undefined ? (req.body.maxAgents === '' || req.body.maxAgents === null ? null : Number(req.body.maxAgents)) : (base.maxAgents ?? 2),
      isActive: req.body?.isActive !== undefined ? Boolean(req.body.isActive) : base.isActive,
      capabilities: { ...(base.capabilities || {}), ...mergedFeatures },
      featureEntitlements: mergedFeatures
    };
    const saved = await subscriptionRepository.upsertPlan(nextPlan);
    return res.status(existing ? 200 : 201).json({ success: true, data: saved });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ success: false, message: error.message || 'Unable to save subscription plan.' });
  }
});

/**
 * Super Admin Manage Individual Shop Subscription (assign/extend/suspend/reactivate)
 * PATCH /api/super-admin/subscriptions/shops/:id
 */
router.patch('/subscriptions/shops/:id', async (req, res) => {
  const { id } = req.params;
  const shop = store.getShopById(id);
  if (!shop) return res.status(404).json({ success: false, message: 'Shop not found' });

  const reason = String(req.body?.reason || '').trim();
  if (reason.length < 8) {
    return res.status(400).json({ success: false, message: 'Provide an audit reason of at least 8 characters.' });
  }
  const action = String(req.body?.action || 'assign').toLowerCase();
  try {
    const currentSub = await ensureSubscription(shop, subscriptionService);
    const targetPlan = String(req.body?.planName || req.body?.plan || currentSub.planName).trim();
    const statusMap = {
      suspend: 'SUSPENDED',
      reactivate: 'ACTIVE',
      cancel: 'CANCELLED',
      expire: 'EXPIRED',
      trial: 'TRIALING',
      assign: String(req.body?.status || 'ACTIVE').toUpperCase()
    };
    const nextStatus = statusMap[action] || 'ACTIVE';
    const addDays = Number(req.body?.addDays || 0);
    const now = new Date();
    const baseEnd = currentSub?.periodEndsAt && new Date(currentSub.periodEndsAt).getTime() > now.getTime()
      ? new Date(currentSub.periodEndsAt)
      : now;
    const periodEndsAt = addDays > 0
      ? new Date(baseEnd.getTime() + addDays * 86400000).toISOString()
      : (nextStatus === 'ACTIVE' ? new Date(now.getTime() + 30 * 86400000).toISOString() : currentSub?.periodEndsAt || null);

    const updated = await subscriptionService.assignPlatformPlan({
      shopId: id,
      planName: targetPlan,
      status: nextStatus,
      periodStartedAt: nextStatus === 'ACTIVE' ? (currentSub?.periodStartedAt || now.toISOString()) : currentSub?.periodStartedAt || null,
      periodEndsAt,
      reason,
      actorId: req.superAdmin?.email || 'super-admin'
    });
    store.updateShop(id, {
      subscription_plan: targetPlan,
      subscription_status: nextStatus.toLowerCase()
    });
    const entitlements = await subscriptionEntitlementService.refreshShopEntitlements(id);
    return res.json({ success: true, data: { subscription: updated, entitlements } });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ success: false, message: error.message || 'Unable to update shop subscription.' });
  }
});

export default router;
