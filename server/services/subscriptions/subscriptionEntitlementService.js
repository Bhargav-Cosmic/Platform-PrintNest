import { subscriptionRepository, subscriptionService } from './index.js';

export const FEATURE_CATALOG = Object.freeze([
  { featureKey: 'order_management', displayName: 'Customer Order Management', description: 'Receive, queue, and track customer print orders.', defaultEnabled: true, usageLimitKey: 'max_orders' },
  { featureKey: 'online_payments', displayName: 'Online Payments', description: 'Accept Razorpay online payments from customers.', defaultEnabled: true, usageLimitKey: null },
  { featureKey: 'cash_at_counter', displayName: 'Cash at Counter', description: 'Accept pay-at-counter orders and collect cash in Admin.', defaultEnabled: true, usageLimitKey: null },
  { featureKey: 'print_agent', displayName: 'Print Agent Access', description: 'Connect Windows Print Agent for automated printing.', defaultEnabled: true, usageLimitKey: 'max_agents' },
  { featureKey: 'multiple_printers', displayName: 'Multiple Printers', description: 'Activate multiple printers and Xerox machines simultaneously.', defaultEnabled: false, usageLimitKey: 'max_printers' },
  { featureKey: 'printer_management', displayName: 'Printer Management', description: 'Configure printer roles, trays, and test prints.', defaultEnabled: true, usageLimitKey: null },
  { featureKey: 'auto_printing', displayName: 'Automatic Printing', description: 'Dispatch paid orders automatically to connected agents.', defaultEnabled: true, usageLimitKey: null },
  { featureKey: 'whatsapp_integration', displayName: 'WhatsApp Integration', description: 'Configure shop WhatsApp support & order updates.', defaultEnabled: false, usageLimitKey: null },
  { featureKey: 'shop_products', displayName: 'Shop Products & Stationery', description: 'Sell stationery and binding products alongside prints.', defaultEnabled: false, usageLimitKey: null },
  { featureKey: 'sales_analytics', displayName: 'Sales Analytics', description: 'View revenue, order volume, and conversion metrics.', defaultEnabled: false, usageLimitKey: null },
  { featureKey: 'advanced_reports', displayName: 'Advanced Reports', description: 'Daily closing reconciliation and exportable reports.', defaultEnabled: false, usageLimitKey: null },
  { featureKey: 'order_history', displayName: 'Order History', description: 'Full searchable archive of past shop orders.', defaultEnabled: true, usageLimitKey: null },
  { featureKey: 'custom_branding', displayName: 'Custom Branding', description: 'Custom shop logo, tagline, and QR counter flyer.', defaultEnabled: false, usageLimitKey: null },
  { featureKey: 'storage_limits', displayName: 'Storage Allowance', description: 'Document storage quota for active print files.', defaultEnabled: true, usageLimitKey: 'storage_allowance_bytes' },
  { featureKey: 'team_members', displayName: 'Team Members', description: 'Additional staff accounts for shop operations.', defaultEnabled: false, usageLimitKey: 'max_staff_accounts' },
  { featureKey: 'advanced_print_settings', displayName: 'Advanced Print Settings', description: 'N-up layouts, duplex, custom page ranges, and tray routing.', defaultEnabled: true, usageLimitKey: null }
]);

const DEFAULT_PLAN_FEATURES = Object.freeze({
  Free: {
    order_management: true,
    online_payments: false,
    cash_at_counter: true,
    print_agent: false,
    multiple_printers: false,
    printer_management: true,
    auto_printing: false,
    whatsapp_integration: false,
    shop_products: false,
    sales_analytics: false,
    advanced_reports: false,
    order_history: true,
    custom_branding: false,
    storage_limits: true,
    team_members: false,
    advanced_print_settings: true
  },
  Starter: {
    order_management: true,
    online_payments: true,
    cash_at_counter: true,
    print_agent: true,
    multiple_printers: false,
    printer_management: true,
    auto_printing: true,
    whatsapp_integration: false,
    shop_products: true,
    sales_analytics: true,
    advanced_reports: false,
    order_history: true,
    custom_branding: false,
    storage_limits: true,
    team_members: false,
    advanced_print_settings: true
  },
  Growth: {
    order_management: true,
    online_payments: true,
    cash_at_counter: true,
    print_agent: true,
    multiple_printers: true,
    printer_management: true,
    auto_printing: true,
    whatsapp_integration: true,
    shop_products: true,
    sales_analytics: true,
    advanced_reports: true,
    order_history: true,
    custom_branding: true,
    storage_limits: true,
    team_members: false,
    advanced_print_settings: true
  },
  Professional: {
    order_management: true,
    online_payments: true,
    cash_at_counter: true,
    print_agent: true,
    multiple_printers: true,
    printer_management: true,
    auto_printing: true,
    whatsapp_integration: true,
    shop_products: true,
    sales_analytics: true,
    advanced_reports: true,
    order_history: true,
    custom_branding: true,
    storage_limits: true,
    team_members: true,
    advanced_print_settings: true
  },
  Business: {
    order_management: true,
    online_payments: true,
    cash_at_counter: true,
    print_agent: true,
    multiple_printers: true,
    printer_management: true,
    auto_printing: true,
    whatsapp_integration: true,
    shop_products: true,
    sales_analytics: true,
    advanced_reports: true,
    order_history: true,
    custom_branding: true,
    storage_limits: true,
    team_members: true,
    advanced_print_settings: true
  }
});

const entitlementCache = new Map();

export function resolvePlanFeatureMap(plan) {
  const defaults = DEFAULT_PLAN_FEATURES[plan?.name] || DEFAULT_PLAN_FEATURES.Starter;
  const configured = plan?.featureEntitlements || plan?.capabilities || {};
  const features = {};
  for (const item of FEATURE_CATALOG) {
    const key = item.featureKey;
    const explicit = configured[key];
    features[key] = typeof explicit === 'boolean' ? explicit : Boolean(defaults[key] ?? item.defaultEnabled);
  }
  return features;
}

export function comparePlanChanges(currentPlan, targetPlan) {
  const currentMap = resolvePlanFeatureMap(currentPlan);
  const targetMap = resolvePlanFeatureMap(targetPlan);
  const unlockedFeatures = [];
  const restrictedFeatures = [];
  for (const item of FEATURE_CATALOG) {
    const key = item.featureKey;
    if (!currentMap[key] && targetMap[key]) unlockedFeatures.push(item);
    if (currentMap[key] && !targetMap[key]) restrictedFeatures.push(item);
  }
  return { unlockedFeatures, restrictedFeatures };
}

export function createSubscriptionEntitlementService({
  service = subscriptionService,
  repository = subscriptionRepository
} = {}) {
  async function getShopSubscription(shopId) {
    if (!shopId) throw new TypeError('shopId is required');
    return service.getSubscription(shopId);
  }

  async function getShopEntitlements(shopId) {
    if (!shopId) throw new TypeError('shopId is required');
    const subscription = await getShopSubscription(shopId);
    const planName = subscription?.planName || 'Free';
    const plan = (await service.getPlan(planName)) || (await service.getPlan('Starter'));
    const status = String(subscription?.status || 'EXPIRED').toUpperCase();
    const isEligible = status === 'TRIALING' || status === 'ACTIVE';

    // When expired/suspended/cancelled, fall back to Free-tier read-only safety
    // without deleting any existing shop data, orders, or customer records.
    const effectivePlan = isEligible
      ? plan
      : { name: 'Free', maxOrders: 0, maxPrinters: 0, maxAgents: 0, maxPrintPages: 0, featureEntitlements: DEFAULT_PLAN_FEATURES.Free };

    const featureMap = resolvePlanFeatureMap(effectivePlan);
    const scopeKey = subscription?.periodStartedAt
      ? `period:${subscription.periodStartedAt}`
      : (subscription?.trialStartedAt ? `trial:${subscription.trialStartedAt}` : 'current');

    const readUsage = async (quotaType) => {
      try {
        if (typeof repository?.getUsage === 'function') {
          return Number(await repository.getUsage({ shopId, quotaType, scopeKey })) || 0;
        }
        return 0;
      } catch {
        return 0;
      }
    };

    const [ordersUsed, pagesUsed] = await Promise.all([
      readUsage('orders'),
      readUsage('print_pages')
    ]);

    const limits = {
      max_orders: effectivePlan?.maxOrders ?? null,
      max_print_pages: effectivePlan?.maxPrintPages ?? null,
      max_printers: effectivePlan?.maxPrinters ?? null,
      max_agents: effectivePlan?.maxAgents ?? (isEligible ? 2 : 0),
      max_staff_accounts: effectivePlan?.maxStaffAccounts ?? null,
      storage_allowance_bytes: effectivePlan?.storageAllowanceBytes ?? null
    };

    const usage = {
      orders: buildUsageMetric(ordersUsed, limits.max_orders),
      print_pages: buildUsageMetric(pagesUsed, limits.max_print_pages)
    };

    const payload = {
      shopId,
      planName: plan?.name || planName,
      status,
      eligible: isEligible,
      billingCycle: subscription?.billingCycle || 'monthly',
      features: FEATURE_CATALOG.map((item) => ({
        ...item,
        enabled: Boolean(featureMap[item.featureKey]),
        limit: item.usageLimitKey ? (limits[item.usageLimitKey] ?? null) : null
      })),
      featureMap,
      limits,
      usage
    };
    entitlementCache.set(shopId, payload);
    return payload;
  }

  async function hasFeature(shopId, featureKey) {
    const entitlements = await getShopEntitlements(shopId);
    return Boolean(entitlements.featureMap[featureKey]);
  }

  async function enforceFeatureAccess(shopId, featureKey) {
    const entitlements = await getShopEntitlements(shopId);
    if (!entitlements.eligible) {
      const error = new Error('Your shop subscription is inactive or expired. Please renew or upgrade your plan.');
      error.code = 'SUBSCRIPTION_INACTIVE';
      error.statusCode = 403;
      throw error;
    }
    if (!entitlements.featureMap[featureKey]) {
      const featureMeta = FEATURE_CATALOG.find(f => f.featureKey === featureKey);
      const label = featureMeta?.displayName || featureKey;
      const error = new Error(`"${label}" is not included in your current ${entitlements.planName} plan. Upgrade to unlock it.`);
      error.code = 'FEATURE_NOT_IN_PLAN';
      error.featureKey = featureKey;
      error.statusCode = 403;
      throw error;
    }
    return entitlements;
  }

  async function checkUsageLimit(shopId, limitKey, requestedDelta = 0) {
    const entitlements = await getShopEntitlements(shopId);
    const normalized = limitKey === 'max_orders' ? 'orders' : (limitKey === 'max_print_pages' ? 'print_pages' : limitKey);
    const metric = entitlements.usage[normalized];
    if (!metric) {
      const limit = entitlements.limits[limitKey] ?? null;
      return { allowed: limit == null || requestedDelta <= limit, used: 0, limit, percentUsed: 0, warning80: false, reached100: false };
    }
    const allowed = metric.limit == null || (metric.used + requestedDelta) <= metric.limit;
    return { ...metric, allowed };
  }

  async function refreshShopEntitlements(shopId) {
    entitlementCache.delete(shopId);
    return getShopEntitlements(shopId);
  }

  async function reserveUsage(shopId, { quotaType = 'orders', quantity = 1, idempotencyKey }) {
    return service.reserveUsage({ shopId, quotaType, quantity, idempotencyKey });
  }

  async function releaseUsage(shopId, { quotaType = 'orders', idempotencyKey }) {
    return service.releaseUsage({ shopId, quotaType, idempotencyKey });
  }

  return {
    getShopSubscription,
    getShopEntitlements,
    hasFeature,
    checkUsageLimit,
    enforceFeatureAccess,
    refreshShopEntitlements,
    reserveUsage,
    releaseUsage,
    comparePlanChanges
  };
}

function buildUsageMetric(used, limit) {
  if (limit == null) {
    return { used, limit: null, percentUsed: 0, warning80: false, reached100: false };
  }
  if (limit <= 0) {
    return { used, limit: 0, percentUsed: 100, warning80: true, reached100: true };
  }
  const percentUsed = Math.min(100, Math.round((used / limit) * 100));
  return {
    used,
    limit,
    percentUsed,
    warning80: percentUsed >= 80,
    reached100: used >= limit
  };
}

export const subscriptionEntitlementService = createSubscriptionEntitlementService();
