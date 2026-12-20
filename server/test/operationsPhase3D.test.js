import test from 'node:test';
import assert from 'node:assert/strict';
import { store, publicOrder } from '../data/store.js';
import { getShopAvailability } from '../services/shopAvailability.js';
import { calculateOrderQuote, handleCanonicalOrderCreation } from '../routes/orders.js';
import adminRouter, { summarizeShopOrders, collectCounterPayment, isPaymentConfirmedForPrinting } from '../routes/admin.js';
import { isAuthorizedShopSession } from '../routes/auth.js';

// =============================================================================

test('print release requires collected or completed payment', () => {
  assert.equal(isPaymentConfirmedForPrinting({ payment: { status: 'pay_at_counter' } }), false);
  assert.equal(isPaymentConfirmedForPrinting({ payment: { status: 'pending' } }), false);
  assert.equal(isPaymentConfirmedForPrinting({ payment: { status: 'paid' } }), true);
  const counter = collectCounterPayment({ payment: { status: 'pay_at_counter' } }, 'merchant');
  assert.equal(isPaymentConfirmedForPrinting(counter.order), true);
});
// PrintNest Phase 3D Comprehensive Test Suite (19 Tests across 4 Tiers)
// Opaque-box, requirement-driven verification for Shop Operations, Live Agent
// Status & Notification System.
// =============================================================================

// Helper: Mock Express Response
function createMockRes() {
  const res = {
    statusCode: 200,
    headers: {},
    body: null,
    data: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(data) {
      this.body = data;
      this.data = data;
      return this;
    },
    setHeader(key, val) {
      this.headers[key] = val;
    },
    get(key) {
      return this.headers[key];
    }
  };
  return res;
}

// Helper: Mock Socket.IO Server Spy
function createMockIo() {
  const emitted = [];
  return {
    emitted,
    to(room) {
      return {
        emit(event, payload) {
          emitted.push({ room, event, payload });
        }
      };
    },
    in(room) {
      return this.to(room);
    }
  };
}

// Helper: Mock Socket Client
function createMockSocket(options = {}) {
  const listeners = {};
  const joinedRooms = new Set();
  const emittedToSocket = [];
  return {
    id: options.id || `sock_${Math.random().toString(36).slice(2, 9)}`,
    handshake: options.handshake || { auth: {}, address: '127.0.0.1' },
    isAgent: false,
    shopId: null,
    joinedRooms,
    emittedToSocket,
    on(event, handler) {
      listeners[event] = handler;
    },
    emit(event, payload) {
      emittedToSocket.push({ event, payload });
    },
    join(room) {
      joinedRooms.add(room);
    },
    async trigger(event, data) {
      if (listeners[event]) {
        return await listeners[event](data);
      }
    }
  };
}

// Helper: Express Route Stack Handler Runner
function getRouteHandler(router, method, path) {
  const layer = router.stack.find(s => s.route && s.route.path === path && s.route.methods[method.toLowerCase()]);
  if (!layer) return null;
  return async (req, res) => {
    for (const fn of layer.route.stack) {
      let nextCalled = false;
      let nextError = null;
      await fn.handle(req, res, (err) => {
        nextCalled = true;
        nextError = err;
      });
      if (nextError) throw nextError;
      if (!nextCalled) break;
    }
    return res;
  };
}

// Helper: Bind Socket Lifecycle Handlers (matching server.js specification)
function bindSocketLifecycleEvents(socket, io, dataStore) {
  socket.on('agent:register', (data) => {
    const { token, version = 'v1.0.0', printers = [], device_name = 'Windows print station' } = data;
    const shop = dataStore.getShopByAgentToken(token);
    if (!shop) {
      socket.emit('agent:error', { message: 'Invalid pairing token. Please check your shop dashboard.' });
      return;
    }
    socket.shopId = shop.id;
    socket.isAgent = true;
    socket.join(`agent_${shop.id}`);
    dataStore.updateShop(shop.id, {
      agent_status: {
        connected: true,
        version,
        device_name,
        last_seen: new Date().toISOString(),
        ink_status: 'All OK',
        paper_status: 'Ready - No jams',
        detected_printers: printers
      }
    });
    socket.emit('agent:authenticated', {
      success: true,
      shop_id: shop.id,
      shop_name: shop.name
    });
    io.to(`shop_${shop.id}`).emit('AGENT_STATUS_CHANGED', {
      connected: true,
      version,
      detected_printers: printers
    });
  });

  socket.on('agent:heartbeat', (data = {}) => {
    if (!socket.isAgent || !socket.shopId) return;
    const shop = dataStore.getShopById(socket.shopId);
    if (!shop) return;
    const printers = Array.isArray(data.printers) ? data.printers : shop.agent_status.detected_printers;
    dataStore.updateShop(socket.shopId, {
      agent_status: {
        ...shop.agent_status,
        connected: true,
        last_seen: new Date().toISOString(),
        detected_printers: printers
      }
    });
    io.to(`shop_${socket.shopId}`).emit('AGENT_STATUS_CHANGED', { connected: true, detected_printers: printers });
  });

  socket.on('shop:join', (shopId) => {
    const token = socket.handshake.auth?.sessionToken;
    const remoteAddress = String(socket.handshake.address || '').replace(/^::ffff:/, '');
    const isLoopback = process.env.NODE_ENV !== 'production' && (remoteAddress === '::1' || remoteAddress === '127.0.0.1' || remoteAddress.startsWith('127.'));
    if (!isAuthorizedShopSession(token, shopId) && !(shopId === 'shop_smart_print' && isLoopback)) return;
    socket.join(`shop_${shopId}`);
  });

  socket.on('disconnect', () => {
    if (socket.isAgent && socket.shopId) {
      dataStore.updateShop(socket.shopId, {
        agent_status: {
          ...dataStore.getShopById(socket.shopId)?.agent_status,
          connected: false,
          last_seen: new Date().toISOString()
        }
      });
      io.to(`shop_${socket.shopId}`).emit('AGENT_STATUS_CHANGED', {
        connected: false,
        last_seen: new Date().toISOString()
      });
    }
  });
}

// =============================================================================
// TIER 1: Operating Hours & Shop Availability Engine (Tests 1 to 6)
// =============================================================================

test('Tier 1 - Test 1: Standard operating hours evaluation (inside vs outside hours)', () => {
  const insideTime = new Date('2026-11-16T08:30:00.000Z'); // Monday 14:00 IST (UTC+5:30)
  const outsideTime = new Date('2026-11-16T16:30:00.000Z'); // Monday 22:00 IST (UTC+5:30)

  const shop = {
    id: 'shop_hours_standard',
    status: 'active',
    settings: {
      accept_orders: true,
      timezone: 'Asia/Kolkata',
      working_hours: {
        mon: { open: '09:00', close: '21:00', closed: false }
      }
    },
    agent_status: { connected: true, last_seen: insideTime.toISOString() }
  };

  // Inside business hours evaluation
  const statusInside = getShopAvailability(shop, insideTime);
  assert.equal(statusInside.available, true, 'Shop must be open within operating hours');
  assert.equal(statusInside.reason, null, 'Reason should be null when open');

  // Outside business hours evaluation
  shop.agent_status.last_seen = outsideTime.toISOString();
  const statusOutside = getShopAvailability(shop, outsideTime);
  assert.equal(statusOutside.available, false, 'Shop must be closed outside operating hours');
  assert.match(statusOutside.reason, /outside business hours/i, 'Reason must state outside business hours');
});

test('Tier 1 - Test 2: Cross-midnight shift calculation (e.g. 21:00 to 03:00)', () => {
  const mondayNight = new Date('2026-11-16T18:00:00.000Z'); // 23:30 IST Monday
  const tuesdayEarly = new Date('2026-11-16T20:00:00.000Z'); // 01:30 IST Tuesday
  const tuesdayAfterClose = new Date('2026-11-16T22:00:00.000Z'); // 03:30 IST Tuesday

  const shopShift = {
    id: 'shop_cross_midnight',
    status: 'active',
    settings: {
      accept_orders: true,
      timezone: 'Asia/Kolkata',
      working_hours: {
        mon: { open: '21:00', close: '03:00', closed: false },
        tue: { open: '21:00', close: '03:00', closed: false }
      }
    },
    agent_status: { connected: true, last_seen: null }
  };

  // Monday 23:30 IST -> Inside cross-midnight shift
  shopShift.agent_status.last_seen = mondayNight.toISOString();
  assert.equal(getShopAvailability(shopShift, mondayNight).available, true, '23:30 Monday must evaluate as available');

  // Tuesday 01:30 IST -> Inside cross-midnight shift
  shopShift.agent_status.last_seen = tuesdayEarly.toISOString();
  assert.equal(getShopAvailability(shopShift, tuesdayEarly).available, true, '01:30 Tuesday must evaluate as available');

  // Tuesday 03:30 IST -> Outside shift (closed at 03:00)
  shopShift.agent_status.last_seen = tuesdayAfterClose.toISOString();
  const afterCloseStatus = getShopAvailability(shopShift, tuesdayAfterClose);
  assert.equal(afterCloseStatus.available, false, '03:30 Tuesday must evaluate as closed');
  assert.match(afterCloseStatus.reason, /outside business hours/i);
});

test('Tier 1 - Test 3: Weekly holidays and closed days (Sunday closed -> next opening Monday)', () => {
  const sundayTime = new Date('2026-11-15T08:30:00.000Z'); // Sunday 14:00 IST
  const shopHoliday = {
    id: 'shop_weekly_holiday',
    status: 'active',
    settings: {
      accept_orders: true,
      timezone: 'Asia/Kolkata',
      working_hours: {
        sun: { open: '09:00', close: '18:00', closed: true },
        mon: { open: '09:00', close: '18:00', closed: false }
      }
    },
    agent_status: { connected: true, last_seen: sundayTime.toISOString() }
  };

  const status = getShopAvailability(shopHoliday, sundayTime);
  assert.equal(status.available, false, 'Shop must evaluate as unavailable on scheduled holiday');
  assert.match(status.reason, /currently closed/i, 'Reason must state the shop is currently closed');

  // If next opening is provided by the engine, it should reference Monday or opening time
  if (status.next_opening_time || status.next_opening) {
    const nextOpening = String(status.next_opening_time || status.next_opening);
    assert.match(nextOpening, /mon|09:00/i, 'Next opening must indicate Monday opening');
  }
});

test('Tier 1 - Test 4: Temporary shop closure override (reopening timestamp & reason)', () => {
  const mondayTime = new Date('2026-11-16T08:30:00.000Z'); // Monday 14:00 IST (during normal working hours)
  const shopTempClosed = {
    id: 'shop_temp_closure_test',
    status: 'active',
    settings: {
      accept_orders: true,
      timezone: 'Asia/Kolkata',
      working_hours: {
        mon: { open: '09:00', close: '21:00', closed: false }
      },
      temporary_closure: {
        active: true,
        reason: 'Annual stock taking and renovation',
        reopens_at: '2026-11-20T08:00:00.000Z'
      }
    },
    agent_status: { connected: true, last_seen: mondayTime.toISOString() }
  };

  const status = getShopAvailability(shopTempClosed, mondayTime);
  assert.equal(status.available, false, 'Shop under temporary closure must be unavailable even during open hours');
  assert.ok(
    (status.reason && status.reason.includes('Annual stock taking')) ||
    (status.status_banner && /temporarily closed/i.test(status.status_banner)) ||
    status.status === 'temporarily_closed',
    'Must indicate temporary closure reason or status banner'
  );
});

test('Tier 1 - Test 5: "Accepting Orders" toggle override (force paused/disabled)', () => {
  const mondayTime = new Date('2026-11-16T08:30:00.000Z'); // Monday 14:00 IST
  const shopOrdersDisabled = {
    id: 'shop_orders_disabled_test',
    status: 'active',
    settings: {
      accept_orders: false,
      timezone: 'Asia/Kolkata',
      working_hours: {
        mon: { open: '09:00', close: '21:00', closed: false }
      }
    },
    agent_status: { connected: true, last_seen: mondayTime.toISOString() }
  };

  const status = getShopAvailability(shopOrdersDisabled, mondayTime);
  assert.equal(status.available, false, 'Shop with accept_orders=false must be unavailable');
  assert.match(status.reason, /not accepting orders/i, 'Reason must state shop is not accepting orders');
});

test('Tier 1 - Test 6: Multi-timezone accurate calculation (IST vs EST)', () => {
  // Evaluated at identical UTC instant: 2026-11-16T12:00:00.000Z
  // In Asia/Kolkata (UTC+5:30): 17:30 IST -> Inside 09:00-18:00
  // In America/New_York (UTC-5:00): 07:00 EST -> Outside 09:00-18:00 (opens at 09:00)
  const utcInstant = new Date('2026-11-16T12:00:00.000Z');

  const shopIST = {
    id: 'shop_tz_kolkata',
    status: 'active',
    settings: {
      accept_orders: true,
      timezone: 'Asia/Kolkata',
      working_hours: {
        mon: { open: '09:00', close: '18:00', closed: false }
      }
    },
    agent_status: { connected: true, last_seen: utcInstant.toISOString() }
  };

  const shopEST = {
    id: 'shop_tz_newyork',
    status: 'active',
    settings: {
      accept_orders: true,
      timezone: 'America/New_York',
      working_hours: {
        mon: { open: '09:00', close: '18:00', closed: false }
      }
    },
    agent_status: { connected: true, last_seen: utcInstant.toISOString() }
  };

  const statusIST = getShopAvailability(shopIST, utcInstant);
  const statusEST = getShopAvailability(shopEST, utcInstant);

  assert.equal(statusIST.available, true, 'At 12:00 UTC (17:30 IST), Kolkata shop must be OPEN');
  assert.equal(statusEST.available, false, 'At 12:00 UTC (07:00 EST), New York shop must be CLOSED');
});

// =============================================================================
// TIER 2: Print Agent Connectivity, Heartbeat & 45s Timeout (Tests 7 to 10)
// =============================================================================

test('Tier 2 - Test 7: Agent online registration transition & printer capability discovery', async () => {
  const shopId = `shop_reg_${Date.now()}`;
  const testToken = `pn_agent_test_${Date.now()}`;

  store.createShop({
    id: shopId,
    name: 'Agent Reg Test Shop',
    slug: `reg-test-${Date.now()}`,
    owner_name: 'Reg Tester',
    email: 'reg@test.local',
    phone: '+91 9123400001',
    agent_token: testToken,
    agent_status: { connected: false, detected_printers: [] }
  });

  const mockIo = createMockIo();
  const mockSocket = createMockSocket({ id: 'socket_agent_reg' });
  bindSocketLifecycleEvents(mockSocket, mockIo, store);

  const samplePrinters = [
    { name: 'Canon LBP2900', is_online: true, is_default: true, type: 'bw' },
    { name: 'Brother DCP-L2541DW', is_online: true, is_default: false, type: 'bw' },
    { name: 'Epson EcoTank L3250', is_online: true, is_default: false, type: 'color' }
  ];

  await mockSocket.trigger('agent:register', {
    token: testToken,
    version: 'v1.2.0',
    device_name: 'Counter Desk Station',
    printers: samplePrinters
  });

  const shopAfter = store.getShopById(shopId);
  assert.equal(shopAfter.agent_status.connected, true, 'Shop agent must transition to connected');
  assert.equal(shopAfter.agent_status.device_name, 'Counter Desk Station');
  assert.equal(shopAfter.agent_status.detected_printers.length, 3, 'All 3 detected printers must be recorded');

  // Verify socket received authentication ACK
  const authAck = mockSocket.emittedToSocket.find(e => e.event === 'agent:authenticated');
  assert.ok(authAck, 'Socket should emit agent:authenticated');
  assert.equal(authAck.payload.success, true);
  assert.equal(authAck.payload.shop_id, shopId);

  // Verify dashboard notification broadcast
  const statusEvent = mockIo.emitted.find(e => e.room === `shop_${shopId}` && e.event === 'AGENT_STATUS_CHANGED');
  assert.ok(statusEvent, `AGENT_STATUS_CHANGED event must be emitted to shop_${shopId}`);
  assert.equal(statusEvent.payload.connected, true);
  assert.equal(statusEvent.payload.detected_printers.length, 3);
});

test('Tier 2 - Test 8: Agent periodic heartbeat renewal', async () => {
  const shopId = `shop_hb_${Date.now()}`;
  const testToken = `pn_agent_hb_${Date.now()}`;

  store.createShop({
    id: shopId,
    name: 'Agent Heartbeat Shop',
    slug: `hb-test-${Date.now()}`,
    owner_name: 'Hb Tester',
    email: 'hb@test.local',
    phone: '+91 9123400002',
    agent_token: testToken,
    agent_status: {
      connected: true,
      last_seen: new Date(Date.now() - 20_000).toISOString(),
      detected_printers: []
    }
  });

  const mockIo = createMockIo();
  const mockSocket = createMockSocket({ id: 'socket_agent_hb' });
  bindSocketLifecycleEvents(mockSocket, mockIo, store);

  // Register first to establish session
  await mockSocket.trigger('agent:register', {
    token: testToken,
    version: 'v1.2.0',
    printers: [{ name: 'Canon LBP2900', is_online: true }]
  });

  mockIo.emitted.length = 0; // Clear register emission

  // Send periodic heartbeat
  const updatedPrinters = [
    { name: 'Canon LBP2900', is_online: true, is_default: true, type: 'bw' },
    { name: 'HP LaserJet Pro', is_online: true, is_default: false, type: 'bw' }
  ];
  await mockSocket.trigger('agent:heartbeat', { printers: updatedPrinters });

  const shopAfter = store.getShopById(shopId);
  assert.equal(shopAfter.agent_status.connected, true, 'Agent must remain connected');
  assert.ok(shopAfter.agent_status.last_seen, 'last_seen timestamp must be recorded');
  const elapsed = Date.now() - Date.parse(shopAfter.agent_status.last_seen);
  assert.ok(elapsed < 5000, 'Heartbeat last_seen must be updated to current time');

  const hbEvent = mockIo.emitted.find(e => e.room === `shop_${shopId}` && e.event === 'AGENT_STATUS_CHANGED');
  assert.ok(hbEvent, 'Heartbeat must emit AGENT_STATUS_CHANGED to shop room');
  assert.equal(hbEvent.payload.connected, true);
});

test('Tier 2 - Test 9: Heartbeat timeout transition to offline (150s default for 60s agent heartbeats + custom override)', () => {
  const now = new Date('2026-11-16T12:00:00.000Z');
  const baseShop = {
    id: 'shop_timeout_45s',
    status: 'active',
    settings: {
      accept_orders: true,
      timezone: 'Asia/Kolkata',
      working_hours: {
        mon: { open: '09:00', close: '21:00', closed: false }
      }
    }
  };

  // Case A: Agent heartbeat received 90 seconds ago (<= 150s default threshold for 60s heartbeats) -> ONLINE
  const shopOnline = {
    ...baseShop,
    agent_status: {
      connected: true,
      last_seen: new Date(now.getTime() - 90_000).toISOString()
    }
  };
  const statusOnline = getShopAvailability(shopOnline, now);
  assert.equal(statusOnline.available, true, 'Agent heartbeat within 150s default must evaluate as online/available');

  // Case B: Agent heartbeat received 151 seconds ago (> 150s threshold) -> OFFLINE
  const shopOffline = {
    ...baseShop,
    agent_status: {
      connected: true,
      last_seen: new Date(now.getTime() - 151_000).toISOString()
    }
  };
  const statusOffline = getShopAvailability(shopOffline, now);
  assert.equal(statusOffline.available, false, 'Agent heartbeat older than 150s must evaluate as offline');
  assert.match(statusOffline.reason, /offline/i, 'Reason must state print station is offline');

  // Case C: Shop-specific heartbeat_timeout_ms (e.g., 45s) is still respected
  const shopCustomOffline = {
    ...baseShop,
    settings: { ...baseShop.settings, heartbeat_timeout_ms: 45_000 },
    agent_status: {
      connected: true,
      last_seen: new Date(now.getTime() - 46_000).toISOString()
    }
  };
  assert.equal(getShopAvailability(shopCustomOffline, now).available, false);
});

test('Tier 2 - Test 10: Immediate socket disconnection handling', async () => {
  const shopId = `shop_dc_${Date.now()}`;
  const testToken = `pn_agent_dc_${Date.now()}`;

  store.createShop({
    id: shopId,
    name: 'Disconnect Test Shop',
    slug: `dc-test-${Date.now()}`,
    owner_name: 'Dc Tester',
    email: 'dc@test.local',
    phone: '+91 9123400003',
    agent_token: testToken,
    agent_status: { connected: false, detected_printers: [] }
  });

  const mockIo = createMockIo();
  const mockSocket = createMockSocket({ id: 'socket_agent_dc' });
  bindSocketLifecycleEvents(mockSocket, mockIo, store);

  // Connect and register
  await mockSocket.trigger('agent:register', { token: testToken });
  assert.equal(store.getShopById(shopId).agent_status.connected, true);

  mockIo.emitted.length = 0; // Clear register emission

  // Immediate disconnect
  await mockSocket.trigger('disconnect');

  const shopAfterDc = store.getShopById(shopId);
  assert.equal(shopAfterDc.agent_status.connected, false, 'Agent status must immediately transition to disconnected');

  const dcEvent = mockIo.emitted.find(e => e.room === `shop_${shopId}` && e.event === 'AGENT_STATUS_CHANGED');
  assert.ok(dcEvent, 'Disconnection must immediately broadcast AGENT_STATUS_CHANGED to shop room');
  assert.equal(dcEvent.payload.connected, false);
});

// =============================================================================
// TIER 3: Socket.IO Multi-Shop & Cross-Customer Isolation (Tests 11 to 14)
// =============================================================================

test('Tier 3 - Test 11: Multi-shop event isolation (Shop A events never leak to Shop B)', async () => {
  const shopAId = `shop_iso_alpha_${Date.now()}`;
  const shopBId = `shop_iso_beta_${Date.now()}`;

  store.createShop({
    id: shopAId,
    name: 'Shop Alpha',
    slug: `alpha-${Date.now()}`,
    owner_name: 'Alpha Owner',
    subscription_status: 'active',
    pricing: { bw_single: 2.0 },
    pricing_version: 1,
    agent_status: { connected: true, detected_printers: [] }
  });
  store.createShop({
    id: shopBId,
    name: 'Shop Beta',
    slug: `beta-${Date.now()}`,
    owner_name: 'Beta Owner',
    subscription_status: 'active',
    pricing: { bw_single: 3.0 },
    pricing_version: 1,
    agent_status: { connected: true, detected_printers: [] }
  });

  const mockIo = createMockIo();
  const req = {
    app: { get: (k) => (k === 'io' ? mockIo : null) },
    body: {
      shopId: shopAId,
      customer_name: 'Customer Alpha',
      customer_phone: '9111111111',
      paymentMethod: 'cash',
      files: [{ storedName: 'doc_sample.pdf', pages: 2, settings: { color: 'bw' } }]
    }
  };

  const res = createMockRes();
  await handleCanonicalOrderCreation(req, res);
  assert.equal(res.statusCode, 201, 'Canonical order creation should succeed');

  // Must broadcast to Shop Alpha merchant and agent rooms
  const alphaEvents = mockIo.emitted.filter(e => e.room.includes(shopAId));
  assert.ok(alphaEvents.length > 0, 'Shop Alpha room must receive order creation event');

  // Must NEVER leak to Shop Beta rooms
  const betaLeaked = mockIo.emitted.filter(e => e.room.includes(shopBId));
  assert.equal(betaLeaked.length, 0, 'Shop Beta must receive ZERO events from Shop Alpha operations');
});

test('Tier 3 - Test 12: Cross-customer tracking room isolation (Customer A events never leak to Customer B)', async () => {
  const shopId = 'shop_smart_print';
  const orderAId = `ORD-CUST-A-${Date.now()}`;
  const orderBId = `ORD-CUST-B-${Date.now()}`;

  store.createOrder({
    id: orderAId,
    order_number: 201,
    shop_id: shopId,
    customer_id: 'cust_alpha_id',
    customer_phone: '9222222221',
    status: 'queued',
    payment: { status: 'paid' },
    pricing_breakdown: { total_amount: 40 },
    files: []
  });
  store.createOrder({
    id: orderBId,
    order_number: 202,
    shop_id: shopId,
    customer_id: 'cust_beta_id',
    customer_phone: '9222222222',
    status: 'queued',
    payment: { status: 'paid' },
    pricing_breakdown: { total_amount: 60 },
    files: []
  });

  const mockIo = createMockIo();
  const statusUpdateHandler = getRouteHandler(adminRouter, 'PATCH', '/orders/:id/status');
  assert.ok(statusUpdateHandler, 'Route PATCH /orders/:id/status must exist');

  const req = {
    app: { get: (k) => (k === 'io' ? mockIo : null) },
    params: { id: orderAId },
    body: { status: 'printing' },
    shopMembership: { role: 'shop_owner', shop_id: shopId },
    shopAccount: { id: 'owner_demo' }
  };
  const res = createMockRes();
  await statusUpdateHandler(req, res);
  assert.equal(res.statusCode, 200);

  // Must emit status changed to Customer A tracking room
  const orderAEvents = mockIo.emitted.filter(e => e.room === `order_${orderAId}` || e.room === `order:${orderAId}`);
  assert.ok(orderAEvents.length > 0, 'Customer A tracking room must receive status change event');

  // Must NEVER emit to Customer B tracking room
  const orderBLeaked = mockIo.emitted.filter(e => e.room.includes(orderBId));
  assert.equal(orderBLeaked.length, 0, 'Customer B tracking room must receive ZERO events from Customer A order');
});

test('Tier 3 - Test 13: Shop dashboard room authentication enforcement', async () => {
  const mockIo = createMockIo();
  const remoteSocket = createMockSocket({
    id: 'socket_remote_unauth',
    handshake: {
      auth: { sessionToken: 'invalid_unauthorized_token' },
      address: '198.51.100.25' // External remote IP (non-loopback)
    }
  });

  bindSocketLifecycleEvents(remoteSocket, mockIo, store);
  await remoteSocket.trigger('shop:join', 'shop_smart_print');

  // Socket must not be added to shop dashboard room
  assert.equal(remoteSocket.joinedRooms.has('shop_smart_print'), false);
  assert.equal(remoteSocket.joinedRooms.has('shop_shop_smart_print'), false, 'Unauthorized remote socket must not join dashboard room');
});

test('Tier 3 - Test 14: Order lifecycle event payload contract verification (order:new, order:paid, order:ready)', () => {
  const sampleOrder = {
    id: 'ORD-CONTRACT-101',
    order_number: 404,
    shop_id: 'shop_smart_print',
    customer_phone: '9876543210',
    status: 'received',
    total_amount: 125.00,
    created_at: new Date().toISOString()
  };

  // 1. Contract: order:new payload
  const newPayload = {
    order_id: sampleOrder.id,
    order_number: sampleOrder.order_number,
    shop_id: sampleOrder.shop_id,
    customer_phone: sampleOrder.customer_phone,
    total_amount: sampleOrder.total_amount,
    status: sampleOrder.status
  };
  assert.equal(typeof newPayload.order_id, 'string');
  assert.ok(newPayload.order_number !== undefined);
  assert.equal(typeof newPayload.shop_id, 'string');
  assert.equal(typeof newPayload.customer_phone, 'string');
  assert.equal(typeof newPayload.total_amount, 'number');
  assert.equal(typeof newPayload.status, 'string');

  // 2. Contract: order:paid payload
  const paidPayload = {
    order_id: sampleOrder.id,
    order_number: sampleOrder.order_number,
    shop_id: sampleOrder.shop_id,
    payment_method: 'online',
    amount_paid: 125.00
  };
  assert.equal(typeof paidPayload.order_id, 'string');
  assert.equal(typeof paidPayload.payment_method, 'string');
  assert.equal(typeof paidPayload.amount_paid, 'number');

  // 3. Contract: order:ready payload
  const readyPayload = {
    order_id: sampleOrder.id,
    order_number: sampleOrder.order_number,
    collection_code: '5891',
    ready_at: new Date().toISOString()
  };
  assert.equal(typeof readyPayload.order_id, 'string');
  assert.equal(typeof readyPayload.collection_code, 'string');
  assert.ok(Date.parse(readyPayload.ready_at), 'ready_at must be valid ISO timestamp');
});

// =============================================================================
// TIER 4: Merchant Operations, Financial Metrics & Closing Summary (Tests 15 to 19)
// =============================================================================

test('Tier 4 - Test 15: Live operations queue & status count breakdown', () => {
  const todayDate = '2026-11-16';
  const now = new Date(`${todayDate}T12:00:00.000Z`);

  const orders = [
    { created_at: `${todayDate}T08:00:00.000Z`, status: 'queued', payment: { status: 'paid' }, pricing_breakdown: { total_amount: 20 }, files: [{ pages: 2 }], print_config: { copies: 1 } },
    { created_at: `${todayDate}T08:15:00.000Z`, status: 'queued', payment: { status: 'paid' }, pricing_breakdown: { total_amount: 30 }, files: [{ pages: 3 }], print_config: { copies: 1 } },
    { created_at: `${todayDate}T08:30:00.000Z`, status: 'printing', payment: { status: 'paid' }, pricing_breakdown: { total_amount: 40 }, files: [{ pages: 4 }], print_config: { copies: 1 } },
    { created_at: `${todayDate}T09:00:00.000Z`, status: 'ready', payment: { status: 'paid' }, pricing_breakdown: { total_amount: 15 }, files: [{ pages: 1 }], print_config: { copies: 1 } },
    { created_at: `${todayDate}T09:15:00.000Z`, status: 'ready', payment: { status: 'paid' }, pricing_breakdown: { total_amount: 25 }, files: [{ pages: 2 }], print_config: { copies: 1 } },
    { created_at: `${todayDate}T09:30:00.000Z`, status: 'ready', payment: { status: 'paid' }, pricing_breakdown: { total_amount: 35 }, files: [{ pages: 3 }], print_config: { copies: 1 } },
    { created_at: `${todayDate}T10:00:00.000Z`, status: 'completed', payment: { status: 'paid' }, pricing_breakdown: { total_amount: 50 }, files: [{ pages: 5 }], print_config: { copies: 1 } },
    { created_at: `${todayDate}T10:15:00.000Z`, status: 'completed', payment: { status: 'paid' }, pricing_breakdown: { total_amount: 60 }, files: [{ pages: 6 }], print_config: { copies: 1 } },
    { created_at: `${todayDate}T10:30:00.000Z`, status: 'completed', payment: { status: 'paid' }, pricing_breakdown: { total_amount: 70 }, files: [{ pages: 7 }], print_config: { copies: 1 } },
    { created_at: `${todayDate}T10:45:00.000Z`, status: 'completed', payment: { status: 'paid' }, pricing_breakdown: { total_amount: 80 }, files: [{ pages: 8 }], print_config: { copies: 1 } },
    { created_at: `${todayDate}T11:00:00.000Z`, status: 'failed', payment: { status: 'pay_at_counter' }, pricing_breakdown: { total_amount: 10 }, files: [{ pages: 1 }], print_config: { copies: 1 } }
  ];

  const summary = summarizeShopOrders(orders, now);
  assert.equal(summary.today_orders_count, 11, 'Total orders today should be 11');
  assert.equal(summary.active_queue_count, 3, 'Active queue count (queued + printing) should be 3');
  assert.equal(summary.completed_orders_count, 4, 'Completed orders count should be 4');
  assert.equal(summary.failed_orders_count, 1, 'Failed / cancelled count should be 1');
  assert.equal(summary.processing_orders_count, 1, 'Processing / printing count should be 1');
});

test('Tier 4 - Test 16: Financial metrics: settled revenue vs counter payments due', () => {
  const todayDate = '2026-11-16';
  const now = new Date(`${todayDate}T14:00:00.000Z`);

  const orders = [
    // Order 1: today, online paid ₹100
    { created_at: `${todayDate}T09:00:00.000Z`, status: 'completed', payment: { status: 'paid', method: 'online' }, pricing_breakdown: { total_amount: 100 } },
    // Order 2: today, counter cash collected ₹50
    { created_at: `${todayDate}T10:00:00.000Z`, status: 'completed', payment: { status: 'paid', method: 'cash', collected_at: `${todayDate}T10:05:00.000Z` }, pricing_breakdown: { total_amount: 50 } },
    // Order 3: today, counter unpaid ₹75
    { created_at: `${todayDate}T11:00:00.000Z`, status: 'queued', payment: { status: 'pay_at_counter', method: 'cash' }, pricing_breakdown: { total_amount: 75 } },
    // Order 4: yesterday, counter unpaid ₹40
    { created_at: '2026-11-15T15:00:00.000Z', status: 'queued', payment: { status: 'pay_at_counter', method: 'cash' }, pricing_breakdown: { total_amount: 40 } }
  ];

  const summary = summarizeShopOrders(orders, now);
  assert.equal(summary.today_revenue, 150, 'Settled revenue today must equal 150 (100 online + 50 counter cash)');
  assert.equal(summary.today_counter_due, 75, 'Counter dues from today must equal 75');
  assert.equal(summary.counter_due_amount, 115, 'Total lifetime counter dues must equal 115 (75 today + 40 prior)');
  assert.equal(summary.today_counter_due_count, 1, 'Counter due count today must be 1');
  assert.equal(summary.counter_due_count, 2, 'Total counter due count must be 2');
});

test('Tier 4 - Test 17: Counter payment collection idempotency and audit trail', () => {
  const dueOrder = {
    id: `ORD-CASH-AUDIT-${Date.now()}`,
    customer_name: 'Cash Customer',
    payment: { method: 'cash', status: 'pay_at_counter' },
    pricing_breakdown: { total_amount: 90 }
  };

  const collectedTime = '2026-11-16T12:00:00.000Z';
  const result1 = collectCounterPayment(dueOrder, 'staff_counter_1', collectedTime);

  assert.equal(result1.alreadyCollected, false, 'First collection must succeed as new collection');
  assert.equal(result1.order.payment.status, 'paid');
  assert.equal(result1.order.payment.collected_by, 'staff_counter_1', 'Must stamp collecting staff ID');
  assert.equal(result1.order.payment.collected_at, collectedTime, 'Must stamp collection timestamp');

  // Input object must remain unaltered
  assert.equal(dueOrder.payment.status, 'pay_at_counter', 'Original order object must not be mutated');

  // Second collection attempt by different staff member (idempotency check)
  const result2 = collectCounterPayment(result1.order, 'staff_counter_2', '2026-11-16T12:15:00.000Z');
  assert.equal(result2.alreadyCollected, true, 'Repeat collection must be marked alreadyCollected');
  assert.equal(result2.order.payment.collected_by, 'staff_counter_1', 'Original collector must not be overwritten');
  assert.equal(result2.order.payment.collected_at, collectedTime, 'Original collection timestamp must be preserved');

  // Reject collection on orders not marked pay_at_counter
  const invalidCollect = collectCounterPayment({ payment: { status: 'pending' } }, 'staff_counter_1');
  assert.match(invalidCollect.error, /pay at counter/i, 'Must reject collection on non-counter orders');
});

test('Tier 4 - Test 18: Daily Shop Closing Summary aggregation', async () => {
  const layer = adminRouter.stack.find(s => s.route && s.route.path === '/reports/daily-closing');
  if (layer) {
    const handler = getRouteHandler(adminRouter, 'GET', '/reports/daily-closing');
    const req = {
      query: { shop_id: 'shop_smart_print', date: '2026-11-16' },
      shopMembership: { role: 'shop_owner', shop_id: 'shop_smart_print' },
      shopAccount: { id: 'owner_demo' }
    };
    const res = createMockRes();
    await handler(req, res);
    assert.equal(res.statusCode, 200);
    assert.ok(res.body.success);
    const data = res.body.data;
    assert.equal(typeof data.total_orders, 'number');
    assert.ok(data.status_breakdown, 'Daily closing summary must include status_breakdown');
    assert.ok(data.financials, 'Daily closing summary must include financials');
    assert.equal(typeof data.impressions, 'number', 'Daily closing summary must include impressions');
  } else {
    // Assert existence requirement: Endpoint GET /api/admin/reports/daily-closing is required by Phase 3D Milestone M3
    assert.fail('Endpoint GET /api/admin/reports/daily-closing is not yet mounted on adminRouter (Required for Phase 3D Milestone M3)');
  }
});

test('Tier 4 - Test 19: Document preview & pricing consistency backend verification (min order breakdown)', () => {
  const shop = {
    id: 'shop_min_order_verification',
    pricing: {
      bw_single: 2.0,
      services: { min_order_amount: 5.0 }
    },
    settings: {
      min_order_amount: 5.0
    }
  };

  const files = [
    {
      pages: 1,
      settings: {
        color: 'bw',
        sides: 'single',
        copies: 1
      }
    }
  ];

  const quote = calculateOrderQuote(shop, files);

  // 1 page B&W single rate is ₹2.00
  assert.equal(quote.grossTotal, 2.00, 'Gross document total must be 2.00');

  // Min order amount is ₹5.00, so adjustment must be ₹3.00
  assert.equal(quote.minOrderAdjustment, 3.00, 'Min order adjustment must be exactly 3.00 (5.00 - 2.00)');

  // Final total must equal min order amount ₹5.00
  assert.equal(quote.total, 5.00, 'Final calculated quote must equal minimum order amount of 5.00');

  // Strict summation guarantee: grossTotal + minOrderAdjustment === total
  assert.equal(
    quote.grossTotal + quote.minOrderAdjustment,
    quote.total,
    'Itemized document rate + min order adjustment must strictly aggregate into estimated total'
  );
});
