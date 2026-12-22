import express from 'express';
import { store } from '../data/store.js';
import { getShopAvailability } from '../services/shopAvailability.js';
import { getShopPublicPaymentSummary } from '../services/payments/paymentRepository.js';
import { getPublicShopCoupons } from '../services/coupons.js';
import { getWhatsAppConfig, isShopWhatsAppUploadEnabled } from '../services/whatsappService.js';
import { shopRepository, activeDatabaseMode } from '../repositories/index.js';

const router = express.Router();

/**
 * Public Endpoint: Search active print shops by name, slug, ID, or city.
 * E.g., /api/shops/search?q=mahesh
 */
router.get('/search', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim().toLowerCase();
    let shops = [];
    if (activeDatabaseMode === 'local') {
      shops = Array.isArray(store.shops) ? store.shops : [];
    } else {
      shops = await shopRepository.getAll().catch(() => []);
      if (!Array.isArray(shops) || shops.length === 0) {
        shops = Array.isArray(store.shops) ? store.shops : [];
      }
    }

    const active = shops.filter(s => s && s.slug && s.status !== 'suspended' && s.status !== 'deleted');
    const filtered = q
      ? active.filter(s => {
          const haystack = [s.name, s.slug, s.id, s.city, s.address]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          return haystack.includes(q);
        })
      : active;

    const results = filtered.slice(0, 10).map(s => {
      const avail = getShopAvailability(s);
      return {
        id: s.id,
        name: s.name,
        slug: s.slug,
        city: s.city || '',
        address: s.address || '',
        logo: s.logo || s.logo_url || null,
        agent_online: avail.available,
        open: avail.open
      };
    });

    return res.json({ success: true, data: results });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Failed to search shops.' });
  }
});

/**
 * Public Endpoint: Used by customers scanning the QR code at the shop.
 * E.g., /api/shops/smart-printing
 */
router.get('/:slug', async (req, res) => {
  const { slug } = req.params;
  const shop = activeDatabaseMode === 'local'
    ? store.getShopBySlug(slug)
    : await shopRepository.getBySlug(slug);

  if (!shop) {
    return res.status(404).json({
      success: false,
      message: `Shop '${slug}' not found. Please verify the QR code.`
    });
  }

  // Return public-safe information (exclude internal tokens & secrets)
  const availability = getShopAvailability(shop);
  const paymentSummary = getShopPublicPaymentSummary(shop.id);
  const waConfig = getWhatsAppConfig();
  const waUploadEnabled = waConfig.centralEnabled ? await isShopWhatsAppUploadEnabled(shop.id) : Boolean(shop.whatsapp_number || shop.settings?.whatsapp_number);
  const publicData = {
    id: shop.id,
    name: shop.name,
    slug: shop.slug,
    address: shop.address,
    city: shop.city,
    phone: shop.phone,
    whatsapp_number: shop.whatsapp_number || shop.settings?.whatsapp_number || null,
    whatsapp_bot_number: waConfig.businessNumber || shop.whatsapp_number || shop.settings?.whatsapp_number || null,
    whatsapp_central_enabled: waConfig.centralEnabled,
    whatsapp_upload_enabled: waUploadEnabled,
    email: shop.email || null,
    logo: shop.logo || shop.logo_url || null,
    tagline: shop.tagline || shop.settings?.tagline || null,
    agent_online: availability.available,
    availability_reason: availability.reason,
    device_capabilities: availability.device_capabilities || { has_printer: true, has_xerox: true, printer_count: 0, xerox_count: 0 },
    availability: {
      open: availability.open,
      available: availability.available,
      accepting_orders: availability.accepting_orders,
      reason: availability.reason,
      status_banner: availability.status_banner,
      hours_today: availability.hours_today,
      next_open_day: availability.next_open_day,
      next_open_time: availability.next_open_time,
    },
    working_hours: shop.settings?.working_hours || null,
    accept_online_payments: paymentSummary.pay_online_enabled,
    accept_cash_at_counter: paymentSummary.pay_at_counter_enabled,
    payment_gateway: paymentSummary,
    pricing: shop.pricing,
    services: Array.isArray(shop.services) ? shop.services.filter(s => s.enabled) : [],
    coupons: getPublicShopCoupons(shop)
  };

  return res.json({ success: true, data: publicData });
});

/**
 * Shop owners must register with credentials through /api/auth/register.
 * This endpoint must never create a tenant without an owner account.
 */
router.post('/register', (req, res) => res.status(410).json({
  success: false,
  message: 'Use /api/auth/register to create a shop owner account.'
}));

export default router;

