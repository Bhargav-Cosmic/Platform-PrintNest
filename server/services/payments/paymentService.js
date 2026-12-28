import crypto from 'crypto';
import { store, publicOrder, customerOrder } from '../../data/store.js';
import { createAgentJobPayload } from '../fileAccess.js';
import { dispatchActiveAgentJob } from '../printAgentMethod.js';
import { orderRepository, activeDatabaseMode } from '../../repositories/index.js';
import {
  defaultRazorpayProvider,
  validateRazorpayKeyFormat,
  verifyRazorpayCheckoutSignature,
  verifyRazorpayWebhookSignature,
  getPartnerOnboardingStatus
} from './razorpayProvider.js';
import {
  paymentRepository,
  isModeReadyForOnlinePayments,
  sanitizePaymentConfigForAdmin,
  getShopPublicPaymentSummary
} from './paymentRepository.js';

function buildWebhookUrl(baseUrl, shopId) {
  const clean = String(baseUrl || '').replace(/\/+$/, '');
  return clean ? `${clean}/api/webhooks/razorpay/${shopId}` : `/api/webhooks/razorpay/${shopId}`;
}

function summarizeShopTransactions(shopId, txs = [], refunds = []) {
  const captured = txs.filter(t => ['captured', 'partially_refunded', 'refunded'].includes(t.status));
  const testCaptured = captured.filter(t => t.mode !== 'live');
  const liveCaptured = captured.filter(t => t.mode === 'live');
  const failed = txs.filter(t => t.status === 'failed');
  const totalCommission = Number(captured.reduce((s, t) => s + Number(t.platform_commission_amount || 0), 0).toFixed(2));
  const totalGross = Number(captured.reduce((s, t) => s + Number(t.amount_inr || 0), 0).toFixed(2));
  const totalRefunded = Number(refunds.reduce((s, r) => s + Number(r.amount_inr || 0), 0).toFixed(2));
  return {
    total_gross_inr: totalGross,
    test_gross_inr: Number(testCaptured.reduce((s, t) => s + Number(t.amount_inr || 0), 0).toFixed(2)),
    live_gross_inr: Number(liveCaptured.reduce((s, t) => s + Number(t.amount_inr || 0), 0).toFixed(2)),
    captured_count: captured.length,
    failed_count: failed.length,
    refund_count: refunds.length,
    total_refunded_inr: totalRefunded,
    platform_commission_inr: totalCommission,
    net_shop_collections_inr: Number(Math.max(0, totalGross - totalRefunded - totalCommission).toFixed(2)),
    commission_billing_note: 'Direct Merchant Razorpay settlement goes directly to your verified bank account. Platform commission (per subscription tier) is tracked on this ledger for monthly SaaS billing.'
  };
}

async function persistUpdatedOrderFields(order, updates) {
  await orderRepository.update(order.id, updates);
  if (activeDatabaseMode !== 'local') {
    store.updateOrder(order.id, updates, { skipDatabaseSync: true });
  }
}

export async function dispatchPaidPrintOrder(order, io = null) {
  if (!order) return { dispatched: false, reason: 'missing_order' };
  const isPaid = order.payment?.status === 'paid';
  if (!isPaid) return { dispatched: false, reason: 'not_paid' };

  const hasFiles = Array.isArray(order.files) && order.files.length > 0;
  if (order.status === 'awaiting_payment' || !order.status) {
    order.status = 'queued';
  }

  let newlyDispatched = false;
  if (hasFiles && !order.dispatched_to_agent_at) {
    order.dispatched_to_agent_at = new Date().toISOString();
    newlyDispatched = true;
  }

  await persistUpdatedOrderFields(order, {
    status: order.status,
    payment: order.payment,
    dispatched_to_agent_at: order.dispatched_to_agent_at
  });

  if (io && newlyDispatched) {
    io.to(`shop_${order.shop_id}`).emit('ORDER_PAID', publicOrder(order));
    io.to(`shop_${order.shop_id}`).emit('ORDER_UPDATED', publicOrder(order));
    const payload = createAgentJobPayload(order);
    dispatchActiveAgentJob(io, store.getShopById(order.shop_id), payload);
  } else if (io) {
    io.to(`shop_${order.shop_id}`).emit('ORDER_UPDATED', publicOrder(order));
  }

  return { dispatched: newlyDispatched, order };
}

export function createPaymentService({
  provider = defaultRazorpayProvider,
  repo = paymentRepository,
  orderCtxBuilder = null,
  orderFinalizer = null
} = {}) {
  return {
    provider,
    repo,

    async getAdminPaymentState(shopId, { baseUrl = '' } = {}) {
      const cfg = await repo.getOrInitConfig(shopId, 'razorpay');
      const transactions = repo.getShopTransactions(shopId);
      const refunds = repo.getShopRefunds(shopId);
      const auditLogs = repo.getShopAuditLogs(shopId).slice(0, 30);
      const shop = store.getShopById(shopId);
      const plan = (store.subscriptions || []).find(p => p.name === (shop?.subscription_plan || 'Starter'));

      return {
        config: sanitizePaymentConfigForAdmin(cfg, baseUrl),
        generated_webhook_secret: repo.consumeGeneratedWebhookSecret(shopId, cfg.active_mode === 'live' ? 'live' : 'test'),
        public_summary: getShopPublicPaymentSummary(shopId),
        partner_onboarding: getPartnerOnboardingStatus(),
        webhook_url: buildWebhookUrl(baseUrl, shopId),
        webhook_events: ['payment.captured', 'order.paid', 'payment.failed', 'refund.processed'],
        subscription_plan: shop?.subscription_plan || 'Starter',
        commission_rate_percent: Number(String(plan?.commission || '0').replace('%', '').trim()) || 0,
        summary: summarizeShopTransactions(shopId, transactions, refunds),
        transactions: transactions.slice(0, 50),
        refunds: refunds.slice(0, 50),
        audit_logs: auditLogs
      };
    },

    async updateAdminPaymentConfig(shopId, payload = {}, { actorId = 'shop-admin', ipAddress = null, baseUrl = '' } = {}) {
      const existingCfg = await repo.getOrInitConfig(shopId, 'razorpay');
      const requestedActiveMode = payload.active_mode === 'live' ? 'live' : (payload.active_mode === 'test' ? 'test' : existingCfg.active_mode || 'test');
      const targetMode = payload.mode === 'live' ? 'live' : (payload.mode === 'test' ? 'test' : requestedActiveMode);

      const rawKeyId = payload.key_id !== undefined ? String(payload.key_id || '').trim() : undefined;
      const rawKeySecret = payload.key_secret !== undefined ? String(payload.key_secret || '').trim() : undefined;
      const rawWebhookSecret = payload.webhook_secret !== undefined ? String(payload.webhook_secret || '').trim() : undefined;

      // Reject masked placeholder strings accidentally posted back from UI
      const cleanKeySecret = rawKeySecret && !rawKeySecret.startsWith('••••') ? rawKeySecret : undefined;
      const cleanWebhookSecret = rawWebhookSecret && !rawWebhookSecret.startsWith('••••') ? rawWebhookSecret : undefined;

      if (rawKeyId !== undefined && rawKeyId !== '') {
        const fmt = validateRazorpayKeyFormat(rawKeyId, targetMode);
        if (!fmt.valid) {
          const err = new Error(fmt.error);
          err.statusCode = 400;
          throw err;
        }
      }

      // Compute tentative saved credentials to test if verifyCredentials is requested
      const nextCfg = await repo.saveConfig(shopId, {
        active_mode: requestedActiveMode,
        mode: targetMode,
        key_id: rawKeyId,
        key_secret: cleanKeySecret,
        webhook_secret: cleanWebhookSecret,
        pay_at_counter_enabled: typeof payload.pay_at_counter_enabled === 'boolean' ? payload.pay_at_counter_enabled : undefined,
        connected_account_label: payload.connected_account_label !== undefined ? payload.connected_account_label : undefined,
        last_error: null
      });

      let testResult = null;
      const shouldVerify = Boolean(payload.verify_connection) && Boolean(
        (targetMode === 'live' ? nextCfg.live_key_id && nextCfg.live_key_secret_enc : nextCfg.test_key_id && nextCfg.test_key_secret_enc)
      );

      if (shouldVerify) {
        const creds = repo.getDecryptedCredentials(shopId, targetMode, 'razorpay');
        testResult = await provider.testConnection({
          keyId: creds?.keyId,
          keySecret: creds?.keySecret,
          mode: targetMode
        });
        await repo.saveConfig(shopId, {
          mode: targetMode,
          connection_status: testResult.status,
          last_error: testResult.connected ? null : testResult.message,
          last_tested_at: new Date().toISOString()
        });
      }

      // Apply pay_online_enabled strictly after checking gateway connection readiness
      const latestCfg = await repo.getOrInitConfig(shopId, 'razorpay');
      const modeReady = isModeReadyForOnlinePayments(latestCfg, latestCfg.active_mode);
      if (payload.pay_online_enabled === true && !modeReady) {
        await repo.saveConfig(shopId, { pay_online_enabled: false });
        const err = new Error(
          latestCfg.active_mode === 'live' && !latestCfg.live_webhook_secret_enc
            ? 'Cannot activate Razorpay Live payments until Razorpay Live Key ID, Key Secret, and Webhook Secret are saved and connection verification passes.'
            : `Cannot enable Online Payments until Razorpay ${latestCfg.active_mode.toUpperCase()} Mode credentials pass connection verification.`
        );
        err.statusCode = 400;
        err.config = sanitizePaymentConfigForAdmin(repo.getConfigSync(shopId), baseUrl);
        throw err;
      }

      const finalCfg = await repo.saveConfig(shopId, {
        pay_online_enabled: typeof payload.pay_online_enabled === 'boolean' ? (payload.pay_online_enabled && modeReady) : (latestCfg.pay_online_enabled && modeReady)
      });

      await repo.writeAuditLog({
        shop_id: shopId,
        actor_type: 'shop_admin',
        actor_id: actorId,
        action: 'PAYMENT_CONFIG_UPDATED',
        mode: targetMode,
        ip_address: ipAddress,
        details: {
          active_mode: finalCfg.active_mode,
          pay_online_enabled: finalCfg.pay_online_enabled,
          pay_at_counter_enabled: finalCfg.pay_at_counter_enabled,
          key_id_updated: rawKeyId !== undefined,
          key_secret_updated: Boolean(cleanKeySecret),
          webhook_secret_updated: Boolean(cleanWebhookSecret),
          test_status: testResult?.status || null
        }
      });

      return {
        config: sanitizePaymentConfigForAdmin(finalCfg, baseUrl),
        test_result: testResult,
        public_summary: getShopPublicPaymentSummary(shopId)
      };
    },

    async testAdminConnection(shopId, payload = {}, { actorId = 'shop-admin', ipAddress = null, baseUrl = '' } = {}) {
      const cfg = await repo.getOrInitConfig(shopId, 'razorpay');
      const wasPayOnlineEnabled = Boolean(cfg.pay_online_enabled);
      const targetMode = payload.mode === 'live' ? 'live' : (payload.mode === 'test' ? 'test' : cfg.active_mode || 'test');

      const suppliedKeyId = payload.key_id !== undefined ? String(payload.key_id || '').trim() : undefined;
      const suppliedKeySecret = payload.key_secret !== undefined ? String(payload.key_secret || '').trim() : undefined;
      const suppliedWebhookSecret = payload.webhook_secret !== undefined ? String(payload.webhook_secret || '').trim() : undefined;
      const cleanKeySecret = suppliedKeySecret && !suppliedKeySecret.startsWith('••••') ? suppliedKeySecret : undefined;
      const cleanWebhookSecret = suppliedWebhookSecret && !suppliedWebhookSecret.startsWith('••••') ? suppliedWebhookSecret : undefined;

      if (suppliedKeyId) {
        const fmt = validateRazorpayKeyFormat(suppliedKeyId, targetMode);
        if (!fmt.valid) {
          const updatedErrCfg = await repo.saveConfig(shopId, {
            mode: targetMode,
            key_id: suppliedKeyId,
            connection_status: 'invalid_credentials',
            last_error: fmt.error,
            last_tested_at: new Date().toISOString()
          });
          return {
            connected: false,
            status: 'invalid_credentials',
            message: fmt.error,
            config: sanitizePaymentConfigForAdmin(updatedErrCfg, baseUrl)
          };
        }
      }

      if (suppliedKeyId !== undefined || cleanKeySecret !== undefined || cleanWebhookSecret !== undefined) {
        await repo.saveConfig(shopId, {
          mode: targetMode,
          key_id: suppliedKeyId,
          key_secret: cleanKeySecret,
          webhook_secret: cleanWebhookSecret
        });
      }

      const creds = repo.getDecryptedCredentials(shopId, targetMode, 'razorpay');
      const result = await provider.testConnection({
        keyId: creds?.keyId,
        keySecret: creds?.keySecret,
        mode: targetMode
      });

      const updatedCfg = await repo.saveConfig(shopId, {
        mode: targetMode,
        connection_status: result.status,
        last_error: result.connected ? null : result.message,
        last_tested_at: new Date().toISOString(),
        pay_online_enabled: result.connected ? wasPayOnlineEnabled : false
      });

      await repo.writeAuditLog({
        shop_id: shopId,
        actor_type: 'shop_admin',
        actor_id: actorId,
        action: 'PAYMENT_CONNECTION_TESTED',
        mode: targetMode,
        ip_address: ipAddress,
        details: {
          connected: result.connected,
          status: result.status
        }
      });

      return {
        ...result,
        config: sanitizePaymentConfigForAdmin(updatedCfg, baseUrl),
        public_summary: getShopPublicPaymentSummary(shopId)
      };
    },

    async disconnectGateway(shopId, { mode = null, actorId = 'shop-admin', ipAddress = null, baseUrl = '' } = {}) {
      const cfg = await repo.disconnect(shopId, mode);
      await repo.writeAuditLog({
        shop_id: shopId,
        actor_type: 'shop_admin',
        actor_id: actorId,
        action: 'PAYMENT_GATEWAY_DISCONNECTED',
        mode: mode || cfg.active_mode,
        ip_address: ipAddress,
        details: { mode: mode || cfg.active_mode }
      });
      return {
        config: sanitizePaymentConfigForAdmin(cfg, baseUrl),
        public_summary: getShopPublicPaymentSummary(shopId)
      };
    },

    async createCheckoutOrder({ body = {}, authenticatedCustomer = null, app = null, baseUrl = '' } = {}) {
      if (!orderCtxBuilder || !orderFinalizer) {
        throw new Error('Checkout order builder is not wired.');
      }
      const ctx = await orderCtxBuilder({ body, authenticatedCustomer });
      if (ctx.errorStatus) {
        const err = new Error(ctx.errorMessage);
        err.statusCode = ctx.errorStatus;
        throw err;
      }

      const { shop, authoritativeTotal } = ctx;
      if (authoritativeTotal <= 0) {
        const err = new Error('Order total must be greater than ₹0 for online checkout.');
        err.statusCode = 400;
        throw err;
      }

      const cfg = await repo.getOrInitConfig(shop.id, 'razorpay');
      const mode = cfg.active_mode === 'live' ? 'live' : 'test';
      if (!cfg.pay_online_enabled || !isModeReadyForOnlinePayments(cfg, mode)) {
        const err = new Error('Online payment is not active for this shop right now. Please choose Pay at Counter or contact the shop.');
        err.statusCode = 409;
        throw err;
      }

      const creds = repo.getDecryptedCredentials(shop.id, mode, 'razorpay');
      const fmt = validateRazorpayKeyFormat(creds?.keyId, mode);
      if (!fmt.valid || !creds?.keySecret) {
        const err = new Error('Shop Razorpay gateway credentials are invalid or incomplete.');
        err.statusCode = 409;
        throw err;
      }

      const amountPaise = Math.round(authoritativeTotal * 100);
      const receipt = `pn_${shop.id.slice(-8)}_${Date.now().toString(36)}`.slice(0, 40);

      const razorpayOrder = await provider.createOrder({
        keyId: fmt.keyId,
        keySecret: creds.keySecret,
        amountPaise,
        currency: 'INR',
        receipt,
        notes: {
          shop_id: shop.id,
          shop_slug: shop.slug,
          mode
        }
      });

      const order = await orderFinalizer(ctx, {
        payment: {
          method: 'razorpay',
          provider: 'razorpay',
          mode,
          status: 'pending',
          razorpay_order_id: razorpayOrder.id,
          amount_paise: amountPaise
        },
        status: 'awaiting_payment',
        app,
        emitCreatedEvent: true
      });

      const preGeneratedTxId = `ptx_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
      const [tx] = await Promise.all([
        repo.recordTransaction({
          id: preGeneratedTxId,
          shop_id: shop.id,
          order_id: order.id,
          provider: 'razorpay',
          provider_order_id: razorpayOrder.id,
          amount_paise: amountPaise,
          amount_inr: authoritativeTotal,
          currency: 'INR',
          status: 'created',
          mode
        }),
        repo.writeAuditLog({
          shop_id: shop.id,
          actor_type: 'customer',
          actor_id: order.customer_id || 'guest',
          action: 'PAYMENT_CHECKOUT_ORDER_CREATED',
          mode,
          details: {
            order_id: order.id,
            transaction_id: preGeneratedTxId,
            provider_order_id: razorpayOrder.id,
            amount_paise: amountPaise
          }
        })
      ]);

      return {
        orderId: order.id,
        orderNumber: order.order_number,
        trackingToken: order.tracking_token,
        razorpayOrderId: razorpayOrder.id,
        amountPaise,
        amountInr: authoritativeTotal,
        currency: 'INR',
        keyId: fmt.keyId,
        mode,
        shopId: shop.id,
        shopName: shop.name,
        callbackUrl: `${String(baseUrl || '').replace(/\/+$/, '')}/payment-success`,
        order: customerOrder(order)
      };
    },

    async verifyCheckoutPayment({ orderId, shopId = null, razorpay_order_id, razorpay_payment_id, razorpay_signature, io = null, ipAddress = null } = {}) {
      if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
        const err = new Error('Missing Razorpay payment verification parameters.');
        err.statusCode = 400;
        throw err;
      }

      const tx = repo.findTransactionByProviderOrderId(razorpay_order_id);
      const resolvedOrderId = orderId || tx?.order_id;
      const order = (resolvedOrderId && store.getOrderById(resolvedOrderId))
        || (resolvedOrderId && await orderRepository.getById(resolvedOrderId));

      if (!order || !tx) {
        const err = new Error('Payment order record not found.');
        err.statusCode = 404;
        throw err;
      }

      if (tx.order_id !== order.id || (shopId && order.shop_id !== shopId)) {
        const err = new Error('Cross-tenant payment verification rejected.');
        err.statusCode = 403;
        throw err;
      }

      const creds = repo.getDecryptedCredentials(order.shop_id, tx.mode, 'razorpay');
      if (!creds?.keySecret || !creds?.keyId) {
        const err = new Error('Merchant payment secret unavailable.');
        err.statusCode = 409;
        throw err;
      }

      const sigOk = verifyRazorpayCheckoutSignature(
        { razorpay_order_id, razorpay_payment_id, razorpay_signature },
        creds.keySecret
      );

      // Authoritative amount & status check with Razorpay
      let gatewayPayment = null;
      try {
        gatewayPayment = await provider.fetchPayment({
          keyId: creds.keyId,
          keySecret: creds.keySecret,
          paymentId: razorpay_payment_id
        });
      } catch (fetchErr) {
        if (fetchErr.statusCode === 400 || fetchErr.statusCode === 404) {
          const err = new Error(`Razorpay could not verify payment: ${fetchErr.message}`);
          err.statusCode = 400;
          throw err;
        }
      }

      const gatewayVerified = Boolean(
        gatewayPayment
        && (!gatewayPayment.order_id || gatewayPayment.order_id === razorpay_order_id)
        && Number(gatewayPayment.amount) === Number(tx.amount_paise)
        && ['captured', 'authorized'].includes(String(gatewayPayment.status || '').toLowerCase())
      );

      if (!sigOk && !gatewayVerified) {
        await repo.writeAuditLog({
          shop_id: order.shop_id,
          actor_type: 'customer',
          action: 'PAYMENT_SIGNATURE_INVALID',
          mode: tx.mode,
          ip_address: ipAddress,
          details: { order_id: order.id, razorpay_order_id, razorpay_payment_id }
        });
        const err = new Error('Invalid Razorpay payment signature. Payment not confirmed.');
        err.statusCode = 400;
        throw err;
      }

      if (gatewayPayment) {
        if (gatewayPayment.order_id && gatewayPayment.order_id !== razorpay_order_id) {
          const err = new Error('Gateway payment order_id mismatch.');
          err.statusCode = 400;
          throw err;
        }
        if (gatewayPayment.currency && gatewayPayment.currency !== 'INR') {
          const err = new Error('Currency mismatch on gateway payment.');
          err.statusCode = 400;
          throw err;
        }
        if (Number.isInteger(gatewayPayment.amount) && gatewayPayment.amount !== tx.amount_paise) {
          const err = new Error('Paid amount mismatch.');
          err.statusCode = 400;
          throw err;
        }
        if (gatewayPayment.status === 'failed') {
          await repo.updateTransaction(tx.id, {
            provider_payment_id: razorpay_payment_id,
            status: 'failed',
            signature_verified: true,
            failure_reason: gatewayPayment.error_description || 'Payment failed at gateway'
          });
          order.payment = { ...(order.payment || {}), status: 'failed', razorpay_payment_id };
          await persistUpdatedOrderFields(order, { payment: order.payment });
          const err = new Error(gatewayPayment.error_description || 'Payment failed at Razorpay.');
          err.statusCode = 402;
          throw err;
        }
        if (gatewayPayment.status && !['captured', 'authorized'].includes(gatewayPayment.status)) {
          const err = new Error(`Payment is in '${gatewayPayment.status}' state and not yet captured.`);
          err.statusCode = 409;
          throw err;
        }
      }

      const now = new Date().toISOString();
      order.payment = {
        ...(order.payment || {}),
        method: 'razorpay',
        provider: 'razorpay',
        mode: tx.mode,
        status: 'paid',
        razorpay_order_id,
        razorpay_payment_id,
        payment_method_detail: gatewayPayment?.method || 'online',
        paid_at: order.payment?.paid_at || now
      };

      const [, dispatchRes] = await Promise.all([
        repo.updateTransaction(tx.id, {
          provider_payment_id: razorpay_payment_id,
          status: 'captured',
          signature_verified: true,
          payment_method_detail: gatewayPayment?.method || tx.payment_method_detail || 'razorpay',
          captured_at: tx.captured_at || now
        }),
        dispatchPaidPrintOrder(order, io)
      ]);

      await repo.writeAuditLog({
        shop_id: order.shop_id,
        actor_type: 'customer',
        actor_id: order.customer_id || 'guest',
        action: 'PAYMENT_VERIFIED_AND_CAPTURED',
        mode: tx.mode,
        ip_address: ipAddress,
        details: {
          order_id: order.id,
          transaction_id: tx.id,
          razorpay_order_id,
          razorpay_payment_id,
          dispatched_now: dispatchRes.dispatched
        }
      });

      return {
        verified: true,
        orderId: order.id,
        orderNumber: order.order_number,
        trackingToken: order.tracking_token,
        paymentStatus: 'paid',
        dispatchedNow: dispatchRes.dispatched,
        order: customerOrder(order)
      };
    },

    async processRazorpayWebhook({ shopIdHint = null, rawBody, signature, eventIdHeader = '', io = null, ipAddress = null } = {}) {
      if (!rawBody) {
        const err = new Error('Missing raw webhook body.');
        err.statusCode = 400;
        throw err;
      }

      let payload;
      try {
        payload = JSON.parse(Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody));
      } catch {
        const err = new Error('Malformed Razorpay webhook JSON payload.');
        err.statusCode = 400;
        throw err;
      }

      const eventType = String(payload?.event || '').trim();
      const paymentEntity = payload?.payload?.payment?.entity || null;
      const orderEntity = payload?.payload?.order?.entity || null;
      const refundEntity = payload?.payload?.refund?.entity || null;

      const providerOrderId = paymentEntity?.order_id || orderEntity?.id || null;
      const providerPaymentId = paymentEntity?.id || refundEntity?.payment_id || null;

      let tx = providerOrderId ? repo.findTransactionByProviderOrderId(providerOrderId) : null;
      if (!tx && providerPaymentId) {
        tx = repo.findTransactionByProviderPaymentId(providerPaymentId);
      }

      const resolvedShopId = shopIdHint || tx?.shop_id || paymentEntity?.notes?.shop_id || orderEntity?.notes?.shop_id || null;
      if (!resolvedShopId) {
        const err = new Error('Webhook could not be matched to a PrintNest shop.');
        err.statusCode = 404;
        throw err;
      }
      if (tx && tx.shop_id !== resolvedShopId) {
        const err = new Error('Webhook shop mismatch rejected.');
        err.statusCode = 403;
        throw err;
      }

      const cfg = repo.getConfigSync(resolvedShopId);
      if (!cfg) {
        const err = new Error('Shop payment configuration not found.');
        err.statusCode = 404;
        throw err;
      }

      const mode = tx?.mode || (cfg.active_mode === 'live' ? 'live' : 'test');
      const creds = repo.getDecryptedCredentials(resolvedShopId, mode, 'razorpay');
      if (!creds?.webhookSecret) {
        const err = new Error('Webhook secret not configured for this shop.');
        err.statusCode = 400;
        throw err;
      }

      const validSig = verifyRazorpayWebhookSignature(rawBody, signature, creds.webhookSecret);
      if (!validSig) {
        await repo.writeAuditLog({
          shop_id: resolvedShopId,
          actor_type: 'webhook',
          action: 'WEBHOOK_SIGNATURE_INVALID',
          mode,
          ip_address: ipAddress,
          details: { event_type: eventType, provider_order_id: providerOrderId, provider_payment_id: providerPaymentId }
        });
        const err = new Error('Invalid Razorpay webhook signature.');
        err.statusCode = 400;
        throw err;
      }

      const eventId = String(eventIdHeader || '').trim()
        || `${eventType}:${providerPaymentId || providerOrderId || refundEntity?.id || ''}:${crypto.createHash('sha256').update(Buffer.isBuffer(rawBody) ? rawBody : String(rawBody)).digest('hex').slice(0, 16)}`;

      const dedup = await repo.recordWebhookEvent({
        shop_id: resolvedShopId,
        provider: 'razorpay',
        event_id: eventId,
        event_type: eventType,
        provider_order_id: providerOrderId,
        provider_payment_id: providerPaymentId,
        mode,
        signature_valid: true,
        processed: true,
        processing_result: 'accepted',
        payload
      });

      if (dedup.duplicate) {
        return { duplicate: true, eventId, shopId: resolvedShopId };
      }

      await repo.markWebhookVerified(resolvedShopId, mode);

      const order = tx ? (store.getOrderById(tx.order_id) || await orderRepository.getById(tx.order_id)) : null;
      let dispatchedNow = false;

      if (eventType === 'payment.captured' || eventType === 'order.paid') {
        if (tx && paymentEntity) {
          if (paymentEntity.currency && paymentEntity.currency !== 'INR') {
            throw Object.assign(new Error('Webhook payment currency mismatch.'), { statusCode: 400 });
          }
          if (Number.isInteger(paymentEntity.amount) && paymentEntity.amount !== tx.amount_paise) {
            throw Object.assign(new Error('Webhook payment amount mismatch.'), { statusCode: 400 });
          }
        }
        const now = new Date().toISOString();
        if (tx) {
          await repo.updateTransaction(tx.id, {
            provider_payment_id: providerPaymentId || tx.provider_payment_id,
            status: tx.status === 'refunded' ? 'refunded' : 'captured',
            webhook_verified: true,
            payment_method_detail: paymentEntity?.method || tx.payment_method_detail || 'razorpay',
            captured_at: tx.captured_at || now
          });
        }
        if (order) {
          order.payment = {
            ...(order.payment || {}),
            method: 'razorpay',
            provider: 'razorpay',
            mode,
            status: 'paid',
            razorpay_order_id: providerOrderId || order.payment?.razorpay_order_id,
            razorpay_payment_id: providerPaymentId || order.payment?.razorpay_payment_id,
            webhook_verified: true,
            paid_at: order.payment?.paid_at || now
          };
          const dispatchRes = await dispatchPaidPrintOrder(order, io);
          dispatchedNow = dispatchRes.dispatched;
        }
      } else if (eventType === 'payment.failed') {
        if (tx) {
          await repo.updateTransaction(tx.id, {
            provider_payment_id: providerPaymentId || tx.provider_payment_id,
            status: tx.status === 'captured' ? 'captured' : 'failed',
            webhook_verified: true,
            failure_reason: paymentEntity?.error_description || paymentEntity?.error_reason || 'Payment failed'
          });
        }
        if (order && order.payment?.status !== 'paid') {
          order.payment = {
            ...(order.payment || {}),
            status: 'failed',
            razorpay_payment_id: providerPaymentId || order.payment?.razorpay_payment_id
          };
          await persistUpdatedOrderFields(order, { payment: order.payment });
        }
      } else if (eventType === 'refund.processed' || eventType === 'refund.created') {
        if (tx && refundEntity) {
          const already = repo.getShopRefunds(resolvedShopId).find(r => r.provider_refund_id === refundEntity.id);
          if (!already) {
            const refAmountPaise = Number(refundEntity.amount || tx.amount_paise);
            await repo.recordRefund({
              shop_id: resolvedShopId,
              transaction_id: tx.id,
              order_id: tx.order_id,
              provider_refund_id: refundEntity.id,
              provider_payment_id: providerPaymentId || tx.provider_payment_id,
              amount_paise: refAmountPaise,
              status: eventType === 'refund.processed' ? 'processed' : 'pending',
              mode,
              reason: refundEntity.notes?.reason || 'Razorpay webhook refund'
            });
            const totalRefPaise = Number(tx.refunded_amount_paise || 0) + refAmountPaise;
            await repo.updateTransaction(tx.id, {
              refunded_amount_paise: totalRefPaise,
              status: totalRefPaise >= tx.amount_paise ? 'refunded' : 'partially_refunded',
              webhook_verified: true
            });
          }
        }
      }

      await repo.writeAuditLog({
        shop_id: resolvedShopId,
        actor_type: 'webhook',
        action: `WEBHOOK_${eventType.toUpperCase()}`,
        mode,
        ip_address: ipAddress,
        details: { event_id: eventId, provider_order_id: providerOrderId, provider_payment_id: providerPaymentId, dispatched_now: dispatchedNow }
      });

      return { duplicate: false, eventId, eventType, shopId: resolvedShopId, dispatchedNow };
    },

    async issueRefund({ shopId, transactionId, amountPaise = null, reason = 'Merchant refund', actorId = 'shop-admin', ipAddress = null } = {}) {
      const tx = repo.findTransactionById(transactionId);
      if (!tx) {
        const err = new Error('Transaction not found.');
        err.statusCode = 404;
        throw err;
      }
      if (tx.shop_id !== shopId) {
        const err = new Error('Access denied: transaction belongs to another shop.');
        err.statusCode = 403;
        throw err;
      }
      if (!['captured', 'partially_refunded'].includes(tx.status)) {
        const err = new Error(`Only captured transactions can be refunded (current status: ${tx.status}).`);
        err.statusCode = 400;
        throw err;
      }
      if (!tx.provider_payment_id) {
        const err = new Error('Gateway payment ID is missing for this transaction.');
        err.statusCode = 400;
        throw err;
      }

      const alreadyRefunded = Number(tx.refunded_amount_paise || 0);
      const remainingPaise = tx.amount_paise - alreadyRefunded;
      const refundPaise = amountPaise ? Math.round(Number(amountPaise)) : remainingPaise;
      if (!Number.isInteger(refundPaise) || refundPaise <= 0 || refundPaise > remainingPaise) {
        const err = new Error(`Invalid refund amount. Maximum refundable is ₹${(remainingPaise / 100).toFixed(2)}.`);
        err.statusCode = 400;
        throw err;
      }

      const creds = repo.getDecryptedCredentials(shopId, tx.mode, 'razorpay');
      if (!creds?.keyId || !creds?.keySecret) {
        const err = new Error('Gateway credentials for this mode are no longer configured.');
        err.statusCode = 409;
        throw err;
      }

      const gwRefund = await provider.createRefund({
        keyId: creds.keyId,
        keySecret: creds.keySecret,
        paymentId: tx.provider_payment_id,
        amountPaise: refundPaise,
        notes: { reason: String(reason || '').slice(0, 120), shop_id: shopId, order_id: tx.order_id }
      });

      const refundRecord = await repo.recordRefund({
        shop_id: shopId,
        transaction_id: tx.id,
        order_id: tx.order_id,
        provider_refund_id: gwRefund.id,
        provider_payment_id: tx.provider_payment_id,
        amount_paise: refundPaise,
        status: gwRefund.status || 'processed',
        mode: tx.mode,
        reason
      });

      const nextRefunded = alreadyRefunded + refundPaise;
      const updatedTx = await repo.updateTransaction(tx.id, {
        refunded_amount_paise: nextRefunded,
        status: nextRefunded >= tx.amount_paise ? 'refunded' : 'partially_refunded'
      });

      const order = store.getOrderById(tx.order_id);
      if (order) {
        order.payment = {
          ...(order.payment || {}),
          refund_status: nextRefunded >= tx.amount_paise ? 'refunded' : 'partially_refunded',
          refunded_amount_inr: Number((nextRefunded / 100).toFixed(2))
        };
        await persistUpdatedOrderFields(order, { payment: order.payment });
      }

      await repo.writeAuditLog({
        shop_id: shopId,
        actor_type: 'shop_admin',
        actor_id: actorId,
        action: 'PAYMENT_REFUND_ISSUED',
        mode: tx.mode,
        ip_address: ipAddress,
        details: {
          transaction_id: tx.id,
          refund_id: refundRecord.id,
          provider_refund_id: gwRefund.id,
          amount_paise: refundPaise,
          reason
        }
      });

      return { refund: refundRecord, transaction: updatedTx };
    }
  };
}
