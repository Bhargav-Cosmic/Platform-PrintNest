import test from 'node:test';
import assert from 'node:assert/strict';
import { createSubscriptionRepository } from '../services/subscriptions/subscriptionRepository.js';

function fakeFs() {
  const files = new Map();
  return {
    files,
    async readFile(filePath) {
      if (!files.has(filePath)) {
        const error = new Error('not found');
        error.code = 'ENOENT';
        throw error;
      }
      return files.get(filePath);
    },
    async mkdir() {},
    async writeFile(filePath, contents) {
      files.set(filePath, contents);
    },
    async rename(from, to) {
      if (!files.has(from)) throw new Error('missing temporary file');
      files.set(to, files.get(from));
      files.delete(from);
    },
    async unlink(filePath) {
      files.delete(filePath);
    }
  };
}

function checkoutRecord(overrides = {}) {
  return {
    shopId: 'shop-a',
    planName: 'Growth',
    amountPaise: 24900,
    currency: 'INR',
    provider: 'razorpay',
    providerOrderId: 'order-a',
    createdAt: '2026-11-30T06:00:00.000Z',
    ...overrides
  };
}

function paymentInput(overrides = {}) {
  return {
    shopId: 'shop-a',
    planName: 'Growth',
    provider: 'razorpay',
    providerOrderId: 'order-a',
    providerPaymentId: 'payment-a',
    amountPaise: 24900,
    currency: 'INR',
    paidAt: '2026-11-30T06:00:00.000Z',
    ...overrides
  };
}

async function localFixture() {
  const fs = fakeFs();
  const repository = createSubscriptionRepository({
    mode: 'local',
    filePath: 'C:\\virtual\\subscriptions.json',
    fs
  });
  await repository.createSubscription({
    shopId: 'shop-a',
    planName: 'Starter',
    status: 'TRIALING',
    trialStartedAt: '2026-11-27T06:00:00.000Z',
    trialEndsAt: '2026-11-30T06:00:00.000Z',
    periodStartedAt: null,
    periodEndsAt: null,
    createdAt: '2026-11-27T06:00:00.000Z',
    updatedAt: '2026-11-27T06:00:00.000Z'
  });
  const state = localState(fs);
  state.shops = {
    'shop-a': {
      subscription_plan: 'Starter',
      subscription_status: 'trial',
      trial_days_left: 2,
      trial_started_at: '2026-11-27T06:00:00.000Z',
      trial_ends_at: '2026-11-30T06:00:00.000Z'
    }
  };
  fs.files.set('C:\\virtual\\subscriptions.json', JSON.stringify(state));
  return { repository, fs };
}

function localState(fs) {
  return JSON.parse(fs.files.get('C:\\virtual\\subscriptions.json'));
}

test('local JSON persists checkout association and atomically activates the current plan idempotently', async () => {
  const { repository, fs } = await localFixture();
  const plan = await repository.getPlan('Growth');
  assert.deepEqual(
    { name: plan.name, priceMonthly: plan.priceMonthly, durationDays: plan.durationDays },
    { name: 'Growth', priceMonthly: 249, durationDays: 30 }
  );
  assert.deepEqual(plan.allowedAgentTypes, ['A', 'B']);
  assert.ok(plan.allowedAgentMethods.includes('agent:heartbeat'));
  await repository.createCheckoutOrder(checkoutRecord());
  assert.deepEqual(
    await repository.getCheckoutOrderByProviderOrderId('order-a'),
    checkoutRecord()
  );

  assert.deepEqual(
    await repository.activateSubscriptionFromPayment(paymentInput()),
    { alreadyProcessed: false }
  );
  assert.deepEqual(
    await repository.activateSubscriptionFromPayment(paymentInput()),
    { alreadyProcessed: true }
  );

  const state = localState(fs);
  assert.equal(state.subscriptionPayments[0].status, 'captured');
  assert.equal(state.subscriptionPayments[0].providerPaymentId, 'payment-a');
  assert.equal(state.subscriptions['shop-a'].planName, 'Growth');
  assert.equal(state.subscriptions['shop-a'].status, 'ACTIVE');
  assert.equal(state.subscriptions['shop-a'].periodStartedAt, '2026-11-30T06:00:00.000Z');
  assert.equal(state.subscriptions['shop-a'].periodEndsAt, '2026-12-30T06:00:00.000Z');
  assert.deepEqual(state.shops['shop-a'], {
    subscription_plan: 'Growth',
    subscription_status: 'active',
    trial_days_left: 0,
    trial_started_at: '2026-11-27T06:00:00.000Z',
    trial_ends_at: '2026-11-30T06:00:00.000Z'
  });
  assert.equal(state.subscriptionPayments.length, 1);
});

test('subscription renewal preserves remaining time on an active billing period', async () => {
  const { repository, fs } = await localFixture();
  const state = localState(fs);
  state.subscriptions['shop-a'] = {
    ...state.subscriptions['shop-a'],
    status: 'ACTIVE',
    periodStartedAt: '2026-11-01T06:00:00.000Z',
    periodEndsAt: '2026-12-10T06:00:00.000Z'
  };
  fs.files.set('C:\\virtual\\subscriptions.json', JSON.stringify(state));
  await repository.createCheckoutOrder(checkoutRecord());

  await repository.activateSubscriptionFromPayment(paymentInput());

  const renewed = localState(fs).subscriptions['shop-a'];
  assert.equal(renewed.periodStartedAt, '2026-12-10T06:00:00.000Z');
  assert.equal(renewed.periodEndsAt, '2027-01-09T06:00:00.000Z');
});

test('local plan catalog returns the shared shape and preserves plan IDs on upsert', async () => {
  const { repository, fs } = await localFixture();
  const starter = await repository.getPlan('Starter');
  for (const field of [
    'priceMonthly', 'maxOrders', 'maxPrinters', 'maxPrintPages', 'durationDays',
    'trialDays', 'maxStaffAccounts', 'storageAllowanceBytes', 'allowedAgentTypes',
    'capabilities', 'allowedAgentMethods', 'commissionRate', 'isActive'
  ]) {
    assert.ok(Object.hasOwn(starter, field), `missing ${field}`);
  }
  const catalog = await repository.listPlans();
  assert.equal(catalog.length, 4);

  const created = await repository.upsertPlan({
    name: 'Custom',
    priceMonthly: 175,
    maxOrders: 100,
    maxPrinters: 4,
    maxPrintPages: null,
    durationDays: 30,
    trialDays: 0,
    maxStaffAccounts: 2,
    storageAllowanceBytes: 500000,
    allowedAgentTypes: ['A'],
    capabilities: { orderProcessing: true, printerManagement: false, agentAccess: true },
    allowedAgentMethods: ['agent:heartbeat'],
    commissionRate: 0.05,
    isActive: true
  });
  const changed = await repository.upsertPlan({
    ...created,
    id: 'attempted-id-replacement',
    priceMonthly: 199
  });
  assert.equal(changed.id, created.id);
  assert.equal(changed.priceMonthly, 199);
  assert.equal(localState(fs).plans.Custom.id, created.id);
  await repository.upsertPlan({ ...starter, isActive: false });
  assert.equal((await repository.getPlan('Starter')).isActive, false);
});

test('local plan upsert reports filesystem persistence errors explicitly', async () => {
  const { repository, fs } = await localFixture();
  fs.writeFile = async () => { throw new Error('disk failure'); };
  await assert.rejects(
    repository.upsertPlan({
      name: 'WriteFail',
      priceMonthly: 10,
      durationDays: 30,
      capabilities: {},
      allowedAgentMethods: [],
      allowedAgentTypes: []
    }),
    error => error.code === 'SUBSCRIPTION_PLAN_PERSISTENCE_ERROR'
  );
});

test('local platform plan overrides update the subscription and persist an audit reason', async () => {
  const { repository, fs } = await localFixture();
  const updated = await repository.setSubscriptionPlan({
    shopId: 'shop-a',
    planName: 'Growth',
    status: 'ACTIVE',
    reason: 'Approved contract upgrade',
    actorId: 'admin@example.test',
    updatedAt: '2026-11-30T06:00:00.000Z'
  });

  assert.equal(updated.planName, 'Growth');
  assert.equal(updated.status, 'ACTIVE');
  assert.equal(updated.periodEndsAt, '2026-12-30T06:00:00.000Z');
  const state = localState(fs);
  assert.equal(state.subscriptionAuditLogs.length, 1);
  assert.equal(state.subscriptionAuditLogs[0].reason, 'Approved contract upgrade');
  assert.equal(state.subscriptionAuditLogs[0].actorId, 'admin@example.test');
});

test('local activation rejects unassociated or mismatched orders without mutating payment or subscription', async () => {
  const { repository, fs } = await localFixture();
  await repository.createCheckoutOrder(checkoutRecord());

  await assert.rejects(
    repository.activateSubscriptionFromPayment(paymentInput({ amountPaise: 1 })),
    error => error.code === 'SUBSCRIPTION_PAYMENT_MISMATCH'
  );
  await assert.rejects(
    repository.activateSubscriptionFromPayment(paymentInput({ shopId: 'shop-b' })),
    error => error.code === 'SUBSCRIPTION_PAYMENT_MISMATCH'
  );
  assert.equal(localState(fs).subscriptionPayments[0].status, 'pending');
  assert.equal(localState(fs).subscriptions['shop-a'].status, 'TRIALING');
});

test('local webhook event and captured or failed payment updates are atomic and idempotent', async () => {
  const { repository, fs } = await localFixture();
  await repository.createCheckoutOrder(checkoutRecord());
  const capturedEvent = {
    eventId: 'evt-captured',
    eventType: 'payment.captured',
    paymentStatus: 'captured',
    ...paymentInput(),
    receivedAt: '2026-11-30T06:01:00.000Z'
  };
  assert.deepEqual(
    await repository.processSubscriptionWebhookEvent(capturedEvent),
    { alreadyProcessed: false }
  );
  assert.deepEqual(
    await repository.processSubscriptionWebhookEvent(capturedEvent),
    { alreadyProcessed: true }
  );
  assert.equal(localState(fs).subscriptions['shop-a'].status, 'ACTIVE');
  assert.equal(localState(fs).shops['shop-a'].subscription_status, 'active');
  assert.equal(localState(fs).shops['shop-a'].trial_days_left, 0);

  const otherFixture = await localFixture();
  await otherFixture.repository.createCheckoutOrder(checkoutRecord());
  const failedEvent = {
    ...capturedEvent,
    eventId: 'evt-failed',
    eventType: 'payment.failed',
    paymentStatus: 'failed',
    providerPaymentId: 'payment-failed'
  };
  assert.deepEqual(
    await otherFixture.repository.processSubscriptionWebhookEvent(failedEvent),
    { alreadyProcessed: false }
  );
  const failedState = localState(otherFixture.fs);
  assert.equal(failedState.subscriptionPayments[0].status, 'failed');
  assert.equal(failedState.subscriptions['shop-a'].status, 'TRIALING');
  assert.equal(failedState.subscriptions['shop-a'].periodStartedAt, null);
  assert.equal(failedState.subscriptions['shop-a'].periodEndsAt, null);
  assert.equal(failedState.shops['shop-a'].subscription_status, 'trial');
  assert.equal(failedState.shops['shop-a'].trial_days_left, 2);
  assert.equal(failedState.webhookEvents.length, 1);
});

test('local webhook rejects a different payment ID for an already captured checkout', async () => {
  const { repository, fs } = await localFixture();
  await repository.createCheckoutOrder(checkoutRecord());
  const capturedEvent = {
    eventId: 'evt-captured',
    eventType: 'payment.captured',
    paymentStatus: 'captured',
    ...paymentInput(),
    receivedAt: '2026-11-30T06:01:00.000Z'
  };
  await repository.processSubscriptionWebhookEvent(capturedEvent);

  await assert.rejects(
    repository.processSubscriptionWebhookEvent({
      ...capturedEvent,
      eventId: 'evt-conflicting',
      eventType: 'payment.failed',
      paymentStatus: 'failed',
      providerPaymentId: 'payment-different'
    }),
    error => error.code === 'SUBSCRIPTION_PAYMENT_CONFLICT'
  );
  assert.equal(localState(fs).subscriptionPayments[0].providerPaymentId, 'payment-a');
  assert.equal(localState(fs).webhookEvents.length, 1);
});

test('PostgreSQL activation runs all payment and subscription writes in one transaction', async () => {
  const statements = [];
  const client = {
    async query(sql, values = []) {
      statements.push({ sql, values });
      if (sql.includes('FROM subscription_payments') && sql.includes('FOR UPDATE')) {
        if (sql.includes('provider_payment_id = $1')) return { rows: [] };
        return { rows: [{
          id: 'pay-row',
          shopId: 'shop-a',
          subscriptionId: 'subscription-a',
          planId: 'plan-growth',
          planName: 'Growth',
          provider: 'razorpay',
          providerOrderId: 'order-a',
          providerPaymentId: null,
          amountPaise: '24900',
          currency: 'INR',
          paymentStatus: 'pending',
          paymentRowId: 'pay-row'
        }] };
      }
      if (sql.includes('FROM shop_subscriptions') && sql.includes('FOR UPDATE')) {
        return { rows: [{ id: 'subscription-a', shop_id: 'shop-a' }] };
      }
      if (sql.includes('FROM subscription_plans')) {
        return { rows: [{ name: 'Growth', duration_days: 30 }] };
      }
      return { rows: [] };
    },
    release() {}
  };
  const repository = createSubscriptionRepository({
    mode: 'postgres',
    pool: { async connect() { return client; } }
  });

  assert.deepEqual(
    await repository.activateSubscriptionFromPayment(paymentInput()),
    { alreadyProcessed: false }
  );
  assert.equal(statements[0].sql, 'BEGIN');
  assert.equal(statements.at(-1).sql, 'COMMIT');
  assert.ok(statements.some(({ sql, values }) =>
    sql.includes('UPDATE subscription_payments') && values.includes('payment-a')
  ));
  assert.ok(statements.some(({ sql, values }) =>
    sql.includes('UPDATE shop_subscriptions') && values.includes('shop-a')
  ));
  assert.ok(statements.some(({ sql, values }) =>
    sql.includes('UPDATE shops') && values.includes('shop-a')
      && values.includes('Growth') && /trial_days_left\s*=\s*0/i.test(sql)
  ));
});

test('PostgreSQL plan upsert uses a transaction and retains the existing plan ID', async () => {
  const statements = [];
  const client = {
    async query(sql, values = []) {
      statements.push({ sql, values });
      if (sql.includes('SELECT id FROM subscription_plans')) {
        return { rows: [{ id: 'plan-growth-original' }] };
      }
      if (sql.includes('INSERT INTO subscription_plans')) {
        return { rows: [{
          id: values[0],
          name: values[1],
          price_monthly: values[2],
          duration_days: values[3],
          trial_days: values[4],
          max_print_pages: values[5],
          max_orders: values[6],
          max_printers: values[7],
          max_staff_accounts: values[8],
          storage_allowance_bytes: values[9],
          allowed_agent_methods: JSON.parse(values[10]),
          features: JSON.parse(values[11]),
          services_enabled: values[12],
          is_active: values[13]
        }] };
      }
      return { rows: [] };
    },
    release() {}
  };
  const repository = createSubscriptionRepository({
    mode: 'postgres',
    pool: { async connect() { return client; } }
  });

  const saved = await repository.upsertPlan({
    id: 'replacement-id',
    name: 'Growth',
    priceMonthly: 299,
    durationDays: 30,
    trialDays: 0,
    capabilities: { orderProcessing: true, printerManagement: true },
    allowedAgentMethods: ['agent:heartbeat'],
    allowedAgentTypes: [],
    commissionRate: 0.1,
    isActive: true
  });
  assert.equal(saved.id, 'plan-growth-original');
  assert.equal(saved.priceMonthly, 299);
  assert.equal(statements[0].sql, 'BEGIN');
  assert.equal(statements.at(-1).sql, 'COMMIT');
  const insert = statements.find(({ sql }) => sql.includes('INSERT INTO subscription_plans'));
  assert.equal(insert.values[0], 'plan-growth-original');
  assert.doesNotMatch(insert.sql, /id\s*=\s*EXCLUDED\.id/i);
});

test('Supabase captured activation and webhook processing use only atomic RPCs', async () => {
  const calls = [];
  const supabase = {
    async rpc(name, args) {
      calls.push({ name, args });
      if (name === 'upsert_subscription_plan') {
        return {
          data: {
            id: 'plan-new',
            name: 'Catalog',
            price_monthly: 140,
            duration_days: 30,
            trial_days: 3,
            max_orders: null,
            max_printers: null,
            max_print_pages: null,
            max_staff_accounts: null,
            storage_allowance_bytes: null,
            allowed_agent_methods: [],
            features: { commissionRate: 0 },
            services_enabled: true,
            is_active: true
          },
          error: null
        };
      }
      return { data: { alreadyProcessed: false }, error: null };
    }
  };
  const repository = createSubscriptionRepository({ mode: 'supabase', supabase });

  await repository.activateSubscriptionFromPayment(paymentInput());
  await repository.processSubscriptionWebhookEvent({
    eventId: 'evt-1',
    eventType: 'payment.failed',
    paymentStatus: 'failed',
    ...paymentInput()
  });
  const savedPlan = await repository.upsertPlan({
    name: 'Catalog',
    priceMonthly: 140,
    durationDays: 30,
    capabilities: {},
    allowedAgentMethods: [],
    allowedAgentTypes: []
  });
  assert.equal(savedPlan.id, 'plan-new');

  assert.deepEqual(calls.map(call => call.name), [
    'activate_subscription_from_payment',
    'process_subscription_webhook_event',
    'upsert_subscription_plan'
  ]);
  assert.equal(calls[0].args.p_shop_id, 'shop-a');
  assert.equal(calls[0].args.p_amount_paise, 24900);
  assert.equal(calls[1].args.p_event_id, 'evt-1');
  assert.equal(calls[1].args.p_event_type, 'payment.failed');
  assert.equal(calls[2].args.p_plan.name, 'Catalog');
});
