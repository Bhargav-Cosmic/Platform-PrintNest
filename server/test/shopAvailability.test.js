import test from 'node:test';
import assert from 'node:assert/strict';
import { getShopAvailability } from '../services/shopAvailability.js';

const monday = new Date('2026-11-02T05:00:00.000Z'); // 10:30 Monday in Asia/Kolkata
function shop(overrides = {}) {
  return {
    status: 'active',
    settings: {
      accept_orders: true,
      timezone: 'Asia/Kolkata',
      working_hours: { mon: { open: '09:00', close: '18:00', closed: false } }
    },
    agent_status: { connected: true, last_seen: monday.toISOString() },
    ...overrides
  };
}

test('shop is open only with an active recent agent during configured hours', () => {
  assert.equal(getShopAvailability(shop(), monday).available, true);
  assert.equal(getShopAvailability(shop({ agent_status: { connected: false, last_seen: monday.toISOString() } }), monday).available, false);
  assert.equal(getShopAvailability(shop(), new Date(monday.getTime() + 91_000)).available, false);
  assert.equal(getShopAvailability(shop(), new Date('2026-11-02T15:00:00.000Z')).available, false);
});

test('merchant can disable ordering independently of printer heartbeat', () => {
  const disabled = shop({ settings: { ...shop().settings, accept_orders: false } });
  assert.equal(getShopAvailability(disabled, monday).available, false);
});
