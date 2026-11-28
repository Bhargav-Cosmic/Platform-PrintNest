import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { store, publicOrder } from '../data/store.js';
import adminRouter from '../routes/admin.js';
import ordersRouter, { calculateOrderQuote, handleCanonicalOrderCreation } from '../routes/orders.js';
import shopsRouter from '../routes/shops.js';
import {
  calculateShopOrderQuote,
  normalizeAndValidatePrintSettings,
  validatePricingConfiguration,
  normalizeShopPricing,
  getDefaultShopPricing,
  SUPPORTED_NUP_VALUES,
  SUPPORTED_PAPER_SIZES
} from '../services/printOptions.js';

function createMockRes() {
  const res = {
    statusCode: 200,
    headers: {},
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(data) {
      this.body = data;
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

// ---------------------------------------------------------------------------
// 1. Creating default pricing for a new shop
// ---------------------------------------------------------------------------
test('1. Creating default pricing for a new shop', () => {
  const shopData = {
    id: `shop_test_new_${Date.now()}`,
    name: 'Fresh Prints Hub',
    slug: `fresh-prints-${Date.now()}`,
    owner_name: 'Dev Tester',
    email: 'tester@freshprints.local',
    phone: '+91 9123456780',
    address: 'Counter 1',
    city: 'Hyderabad',
    agent_status: { connected: false, detected_printers: [] }
  };

  const createdShop = store.createShop(shopData);
  assert.ok(createdShop.pricing, 'Shop must have pricing object initialized');
  assert.equal(createdShop.pricing_version, 1, 'Initial pricing version must be 1');
  assert.ok(Array.isArray(createdShop.pricing_history), 'Shop must have pricing_history array');
  assert.equal(createdShop.pricing_history.length, 1, 'Pricing history must contain initial snapshot');

  // Verify default pricing fields
  const p = createdShop.pricing;
  assert.equal(p.bw_single, 2.0);
  assert.equal(p.bw_double, 3.0);
  assert.equal(p.color_single, 10.0);
  assert.equal(p.color_double, 18.0);
  assert.ok(p.services, 'Must contain services pricing');
  assert.equal(p.services.xerox_base, 2.0);
  assert.equal(p.services.printer_base, 3.0);
  assert.ok(p.sides, 'Must contain sides matrix');
  assert.ok(p.sides.xerox && p.sides.printer);
  assert.ok(p.paper_sizes?.A4 !== undefined);
  assert.ok(p.paper_sizes?.A3 !== undefined);
  assert.ok(p.paper_sizes?.Legal !== undefined);
  assert.ok(p.paper_types, 'Must contain paper types');
  assert.ok(p.nup_discounts, 'Must contain N-up discounts');
  assert.ok(Array.isArray(p.volume_discounts), 'Must contain volume discounts list');
  assert.ok(p.finishing, 'Must contain finishing options');
});

// ---------------------------------------------------------------------------
// 2. Updating shop-specific prices
// ---------------------------------------------------------------------------
test('2. Updating shop-specific prices', () => {
  const shop = store.createShop({
    id: `shop_update_${Date.now()}`,
    name: 'Update Test Shop',
    slug: `update-test-${Date.now()}`,
    agent_status: { connected: false, detected_printers: [] }
  });

  const updatedPricing = {
    ...shop.pricing,
    bw_single: 3.5,
    bw_double: 5.0,
    color_single: 12.0,
    color_double: 20.0,
    services: {
      ...shop.pricing.services,
      xerox_base: 3.5,
      printer_base: 4.0,
      min_order_amount: 15.0,
      service_charge: 2.0
    }
  };

  const validation = validatePricingConfiguration(updatedPricing);
  assert.equal(validation.error, undefined);

  const nextVersion = shop.pricing_version + 1;
  const history = [
    ...(shop.pricing_history || []),
    { version: nextVersion, pricing: validation.value, created_at: new Date().toISOString() }
  ];

  const saved = store.updateShop(shop.id, {
    pricing: validation.value,
    pricing_version: nextVersion,
    pricing_history: history
  });

  assert.equal(saved.pricing_version, 2);
  assert.equal(saved.pricing.bw_single, 3.5);
  assert.equal(saved.pricing.services.min_order_amount, 15.0);
  assert.equal(saved.pricing.services.service_charge, 2.0);
  assert.equal(saved.pricing_history.length, 2);
});

// ---------------------------------------------------------------------------
// 3. Shop A and Shop B having different prices
// ---------------------------------------------------------------------------
test('3. Shop A and Shop B having different prices (Strict isolation)', () => {
  // Shop A from prompt specification:
  // B&W single-sided: ₹2, B&W double-sided: ₹3, Colour single-sided: ₹10, Colour double-sided: ₹18
  const shopA = store.createShop({
    id: `shop_A_${Date.now()}`,
    name: 'Shop Alpha',
    slug: `shop-a-${Date.now()}`,
    pricing: {
      bw_single: 2.0,
      bw_double: 3.0,
      color_single: 10.0,
      color_double: 18.0,
      services: { xerox_base: 2.0, printer_base: 2.0, min_order_amount: 1.0, service_charge: 0 },
      sides: {
        printer: {
          bw: { single: 2.0, double_long: 3.0, double_short: 3.0 },
          color: { single: 10.0, double_long: 18.0, double_short: 18.0 }
        }
      },
      paper_sizes: { A4: 0, A3: 5.0, A5: 0, Legal: 1.0, Letter: 0 }
    },
    agent_status: { connected: true, detected_printers: [] }
  });

  // Shop B from prompt specification:
  // B&W single-sided: ₹1, B&W double-sided: ₹2, Colour single-sided: ₹8, Colour double-sided: ₹15
  const shopB = store.createShop({
    id: `shop_B_${Date.now()}`,
    name: 'Shop Beta',
    slug: `shop-b-${Date.now()}`,
    pricing: {
      bw_single: 1.0,
      bw_double: 2.0,
      color_single: 8.0,
      color_double: 15.0,
      services: { xerox_base: 1.0, printer_base: 1.0, min_order_amount: 1.0, service_charge: 0 },
      sides: {
        printer: {
          bw: { single: 1.0, double_long: 2.0, double_short: 2.0 },
          color: { single: 8.0, double_long: 15.0, double_short: 15.0 }
        }
      },
      paper_sizes: { A4: 0, A3: 4.0, A5: 0, Legal: 0.5, Letter: 0 }
    },
    agent_status: { connected: true, detected_printers: [] }
  });

  // Same document (10 pages) quoted at Shop A vs Shop B:
  // 1. B&W Single: 10 pages * 1 = 10 sheets
  const quoteA_bw_single = calculateShopOrderQuote(shopA, [{ pages: 10, settings: { color: 'bw', sides: 'single', copies: 1 } }]);
  const quoteB_bw_single = calculateShopOrderQuote(shopB, [{ pages: 10, settings: { color: 'bw', sides: 'single', copies: 1 } }]);
  assert.equal(quoteA_bw_single.total, 20.0, 'Shop A B&W single 10 pages = ₹20');
  assert.equal(quoteB_bw_single.total, 10.0, 'Shop B B&W single 10 pages = ₹10');

  // 2. B&W Double: 10 pages / 2 = 5 sheets
  const quoteA_bw_double = calculateShopOrderQuote(shopA, [{ pages: 10, settings: { color: 'bw', sides: 'double_long', copies: 1 } }]);
  const quoteB_bw_double = calculateShopOrderQuote(shopB, [{ pages: 10, settings: { color: 'bw', sides: 'double_long', copies: 1 } }]);
  assert.equal(quoteA_bw_double.total, 15.0, 'Shop A B&W double 10 pages (5 sheets * 3) = ₹15');
  assert.equal(quoteB_bw_double.total, 10.0, 'Shop B B&W double 10 pages (5 sheets * 2) = ₹10');

  // 3. Colour Single: 10 pages * 1 = 10 sheets
  const quoteA_color_single = calculateShopOrderQuote(shopA, [{ pages: 10, settings: { color: 'color', sides: 'single', copies: 1 } }]);
  const quoteB_color_single = calculateShopOrderQuote(shopB, [{ pages: 10, settings: { color: 'color', sides: 'single', copies: 1 } }]);
  assert.equal(quoteA_color_single.total, 100.0, 'Shop A Colour single 10 pages = ₹100');
  assert.equal(quoteB_color_single.total, 80.0, 'Shop B Colour single 10 pages = ₹80');

  // 4. Colour Double: 10 pages / 2 = 5 sheets
  const quoteA_color_double = calculateShopOrderQuote(shopA, [{ pages: 10, settings: { color: 'color', sides: 'double_long', copies: 1 } }]);
  const quoteB_color_double = calculateShopOrderQuote(shopB, [{ pages: 10, settings: { color: 'color', sides: 'double_long', copies: 1 } }]);
  assert.equal(quoteA_color_double.total, 90.0, 'Shop A Colour double 10 pages (5 sheets * 18) = ₹90');
  assert.equal(quoteB_color_double.total, 75.0, 'Shop B Colour double 10 pages (5 sheets * 15) = ₹75');
});

// ---------------------------------------------------------------------------
// 4. Customer app retrieving the correct shop's prices
// ---------------------------------------------------------------------------
test('4. Customer app retrieving the correct shop prices', async () => {
  const shopA = store.createShop({
    id: `shop_pub_A_${Date.now()}`,
    name: 'Public Shop Alpha',
    slug: `pub-shop-a-${Date.now()}`,
    status: 'active',
    pricing: { bw_single: 2.5, bw_double: 4.0 },
    agent_status: { connected: true, detected_printers: [] }
  });

  const shopB = store.createShop({
    id: `shop_pub_B_${Date.now()}`,
    name: 'Public Shop Beta',
    slug: `pub-shop-b-${Date.now()}`,
    status: 'active',
    pricing: { bw_single: 1.8, bw_double: 3.2 },
    agent_status: { connected: true, detected_printers: [] }
  });

  // Query Shop A via public shop route
  const app = express();
  app.use('/api/shops', shopsRouter);

  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const port = server.address().port;

  try {
    const resA = await fetch(`http://127.0.0.1:${port}/api/shops/${shopA.slug}`, {
      headers: { 'Connection': 'close' }
    });
    const dataA = await resA.json();
    assert.equal(dataA.success, true);
    assert.equal(dataA.data.pricing.bw_single, 2.5);

    const resB = await fetch(`http://127.0.0.1:${port}/api/shops/${shopB.slug}`, {
      headers: { 'Connection': 'close' }
    });
    const dataB = await resB.json();
    assert.equal(dataB.success, true);
    assert.equal(dataB.data.pricing.bw_single, 1.8);

    // Verify secrets are NOT exposed to customer
    assert.equal(dataA.data.agent_token, undefined);
    assert.equal(dataB.data.agent_token, undefined);
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
});

// ---------------------------------------------------------------------------
// 5. B&W single-sided calculation
// ---------------------------------------------------------------------------
test('5. B&W single-sided calculation', () => {
  const shop = {
    pricing: {
      bw_single: 2.0,
      paper_sizes: { A4: 0 }
    }
  };
  const quote = calculateShopOrderQuote(shop, [{
    pages: 7,
    settings: { color: 'bw', sides: 'single', copies: 1, paperSize: 'A4' }
  }]);

  assert.equal(quote.items[0].billableSheets, 7);
  assert.equal(quote.items[0].impressions, 7);
  assert.equal(quote.items[0].unitPrice, 2.0);
  assert.equal(quote.total, 14.0);
});

// ---------------------------------------------------------------------------
// 6. B&W double-sided calculation (Duplex long and short edge)
// ---------------------------------------------------------------------------
test('6. B&W double-sided calculation (Duplex Long & Short Edge)', () => {
  const shop = {
    pricing: {
      bw_single: 2.0,
      bw_double: 3.0,
      sides: {
        printer: {
          bw: { single: 2.0, double_long: 3.0, double_short: 3.5 }
        }
      },
      paper_sizes: { A4: 0 }
    }
  };

  // 7 pages double_long -> ceil(7/2) = 4 physical sheets * 3.0 = 12.0
  const quoteLong = calculateShopOrderQuote(shop, [{
    pages: 7,
    settings: { color: 'bw', sides: 'double_long', copies: 1 }
  }]);
  assert.equal(quoteLong.items[0].billableSheets, 4);
  assert.equal(quoteLong.items[0].unitPrice, 3.0);
  assert.equal(quoteLong.total, 12.0);

  // 7 pages double_short -> ceil(7/2) = 4 physical sheets * 3.5 = 14.0
  const quoteShort = calculateShopOrderQuote(shop, [{
    pages: 7,
    settings: { color: 'bw', sides: 'double_short', copies: 1 }
  }]);
  assert.equal(quoteShort.items[0].billableSheets, 4);
  assert.equal(quoteShort.items[0].unitPrice, 3.5);
  assert.equal(quoteShort.total, 14.0);
});

// ---------------------------------------------------------------------------
// 7. Colour single-sided calculation
// ---------------------------------------------------------------------------
test('7. Colour single-sided calculation', () => {
  const shop = {
    pricing: {
      color_single: 8.0,
      paper_sizes: { A4: 0 }
    }
  };
  const quote = calculateShopOrderQuote(shop, [{
    pages: 5,
    settings: { color: 'color', sides: 'single', copies: 1 }
  }]);
  assert.equal(quote.items[0].billableSheets, 5);
  assert.equal(quote.items[0].unitPrice, 8.0);
  assert.equal(quote.total, 40.0);
});

// ---------------------------------------------------------------------------
// 8. Colour double-sided calculation
// ---------------------------------------------------------------------------
test('8. Colour double-sided calculation', () => {
  const shop = {
    pricing: {
      color_double: 15.0,
      paper_sizes: { A4: 0 }
    }
  };
  const quote = calculateShopOrderQuote(shop, [{
    pages: 6,
    settings: { color: 'color', sides: 'double_long', copies: 1 }
  }]);
  assert.equal(quote.items[0].billableSheets, 3);
  assert.equal(quote.items[0].unitPrice, 15.0);
  assert.equal(quote.total, 45.0);
});

// ---------------------------------------------------------------------------
// 9. Different paper sizes (A4, A3, A5, Legal, Letter)
// ---------------------------------------------------------------------------
test('9. Different paper sizes (A4, A3, A5, Legal, Letter)', () => {
  const shop = {
    pricing: {
      bw_single: 2.0,
      paper_sizes: {
        A4: 0,
        A3: 6.0,
        A5: 0,
        Legal: 1.5,
        Letter: 0.5
      }
    }
  };

  const sizes = [
    { size: 'A4', expectedUnitPrice: 2.0 },
    { size: 'A3', expectedUnitPrice: 8.0 },
    { size: 'A5', expectedUnitPrice: 2.0 },
    { size: 'Legal', expectedUnitPrice: 3.5 },
    { size: 'Letter', expectedUnitPrice: 2.5 }
  ];

  for (const { size, expectedUnitPrice } of sizes) {
    const quote = calculateShopOrderQuote(shop, [{
      pages: 10,
      settings: { color: 'bw', sides: 'single', paper_size: size, copies: 1 }
    }]);
    assert.equal(quote.items[0].paperSize, size);
    assert.equal(quote.items[0].unitPrice, expectedUnitPrice, `${size} unit price must be ₹${expectedUnitPrice}`);
    assert.equal(quote.total, expectedUnitPrice * 10, `${size} 10 sheets total must be ₹${expectedUnitPrice * 10}`);
  }
});

// ---------------------------------------------------------------------------
// 10. Every N-up option (1, 2, 4, 6, 8, 9, 16)
// ---------------------------------------------------------------------------
test('10. Every N-up option (1, 2, 4, 6, 8, 9, 16)', () => {
  const shop = {
    pricing: {
      bw_single: 2.0,
      paper_sizes: { A4: 0 }
    }
  };

  // Test single-sided 16 pages document tiled across all supported N-ups
  const cases = [
    { nup: 1, expectedSheets: 16 },
    { nup: 2, expectedSheets: 8 },
    { nup: 4, expectedSheets: 4 },
    { nup: 6, expectedSheets: 3 }, // ceil(16 / 6) = 3
    { nup: 8, expectedSheets: 2 }, // ceil(16 / 8) = 2
    { nup: 9, expectedSheets: 2 }, // ceil(16 / 9) = 2
    { nup: 16, expectedSheets: 1 } // ceil(16 / 16) = 1
  ];

  for (const { nup, expectedSheets } of cases) {
    const quote = calculateShopOrderQuote(shop, [{
      pages: 16,
      settings: { sides: 'single', pages_per_sheet: nup, copies: 1 }
    }]);
    assert.equal(quote.items[0].pagesPerSheet, nup);
    assert.equal(quote.items[0].billableSheets, expectedSheets, `${nup}-up must require ${expectedSheets} sheets`);
  }

  // Also test Duplex N-up: 16-up on double-sided gives 32 pages per physical sheet!
  const quoteDuplex16 = calculateShopOrderQuote(shop, [{
    pages: 32,
    settings: { sides: 'double_long', pages_per_sheet: 16, copies: 1 }
  }]);
  assert.equal(quoteDuplex16.items[0].pagesPerPhysicalSheet, 32);
  assert.equal(quoteDuplex16.items[0].billableSheets, 1);
});

// ---------------------------------------------------------------------------
// 11. Multiple copies
// ---------------------------------------------------------------------------
test('11. Multiple copies calculation', () => {
  const shop = {
    pricing: {
      bw_single: 2.0,
      paper_sizes: { A4: 0 }
    }
  };

  const quote = calculateShopOrderQuote(shop, [{
    pages: 5,
    settings: { sides: 'single', copies: 4 }
  }]);

  assert.equal(quote.totalCopies, 4);
  assert.equal(quote.items[0].billableSheets, 5);
  assert.equal(quote.items[0].impressions, 20); // 5 sheets * 4 copies
  assert.equal(quote.total, 40.0); // 20 * 2.0 = 40.0
});

// ---------------------------------------------------------------------------
// 12. Custom page ranges
// ---------------------------------------------------------------------------
test('12. Custom page ranges', () => {
  const shop = {
    pricing: {
      bw_single: 2.0,
      paper_sizes: { A4: 0 }
    }
  };

  // Valid custom range: '1-4, 7, 9-10' from a 12-page document -> [1,2,3,4,7,9,10] = 7 pages
  const quote = calculateShopOrderQuote(shop, [{
    pages: 12,
    settings: {
      page_selection: 'custom',
      page_range_input: '1-4, 7, 9-10',
      sides: 'single',
      copies: 1
    }
  }]);
  assert.equal(quote.items[0].selectedPagesCount, 7);
  assert.equal(quote.items[0].billableSheets, 7);
  assert.equal(quote.total, 14.0);

  // Inverted range must be rejected
  assert.throws(() => {
    calculateShopOrderQuote(shop, [{
      pages: 10,
      settings: { page_selection: 'custom', page_range_input: '5-2' }
    }]);
  }, /Inverted page range/i);

  // Out of bounds page number must be rejected
  assert.throws(() => {
    calculateShopOrderQuote(shop, [{
      pages: 5,
      settings: { page_selection: 'custom', page_range_input: '8' }
    }]);
  }, /exceeds document length/i);
});

// ---------------------------------------------------------------------------
// 13. Additional charges (margins, scaling, paper types, service charge, min order)
// ---------------------------------------------------------------------------
test('13. Additional charges (margins, scaling, paper types, service charge, min order)', () => {
  const shop = {
    pricing: {
      bw_single: 2.0,
      paper_sizes: { A4: 0 },
      paper_types: { glossy: 10.0 },
      custom_margins_fee: 5.0,
      custom_scaling_fee: 3.0,
      services: {
        service_charge: 15.0,
        min_order_amount: 50.0
      },
      finishing: {
        staple: { name: 'Staple', price: 2.0, enabled: true },
        spiral: { name: 'Spiral', price: 35.0, enabled: true }
      }
    }
  };

  // 1 page, glossy paper (+10), custom margins (+5), custom scaling (+3), spiral binding (+35), service charge (+15)
  // Print cost = 1 sheet * (2.0 + 10.0) = 12.0
  // Margins = 5.0
  // Scaling = 3.0
  // Spiral = 35.0
  // File total = 12 + 5 + 3 + 35 = 55.0
  // Order gross = 55.0
  // Service charge = 15.0
  // Total before min = 70.0 (already > min 50.0)
  const quote = calculateShopOrderQuote(shop, [{
    pages: 1,
    settings: {
      paper_type: 'glossy',
      margins: 'custom',
      scaling: 'custom',
      finishing: ['spiral'],
      copies: 1
    }
  }]);

  assert.equal(quote.items[0].unitPrice, 12.0); // 2 base + 10 glossy
  assert.equal(quote.items[0].customMarginsCost, 5.0);
  assert.equal(quote.items[0].customScalingCost, 3.0);
  assert.equal(quote.items[0].finishingCost, 35.0);
  assert.equal(quote.items[0].total, 55.0);
  assert.equal(quote.serviceCharge, 15.0);
  assert.equal(quote.total, 70.0);

  // Now test minimum order charge adjustment when total < min_order_amount
  const quoteSmall = calculateShopOrderQuote(shop, [{
    pages: 1,
    settings: { paper_type: 'plain', margins: 'default', scaling: 'fit', finishing: [] }
  }]);
  // 1 sheet * 2.0 + 15 service charge = 17.0. Min is 50.0 -> adjustment = 33.0
  assert.equal(quoteSmall.minOrderAdjustment, 33.0);
  assert.equal(quoteSmall.total, 50.0);
});

// ---------------------------------------------------------------------------
// 14. Invalid and negative prices
// ---------------------------------------------------------------------------
test('14. Invalid and negative prices rejection', () => {
  // Negative base rate
  assert.ok(validatePricingConfiguration({ bw_single: -2.0 }).error);

  // Negative paper size surcharge
  assert.ok(validatePricingConfiguration({
    bw_single: 2.0, bw_double: 3.0, color_single: 6.0, color_double: 10.0,
    paper_sizes: { A4: -5.0 }
  }).error);

  // Negative service price
  assert.ok(validatePricingConfiguration({
    bw_single: 2.0, bw_double: 3.0, color_single: 6.0, color_double: 10.0,
    paper_sizes: { A4: 0 },
    services: { min_order_amount: -10 }
  }).error);

  // Overlapping volume discount
  assert.ok(validatePricingConfiguration({
    bw_single: 2.0, bw_double: 3.0, color_single: 6.0, color_double: 10.0,
    paper_sizes: { A4: 0 },
    volume_discounts: [
      { min_pages: 1, max_pages: 50, discount_percent: 5 },
      { min_pages: 40, max_pages: 100, discount_percent: 10 }
    ]
  }).error);
});

// ---------------------------------------------------------------------------
// 15. Unauthorized merchant pricing updates
// ---------------------------------------------------------------------------
test('15. Unauthorized merchant pricing updates (Cross-shop protection)', async () => {
  const shopA = store.createShop({
    id: `shop_auth_A_${Date.now()}`,
    name: 'Auth Shop A',
    slug: `auth-a-${Date.now()}`
  });

  const app = express();
  app.set('trust proxy', true);
  app.use(express.json());
  app.use('/api/admin', adminRouter);

  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const port = server.address().port;

  try {
    // Unauthenticated remote request specifying target shop without credentials must receive 401
    const res = await fetch(`http://127.0.0.1:${port}/api/admin/pricing?shop_id=${shopA.id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'x-forwarded-for': '203.0.113.195',
        'Connection': 'close'
      },
      body: JSON.stringify({ pricing: { bw_single: 100.0 } })
    });
    assert.equal(res.status, 401);
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
});

// ---------------------------------------------------------------------------
// 16. Customer attempts to manipulate the total
// ---------------------------------------------------------------------------
test('16. Customer attempts to manipulate the total', async () => {
  const shop = store.createShop({
    id: `shop_hack_${Date.now()}`,
    name: 'Security Shop',
    slug: `sec-shop-${Date.now()}`,
    pricing: {
      bw_single: 5.0,
      paper_sizes: { A4: 0 }
    },
    agent_status: { connected: true, detected_printers: [] }
  });

  const req = {
    body: {
      shopId: shop.id,
      paymentMethod: 'cash',
      total: 0.01, // Client tries to pay 1 paisa!
      files: [{
        originalName: 'assignment.pdf',
        storedName: 'doc_fake_1.pdf',
        pages: 10,
        settings: { color: 'bw', sides: 'single', copies: 1, paperSize: 'A4' }
      }]
    },
    get: () => '',
    headers: {}
  };

  const res = createMockRes();
  await handleCanonicalOrderCreation(req, res);

  // Verify order was created with authoritative price (10 sheets * 5.0 = 50.0), NOT 0.01!
  assert.equal(res.statusCode, 201);
  assert.equal(res.body.success, true);
  const createdOrder = store.getOrderById(res.body.orderId);
  assert.equal(createdOrder.pricing_breakdown.total_amount, 50.0);
  assert.notEqual(createdOrder.pricing_breakdown.total_amount, 0.01);
});

// ---------------------------------------------------------------------------
// 17. Existing order price snapshots remaining unchanged after a price update
// ---------------------------------------------------------------------------
test('17. Existing order price snapshots remaining unchanged after a price update', async () => {
  const shop = store.createShop({
    id: `shop_hist_${Date.now()}`,
    name: 'Historical Shop',
    slug: `hist-shop-${Date.now()}`,
    pricing: {
      bw_single: 2.0,
      paper_sizes: { A4: 0 }
    },
    agent_status: { connected: true, detected_printers: [] }
  });

  // 1. Place order at v1 rates (10 sheets * 2.0 = 20.0)
  const req = {
    body: {
      shopId: shop.id,
      paymentMethod: 'cash',
      files: [{
        originalName: 'test.pdf',
        storedName: 'doc_sample.pdf',
        pages: 10,
        settings: { color: 'bw', sides: 'single', copies: 1 }
      }]
    },
    get: () => '',
    headers: {}
  };
  const res = createMockRes();
  await handleCanonicalOrderCreation(req, res);
  assert.equal(res.statusCode, 201);
  const orderId = res.body.orderId;
  const initialOrder = store.getOrderById(orderId);
  assert.equal(initialOrder.pricing_breakdown.total_amount, 20.0);
  assert.equal(initialOrder.pricing_version, 1);
  assert.equal(initialOrder.pricing_snapshot.bw_single, 2.0);

  // 2. Shop raises its price to ₹10.0 per sheet (version 2)
  const newPricing = {
    ...shop.pricing,
    bw_single: 10.0,
    sides: {
      ...shop.pricing.sides,
      xerox: {
        ...shop.pricing.sides?.xerox,
        bw: { ...shop.pricing.sides?.xerox?.bw, single: 10.0 }
      },
      printer: {
        ...shop.pricing.sides?.printer,
        bw: { ...shop.pricing.sides?.printer?.bw, single: 10.0 }
      }
    }
  };
  store.updateShop(shop.id, {
    pricing: newPricing,
    pricing_version: 2,
    pricing_history: [
      ...shop.pricing_history,
      { version: 2, pricing: newPricing, created_at: new Date().toISOString() }
    ]
  });

  // 3. Verify historical order total and snapshot are COMPLETELY UNTOUCHED
  const historicalOrder = store.getOrderById(orderId);
  assert.equal(historicalOrder.pricing_breakdown.total_amount, 20.0, 'Historical order total must not change!');
  assert.equal(historicalOrder.pricing_version, 1, 'Historical order version must stay 1!');
  assert.equal(historicalOrder.pricing_snapshot.bw_single, 2.0, 'Historical order snapshot rate must stay ₹2.0!');

  // 4. Verify a newly placed order now uses the updated v2 price (10 sheets * 10.0 = 100.0)
  const resNew = createMockRes();
  await handleCanonicalOrderCreation(req, resNew);
  assert.equal(resNew.statusCode, 201);
  const newOrder = store.getOrderById(resNew.body.orderId);
  assert.equal(newOrder.pricing_breakdown.total_amount, 100.0, 'New order must use new ₹10 rate!');
  assert.equal(newOrder.pricing_version, 2);
  assert.equal(newOrder.pricing_snapshot.bw_single, 10.0);
});

// ---------------------------------------------------------------------------
// 18. Existing checkout and payment workflow compatibility
// ---------------------------------------------------------------------------
test('18. Existing checkout and payment workflow compatibility', () => {
  const shop = store.getShopById('shop_smart_print');
  assert.ok(shop, 'Default demo shop must exist');

  // Verify authoritative quote calculation
  const quote = calculateShopOrderQuote(shop, [{
    originalName: 'compatibility_test.pdf',
    pages: 4,
    settings: { color: 'bw', sides: 'single', copies: 1, paperSize: 'A4' }
  }]);

  assert.ok(quote, 'Quote must be calculated');
  assert.ok(quote.total > 0, 'Quote total must be positive');
  assert.equal(quote.totalPages, 4);
  assert.ok(Array.isArray(quote.items));
  assert.equal(quote.items.length, 1);
  assert.equal(quote.items[0].billableSheets, 4);

  // Verify counter payment workflow
  const orderId = `ORD_COMPAT_${Date.now()}`;
  const mockOrder = {
    id: orderId,
    shop_id: shop.id,
    payment: { status: 'pay_at_counter', method: 'cash' },
    status: 'received',
    pricing_breakdown: { total_amount: quote.total }
  };

  store.createOrder(mockOrder);
  const stored = store.getOrderById(orderId);
  assert.ok(stored);
  assert.equal(stored.payment.status, 'pay_at_counter');
});

// ---------------------------------------------------------------------------
// 19. Simplified Printer & Xerox default rates and N-up per-sheet calculation
// ---------------------------------------------------------------------------
test('19. Default Printer (₹3 B&W / ₹10 Color) & Xerox (₹2 B&W single/double) and N-up per-sheet billing', () => {
  const shop = store.createShop({
    id: `shop_simple_rates_${Date.now()}`,
    name: 'Simple Rates Shop',
    slug: `simple-rates-${Date.now()}`,
    agent_status: { connected: false, detected_printers: [] }
  });

  // Printer A4 B&W Single (₹3) & Double (₹3 per physical sheet)
  const pBwSingle = calculateShopOrderQuote(shop, [{
    pages: 4,
    settings: { serviceType: 'printer', color: 'bw', sides: 'single', pages_per_sheet: 1, copies: 1, paperSize: 'A4' }
  }]);
  assert.equal(pBwSingle.items[0].billableSheets, 4);
  assert.equal(pBwSingle.total, 12.0);

  const pBwDouble = calculateShopOrderQuote(shop, [{
    pages: 4,
    settings: { serviceType: 'printer', color: 'bw', sides: 'double_long', pages_per_sheet: 1, copies: 1, paperSize: 'A4' }
  }]);
  assert.equal(pBwDouble.items[0].billableSheets, 2);
  assert.equal(pBwDouble.total, 6.0);

  // Printer A4 Color Single (₹10) & Double (₹10 per physical sheet)
  const pColorSingle = calculateShopOrderQuote(shop, [{
    pages: 3,
    settings: { serviceType: 'printer', color: 'color', sides: 'single', pages_per_sheet: 1, copies: 1, paperSize: 'A4' }
  }]);
  assert.equal(pColorSingle.items[0].billableSheets, 3);
  assert.equal(pColorSingle.total, 30.0);

  // Xerox A4 B&W Single (₹2) & Double (₹2 per physical sheet)
  const xBwSingle = calculateShopOrderQuote(shop, [{
    pages: 5,
    settings: { serviceType: 'xerox', color: 'bw', sides: 'single', pages_per_sheet: 1, copies: 1, paperSize: 'A4' }
  }]);
  assert.equal(xBwSingle.items[0].billableSheets, 5);
  assert.equal(xBwSingle.total, 10.0);

  const xBwDouble = calculateShopOrderQuote(shop, [{
    pages: 4,
    settings: { serviceType: 'xerox', color: 'bw', sides: 'double_long', pages_per_sheet: 1, copies: 1, paperSize: 'A4' }
  }]);
  assert.equal(xBwDouble.items[0].billableSheets, 2);
  assert.equal(xBwDouble.total, 4.0);

  // N-up (3-up & 4-up) calculates strictly per physical sheet at the standard sheet rate (no extra surcharge/discount)
  const nup3 = calculateShopOrderQuote(shop, [{
    pages: 6,
    settings: { serviceType: 'printer', color: 'bw', sides: 'single', pages_per_sheet: 3, copies: 1, paperSize: 'A4' }
  }]);
  assert.equal(nup3.items[0].billableSheets, 2);
  assert.equal(nup3.total, 6.0);

  const nup4 = calculateShopOrderQuote(shop, [{
    pages: 8,
    settings: { serviceType: 'xerox', color: 'bw', sides: 'single', pages_per_sheet: 4, copies: 1, paperSize: 'A4' }
  }]);
  assert.equal(nup4.items[0].billableSheets, 2);
  assert.equal(nup4.total, 4.0);
});
