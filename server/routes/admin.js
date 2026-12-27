import express from 'express';
import path from 'path';
import fs from 'fs';
import { timingSafeEqual } from 'crypto';
import { persistOrder } from '../services/orderPersistence.js';
import { fileURLToPath } from 'url';
import { customerOrder, publicOrder, store } from '../data/store.js';
import { verifyShopSession } from './auth.js';
import { createAgentJobPayload } from '../services/fileAccess.js';
import { createPairingCode } from '../services/agentPairing.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { validatePricingConfiguration } from '../services/printOptions.js';
import { writeAuditEvent } from '../services/auditLog.js';
import { fileStorage, localFileStorage, activeStorageMode } from '../services/storage/index.js';
import { resolveInstallerPath, readSignedUpdateManifest } from './agent.js';
import { appendShopAgentLog, getShopAgentLogs, buildHonestDiagnosticsSummary } from '../services/agentDiagnostics.js';
import { orderRepository, activeDatabaseMode } from '../repositories/index.js';
import { paymentRepository, isModeReadyForOnlinePayments } from '../services/payments/paymentRepository.js';
import { resolvePublicServerUrl } from '../services/publicUrl.js';
import { subscriptionService } from '../services/subscriptions/index.js';
import { dispatchActiveAgentJob, getPrintAgentMethod, getPrintExecutionMode } from '../services/printAgentMethod.js';
import { getShopAvailability } from '../services/shopAvailability.js';
import { ensureSubscription, settlePrintPageQuota } from '../services/subscriptions/orderQuota.js';
import { subscriptionEntitlementService } from '../services/subscriptions/subscriptionEntitlementService.js';
import { isSubscriptionSchemaMissing } from '../services/subscriptions/errors.js';
import {
  getShopCoupons,
  validateAndNormalizeCouponInput,
  normalizeCouponCode
} from '../services/coupons.js';




function compareAgentSemver(a = '0.0.0', b = '0.0.0') {
  const parse = (v) => String(v || '0').replace(/^v/i, '').split('-')[0].split('.').map(n => Number.parseInt(n, 10) || 0);
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < Math.max(pa.length, pb.length, 3); i += 1) {
    if ((pa[i] || 0) > (pb[i] || 0)) return 1;
    if ((pa[i] || 0) < (pb[i] || 0)) return -1;
  }
  return 0;
}

function normalizeAgentUpdateStatus(agentVersion, rawStatus, latestVersion) {
  if (latestVersion && agentVersion && compareAgentSemver(agentVersion, latestVersion) >= 0) {
    return {
      ...(rawStatus && typeof rawStatus === 'object' ? rawStatus : {}),
      installed_version: agentVersion,
      latest_version: latestVersion,
      status: 'up_to_date',
      progress: 100,
      error: null
    };
  }
  return rawStatus || null;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const router = express.Router();

// Default demo shop ID for local development and testing
const DEFAULT_SHOP_ID = "shop_smart_print";

function isAgentVersionAtLeast(version, minimum) {
  const parse = value => String(value || '').match(/^(\d+)\.(\d+)\.(\d+)/)?.slice(1).map(Number) || [];
  const current = parse(version);
  const required = parse(minimum);
  if (current.length !== 3 || required.length !== 3) return false;
  for (let i = 0; i < 3; i += 1) {
    if (current[i] > required[i]) return true;
    if (current[i] < required[i]) return false;
  }
  return true;
}

const toIsoString = (val) => (val instanceof Date ? val.toISOString() : String(val || ''));

export function summarizeShopOrders(orders, now = new Date()) {
  const today = now.toISOString().split('T')[0];
  const todayOrders = orders.filter(order => toIsoString(order.created_at).startsWith(today));
  const paidToday = todayOrders.filter(order => order.payment?.status === 'paid');
  const onlinePaidToday = paidToday.filter(order => String(order.payment?.method || '').toLowerCase() !== 'cash');
  const cashCollectedToday = orders.filter(order => (
    order.payment?.status === 'paid' &&
    String(order.payment?.method || '').toLowerCase() === 'cash' &&
    toIsoString(order.payment?.collected_at || order.created_at).startsWith(today)
  ));
  const isPendingCounterOrder = order => (
    order.payment?.status === 'pay_at_counter' &&
    order.status !== 'cancelled' &&
    order.status !== 'expired'
  );
  const counterDue = orders.filter(isPendingCounterOrder);
  const countPages = order => (order.files || []).reduce(
    (sum, file) => sum + (Number(file.page_count || file.pages) || 0) * (Number(order.print_config?.copies) || 1),
    0
  );
  const activeQueue = orders.filter(order => order.status === 'queued' || order.status === 'printing');
  const todayOnlineRevenue = Number(onlinePaidToday.reduce((sum, order) => sum + (order.pricing_breakdown?.total_amount || order.payment?.amount || 0), 0).toFixed(2));
  const todayCounterCashCollected = Number(cashCollectedToday.reduce((sum, order) => sum + (order.pricing_breakdown?.total_amount || order.payment?.amount || 0), 0).toFixed(2));
  const todayCombinedIncome = Number((todayOnlineRevenue + todayCounterCashCollected).toFixed(2));

  return {
    today_revenue: Math.round(todayCombinedIncome),
    today_combined_income: todayCombinedIncome,
    today_online_revenue: todayOnlineRevenue,
    today_online_orders_count: onlinePaidToday.length,
    today_counter_cash_collected: todayCounterCashCollected,
    today_counter_cash_collected_count: cashCollectedToday.length,
    today_counter_due: Math.round(todayOrders
      .filter(isPendingCounterOrder)
      .reduce((sum, order) => sum + (order.pricing_breakdown?.total_amount || 0), 0)),
    today_counter_due_count: todayOrders.filter(isPendingCounterOrder).length,
    today_orders_count: todayOrders.length,
    active_queue_count: activeQueue.length,
    total_lifetime_orders: orders.length,
    completed_orders_count: orders.filter(order => order.status === 'completed').length,
    processing_orders_count: orders.filter(order => order.status === 'printing').length,
    failed_orders_count: orders.filter(order => order.status === 'failed').length,
    uploaded_pages_today: todayOrders.reduce((sum, order) => sum + countPages(order), 0),
    counter_due_amount: Math.round(counterDue.reduce((sum, order) => sum + (order.pricing_breakdown?.total_amount || 0), 0)),
    counter_due_count: counterDue.length
  };
}

export function collectCounterPayment(order, actorId, collectedAt = new Date().toISOString()) {
  if (order.payment?.status === 'paid' && order.payment?.collected_at) {
    return { order, alreadyCollected: true };
  }
  if (order.payment?.status !== 'pay_at_counter') {
    return { error: 'Only orders marked pay at counter can be collected here.' };
  }

  return {
    alreadyCollected: false,
    order: {
      ...order,
      payment: {
        ...order.payment,
        status: 'paid',
        collected_at: collectedAt,
        collected_by: actorId
      }
    }
  };
}

export function isPaymentConfirmedForPrinting(order) {
  return order?.payment?.status === 'paid';
}

function resolveShopId(req) {
  return req.shopMembership?.shop_id || req.query.shop_id || req.body.shop_id || DEFAULT_SHOP_ID;
}

router.use((req, res, next) => {
  const order = req.params.id ? store.getOrderById(req.params.id) : null;
  const shopId = req.query.shop_id || req.body.shop_id || order?.shop_id || null;
  return verifyShopSession(req, res, next, shopId);
});

router.use((req, res, next) => {
  const role = req.shopMembership?.role || (req.shopAccount ? 'shop_owner' : 'shop_owner');
  const canView = ['shop_owner', 'shop_manager', 'shop_staff', 'support_agent', 'platform_admin'].includes(role);
  const canUpdateOrders = ['shop_owner', 'shop_manager', 'shop_staff', 'platform_admin'].includes(role);
  const canManageSettings = ['shop_owner', 'shop_manager', 'platform_admin'].includes(role);
  if (!canView) return res.status(403).json({ success: false, message: 'Your shop role cannot view this area.' });
  if (req.method !== 'GET') {
    const orderUpdate = req.method === 'PATCH' && req.path.startsWith('/orders/');
    if (!(orderUpdate ? canUpdateOrders : canManageSettings)) return res.status(403).json({ success: false, message: 'Your shop role cannot change this setting.' });
  }
  if (req.method !== 'GET') {
    res.on('finish', () => {
      if (res.statusCode < 400) {
        try {
          writeAuditEvent({
            actor_id: req.shopAccount?.id || 'local-demo',
            role,
            shop_id: resolveShopId(req),
            action: `${req.method} ${req.path}`,
            status_code: res.statusCode
          });
        } catch (error) { console.error('[Audit] Could not write local audit event:', error.message); }
      }
    });
  }
  return next();
});

/**
 * Shop Dashboard Overview (Matches the live hardware status & metrics shown in your screenshots)
 */
router.get('/overview', async (req, res) => {
  const shopId = resolveShopId(req);
  const shop = store.getShopById(shopId);

  if (!shop) {
    return res.status(404).json({ success: false, message: 'Shop not found' });
  }

  const allOrders = store.getOrdersByShopId(shopId);
  const activeQueue = allOrders.filter(o => o.status === 'queued' || o.status === 'printing');
  const metrics = summarizeShopOrders(allOrders);

  const latestManifest = readSignedUpdateManifest();
  let subscription = null;
  try {
    subscription = await ensureSubscription(shop, subscriptionService);
  } catch (error) {
    console.warn('[Admin Overview] Falling back to shop subscription fields:', error.message);
  }
  const subscriptionStatus = subscription?.status || shop.subscription_status || 'trial';
  const trialDaysLeft = subscription
    ? (subscription.status === 'TRIALING' && subscription.trialEndsAt
      ? Math.max(0, Math.ceil((new Date(subscription.trialEndsAt).getTime() - Date.now()) / 86400000))
      : 0)
    : (shop.trial_days_left ?? 3);
  const periodEndIso = subscription?.currentPeriodEnd || subscription?.periodEndsAt || subscription?.trialEndsAt || null;
  const planDaysLeft = subscriptionStatus.toUpperCase() === 'ACTIVE' && periodEndIso
    ? Math.max(0, Math.ceil((new Date(periodEndIso).getTime() - Date.now()) / 86400000))
    : trialDaysLeft;

  return res.json({
    success: true,
    data: {
      shop_info: {
        id: shop.id,
        name: shop.name,
        slug: shop.slug,
        owner_name: shop.owner_name,
        status: shop.status || 'active',
        trial_days_left: trialDaysLeft,
        plan_days_left: planDaysLeft,
        billing_cycle: subscription?.billingCycle || 'monthly',
        current_period_end: periodEndIso,
        subscription_plan: subscription?.planName || shop.subscription_plan || 'Starter',
        subscription_status: subscriptionStatus.toLowerCase(),
        trial_expired: subscription
          ? !['ACTIVE', 'TRIALING'].includes(subscription.status)
          : (shop.trial_days_left <= 0) && (shop.subscription_status !== 'active'),
        print_execution_mode: getPrintExecutionMode(shop),
        print_agent_method: getPrintAgentMethod(shop)
      },
      availability: getShopAvailability(shop),
      hardware_status: {
        print_status: shop.agent_status.connected ? "Ready" : "Waiting for Agent",
        agent_paired: Boolean(shop.agent_token),
        agent_connected: shop.agent_status.connected,
        agent_name: shop.agent_status.device_name || null,
        agent_version: shop.agent_status.version || '1.0.0',
        latest_agent_version: latestManifest?.version || null,
        agent_latest_manifest: latestManifest ? {
          version: latestManifest.version,
          release_notes: latestManifest.release_notes || '',
          minimum_supported_version: latestManifest.minimum_supported_version || '1.0.0',
          signed_at: latestManifest.signed_at || null
        } : null,
        agent_update_status: normalizeAgentUpdateStatus(shop.agent_status.version || '1.0.0', shop.agent_status.update_status, latestManifest?.version || null),
        last_seen: shop.agent_status.last_seen || null,
        ink_toner_status: shop.agent_status.ink_status,
        paper_alerts_status: shop.agent_status.paper_status,
        detected_printers: shop.agent_status.detected_printers,
        selected_printers: (() => {
          const detected = Array.isArray(shop.agent_status.detected_printers) ? shop.agent_status.detected_printers : [];
          const detectedNames = new Set(detected.map(p => p.name));
          const raw = Array.isArray(shop.agent_status.selected_printers) ? shop.agent_status.selected_printers : [];
          return detected.length > 0 ? raw.filter(name => detectedNames.has(name)) : raw;
        })(),
        default_printer: shop.agent_status.default_printer || null
      },
      metrics,
      recent_orders: allOrders.slice(0, 10).map(publicOrder)
    }
  });
});

async function resolveAdminOrder(orderId) {
  if (activeDatabaseMode !== 'local') {
    const dbOrder = await orderRepository.getById(orderId).catch(() => null);
    if (dbOrder) return dbOrder;
  }
  return store.getOrderById(orderId) || (await orderRepository.getById(orderId).catch(() => null));
}

/**
 * Orders Feed & Queue
 */
router.get('/orders', async (req, res) => {
  const shopId = resolveShopId(req);
  const statusFilter = req.query.status;

  let orders = store.getOrdersByShopId(shopId);
  if (activeDatabaseMode !== 'local') {
    const dbOrders = await orderRepository.getByShopId(shopId).catch(() => null);
    if (Array.isArray(dbOrders) && dbOrders.length > 0) {
      orders = dbOrders;
    }
  }
  if (statusFilter && statusFilter !== 'all') {
    orders = orders.filter(o => o.status === statusFilter);
  }

  return res.json({ success: true, data: orders.map(publicOrder) });
});

/**
 * Unlock Customer Document Preview/Download for 10 minutes using Customer's 4-digit PIN
 * POST /api/admin/orders/:id/unlock-file
 */
router.post('/orders/:id/unlock-file', rateLimit({ windowMs: 15 * 60 * 1000, max: 10, keyPrefix: 'admin-file-unlock' }), async (req, res) => {
  try {
    const shopId = resolveShopId(req);
    const order = await resolveAdminOrder(req.params.id);
    if (!order || order.shop_id !== shopId) {
      return res.status(404).json({ success: false, message: 'Order not found for this shop.' });
    }
    if (order.file_expired) {
      return res.status(410).json({ success: false, message: 'Order files expired after the retention window.' });
    }

    const expectedPin = String(order.summary?.file_privacy?.pin || '').trim();
    const suppliedPin = String(req.body?.pin || '').trim();
    if (!expectedPin) {
      return res.status(400).json({ success: false, message: 'This order does not have a customer privacy PIN. Ask the customer to tap Share with Shop or use Reprint.' });
    }
    if (!/^\d{4}$/.test(suppliedPin)) {
      return res.status(400).json({ success: false, message: 'Enter the valid 4-digit customer Access PIN.' });
    }

    const a = Buffer.from(expectedPin, 'utf8');
    const b = Buffer.from(suppliedPin, 'utf8');
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      writeAuditEvent({
        shopId,
        actorType: 'shop_admin',
        actorId: req.shopAdmin?.id || shopId,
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
        last_unlocked_by: req.shopAdmin?.id || 'shop_admin'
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
      shopId,
      actorType: 'shop_admin',
      actorId: req.shopAdmin?.id || shopId,
      action: 'ORDER_FILE_UNLOCKED',
      details: { order_id: order.id, unlocked_until: unlockedUntil }
    });

    const io = req.app?.get ? req.app.get('io') : null;
    if (io) {
      io.to(`order_${order.id}`).emit('ORDER_STATUS_CHANGED', customerOrder(updated));
    }

    return res.json({
      success: true,
      data: publicOrder(updated),
      message: 'Document unlocked for 10 minutes.'
    });
  } catch (err) {
    console.error('[Admin] Unlock file error:', err);
    return res.status(500).json({ success: false, message: err.message || 'Unable to unlock document right now.' });
  }
});

/**
 * Authenticated Shop Download / Inline Preview for Order Document Files
 * GET /api/admin/orders/:id/files/:fileIndex/download
 */
router.get('/orders/:id/files/:fileIndex/download', async (req, res) => {
  const shopId = resolveShopId(req);
  const order = await resolveAdminOrder(req.params.id);
  if (!order || order.shop_id !== shopId) {
    return res.status(404).json({ success: false, message: 'Order not found for this shop.' });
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
      message: 'Customer document is privacy-locked. Ask the customer for their 4-digit Access PIN or to tap Share with Shop.'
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
 * Update Order Status (e.g., mark as Printing, Ready for pickup, or Completed)
 */
router.patch('/orders/:id/status', async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;

  const validStatuses = ['queued', 'printing', 'ready', 'completed', 'cancelled'];
  if (!validStatuses.includes(status)) {
    return res.status(400).json({ success: false, message: 'Invalid status' });
  }

  const shopId = resolveShopId(req);
  const current = store.getOrderById(id) || (await orderRepository.getById(id).catch(() => null));
  if (!current || current.shop_id !== shopId) {
    return res.status(404).json({ success: false, message: 'Order not found' });
  }
  if (status === 'cancelled' && current.status === 'completed') {
    return res.status(409).json({ success: false, message: 'Completed orders cannot be cancelled.' });
  }
  if (status === 'queued') {
    const shop = store.getShopById(current.shop_id);
    if (!isPaymentConfirmedForPrinting(current)) {
      return res.status(409).json({ success: false, message: 'Payment must be collected and confirmed before printing.' });
    }
    if (current.file_expired || !current.files?.length) {
      return res.status(409).json({ success: false, message: 'The original document has expired. Ask the customer to upload it again.' });
    }
    if (!shop?.agent_status?.connected) {
      return res.status(409).json({ success: false, message: 'The print agent is offline. Reconnect it before retrying.' });
    }
  }

  let updated = store.updateOrder(id, { status });
  const persisted = await orderRepository.update(id, { status }).catch(() => null);
  updated = updated || persisted;
  if (!updated) {
    return res.status(404).json({ success: false, message: 'Order not found' });
  }

  if (status === 'cancelled' && current.status !== 'cancelled') {
    const orderProducts = Array.isArray(current.products) && current.products.length > 0
      ? current.products
      : (Array.isArray(current.pricing_breakdown?.products) ? current.pricing_breakdown.products : []);
    if (orderProducts.length > 0) {
      const targetShop = store.getShopById(updated.shop_id);
      const catalog = Array.isArray(targetShop?.products) ? targetShop.products : null;
      if (catalog) {
        let changedStock = false;
        for (const item of orderProducts) {
          const prod = catalog.find((p) => p.id === item.id);
          const qty = Number(item.quantity) || 0;
          if (prod && qty > 0 && Number.isFinite(Number(prod.stock))) {
            prod.stock = Number(prod.stock) + qty;
            if (prod.stock > 0) {
              prod.available = true;
            }
            changedStock = true;
          }
        }
        if (changedStock) {
          store.persistShops();
          await store.syncProductsToDb(updated.shop_id, catalog, { markInitialized: true }).catch((err) => {
            console.warn('[Admin] Stock restore DB sync warning:', err.message);
          });
        }
      }
    }
  }

  const quotaOutcome = ['ready', 'completed'].includes(status)
    ? 'printed'
    : (status === 'cancelled' && !['ready', 'completed'].includes(current?.status) ? 'cancelled' : null);
  if (quotaOutcome) {
    try {
      await settlePrintPageQuota({ order: updated, outcome: quotaOutcome });
    } catch (error) {
      console.error('[Subscriptions] Failed to settle print-page quota from admin status update:', {
        shopId: updated.shop_id,
        orderId: id,
        outcome: quotaOutcome,
        error: error.message
      });
    }
  }

  if (status === 'queued' && current?.status !== 'queued' && updated.status === 'queued' && isPaymentConfirmedForPrinting(updated)) {
    // Create customer notification on payment collection
    try {
      const shop = store.getShopById(updated.shop_id);
      store.createNotification({
        customer_id: updated.customer_id,
        customer_phone: updated.customer_phone,
        order_id: updated.id,
        title: 'Payment Confirmed',
        message: `Payment of ₹${updated.pricing_breakdown?.total_amount || 0} has been confirmed at ${shop?.name || 'the shop'}.`,
        type: 'payment'
      });
    } catch (_) {}
    const io = req.app.get('io');
    dispatchActiveAgentJob(io, store.getShopById(updated.shop_id), { ...createAgentJobPayload(updated), retry_authorized: true });
  }

  // Create customer notification on status update
  try {
    const shop = store.getShopById(updated.shop_id);
    const statusTitles = {
      printing: 'Printing Started',
      ready: 'Order Ready for Pickup!',
      completed: 'Order Handed Over & Completed',
      cancelled: 'Order Cancelled'
    };
    const statusMessages = {
      printing: `Your print order #${updated.order_number || updated.id} is now printing.`,
      ready: `Your prints for order #${updated.order_number || updated.id} are ready for pickup at ${shop?.name || 'the counter'}!`,
      completed: `Your order #${updated.order_number || updated.id} has been completed. Thank you!`,
      cancelled: `Your order #${updated.order_number || updated.id} has been cancelled.`
    };
    if (statusTitles[status]) {
      store.createNotification({
        customer_id: updated.customer_id,
        customer_phone: updated.customer_phone,
        order_id: updated.id,
        title: statusTitles[status],
        message: statusMessages[status],
        type: 'order_status'
      });
    }
  } catch (_) {}

  const io = req.app.get('io');
  if (io) {
    io.to(`order_${id}`).emit('ORDER_STATUS_CHANGED', customerOrder(updated));
    io.to(`shop_${updated.shop_id}`).emit('ORDER_UPDATED', publicOrder(updated));
  }

  return res.json({ success: true, data: publicOrder(updated) });
});

router.patch('/orders/:id/payment', async (req, res) => {
  const order = store.getOrderById(req.params.id) || (await orderRepository.getById(req.params.id).catch(() => null));
  if (!order || order.shop_id !== resolveShopId(req)) {
    return res.status(404).json({ success: false, message: 'Order not found.' });
  }
  if (order.status === 'cancelled') {
    return res.status(409).json({ success: false, message: 'Cancelled orders cannot accept payment.' });
  }

  let result;
  if (order.payment?.status === 'pending') {
    result = {
      alreadyCollected: false,
      order: {
        ...order,
        payment: {
          ...order.payment,
          status: 'paid',
          verified_at: new Date().toISOString(),
          verified_by: req.shopAccount?.id || 'local-demo'
        }
      }
    };
  } else {
    result = collectCounterPayment(order, req.shopAccount?.id || 'local-demo');
    if (result.error) return res.status(409).json({ success: false, message: result.error });
  }

  const hasFiles = Array.isArray(order.files) && order.files.length > 0;
  const nextStatus = (['received', 'pending'].includes(order.status) || (order.status === 'failed' && hasFiles))
    ? 'queued'
    : order.status;
  let updated = result.alreadyCollected && nextStatus === order.status
    ? result.order
    : store.updateOrder(order.id, {
        status: nextStatus,
        payment: result.order.payment
      });
  if (!result.alreadyCollected || nextStatus !== order.status) {
    const persisted = await orderRepository.update(order.id, {
      status: nextStatus,
      payment: result.order.payment
    }).catch(() => null);
    updated = updated || persisted;
  }
  if (!updated) return res.status(404).json({ success: false, message: 'Order not found.' });

  // Create customer notification on payment collection
  try {
    const shop = store.getShopById(updated.shop_id);
    store.createNotification({
      customer_id: updated.customer_id,
      customer_phone: updated.customer_phone,
      order_id: updated.id,
      title: 'Payment Confirmed',
      message: `Payment of ₹${updated.pricing_breakdown?.total_amount || 0} has been confirmed at ${shop?.name || 'the shop'}.`,
      type: 'payment'
    });
  } catch (_) {}

  const io = req.app.get('io');
  if (io) {
    io.to(`order_${updated.id}`).emit('ORDER_STATUS_CHANGED', customerOrder(updated));
    io.to(`shop_${updated.shop_id}`).emit('ORDER_UPDATED', publicOrder(updated));
    if (updated.status === 'queued' && hasFiles) {
      dispatchActiveAgentJob(io, store.getShopById(updated.shop_id), {
        ...createAgentJobPayload(updated),
        auto_print: true,
        payment_collected: true
      });
    }
  }
  return res.json({ success: true, data: publicOrder(updated), already_collected: result.alreadyCollected });
});

/**
 * Printers & Pricing Settings
 */
router.get('/pricing', (req, res) => {
  const shopId = resolveShopId(req);
  const shop = store.getShopById(shopId);
  if (!shop) return res.status(404).json({ success: false, message: 'Shop not found' });

  return res.json({
    success: true,
    data: {
      pricing: shop.pricing,
      version: shop.pricing_version || 1,
      printers: shop.agent_status.detected_printers
    }
  });
});

router.put('/pricing', (req, res) => {
  const shopId = resolveShopId(req);
  const { pricing } = req.body;

  const shop = store.getShopById(shopId);
  if (!shop) return res.status(404).json({ success: false, message: 'Shop not found' });
  const validation = validatePricingConfiguration(pricing);
  if (validation.error) return res.status(400).json({ success: false, message: validation.error });

  const nextVersion = (shop.pricing_version || 1) + 1;
  const pricingHistory = [
    ...(shop.pricing_history || []),
    { version: nextVersion, pricing: validation.value, created_at: new Date().toISOString() }
  ];
  const updated = store.updateShop(shopId, { pricing: validation.value, pricing_version: nextVersion, pricing_history: pricingHistory });
  return res.json({ success: true, data: { pricing: updated.pricing, version: updated.pricing_version } });
});

router.get('/pricing/history', (req, res) => {
  const shopId = resolveShopId(req);
  const shop = store.getShopById(shopId);
  if (!shop) return res.status(404).json({ success: false, message: 'Shop not found' });
  return res.json({ success: true, data: shop.pricing_history || [] });
});

/**
 * Shop Coupons & Promo Codes CRUD
 */
router.get('/coupons', (req, res) => {
  const shopId = resolveShopId(req);
  const shop = store.getShopById(shopId);
  if (!shop) return res.status(404).json({ success: false, message: 'Shop not found' });
  return res.json({ success: true, data: getShopCoupons(shop) });
});

router.post('/coupons', (req, res) => {
  const shopId = resolveShopId(req);
  const shop = store.getShopById(shopId);
  if (!shop) return res.status(404).json({ success: false, message: 'Shop not found' });

  const validation = validateAndNormalizeCouponInput(req.body || {});
  if (validation.error) return res.status(400).json({ success: false, message: validation.error });

  const existing = getShopCoupons(shop);
  if (existing.some(c => normalizeCouponCode(c.code) === validation.value.code)) {
    return res.status(409).json({ success: false, message: `Coupon code "${validation.value.code}" already exists for this shop.` });
  }
  if (existing.length >= 100) {
    return res.status(400).json({ success: false, message: 'Maximum 100 coupons per shop.' });
  }

  const nextCoupons = [validation.value, ...existing];
  const updated = store.updateShop(shopId, {
    settings: { ...(shop.settings || {}), coupons: nextCoupons }
  });
  return res.status(201).json({ success: true, data: validation.value, coupons: getShopCoupons(updated) });
});

router.put('/coupons/:couponId', (req, res) => {
  const shopId = resolveShopId(req);
  const shop = store.getShopById(shopId);
  if (!shop) return res.status(404).json({ success: false, message: 'Shop not found' });

  const existing = getShopCoupons(shop);
  const idx = existing.findIndex(c => c.id === req.params.couponId);
  if (idx === -1) return res.status(404).json({ success: false, message: 'Coupon not found.' });

  const mergedInput = {
    ...existing[idx],
    ...(req.body || {}),
    used_count: existing[idx].used_count || 0,
    created_at: existing[idx].created_at,
  };
  const validation = validateAndNormalizeCouponInput(mergedInput, existing[idx].id);
  if (validation.error) return res.status(400).json({ success: false, message: validation.error });

  const duplicate = existing.some((c, i) => i !== idx && normalizeCouponCode(c.code) === validation.value.code);
  if (duplicate) {
    return res.status(409).json({ success: false, message: `Another coupon already uses code "${validation.value.code}".` });
  }

  const nextCoupons = existing.map((c, i) => (i === idx ? validation.value : c));
  const updated = store.updateShop(shopId, {
    settings: { ...(shop.settings || {}), coupons: nextCoupons }
  });
  return res.json({ success: true, data: validation.value, coupons: getShopCoupons(updated) });
});

router.delete('/coupons/:couponId', (req, res) => {
  const shopId = resolveShopId(req);
  const shop = store.getShopById(shopId);
  if (!shop) return res.status(404).json({ success: false, message: 'Shop not found' });

  const existing = getShopCoupons(shop);
  const nextCoupons = existing.filter(c => c.id !== req.params.couponId);
  if (nextCoupons.length === existing.length) {
    return res.status(404).json({ success: false, message: 'Coupon not found.' });
  }

  const updated = store.updateShop(shopId, {
    settings: { ...(shop.settings || {}), coupons: nextCoupons }
  });
  return res.json({ success: true, coupons: getShopCoupons(updated) });
});

/**
 * Shop Settings (Working hours, payment keys, profile)
 */
router.get('/settings', (req, res) => {
  const shopId = resolveShopId(req);
  const shop = store.getShopById(shopId);
  if (!shop) return res.status(404).json({ success: false, message: 'Shop not found' });

  return res.json({
    success: true,
    data: {
      name: shop.name,
      slug: shop.slug,
      address: shop.address,
      city: shop.city,
      state: shop.state,
      pincode: shop.pincode,
      phone: shop.phone,
      whatsapp_number: shop.whatsapp_number || shop.settings?.whatsapp_number || '',
      email: shop.email,
      settings: shop.settings
    }
  });
});

async function checkEntitlementOrBypassSchema(shopId, featureKey) {
  try {
    await subscriptionEntitlementService.enforceFeatureAccess(shopId, featureKey);
    return { allowed: true };
  } catch (error) {
    if (isSubscriptionSchemaMissing(error)) return { allowed: true };
    return { allowed: false, statusCode: error.statusCode || 403, code: error.code || 'FEATURE_NOT_IN_PLAN', message: error.message };
  }
}

router.post('/agent/pairing-code', rateLimit({ windowMs: 60 * 60 * 1000, max: 30, keyPrefix: 'agent-pairing-code' }), async (req, res) => {
  const shopId = resolveShopId(req);
  const shop = store.getShopById(shopId);
  if (!shop) return res.status(404).json({ success: false, message: 'Shop not found' });
  const gate = await checkEntitlementOrBypassSchema(shopId, 'print_agent');
  if (!gate.allowed) return res.status(gate.statusCode).json({ success: false, code: gate.code, message: gate.message });
  const generated = createPairingCode(shopId);
  return res.json({
    success: true,
    data: {
      ...generated,
      agent_server_url: resolvePublicServerUrl(req)
    }
  });
});

/**
 * Detailed Agent Status for Printer & Agent Setup Wizard
 * GET /api/admin/agent/status
 */
router.get('/agent/status', async (req, res) => {
  const shopId = resolveShopId(req);
  const shop = store.getShopById(shopId);
  if (!shop) return res.status(404).json({ success: false, message: 'Shop not found' });

  const status = shop.agent_status || {};
  const printers = Array.isArray(status.detected_printers) ? status.detected_printers : [];
  const physicalPrinters = printers.filter(p => p.classification !== 'virtual');
  const detectedNameSet = new Set(printers.map(p => p.name));
  const rawSelectedPrinters = Array.isArray(status.selected_printers)
    ? status.selected_printers
    : (status.default_printer ? [status.default_printer] : []);
  // Ignore stale printer names from old PCs/uninstalled queues so they don't consume plan slots
  const selectedPrinters = printers.length > 0
    ? rawSelectedPrinters.filter(name => detectedNameSet.has(name))
    : rawSelectedPrinters;
  const defaultPrinter = (status.default_printer && (printers.length === 0 || detectedNameSet.has(status.default_printer)) ? status.default_printer : null)
    || selectedPrinters[0]
    || physicalPrinters.find(p => p.is_default)?.name
    || physicalPrinters[0]?.name
    || null;

  const targetInstaller = resolveInstallerPath();
  const latestManifest = readSignedUpdateManifest();
  let installerSizeFormatted = '—';
  let installerSizeBytes = 0;
  if (targetInstaller && fs.existsSync(targetInstaller)) {
    try {
      const stat = fs.statSync(targetInstaller);
      installerSizeBytes = stat.size;
      installerSizeFormatted = `${(stat.size / (1024 * 1024)).toFixed(2)} MB`;
    } catch (_) {}
  } else if (latestManifest?.size_bytes) {
    installerSizeBytes = Number(latestManifest.size_bytes);
    installerSizeFormatted = `${(installerSizeBytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  const diagnosticsSummary = buildHonestDiagnosticsSummary(shop);

  let resolvedPlanName = shop.subscription_plan || 'Starter';
  let resolvedPlan = null;
  try {
    const sub = await subscriptionService.getSubscription(shop.id);
    if (sub?.planName) resolvedPlanName = sub.planName;
    resolvedPlan = await subscriptionService.getPlan(resolvedPlanName);
  } catch (_) {}
  const fallbackPrinterLimits = { Starter: 1, Growth: 2, Professional: 999, Business: 999 };
  const fallbackXeroxLimits = { Starter: 0, Growth: 1, Professional: 999, Business: 999 };
  const canonicalName = resolvedPlan?.name || resolvedPlanName;
  const effectivePrinterLimit = Number(
    resolvedPlan?.maxPrinters ?? resolvedPlan?.max_printers ?? fallbackPrinterLimits[canonicalName] ?? 1
  );
  const effectiveXeroxLimit = Number(
    resolvedPlan?.maxXerox ?? resolvedPlan?.max_xerox ?? fallbackXeroxLimits[canonicalName] ?? (effectivePrinterLimit >= 999 ? 999 : (effectivePrinterLimit >= 2 ? 1 : 0))
  );

  return res.json({
    success: true,
    data: {
      shop_id: shop.id,
      shop_name: shop.name,
      print_execution_mode: getPrintExecutionMode(shop),
      print_agent_method: getPrintAgentMethod(shop),
      agent_execution_mode: status.execution_mode || null,
      print_agent_method_saved: true,
      capabilities: status.capabilities || { normal: true, interactive: false },
      recent_agent_events: getShopAgentLogs(shop.id).slice(-10),
      installed: Boolean(shop.agent_token),
      connected: Boolean(status.connected),
      device_name: status.device_name || null,
      version: status.version || '1.0.0',
      last_seen: status.last_seen || null,
      detected_printers: printers,
      selected_printers: selectedPrinters,
      device_configs: status.device_configs || {},
      printer_limit: effectivePrinterLimit,
      xerox_limit: effectiveXeroxLimit,
      subscription_plan: resolvedPlan?.name || resolvedPlanName,
      default_printer: defaultPrinter,
      last_test_print: status.last_test_print || null,
      printer_test_results: status.printer_test_results || {},
      sumatra_health: status.sumatra_health || null,
      diagnostics: diagnosticsSummary,
      update_status: normalizeAgentUpdateStatus(status.version || '1.0.0', status.update_status, latestManifest?.version || null),
      latest_version: latestManifest?.version || null,
      latest_manifest: latestManifest ? {
        version: latestManifest.version,
        release_notes: latestManifest.release_notes || '',
        minimum_supported_version: latestManifest.minimum_supported_version || '1.0.0',
        signed_at: latestManifest.signed_at || null
      } : null,
      download_url: '/api/agent/download',
      agent_server_url: resolvePublicServerUrl(req),
      installer_size: installerSizeFormatted,
      installer_size_bytes: installerSizeBytes
    }
  });
});

/** Save the shop's active print agent method (Method A = normal silent background agent). */
router.post('/agent/method', async (req, res) => {
  const shopId = resolveShopId(req);
  const shop = store.getShopById(shopId);
  if (!shop) return res.status(404).json({ success: false, message: 'Shop not found' });
  const executionMode = 'normal';
  const normalizedMethod = 'method_a';
  const updated = store.updateShop(shopId, {
    settings: {
      ...(shop.settings || {}),
      print_execution_mode: executionMode,
      print_agent_method: normalizedMethod
    }
  }, { skipDatabaseSync: true });
  await store._syncShopUpdateToDb?.(shopId, { settings: updated.settings });
  const io = req.app.get('io');
  if (io) {
    io.to(`agent_${shopId}`).emit('agent:set_execution_mode', { execution_mode: executionMode });
  }
  return res.json({
    success: true,
    data: {
      shop_id: updated.id,
      execution_mode: executionMode,
      print_execution_mode: executionMode,
      print_agent_method: getPrintAgentMethod(updated),
      print_agent_method_saved: true
    }
  });
});

/**
 * Select active printers / default printer / preserve device configs
 * POST /api/admin/agent/select-printer
 */
router.post('/agent/select-printer', async (req, res) => {
  const shopId = resolveShopId(req);
  const shop = store.getShopById(shopId);
  if (!shop) return res.status(404).json({ success: false, message: 'Shop not found' });

  const available = Array.isArray(shop.agent_status?.detected_printers) ? shop.agent_status.detected_printers : [];
  const requestedRaw = Array.isArray(req.body?.printer_names)
    ? req.body.printer_names
    : (req.body?.printer_name ? [req.body.printer_name] : []);
  const availableNames = new Set(available.map(printer => printer.name));
  const printerNames = [...new Set(requestedRaw.filter(name => typeof name === 'string').map(name => name.trim()).filter(Boolean))]
    .filter(name => available.length === 0 || availableNames.has(name));
  const deviceTypes = req.body?.device_types && typeof req.body.device_types === 'object' && !Array.isArray(req.body.device_types) ? req.body.device_types : {};
  const incomingConfigs = req.body?.device_configs && typeof req.body.device_configs === 'object' && !Array.isArray(req.body.device_configs) ? req.body.device_configs : {};

  let activePlan = null;
  try {
    const sub = await subscriptionService.getSubscription(shopId);
    const planName = sub?.planName || shop.subscription_plan || 'Starter';
    activePlan = await subscriptionService.getPlan(planName);
  } catch (_) {}
  if (!activePlan) {
    activePlan = store.subscriptions.find(plan => plan.name === (shop.subscription_plan || 'Starter')) || { name: 'Starter', maxPrinters: 1, maxXerox: 1 };
  }
  const fallbackPrinterLimits = { Starter: 1, Growth: 2, Professional: 999, Business: 999 };
  const fallbackXeroxLimits = { Starter: 1, Growth: 2, Professional: 999, Business: 999 };
  const canonicalPlanName = activePlan.name || shop.subscription_plan || 'Starter';
  const maxPrinters = Number(activePlan.maxPrinters ?? activePlan.max_printers ?? fallbackPrinterLimits[canonicalPlanName] ?? 1);
  const maxXerox = Number(activePlan.maxXerox ?? activePlan.max_xerox ?? fallbackXeroxLimits[canonicalPlanName] ?? (maxPrinters >= 999 ? 999 : maxPrinters));

  if (printerNames.some(name => !available.some(printer => printer.name === name))) {
    return res.status(400).json({ success: false, message: 'One or more selected printers were not found in detected printers.' });
  }
  const virtualSelected = printerNames.find(name => available.find(p => p.name === name)?.classification === 'virtual');
  if (virtualSelected && available.some(p => p.classification !== 'virtual')) {
    return res.status(400).json({ success: false, message: `Virtual printer "${virtualSelected}" cannot be activated for customer physical print jobs.` });
  }

  let selectedPrinterCount = 0;
  let selectedXeroxCount = 0;
  const existingConfigs = shop.agent_status?.device_configs || {};
  for (const name of printerNames) {
    const detected = available.find(p => p.name === name);
    const role = deviceTypes[name] === 'xerox' || deviceTypes[name] === 'printer'
      ? deviceTypes[name]
      : (incomingConfigs[name]?.device_type || existingConfigs[name]?.device_type || detected?.device_type || 'printer');
    if (role === 'xerox') selectedXeroxCount += 1;
    else selectedPrinterCount += 1;
  }

  if (selectedPrinterCount > maxPrinters || selectedXeroxCount > maxXerox) {
    const planLabel = activePlan.name || shop.subscription_plan || 'Starter';
    const hint = (selectedXeroxCount > maxXerox && maxXerox === 0)
      ? ' Switch this device role to "Standard Printer" or upgrade to Growth/Pro.'
      : ' Upgrade your plan in Subscription & Billing to activate more devices.';
    return res.status(403).json({
      success: false,
      message: `Your ${planLabel} plan allows up to ${maxPrinters >= 999 ? 'unlimited' : maxPrinters} printer(s) and ${maxXerox >= 999 ? 'unlimited' : maxXerox} Xerox machine(s).${hint}`
    });
  }

  const requestedDefault = typeof req.body?.default_printer === 'string' ? req.body.default_printer.trim() : '';
  const printer_name = (requestedDefault && printerNames.includes(requestedDefault))
    ? requestedDefault
    : (printerNames[0] || null);

  // Merge preserved device configs even when a device is deactivated
  const mergedConfigs = Object.fromEntries(
    Object.entries(existingConfigs).map(([name, cfg]) => [
      name,
      { ...(cfg || {}), active: printerNames.includes(name) }
    ])
  );
  for (const p of available) {
    const prev = mergedConfigs[p.name] || {};
    const nextRole = deviceTypes[p.name] === 'xerox' || deviceTypes[p.name] === 'printer'
      ? deviceTypes[p.name]
      : (incomingConfigs[p.name]?.device_type || prev.device_type || p.device_type || 'printer');
    mergedConfigs[p.name] = {
      ...prev,
      ...(incomingConfigs[p.name] || {}),
      device_type: nextRole,
      active: printerNames.includes(p.name)
    };
  }

  const updatedStatus = {
    ...shop.agent_status,
    default_printer: printer_name,
    selected_printers: printerNames,
    device_configs: mergedConfigs,
    detected_printers: available.map(printer => ({
      ...printer,
      device_type: mergedConfigs[printer.name]?.device_type || printer.device_type || 'printer'
    }))
  };

  store.updateShop(shopId, { agent_status: updatedStatus }, { skipDatabaseSync: true });
  await store._syncShopUpdateToDb?.(shopId, { agent_status: updatedStatus });

  const io = req.app.get('io');
  if (io) {
    io.to(`shop_${shopId}`).emit('AGENT_STATUS_CHANGED', updatedStatus);
    io.to(`agent_${shopId}`).emit('agent:set_printers', {
      printer_names: printerNames,
      default_printer: printer_name,
      device_configs: mergedConfigs,
      device_types: Object.fromEntries(updatedStatus.detected_printers.map(printer => [printer.name, printer.device_type]))
    });
    if (printer_name) {
      io.to(`agent_${shopId}`).emit('agent:set_default_printer', { printer_name });
    }
  }

  const log = appendShopAgentLog(shopId, {
    level: 'INFO',
    printer_name,
    message: printerNames.length
      ? `Active customer devices updated (${printerNames.length}): ${printerNames.join(', ')}.`
      : 'All customer print devices were deactivated.',
    source: 'admin'
  });
  if (log && io) io.to(`shop_${shopId}`).emit('AGENT_LOG_ENTRY', log);

  writeAuditEvent('agent.select_printer', shopId, req.user?.id, { printer_names: printerNames, default_printer: printer_name });
  return res.json({
    success: true,
    default_printer: printer_name,
    selected_printers: printerNames,
    device_configs: mergedConfigs,
    detected_printers: updatedStatus.detected_printers
  });
});

/**
 * Diagnostics & Live Console API
 * GET /api/admin/agent/diagnostics
 */
router.get('/agent/diagnostics', (req, res) => {
  const shopId = resolveShopId(req);
  const shop = store.getShopById(shopId);
  if (!shop) return res.status(404).json({ success: false, message: 'Shop not found' });

  const status = shop.agent_status || {};
  const latestManifest = readSignedUpdateManifest();
  const diagnostics = buildHonestDiagnosticsSummary(shop);
  const logs = getShopAgentLogs(shopId);

  return res.json({
    success: true,
    data: {
      shop_id: shop.id,
      shop_name: shop.name,
      connected: Boolean(status.connected),
      installed: Boolean(shop.agent_token),
      device_name: status.device_name || null,
      version: status.version || '1.0.0',
      last_seen: status.last_seen || null,
      current_job: status.current_job || null,
      sumatra_health: status.sumatra_health || null,
      update_status: normalizeAgentUpdateStatus(status.version || '1.0.0', status.update_status, latestManifest?.version || null),
      latest_version: latestManifest?.version || null,
      latest_manifest: latestManifest ? {
        version: latestManifest.version,
        release_notes: latestManifest.release_notes || '',
        minimum_supported_version: latestManifest.minimum_supported_version || '1.0.0',
        signed_at: latestManifest.signed_at || null
      } : null,
      default_printer: status.default_printer || null,
      selected_printers: status.selected_printers || [],
      detected_printers: status.detected_printers || [],
      last_test_print: status.last_test_print || null,
      diagnostics,
      logs
    }
  });
});

router.post('/agent/diagnostics/run', (req, res) => {
  const shopId = resolveShopId(req);
  const shop = store.getShopById(shopId);
  if (!shop) return res.status(404).json({ success: false, message: 'Shop not found' });
  if (!shop.agent_status?.connected) {
    return res.status(409).json({
      success: false,
      message: 'Print Agent is offline. Connect the Windows agent before running live diagnostics.',
      data: buildHonestDiagnosticsSummary(shop)
    });
  }
  const io = req.app.get('io');
  io?.to(`agent_${shopId}`).emit('agent:run_diagnostics');
  const log = appendShopAgentLog(shopId, { level: 'INFO', message: 'Diagnostic suite requested from Merchant Admin.', source: 'admin' });
  if (log && io) io.to(`shop_${shopId}`).emit('AGENT_LOG_ENTRY', log);
  return res.json({ success: true, message: 'Live diagnostics probe initiated on Print Agent.' });
});

router.post('/agent/restart', (req, res) => {
  const shopId = resolveShopId(req);
  const shop = store.getShopById(shopId);
  if (!shop) return res.status(404).json({ success: false, message: 'Shop not found' });
  if (!shop.agent_status?.connected) {
    return res.status(409).json({ success: false, message: 'Print Agent is offline and cannot be restarted remotely.' });
  }
  const io = req.app.get('io');
  io?.to(`agent_${shopId}`).emit('agent:restart');
  const log = appendShopAgentLog(shopId, { level: 'WARNING', message: 'Remote restart requested from Merchant Admin.', source: 'admin' });
  if (log && io) io.to(`shop_${shopId}`).emit('AGENT_LOG_ENTRY', log);
  return res.json({ success: true, message: 'Restart command sent to Windows Print Agent.' });
});

router.post('/agent/check-updates', (req, res) => {
  const shopId = resolveShopId(req);
  const shop = store.getShopById(shopId);
  if (!shop) return res.status(404).json({ success: false, message: 'Shop not found' });
  const latestManifest = readSignedUpdateManifest();
  const io = req.app.get('io');
  if (shop.agent_status?.connected) {
    io?.to(`agent_${shopId}`).emit('agent:check_updates');
  }
  return res.json({
    success: true,
    data: {
      installed_version: shop.agent_status?.version || '1.0.0',
      latest_version: latestManifest?.version || null,
      manifest_available: Boolean(latestManifest)
    }
  });
});

function compareAgentVersion(a = '0.0.0', b = '0.0.0') {
  const parse = (v) => String(v || '0').replace(/^v/i, '').split('-')[0].split('.').map(n => parseInt(n, 10) || 0);
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < Math.max(pa.length, pb.length, 3); i += 1) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

router.post('/agent/apply-update', (req, res) => {
  const shopId = resolveShopId(req);
  const shop = store.getShopById(shopId);
  if (!shop) return res.status(404).json({ success: false, message: 'Shop not found' });
  if (!shop.agent_status?.connected) {
    return res.status(409).json({ success: false, message: 'Print Agent must be online to apply an automatic update.' });
  }
  const installedVersion = shop.agent_status?.version || '1.0.0';
  if (compareAgentVersion(installedVersion, '1.1.0') < 0) {
    return res.status(409).json({
      success: false,
      requires_manual_installer: true,
      message: `Agent v${installedVersion} does not support remote 1-click updates. Download and run the latest installer once on this shop PC; future updates (v1.1.0+) apply automatically.`
    });
  }
  const latestManifest = readSignedUpdateManifest();
  if (!latestManifest) {
    return res.status(404).json({ success: false, message: 'No signed update release is currently published.' });
  }
  const io = req.app.get('io');
  io?.to(`agent_${shopId}`).emit('agent:apply_update', { target_version: latestManifest.version });
  const log = appendShopAgentLog(shopId, { level: 'INFO', message: `Automatic update to v${latestManifest.version} initiated from Merchant Admin.`, source: 'updater' });
  if (log && io) io.to(`shop_${shopId}`).emit('AGENT_LOG_ENTRY', log);
  return res.json({ success: true, message: `Update to v${latestManifest.version} triggered on Print Agent.` });
});

router.post('/agent/retry-job/:jobId', async (req, res) => {
  const shopId = resolveShopId(req);
  const shop = store.getShopById(shopId);
  if (!shop) return res.status(404).json({ success: false, message: 'Shop not found' });
  if (!shop.agent_status?.connected) {
    return res.status(409).json({ success: false, message: 'Print Agent is offline. Reconnect before retrying.' });
  }
  const { jobId } = req.params;
  const order = store.getOrderById(jobId) || (await orderRepository.getById(jobId).catch(() => null));
  if (!order || order.shop_id !== shopId) {
    return res.status(404).json({ success: false, message: 'Order not found for this shop.' });
  }
  if (order.file_expired) {
    return res.status(410).json({ success: false, message: 'Order files have expired and were deleted after the retention window.' });
  }
  if (!['queued', 'ready', 'completed', 'failed', 'needs_attention'].includes(order.status)) {
    return res.status(409).json({ success: false, message: `Orders in status "${order.status}" cannot be reprinted right now.` });
  }
  if (order.payment?.status !== 'paid') {
    return res.status(409).json({ success: false, message: 'Payment must be collected before retrying print dispatch.' });
  }
  if (order.print_agent?.retry_confirmation_required && req.body?.confirm_no_duplicate_output !== true) {
    return res.status(409).json({
      success: false,
      requires_confirmation: true,
      message: 'This job may have already reached the printer spooler. Confirm the pages did not print before retrying to avoid duplicate copies.'
    });
  }
  const updated = store.updateOrder(jobId, {
    status: 'queued',
    print_agent: { ...(order.print_agent || {}), status: 'queued', error_message: null, retry_confirmation_required: false, retried_at: new Date().toISOString() }
  });
  try { await orderRepository.update(jobId, { status: 'queued' }); } catch (_) {}

  const io = req.app.get('io');
  const payload = { ...createAgentJobPayload(updated), retry_authorized: true };
  dispatchActiveAgentJob(io, store.getShopById(shopId), payload);
  io?.to(`order_${jobId}`).emit('ORDER_STATUS_CHANGED', customerOrder(updated));
  io?.to(`shop_${shopId}`).emit('ORDER_UPDATED', publicOrder(updated));

  const log = appendShopAgentLog(shopId, { level: 'INFO', job_id: jobId, message: `Safe operator retry dispatched with fresh file grants.`, source: 'admin' });
  if (log && io) io.to(`shop_${shopId}`).emit('AGENT_LOG_ENTRY', log);

  return res.json({ success: true, data: publicOrder(updated), message: 'Job safely re-queued with fresh download grants.' });
});

/**
 * Trigger immediate printer rediscovery on the Windows Agent
 * POST /api/admin/agent/refresh-printers
 */
router.post('/agent/refresh-printers', (req, res) => {
  const shopId = resolveShopId(req);
  const shop = store.getShopById(shopId);
  if (!shop) return res.status(404).json({ success: false, message: 'Shop not found' });

  if (!shop.agent_status?.connected) {
    return res.status(409).json({ success: false, message: 'Print Agent is currently offline. Ensure agent application is running on Windows.' });
  }

  const io = req.app.get('io');
  if (io) {
    io.to(`agent_${shopId}`).emit('agent:query_printers');
  }

  return res.json({ success: true, message: 'Printer refresh signal transmitted to Windows Agent.' });
});

/**
 * Send a Test Print job to the Windows Agent Spooler
 * POST /api/admin/agent/test-print
 */
router.post('/agent/test-print', (req, res) => {
  const shopId = resolveShopId(req);
  const shop = store.getShopById(shopId);
  if (!shop) return res.status(404).json({ success: false, message: 'Shop not found' });

  if (!shop.agent_status?.connected) {
    return res.status(409).json({ success: false, message: 'Cannot perform test print: Print Agent is currently offline.' });
  }

  const printers = shop.agent_status.detected_printers || [];
  const requestedPrinter = String(req.body?.printer_name || '').trim();
  if (!requestedPrinter) {
    return res.status(400).json({ success: false, message: 'A specific printer_name is required for test print. Automatic fallback is disabled.' });
  }

  const targetPrinterObj = printers.find(p => p.name === requestedPrinter);
  if (!targetPrinterObj) {
    return res.status(404).json({ success: false, message: `Printer "${requestedPrinter}" was not found in detected printers on this agent.` });
  }

  if (targetPrinterObj.is_online === false || targetPrinterObj.status?.state === 'offline') {
    return res.status(409).json({ success: false, message: `Cannot perform test print: Printer "${requestedPrinter}" is offline.` });
  }

  if (targetPrinterObj.has_blocking_alert) {
    const alertList = (targetPrinterObj.alerts || []).join(', ') || 'Paper Jam / Cover Open';
    return res.status(409).json({ success: false, message: `Cannot perform test print: Printer "${requestedPrinter}" has an active blocking alert (${alertList}).` });
  }

  const targetPrinter = targetPrinterObj.name;
  const recentTest = shop.agent_status?.printer_test_results?.[targetPrinter] || shop.agent_status?.last_test_print;
  if (recentTest && recentTest.printer_name === targetPrinter && ['spooling', 'printing'].includes(recentTest.status)) {
    const ageMs = Date.now() - Date.parse(recentTest.timestamp || '');
    if (Number.isFinite(ageMs) && ageMs >= 0 && ageMs < 15000) {
      return res.json({ success: true, data: recentTest, message: `Test print already in progress for "${targetPrinter}".` });
    }
  }
  const jobId = `TEST-${Date.now().toString(36).toUpperCase()}`;
  const testJob = {
    job_id: jobId,
    is_test: true,
    shop_id: shop.id,
    customer_name: 'Shop Owner (Test Print)',
    file_name: 'PrintNest-Test-Page.pdf',
    file_url: '/api/agent/test-page.pdf',
    print_config: {
      printer_name: targetPrinter,
      copies: 1,
      color_mode: String(req.body?.color_mode || 'bw').toLowerCase() === 'color' && targetPrinterObj.supports_color ? 'color' : 'bw',
      sides: 'single',
      paper_size: 'A4',
      orientation: 'portrait'
    },
    pricing: {
      total_amount: 0
    }
  };

  const testStatus = {
    job_id: jobId,
    status: 'spooling',
    printer_name: targetPrinter,
    timestamp: new Date().toISOString()
  };

  const currentResults = shop.agent_status.printer_test_results || {};
  const updatedStatus = {
    ...shop.agent_status,
    last_test_print: testStatus,
    printer_test_results: {
      ...currentResults,
      [targetPrinter]: testStatus
    }
  };

  store.updateShop(shopId, {
    agent_status: updatedStatus
  });

  const io = req.app.get('io');
  if (io) {
    dispatchActiveAgentJob(io, store.getShopById(shopId), testJob);
    io.to(`shop_${shopId}`).emit('AGENT_TEST_PRINT_UPDATE', testStatus);
  }

  writeAuditEvent('agent.test_print', shopId, req.user?.id, { job_id: jobId, printer: targetPrinter });
  return res.json({ success: true, data: testStatus, message: `Test print dispatched exclusively to "${targetPrinter}".` });
});

/**
 * Revoke Agent Token & Disconnect
 * POST /api/admin/agent/revoke
 */
router.post('/agent/revoke', (req, res) => {
  const shopId = resolveShopId(req);
  const shop = store.getShopById(shopId);
  if (!shop) return res.status(404).json({ success: false, message: 'Shop not found' });

  store.updateShop(shopId, {
    agent_token: null,
    agent_status: {
      connected: false,
      version: null,
      device_name: null,
      last_seen: null,
      ink_status: 'Unknown',
      paper_status: 'Unknown',
      detected_printers: [],
      default_printer: null,
      last_test_print: null
    }
  });

  const io = req.app.get('io');
  if (io) {
    io.in(`agent_${shopId}`).disconnectSockets(true);
    io.to(`shop_${shopId}`).emit('AGENT_STATUS_CHANGED', { connected: false, detected_printers: [] });
  }

  writeAuditEvent('agent.revoked', shopId, req.user?.id);
  return res.json({ success: true, message: 'Agent disconnected and access revoked.' });
});

router.put('/settings', async (req, res) => {
  const shopId = resolveShopId(req);
  const { name, address, city, state, pincode, phone, whatsapp_number, settings } = req.body;

  const shop = store.getShopById(shopId);
  if (!shop) return res.status(404).json({ success: false, message: 'Shop not found' });
  if (name !== undefined && (typeof name !== 'string' || name.trim().length < 2 || name.trim().length > 100)) {
    return res.status(400).json({ success: false, message: 'Shop name must be between 2 and 100 characters.' });
  }
  if (whatsapp_number !== undefined) {
    const digits = String(whatsapp_number || '').replace(/[^0-9]/g, '');
    if (digits && (digits.length < 10 || digits.length > 15)) {
      return res.status(400).json({ success: false, message: 'WhatsApp number must contain 10 to 15 digits.' });
    }
    if (digits) {
      const gate = await checkEntitlementOrBypassSchema(shopId, 'whatsapp_integration');
      if (!gate.allowed) return res.status(gate.statusCode).json({ success: false, code: gate.code, message: gate.message });
    }
  }
  if (settings !== undefined) {
    if (!settings || typeof settings !== 'object' || Array.isArray(settings)) return res.status(400).json({ success: false, message: 'Invalid shop settings.' });
    for (const key of ['accept_orders', 'accept_cash_at_counter', 'accept_online_payments']) {
      if (settings[key] !== undefined && typeof settings[key] !== 'boolean') return res.status(400).json({ success: false, message: `${key} must be on or off.` });
    }
    if (settings.accept_online_payments === true) {
      const payCfg = paymentRepository.getConfigSync(shopId);
      if (!isModeReadyForOnlinePayments(payCfg)) {
        return res.status(400).json({
          success: false,
          message: 'Connect and verify your Razorpay gateway keys under Payments before enabling online payments.'
        });
      }
    }
    if (settings.working_hours !== undefined) {
      const days = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
      const validTime = value => typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
      if (!settings.working_hours || days.some(day => {
        const hours = settings.working_hours[day];
        return !hours || typeof hours.closed !== 'boolean' || !validTime(hours.open) || !validTime(hours.close);
      })) return res.status(400).json({ success: false, message: 'Set valid opening and closing times for every weekday.' });
    }
    if (settings.timezone !== undefined) {
      try { new Intl.DateTimeFormat('en-US', { timeZone: settings.timezone }); }
      catch { return res.status(400).json({ success: false, message: 'Choose a valid business timezone.' }); }
    }
  }

  const shopUpdates = {
    name,
    address,
    city,
    state,
    pincode,
    phone,
    settings
  };
  if (whatsapp_number !== undefined) {
    shopUpdates.whatsapp_number = String(whatsapp_number || '').trim();
  }
  const updated = store.updateShop(shopId, shopUpdates);

  if (settings && (typeof settings.accept_online_payments === 'boolean' || typeof settings.accept_cash_at_counter === 'boolean')) {
    await paymentRepository.saveConfig(shopId, {
      pay_online_enabled: typeof settings.accept_online_payments === 'boolean' ? settings.accept_online_payments : undefined,
      pay_at_counter_enabled: typeof settings.accept_cash_at_counter === 'boolean' ? settings.accept_cash_at_counter : undefined
    });
  }

  return res.json({ success: true, data: {
    name: updated.name,
    address: updated.address,
    city: updated.city,
    state: updated.state,
    pincode: updated.pincode,
    phone: updated.phone,
    whatsapp_number: updated.whatsapp_number || '',
    settings: updated.settings
  } });
});

/**
 * Prevent legacy free plan activation; paid subscriptions use the platform billing route.
 */
router.post('/subscription/activate', (req, res, next) => {
  const requestedShopId = req.query.shop_id || req.body?.shop_id || null;
  return verifyShopSession(req, res, next, requestedShopId);
}, (_req, res) => {
  return res.status(410).json({
    success: false,
    message: 'Free plan activation is disabled. Use platform subscription checkout.'
  });
});

/**
 * DAILY SHOP CLOSING SUMMARY REPORT
 * GET /api/admin/reports/daily-closing
 */
router.get('/reports/daily-closing', verifyShopSession, async (req, res) => {
  const shopId = resolveShopId(req);
  const todayStr = new Date().toISOString().split('T')[0];
  const fromDate = String(req.query.from_date || req.query.fromDate || req.query.date || todayStr).slice(0, 10);
  const toDate = String(req.query.to_date || req.query.toDate || req.query.date || fromDate).slice(0, 10);
  const startDate = fromDate <= toDate ? fromDate : toDate;
  const endDate = fromDate <= toDate ? toDate : fromDate;

  let dbOrders = [];
  try {
    dbOrders = await orderRepository.getByShopId(shopId);
  } catch (_) {}
  const memoryOrders = store.getOrdersByShopId(shopId);
  const mergedMap = new Map();
  for (const o of [...(Array.isArray(dbOrders) ? dbOrders : []), ...memoryOrders]) {
    if (o?.id) mergedMap.set(o.id, o);
  }
  const allOrders = [...mergedMap.values()];

  const dayOrders = allOrders.filter((order) => {
    const dayKey = toIsoString(order.created_at).slice(0, 10);
    return dayKey >= startDate && dayKey <= endDate;
  });

  const status_breakdown = {
    pending: dayOrders.filter(o => o.status === 'pending' || o.status === 'queued').length,
    printing: dayOrders.filter(o => o.status === 'printing').length,
    completed: dayOrders.filter(o => o.status === 'completed').length,
    awaiting_collection: dayOrders.filter(o => o.status === 'ready_for_collection' || o.status === 'ready').length,
    collected: dayOrders.filter(o => o.status === 'collected').length,
    cancelled: dayOrders.filter(o => o.status === 'cancelled').length,
  };

  const paidOrders = dayOrders.filter(o => o.payment?.status === 'paid');
  const onlinePaidOrders = paidOrders.filter(o => String(o.payment?.method || '').toLowerCase() !== 'cash');
  const cashPaidOrders = paidOrders.filter(o => String(o.payment?.method || '').toLowerCase() === 'cash');
  const counterDueOrders = dayOrders.filter(o => o.payment?.status === 'pay_at_counter');

  const online_revenue = Number(onlinePaidOrders.reduce((acc, o) => acc + (o.pricing_breakdown?.total_amount || o.payment?.amount || 0), 0).toFixed(2));
  const cash_collected = Number(cashPaidOrders.reduce((acc, o) => acc + (o.pricing_breakdown?.total_amount || o.payment?.amount || 0), 0).toFixed(2));
  const paid_revenue = Number((online_revenue + cash_collected).toFixed(2));
  const counter_payments_due = Number(counterDueOrders.reduce((acc, o) => acc + (o.pricing_breakdown?.total_amount || o.payment?.amount || 0), 0).toFixed(2));
  const total_collected = paid_revenue;

  const countPages = order => (order.files || []).reduce(
    (sum, file) => sum + (Number(file.page_count || file.pages) || 0) * (Number(order.print_config?.copies) || 1),
    0
  );
  const totalImpressions = dayOrders.reduce((sum, order) => sum + countPages(order), 0);

  const productOrders = dayOrders.filter(o => o.type === 'stationery' || (o.products && o.products.length > 0));
  const printOrders = dayOrders.filter(o => o.type === 'print' || (o.files && o.files.length > 0));

  const product_sales = Number(productOrders.reduce((sum, o) => sum + (o.pricing_breakdown?.total_amount || o.payment?.amount || 0), 0).toFixed(2));
  const printing_sales = Number(printOrders.reduce((sum, o) => sum + (o.pricing_breakdown?.total_amount || o.payment?.amount || 0), 0).toFixed(2));

  return res.json({
    success: true,
    data: {
      date: startDate,
      from_date: startDate,
      to_date: endDate,
      shop_id: shopId,
      total_orders: dayOrders.length,
      status_breakdown,
      financials: {
        online_revenue,
        online_orders_count: onlinePaidOrders.length,
        cash_collected,
        cash_orders_count: cashPaidOrders.length,
        paid_revenue,
        combined_income: paid_revenue,
        counter_payments_due,
        total_collected
      },
      impressions: totalImpressions,
      total_pages: totalImpressions,
      product_sales,
      printing_sales,
      orders: dayOrders.map(o => ({
        id: o.order_number || o.id,
        created_at: o.created_at,
        customer_name: o.customer_name || 'Walk-in',
        payment_method: o.payment?.method || 'cash',
        payment_status: o.payment?.status || 'pending',
        status: o.status,
        total_amount: Number(o.pricing_breakdown?.total_amount || o.payment?.amount || 0)
      }))
    }
  });
});

export default router;
