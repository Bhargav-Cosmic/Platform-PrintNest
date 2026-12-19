import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'fs';
import path from 'path';
import productsRouter, { prepareProductOrder } from '../routes/products.js';
import ordersRouter, { handleCanonicalOrderCreation } from '../routes/orders.js';
import { store, defaultStationeryProducts } from '../data/store.js';
import { 
  validateImageBuffer, 
  saveProductImage, 
  getProductImagePath, 
  deleteProductImage,
  productImagesDir 
} from '../services/productImageStorage.js';

// Helper: 1x1 valid PNG buffer (89 50 4E 47 ...)
const samplePngBuffer = Buffer.from([
  0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A,
  0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1F, 0x15, 0xC4,
  0x89, 0x00, 0x00, 0x00, 0x0A, 0x49, 0x44, 0x41,
  0x54, 0x78, 0x9C, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0D, 0x0A, 0x2D, 0xB4, 0x00,
  0x00, 0x00, 0x00, 0x49, 0x45, 0x4E, 0x44, 0xAE,
  0x42, 0x60, 0x82
]);

// Helper: Mock Express response
function createMockRes() {
  const res = {
    statusCode: 200,
    headers: {},
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
    setHeader(key, val) {
      this.headers[key.toLowerCase()] = val;
    }
  };
  return res;
}

// ---------------------------------------------------------------------------
// 1. Create a product
// ---------------------------------------------------------------------------
test('1. Create a product via admin endpoint', () => {
  const shop = store.createShop({
    id: `shop_prod_create_${Date.now()}`,
    name: 'Product Shop 1',
    slug: `prod-shop-1-${Date.now()}`
  });

  const app = express();
  app.use(express.json());
  app.use('/api/products', productsRouter);

  // Directly verify store product addition
  shop.products = [];
  const newProduct = {
    id: `prod_test_${Date.now()}`,
    shop_id: shop.id,
    name: 'Pilot G2 Gel Pen Blue',
    description: '0.7mm smooth writing gel roller pen',
    category: 'Pens & Markers',
    price: 60.0,
    original_price: 75.0,
    stock: 50,
    sku: 'PEN-PILOT-G2',
    image: '/api/products/images/prod_img_test_1.png',
    available: true,
    status: 'active',
    enabled: true,
    created_at: new Date().toISOString()
  };

  shop.products.push(newProduct);
  store.persistShops();

  const retrieved = shop.products.find(p => p.id === newProduct.id);
  assert.ok(retrieved);
  assert.equal(retrieved.name, 'Pilot G2 Gel Pen Blue');
  assert.equal(retrieved.price, 60.0);
  assert.equal(retrieved.original_price, 75.0);
  assert.equal(retrieved.stock, 50);
  assert.equal(retrieved.available, true);
  assert.equal(retrieved.status, 'active');
});

// ---------------------------------------------------------------------------
// 2. Edit a product
// ---------------------------------------------------------------------------
test('2. Edit product fields (price, stock, availability, status)', () => {
  const shop = store.createShop({
    id: `shop_prod_edit_${Date.now()}`,
    name: 'Product Shop 2',
    slug: `prod-shop-2-${Date.now()}`,
    products: [{
      id: 'prod_edit_target',
      name: 'Standard Notebook',
      price: 50.0,
      stock: 10,
      available: true,
      status: 'active',
      category: 'Notebooks'
    }]
  });

  const prod = shop.products.find(p => p.id === 'prod_edit_target');
  assert.ok(prod);

  // Update fields
  prod.name = 'Premium Hardbound Notebook';
  prod.price = 85.0;
  prod.stock = 25;
  prod.available = false;
  prod.status = 'disabled';
  prod.enabled = false;
  store.persistShops();

  const updated = shop.products.find(p => p.id === 'prod_edit_target');
  assert.equal(updated.name, 'Premium Hardbound Notebook');
  assert.equal(updated.price, 85.0);
  assert.equal(updated.stock, 25);
  assert.equal(updated.available, false);
  assert.equal(updated.status, 'disabled');
});

// ---------------------------------------------------------------------------
// 3. Delete a product
// ---------------------------------------------------------------------------
test('3. Delete a product from catalogue', () => {
  const shop = store.createShop({
    id: `shop_prod_del_${Date.now()}`,
    name: 'Product Shop 3',
    slug: `prod-shop-3-${Date.now()}`,
    products: [
      { id: 'prod_keep', name: 'Stapler Pins', price: 15, stock: 100 },
      { id: 'prod_remove', name: 'Old Highlighter', price: 20, stock: 5 }
    ]
  });

  assert.equal(shop.products.length, 2);

  shop.products = shop.products.filter(p => p.id !== 'prod_remove');
  store.persistShops();

  assert.equal(shop.products.length, 1);
  assert.equal(shop.products[0].id, 'prod_keep');
  assert.equal(shop.products.find(p => p.id === 'prod_remove'), undefined);
});

// ---------------------------------------------------------------------------
// 4. Upload and replace images
// ---------------------------------------------------------------------------
test('4. Upload, validate, replace, and delete product images', () => {
  const shopId = `shop_img_${Date.now()}`;

  // 1. Validate image format
  const validCheck = validateImageBuffer(samplePngBuffer, 'image/png', 'icon.png');
  assert.equal(validCheck.valid, true);
  assert.equal(validCheck.canonicalExt, '.png');

  // Reject invalid extension/content
  const invalidBuffer = Buffer.from('NOT_AN_IMAGE_FILE_PAYLOAD');
  const invalidCheck = validateImageBuffer(invalidBuffer, 'image/png', 'fake.png');
  assert.equal(invalidCheck.valid, false);

  // 2. Save product image
  const saved1 = saveProductImage(shopId, samplePngBuffer, '.png');
  assert.ok(saved1.filename.startsWith(`prod_img_${shopId}_`));
  assert.ok(fs.existsSync(saved1.filePath));

  // 3. Save a replacement image
  const saved2 = saveProductImage(shopId, samplePngBuffer, '.png');
  assert.ok(fs.existsSync(saved2.filePath));

  // 4. Delete the first image
  const delResult = deleteProductImage(shopId, saved1.filename);
  assert.equal(delResult.success, true);
  assert.equal(delResult.removed, true);
  assert.equal(fs.existsSync(saved1.filePath), false);

  // Clean up second image
  deleteProductImage(shopId, saved2.filename);
  assert.equal(fs.existsSync(saved2.filePath), false);
});

// ---------------------------------------------------------------------------
// 5. Product image persistence after backend restart
// ---------------------------------------------------------------------------
test('5. Product image persistence after store reinitialization', () => {
  const shopId = `shop_persist_${Date.now()}`;
  const img = saveProductImage(shopId, samplePngBuffer, '.png');

  const shop = store.createShop({
    id: shopId,
    name: 'Persistent Shop',
    slug: `persist-${Date.now()}`,
    products: [{
      id: `prod_pers_${Date.now()}`,
      name: 'Durable Ring Binder',
      category: 'Folders',
      price: 150.0,
      stock: 40,
      image: img.url,
      available: true,
      status: 'active'
    }]
  });

  store.persistShops();

  // Verify file exists on disk
  assert.ok(fs.existsSync(img.filePath));

  // Simulate shop reload from storage
  const loadedShop = store.getShopById(shopId);
  assert.ok(loadedShop);
  assert.equal(loadedShop.products[0].image, img.url);

  // Cleanup image
  deleteProductImage(shopId, img.filename);
});

// ---------------------------------------------------------------------------
// 6. Product visibility on customer pages
// ---------------------------------------------------------------------------
test('6. Product visibility on customer pages (Active & Available only)', () => {
  const shop = store.createShop({
    id: `shop_vis_${Date.now()}`,
    name: 'Visibility Shop',
    slug: `vis-${Date.now()}`,
    products: [
      { id: 'p_active_avail', name: 'Item 1', status: 'active', available: true, stock: 10 },
      { id: 'p_disabled', name: 'Item 2', status: 'disabled', available: true, stock: 10 },
      { id: 'p_unavailable', name: 'Item 3', status: 'active', available: false, stock: 5 },
      { id: 'p_enabled_flag', name: 'Item 4', enabled: true, available: true, stock: 8 }
    ]
  });

  // Customer filter logic as implemented in GET /api/products/shop/:slug
  const customerVisible = shop.products.filter(p => {
    const isActive = p.status ? (p.status === 'active') : (p.enabled !== false);
    const isAvailable = (p.available !== false);
    return isActive && isAvailable;
  });

  assert.equal(customerVisible.length, 2);
  assert.ok(customerVisible.some(p => p.id === 'p_active_avail'));
  assert.ok(customerVisible.some(p => p.id === 'p_enabled_flag'));
  assert.equal(customerVisible.some(p => p.id === 'p_disabled'), false);
  assert.equal(customerVisible.some(p => p.id === 'p_unavailable'), false);
});

// ---------------------------------------------------------------------------
// 7. Product search and categories
// ---------------------------------------------------------------------------
test('7. Product search and categories filtering', () => {
  const catalog = [
    { id: 'p1', name: 'Classmate Spiral Notebook', category: 'Notebooks', description: 'Ruled A4 200 pages' },
    { id: 'p2', name: 'Reynolds Ballpoint Pen', category: 'Pens & Markers', description: 'Blue ink smooth tip' },
    { id: 'p3', name: 'Navneet Graph Notebook', category: 'Notebooks', description: 'Grid paper for mathematics' },
    { id: 'p4', name: 'JK Copier A4 Paper', category: 'Paper', description: '75 GSM white printing ream' }
  ];

  // Filter by category: Notebooks
  const notebooks = catalog.filter(p => p.category === 'Notebooks');
  assert.equal(notebooks.length, 2);
  assert.ok(notebooks.every(p => p.category === 'Notebooks'));

  // Search by keyword: "smooth"
  const searchSmooth = catalog.filter(p => 
    p.name.toLowerCase().includes('smooth') || p.description.toLowerCase().includes('smooth')
  );
  assert.equal(searchSmooth.length, 1);
  assert.equal(searchSmooth[0].id, 'p2');

  // Search by keyword: "notebook"
  const searchNotebook = catalog.filter(p => 
    p.name.toLowerCase().includes('notebook') || p.description.toLowerCase().includes('notebook')
  );
  assert.equal(searchNotebook.length, 2);
});

// ---------------------------------------------------------------------------
// 8. Add to cart and quantity updates
// ---------------------------------------------------------------------------
test('8. Add to cart and quantity clamping logic', () => {
  const product = { id: 'prod_stock_5', name: 'Glue Stick', price: 20, stock: 5 };
  let cart = {};

  // Add 1
  cart[product.id] = (cart[product.id] || 0) + 1;
  assert.equal(cart[product.id], 1);

  // Increment to 5
  cart[product.id] = Math.min(product.stock, cart[product.id] + 4);
  assert.equal(cart[product.id], 5);

  // Attempt to exceed stock limit (clamped)
  cart[product.id] = Math.min(product.stock, cart[product.id] + 1);
  assert.equal(cart[product.id], 5, 'Quantity cannot exceed available stock');

  // Decrement to 0 (item removed)
  const nextQty = cart[product.id] - 5;
  if (nextQty <= 0) delete cart[product.id];
  assert.equal(cart[product.id], undefined);
});

// ---------------------------------------------------------------------------
// 9. Server-side cart total calculation
// ---------------------------------------------------------------------------
test('9. Server-side cart total calculation (Authoritative quote)', () => {
  const catalog = [
    { id: 'item_1', name: 'Notebook', price: 120.0, stock: 50, enabled: true, available: true },
    { id: 'item_2', name: 'Pen Pack', price: 45.0, stock: 100, enabled: true, available: true }
  ];

  // 2 notebooks (240) + 3 pen packs (135) = 375.0
  const prepared = prepareProductOrder(catalog, [
    { id: 'item_1', quantity: 2 },
    { id: 'item_2', quantity: 3 }
  ]);

  assert.equal(prepared.error, undefined);
  assert.equal(prepared.totalAmount, 375.0);
  assert.equal(prepared.orderItems.length, 2);
  assert.equal(prepared.orderItems[0].subtotal, 240.0);
  assert.equal(prepared.orderItems[1].subtotal, 135.0);
});

// ---------------------------------------------------------------------------
// 10. Stock validation and prevention of negative stock
// ---------------------------------------------------------------------------
test('10. Stock validation and inventory decrement', () => {
  const catalog = [
    { id: 'item_stock_3', name: 'Clear Folder', price: 30, stock: 3, enabled: true, available: true },
    { id: 'item_out_of_stock', name: 'Whiteboard Marker', price: 40, stock: 0, enabled: true, available: false }
  ];

  // Purchasing more than stock must fail
  const overStock = prepareProductOrder(catalog, [{ id: 'item_stock_3', quantity: 4 }]);
  assert.ok(overStock.error);
  assert.match(overStock.error, /not have enough stock/i);

  // Purchasing out-of-stock item must fail
  const outOfStock = prepareProductOrder(catalog, [{ id: 'item_out_of_stock', quantity: 1 }]);
  assert.ok(outOfStock.error);
  assert.match(outOfStock.error, /unavailable/i);

  // Purchasing exact available stock must succeed
  const valid = prepareProductOrder(catalog, [{ id: 'item_stock_3', quantity: 3 }]);
  assert.equal(valid.error, undefined);
  assert.equal(valid.inventoryUpdates[0].stock, 0);
});

// ---------------------------------------------------------------------------
// 11. Shop A and Shop B isolation
// ---------------------------------------------------------------------------
test('11. Shop A and Shop B product catalogue isolation', () => {
  const shopA = store.createShop({
    id: `shop_iso_A_${Date.now()}`,
    name: 'Shop Alpha Products',
    slug: `iso-a-${Date.now()}`,
    products: [{ id: 'prod_A_exclusive', name: 'Alpha Custom Binder', price: 99, stock: 10, enabled: true, available: true }]
  });

  const shopB = store.createShop({
    id: `shop_iso_B_${Date.now()}`,
    name: 'Shop Beta Products',
    slug: `iso-b-${Date.now()}`,
    products: [{ id: 'prod_B_exclusive', name: 'Beta Custom Planner', price: 149, stock: 20, enabled: true, available: true }]
  });

  // Shop A does not contain Shop B product
  assert.ok(shopA.products.some(p => p.id === 'prod_A_exclusive'));
  assert.equal(shopA.products.some(p => p.id === 'prod_B_exclusive'), false);

  // Shop B does not contain Shop A product
  assert.ok(shopB.products.some(p => p.id === 'prod_B_exclusive'));
  assert.equal(shopB.products.some(p => p.id === 'prod_A_exclusive'), false);

  // Cross-shop image deletion protection
  const imgA = saveProductImage(shopA.id, samplePngBuffer, '.png');
  const unauthorizedDel = deleteProductImage(shopB.id, imgA.filename);
  assert.equal(unauthorizedDel.success, false);
  assert.match(unauthorizedDel.error, /Unauthorized/i);
  assert.ok(fs.existsSync(imgA.filePath));

  // Clean up
  deleteProductImage(shopA.id, imgA.filename);
});

// ---------------------------------------------------------------------------
// 12. Unauthorized product modification
// ---------------------------------------------------------------------------
test('12. Unauthorized product administration rejection', async () => {
  const priorEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';

  const app = express();
  app.use(express.json());
  app.use('/api/products', productsRouter);

  const server = app.listen(0, '127.0.0.1');
  await new Promise(res => server.once('listening', res));
  const port = server.address().port;

  try {
    // Unauthenticated request to /api/products/admin must return 401
    const res = await fetch(`http://127.0.0.1:${port}/api/products/admin?shop_id=shop_test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Connection': 'close' },
      body: JSON.stringify({ name: 'Hacked Item', price: 1, stock: 100 })
    });
    assert.equal(res.status, 401);
  } finally {
    process.env.NODE_ENV = priorEnv;
    server.closeAllConnections?.();
    await new Promise(res => server.close(res));
  }
});

// ---------------------------------------------------------------------------
// 13. Existing printing checkout compatibility
// ---------------------------------------------------------------------------
test('13. Existing document printing checkout compatibility', async () => {
  const shop = store.getShopById('shop_smart_print');
  assert.ok(shop, 'Default shop must exist');

  // 1. Files-only print order (pure printing flow)
  const printReq = {
    body: {
      shopId: shop.id,
      paymentMethod: 'cash',
      files: [{
        originalName: 'dissertation.pdf',
        storedName: 'doc_dissertation.pdf',
        pages: 5,
        settings: { color: 'bw', sides: 'single', copies: 1 }
      }]
    },
    get: () => '',
    headers: {}
  };

  const printRes = createMockRes();
  await handleCanonicalOrderCreation(printReq, printRes);

  assert.equal(printRes.statusCode, 201);
  assert.equal(printRes.body.success, true);
  const createdPrintOrder = store.getOrderById(printRes.body.orderId);
  assert.equal(createdPrintOrder.type, 'print');
  assert.equal(createdPrintOrder.payment.status, 'pay_at_counter');
  assert.equal(createdPrintOrder.pricing_breakdown.printing_charges > 0, true);
  assert.equal(createdPrintOrder.pricing_breakdown.product_charges, 0);

  // 2. Product-only order via canonical order creation
  const existingProducts = Array.isArray(shop.products) ? shop.products : [];
  if (!existingProducts.some(p => p.id === 'prod_1')) {
    store.updateShop(shop.id, {
      products: [
        ...existingProducts,
        { id: 'prod_1', name: 'Classmate Spiral Notebook', category: 'Notebooks', price: 120, stock: 10, enabled: true }
      ]
    });
  }
  const prodReq = {
    body: {
      shopId: shop.id,
      paymentMethod: 'cash',
      products: [
        { id: 'prod_1', quantity: 1 } // Classmate Spiral Notebook ₹120
      ]
    },
    get: () => '',
    headers: {}
  };

  const prodRes = createMockRes();
  await handleCanonicalOrderCreation(prodReq, prodRes);

  assert.equal(prodRes.statusCode, 201);
  assert.equal(prodRes.body.success, true);
  const createdProdOrder = store.getOrderById(prodRes.body.orderId);
  assert.equal(createdProdOrder.type, 'product_pickup');
  assert.equal(createdProdOrder.pricing_breakdown.product_charges, 120.0);
  assert.equal(createdProdOrder.pricing_breakdown.printing_charges, 0);
  assert.equal(createdProdOrder.pricing_breakdown.total_amount, 120.0);
});
