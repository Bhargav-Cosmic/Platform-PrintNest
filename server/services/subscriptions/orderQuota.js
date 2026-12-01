import { subscriptionService } from './index.js';

function quotaError(result) {
  const inactive = result.reason === 'subscription_inactive';
  const error = new Error(inactive
    ? 'This shop subscription is not active. Renew the plan to accept new orders.'
    : 'This order exceeds the shop subscription quota.');
  error.code = inactive ? 'SUBSCRIPTION_INACTIVE' : 'SUBSCRIPTION_QUOTA_EXCEEDED';
  error.statusCode = inactive ? 403 : 409;
  return error;
}

export async function ensureSubscription(shop, service = subscriptionService) {
  let subscription = await service.getSubscription(shop.id);
  if (subscription) return subscription;

  const planName = await service.getPlan(shop.subscription_plan) ? shop.subscription_plan : 'Starter';
  const legacyStatus = String(shop.subscription_status || '').toLowerCase();
  const now = new Date();
  try {
    if (legacyStatus === 'trial' || legacyStatus === 'trialing') {
      const trialStartedAt = shop.trial_started_at || shop.created_at || now.toISOString();
      if (shop.trial_ends_at) {
        await service.provisionSubscription({
          shopId: shop.id,
          planName,
          status: 'TRIALING',
          trialStartedAt,
          trialEndsAt: shop.trial_ends_at
        });
      } else {
        await service.startTrial({ shopId: shop.id, planName, trialStartedAt });
      }
    } else if (legacyStatus === 'active') {
      const plan = await service.getPlan(planName);
      const periodStartedAt = shop.current_period_started_at
        || shop.subscription_started_at
        || now.toISOString();
      const configuredEnd = shop.current_period_ends_at
        || shop.subscription_ends_at
        || shop.subscription_expires_at;
      const periodEndsAt = configuredEnd || new Date(
        now.getTime() + (plan?.durationDays || 30) * 24 * 60 * 60 * 1000
      ).toISOString();
      await service.provisionSubscription({
        shopId: shop.id,
        planName,
        status: 'ACTIVE',
        periodStartedAt,
        periodEndsAt
      });
    } else {
      const status = ['SUSPENDED', 'CANCELLED', 'PAYMENT_PENDING'].includes(legacyStatus.toUpperCase())
        ? legacyStatus.toUpperCase()
        : 'EXPIRED';
      await service.provisionSubscription({ shopId: shop.id, planName, status });
    }
  } catch (error) {
    if (error.code !== 'SUBSCRIPTION_EXISTS') throw error;
  }
  subscription = await service.getSubscription(shop.id);
  return subscription;
}

function countPrintedPages(quote, files) {
  if (Array.isArray(quote?.items) && quote.items.length > 0) {
    return quote.items.reduce((total, item) => {
      const selectedPages = Number(item.selectedPagesCount ?? item.count);
      const requestedCopies = Number(item.copies ?? 1);
      if (!Number.isSafeInteger(selectedPages) || selectedPages < 0
          || !Number.isSafeInteger(requestedCopies) || requestedCopies < 1) {
        throw new TypeError('Quote page count must be non-negative and copy count must be a positive integer.');
      }
      return total + selectedPages * requestedCopies;
    }, 0);
  }
  return (files || []).reduce((total, file) => {
    const requestedPages = Number(file.pages ?? file.page_count ?? 1);
    const requestedCopies = Number(file.settings?.copies ?? 1);
    if (!Number.isSafeInteger(requestedPages) || requestedPages < 1
        || !Number.isSafeInteger(requestedCopies) || requestedCopies < 1) {
      throw new TypeError('File page count and copy count must be positive integers.');
    }
    return total + requestedPages * requestedCopies;
  }, 0);
}

async function releaseReservations(reservations, shopId, service, originalError) {
  for (const reservationId of reservations) {
    try {
      await service.releaseQuotaReservation({ shopId, reservationId });
    } catch (error) {
      console.error('[Subscriptions] Failed to release quota reservation after order rejection:', {
        shopId,
        reservationId,
        error: error.message
      });
      if (!originalError) throw error;
    }
  }
}

export async function reserveOrderQuota({
  shop,
  orderId,
  quote,
  files = [],
  hasFiles = false,
  service = subscriptionService
} = {}) {
  if (!shop?.id || !orderId) throw new TypeError('shop and orderId are required to reserve order quota');
  await ensureSubscription(shop, service);
  const pages = hasFiles ? countPrintedPages(quote, files) : 0;
  const reservations = [];
  const orderReservationId = `${orderId}:orders`;
  const orderReservation = await service.reserveQuota({
    shopId: shop.id,
    quotaType: 'orders',
    quantity: 1,
    idempotencyKey: orderReservationId,
    reservationId: orderReservationId
  });
  if (!orderReservation.allowed) throw quotaError(orderReservation);
  reservations.push(orderReservationId);

  if (pages > 0) {
    const pageReservationId = `${orderId}:pages`;
    const pageReservation = await service.reserveQuota({
      shopId: shop.id,
      quotaType: 'print_pages',
      quantity: pages,
      idempotencyKey: pageReservationId,
      reservationId: pageReservationId
    });
    if (!pageReservation.allowed) {
      const error = quotaError(pageReservation);
      await releaseReservations(reservations, shop.id, service, error);
      throw error;
    }
    reservations.push(pageReservationId);
  }

  return reservations;
}

export async function releaseOrderQuota({ shopId, reservationIds = [], service = subscriptionService } = {}) {
  await releaseReservations(reservationIds, shopId, service);
}

export async function commitOrderQuota({ shopId, reservationIds = [], service = subscriptionService } = {}) {
  for (const reservationId of reservationIds.filter(id =>
    typeof id === 'string' && !id.endsWith(':pages')
  )) {
    const result = await service.commitQuotaReservation({ shopId, reservationId });
    if (!result.committed) {
      throw new Error(`Quota reservation ${reservationId} was not available to commit.`);
    }
  }
}

export async function settlePrintPageQuota({
  order,
  outcome,
  service = subscriptionService
} = {}) {
  if (!order?.id || !order?.shop_id) {
    throw new TypeError('order with id and shop_id is required to settle print-page quota');
  }
  if (!['printed', 'failed', 'cancelled'].includes(outcome)) {
    throw new RangeError('outcome must be printed, failed, or cancelled');
  }

  const reservationId = `${order.id}:pages`;
  const reservationLists = [
    order.subscription_quota_reservations,
    order.summary?.subscription_quota_reservations
  ];
  if (!reservationLists.some(ids => Array.isArray(ids) && ids.includes(reservationId))) {
    return { settled: false, reason: 'page_reservation_not_found' };
  }

  if (outcome === 'printed') {
    const result = await service.commitQuotaReservation({
      shopId: order.shop_id,
      reservationId
    });
    return { settled: result.committed === true, action: 'committed' };
  }

  const result = await service.releaseQuotaReservation({
    shopId: order.shop_id,
    reservationId
  });
  return { settled: result.released === true, action: 'released' };
}
