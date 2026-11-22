import test from 'node:test';
import assert from 'node:assert/strict';
import { validatePricingConfiguration, validatePrintOptions } from '../services/printOptions.js';

const shop = {
  pricing: { paper_sizes: { A4: 0, A3: 5 }, finishing: { staple: { enabled: true }, spiral: { enabled: false } } },
  agent_status: { detected_printers: [{ name: 'Laser', is_online: true, type: 'bw' }] }
};

test('accepts options supported by the shop and normalizes numbers', () => {
  const result = validatePrintOptions(shop, { page_count: '12', copies: '2', paper_size: 'A4', finishing: ['staple'] });
  assert.equal(result.error, undefined);
  assert.equal(result.value.page_count, 12);
  assert.equal(result.value.copies, 2);
});

test('rejects unsupported or unsafe print options', () => {
  assert.match(validatePrintOptions(shop, { page_count: -1 }).error, /Page count/);
  assert.match(validatePrintOptions(shop, { copies: 100 }).error, /Copies/);
  assert.match(validatePrintOptions(shop, { paper_size: 'A2' }).error, /paper size/);
  assert.match(validatePrintOptions(shop, { finishing: ['spiral'] }).error, /finishing/);
  assert.match(validatePrintOptions(shop, { color_mode: 'color', printer_name: 'Laser' }).error, /colour/);
  assert.match(validatePrintOptions(shop, { printer_name: 'Missing' }).error, /not currently online/);
});

test('pricing rules reject invalid rates and overlapping discounts', () => {
  const valid = {
    bw_single: 2, bw_double: 3, color_single: 10, color_double: 18,
    paper_sizes: { A4: 0, A3: 5 },
    volume_discounts: [{ min_pages: 1, max_pages: 50, discount_percent: 0 }, { min_pages: 51, max_pages: 200, discount_percent: 15 }],
    finishing: { staple: { price: 2, enabled: true } }
  };
  assert.equal(validatePricingConfiguration(valid).error, undefined);
  assert.match(validatePricingConfiguration({ ...valid, bw_single: -1 }).error, /bw_single/);
  assert.match(validatePricingConfiguration({ ...valid, volume_discounts: [{ min_pages: 1, max_pages: 60, discount_percent: 5 }, { min_pages: 50, max_pages: 80, discount_percent: 10 }] }).error, /overlap/);
});
