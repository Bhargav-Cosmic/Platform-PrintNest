import { randomUUID } from 'node:crypto';

export const SUBSCRIPTION_STATUSES = Object.freeze([
  'TRIALING',
  'ACTIVE',
  'PAYMENT_PENDING',
  'EXPIRED',
  'SUSPENDED',
  'CANCELLED'
]);

const TRIAL_DURATION_MS = 72 * 60 * 60 * 1000;
const ACTIVE_STATUSES = new Set(['TRIALING', 'ACTIVE']);

// These are the agent events currently used by the server's Socket.IO contract.
// All existing plans retain the same agent access; plan differences remain the
// established printer/order quotas and monthly pricing.
const SHARED_AGENT_METHODS = Object.freeze([
  'agent:register',
  'agent:heartbeat',
  'agent:logs',
  'agent:diagnostics_report',
  'agent:update_status',
  'agent:job_update',
  'agent:query_printers',
  'agent:set_printers',
  'agent:set_default_printer',
  'agent:run_diagnostics',
  'agent:restart',
  'agent:check_updates',
  'agent:apply_update'
]);

const PLAN_CATALOG = Object.freeze([
  {
    name: 'Starter',
    description: '1 printer + 1 Xerox machine, WhatsApp allowance, unlimited prints, and essential cloud printing tools.',
    priceMonthly: 99,
    priceYearly: 990,
    planType: 'monthly',
    visibility: 'public',
    maxPrinters: 1,
    maxXerox: 1,
    maxAgents: 2,
    maxOrders: 999999,
    maxPrintPages: null,
    commissionRate: 0.1
  },
  {
    name: 'Growth',
    description: '2 printers + 2 Xerox machines, unlimited prints, and all Starter features.',
    priceMonthly: 299,
    priceYearly: 2990,
    planType: 'monthly',
    visibility: 'public',
    maxPrinters: 2,
    maxXerox: 2,
    maxAgents: 5,
    maxOrders: 999999,
    maxPrintPages: null,
    commissionRate: 0.05,
    popular: true
  },
  {
    name: 'Professional',
    description: 'Unlimited printers & Xerox machines, unlimited jobs, and all features unlocked.',
    priceMonthly: 499,
    priceYearly: 4990,
    planType: 'monthly',
    visibility: 'public',
    maxPrinters: 999,
    maxXerox: 999,
    maxAgents: 10,
    maxOrders: 999999,
    maxPrintPages: null,
    commissionRate: 0
  }
].map(plan => Object.freeze({
  ...plan,
  currency: 'INR',
  period: 'monthly',
  durationDays: 30,
  trialDays: 3,
  maxStaffAccounts: null,
  storageAllowanceBytes: null,
  isActive: true,
  capabilities: Object.freeze({
    orderProcessing: true,
    printerManagement: true,
    agentAccess: true
  }),
  commissionRate: plan.commissionRate ?? 0,
  allowedAgentTypes: Object.freeze(['A', 'B']),
  allowedAgentMethods: SHARED_AGENT_METHODS
})));

const PLAN_BY_NAME = new Map(PLAN_CATALOG.map(plan => [plan.name, plan]));
const VALID_STATUSES = new Set(SUBSCRIPTION_STATUSES);
const VALID_QUOTA_TYPES = new Set(['orders', 'print_pages', 'printers']);

function copyPlan(plan) {
  return {
    ...plan,
    capabilities: { ...(plan.capabilities || {}) },
    allowedAgentTypes: [...(plan.allowedAgentTypes || ['A', 'B'])],
    allowedAgentMethods: [...(plan.allowedAgentMethods || SHARED_AGENT_METHODS)]
  };
}

export function getDefaultPlanCatalog() {
  return PLAN_CATALOG.map(copyPlan);
}

function readClock(clock) {
  const value = clock();
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (!Number.isFinite(date.getTime())) {
    throw new TypeError('clock must return a valid date');
  }
  return date;
}

function effectiveStatus(subscription, now) {
  if (subscription.status === 'TRIALING' && subscription.trialEndsAt) {
    const trialEndsAt = new Date(subscription.trialEndsAt);
    if (Number.isFinite(trialEndsAt.getTime()) && now.getTime() >= trialEndsAt.getTime()) {
      return 'EXPIRED';
    }
  }
  if (subscription.status === 'ACTIVE' && subscription.periodEndsAt) {
    const periodEndsAt = new Date(subscription.periodEndsAt);
    if (Number.isFinite(periodEndsAt.getTime()) && now.getTime() >= periodEndsAt.getTime()) {
      return 'EXPIRED';
    }
  }
  return subscription.status;
}

function requiredText(value, label) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new TypeError(`${label} is required`);
  }
  return value.trim();
}

function validatePlan(plan) {
  const name = requiredText(plan.name, 'plan name');
  if (typeof plan.priceMonthly !== 'number' || !Number.isFinite(plan.priceMonthly) || plan.priceMonthly <= 0) {
    throw new RangeError('priceMonthly must be a positive number');
  }
  for (const field of ['maxOrders', 'maxPrinters', 'maxPrintPages', 'maxStaffAccounts', 'storageAllowanceBytes']) {
    const value = plan[field];
    if (value !== null && value !== undefined && (!Number.isSafeInteger(value) || value < 0)) {
      throw new RangeError(`${field} must be a non-negative integer or null`);
    }
  }
  if (!Number.isSafeInteger(plan.durationDays) || plan.durationDays <= 0) {
    throw new RangeError('durationDays must be a positive integer');
  }
  if (!Number.isSafeInteger(plan.trialDays) || plan.trialDays < 0) {
    throw new RangeError('trialDays must be a non-negative integer');
  }
  if (!Array.isArray(plan.allowedAgentTypes)
      || plan.allowedAgentTypes.some(type => !['A', 'B'].includes(String(type).toUpperCase()))) {
    throw new RangeError('allowedAgentTypes must contain only A and/or B');
  }
  if (!plan.capabilities || typeof plan.capabilities !== 'object' || Array.isArray(plan.capabilities)) {
    throw new TypeError('capabilities must be an object');
  }
  return { ...plan, name };
}

function quotaScopeKey(quotaType, now) {
  if (quotaType === 'printers') return 'current';
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
}

/**
 * Construct the subscription domain service.
 *
 * Persistence contract for `repository`:
 * - getSubscription(shopId) returns a subscription object or null.
 * - createSubscription(record) atomically creates only if shopId has no row;
 *   duplicate creation must reject with code SUBSCRIPTION_EXISTS.
 * - updateSubscriptionStatus({shopId, status, updatedAt}) atomically updates
 *   status and returns the updated record, or null when absent.
 * - reserveQuota(input) must be one atomic transaction: lock/serialize by
 *   shopId + quotaType + scopeKey, check usage and insert the reservation in
 *   the same transaction, and enforce a unique idempotency key scoped to that
 *   tuple. Check for an idempotency replay before considering `eligible`:
 *   replaying a key with identical quantity returns the original outstanding
 *   or committed reservation even if the subscription later becomes inactive;
 *   changed parameters return idempotency_conflict and a released key returns
 *   reservation_released. For a new key, reject when eligible is false and
 *   count committed usage plus outstanding reservations before admission.
 *   `limit` and `eligible` are supplied by this service and authoritative.
 *   A null limit means the plan has no configured cap, but usage should still
 *   be recorded for audit and future plan changes.
 * - commitQuotaReservation({shopId, reservationId, now}) atomically finalizes
 *   an outstanding reservation as committed usage; a repeated commit is
 *   idempotent and committed usage remains counted for the quota scope.
 * - releaseQuotaReservation({shopId, reservationId, now}) atomically releases
 *   a matching outstanding reservation (not committed usage) and is safe to
 *   repeat.
 *
 * The repository is injected so domain behavior can be tested independently of
 * storage; production wiring uses subscriptionRepository.js.
 */
export function createSubscriptionService({
  repository,
  plansRepository = repository,
  clock = () => new Date()
} = {}) {
  const requiredMethods = [
    'getSubscription',
    'createSubscription',
    'updateSubscriptionStatus',
    'reserveQuota',
    'commitQuotaReservation',
    'releaseQuotaReservation'
  ];
  if (!repository || requiredMethods.some(method => typeof repository[method] !== 'function')) {
    throw new TypeError(`repository must implement: ${requiredMethods.join(', ')}`);
  }
  if (typeof clock !== 'function') throw new TypeError('clock must be a function');

  async function listSubscriptions() {
    if (typeof repository.listSubscriptions !== 'function') return null;
    const rows = await repository.listSubscriptions();
    const now = readClock(clock);
    return (rows || []).map(sub => ({
      ...sub,
      status: effectiveStatus(sub, now)
    }));
  }

  async function getSubscription(shopId) {
    const id = requiredText(shopId, 'shopId');
    const subscription = await repository.getSubscription(id);
    if (!subscription) return null;
    const now = readClock(clock);
    return {
      ...subscription,
      status: effectiveStatus(subscription, now)
    };
  }

  async function setPlan({
    shopId,
    planName,
    reason,
    actorId = 'platform_super_admin'
  } = {}) {
    if (typeof repository.setSubscriptionPlan !== 'function') {
      throw new TypeError('repository must implement setSubscriptionPlan');
    }
    const id = requiredText(shopId, 'shopId');
    const cleanPlanName = requiredText(planName, 'planName');
    const cleanReason = requiredText(reason, 'reason');
    const cleanActorId = requiredText(actorId, 'actorId');
    const plan = await getPlan(cleanPlanName);
    if (!plan) throw new RangeError(`Unknown subscription plan: ${cleanPlanName}`);
    return repository.setSubscriptionPlan({
      shopId: id,
      planName: plan.name,
      status: 'ACTIVE',
      reason: cleanReason,
      actorId: cleanActorId,
      updatedAt: readClock(clock).toISOString()
    });
  }

  async function getPlan(planName) {
    if (typeof plansRepository?.getPlan === 'function') {
      const plan = await plansRepository.getPlan(planName);
      return plan ? copyPlan(plan) : null;
    }
    const plan = PLAN_BY_NAME.get(planName);
    return plan ? copyPlan(plan) : null;
  }

  async function listPlans() {
    if (typeof plansRepository?.listPlans === 'function') {
      const plans = await plansRepository.listPlans();
      const catalogByName = new Map(PLAN_CATALOG.map(p => [p.name, p]));
      const active = plans
        .filter(plan => plan.isActive !== false && plan.name !== 'Business')
        .map(plan => {
          const defaults = catalogByName.get(plan.name);
          return copyPlan(defaults ? { ...defaults, ...plan, description: plan.description || defaults.description, popular: plan.popular ?? defaults.popular, id: plan.id } : plan);
        });
      return active.sort((a, b) => (Number(a.priceMonthly) || 0) - (Number(b.priceMonthly) || 0));
    }
    return getDefaultPlanCatalog();
  }

  async function getEligibleSubscription(shopId) {
    const subscription = await getSubscription(shopId);
    if (!subscription) return { subscription: null, status: null, eligible: false };
    return {
      subscription,
      status: subscription.status,
      eligible: ACTIVE_STATUSES.has(subscription.status)
    };
  }

  async function provisionSubscription({
    shopId,
    planName = 'Starter',
    status,
    trialStartedAt = null,
    trialEndsAt = null,
    periodStartedAt = null,
    periodEndsAt = null
  } = {}) {
    const id = requiredText(shopId, 'shopId');
    const plan = await getPlan(planName);
    if (!plan) throw new RangeError(`Unknown subscription plan: ${planName}`);
    if (!VALID_STATUSES.has(status)) {
      throw new RangeError(`Invalid subscription status: ${status}`);
    }
    const now = readClock(clock);
    const subscription = {
      shopId: id,
      planName: plan.name,
      status,
      trialStartedAt: trialStartedAt ? readClock(() => trialStartedAt).toISOString() : null,
      trialEndsAt: trialEndsAt ? readClock(() => trialEndsAt).toISOString() : null,
      periodStartedAt: periodStartedAt ? readClock(() => periodStartedAt).toISOString() : null,
      periodEndsAt: periodEndsAt ? readClock(() => periodEndsAt).toISOString() : null,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString()
    };
    return repository.createSubscription(subscription);
  }

  async function startTrial({ shopId, planName = 'Starter', trialStartedAt = null } = {}) {
    const startedAt = trialStartedAt ? readClock(() => trialStartedAt) : readClock(clock);
    return provisionSubscription({
      shopId,
      planName,
      status: 'TRIALING',
      trialStartedAt: startedAt.toISOString(),
      trialEndsAt: new Date(startedAt.getTime() + TRIAL_DURATION_MS).toISOString()
    });
  }

  return Object.freeze({
    listPlans,
    getPlan,

    provisionSubscription,
    startTrial,

    async upsertPlan(plan) {
      if (typeof plansRepository?.upsertPlan !== 'function') {
        throw new TypeError('plansRepository must implement upsertPlan');
      }
      const current = plan?.name ? await getPlan(plan.name) : null;
      const merged = validatePlan({
        ...current,
        ...plan,
        period: 'monthly',
        allowedAgentTypes: (plan?.allowedAgentTypes || current?.allowedAgentTypes || []).map(type =>
          String(type).toUpperCase()
        )
      });
      return copyPlan(await plansRepository.upsertPlan(merged));
    },

    getSubscription,
    listSubscriptions,
    setPlan,

    async setStatus(shopId, status) {
      const id = requiredText(shopId, 'shopId');
      if (!VALID_STATUSES.has(status)) {
        throw new RangeError(`Invalid subscription status: ${status}`);
      }
      const updated = await repository.updateSubscriptionStatus({
        shopId: id,
        status,
        updatedAt: readClock(clock).toISOString()
      });
      return updated ? { ...updated } : null;
    },

    async extendTrial(shopId, { addDays = null, setDays = null, status = 'TRIALING' } = {}) {
      const id = requiredText(shopId, 'shopId');
      if (typeof repository.updateSubscriptionTrial !== 'function') {
        throw new TypeError('repository must implement updateSubscriptionTrial');
      }
      const now = readClock(clock);
      const current = await repository.getSubscription(id);
      if (!current) return null;
      let nextTrialEnd;
      if (typeof addDays === 'number' && Number.isFinite(addDays) && addDays > 0) {
        const currentEndMs = current.status === 'TRIALING' && current.trialEndsAt
          ? new Date(current.trialEndsAt).getTime()
          : NaN;
        const baseMs = Number.isFinite(currentEndMs) && currentEndMs > now.getTime()
          ? currentEndMs
          : now.getTime();
        nextTrialEnd = new Date(baseMs + Math.round(addDays) * 86400000);
      } else if (typeof setDays === 'number' && Number.isFinite(setDays)) {
        nextTrialEnd = new Date(now.getTime() + Math.max(0, Math.round(setDays)) * 86400000);
      } else {
        throw new RangeError('Provide a valid addDays or setDays value.');
      }
      const updated = await repository.updateSubscriptionTrial({
        shopId: id,
        trialEndsAt: nextTrialEnd.toISOString(),
        status,
        updatedAt: now.toISOString()
      });
      return updated ? { ...updated } : null;
    },

    async hasCapability(shopId, capabilityName) {
      const { subscription, eligible } = await getEligibleSubscription(shopId);
      if (!subscription || !eligible) return false;
      const plan = await getPlan(subscription.planName);
      return Boolean(plan?.capabilities?.[capabilityName]);
    },

    async isAgentMethodAllowed(shopId, methodName) {
      const { subscription, eligible } = await getEligibleSubscription(shopId);
      if (!subscription || !eligible || typeof methodName !== 'string') return false;
      const plan = await getPlan(subscription.planName);
      return Boolean(plan?.allowedAgentMethods.includes(methodName));
    },

    async isAgentTypeAllowed(shopId, agentType) {
      const { subscription, eligible } = await getEligibleSubscription(shopId);
      if (!subscription || !eligible || typeof agentType !== 'string') return false;
      const plan = await getPlan(subscription.planName);
      return Boolean(plan?.allowedAgentTypes.includes(agentType.trim().toUpperCase()));
    },

    async reserveQuota({
      shopId,
      quotaType,
      quantity = 1,
      idempotencyKey,
      reservationId = randomUUID()
    } = {}) {
      const id = requiredText(shopId, 'shopId');
      const key = requiredText(idempotencyKey, 'idempotencyKey');
      if (!VALID_QUOTA_TYPES.has(quotaType)) {
        throw new RangeError(`quotaType must be one of: ${[...VALID_QUOTA_TYPES].join(', ')}`);
      }
      if (!Number.isSafeInteger(quantity) || quantity <= 0) {
        throw new RangeError('quantity must be a positive integer');
      }
      const reservation = requiredText(reservationId, 'reservationId');
      const now = readClock(clock);
      const { subscription, status, eligible } = await getEligibleSubscription(id);
      const plan = subscription ? await getPlan(subscription.planName) : null;
      const limit = !plan
        ? 0
        : quotaType === 'orders'
          ? plan.maxOrders
          : quotaType === 'printers'
            ? plan.maxPrinters
            : plan.maxPrintPages;
      const scopeKey = quotaScopeKey(quotaType, now);
      const result = await repository.reserveQuota({
        shopId: id,
        quotaType,
        scopeKey,
        quantity,
        idempotencyKey: key,
        reservationId: reservation,
        limit,
        eligible: eligible && Boolean(plan),
        status,
        now: now.toISOString()
      });
      return {
        ...result,
        quotaType,
        scopeKey,
        limit
      };
    },

    async releaseQuotaReservation({ shopId, reservationId } = {}) {
      const id = requiredText(shopId, 'shopId');
      const reservation = requiredText(reservationId, 'reservationId');
      return repository.releaseQuotaReservation({
        shopId: id,
        reservationId: reservation,
        now: readClock(clock).toISOString()
      });
    },

    async commitQuotaReservation({ shopId, reservationId } = {}) {
      const id = requiredText(shopId, 'shopId');
      const reservation = requiredText(reservationId, 'reservationId');
      return repository.commitQuotaReservation({
        shopId: id,
        reservationId: reservation,
        now: readClock(clock).toISOString()
      });
    }
  });
}
