import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import express from 'express';
import {
  bindCustomerToShop,
  getActiveSessionForPhone,
  parseShopTagFromText,
  verifyMetaSignature
} from '../services/whatsappService.js';
import { createWhatsAppWebhookRouter, createWhatsAppSessionRouter } from '../routes/whatsapp.js';

test('parseShopTagFromText extracts shop slug from pre-filled WhatsApp commands', () => {
  assert.equal(parseShopTagFromText('START SHOP bharath-xerox'), 'bharath-xerox');
  assert.equal(parseShopTagFromText('start shop Campus_Print_01!'), 'campus_print_01');
  assert.equal(parseShopTagFromText('SHOP: my-shop'), 'my-shop');
  assert.equal(parseShopTagFromText('PRINT smart-printing'), 'smart-printing');
  assert.equal(parseShopTagFromText('hello there'), null);
});

test('bindCustomerToShop binds customer phone to latest scanned shop', async () => {
  const phone = '919876543210';
  const s1 = await bindCustomerToShop(phone, { id: 'shop_1', slug: 'shop-one', name: 'Shop One' });
  const active1 = await getActiveSessionForPhone(phone);
  assert.equal(active1.session_token, s1.session_token);
  assert.equal(active1.shop_slug, 'shop-one');

  // Customer scans a second shop -> switches active session cleanly
  const s2 = await bindCustomerToShop(phone, { id: 'shop_2', slug: 'shop-two', name: 'Shop Two' });
  const active2 = await getActiveSessionForPhone(phone);
  assert.equal(active2.session_token, s2.session_token);
  assert.equal(active2.shop_slug, 'shop-two');
});

test('verifyMetaSignature validates X-Hub-Signature-256 HMAC correctly', () => {
  const secret = 'test_app_secret_123';
  const payload = Buffer.from(JSON.stringify({ object: 'whatsapp_business_account' }), 'utf8');
  const validSig = `sha256=${createHmac('sha256', secret).update(payload).digest('hex')}`;

  assert.equal(verifyMetaSignature(payload, validSig, secret), true);
  assert.equal(verifyMetaSignature(payload, 'sha256=deadbeef', secret), false);
});

test('WhatsApp webhook verification GET and session lookup respond accurately', async () => {
  process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN = 'verify_tok_test';
  const app = express();
  app.use('/api/webhooks', createWhatsAppWebhookRouter());
  app.use(express.json());
  app.use('/api/whatsapp', createWhatsAppSessionRouter());

  const server = app.listen(0);
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const okRes = await fetch(`${baseUrl}/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=verify_tok_test&hub.challenge=123456`);
    assert.equal(okRes.status, 200);
    assert.equal(await okRes.text(), '123456');

    const badRes = await fetch(`${baseUrl}/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=123456`);
    assert.equal(badRes.status, 403);

    const missingSession = await fetch(`${baseUrl}/api/whatsapp/session/wa_missing_token`);
    assert.equal(missingSession.status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
