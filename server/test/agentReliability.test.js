import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'http';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import os from 'os';

import agentRouter from '../routes/agent.js';
import adminRouter from '../routes/admin.js';
import { store } from '../data/store.js';
import { appendShopAgentLog, buildHonestDiagnosticsSummary, redactSensitiveText } from '../services/agentDiagnostics.js';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'printnest-srv-rel-'));
after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

test('Agent log redaction strips tokens, signed file links, and phone numbers', () => {
  const cleaned = redactSensitiveText('Token pn_agent_abcdef123456 Bearer secret_tok /api/files/1234567890abcdef1234567890abcdef phone 9876543210');
  assert.equal(cleaned.includes('pn_agent_'), false);
  assert.equal(cleaned.includes('secret_tok'), false);
  assert.equal(cleaned.includes('1234567890abcdef'), false);
  assert.equal(cleaned.includes('9876543210'), false);
});

test('Honest diagnostics never returns green PASS when SumatraPDF or physical printer fails', () => {
  const failingSumatra = buildHonestDiagnosticsSummary({
    agent_token: 'tok',
    agent_status: {
      connected: true,
      device_name: 'SHOP-PC',
      sumatra_health: { status: 'FAIL', error: 'SumatraPDF quarantined' },
      detected_printers: [{ name: 'EPSON L3150 Series', classification: 'physical', is_online: true }],
      selected_printers: ['EPSON L3150 Series'],
      default_printer: 'EPSON L3150 Series',
      last_test_print: { job_id: 'TEST-1', status: 'failed', printer_name: 'EPSON L3150 Series', error_message: 'HTTP 404' }
    }
  });
  assert.equal(failingSumatra.overall_status, 'FAIL');
  assert.equal(failingSumatra.setup_ready, false);
  assert.equal(failingSumatra.checks.sumatra.status, 'FAIL');
  assert.equal(failingSumatra.checks.test_print.status, 'FAIL');
  assert.equal(failingSumatra.checks.job_dispatch.status, 'FAIL');

  const unverifiedShop = buildHonestDiagnosticsSummary({
    agent_token: 'tok',
    agent_status: {
      connected: true,
      device_name: 'SHOP-PC',
      sumatra_health: { status: 'PASS', pdfEngineVerified: true, version: '3.6.1', executablePath: 'C:/tools/SumatraPDF.exe' },
      detected_printers: [{ name: 'EPSON L3150 Series', classification: 'physical', is_online: true }],
      selected_printers: ['EPSON L3150 Series'],
      default_printer: 'EPSON L3150 Series',
      last_test_print: null
    }
  });
  assert.equal(unverifiedShop.checks.test_print.status, 'UNKNOWN');
  assert.equal(unverifiedShop.setup_ready, false);
  assert.notEqual(unverifiedShop.overall_status, 'PASS');
});

test('Agent grant refresh requires valid shop agent token, enforces shop ownership, and refreshes grants', async () => {
  const shopA = store.createShop({
    id: `shop_rel_a_${Date.now()}`,
    name: 'Shop Rel A',
    slug: `shop-rel-a-${Date.now()}`,
    email: `rela_${Date.now()}@example.com`,
    phone: '9111111111',
    agent_token: `pn_agent_rel_${crypto.randomBytes(8).toString('hex')}`
  });
  const shopB = store.createShop({
    id: `shop_rel_b_${Date.now()}`,
    name: 'Shop Rel B',
    slug: `shop-rel-b-${Date.now()}`,
    email: `relb_${Date.now()}@example.com`,
    phone: '9222222222',
    agent_token: `pn_agent_rel_${crypto.randomBytes(8).toString('hex')}`
  });
  const orderA = store.createOrder({
    id: `ORD-REL-${Date.now()}`,
    shop_id: shopA.id,
    status: 'queued',
    payment: { method: 'upi', status: 'paid' },
    files: [{ stored_name: 'doc_test_1234.pdf', original_name: 'doc.pdf' }]
  });

  const app = express();
  app.use(express.json());
  app.use('/api/agent', agentRouter);
  const srv = http.createServer(app);
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;

  try {
    // Missing auth -> 401
    const unauth = await fetch(`${base}/api/agent/jobs/${orderA.id}/refresh-grants`, { method: 'POST' });
    assert.equal(unauth.status, 401);

    // Cross-shop agent -> 404
    const cross = await fetch(`${base}/api/agent/jobs/${orderA.id}/refresh-grants`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${shopB.agent_token}` }
    });
    assert.equal(cross.status, 404);

    // Owning shop agent -> 200 with fresh /api/files/ grant
    const own = await fetch(`${base}/api/agent/jobs/${orderA.id}/refresh-grants`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${shopA.agent_token}` }
    });
    assert.equal(own.status, 200);
    const json = await own.json();
    assert.match(json.data.files[0].url, /^\/api\/files\/[a-f0-9]{64}$/);
  } finally {
    srv.close();
    store.orders = store.orders.filter(o => o.id !== orderA.id);
    store.shops = store.shops.filter(s => s.id !== shopA.id && s.id !== shopB.id);
    store.persistOrders();
    store.persistShops();
  }
});

test('Stale SumatraPDF PATH failure is ignored once connected agent reports SumatraPDF PASS', () => {
  const summary = buildHonestDiagnosticsSummary({
    agent_token: 'tok',
    agent_status: {
      connected: true,
      device_name: 'LAPTOP-TEST',
      version: '1.2.0',
      last_seen: new Date().toISOString(),
      sumatra_health: {
        status: 'PASS',
        installed: true,
        version: '3.6.1',
        executablePath: 'C:\\Program Files\\PrintNest\\SumatraPDF.exe',
        pdfEngineVerified: true
      },
      spooler_status: 'PASS',
      spooler_printers: 2,
      detected_printers: [{ name: 'HP LaserJet', classification: 'physical', is_online: true }],
      selected_printers: ['HP LaserJet'],
      default_printer: 'HP LaserJet',
      last_test_print: {
        status: 'failed',
        error_message: 'SumatraPDF executable "SumatraPDF.exe" was not found on PATH.'
      }
    }
  });

  assert.equal(summary.checks.sumatra.status, 'PASS');
  assert.equal(summary.checks.job_dispatch.status, 'UNKNOWN');
  assert.match(summary.checks.job_dispatch.detail, /SumatraPDF is now verified/i);
  assert.equal(summary.checks.test_print.status, 'UNKNOWN');
});
