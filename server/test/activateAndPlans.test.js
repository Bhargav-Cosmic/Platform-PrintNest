import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import adminRoutes from '../routes/admin.js';
import { store } from '../data/store.js';
import { subscriptionService } from '../services/subscriptions/index.js';
import { getShopAvailability } from '../services/shopAvailability.js';

const SUBSCRIPTIONS_FILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../data/subscriptions.json');

function findRouteHandler(router, method, routePath) {
  const layer = router.stack.find(
    l => l.route && l.route.path === routePath && l.route.methods[method]
  );
  assert.ok(layer, `Route ${method.toUpperCase()} ${routePath} not found`);
  return layer.route.stack[layer.route.stack.length - 1].handle;
}

async function callHandler(handler, { shopId, body = {}, query = {}, emitted = [] }) {
  const req = {
    shopMembership: { shop_id: shopId, role: 'shop_owner' },
    user: { id: 'usr_test_activate' },
    body,
    query,
    params: {},
    headers: { host: 'localhost:3001' },
    protocol: 'http',
    get() { return 'localhost:3001'; },
    app: {
      get(key) {
        if (key === 'io') {
          return {
            to(room) {
              return { emit(event, payload) { emitted.push({ room, event, payload }); } };
            }
          };
        }
        return undefined;
      }
    }
  };
  let statusCode = 200;
  let jsonBody = null;
  const res = {
    status(code) { statusCode = code; return this; },
    json(payload) { jsonBody = payload; return this; }
  };
  await handler(req, res);
  return { statusCode, body: jsonBody };
}

test('store.subscriptions and subscriptionService.listPlans expose the same 3 canonical plans', async () => {
  const svcPlans = await subscriptionService.listPlans();
  assert.deepEqual(
    svcPlans.map(p => ({ name: p.name, priceMonthly: p.priceMonthly, maxPrinters: p.maxPrinters, maxXerox: p.maxXerox })),
    [
      { name: 'Starter', priceMonthly: 99, maxPrinters: 1, maxXerox: 1 },
      { name: 'Growth', priceMonthly: 299, maxPrinters: 2, maxXerox: 2 },
      { name: 'Professional', priceMonthly: 499, maxPrinters: 999, maxXerox: 999 }
    ]
  );
  assert.deepEqual(
    store.subscriptions.map(p => ({ name: p.name, price: p.price, max_printers: p.max_printers, max_xerox: p.max_xerox })),
    [
      { name: 'Starter', price: 99, max_printers: 1, max_xerox: 1 },
      { name: 'Growth', price: 299, max_printers: 2, max_xerox: 2 },
      { name: 'Professional', price: 499, max_printers: 999, max_xerox: 999 }
    ]
  );
});

test('select-printer enforces Starter/Growth/Professional limits, clears stale flags, and marks shop open for orders', async (t) => {
  const shopId = 'shop_activate_test_tmp';
  const prevShop = store.getShopById(shopId);
  const now = new Date('2026-11-02T05:00:00.000Z'); // Monday 10:30 IST

  store.createShop({
    id: shopId,
    name: 'Activate Test Shop',
    slug: 'activate-test-shop-tmp',
    owner_name: 'Tester',
    status: 'active',
    subscription_plan: 'Starter',
    subscription_status: 'active',
    trial_days_left: 0,
    settings: {
      accept_orders: true,
      timezone: 'Asia/Kolkata',
      working_hours: { mon: { open: '09:00', close: '21:00', closed: false } }
    },
    agent_token: 'pn_agent_activate_tmp',
    agent_status: {
      connected: true,
      last_seen: now.toISOString(),
      detected_printers: [
        { name: 'EPSON L3150 Series', classification: 'physical', device_type: 'printer', is_online: true, is_default: true, status: { state: 'idle' } },
        { name: 'HP LaserJet Pro', classification: 'physical', device_type: 'printer', is_online: true, is_default: false, status: { state: 'idle' } },
        { name: 'Canon iR3035', classification: 'physical', device_type: 'xerox', is_online: true, is_default: false, status: { state: 'idle' } },
        { name: 'Microsoft Print to PDF', classification: 'virtual', device_type: 'printer', is_online: true, is_default: false, status: { state: 'idle' } }
      ],
      selected_printers: ['Old Stale PC Printer'],
      device_configs: {
        'Old Stale PC Printer': { active: true, device_type: 'printer' },
        'EPSON L3150 Series': { active: false, device_type: 'xerox' }
      }
    }
  });

  t.after(() => {
    if (!prevShop) store.deleteShop(shopId);
    try {
      const data = JSON.parse(fs.readFileSync(SUBSCRIPTIONS_FILE, 'utf8'));
      if (data.subscriptions?.[shopId]) delete data.subscriptions[shopId];
      if (Array.isArray(data.subscriptionAuditLogs)) {
        data.subscriptionAuditLogs = data.subscriptionAuditLogs.filter(entry => entry.shopId !== shopId);
      }
      fs.writeFileSync(SUBSCRIPTIONS_FILE, JSON.stringify(data, null, 2) + '\n', 'utf8');
    } catch (_) {}
  });

  // Confirm live local subscription provisioning stays clean using real subscriptionService
  await subscriptionService.startTrial({ shopId, planName: 'Starter' }).catch(() => {});
  await subscriptionService.setPlan({ shopId, planName: 'Starter', reason: 'Test setup Starter plan', actorId: 'test' });

  const selectHandler = findRouteHandler(adminRoutes, 'post', '/agent/select-printer');
  const statusHandler = findRouteHandler(adminRoutes, 'get', '/agent/status');
  const emitted = [];

  // 1) Starter allows 1 printer + 1 xerox, and rejects activating 2 xerox machines
  const starterXerox = await callHandler(selectHandler, {
    shopId,
    emitted,
    body: {
      shop_id: shopId,
      printer_names: ['EPSON L3150 Series', 'Canon iR3035'],
      device_types: { 'EPSON L3150 Series': 'xerox', 'Canon iR3035': 'xerox' }
    }
  });
  assert.equal(starterXerox.statusCode, 403);
  assert.match(starterXerox.body.message, /Starter/i);

  // 2) Starter activates 1 General Printer + 1 Xerox, clears stale active flags, and opens shop for orders
  const starterOk = await callHandler(selectHandler, {
    shopId,
    emitted,
    body: {
      shop_id: shopId,
      printer_names: ['Old Stale PC Printer', 'EPSON L3150 Series', 'Canon iR3035'],
      device_types: { 'EPSON L3150 Series': 'printer', 'Canon iR3035': 'xerox' }
    }
  });
  assert.equal(starterOk.statusCode, 200);
  assert.deepEqual(starterOk.body.selected_printers, ['EPSON L3150 Series', 'Canon iR3035']);
  assert.equal(starterOk.body.default_printer, 'EPSON L3150 Series');
  assert.equal(starterOk.body.device_configs['Old Stale PC Printer'].active, false);
  assert.equal(starterOk.body.device_configs['EPSON L3150 Series'].active, true);
  assert.equal(starterOk.body.device_configs['EPSON L3150 Series'].device_type, 'printer');
  assert.equal(starterOk.body.device_configs['Canon iR3035'].active, true);
  assert.equal(starterOk.body.device_configs['Canon iR3035'].device_type, 'xerox');
  assert.ok(emitted.some(e => e.room === `agent_${shopId}` && e.event === 'agent:set_printers'));

  const avail = getShopAvailability(store.getShopById(shopId), now);
  assert.equal(avail.available, true);
  assert.equal(avail.accepting_orders, true);
  assert.equal(avail.device_capabilities.has_printer, true);
  assert.equal(avail.device_capabilities.has_xerox, true);

  // 3) Growth allows 2 printers + 2 xerox simultaneously (4 total devices)
  await subscriptionService.setPlan({ shopId, planName: 'Growth', reason: 'Test upgrade to Growth', actorId: 'test' });
  store.updateShop(shopId, { subscription_plan: 'Growth', subscription_status: 'active' }, { skipDatabaseSync: true });
  const growthStatus = await callHandler(statusHandler, { shopId, query: { shop_id: shopId } });
  assert.equal(growthStatus.body.data.printer_limit, 2);
  assert.equal(growthStatus.body.data.xerox_limit, 2);

  const growthOk = await callHandler(selectHandler, {
    shopId,
    emitted,
    body: {
      shop_id: shopId,
      printer_names: ['EPSON L3150 Series', 'HP LaserJet Pro', 'Canon iR3035'],
      device_types: {
        'EPSON L3150 Series': 'printer',
        'HP LaserJet Pro': 'printer',
        'Canon iR3035': 'xerox'
      }
    }
  });
  assert.equal(growthOk.statusCode, 200);
  assert.equal(growthOk.body.selected_printers.length, 3);
  const growthAvail = getShopAvailability(store.getShopById(shopId), now);
  assert.equal(growthAvail.device_capabilities.printer_count, 2);
  assert.equal(growthAvail.device_capabilities.xerox_count, 1);

  // 4) Professional exposes unlimited (999/999)
  await subscriptionService.setPlan({ shopId, planName: 'Professional', reason: 'Test upgrade to Professional', actorId: 'test' });
  const proStatus = await callHandler(statusHandler, { shopId, query: { shop_id: shopId } });
  assert.equal(proStatus.body.data.printer_limit, 999);
  assert.equal(proStatus.body.data.xerox_limit, 999);
});
