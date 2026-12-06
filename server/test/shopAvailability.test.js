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

test('Method B availability requires online agent and at least one selected printer or xerox device', () => {
  const baseVisual = (visualStatus) => shop({
    agent_status: { connected: false, last_seen: null },
    settings: {
      ...shop().settings,
      print_execution_mode: 'interactive',
      visual_agent: { token: 'pn_vagent_1', status: visualStatus }
    }
  });

  // No selected devices -> offline
  const noDevices = getShopAvailability(baseVisual({
    connected: true,
    last_seen: monday.toISOString(),
    detected_printers: [{ name: 'EPSON L3150', is_online: true, device_type: 'printer' }],
    selected_printers: [],
    device_configs: {}
  }), monday);
  assert.equal(noDevices.available, false);
  assert.equal(noDevices.device_capabilities.has_printer, false);
  assert.equal(noDevices.device_capabilities.has_xerox, false);

  // Only printer selected -> has_printer true, has_xerox false
  const printerOnly = getShopAvailability(baseVisual({
    connected: true,
    last_seen: monday.toISOString(),
    detected_printers: [{ name: 'EPSON L3150', is_online: true, device_type: 'printer' }],
    selected_printers: ['EPSON L3150'],
    device_configs: { 'EPSON L3150': { device_type: 'printer' } }
  }), monday);
  assert.equal(printerOnly.available, true);
  assert.equal(printerOnly.device_capabilities.has_printer, true);
  assert.equal(printerOnly.device_capabilities.has_xerox, false);

  // Printer + Xerox selected -> both true
  const both = getShopAvailability(baseVisual({
    connected: true,
    last_seen: monday.toISOString(),
    detected_printers: [
      { name: 'EPSON L3150', is_online: true, device_type: 'printer' },
      { name: 'Xerox 5855', is_online: true, device_type: 'xerox' }
    ],
    selected_printers: ['EPSON L3150', 'Xerox 5855'],
    device_configs: {
      'EPSON L3150': { device_type: 'printer' },
      'Xerox 5855': { device_type: 'xerox' }
    }
  }), monday);
  assert.equal(both.available, true);
  assert.equal(both.device_capabilities.has_printer, true);
  assert.equal(both.device_capabilities.has_xerox, true);
});
