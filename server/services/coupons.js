import { v4 as uuidv4 } from 'uuid';

export const COUPON_CODE_PATTERN = /^[A-Z0-9_-]{3,24}$/;
export const COUPON_DISCOUNT_TYPES = ['percent', 'flat'];
export const COUPON_APPLIES_TO = ['all', 'printing', 'products'];

export function normalizeCouponCode(code) {
  return String(code || '').trim().toUpperCase();
}

export function getShopCoupons(shop) {
  const list = shop?.settings?.coupons;
  return Array.isArray(list) ? list : [];
}

export function isCouponExpired(coupon, now = new Date()) {
  if (!coupon?.expires_at) return false;
  const raw = String(coupon.expires_at).trim();
  if (!raw) return false;
  // Date-only values (YYYY-MM-DD) stay valid through the end of that day UTC/local buffer
  const targetMs = /^\d{4}-\d{2}-\d{2}$/.test(raw)
    ? new Date(`${raw}T23:59:59.999Z`).getTime()
    : new Date(raw).getTime();
  if (!Number.isFinite(targetMs)) return false;
  return now.getTime() > targetMs;
}

export function isCouponExhausted(coupon) {
  const limit = Number(coupon?.usage_limit || 0);
  if (!Number.isFinite(limit) || limit <= 0) return false;
  return Number(coupon?.used_count || 0) >= limit;
}

export function getPublicShopCoupons(shop, now = new Date()) {
  return getShopCoupons(shop)
    .filter((c) => c && c.enabled !== false && c.show_to_customers !== false && !isCouponExpired(c, now) && !isCouponExhausted(c))
    .map((c) => ({
      id: c.id,
      code: c.code,
      title: c.title || '',
      discount_type: c.discount_type,
      discount_value: Number(c.discount_value),
      max_discount: c.max_discount ? Number(c.max_discount) : null,
      min_order_amount: Number(c.min_order_amount || 0),
      applies_to: c.applies_to || 'all',
      expires_at: c.expires_at || null,
    }));
}

export function validateAndNormalizeCouponInput(input = {}, existingId = null) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { error: 'Coupon payload must be an object.' };
  }

  const code = normalizeCouponCode(input.code);
  if (!COUPON_CODE_PATTERN.test(code)) {
    return { error: 'Coupon code must be 3–24 characters using letters, numbers, hyphens, or underscores.' };
  }

  const discountType = String(input.discount_type || 'percent').toLowerCase();
  if (!COUPON_DISCOUNT_TYPES.includes(discountType)) {
    return { error: 'Discount type must be either percent or flat.' };
  }

  const discountValue = Number(input.discount_value);
  if (!Number.isFinite(discountValue) || discountValue <= 0) {
    return { error: 'Discount value must be greater than 0.' };
  }
  if (discountType === 'percent' && discountValue > 100) {
    return { error: 'Percentage discount cannot exceed 100%.' };
  }

  const maxDiscountRaw = input.max_discount === '' || input.max_discount === null || input.max_discount === undefined
    ? null
    : Number(input.max_discount);
  if (maxDiscountRaw !== null && (!Number.isFinite(maxDiscountRaw) || maxDiscountRaw < 0)) {
    return { error: 'Maximum discount cap must be 0 or greater.' };
  }

  const minOrderAmount = Number(input.min_order_amount || 0);
  if (!Number.isFinite(minOrderAmount) || minOrderAmount < 0) {
    return { error: 'Minimum order amount must be 0 or greater.' };
  }

  const appliesTo = String(input.applies_to || 'all').toLowerCase();
  if (!COUPON_APPLIES_TO.includes(appliesTo)) {
    return { error: 'Coupon scope must be all, printing, or products.' };
  }

  const usageLimitRaw = input.usage_limit === '' || input.usage_limit === null || input.usage_limit === undefined
    ? null
    : Number(input.usage_limit);
  if (usageLimitRaw !== null && (!Number.isInteger(usageLimitRaw) || usageLimitRaw < 0)) {
    return { error: 'Usage limit must be a whole number (or blank for unlimited).' };
  }

  let expiresAt = null;
  if (input.expires_at && String(input.expires_at).trim()) {
    const rawDate = String(input.expires_at).trim();
    const parsed = new Date(rawDate);
    if (Number.isNaN(parsed.getTime())) {
      return { error: 'Expiry date is invalid.' };
    }
    expiresAt = rawDate;
  }

  return {
    value: {
      id: existingId || `cpn_${uuidv4().slice(0, 8)}`,
      code,
      title: String(input.title || '').trim().slice(0, 80),
      discount_type: discountType,
      discount_value: Number(discountValue.toFixed(2)),
      max_discount: maxDiscountRaw && maxDiscountRaw > 0 ? Number(maxDiscountRaw.toFixed(2)) : null,
      min_order_amount: Number(minOrderAmount.toFixed(2)),
      applies_to: appliesTo,
      usage_limit: usageLimitRaw && usageLimitRaw > 0 ? usageLimitRaw : null,
      used_count: Math.max(0, Math.floor(Number(input.used_count || 0))),
      expires_at: expiresAt,
      enabled: input.enabled !== false,
      show_to_customers: input.show_to_customers !== false,
      created_at: input.created_at || new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }
  };
}

/**
 * Validates a coupon code against a specific shop's catalog and order subtotals.
 * Never trusts client-supplied discount numbers.
 */
export function evaluateShopCoupon({
  shop,
  code,
  printingSubtotal = 0,
  productSubtotal = 0,
  now = new Date(),
}) {
  const cleanCode = normalizeCouponCode(code);
  if (!cleanCode) {
    return { valid: false, error: 'Please enter a coupon code.' };
  }

  const coupons = getShopCoupons(shop);
  const coupon = coupons.find((c) => normalizeCouponCode(c.code) === cleanCode);
  if (!coupon) {
    return { valid: false, error: `Coupon "${cleanCode}" is not valid for this shop.` };
  }
  if (coupon.enabled === false) {
    return { valid: false, error: `Coupon "${cleanCode}" is currently inactive.` };
  }
  if (isCouponExpired(coupon, now)) {
    return { valid: false, error: `Coupon "${cleanCode}" has expired.` };
  }
  if (isCouponExhausted(coupon)) {
    return { valid: false, error: `Coupon "${cleanCode}" has reached its redemption limit.` };
  }

  const safePrinting = Math.max(0, Number(printingSubtotal) || 0);
  const safeProducts = Math.max(0, Number(productSubtotal) || 0);
  const itemsSubtotal = Number((safePrinting + safeProducts).toFixed(2));

  const minReq = Number(coupon.min_order_amount || 0);
  if (minReq > 0 && itemsSubtotal < minReq) {
    return {
      valid: false,
      error: `Minimum order of ₹${minReq.toFixed(2)} required to apply "${cleanCode}".`
    };
  }

  const scope = coupon.applies_to || 'all';
  let eligibleSubtotal = itemsSubtotal;
  if (scope === 'printing') {
    eligibleSubtotal = safePrinting;
    if (eligibleSubtotal <= 0) {
      return { valid: false, error: `Coupon "${cleanCode}" applies to print documents only.` };
    }
  } else if (scope === 'products') {
    eligibleSubtotal = safeProducts;
    if (eligibleSubtotal <= 0) {
      return { valid: false, error: `Coupon "${cleanCode}" applies to stationery products only.` };
    }
  }

  if (eligibleSubtotal <= 0) {
    return { valid: false, error: 'Cannot apply coupon to a ₹0.00 order.' };
  }

  let discountAmount = 0;
  if (coupon.discount_type === 'percent') {
    discountAmount = eligibleSubtotal * (Number(coupon.discount_value) / 100);
    if (coupon.max_discount && Number(coupon.max_discount) > 0) {
      discountAmount = Math.min(discountAmount, Number(coupon.max_discount));
    }
  } else {
    discountAmount = Number(coupon.discount_value);
  }

  discountAmount = Number(Math.min(eligibleSubtotal, Math.max(0, discountAmount)).toFixed(2));
  const finalTotal = Number(Math.max(0, itemsSubtotal - discountAmount).toFixed(2));

  return {
    valid: true,
    coupon: {
      id: coupon.id,
      code: coupon.code,
      title: coupon.title || '',
      discount_type: coupon.discount_type,
      discount_value: Number(coupon.discount_value),
      max_discount: coupon.max_discount ? Number(coupon.max_discount) : null,
      min_order_amount: minReq,
      applies_to: scope,
    },
    discountAmount,
    printingSubtotal: safePrinting,
    productSubtotal: safeProducts,
    itemsSubtotal,
    finalTotal,
  };
}
