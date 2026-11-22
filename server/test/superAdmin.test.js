import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import { activeSuperAdminSessions } from '../middleware/platformAdmin.js';
import superAdminRoutes, { serializePlatformOrder, serializePlatformShop } from '../routes/superAdmin.js';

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

  const overview = await fetch(`${baseUrl}/overview`, {
    headers: { Authorization: `Bearer ${sessionToken}` }
  });
  assert.equal(overview.status, 200);

  const logout = await fetch(`${baseUrl}/logout`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${sessionToken}` }
  });
  assert.equal(logout.status, 200);

  const afterLogout = await fetch(`${baseUrl}/overview`, {
    headers: { Authorization: `Bearer ${sessionToken}` }
  });
  assert.equal(afterLogout.status, 401);
});
