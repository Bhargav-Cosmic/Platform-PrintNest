import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { store } from '../data/store.js';
import {
  evaluateShopCoupon,
  validateAndNormalizeCouponInput,
  getPublicShopCoupons,
} from '../services/coupons.js';
import ordersRouter, { buildCanonicalOrderQuoteContext, finalizeCanonicalOrderCreation } from '../routes/orders.js';

function createMockShop(coupons = []) {
  return {
    id: `shop_coupon_test_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: 'Test Print Shop',
    slug: `test-coupon-${Date.now()}`,
    status: 'active',
    subscription_plan: 'Growth',
    subscription_status: 'active',
    trial_days_left: 10,
    trial_ends_at: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString(),
    pricing_version: 1,
    pricing: {
      bw_single: 2,
      bw_double: 3,
      color_single: 10,
      color_double: 18,
      services: { printer_base: 2, xerox_base: 2, service_charge: 0, min_order_amount: 0 },
      sides: {
        printer: { bw: { single: 2, double_long: 3, double_short: 3 }, color: { single: 10, double_long: 18, double_short: 18 } },
        xerox: { bw: { single: 2, double_long: 2, double_short: 2 }, color: { single: 10, double_long: 10, double_short: 10 } }
      },
      paper_sizes: { A4: 0, A3: 6, A5: 0, Legal: 1, Letter: 0.5 },
      nup_discounts: { 1: 0, 2: 0, 3: 0, 4: 0, 6: 0, 8: 0, 9: 0, 16: 0 },
      paper_types: { plain: 0 },
      volume_discounts: [],
    },
    products: [
      { id: 'prd_spiral', name: 'Spiral Binding', category: 'Binding', price: 20, stock: 50, status: 'active', available: true }
    ],
    settings: {
      accept_orders: true,
      accept_cash_at_counter: true,
      coupons,
    },
  };
}

test('Coupon validation handles percent caps, flat discounts, scope, expiry, min order, and usage limits', () => {
  const c1 = validateAndNormalizeCouponInput({
    code: 'save20',
    title: '20% Off up to ₹30',
    discount_type: 'percent',
    discount_value: 20,
    max_discount: 30,
    min_order_amount: 50,
    applies_to: 'all',
  }).value;

  const cExpired = validateAndNormalizeCouponInput({
    code: 'OLD10',
    discount_type: 'flat',
    discount_value: 10,
    expires_at: '2020-01-01',
  }).value;

  const cProdOnly = validateAndNormalizeCouponInput({
    code: 'PROD5',
    discount_type: 'flat',
    discount_value: 5,
    applies_to: 'products',
  }).value;

  const cLimitReached = validateAndNormalizeCouponInput({
    code: 'MAXED',
    discount_type: 'flat',
    discount_value: 10,
    usage_limit: 2,
    used_count: 2,
  }).value;

  const shop = createMockShop([c1, cExpired, cProdOnly, cLimitReached]);

  // Public list hides expired & exhausted coupons
  const pub = getPublicShopCoupons(shop);
  assert.deepEqual(pub.map(c => c.code), ['SAVE20', 'PROD5']);

  // Min order check
  const belowMin = evaluateShopCoupon({ shop, code: 'SAVE20', printingSubtotal: 30, productSubtotal: 0 });
  assert.equal(belowMin.valid, false);
  assert.match(belowMin.error, /Minimum order of ₹50\.00/);

  // Percent + cap check (20% of ₹200 = ₹40 -> capped at ₹30)
  const capped = evaluateShopCoupon({ shop, code: 'save20', printingSubtotal: 150, productSubtotal: 50 });
  assert.equal(capped.valid, true);
  assert.equal(capped.discountAmount, 30);
  assert.equal(capped.finalTotal, 170);

  // Scope check: products only rejected when productSubtotal is 0
  const prodZero = evaluateShopCoupon({ shop, code: 'PROD5', printingSubtotal: 100, productSubtotal: 0 });
  assert.equal(prodZero.valid, false);

  const prodValid = evaluateShopCoupon({ shop, code: 'PROD5', printingSubtotal: 100, productSubtotal: 20 });
  assert.equal(prodValid.valid, true);
  assert.equal(prodValid.discountAmount, 5);
  assert.equal(prodValid.finalTotal, 115);

  // Expired & exhausted
  assert.equal(evaluateShopCoupon({ shop, code: 'OLD10', printingSubtotal: 100, productSubtotal: 0 }).valid, false);
  assert.equal(evaluateShopCoupon({ shop, code: 'MAXED', printingSubtotal: 100, productSubtotal: 0 }).valid, false);
});

test('Canonical order creation enforces coupon discount server-side and increments used_count', async () => {
  const coupon = validateAndNormalizeCouponInput({
    code: 'BILL15',
    discount_type: 'flat',
    discount_value: 15,
    min_order_amount: 10,
    applies_to: 'all',
  }).value;

  const shop = createMockShop([coupon]);
  await store.createShopAndSync(shop);

  try {
    const ctx = await buildCanonicalOrderQuoteContext({
      body: {
        shopId: shop.id,
        products: [{ id: 'prd_spiral', quantity: 2 }],
        couponCode: 'BILL15',
      }
    });
    assert.equal(ctx.errorStatus, undefined);
    assert.equal(ctx.productCharges, 40);
    assert.equal(ctx.couponDiscount, 15);
    assert.equal(ctx.authoritativeTotal, 25);

    const order = await finalizeCanonicalOrderCreation(ctx, { status: 'queued', emitCreatedEvent: false });
    assert.equal(order.pricing_breakdown.coupon_code, 'BILL15');
    assert.equal(order.pricing_breakdown.coupon_discount, 15);
    assert.equal(order.pricing_breakdown.total_amount, 25);

    // Verify coupon used_count incremented on shop
    const updatedShop = store.getShopById(shop.id);
    assert.equal(updatedShop.settings.coupons[0].used_count, 1);

    // Reject tampering with nonexistent coupon
    const badCtx = await buildCanonicalOrderQuoteContext({
      body: {
        shopId: shop.id,
        products: [{ id: 'prd_spiral', quantity: 1 }],
        couponCode: 'FAKE99',
      }
    });
    assert.equal(badCtx.errorStatus, 400);
  } finally {
    store.deleteShop(shop.id);
  }
});

test('POST /api/orders/validate-coupon returns valid breakdown over HTTP', async () => {
  const coupon = validateAndNormalizeCouponInput({
    code: 'PRINT10',
    discount_type: 'percent',
    discount_value: 10,
  }).value;
  const shop = createMockShop([coupon]);
  store.shops.push(shop);

  const app = express();
  app.use(express.json());
  app.use('/api/orders', ordersRouter);

  const server = await new Promise(resolve => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const port = server.address().port;
    const okRes = await fetch(`http://127.0.0.1:${port}/api/orders/validate-coupon`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ shopId: shop.id, couponCode: 'print10', printingSubtotal: 100, productSubtotal: 20 })
    });
    const okJson = await okRes.json();
    assert.equal(okRes.status, 200);
    assert.equal(okJson.success, true);
    assert.equal(okJson.data.discountAmount, 12);
    assert.equal(okJson.data.finalTotal, 108);

    const errRes = await fetch(`http://127.0.0.1:${port}/api/orders/validate-coupon`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ shopId: shop.id, couponCode: 'NOPE', printingSubtotal: 100, productSubtotal: 0 })
    });
    assert.equal(errRes.status, 400);
  } finally {
    server.close();
    const idx = store.shops.findIndex(s => s.id === shop.id);
    if (idx !== -1) {
      store.shops.splice(idx, 1);
      store.persistShops();
    }
  }
});
