import { randomUUID } from 'node:crypto';
import { promises as nodeFs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDefaultPlanCatalog } from './subscriptionService.js';

const localQueues = new Map();
const ACTIVE_USAGE_STATUSES = new Set(['RESERVED', 'COMMITTED']);
const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
const LOCAL_PLANS = Object.freeze(Object.fromEntries(
  getDefaultPlanCatalog().map(plan => [plan.name, Object.freeze(plan)])
));
const DEFAULT_PLAN_BY_NAME = new Map(getDefaultPlanCatalog().map(plan => [plan.name, plan]));
const PLAN_COLUMNS = 'id,name,price_monthly,duration_days,trial_days,max_print_pages,max_orders,max_printers,max_staff_accounts,storage_allowance_bytes,allowed_agent_methods,features,services_enabled,is_active';

function emptyStore() {
  return {
    version: 1,
    subscriptions: {},
    reservations: [],
    plans: Object.fromEntries(Object.entries(LOCAL_PLANS).map(([name, plan]) => [name, { ...plan }])),
    checkoutOrders: [],
    subscriptionPayments: [],
    webhookEvents: [],
    subscriptionAuditLogs: []
  };
}

function normalizeStore(store) {
  const defaults = emptyStore();
  return {
    ...store,
    shops: store.shops && typeof store.shops === 'object' ? store.shops : {},
    plans: { ...defaults.plans, ...(store.plans || {}) },
    checkoutOrders: Array.isArray(store.checkoutOrders) ? store.checkoutOrders : [],
    subscriptionPayments: Array.isArray(store.subscriptionPayments) ? store.subscriptionPayments : [],
    webhookEvents: Array.isArray(store.webhookEvents) ? store.webhookEvents : [],
    subscriptionAuditLogs: Array.isArray(store.subscriptionAuditLogs) ? store.subscriptionAuditLogs : []
  };
}

function serializeLocal(key, operation) {
  const previous = localQueues.get(key) || Promise.resolve();
  const result = previous.then(operation);
  localQueues.set(key, result.catch(() => undefined));
  return result;
}

function reservationKey({ shopId, quotaType, scopeKey, idempotencyKey }) {
  return [shopId, quotaType, scopeKey, idempotencyKey].join('\u0000');
}

function localUsage(store, { shopId, quotaType, scopeKey }) {
  return store.reservations.reduce((total, reservation) => {
    if (
      reservation.shopId === shopId
      && reservation.quotaType === quotaType
      && reservation.scopeKey === scopeKey
      && ACTIVE_USAGE_STATUSES.has(reservation.reservationStatus)
    ) return total + reservation.quantity;
    return total;
  }, 0);
}

function toSubscription(row) {
  if (!row) return null;
  return {
    shopId: row.shopId,
    planName: row.planName,
    status: row.status,
    trialStartedAt: row.trialStartedAt ?? null,
    trialEndsAt: row.trialEndsAt ?? null,
    periodStartedAt: row.periodStartedAt ?? null,
    periodEndsAt: row.periodEndsAt ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}

function toSupabaseSubscription(row) {
  if (!row) return null;
  const plan = Array.isArray(row.subscription_plans)
    ? row.subscription_plans[0]
    : row.subscription_plans;
  return toSubscription({
    shopId: row.shop_id,
    planName: plan?.name,
    status: row.status,
    trialStartedAt: row.trial_started_at,
    trialEndsAt: row.trial_ends_at,
    periodStartedAt: row.current_period_started_at,
    periodEndsAt: row.current_period_ends_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  });
}

async function getSupabaseSubscription(supabase, shopId) {
  const { data, error } = await supabase
    .from('shop_subscriptions')
    .select('shop_id,status,trial_started_at,trial_ends_at,current_period_started_at,current_period_ends_at,created_at,updated_at,subscription_plans(name)')
    .eq('shop_id', shopId)
    .maybeSingle();
  throwSupabaseError(error, 'read');
  return toSupabaseSubscription(data);
}

function throwSupabaseError(error, operation) {
  if (!error) return;
  const wrapped = new Error(`Subscription ${operation} failed: ${error.message || 'Supabase request error'}`);
  wrapped.code = error.code;
  throw wrapped;
}

function repositoryError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function planPersistenceError(error) {
  if (error?.code === 'SUBSCRIPTION_PLAN_INVALID') return error;
  const wrapped = repositoryError(
    'SUBSCRIPTION_PLAN_PERSISTENCE_ERROR',
    'Could not persist the subscription plan.'
  );
  wrapped.cause = error;
  return wrapped;
}

function mapPlan(row) {
  if (!row) return null;
  const defaultPlan = DEFAULT_PLAN_BY_NAME.get(row.name) || {};
  const nullableNumber = value => value == null ? null : Number(value);
  const features = typeof row.features === 'string'
    ? (() => { try { return JSON.parse(row.features); } catch { return {}; } })()
    : (row.features || {});
  const servicesEnabled = row.services_enabled ?? true;
  const maxPrinters = nullableNumber(row.max_printers ?? row.maxPrinters);
  const rawPriceMonthly = Number(row.price_monthly ?? row.priceMonthly);
  const derivedMaxXerox = maxPrinters === null
    ? null
    : (maxPrinters >= 999 ? 999 : (maxPrinters >= 2 ? 1 : 0));
  const rawMaxXerox = features.maxXerox ?? row.max_xerox ?? row.maxXerox ?? defaultPlan.maxXerox ?? derivedMaxXerox;
  const rawPriceYearly = features.priceYearly ?? row.price_yearly ?? row.priceYearly ?? defaultPlan.priceYearly;
  return {
    id: row.id,
    name: row.name,
    priceMonthly: rawPriceMonthly,
    priceYearly: rawPriceYearly != null && Number.isFinite(Number(rawPriceYearly)) && Number(rawPriceYearly) > 0
      ? Number(rawPriceYearly)
      : Math.round(rawPriceMonthly * 10),
    maxOrders: nullableNumber(row.max_orders ?? row.maxOrders),
    maxPrinters,
    maxXerox: nullableNumber(rawMaxXerox),
    maxPrintPages: nullableNumber(row.max_print_pages ?? row.maxPrintPages),
    durationDays: Number(row.duration_days ?? row.durationDays ?? 30),
    trialDays: Number(row.trial_days ?? row.trialDays ?? 3),
    maxStaffAccounts: nullableNumber(row.max_staff_accounts ?? row.maxStaffAccounts),
    storageAllowanceBytes: nullableNumber(row.storage_allowance_bytes ?? row.storageAllowanceBytes),
    allowedAgentTypes: Array.isArray(features.allowedAgentTypes)
      ? [...features.allowedAgentTypes]
      : (Array.isArray(row.allowedAgentTypes)
        ? [...row.allowedAgentTypes]
        : [...(defaultPlan.allowedAgentTypes || [])]),
    capabilities: {
      orderProcessing: true,
      printerManagement: true,
      agentAccess: true,
      ...(defaultPlan.capabilities || {}),
      ...(features.capabilities || row.capabilities || {}),
      ...(!servicesEnabled ? { orderProcessing: false, printerManagement: false } : {})
    },
    allowedAgentMethods: Array.isArray(features.allowedAgentMethods)
      ? [...features.allowedAgentMethods]
      : (Array.isArray(row.allowedAgentMethods)
        ? [...row.allowedAgentMethods]
        : (Array.isArray(row.allowed_agent_methods)
          ? [...row.allowed_agent_methods]
          : [...(defaultPlan.allowedAgentMethods || [])])),
    commissionRate: Number(features.commissionRate ?? row.commissionRate ?? defaultPlan.commissionRate ?? 0),
    isActive: row.is_active ?? row.isActive ?? true
  };
}

function normalizePlanInput(plan, id = undefined) {
  const integerOrNull = (value, label) => {
    if (value == null) return null;
    if (!Number.isSafeInteger(value) || value < 0) {
      throw repositoryError('SUBSCRIPTION_PLAN_INVALID', `${label} must be a non-negative integer or null.`);
    }
    return value;
  };
  if (!plan || typeof plan.name !== 'string' || plan.name.trim() === ''
      || typeof plan.priceMonthly !== 'number' || !Number.isFinite(plan.priceMonthly)
      || plan.priceMonthly < 0
      || !Number.isSafeInteger(plan.durationDays) || plan.durationDays <= 0
      || !Number.isSafeInteger(plan.trialDays ?? 3) || (plan.trialDays ?? 3) < 0
      || !Array.isArray(plan.allowedAgentMethods ?? [])
      || !Array.isArray(plan.allowedAgentTypes ?? [])
      || (plan.allowedAgentTypes ?? []).some(type => !['A', 'B'].includes(String(type).toUpperCase()))
      || !plan.capabilities || typeof plan.capabilities !== 'object'
      || typeof (plan.commissionRate ?? 0) !== 'number'
      || !Number.isFinite(plan.commissionRate ?? 0)
      || typeof (plan.isActive ?? true) !== 'boolean') {
    throw repositoryError('SUBSCRIPTION_PLAN_INVALID', 'Subscription plan fields are invalid.');
  }
  const name = plan.name.trim();
  const maxOrders = integerOrNull(plan.maxOrders ?? null, 'maxOrders');
  const maxPrinters = integerOrNull(plan.maxPrinters ?? null, 'maxPrinters');
  const defaultMaxXerox = maxPrinters === null ? null : (maxPrinters >= 999 ? 999 : (maxPrinters >= 2 ? 1 : 0));
  const maxXerox = integerOrNull(plan.maxXerox ?? defaultMaxXerox, 'maxXerox');
  const priceYearly = typeof plan.priceYearly === 'number' && Number.isFinite(plan.priceYearly) && plan.priceYearly > 0
    ? plan.priceYearly
    : Math.round(plan.priceMonthly * 10);
  const maxPrintPages = integerOrNull(plan.maxPrintPages ?? null, 'maxPrintPages');
  const maxStaffAccounts = integerOrNull(plan.maxStaffAccounts ?? null, 'maxStaffAccounts');
  const storageAllowanceBytes = integerOrNull(plan.storageAllowanceBytes ?? null, 'storageAllowanceBytes');
  return {
    id: id || plan.id || `sub_${randomUUID()}`,
    name,
    priceMonthly: plan.priceMonthly,
    priceYearly,
    maxOrders,
    maxPrinters,
    maxXerox,
    maxPrintPages,
    durationDays: plan.durationDays,
    trialDays: plan.trialDays ?? 3,
    maxStaffAccounts,
    storageAllowanceBytes,
    allowedAgentTypes: [...(plan.allowedAgentTypes ?? [])].map(type => String(type).toUpperCase()),
    capabilities: { ...plan.capabilities },
    allowedAgentMethods: [...(plan.allowedAgentMethods ?? [])],
    commissionRate: plan.commissionRate ?? 0,
    isActive: plan.isActive ?? true
  };
}

function planToDatabase(plan, updatedAt = new Date().toISOString()) {
  return {
    id: plan.id,
    name: plan.name,
    price_monthly: plan.priceMonthly,
    duration_days: plan.durationDays,
    trial_days: plan.trialDays,
    max_print_pages: plan.maxPrintPages,
    max_orders: plan.maxOrders,
    max_printers: plan.maxPrinters,
    max_staff_accounts: plan.maxStaffAccounts,
    storage_allowance_bytes: plan.storageAllowanceBytes,
    allowed_agent_methods: plan.allowedAgentMethods,
    features: {
      allowedAgentTypes: plan.allowedAgentTypes,
      allowedAgentMethods: plan.allowedAgentMethods,
      capabilities: plan.capabilities,
      commissionRate: plan.commissionRate,
      maxXerox: plan.maxXerox ?? null,
      priceYearly: plan.priceYearly ?? Math.round(plan.priceMonthly * 10)
    },
    services_enabled: plan.capabilities.orderProcessing !== false
      && plan.capabilities.printerManagement !== false,
    is_active: plan.isActive,
    updated_at: updatedAt
  };
}

function planPricePaise(plan) {
  const price = Number(plan?.priceMonthly);
  const amountPaise = Math.round(price * 100);
  if (!Number.isFinite(price) || price <= 0 || !Number.isSafeInteger(amountPaise)
      || Math.abs(price * 100 - amountPaise) > 1e-7) {
    throw repositoryError('SUBSCRIPTION_PLAN_INVALID', 'Subscription plan price is invalid.');
  }
  return amountPaise;
}

function assertCheckoutRecord(record) {
  if (!record || typeof record.shopId !== 'string' || !record.shopId
      || typeof record.planName !== 'string' || !record.planName
      || typeof record.providerOrderId !== 'string' || !record.providerOrderId
      || !Number.isSafeInteger(record.amountPaise) || record.amountPaise <= 0
      || record.currency !== 'INR') {
    throw repositoryError('SUBSCRIPTION_CHECKOUT_INVALID', 'Subscription checkout record is invalid.');
  }
}

function assertBillingInput(input) {
  if (!input || typeof input.shopId !== 'string' || !input.shopId
      || typeof input.planName !== 'string' || !input.planName
      || typeof input.providerOrderId !== 'string' || !input.providerOrderId
      || typeof input.providerPaymentId !== 'string' || !input.providerPaymentId
      || !Number.isSafeInteger(input.amountPaise) || input.amountPaise <= 0
      || input.currency !== 'INR' || input.provider !== 'razorpay') {
    throw repositoryError('SUBSCRIPTION_PAYMENT_INVALID', 'Subscription payment details are invalid.');
  }
}

function assertOrderMatches(order, input) {
  if (!order
      || order.shopId !== input.shopId
      || order.planName !== input.planName
      || order.provider !== input.provider
      || order.providerOrderId !== input.providerOrderId
      || Number(order.amountPaise) !== input.amountPaise
      || order.currency !== input.currency) {
    throw repositoryError('SUBSCRIPTION_PAYMENT_MISMATCH', 'Subscription payment does not match its stored checkout.');
  }
}

function periodEnd(startedAt, durationDays) {
  const start = new Date(startedAt);
  if (!Number.isFinite(start.getTime()) || !Number.isSafeInteger(Number(durationDays))
      || Number(durationDays) <= 0) {
    throw repositoryError('SUBSCRIPTION_PERIOD_INVALID', 'Subscription billing period is invalid.');
  }
  return new Date(start.getTime() + Number(durationDays) * 24 * 60 * 60 * 1000).toISOString();
}

function renewalStart(subscription, paidAt) {
  const paymentTime = new Date(paidAt);
  const currentPeriodEnd = new Date(subscription?.periodEndsAt || '');
  if (
    subscription?.status === 'ACTIVE'
    && Number.isFinite(currentPeriodEnd.getTime())
    && currentPeriodEnd > paymentTime
  ) {
    return currentPeriodEnd.toISOString();
  }
  return paymentTime.toISOString();
}

function rpcResult(data, operation) {
  const result = Array.isArray(data) ? data[0] : data;
  if (!result || typeof result !== 'object') {
    throw new Error(`Subscription ${operation} returned an invalid response.`);
  }
  return { alreadyProcessed: result.alreadyProcessed === true };
}

async function withTransaction(pool, operation) {
  const client = await pool.connect();
  let began = false;
  try {
    await client.query('BEGIN');
    began = true;
    const result = await operation(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    if (began) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // Preserve the transaction's original error.
      }
    }
    throw error;
  } finally {
    client.release?.();
  }
}

function mapUsageRow(row, extra = {}) {
  return {
    allowed: true,
    reservationId: row.reference_id,
    shopId: row.shop_id,
    quotaType: row.quota_type,
    scopeKey: row.scope_key,
    idempotencyKey: row.idempotency_key,
    quantity: Number(row.quantity),
    reservationStatus: row.status.toUpperCase() === 'COMPLETED' ? 'COMMITTED' : row.status.toUpperCase(),
    ...extra
  };
}

/**
 * Create the persistence adapter for subscriptionService.js.
 *
 * Local mode stores a single JSON document and serializes operations by file
 * path for this process. PostgreSQL mode uses either checked-out transactions
 * or Supabase RPC functions for atomic quota operations.
 */
export function createSubscriptionRepository(options = {}) {
  const mode = options.mode || process.env.DATABASE_MODE || 'local';
  const injectedFs = options.fs || nodeFs;
  const filePath = path.resolve(options.filePath || path.resolve(MODULE_DIR, '../../data/subscriptions.json'));

  let pool = options.pool || options.client?.pool || null;
  if (!pool && typeof options.client?.getPool === 'function') {
    pool = options.client.getPool();
  }
  const usePostgres = mode === 'postgres' || mode === 'supabase';
  let supabase = options.supabase || options.client?.supabaseClient || null;
  if (!supabase && typeof options.client?.getSupabase === 'function') {
    supabase = options.client.getSupabase();
  }
  const useSupabase = usePostgres && typeof pool?.connect !== 'function' && typeof supabase?.rpc === 'function';
  if (usePostgres && typeof pool?.connect !== 'function' && !useSupabase) {
    throw new Error('Subscription repository requires a PostgreSQL pool or configured Supabase client.');
  }
  if (!usePostgres && mode !== 'local') {
    throw new RangeError(`Unsupported subscription repository mode: ${mode}`);
  }

  async function readStore() {
    try {
      const contents = await injectedFs.readFile(filePath, 'utf8');
      const store = JSON.parse(contents);
      if (
        store?.version !== 1
        || !store.subscriptions
        || !Array.isArray(store.reservations)
      ) {
        throw new Error(`Invalid subscription repository data in ${filePath}`);
      }
      return normalizeStore(store);
    } catch (error) {
      if (error.code === 'ENOENT') return emptyStore();
      throw error;
    }
  }

  async function writeStore(store) {
    await injectedFs.mkdir(path.dirname(filePath), { recursive: true });
    const temporaryPath = `${filePath}.${process.pid}.${randomUUID()}.tmp`;
    await injectedFs.writeFile(temporaryPath, `${JSON.stringify(store, null, 2)}\n`, 'utf8');
    try {
      let lastError;
      for (let attempt = 0; attempt < 5; attempt += 1) {
        try {
          await injectedFs.rename(temporaryPath, filePath);
          lastError = null;
          break;
        } catch (err) {
          lastError = err;
          if (!['EPERM', 'EBUSY', 'EACCES'].includes(err?.code) || attempt === 4) {
            throw err;
          }
          await new Promise(resolve => setTimeout(resolve, 35 * (attempt + 1)));
        }
      }
      if (lastError) throw lastError;
    } catch (error) {
      try {
        await injectedFs.unlink(temporaryPath);
      } catch {
        // Preserve the original write/rename error.
      }
      throw error;
    }
  }

  function local(operation) {
    return serializeLocal(filePath, operation);
  }

  function transaction(operation) {
    return withTransaction(pool, operation);
  }

  async function getPostgresCheckoutOrder(client, providerOrderId, forUpdate = false) {
    const result = await client.query(
      `SELECT payment.shop_id AS "shopId", payment.provider,
              payment.provider_order_id AS "providerOrderId",
              payment.amount_paise AS "amountPaise", payment.currency,
              payment.created_at AS "createdAt", plan.name AS "planName",
              payment.id AS "paymentRowId",
              payment.subscription_id AS "subscriptionId",
              payment.plan_id AS "planId",
              payment.provider_payment_id AS "providerPaymentId",
              payment.status AS "paymentStatus",
              payment.signature_verified AS "signatureVerified",
              payment.webhook_verified AS "webhookVerified",
              plan.duration_days AS "durationDays"
         FROM subscription_payments payment
         JOIN subscription_plans plan ON plan.id = payment.plan_id
        WHERE payment.provider_order_id = $1
        ${forUpdate ? 'FOR UPDATE OF payment' : ''}`,
      [providerOrderId]
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      ...row,
      amountPaise: Number(row.amountPaise)
    };
  }

  async function applyPostgresActivation(client, input, { webhook = false } = {}) {
    assertBillingInput(input);
    const order = await getPostgresCheckoutOrder(client, input.providerOrderId, true);
    assertOrderMatches(order, input);

    const subscriptionResult = await client.query(
      `SELECT id, shop_id, status,
              current_period_ends_at AS "periodEndsAt"
         FROM shop_subscriptions
        WHERE shop_id = $1 AND id = $2
        FOR UPDATE`,
      [input.shopId, order.subscriptionId]
    );
    if (!subscriptionResult.rows[0]) {
      throw repositoryError('SUBSCRIPTION_NOT_FOUND', 'The shop subscription for this checkout was not found.');
    }

    const existingPayment = await client.query(
      `SELECT id, provider_order_id
         FROM subscription_payments
        WHERE provider_payment_id = $1
        FOR UPDATE`,
      [input.providerPaymentId]
    );
    if (existingPayment.rows[0]
        && existingPayment.rows[0].provider_order_id !== input.providerOrderId) {
      throw repositoryError('SUBSCRIPTION_PAYMENT_CONFLICT', 'The payment is already associated with another checkout.');
    }

    if (order.paymentStatus === 'captured') {
      if (order.providerPaymentId !== input.providerPaymentId) {
        throw repositoryError('SUBSCRIPTION_PAYMENT_CONFLICT', 'The checkout was captured by a different payment.');
      }
      if (webhook) {
        await client.query(
          `UPDATE subscription_payments
              SET webhook_verified = TRUE, updated_at = $2
            WHERE id = $1`,
          [order.paymentRowId, input.receivedAt]
        );
      }
      return { alreadyProcessed: true };
    }

    const planResult = await client.query(
      `SELECT name, duration_days
         FROM subscription_plans
        WHERE id = $1`,
      [order.planId]
    );
    const plan = planResult.rows[0];
    if (!plan || plan.name !== input.planName) {
      throw repositoryError('SUBSCRIPTION_PLAN_INVALID', 'The checkout subscription plan is no longer available.');
    }
    const startedAt = renewalStart(
      subscriptionResult.rows[0],
      webhook ? input.receivedAt : input.paidAt
    );
    const endsAt = periodEnd(startedAt, plan.duration_days);
    const updatedAt = startedAt;
    await client.query(
      `UPDATE subscription_payments
          SET provider_payment_id = $2,
              status = 'captured',
              signature_verified = CASE WHEN $3 THEN signature_verified ELSE TRUE END,
              webhook_verified = CASE WHEN $3 THEN TRUE ELSE webhook_verified END,
              updated_at = $4
        WHERE id = $1`,
      [order.paymentRowId, input.providerPaymentId, webhook, updatedAt]
    );
    await client.query(
      `UPDATE shop_subscriptions
          SET plan_id = $2, status = 'ACTIVE',
              current_period_started_at = $3,
              current_period_ends_at = $4,
              updated_at = $5
        WHERE shop_id = $1`,
      [input.shopId, order.planId, startedAt, endsAt, updatedAt]
    );
    await client.query(
      `UPDATE shops
          SET subscription_plan = $2,
              subscription_status = 'active',
              trial_days_left = 0,
              updated_at = $3
        WHERE id = $1`,
      [input.shopId, input.planName, startedAt]
    );
    return { alreadyProcessed: false };
  }

  return Object.freeze({
    async getPlan(planName) {
      if (!usePostgres) {
        return local(async () => {
          const store = await readStore();
          const plan = store.plans[planName];
          return plan ? mapPlan(plan) : null;
        });
      }
      if (useSupabase) {
        const result = await supabase
          .from('subscription_plans')
          .select(PLAN_COLUMNS)
          .eq('name', planName)
          .maybeSingle();
        throwSupabaseError(result.error, 'plan lookup');
        return mapPlan(result.data);
      }
      return transaction(async client => {
        const result = await client.query(
          `SELECT ${PLAN_COLUMNS}
             FROM subscription_plans
            WHERE name = $1`,
          [planName]
        );
        return mapPlan(result.rows[0]);
      });
    },

    async listPlans() {
      if (!usePostgres) {
        return local(async () => {
          const store = await readStore();
          return Object.values(store.plans)
            .map(mapPlan)
            .sort((a, b) => a.name.localeCompare(b.name));
        });
      }
      if (useSupabase) {
        const result = await supabase
          .from('subscription_plans')
          .select(PLAN_COLUMNS)
          .order('name', { ascending: true });
        throwSupabaseError(result.error, 'plan listing');
        return (result.data || []).map(mapPlan);
      }
      return transaction(async client => {
        const result = await client.query(
          `SELECT ${PLAN_COLUMNS} FROM subscription_plans ORDER BY name`
        );
        return result.rows.map(mapPlan);
      });
    },

    async upsertPlan(plan) {
      const clean = normalizePlanInput(plan);
      const dbPlan = planToDatabase(clean);
      if (!usePostgres) {
        return local(async () => {
          const store = await readStore();
          const existing = store.plans[clean.name];
          const saved = normalizePlanInput(clean, existing?.id);
          store.plans[saved.name] = saved;
          try {
            await writeStore(store);
          } catch (error) {
            throw planPersistenceError(error);
          }
          return mapPlan(saved);
        });
      }
      if (useSupabase) {
        try {
          const { data, error } = await supabase.rpc('upsert_subscription_plan', {
            p_plan: dbPlan
          });
          throwSupabaseError(error, 'plan upsert');
          return mapPlan(data);
        } catch (error) {
          throw planPersistenceError(error);
        }
      }
      try {
        return await transaction(async client => {
          const existing = await client.query(
            `SELECT id FROM subscription_plans WHERE name = $1 FOR UPDATE`,
            [clean.name]
          );
          const saved = normalizePlanInput(clean, existing.rows[0]?.id);
          const values = planToDatabase(saved);
          const result = await client.query(
            `INSERT INTO subscription_plans
               (id, name, price_monthly, duration_days, trial_days, max_print_pages,
                max_orders, max_printers, max_staff_accounts, storage_allowance_bytes,
                allowed_agent_methods, features, services_enabled, is_active, updated_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb,
                     $12::jsonb, $13, $14, $15)
             ON CONFLICT (name) DO UPDATE SET
               price_monthly = EXCLUDED.price_monthly,
               duration_days = EXCLUDED.duration_days,
               trial_days = EXCLUDED.trial_days,
               max_print_pages = EXCLUDED.max_print_pages,
               max_orders = EXCLUDED.max_orders,
               max_printers = EXCLUDED.max_printers,
               max_staff_accounts = EXCLUDED.max_staff_accounts,
               storage_allowance_bytes = EXCLUDED.storage_allowance_bytes,
               allowed_agent_methods = EXCLUDED.allowed_agent_methods,
               features = EXCLUDED.features,
               services_enabled = EXCLUDED.services_enabled,
               is_active = EXCLUDED.is_active,
               updated_at = EXCLUDED.updated_at
             RETURNING ${PLAN_COLUMNS}`,
            [
              values.id, values.name, values.price_monthly, values.duration_days,
              values.trial_days, values.max_print_pages, values.max_orders,
              values.max_printers, values.max_staff_accounts,
              values.storage_allowance_bytes, JSON.stringify(values.allowed_agent_methods),
              JSON.stringify(values.features), values.services_enabled, values.is_active,
              values.updated_at
            ]
          );
          if (!result.rows[0]) {
            throw repositoryError('SUBSCRIPTION_PLAN_PERSISTENCE_ERROR', 'Could not persist the subscription plan.');
          }
          return mapPlan(result.rows[0]);
        });
      } catch (error) {
        throw planPersistenceError(error);
      }
    },

    async createCheckoutOrder(record) {
      assertCheckoutRecord(record);
      if (!usePostgres) {
        return local(async () => {
          const store = await readStore();
          const plan = store.plans[record.planName];
          if (!plan || plan.isActive === false) {
            throw repositoryError('SUBSCRIPTION_PLAN_NOT_FOUND', 'Subscription plan was not found.');
          }
          if (planPricePaise(plan) !== record.amountPaise) {
            throw repositoryError('SUBSCRIPTION_PAYMENT_MISMATCH', 'Checkout price does not match the current subscription plan.');
          }
          if (!store.subscriptions[record.shopId]) {
            throw repositoryError('SUBSCRIPTION_NOT_FOUND', 'Shop subscription was not found.');
          }
          if (store.checkoutOrders.some(order => order.providerOrderId === record.providerOrderId)) {
            throw repositoryError('SUBSCRIPTION_ORDER_EXISTS', 'Subscription checkout order already exists.');
          }
          const checkout = { ...record };
          store.checkoutOrders.push(checkout);
          store.subscriptionPayments.push({
            ...checkout,
            providerPaymentId: null,
            status: 'pending',
            signatureVerified: false,
            webhookVerified: false,
            updatedAt: record.createdAt
          });
          await writeStore(store);
          return { ...checkout };
        });
      }
      if (useSupabase) {
        const [planResult, subscriptionResult] = await Promise.all([
          supabase.from('subscription_plans')
            .select('id,name,price_monthly,duration_days,is_active')
            .eq('name', record.planName)
            .eq('is_active', true)
            .maybeSingle(),
          supabase.from('shop_subscriptions')
            .select('id')
            .eq('shop_id', record.shopId)
            .maybeSingle()
        ]);
        throwSupabaseError(planResult.error, 'plan lookup');
        throwSupabaseError(subscriptionResult.error, 'subscription lookup');
        const plan = mapPlan(planResult.data);
        if (!plan) throw repositoryError('SUBSCRIPTION_PLAN_NOT_FOUND', 'Subscription plan was not found.');
        if (!subscriptionResult.data) {
          throw repositoryError('SUBSCRIPTION_NOT_FOUND', 'Shop subscription was not found.');
        }
        if (planPricePaise(plan) !== record.amountPaise) {
          throw repositoryError('SUBSCRIPTION_PAYMENT_MISMATCH', 'Checkout price does not match the current subscription plan.');
        }
        const inserted = await supabase.from('subscription_payments').insert({
          id: randomUUID(),
          shop_id: record.shopId,
          subscription_id: subscriptionResult.data.id,
          plan_id: plan.id,
          provider: record.provider,
          provider_order_id: record.providerOrderId,
          provider_payment_id: null,
          amount_paise: record.amountPaise,
          currency: record.currency,
          status: 'pending',
          signature_verified: false,
          webhook_verified: false,
          created_at: record.createdAt,
          updated_at: record.createdAt
        }).select('provider_order_id').single();
        throwSupabaseError(inserted.error, 'checkout order creation');
        return { ...record };
      }
      return transaction(async client => {
        const planResult = await client.query(
          `SELECT id, name, price_monthly, duration_days, is_active
             FROM subscription_plans
            WHERE name = $1 AND is_active = TRUE
            FOR SHARE`,
          [record.planName]
        );
        const plan = mapPlan(planResult.rows[0]);
        if (!plan) throw repositoryError('SUBSCRIPTION_PLAN_NOT_FOUND', 'Subscription plan was not found.');
        if (planPricePaise(plan) !== record.amountPaise) {
          throw repositoryError('SUBSCRIPTION_PAYMENT_MISMATCH', 'Checkout price does not match the current subscription plan.');
        }
        const subscriptionResult = await client.query(
          `SELECT id
             FROM shop_subscriptions
            WHERE shop_id = $1
            FOR SHARE`,
          [record.shopId]
        );
        if (!subscriptionResult.rows[0]) {
          throw repositoryError('SUBSCRIPTION_NOT_FOUND', 'Shop subscription was not found.');
        }
        await client.query(
          `INSERT INTO subscription_payments
             (id, shop_id, subscription_id, plan_id, provider, provider_order_id,
              provider_payment_id, amount_paise, currency, status, signature_verified,
              webhook_verified, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, NULL, $7, $8, 'pending', FALSE, FALSE, $9, $9)`,
          [
            randomUUID(), record.shopId, subscriptionResult.rows[0].id, plan.id,
            record.provider, record.providerOrderId, record.amountPaise,
            record.currency, record.createdAt
          ]
        );
        return { ...record };
      });
    },

    async getCheckoutOrderByProviderOrderId(providerOrderId) {
      if (!usePostgres) {
        return local(async () => {
          const store = await readStore();
          const order = store.checkoutOrders.find(item => item.providerOrderId === providerOrderId);
          return order ? { ...order } : null;
        });
      }
      if (useSupabase) {
        const result = await supabase
          .from('subscription_payments')
          .select('shop_id,provider,provider_order_id,amount_paise,currency,created_at,subscription_plans(name)')
          .eq('provider_order_id', providerOrderId)
          .maybeSingle();
        throwSupabaseError(result.error, 'checkout order lookup');
        if (!result.data) return null;
        const plan = Array.isArray(result.data.subscription_plans)
          ? result.data.subscription_plans[0]
          : result.data.subscription_plans;
        return {
          shopId: result.data.shop_id,
          planName: plan?.name,
          provider: result.data.provider,
          providerOrderId: result.data.provider_order_id,
          amountPaise: Number(result.data.amount_paise),
          currency: result.data.currency,
          createdAt: result.data.created_at
        };
      }
      return transaction(client => getPostgresCheckoutOrder(client, providerOrderId));
    },

    async activateSubscriptionFromPayment(input) {
      assertBillingInput(input);
      if (!usePostgres) {
        return local(async () => {
          const store = await readStore();
          const order = store.checkoutOrders.find(item =>
            item.providerOrderId === input.providerOrderId
          );
          assertOrderMatches(order, input);
          const payment = store.subscriptionPayments.find(item =>
            item.providerOrderId === input.providerOrderId
          );
          if (!payment) {
            throw repositoryError('SUBSCRIPTION_ORDER_NOT_FOUND', 'Stored subscription payment was not found.');
          }
          const subscription = store.subscriptions[input.shopId];
          if (!subscription) {
            throw repositoryError('SUBSCRIPTION_NOT_FOUND', 'Shop subscription was not found.');
          }
          if (store.subscriptionPayments.some(item =>
            item.providerPaymentId === input.providerPaymentId
            && item.providerOrderId !== input.providerOrderId
          )) {
            throw repositoryError('SUBSCRIPTION_PAYMENT_CONFLICT', 'The payment is already associated with another checkout.');
          }
          if (payment.status === 'captured') {
            if (payment.providerPaymentId !== input.providerPaymentId) {
              throw repositoryError('SUBSCRIPTION_PAYMENT_CONFLICT', 'The checkout was captured by a different payment.');
            }
            return { alreadyProcessed: true };
          }
          const plan = store.plans[order.planName];
          if (!plan) {
            throw repositoryError('SUBSCRIPTION_PLAN_INVALID', 'The checkout subscription plan is no longer available.');
          }
          const startedAt = renewalStart(subscription, input.paidAt);
          const periodEndsAt = periodEnd(startedAt, plan.durationDays);
          payment.providerPaymentId = input.providerPaymentId;
          payment.status = 'captured';
          payment.signatureVerified = true;
          payment.updatedAt = input.paidAt;
          store.subscriptions[input.shopId] = {
            ...subscription,
            planName: order.planName,
            status: 'ACTIVE',
            periodStartedAt: startedAt,
            periodEndsAt,
            updatedAt: input.paidAt
          };
          if (store.shops[input.shopId]) {
            store.shops[input.shopId] = {
              ...store.shops[input.shopId],
              subscription_plan: order.planName,
              subscription_status: 'active',
              trial_days_left: 0,
              trial_started_at: store.shops[input.shopId].trial_started_at
                || subscription.trialStartedAt
            };
          }
          await writeStore(store);
          return { alreadyProcessed: false };
        });
      }
      if (useSupabase) {
        const { data, error } = await supabase.rpc('activate_subscription_from_payment', {
          p_shop_id: input.shopId,
          p_plan_name: input.planName,
          p_provider: input.provider,
          p_provider_order_id: input.providerOrderId,
          p_provider_payment_id: input.providerPaymentId,
          p_amount_paise: input.amountPaise,
          p_currency: input.currency,
          p_paid_at: input.paidAt
        });
        throwSupabaseError(error, 'payment activation');
        return rpcResult(data, 'payment activation');
      }
      return transaction(client => applyPostgresActivation(client, input));
    },

    async processSubscriptionWebhookEvent(input) {
      assertBillingInput(input);
      if (typeof input.eventId !== 'string' || !input.eventId
          || !['payment.captured', 'payment.failed'].includes(input.eventType)
          || !['captured', 'failed'].includes(input.paymentStatus)
          || (input.eventType === 'payment.captured') !== (input.paymentStatus === 'captured')) {
        throw repositoryError('SUBSCRIPTION_WEBHOOK_INVALID', 'Subscription webhook event is invalid.');
      }
      if (!usePostgres) {
        return local(async () => {
          const store = await readStore();
          const order = store.checkoutOrders.find(item =>
            item.providerOrderId === input.providerOrderId
          );
          assertOrderMatches(order, input);
          const payment = store.subscriptionPayments.find(item =>
            item.providerOrderId === input.providerOrderId
          );
          if (!payment) {
            throw repositoryError('SUBSCRIPTION_ORDER_NOT_FOUND', 'Stored subscription payment was not found.');
          }
          if (store.webhookEvents.some(event => event.eventId === input.eventId)) {
            return { alreadyProcessed: true };
          }
          const subscription = store.subscriptions[input.shopId];
          if (!subscription) {
            throw repositoryError('SUBSCRIPTION_NOT_FOUND', 'Shop subscription was not found.');
          }
          if (store.subscriptionPayments.some(item =>
            item.providerPaymentId === input.providerPaymentId
            && item.providerOrderId !== input.providerOrderId
          )) {
            throw repositoryError('SUBSCRIPTION_PAYMENT_CONFLICT', 'The payment is already associated with another checkout.');
          }
          if (payment.status === 'captured'
              && payment.providerPaymentId !== input.providerPaymentId) {
            throw repositoryError('SUBSCRIPTION_PAYMENT_CONFLICT', 'The checkout was captured by a different payment.');
          }
          const event = {
            eventId: input.eventId,
            eventType: input.eventType,
            shopId: input.shopId,
            providerOrderId: input.providerOrderId,
            providerPaymentId: input.providerPaymentId,
            amountPaise: input.amountPaise,
            currency: input.currency,
            createdAt: input.receivedAt
          };
          if (input.paymentStatus === 'captured') {
            if (payment.status === 'captured'
                && payment.providerPaymentId !== input.providerPaymentId) {
              throw repositoryError('SUBSCRIPTION_PAYMENT_CONFLICT', 'The checkout was captured by a different payment.');
            }
            if (payment.status !== 'captured') {
              const plan = store.plans[order.planName];
              if (!plan) {
                throw repositoryError('SUBSCRIPTION_PLAN_INVALID', 'The checkout subscription plan is no longer available.');
              }
              const startedAt = renewalStart(subscription, input.receivedAt);
              const periodEndsAt = periodEnd(startedAt, plan.durationDays);
              store.subscriptions[input.shopId] = {
                ...subscription,
                planName: order.planName,
                status: 'ACTIVE',
                periodStartedAt: startedAt,
                periodEndsAt,
                updatedAt: input.receivedAt
              };
              if (store.shops[input.shopId]) {
                store.shops[input.shopId] = {
                  ...store.shops[input.shopId],
                  subscription_plan: order.planName,
                  subscription_status: 'active',
                  trial_days_left: 0,
                  trial_started_at: store.shops[input.shopId].trial_started_at
                    || subscription.trialStartedAt
                };
              }
              payment.status = 'captured';
            }
          } else if (payment.status !== 'captured') {
            payment.status = 'failed';
          }
          payment.providerPaymentId = input.providerPaymentId;
          payment.webhookVerified = true;
          payment.updatedAt = input.receivedAt;
          store.webhookEvents.push(event);
          await writeStore(store);
          return { alreadyProcessed: false };
        });
      }
      if (useSupabase) {
        const { data, error } = await supabase.rpc('process_subscription_webhook_event', {
          p_event_id: input.eventId,
          p_event_type: input.eventType,
          p_payment_status: input.paymentStatus,
          p_shop_id: input.shopId,
          p_plan_name: input.planName,
          p_provider: input.provider,
          p_provider_order_id: input.providerOrderId,
          p_provider_payment_id: input.providerPaymentId,
          p_amount_paise: input.amountPaise,
          p_currency: input.currency,
          p_received_at: input.receivedAt
        });
        throwSupabaseError(error, 'webhook processing');
        return rpcResult(data, 'webhook processing');
      }
      return transaction(async client => {
        const order = await getPostgresCheckoutOrder(client, input.providerOrderId, true);
        assertOrderMatches(order, input);
        if (order.paymentStatus === 'captured'
            && order.providerPaymentId !== input.providerPaymentId) {
          throw repositoryError('SUBSCRIPTION_PAYMENT_CONFLICT', 'The checkout was captured by a different payment.');
        }
        const insertedEvent = await client.query(
          `INSERT INTO subscription_events (id, shop_id, event_key, event_type, payload, created_at)
           VALUES ($1, $2, $3, $4, $5::jsonb, $6)
           ON CONFLICT (event_key) DO NOTHING
           RETURNING id`,
          [
            randomUUID(), input.shopId, input.eventId, input.eventType,
            JSON.stringify({
              provider_order_id: input.providerOrderId,
              provider_payment_id: input.providerPaymentId,
              amount_paise: input.amountPaise,
              currency: input.currency
            }),
            input.receivedAt
          ]
        );
        if (!insertedEvent.rows[0]) {
          const existingEvent = await client.query(
            `SELECT shop_id, event_type, payload
               FROM subscription_events
              WHERE event_key = $1
              FOR UPDATE`,
            [input.eventId]
          );
          const event = existingEvent.rows[0];
          if (!event
              || event.shop_id !== input.shopId
              || event.event_type !== input.eventType
              || event.payload?.provider_order_id !== input.providerOrderId
              || event.payload?.provider_payment_id !== input.providerPaymentId
              || Number(event.payload?.amount_paise) !== input.amountPaise
              || event.payload?.currency !== input.currency) {
            throw repositoryError('SUBSCRIPTION_WEBHOOK_CONFLICT', 'Webhook event ID is already associated with different payment details.');
          }
          return { alreadyProcessed: true };
        }
        if (input.paymentStatus === 'captured') {
          return applyPostgresActivation(client, {
            ...input,
            paidAt: input.receivedAt,
            receivedAt: input.receivedAt
          }, { webhook: true });
        }

        const subscriptionResult = await client.query(
          `SELECT id FROM shop_subscriptions WHERE shop_id = $1 FOR UPDATE`,
          [input.shopId]
        );
        if (!subscriptionResult.rows[0]) {
          throw repositoryError('SUBSCRIPTION_NOT_FOUND', 'Shop subscription was not found.');
        }
        if (order.paymentStatus !== 'captured') {
          const existingPayment = await client.query(
            `SELECT id, provider_order_id
               FROM subscription_payments
              WHERE provider_payment_id = $1
              FOR UPDATE`,
            [input.providerPaymentId]
          );
          if (existingPayment.rows[0]
              && existingPayment.rows[0].provider_order_id !== input.providerOrderId) {
            throw repositoryError('SUBSCRIPTION_PAYMENT_CONFLICT', 'The payment is already associated with another checkout.');
          }
          await client.query(
            `UPDATE subscription_payments
                SET provider_payment_id = $2, status = 'failed',
                    webhook_verified = TRUE, updated_at = $3
              WHERE id = $1`,
            [order.paymentRowId, input.providerPaymentId, input.receivedAt]
          );
        } else {
          await client.query(
            `UPDATE subscription_payments
                SET webhook_verified = TRUE, updated_at = $2
              WHERE id = $1`,
            [order.paymentRowId, input.receivedAt]
          );
        }
        return { alreadyProcessed: false };
      });
    },

    async listSubscriptions() {
      if (!usePostgres) {
        return local(async () => {
          const store = await readStore();
          return Object.values(store.subscriptions || {}).map(item => ({ ...item }));
        });
      }
      if (useSupabase) {
        const { data, error } = await supabase
          .from('shop_subscriptions')
          .select('shop_id, status, trial_started_at, trial_ends_at, current_period_started_at, current_period_ends_at, created_at, updated_at, subscription_plans(name)');
        if (error) throw error;
        return (data || []).map(row => toSubscription({
          shopId: row.shop_id,
          planName: row.subscription_plans?.name || 'Starter',
          status: row.status,
          trialStartedAt: row.trial_started_at,
          trialEndsAt: row.trial_ends_at,
          periodStartedAt: row.current_period_started_at,
          periodEndsAt: row.current_period_ends_at,
          createdAt: row.created_at,
          updatedAt: row.updated_at
        })).filter(Boolean);
      }
      const result = await pool.query(
        `SELECT ss.shop_id AS "shopId", sp.name AS "planName", ss.status,
                ss.trial_started_at AS "trialStartedAt",
                ss.trial_ends_at AS "trialEndsAt",
                ss.current_period_started_at AS "periodStartedAt",
                ss.current_period_ends_at AS "periodEndsAt",
                ss.created_at AS "createdAt", ss.updated_at AS "updatedAt"
           FROM shop_subscriptions ss
           JOIN subscription_plans sp ON sp.id = ss.plan_id`
      );
      return result.rows.map(toSubscription).filter(Boolean);
    },

    async getSubscription(shopId) {
      if (!usePostgres) {
        return local(async () => {
          const store = await readStore();
          return store.subscriptions[shopId] ? { ...store.subscriptions[shopId] } : null;
        });
      }
      if (useSupabase) {
        return getSupabaseSubscription(supabase, shopId);
      }
      return transaction(async client => {
        const result = await client.query(
          `SELECT ss.shop_id AS "shopId", sp.name AS "planName", ss.status,
                  ss.trial_started_at AS "trialStartedAt",
                  ss.trial_ends_at AS "trialEndsAt",
                  ss.current_period_started_at AS "periodStartedAt",
                  ss.current_period_ends_at AS "periodEndsAt",
                  ss.created_at AS "createdAt", ss.updated_at AS "updatedAt"
             FROM shop_subscriptions ss
             JOIN subscription_plans sp ON sp.id = ss.plan_id
            WHERE ss.shop_id = $1`,
          [shopId]
        );
        return toSubscription(result.rows[0]);
      });
    },

    async createSubscription(record) {
      if (!usePostgres) {
        return local(async () => {
          const store = await readStore();
          if (store.subscriptions[record.shopId]) {
            const error = new Error('Subscription already exists');
            error.code = 'SUBSCRIPTION_EXISTS';
            throw error;
          }
          store.subscriptions[record.shopId] = { ...record };
          await writeStore(store);
          return { ...record };
        });
      }
      if (useSupabase) {
        const planResult = await supabase
          .from('subscription_plans')
          .select('id')
          .eq('name', record.planName)
          .maybeSingle();
        throwSupabaseError(planResult.error, 'plan lookup');
        if (!planResult.data) {
          const error = new Error(`Unknown subscription plan: ${record.planName}`);
          error.code = 'SUBSCRIPTION_PLAN_NOT_FOUND';
          throw error;
        }
        const result = await supabase
          .from('shop_subscriptions')
          .insert({
            id: randomUUID(),
            shop_id: record.shopId,
            plan_id: planResult.data.id,
            status: record.status,
            trial_started_at: record.trialStartedAt ?? null,
            trial_ends_at: record.trialEndsAt ?? null,
            current_period_started_at: record.periodStartedAt ?? null,
            current_period_ends_at: record.periodEndsAt ?? null,
            created_at: record.createdAt,
            updated_at: record.updatedAt
          })
          .select('shop_id')
          .single();
        if (result.error?.code === '23505' || result.error?.code === '409') {
          const duplicate = new Error('Subscription already exists');
          duplicate.code = 'SUBSCRIPTION_EXISTS';
          throw duplicate;
        }
        throwSupabaseError(result.error, 'create');
        return { ...record };
      }
      try {
        return await transaction(async client => {
          const plan = await client.query(
            'SELECT id FROM subscription_plans WHERE name = $1',
            [record.planName]
          );
          if (!plan.rows[0]) {
            const error = new Error(`Unknown subscription plan: ${record.planName}`);
            error.code = 'SUBSCRIPTION_PLAN_NOT_FOUND';
            throw error;
          }
          await client.query(
            `INSERT INTO shop_subscriptions
               (id, shop_id, plan_id, status, trial_started_at, trial_ends_at,
                current_period_started_at, current_period_ends_at, created_at, updated_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
            [
              randomUUID(), record.shopId, plan.rows[0].id, record.status,
              record.trialStartedAt ?? null, record.trialEndsAt ?? null,
              record.periodStartedAt ?? null, record.periodEndsAt ?? null,
              record.createdAt, record.updatedAt
            ]
          );
          return { ...record };
        });
      } catch (error) {
        if (error.code === '23505') {
          const duplicate = new Error('Subscription already exists');
          duplicate.code = 'SUBSCRIPTION_EXISTS';
          throw duplicate;
        }
        throw error;
      }
    },

    async updateSubscriptionStatus({ shopId, status, updatedAt }) {
      if (!usePostgres) {
        return local(async () => {
          const store = await readStore();
          const current = store.subscriptions[shopId];
          if (!current) return null;
          const updated = { ...current, status, updatedAt };
          store.subscriptions[shopId] = updated;
          await writeStore(store);
          return { ...updated };
        });
      }
      if (useSupabase) {
        const result = await supabase
          .from('shop_subscriptions')
          .update({ status, updated_at: updatedAt })
          .eq('shop_id', shopId)
          .select('shop_id')
          .maybeSingle();
        throwSupabaseError(result.error, 'status update');
        return result.data ? getSupabaseSubscription(supabase, shopId) : null;
      }
      return transaction(async client => {
        const result = await client.query(
          `UPDATE shop_subscriptions
              SET status = $2, updated_at = $3
            WHERE shop_id = $1
        RETURNING shop_id AS "shopId", status, trial_started_at AS "trialStartedAt",
                  trial_ends_at AS "trialEndsAt",
                  current_period_started_at AS "periodStartedAt",
                  current_period_ends_at AS "periodEndsAt",
                  created_at AS "createdAt", updated_at AS "updatedAt"`,
          [shopId, status, updatedAt]
        );
        if (!result.rows[0]) return null;
        const row = result.rows[0];
        const plan = await client.query(
          `SELECT sp.name AS "planName"
             FROM shop_subscriptions ss
             JOIN subscription_plans sp ON sp.id = ss.plan_id
            WHERE ss.shop_id = $1`,
          [shopId]
        );
        return toSubscription({ ...row, planName: plan.rows[0]?.planName });
      });
    },

    async updateSubscriptionTrial({ shopId, trialEndsAt, status = 'TRIALING', updatedAt }) {
      if (!usePostgres) {
        return local(async () => {
          const store = await readStore();
          const current = store.subscriptions[shopId];
          if (!current) return null;
          const updated = {
            ...current,
            status,
            trialStartedAt: current.trialStartedAt || updatedAt,
            trialEndsAt,
            updatedAt
          };
          store.subscriptions[shopId] = updated;
          if (store.shops[shopId]) {
            const daysLeft = Math.max(0, Math.ceil((new Date(trialEndsAt).getTime() - new Date(updatedAt).getTime()) / 86400000));
            store.shops[shopId] = {
              ...store.shops[shopId],
              subscription_status: status === 'TRIALING' ? 'trial' : status.toLowerCase(),
              trial_days_left: daysLeft,
              trial_ends_at: trialEndsAt,
              updated_at: updatedAt
            };
          }
          await writeStore(store);
          return { ...updated };
        });
      }
      if (useSupabase) {
        const current = await getSupabaseSubscription(supabase, shopId);
        if (!current) return null;
        const result = await supabase
          .from('shop_subscriptions')
          .update({
            status,
            trial_started_at: current.trialStartedAt || updatedAt,
            trial_ends_at: trialEndsAt,
            updated_at: updatedAt
          })
          .eq('shop_id', shopId)
          .select('shop_id')
          .maybeSingle();
        throwSupabaseError(result.error, 'trial update');
        return result.data ? getSupabaseSubscription(supabase, shopId) : null;
      }
      return transaction(async client => {
        const result = await client.query(
          `UPDATE shop_subscriptions
              SET status = $2,
                  trial_started_at = COALESCE(trial_started_at, $3),
                  trial_ends_at = $4,
                  updated_at = $3
            WHERE shop_id = $1
        RETURNING shop_id AS "shopId", status, trial_started_at AS "trialStartedAt",
                  trial_ends_at AS "trialEndsAt",
                  current_period_started_at AS "periodStartedAt",
                  current_period_ends_at AS "periodEndsAt",
                  created_at AS "createdAt", updated_at AS "updatedAt"`,
          [shopId, status, updatedAt, trialEndsAt]
        );
        if (!result.rows[0]) return null;
        const row = result.rows[0];
        const plan = await client.query(
          `SELECT sp.name AS "planName"
             FROM shop_subscriptions ss
             JOIN subscription_plans sp ON sp.id = ss.plan_id
            WHERE ss.shop_id = $1`,
          [shopId]
        );
        return toSubscription({ ...row, planName: plan.rows[0]?.planName });
      });
    },

    async setSubscriptionPlan({ shopId, planName, status = 'ACTIVE', reason, actorId, updatedAt }) {
      if (typeof shopId !== 'string' || !shopId
          || typeof planName !== 'string' || !planName
          || status !== 'ACTIVE'
          || typeof reason !== 'string' || !reason.trim()
          || typeof actorId !== 'string' || !actorId
          || !Number.isFinite(new Date(updatedAt).getTime())) {
        throw repositoryError('SUBSCRIPTION_OVERRIDE_INVALID', 'Subscription plan override details are invalid.');
      }

      if (!usePostgres) {
        return local(async () => {
          const store = await readStore();
          const plan = store.plans[planName];
          if (!plan) throw repositoryError('SUBSCRIPTION_PLAN_NOT_FOUND', 'Subscription plan was not found.');
          const previous = store.subscriptions[shopId] || null;
          const next = {
            ...(previous || {}),
            shopId,
            planName,
            status,
            periodStartedAt: updatedAt,
            periodEndsAt: periodEnd(updatedAt, plan.durationDays),
            createdAt: previous?.createdAt || updatedAt,
            updatedAt
          };
          store.subscriptions[shopId] = next;
          if (store.shops[shopId]) {
            store.shops[shopId] = {
              ...store.shops[shopId],
              subscription_plan: planName,
              subscription_status: 'active',
              trial_days_left: 0,
              updated_at: updatedAt
            };
          }
          store.subscriptionAuditLogs.push({
            id: randomUUID(),
            shopId,
            actorType: 'platform_admin',
            actorId,
            action: 'PLAN_OVERRIDE',
            reason: reason.trim(),
            details: {
              previousPlanName: previous?.planName || null,
              previousStatus: previous?.status || null,
              planName,
              status
            },
            createdAt: updatedAt
          });
          await writeStore(store);
          return { ...next };
        });
      }

      if (useSupabase) {
        const { data, error } = await supabase.rpc('set_shop_subscription_plan', {
          p_shop_id: shopId,
          p_plan_name: planName,
          p_status: status,
          p_actor_id: actorId,
          p_reason: reason.trim(),
          p_updated_at: updatedAt
        });
        throwSupabaseError(error, 'plan override');
        return toSubscription(Array.isArray(data) ? data[0] : data);
      }

      return transaction(async client => {
        const shopResult = await client.query(
          'SELECT id FROM shops WHERE id = $1 FOR UPDATE',
          [shopId]
        );
        if (!shopResult.rows[0]) {
          throw repositoryError('SHOP_NOT_FOUND', 'Shop was not found.');
        }
        const planResult = await client.query(
          `SELECT id, name, duration_days
             FROM subscription_plans
            WHERE name = $1
            FOR SHARE`,
          [planName]
        );
        const plan = planResult.rows[0];
        if (!plan) throw repositoryError('SUBSCRIPTION_PLAN_NOT_FOUND', 'Subscription plan was not found.');
        const currentResult = await client.query(
          `SELECT ss.status, sp.name AS "planName"
             FROM shop_subscriptions ss
             JOIN subscription_plans sp ON sp.id = ss.plan_id
            WHERE ss.shop_id = $1
            FOR UPDATE OF ss`,
          [shopId]
        );
        const previous = currentResult.rows[0] || null;
        const startedAt = updatedAt;
        const endsAt = periodEnd(startedAt, plan.duration_days);
        const savedResult = previous
          ? await client.query(
            `UPDATE shop_subscriptions
                SET plan_id = $2, status = $3,
                    current_period_started_at = $4, current_period_ends_at = $5,
                    updated_by = $6, updated_at = $4
              WHERE shop_id = $1
          RETURNING shop_id AS "shopId", status,
                    trial_started_at AS "trialStartedAt", trial_ends_at AS "trialEndsAt",
                    current_period_started_at AS "periodStartedAt",
                    current_period_ends_at AS "periodEndsAt",
                    created_at AS "createdAt", updated_at AS "updatedAt"`,
            [shopId, plan.id, status, startedAt, endsAt, actorId]
          )
          : await client.query(
            `INSERT INTO shop_subscriptions
               (id, shop_id, plan_id, status, current_period_started_at,
                current_period_ends_at, updated_by, created_at, updated_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $5, $5)
         RETURNING shop_id AS "shopId", status,
                   trial_started_at AS "trialStartedAt", trial_ends_at AS "trialEndsAt",
                   current_period_started_at AS "periodStartedAt",
                   current_period_ends_at AS "periodEndsAt",
                   created_at AS "createdAt", updated_at AS "updatedAt"`,
            [randomUUID(), shopId, plan.id, status, startedAt, endsAt, actorId]
          );
        await client.query(
          `UPDATE shops
              SET subscription_plan = $2, subscription_status = 'active',
                  trial_days_left = 0, updated_at = $3
            WHERE id = $1`,
          [shopId, planName, updatedAt]
        );
        await client.query(
          `INSERT INTO subscription_audit_logs
             (id, shop_id, actor_type, actor_id, action, reason, details, created_at)
           VALUES ($1, $2, 'platform_admin', $3, 'PLAN_OVERRIDE', $4, $5::jsonb, $6)`,
          [
            randomUUID(), shopId, actorId, reason.trim(),
            JSON.stringify({
              previousPlanName: previous?.planName || null,
              previousStatus: previous?.status || null,
              planName,
              status
            }),
            updatedAt
          ]
        );
        return toSubscription({ ...savedResult.rows[0], planName });
      });
    },

    async reserveQuota(input) {
      if (!usePostgres) {
        return local(async () => {
          const store = await readStore();
          const key = reservationKey(input);
          const previous = store.reservations.find(item => reservationKey(item) === key);
          if (previous) {
            if (previous.quantity !== input.quantity) {
              return { allowed: false, reason: 'idempotency_conflict' };
            }
            if (previous.reservationStatus === 'RELEASED') {
              return { allowed: false, reason: 'reservation_released' };
            }
            return { ...previous, used: localUsage(store, input), alreadyReserved: true };
          }
          if (!input.eligible) {
            return { allowed: false, reason: 'subscription_inactive', status: input.status };
          }
          const used = localUsage(store, input);
          if (input.limit != null && used + input.quantity > input.limit) {
            return { allowed: false, reason: 'quota_exceeded', used, limit: input.limit };
          }
          const reservation = {
            allowed: true,
            reservationId: input.reservationId,
            shopId: input.shopId,
            quotaType: input.quotaType,
            scopeKey: input.scopeKey,
            idempotencyKey: input.idempotencyKey,
            quantity: input.quantity,
            used: used + input.quantity,
            limit: input.limit,
            reservationStatus: 'RESERVED'
          };
          store.reservations.push(reservation);
          await writeStore(store);
          return reservation;
        });
      }
      if (useSupabase) {
        const { data, error } = await supabase.rpc('reserve_subscription_quota', {
          p_shop_id: input.shopId,
          p_quota_type: input.quotaType,
          p_scope_key: input.scopeKey,
          p_quantity: input.quantity,
          p_idempotency_key: input.idempotencyKey,
          p_reservation_id: input.reservationId,
          p_limit: input.limit,
          p_eligible: input.eligible,
          p_status: input.status,
          p_now: input.now
        });
        throwSupabaseError(error, 'quota reservation');
        if (!data || typeof data !== 'object') {
          throw new Error('Subscription quota reservation returned an invalid response.');
        }
        return data;
      }
      return transaction(async client => {
        const lockKey = JSON.stringify([input.shopId, input.quotaType, input.scopeKey]);
        await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [lockKey]);
        const existing = await client.query(
          `SELECT id, shop_id, quota_type, scope_key, idempotency_key, reference_id,
                  quantity, status
             FROM subscription_usage
            WHERE shop_id = $1 AND quota_type = $2 AND scope_key = $3 AND idempotency_key = $4
            FOR UPDATE`,
          [input.shopId, input.quotaType, input.scopeKey, input.idempotencyKey]
        );
        if (existing.rows[0]) {
          const row = existing.rows[0];
          if (Number(row.quantity) !== input.quantity) {
            return { allowed: false, reason: 'idempotency_conflict' };
          }
          if (row.status === 'released') {
            return { allowed: false, reason: 'reservation_released' };
          }
          const usage = await client.query(
            `SELECT COALESCE(SUM(quantity), 0) AS used
               FROM subscription_usage
              WHERE shop_id = $1 AND quota_type = $2 AND scope_key = $3
                AND status IN ('reserved', 'completed')`,
            [input.shopId, input.quotaType, input.scopeKey]
          );
          return {
            ...mapUsageRow(row, { used: Number(usage.rows[0].used), limit: input.limit }),
            alreadyReserved: true
          };
        }
        if (!input.eligible) {
          return { allowed: false, reason: 'subscription_inactive', status: input.status };
        }
        const usage = await client.query(
          `SELECT COALESCE(SUM(quantity), 0) AS used
             FROM subscription_usage
            WHERE shop_id = $1 AND quota_type = $2 AND scope_key = $3
              AND status IN ('reserved', 'completed')`,
          [input.shopId, input.quotaType, input.scopeKey]
        );
        const used = Number(usage.rows[0].used);
        if (input.limit != null && used + input.quantity > input.limit) {
          return { allowed: false, reason: 'quota_exceeded', used, limit: input.limit };
        }
        const inserted = await client.query(
          `INSERT INTO subscription_usage
             (id, shop_id, quota_type, scope_key, idempotency_key, reference_id,
              quantity, status, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, 'reserved', $8, $8)
           RETURNING id, shop_id, quota_type, scope_key, idempotency_key, reference_id,
                     quantity, status`,
          [
            randomUUID(), input.shopId, input.quotaType, input.scopeKey,
            input.idempotencyKey, input.reservationId, input.quantity, input.now
          ]
        );
        return mapUsageRow(inserted.rows[0], { used: used + input.quantity, limit: input.limit });
      });
    },

    async commitQuotaReservation({ shopId, reservationId, now }) {
      if (!usePostgres) {
        return local(async () => {
          const store = await readStore();
          const reservation = store.reservations.find(item =>
            item.shopId === shopId && item.reservationId === reservationId
          );
          if (!reservation) return { committed: false };
          if (reservation.reservationStatus === 'COMMITTED') {
            return { committed: true, alreadyCommitted: true };
          }
          if (reservation.reservationStatus !== 'RESERVED') return { committed: false };
          reservation.reservationStatus = 'COMMITTED';
          reservation.updatedAt = now;
          await writeStore(store);
          return { committed: true, alreadyCommitted: false };
        });
      }
      if (useSupabase) {
        const { data, error } = await supabase.rpc('commit_subscription_quota', {
          p_shop_id: shopId,
          p_reservation_id: reservationId,
          p_now: now
        });
        throwSupabaseError(error, 'quota commit');
        if (!data || typeof data !== 'object') {
          throw new Error('Subscription quota commit returned an invalid response.');
        }
        return data;
      }
      return transaction(async client => {
        const result = await client.query(
          `SELECT id, status
             FROM subscription_usage
            WHERE shop_id = $1 AND reference_id = $2 AND status IN ('reserved', 'completed')
            ORDER BY created_at
            LIMIT 1
            FOR UPDATE`,
          [shopId, reservationId]
        );
        const row = result.rows[0];
        if (!row) return { committed: false };
        if (row.status === 'completed') return { committed: true, alreadyCommitted: true };
        await client.query(
          `UPDATE subscription_usage SET status = 'completed', updated_at = $2 WHERE id = $1`,
          [row.id, now]
        );
        return { committed: true, alreadyCommitted: false };
      });
    },

    async releaseQuotaReservation({ shopId, reservationId, now }) {
      if (!usePostgres) {
        return local(async () => {
          const store = await readStore();
          const reservation = store.reservations.find(item =>
            item.shopId === shopId && item.reservationId === reservationId
          );
          if (!reservation || reservation.reservationStatus !== 'RESERVED') {
            return { released: false };
          }
          reservation.reservationStatus = 'RELEASED';
          reservation.updatedAt = now;
          await writeStore(store);
          return { released: true };
        });
      }
      if (useSupabase) {
        const { data, error } = await supabase.rpc('release_subscription_quota', {
          p_shop_id: shopId,
          p_reservation_id: reservationId,
          p_now: now
        });
        throwSupabaseError(error, 'quota release');
        if (!data || typeof data !== 'object') {
          throw new Error('Subscription quota release returned an invalid response.');
        }
        return data;
      }
      return transaction(async client => {
        const result = await client.query(
          `SELECT id
             FROM subscription_usage
            WHERE shop_id = $1 AND reference_id = $2 AND status = 'reserved'
            ORDER BY created_at
            LIMIT 1
            FOR UPDATE`,
          [shopId, reservationId]
        );
        if (!result.rows[0]) return { released: false };
        await client.query(
          `UPDATE subscription_usage SET status = 'released', updated_at = $2 WHERE id = $1`,
          [result.rows[0].id, now]
        );
        return { released: true };
      });
    }
  });
}
