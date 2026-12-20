import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseAndValidatePageRange,
  normalizeAndValidatePrintSettings,
  calculateShopOrderQuote,
  SUPPORTED_PAPER_SIZES,
  SUPPORTED_NUP_VALUES,
  SUPPORTED_SIDES
} from '../services/printOptions.js';
import { handleCanonicalOrderCreation } from '../routes/orders.js';
import { shopRepository, orderRepository } from '../repositories/index.js';
import { store } from '../data/store.js';
import { customerSessions, CUSTOMER_SESSION_TTL_MS } from '../routes/auth.js';

// Helper to create mock Express response
function createMockRes() {
  const res = {
    statusCode: 200,
    data: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.data = body;
      return this;
    }
  };
  return res;
}

// Helper to create mock Socket.io instance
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
    }
  };
}

// Mock shop configurations for tests
const mockShopA = {
  id: 'shop_test_alpha',
  name: 'Alpha Digital Prints',
  settings: {
    min_copies: 1,
    max_copies: 100,
    min_order_amount: 10.0
  },
  pricing: {
    print: {
      A4: { bw: { single: 2.5, double: 2.0 }, color: { single: 7.0, double: 6.0 } },
      A3: { bw: { single: 5.0, double: 4.5 }, color: { single: 14.0, double: 12.0 } },
      A5: { bw: { single: 1.5, double: 1.2 }, color: { single: 4.0, double: 3.5 } },
      Legal: { bw: { single: 3.0, double: 2.5 }, color: { single: 9.0, double: 8.0 } },
      Letter: { bw: { single: 2.5, double: 2.0 }, color: { single: 7.0, double: 6.0 } }
    },
    paper_sizes: { A4: 0, A3: 5, A5: 0, Legal: 2, Letter: 1 },
    volume_discounts: [
      { min_pages: 50, max_pages: 99, discount_percent: 5 },
      { min_pages: 100, max_pages: 500, discount_percent: 10 }
    ],
    finishing: {
      staple: { name: 'Corner Staple', price: 2.0, enabled: true },
      spiral: { name: 'Spiral Binding', price: 30.0, enabled: true },
      lamination: { name: 'Lamination', price: 20.0, enabled: false }
    }
  }
};

const mockShopB = {
  id: 'shop_test_beta',
  name: 'Beta Budget Xerox',
  settings: {
    min_copies: 2,
    max_copies: 50
  },
  pricing: {
    bw_single: 1.5,
    bw_double: 1.2,
    color_single: 5.0,
    color_double: 4.0,
    paper_sizes: { A4: 0, Legal: 1 },
    min_order_amount: 5.0
  }
};

test('Phase 3 - 1. Custom Page Range Parsing & Boundary Validation', () => {
  // Valid ranges and single pages with spaces
  const res1 = parseAndValidatePageRange('1-5, 8, 10-12', 15);
  assert.equal(res1.valid, true);
  assert.deepEqual(res1.pages, [1, 2, 3, 4, 5, 8, 10, 11, 12]);
  assert.equal(res1.count, 9);

  // Single page only
  const res2 = parseAndValidatePageRange(' 7 ', 10);
  assert.equal(res2.valid, true);
  assert.deepEqual(res2.pages, [7]);
  assert.equal(res2.count, 1);

  // Deduplication & sorting of overlapping ranges
  const res3 = parseAndValidatePageRange('4-6, 2, 5-8', 10);
  assert.equal(res3.valid, true);
  assert.deepEqual(res3.pages, [2, 4, 5, 6, 7, 8]);

  // Reject inverted range (start > end)
  const resInverted = parseAndValidatePageRange('5-2', 10);
  assert.equal(resInverted.valid, false);
  assert.match(resInverted.error, /Inverted page range/i);

  // Reject out of bounds (> totalPages)
  const resOOB = parseAndValidatePageRange('1-5, 12', 10);
  assert.equal(resOOB.valid, false);
  assert.match(resOOB.error, /exceeds document length/i);

  // Reject page number 0 or negative
  const resZero = parseAndValidatePageRange('0-4', 10);
  assert.equal(resZero.valid, false);
  assert.match(resZero.error, /must start from 1/i);

  // Reject non-numeric garbage
  const resInvalid = parseAndValidatePageRange('1-3, abc, 5', 10);
  assert.equal(resInvalid.valid, false);
  assert.match(resInvalid.error, /Invalid characters/i);

  // Reject empty string
  const resEmpty = parseAndValidatePageRange('   ', 10);
  assert.equal(resEmpty.valid, false);
  assert.match(resEmpty.error, /cannot be empty/i);
});

test('Phase 3 - 2. Print Settings Normalization & Capability Checks', () => {
  // All valid standard options accepted
  const valid = normalizeAndValidatePrintSettings(mockShopA, {
    color_mode: 'color',
    copies: 3,
    page_selection: 'all',
    orientation: 'landscape',
    paper_size: 'A3',
    sides: 'double_long',
    pages_per_sheet: 4,
    scaling: 'fit',
    margins: 'minimum',
    paper_tray: 'default',
    finishing: ['staple']
  }, 12);

  assert.equal(valid.valid, true);
  assert.equal(valid.normalized.color_mode, 'color');
  assert.equal(valid.normalized.copies, 3);
  assert.equal(valid.normalized.selected_page_count, 12);
  assert.equal(valid.normalized.paper_size, 'A3');
  assert.equal(valid.normalized.is_duplex, true);
  assert.equal(valid.normalized.pages_per_sheet, 4);

  // Legacy 'double' normalized by orientation: Portrait -> double_long, Landscape -> double_short
  const legacyDouble = normalizeAndValidatePrintSettings(mockShopA, { sides: 'double' }, 5);
  assert.equal(legacyDouble.valid, true);
  assert.equal(legacyDouble.normalized.sides, 'double_long');
  assert.equal(legacyDouble.normalized.is_duplex, true);

  const legacyDoubleLandscape = normalizeAndValidatePrintSettings(mockShopA, { sides: 'double', orientation: 'landscape' }, 5);
  assert.equal(legacyDoubleLandscape.valid, true);
  assert.equal(legacyDoubleLandscape.normalized.sides, 'double_short');
  assert.equal(legacyDoubleLandscape.normalized.is_duplex, true);

  // Double short edge accepted
  const doubleShort = normalizeAndValidatePrintSettings(mockShopA, { sides: 'double_short' }, 5);
  assert.equal(doubleShort.valid, true);
  assert.equal(doubleShort.normalized.sides, 'double_short');
  assert.equal(doubleShort.normalized.is_duplex, true);

  // Page selection: current page
  const currentPage = normalizeAndValidatePrintSettings(mockShopA, { page_selection: 'current' }, 20);
  assert.equal(currentPage.valid, true);
  assert.equal(currentPage.normalized.selected_page_count, 1);
  assert.deepEqual(currentPage.normalized.selected_pages, [1]);

  // Reject invalid color mode
  assert.equal(normalizeAndValidatePrintSettings(mockShopA, { color_mode: 'neon' }).valid, false);

  // Reject invalid orientation
  assert.equal(normalizeAndValidatePrintSettings(mockShopA, { orientation: 'diagonal' }).valid, false);

  // Reject invalid paper size
  assert.equal(normalizeAndValidatePrintSettings(mockShopA, { paper_size: 'PosterXXL' }).valid, false);

  // Reject unsupported finishing option
  const disabledFinishing = normalizeAndValidatePrintSettings(mockShopA, { finishing: ['lamination'] }, 5);
  assert.equal(disabledFinishing.valid, false);
  assert.match(disabledFinishing.error, /unavailable/i);
});

test('Phase 3 - 3. N-up Grid Configurations (1, 2, 4, 6, 8, 9, 16) and Rejection of Unsupported Values', () => {
  // All supported N-up values must be accepted
  for (const n of SUPPORTED_NUP_VALUES) {
    const res = normalizeAndValidatePrintSettings(mockShopA, { pages_per_sheet: n }, 20);
    assert.equal(res.valid, true, `N-up = ${n} should be accepted`);
    assert.equal(res.normalized.pages_per_sheet, n);
  }

  // Unsupported N-up values must be rejected
  for (const invalidN of [0, 3, 5, 7, 10, 12, 15, -2]) {
    const res = normalizeAndValidatePrintSettings(mockShopA, { pages_per_sheet: invalidN }, 20);
    assert.equal(res.valid, false, `N-up = ${invalidN} should be rejected`);
    assert.match(res.error, /Pages per sheet/i);
  }
});

test('Phase 3 - 4. N-up Physical Sheet Division & Duplex Calculation', () => {
  // 1. Single-sided, 4-up, 8 pages -> 8 / 4 = 2 physical sheets
  const quote1 = calculateShopOrderQuote(mockShopA, [{
    pages: 8,
    settings: { sides: 'single', pages_per_sheet: 4, copies: 1 }
  }]);
  assert.equal(quote1.items[0].billableSheets, 2);
  assert.equal(quote1.items[0].pagesPerPhysicalSheet, 4);

  // 2. Single-sided, 4-up, 9 pages -> ceil(9 / 4) = 3 physical sheets
  const quote2 = calculateShopOrderQuote(mockShopA, [{
    pages: 9,
    settings: { sides: 'single', pages_per_sheet: 4, copies: 1 }
  }]);
  assert.equal(quote2.items[0].billableSheets, 3);

  // 3. Duplex (long edge), 4-up, 8 pages:
  // Sheet has 2 faces, 4 pages per face -> 8 pages per physical sheet.
  // 8 pages fit on exactly 1 physical sheet!
  const quote3 = calculateShopOrderQuote(mockShopA, [{
    pages: 8,
    settings: { sides: 'double_long', pages_per_sheet: 4, copies: 1 }
  }]);
  assert.equal(quote3.items[0].billableSheets, 1);
  assert.equal(quote3.items[0].pagesPerPhysicalSheet, 8);

  // 4. Duplex (short edge), 16-up, 32 pages:
  // 16 pages per face * 2 faces = 32 pages per physical sheet.
  // 32 pages fit on 1 physical sheet!
  const quote4 = calculateShopOrderQuote(mockShopA, [{
    pages: 32,
    settings: { sides: 'double_short', pages_per_sheet: 16, copies: 1 }
  }]);
  assert.equal(quote4.items[0].billableSheets, 1);
  assert.equal(quote4.items[0].pagesPerPhysicalSheet, 32);
});

test('Phase 3 - 5. Copy Limits Enforcement (Shop Configured Min/Max)', () => {
  // Shop B configured min_copies = 2, max_copies = 50
  const underLimit = normalizeAndValidatePrintSettings(mockShopB, { copies: 1 }, 5);
  assert.equal(underLimit.valid, false);
  assert.match(underLimit.error, /between 2 and 50/i);

  const validLimit = normalizeAndValidatePrintSettings(mockShopB, { copies: 5 }, 5);
  assert.equal(validLimit.valid, true);
  assert.equal(validLimit.normalized.copies, 5);

  const overLimit = normalizeAndValidatePrintSettings(mockShopB, { copies: 55 }, 5);
  assert.equal(overLimit.valid, false);
  assert.match(overLimit.error, /between 2 and 50/i);
});

test('Phase 3 - 6. Scaling & Margins Validation', () => {
  // Scaling: fit, actual, fill
  assert.equal(normalizeAndValidatePrintSettings(mockShopA, { scaling: 'fit' }).valid, true);
  assert.equal(normalizeAndValidatePrintSettings(mockShopA, { scaling: 'actual' }).valid, true);
  assert.equal(normalizeAndValidatePrintSettings(mockShopA, { scaling: 'fill' }).valid, true);

  // Custom scale percentage: 50% - 200%
  const validScale = normalizeAndValidatePrintSettings(mockShopA, { scaling: 'custom', scale_percent: 125 });
  assert.equal(validScale.valid, true);
  assert.equal(validScale.normalized.scaling.percent, 125);

  const invalidScaleLow = normalizeAndValidatePrintSettings(mockShopA, { scaling: 'custom', scale_percent: 20 });
  assert.equal(invalidScaleLow.valid, false);
  assert.match(invalidScaleLow.error, /between 50% and 200%/i);

  const invalidScaleHigh = normalizeAndValidatePrintSettings(mockShopA, { scaling: 'custom', scale_percent: 300 });
  assert.equal(invalidScaleHigh.valid, false);
  assert.match(invalidScaleHigh.error, /between 50% and 200%/i);

  // Margins: default, minimum, custom
  assert.equal(normalizeAndValidatePrintSettings(mockShopA, { margins: 'default' }).valid, true);
  assert.equal(normalizeAndValidatePrintSettings(mockShopA, { margins: 'minimum' }).valid, true);
});

test('Phase 3 - 7. Shop-Specific Pricing Engine, Surcharges & Minimum Order Amount', () => {
  // Shop A: A3 color duplex (rate: 12.0) + A3 paper surcharge (+5.0) = 17.0 per sheet
  // 1 file, 2 pages, duplex 1-up -> 1 physical sheet * 2 copies = 2 impressions * 17.0 = 34.0
  // + staple finishing (2.0 * 2 copies = 4.0) = 38.0
  const quoteA = calculateShopOrderQuote(mockShopA, [{
    pages: 2,
    settings: {
      paper_size: 'A3',
      color_mode: 'color',
      sides: 'double_long',
      copies: 2,
      finishing: ['staple']
    }
  }]);
  assert.equal(quoteA.items[0].unitPrice, 17.0);
  assert.equal(quoteA.items[0].finishingCost, 4.0);
  assert.equal(quoteA.total, 38.0);

  // Minimum order amount enforcement:
  // Shop A has min_order_amount = 10.0
  // Small 1 page B/W print (rate: 2.50) without discount = 2.50 -> must adjust to 10.0
  const quoteSmall = calculateShopOrderQuote(mockShopA, [{
    pages: 1,
    settings: { paper_size: 'A4', color_mode: 'bw', sides: 'single', copies: 1 }
  }]);
  assert.equal(quoteSmall.grossTotal, 2.5);
  assert.equal(quoteSmall.minOrderAdjustment, 7.5);
  assert.equal(quoteSmall.total, 10.0);

  // Volume discount:
  // Shop A: 50-99 pages gives 5% discount
  // 60 sheets B/W A4 (rate 2.50) = 150.0. 5% discount = 7.50. Total = 142.50
  const quoteVolume = calculateShopOrderQuote(mockShopA, [{
    pages: 60,
    settings: { paper_size: 'A4', color_mode: 'bw', sides: 'single', copies: 1 }
  }]);
  assert.equal(quoteVolume.discountPercent, 5);
  assert.equal(quoteVolume.discountAmount, 7.5);
  assert.equal(quoteVolume.total, 142.5);
});

test('Phase 3 - 8. Security Precheck: Customer ID Session Verification & Mismatch Rejection', async () => {
  const shop = await shopRepository.getById('shop_smart_print');
  const mockIo = createMockIo();

  // Create real test customer and session
  const customer = store.createCustomer({
    id: 'cust_phase3_test_123',
    name: 'Phase3 Verified Customer',
    phone: '9888877777',
    email: 'phase3@test.com'
  });
  const sessionToken = `test_token_phase3_${Date.now()}`;
  customerSessions.set(sessionToken, { customerId: customer.id, expiresAt: Date.now() + CUSTOMER_SESSION_TTL_MS });

  // Case A: Unauthenticated request specifying customer_id -> 401
  const reqUnauth = {
    app: { get: () => mockIo },
    headers: {},
    body: {
      shopId: shop.id,
      customer_id: customer.id, // Specifying customer_id without auth token!
      customer_name: 'Impostor',
      files: [{ storedName: 'doc_sample.pdf', originalName: 'doc.pdf', pages: 1 }]
    }
  };
  const resUnauth = createMockRes();
  await handleCanonicalOrderCreation(reqUnauth, resUnauth);
  assert.equal(resUnauth.statusCode, 401);
  assert.match(resUnauth.data.message, /Unauthenticated requests cannot specify customer_id/i);

  // Case B: Authenticated request with mismatched customer_id -> 403
  const reqMismatch = {
    app: { get: () => mockIo },
    headers: { authorization: `Bearer ${sessionToken}` },
    body: {
      shopId: shop.id,
      customer_id: 'cust_victim_99999', // Mismatched customer ID!
      customer_name: 'Customer A',
      files: [{ storedName: 'doc_sample.pdf', originalName: 'doc.pdf', pages: 1 }]
    }
  };
  const resMismatch = createMockRes();
  await handleCanonicalOrderCreation(reqMismatch, resMismatch);
  assert.equal(resMismatch.statusCode, 403);
  assert.match(resMismatch.data.message, /Supplied customer_id does not match the authenticated session/i);

  // Case C: Authenticated request with matching session -> 201 Created & customer_id set
  const reqValidAuth = {
    app: { get: () => mockIo },
    headers: { authorization: `Bearer ${sessionToken}` },
    body: {
      shopId: shop.id,
      customer_id: customer.id,
      paymentMethod: 'cash',
      files: [{
        storedName: 'doc_sample.pdf',
        originalName: 'report.pdf',
        pages: 4,
        settings: { color: 'bw', sides: 'single', copies: 1 }
      }]
    }
  };
  const resValidAuth = createMockRes();
  await handleCanonicalOrderCreation(reqValidAuth, resValidAuth);
  assert.equal(resValidAuth.statusCode, 201);
  assert.equal(resValidAuth.data.success, true);

  const orderAuth = await orderRepository.getById(resValidAuth.data.data.id);
  assert.ok(orderAuth);
  assert.equal(orderAuth.customer_id, customer.id);

  // Case D: Guest checkout -> customer_id is strictly null
  const reqGuest = {
    app: { get: () => mockIo },
    headers: {},
    body: {
      shopId: shop.id,
      customer_name: 'Walk-in Guest',
      customer_phone: '9111122222',
      paymentMethod: 'cash',
      files: [{
        storedName: 'doc_sample.pdf',
        originalName: 'guest.pdf',
        pages: 2,
        settings: { color: 'bw', sides: 'single', copies: 1 }
      }]
    }
  };
  const resGuest = createMockRes();
  await handleCanonicalOrderCreation(reqGuest, resGuest);
  assert.equal(resGuest.statusCode, 201);
  assert.equal(resGuest.data.success, true);

  const orderGuest = await orderRepository.getById(resGuest.data.data.id);
  assert.ok(orderGuest);
  assert.equal(orderGuest.customer_id, null);
});

test('Phase 3 - 9. Order Data Compatibility & Metadata Storage', async () => {
  const shop = await shopRepository.getById('shop_smart_print');
  const mockIo = createMockIo();

  const req = {
    app: { get: () => mockIo },
    headers: {},
    body: {
      shopId: shop.id,
      customer_name: 'Compatibility Customer',
      customer_phone: '9333344444',
      paymentMethod: 'cash',
      files: [{
        storedName: 'doc_compat.pdf',
        originalName: 'final_presentation.pdf',
        pages: 16,
        settings: {
          color: 'color',
          sides: 'double_long',
          copies: 2,
          paperSize: 'A4',
          orientation: 'landscape',
          pagesPerSheet: 4,
          pageRange: 'custom',
          pageRangeInput: '1-8',
          scaling: 'fit',
          margins: 'minimum'
        }
      }]
    }
  };

  const res = createMockRes();
  await handleCanonicalOrderCreation(req, res);
  assert.equal(res.statusCode, 201);

  const order = await orderRepository.getById(res.data.data.id);
  assert.ok(order);

  // Document metadata verified
  assert.equal(order.files[0].original_name, 'final_presentation.pdf');
  assert.equal(order.files[0].pages, 16);

  // Normalized print config verified
  assert.equal(order.print_config.color_mode, 'color');
  assert.equal(order.print_config.sides, 'double_long');
  assert.equal(order.print_config.paper_size, 'A4');
  assert.equal(order.print_config.copies, 2);
  assert.equal(order.print_config.orientation, 'landscape');
  assert.equal(order.print_config.pages_per_sheet, 4);

  // Pricing breakdown verified
  assert.ok(order.pricing_breakdown);
  assert.ok(order.pricing_breakdown.items.length > 0);
  assert.equal(order.pricing_breakdown.copies, 2);
  assert.ok(order.pricing_breakdown.total_amount > 0);
});
