import express from 'express';
import path from 'path';
import multer from 'multer';
import { v4 as uuidv4 } from 'uuid';
import { store, defaultStationeryProducts } from '../data/store.js';
import { verifyShopSession } from './auth.js';
import { persistOrder } from '../services/orderPersistence.js';
import { shopRepository, activeDatabaseMode } from '../repositories/index.js';
import { commitOrderQuota, releaseOrderQuota, reserveOrderQuota } from '../services/subscriptions/orderQuota.js';
import { 
  validateImageBuffer, 
  saveProductImagePersistent,
  readProductImageBuffer,
  deleteProductImagePersistent,
  MAX_IMAGE_SIZE_BYTES 
} from '../services/productImageStorage.js';

const router = express.Router();

async function resolvePublicShop(slug) {
  if (activeDatabaseMode === 'local') return store.getShopBySlug(slug);
  const persistedShop = await shopRepository.getBySlug(slug);
  if (!persistedShop) return null;
  let cachedShop = store.getShopById(persistedShop.id);
  if (!cachedShop) {
    cachedShop = { ...persistedShop, products: undefined };
    store.shops.push(cachedShop);
  } else {
    Object.assign(cachedShop, persistedShop);
  }
  const products = await store.getShopProductsFromDb(persistedShop.id, cachedShop);
  return { ...cachedShop, ...persistedShop, products };
}

// Memory storage for product images to allow header & magic bytes inspection before writing to disk
const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_SIZE_BYTES }
});

// Serve product images publicly with strict path validation and cloud database/storage fallback
router.get('/images/:filename', async (req, res) => {
  const { filename } = req.params;
  try {
    const found = await readProductImageBuffer(filename);
    if (!found) {
      return res.status(404).json({ success: false, message: 'Image not found or invalid filename.' });
    }

    res.setHeader('Content-Type', found.contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    if (found.filePath) {
      return res.sendFile(found.filePath);
    }
    return res.send(found.buffer);
  } catch (err) {
    return res.status(500).json({ success: false, message: `Unable to load product image: ${err.message}` });
  }
});

/**
 * Helper to prepare and validate a customer product order against shop catalog.
 * Performs stock verification and authoritative total calculation.
 */
export function prepareProductOrder(catalog, items) {
  if (!Array.isArray(items) || items.length === 0 || items.length > 100) {
    return { error: 'Cart must contain between 1 and 100 product lines.' };
  }

  const quantities = new Map();
  for (const item of items) {
    if (!item || typeof item.id !== 'string' || !Number.isInteger(Number(item.quantity))
      || Number(item.quantity) < 1 || Number(item.quantity) > 1000) {
      return { error: 'Each cart item needs a product ID and a whole-number quantity from 1 to 1,000.' };
    }
    const nextQuantity = (quantities.get(item.id) || 0) + Number(item.quantity);
    if (nextQuantity > 1000) return { error: 'A product quantity cannot exceed 1,000 per order.' };
    quantities.set(item.id, nextQuantity);
  }

  const orderItems = [];
  let totalAmount = 0;
  for (const [productId, quantity] of quantities) {
    const product = catalog.find(entry => entry.id === productId);
    if (!product) {
      return { error: 'One or more products are no longer available in this shop.' };
    }
    
    // Check product status and availability
    const isActive = product.status ? (product.status === 'active') : (product.enabled !== false);
    const isAvailable = isActive && (product.available !== false);
    if (!isAvailable) {
      return { error: `${product.name} is currently unavailable for purchase.` };
    }

    const stock = Number(product.stock);
    if (!Number.isInteger(stock) || stock < quantity) {
      return { error: `${product.name} does not have enough stock.` };
    }

    const price = Number(product.price);
    if (!Number.isFinite(price) || price < 0) {
      return { error: `${product.name} has an invalid price and cannot be ordered.` };
    }

    const subtotal = Number((price * quantity).toFixed(2));
    totalAmount += subtotal;
    orderItems.push({
      id: product.id,
      name: product.name,
      category: product.category || 'Stationery',
      price,
      quantity,
      subtotal,
      image: product.image || ''
    });
  }

  return {
    orderItems,
    totalAmount: Number(totalAmount.toFixed(2)),
    inventoryUpdates: orderItems.map(item => ({
      id: item.id,
      stock: Number(catalog.find(p => p.id === item.id).stock) - item.quantity
    }))
  };
}

function normalizeProductGallery(rawImages, rawImage = '') {
  const list = Array.isArray(rawImages)
    ? rawImages.filter(u => typeof u === 'string').map(u => u.trim()).filter(Boolean)
    : [];
  const primary = typeof rawImage === 'string' ? rawImage.trim() : '';
  if (primary && !list.includes(primary)) {
    list.unshift(primary);
  }
  const deduped = Array.from(new Set(list)).slice(0, 6);
  return {
    image: deduped[0] || '',
    images: deduped
  };
}

/**
 * Public Shop Products (for Customers browsing a shop's catalogue)
 * GET /api/products/shop/:slug?category=...&search=...
 */
router.get('/shop/:slug', async (req, res) => {
  const { slug } = req.params;
  const { category, search } = req.query;
  const shop = await resolvePublicShop(slug);
  if (!shop) return res.status(404).json({ success: false, message: 'Shop not found.' });

  const allProducts = store.ensureShopProducts(shop);

  // Extract all categories available in active products
  const categorySet = new Set(['All']);
  for (const p of allProducts) {
    const isActive = p.status ? (p.status === 'active') : (p.enabled !== false);
    if (p.category && isActive) {
      categorySet.add(p.category.trim());
    }
  }

  // Filter to active and available products for customers
  let products = allProducts.filter(p => {
    const isActive = p.status ? (p.status === 'active') : (p.enabled !== false);
    const isAvailable = (p.available !== false);
    return isActive && isAvailable;
  });

  // Filter by category if requested
  if (category && category !== 'All' && category !== 'all') {
    const catLower = category.toLowerCase();
    products = products.filter(p => p.category?.toLowerCase() === catLower);
  }

  // Filter by search query if requested
  if (search && search.trim()) {
    const q = search.trim().toLowerCase();
    products = products.filter(p => 
      p.name?.toLowerCase().includes(q) || 
      p.description?.toLowerCase().includes(q) ||
      p.category?.toLowerCase().includes(q)
    );
  }

  const normalized = products.map((p) => {
    const gallery = normalizeProductGallery(p.images, p.image || p.image_url || '');
    return {
      ...p,
      image: gallery.image,
      images: gallery.images
    };
  });

  return res.json({ 
    success: true, 
    data: normalized,
    categories: Array.from(categorySet)
  });
});

/**
 * Customer Cart Quote Preview
 * POST /api/products/shop/:slug/quote
 */
router.post('/shop/:slug/quote', async (req, res) => {
  const { slug } = req.params;
  const { items } = req.body;
  const shop = await resolvePublicShop(slug);
  if (!shop) return res.status(404).json({ success: false, message: 'Shop not found.' });

  const catalog = store.ensureShopProducts(shop);
  const prepared = prepareProductOrder(catalog, items);
  if (prepared.error) return res.status(400).json({ success: false, message: prepared.error });

  return res.json({
    success: true,
    data: {
      items: prepared.orderItems,
      totalAmount: prepared.totalAmount,
      itemsCount: prepared.orderItems.length
    }
  });
});

/**
 * Customer Checkout for Stationery Products (Phase 3B Pickup Orders)
 * POST /api/products/shop/:slug/order
 */
router.post('/shop/:slug/order', async (req, res) => {
  const { slug } = req.params;
  const { 
    customer_name, 
    customer_phone, 
    customer_email, 
    customer_id, 
    items, 
    payment_method = 'counter', 
    notes 
  } = req.body;

  const shop = await resolvePublicShop(slug);
  if (!shop) return res.status(404).json({ success: false, message: 'Shop not found.' });

  if (shop.status === 'suspended') {
    return res.status(403).json({ success: false, message: 'This shop is currently suspended.' });
  }

  const catalog = store.ensureShopProducts(shop);
  const prepared = prepareProductOrder(catalog, items);
  if (prepared.error) return res.status(400).json({ success: false, message: prepared.error });

  const { orderItems, totalAmount } = prepared;

  const isCash = ['cash', 'counter', 'pay_at_counter'].includes(String(payment_method).toLowerCase());
  const paymentStatus = isCash ? 'pay_at_counter' : 'pending';
  const orderId = `ORD-ST-${Date.now().toString(36).toUpperCase()}-${Math.floor(1000 + Math.random() * 9000)}`;
  let quotaReservationIds;
  try {
    quotaReservationIds = await reserveOrderQuota({ shop, orderId });
  } catch (error) {
    return res.status(Number.isInteger(error.statusCode) ? error.statusCode : 500)
      .json({ success: false, code: error.code, message: error.message });
  }

  // Atomically update inventory
  for (const update of prepared.inventoryUpdates) {
    const product = catalog.find(item => item.id === update.id);
    if (product) {
      product.stock = update.stock;
      if (product.stock === 0) {
        // Automatically mark out of stock if 0
        product.available = false;
      }
    }
  }
  store.persistShops();
  await store.syncProductsToDb(shop.id, catalog, { markInitialized: true }).catch((err) => {
    console.warn('[Products] Stock sync warning after order creation:', err.message);
  });

  const orderNumber = `PN-${Math.floor(1000 + Math.random() * 9000)}`;

  const newOrder = {
    id: orderId,
    order_number: orderNumber,
    shop_id: shop.id,
    customer_name: customer_name || 'Walk-in Customer',
    customer_phone: customer_phone || '',
    customer_email: customer_email || '',
    customer_id: customer_id || null,
    summary: { subscription_quota_reservations: quotaReservationIds },
    type: 'product_pickup',
    items: orderItems,
    notes: notes || '',
    pricing_breakdown: {
      printing_charges: 0,
      product_charges: totalAmount,
      total_amount: totalAmount,
      items_count: orderItems.length,
      products: orderItems
    },
    payment: {
      method: isCash ? 'cash' : 'upi',
      status: paymentStatus
    },
    subscription_quota_reservations: quotaReservationIds,
    status: 'queued',
    created_at: new Date().toISOString()
  };

  try {
    await persistOrder(newOrder);
  } catch (error) {
    try {
      await releaseOrderQuota({ shopId: shop.id, reservationIds: quotaReservationIds });
    } catch (releaseError) {
      console.error('[Products] Failed to release quota reservations after persistence failure:', {
        shopId: shop.id,
        orderId,
        reservationIds: quotaReservationIds,
        error: releaseError.message
      });
    }
    console.error('[Products] Order persistence failed:', error);
    return res.status(503).json({ success: false, message: 'Order could not be saved. Please retry.' });
  }
  try {
    await commitOrderQuota({ shopId: shop.id, reservationIds: quotaReservationIds });
  } catch (error) {
    console.error('[Products] Quota reservation remains held after order persistence:', {
      shopId: shop.id,
      orderId,
      reservationIds: quotaReservationIds,
      error: error.message
    });
  }

  // Notify merchant in real-time
  const io = req.app.get ? req.app.get('io') : null;
  if (io) {
    io.to(`shop_${shop.id}`).emit('ORDER_CREATED', newOrder);
  }

  return res.status(201).json({ success: true, data: newOrder });
});

// ===========================================================================
// ADMIN PRODUCT MANAGEMENT (Restricted to Shop Owners & Managers)
// ===========================================================================

router.use('/admin', (req, res, next) => {
  const requestedShopId = req.query.shop_id || req.body?.shop_id;
  return verifyShopSession(req, res, () => {
    const role = req.shopMembership?.role;
    if (role && !['shop_owner', 'shop_manager'].includes(role)) {
      return res.status(403).json({ success: false, message: 'Only shop owners and managers can manage products.' });
    }
    req.adminShopId = req.shopMembership?.shop_id || requestedShopId || 'shop_smart_print';
    return next();
  }, requestedShopId);
});

async function resolveAdminShop(req) {
  let shop = store.getShopById(req.adminShopId);
  if (!shop && activeDatabaseMode !== 'local') {
    const persisted = await shopRepository.getById(req.adminShopId).catch(() => null);
    if (persisted) {
      shop = { ...persisted, products: undefined };
      store.shops.push(shop);
    }
  }
  if (shop && activeDatabaseMode !== 'local') {
    await store.getShopProductsFromDb(shop.id, shop);
  }
  return shop || null;
}

/**
 * GET /api/products/admin
 * Retrieve all products for the authenticated merchant's shop
 */
router.get('/admin', async (req, res) => {
  const shop = await resolveAdminShop(req);
  if (!shop) return res.status(404).json({ success: false, message: 'Shop not found.' });

  const catalog = store.ensureShopProducts(shop);
  const data = catalog.map((p) => {
    const gallery = normalizeProductGallery(p.images, p.image || p.image_url || '');
    return { ...p, image: gallery.image, images: gallery.images };
  });
  return res.json({ success: true, data });
});

/**
 * POST /api/products/admin
 * Add a new product to the shop catalogue
 */
router.post('/admin', async (req, res) => {
  const { 
    name, 
    description = '', 
    category = 'Stationery', 
    price, 
    original_price = null, 
    stock, 
    sku, 
    image = '', 
    images = [],
    available = true, 
    status = 'active',
    enabled = true 
  } = req.body;

  const shop = await resolveAdminShop(req);
  if (!shop) return res.status(404).json({ success: false, message: 'Shop not found.' });

  if (typeof name !== 'string' || name.trim().length < 2 || name.trim().length > 100) {
    return res.status(400).json({ success: false, message: 'Product name must be between 2 and 100 characters.' });
  }

  const numPrice = Number(price);
  if (!Number.isFinite(numPrice) || numPrice < 0) {
    return res.status(400).json({ success: false, message: 'Selling price must be a non-negative number.' });
  }

  const numStock = Number(stock);
  if (!Number.isInteger(numStock) || numStock < 0) {
    return res.status(400).json({ success: false, message: 'Stock quantity must be a non-negative whole number.' });
  }

  let numOriginalPrice = null;
  if (original_price !== null && original_price !== undefined && original_price !== '') {
    numOriginalPrice = Number(original_price);
    if (!Number.isFinite(numOriginalPrice) || numOriginalPrice < 0) {
      return res.status(400).json({ success: false, message: 'Original price must be a non-negative number.' });
    }
  }

  const catalog = store.ensureShopProducts(shop);
  const prevSnapshot = structuredClone(catalog);
  const prevInitialized = shop.settings?.products_initialized;

  const isEnabled = status === 'active' && Boolean(enabled);
  const isAvailable = Boolean(available) && numStock > 0;
  const gallery = normalizeProductGallery(images, image);

  const newProduct = {
    id: `prod_${uuidv4().slice(0, 8)}`,
    shop_id: shop.id,
    name: name.trim(),
    description: typeof description === 'string' ? description.trim() : '',
    category: typeof category === 'string' && category.trim() ? category.trim() : 'Stationery',
    price: numPrice,
    original_price: numOriginalPrice,
    stock: numStock,
    sku: sku || `SKU-${Date.now().toString(36).toUpperCase()}`,
    image: gallery.image,
    images: gallery.images,
    available: isAvailable,
    status: isEnabled ? 'active' : 'disabled',
    enabled: isEnabled,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  };

  catalog.push(newProduct);
  try {
    await store.syncProductsToDb(shop.id, catalog, { throwOnError: true, markInitialized: true });
    shop.settings = { ...(shop.settings || {}), products_initialized: true };
    store.persistShops();
    return res.status(201).json({ success: true, data: newProduct });
  } catch (err) {
    shop.products = prevSnapshot;
    if (shop.settings) shop.settings.products_initialized = prevInitialized;
    return res.status(500).json({ success: false, message: `Could not save product to database: ${err.message}` });
  }
});

/**
 * PUT /api/products/admin/:id
 * Edit an existing product in the shop catalogue
 */
router.put('/admin/:id', async (req, res) => {
  const { id } = req.params;
  const { 
    name, 
    description, 
    category, 
    price, 
    original_price, 
    stock, 
    sku, 
    image, 
    images,
    available, 
    status, 
    enabled 
  } = req.body;

  const shop = await resolveAdminShop(req);
  if (!shop) return res.status(404).json({ success: false, message: 'Shop not found.' });

  const catalog = store.ensureShopProducts(shop);
  const idx = catalog.findIndex(p => p.id === id);
  if (idx === -1) return res.status(404).json({ success: false, message: 'Product not found in this shop.' });

  const prevProductSnapshot = structuredClone(catalog[idx]);
  const prevInitialized = shop.settings?.products_initialized;
  const removedImageFiles = [];

  if (name !== undefined) {
    if (typeof name !== 'string' || name.trim().length < 2 || name.trim().length > 100) {
      return res.status(400).json({ success: false, message: 'Product name must be between 2 and 100 characters.' });
    }
    catalog[idx].name = name.trim();
  }

  if (description !== undefined) {
    catalog[idx].description = typeof description === 'string' ? description.trim() : '';
  }

  if (category !== undefined) {
    catalog[idx].category = typeof category === 'string' && category.trim() ? category.trim() : 'Stationery';
  }

  if (price !== undefined) {
    const numPrice = Number(price);
    if (!Number.isFinite(numPrice) || numPrice < 0) {
      return res.status(400).json({ success: false, message: 'Selling price must be a non-negative number.' });
    }
    catalog[idx].price = numPrice;
  }

  if (original_price !== undefined) {
    if (original_price === null || original_price === '') {
      catalog[idx].original_price = null;
    } else {
      const numOriginal = Number(original_price);
      if (!Number.isFinite(numOriginal) || numOriginal < 0) {
        return res.status(400).json({ success: false, message: 'Original price must be a non-negative number.' });
      }
      catalog[idx].original_price = numOriginal;
    }
  }

  if (stock !== undefined) {
    const numStock = Number(stock);
    if (!Number.isInteger(numStock) || numStock < 0) {
      return res.status(400).json({ success: false, message: 'Stock must be a non-negative whole number.' });
    }
    catalog[idx].stock = numStock;
    // If stock explicitly updated to 0 and available was not specified, update availability
    if (numStock === 0 && available === undefined) {
      catalog[idx].available = false;
    }
  }

  if (sku !== undefined) {
    catalog[idx].sku = String(sku || '').trim();
  }

  if (images !== undefined || image !== undefined) {
    const prevGallery = normalizeProductGallery(catalog[idx].images, catalog[idx].image);
    const nextGallery = images !== undefined
      ? normalizeProductGallery(images, image !== undefined ? image : '')
      : normalizeProductGallery((prevGallery.images || []).filter(u => u !== prevGallery.image), image);

    for (const oldImg of prevGallery.images) {
      if (!nextGallery.images.includes(oldImg) && oldImg.startsWith('/api/products/images/')) {
        removedImageFiles.push(path.basename(oldImg));
      }
    }
    catalog[idx].image = nextGallery.image;
    catalog[idx].images = nextGallery.images;
  }

  if (available !== undefined) {
    catalog[idx].available = Boolean(available);
  }

  if (status !== undefined || enabled !== undefined) {
    const isAct = status ? status === 'active' : Boolean(enabled);
    catalog[idx].status = isAct ? 'active' : 'disabled';
    catalog[idx].enabled = isAct;
  }

  catalog[idx].updated_at = new Date().toISOString();

  try {
    await store.syncProductsToDb(shop.id, catalog, { throwOnError: true, markInitialized: true });
    shop.settings = { ...(shop.settings || {}), products_initialized: true };
    store.persistShops();
    for (const oldFilename of removedImageFiles) {
      try { await deleteProductImagePersistent(shop.id, oldFilename); } catch {}
    }
    return res.json({ success: true, data: catalog[idx] });
  } catch (err) {
    catalog[idx] = prevProductSnapshot;
    if (shop.settings) shop.settings.products_initialized = prevInitialized;
    return res.status(500).json({ success: false, message: `Could not update product in database: ${err.message}` });
  }
});

/**
 * DELETE /api/products/admin/:id
 * Delete a product from the shop catalogue
 */
router.delete('/admin/:id', async (req, res) => {
  const { id } = req.params;
  const shop = await resolveAdminShop(req);
  if (!shop) return res.status(404).json({ success: false, message: 'Shop not found.' });

  const catalog = store.ensureShopProducts(shop);
  const target = catalog.find(p => p.id === id);
  if (!target) return res.status(404).json({ success: false, message: 'Product not found in this shop.' });

  const prevSnapshot = structuredClone(catalog);
  const prevInitialized = shop.settings?.products_initialized;
  const toDelete = normalizeProductGallery(target.images, target.image).images;

  shop.products = catalog.filter(p => p.id !== id);
  try {
    await store.syncProductsToDb(shop.id, shop.products, { throwOnError: true, markInitialized: true });
    shop.settings = { ...(shop.settings || {}), products_initialized: true };
    store.persistShops();
    for (const imgUrl of toDelete) {
      if (imgUrl.startsWith('/api/products/images/')) {
        const filename = path.basename(imgUrl);
        try { await deleteProductImagePersistent(shop.id, filename); } catch {}
      }
    }
    return res.json({ success: true, message: 'Product deleted successfully.' });
  } catch (err) {
    shop.products = prevSnapshot;
    if (shop.settings) shop.settings.products_initialized = prevInitialized;
    return res.status(500).json({ success: false, message: `Could not delete product from database: ${err.message}` });
  }
});

/**
 * POST /api/products/admin/upload-image
 * Upload a product image with file type and size validation + Supabase persistence
 */
router.post('/admin/upload-image', imageUpload.single('image'), async (req, res) => {
  const shop = await resolveAdminShop(req);
  if (!shop) return res.status(404).json({ success: false, message: 'Shop not found.' });

  if (!req.file || !req.file.buffer) {
    return res.status(400).json({ success: false, message: 'No image file uploaded.' });
  }

  const validation = validateImageBuffer(req.file.buffer, req.file.mimetype, req.file.originalname);
  if (!validation.valid) {
    return res.status(400).json({ success: false, message: validation.error });
  }

  try {
    const saved = await saveProductImagePersistent(shop.id, req.file.buffer, validation.canonicalExt);
    return res.status(201).json({
      success: true,
      data: {
        url: saved.url,
        filename: saved.filename,
        persisted_to: saved.persistedTo
      }
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: `Failed to save product image: ${err.message}` });
  }
});

/**
 * DELETE /api/products/admin/image/:filename
 * Delete an uploaded product image (with strict shop ownership verification)
 */
router.delete('/admin/image/:filename', async (req, res) => {
  const { filename } = req.params;
  const shop = await resolveAdminShop(req);
  if (!shop) return res.status(404).json({ success: false, message: 'Shop not found.' });

  const result = await deleteProductImagePersistent(shop.id, filename);
  if (!result.success) {
    return res.status(403).json({ success: false, message: result.error });
  }

  return res.json({ success: true, message: 'Product image deleted successfully.' });
});

export default router;
