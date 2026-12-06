import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import { activeSuperAdminSessions } from '../middleware/platformAdmin.js';
import superAdminRoutes, {
  isSubscriptionSchemaMissing,
  loadPlatformSubscriptionOverview,
  serializePlatformOrder,
  serializePlatformShop
} from '../routes/superAdmin.js';

test('missing subscription tables are recognized without masking unrelated database errors', () => {
  assert.equal(isSubscriptionSchemaMissing({
    code: '42P01',
    message: 'relation "shop_subscriptions" does not exist'
  }), true);
  assert.equal(isSubscriptionSchemaMissing({
    code: 'PGRST205',
    message: 'Could not find the table public.subscription_plans in the schema cache'
  }), true);
  assert.equal(isSubscriptionSchemaMissing({
    code: '42P01',
    message: 'relation "orders" does not exist'
  }), false);
  assert.equal(isSubscriptionSchemaMissing({
    code: 'ECONNREFUSED',
    message: 'database connection refused'
  }), false);
});

test('platform overview reports missing subscription schema instead of showing legacy data as current', async () => {
  const shops = [{ id: 'shop-trial', subscription_plan: 'Growth', subscription_status: 'trial', trial_days_left: 2 }];
  const service = {
    async getSubscription() {
      const error = new Error('relation "shop_subscriptions" does not exist');
      error.code = '42P01';
      throw error;
    },
    async listPlans() {
      return [];
    }
  };

  await assert.rejects(
    loadPlatformSubscriptionOverview(shops, service),
    error => error.code === 'SUBSCRIPTION_SCHEMA_MISSING' && error.statusCode === 503
  );
});

test('platform overview still returns real database failures instead of hiding them', async () => {
  const service = {
    async getSubscription() {
      const error = new Error('database connection refused');
      error.code = 'ECONNREFUSED';
      throw error;
    },
    async listPlans() { return []; }
  };
  await assert.rejects(
    loadPlatformSubscriptionOverview([{ id: 'shop-1' }], service, []),
    error => error.code === 'ECONNREFUSED'
  );
});

test('platform shop details omit the print-agent credential', () => {
  const shop = { id: 'shop-1', name: 'Print Shop', agent_token: 'private-token' };

  assert.deepEqual(serializePlatformShop(shop), { id: 'shop-1', name: 'Print Shop' });
});

test('platform order summaries omit private file storage details and payment references', () => {
  const summary = serializePlatformOrder({
    id: 'order-1',
    customer_name: 'Customer',
    customer_phone: 'private-phone',
    type: 'print',
    files: [{ original_name: 'report.pdf', stored_name: 'private-name', storage_key: 'private-key' }],
    pricing_breakdown: { total_amount: 10 },
    payment: { method: 'upi', status: 'paid', transaction_id: 'private-reference' },
    status: 'ready',
    created_at: '2026-01-01T00:00:00.000Z'
  });

  assert.deepEqual(summary.files, [{ original_name: 'report.pdf' }]);
  assert.deepEqual(summary.payment, { method: 'upi', status: 'paid' });
  assert.equal('customer_phone' in summary, false);
});

test('platform admin login requires configured credentials and issues a scoped session', async (t) => {
  const previousToken = process.env.SUPER_ADMIN_TOKEN;
  const previousEmail = process.env.SUPER_ADMIN_EMAIL;
  const app = express();
  app.use(express.json());
  app.use('/api/super-admin', superAdminRoutes);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const baseUrl = `http://127.0.0.1:${server.address().port}/api/super-admin`;
  let sessionToken;

  t.after(async () => {
    if (sessionToken) activeSuperAdminSessions.delete(sessionToken);
    if (previousToken === undefined) delete process.env.SUPER_ADMIN_TOKEN;
    else process.env.SUPER_ADMIN_TOKEN = previousToken;
    if (previousEmail === undefined) delete process.env.SUPER_ADMIN_EMAIL;
    else process.env.SUPER_ADMIN_EMAIL = previousEmail;
    await new Promise((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
    });
  });

  delete process.env.SUPER_ADMIN_TOKEN;
  process.env.SUPER_ADMIN_EMAIL = 'ops@example.com';
  const unconfigured = await fetch(`${baseUrl}/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'ops@example.com', password: 'anything' })
  });
  assert.equal(unconfigured.status, 503);

  process.env.SUPER_ADMIN_TOKEN = 'a-long-test-only-platform-secret';
  const oldDemoPassword = await fetch(`${baseUrl}/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'ops@example.com', password: 'SuperAdmin@2026' })
  });
  assert.equal(oldDemoPassword.status, 401);

  const login = await fetch(`${baseUrl}/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'ops@example.com', password: process.env.SUPER_ADMIN_TOKEN })
  });
  assert.equal(login.status, 200);
  const loginBody = await login.json();
  sessionToken = loginBody.data.token;

  const paymentsOverview = await fetch(`${baseUrl}/payments/overview`, {
    headers: { Authorization: `Bearer ${sessionToken}` }
  });
  assert.equal(paymentsOverview.status, 200);
  const paymentsOverviewBody = await paymentsOverview.json();
  assert.equal(typeof paymentsOverviewBody.data.subscription_schema_ready, 'boolean');

  const logout = await fetch(`${baseUrl}/logout`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${sessionToken}` }
  });
  assert.equal(logout.status, 200);

  const afterLogout = await fetch(`${baseUrl}/payments/overview`, {
    headers: { Authorization: `Bearer ${sessionToken}` }
  });
  assert.equal(afterLogout.status, 401);
});
