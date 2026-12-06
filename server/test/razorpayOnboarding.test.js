import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import crypto from 'node:crypto';
import authRouter from '../routes/auth.js';
import { createPaymentsRouter } from '../routes/payments.js';
import { createPaymentService } from '../services/payments/paymentService.js';
import { paymentRepository } from '../services/payments/paymentRepository.js';
import { verifyRazorpayWebhookSignature } from '../services/payments/razorpayProvider.js';

function createTestServer(paymentService) {
  const app = express();
  app.use(express.json());
  app.use('/api/auth', authRouter);
  app.use('/api/payments', createPaymentsRouter(paymentService));
  const srv = http.createServer(app);
  return new Promise((resolve) => {
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      resolve({ server: srv, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

test('shop Razorpay onboarding masks secrets, isolates shops, and verifies webhook readiness', async () => {
  const provider = {
    async testConnection({ keyId }) {
      return keyId.startsWith('rzp_test_')
        ? { connected: true, status: 'connected', message: 'Connected' }
        : { connected: false, status: 'invalid_credentials', message: 'Invalid' };
    }
  };
  const service = createPaymentService({ repository: paymentRepository, provider });
  const { server, baseUrl } = await createTestServer(service);

  try {
    const suffix = Date.now().toString(36);
    const regA = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ shop_name: `PayShop A ${suffix}`, owner_name: 'Owner A', email: `paya_${suffix}@test.com`, phone: '9111111101', password: `Pass!${suffix}9A` })
    });
    const regAJson = await regA.json();
    assert.equal(regA.status, 201, JSON.stringify(regAJson));
    const tokenA = regAJson.data.session_token;
    const shopAId = regAJson.data.shop.id;

    const regB = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ shop_name: `PayShop B ${suffix}`, owner_name: 'Owner B', email: `payb_${suffix}@test.com`, phone: '9222222202', password: `Pass!${suffix}9B` })
    });
    const regBJson = await regB.json();
    assert.equal(regB.status, 201, JSON.stringify(regBJson));
    const tokenB = regBJson.data.session_token;

    // Save Shop A Test credentials
    const saveRes = await fetch(`${baseUrl}/api/payments/admin/config`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        active_mode: 'test',
        mode: 'test',
        key_id: 'rzp_test_shopA12345',
        key_secret: 'super_secret_key_A',
        webhook_secret: 'wh_secret_A'
      })
    });
    const saveJson = await saveRes.json();
    assert.equal(saveRes.status, 200);
    assert.equal(saveJson.data.config.test.has_key_secret, true);
    assert.equal(saveJson.data.config.test.key_secret, undefined);
    assert.ok(!JSON.stringify(saveJson).includes('super_secret_key_A'));
    assert.ok(!JSON.stringify(saveJson).includes('wh_secret_A'));

    // Shop B must not see Shop A's credentials
    const getB = await fetch(`${baseUrl}/api/payments/admin/config`, {
      headers: { Authorization: `Bearer ${tokenB}` }
    });
    const getBJson = await getB.json();
    assert.equal(getBJson.data.config.test.key_id, '');
    assert.equal(getBJson.data.config.test.has_key_secret, false);

    // Test Connection on Shop A
    const testRes = await fetch(`${baseUrl}/api/payments/admin/test-connection`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'test' })
    });
    assert.equal(testRes.status, 200);

    // Webhook status & readiness check
    const whRes = await fetch(`${baseUrl}/api/payments/admin/webhook-status`, {
      headers: { Authorization: `Bearer ${tokenA}` }
    });
    const whJson = await whRes.json();
    assert.equal(whRes.status, 200);
    assert.ok(whJson.data.webhook_url.endsWith(`/api/webhooks/razorpay/${shopAId}`));
    assert.equal(whJson.data.webhook_secret_configured, true);
    assert.equal(whJson.data.gateway_connected, true);

    const checkRes = await fetch(`${baseUrl}/api/payments/admin/test-webhook-check`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    });
    const checkJson = await checkRes.json();
    assert.equal(checkJson.data.checks.keys_connected, true);
    assert.equal(checkJson.data.checks.webhook_secret_saved, true);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('webhook HMAC verification rejects tampered body or wrong secret', () => {
  const raw = Buffer.from(JSON.stringify({ event: 'payment.captured', payload: {} }), 'utf8');
  const validSig = crypto.createHmac('sha256', 'wh_secret_A').update(raw).digest('hex');
  assert.equal(verifyRazorpayWebhookSignature(raw, validSig, 'wh_secret_A'), true);
  assert.equal(verifyRazorpayWebhookSignature(raw, validSig, 'wrong_secret'), false);
  assert.equal(verifyRazorpayWebhookSignature(Buffer.from('tampered'), validSig, 'wh_secret_A'), false);
});
