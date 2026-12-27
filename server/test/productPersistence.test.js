import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'http';
import fs from 'fs';
import { store, defaultStationeryProducts, createDefaultProductsForShop, createShopDefaultProductId } from '../data/store.js';
import authRouter from '../routes/auth.js';
import productsRouter from '../routes/products.js';
import { MIGRATION_FILES } from '../database/applyMigrations.js';
import {
  saveProductImagePersistent,
  readProductImageBuffer,
  deleteProductImagePersistent,
  getProductImagePath
} from '../services/productImageStorage.js';

const samplePngBytes = Buffer.from([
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

const sampleWebpBytes = Buffer.concat([
  Buffer.from('RIFF'),
  Buffer.from([0x1a, 0x00, 0x00, 0x00]),
  Buffer.from('WEBP'),
  Buffer.from('VP8 '),
  Buffer.from([0x0e, 0x00, 0x00, 0x00, 0x30, 0x01, 0x00, 0x9d, 0x01, 0x2a, 0x01, 0x00, 0x01, 0x00, 0x00, 0x34, 0x25, 0xa0])
]);

function createFakePostgresDb() {
  const tables = {
    products: new Map(),
    product_images: new Map(),
    shopsSettings: new Map()
  };
  let txSnapshot = null;

  const execQuery = async (sql, params = []) => {
    const clean = String(sql || '').trim().replace(/\s+/g, ' ');
    if (/^BEGIN$/i.test(clean)) {
      txSnapshot = {
        products: new Map(Array.from(tables.products.entries()).map(([k, v]) => [k, structuredClone(v)])),
        shopsSettings: new Map(Array.from(tables.shopsSettings.entries()).map(([k, v]) => [k, structuredClone(v)]))
      };
      return { rows: [] };
    }
    if (/^COMMIT$/i.test(clean)) {
      txSnapshot = null;
      return { rows: [] };
    }
    if (/^ROLLBACK$/i.test(clean)) {
      if (txSnapshot) {
        tables.products.clear();
        for (const [k, v] of txSnapshot.products) tables.products.set(k, v);
        tables.shopsSettings.clear();
        for (const [k, v] of txSnapshot.shopsSettings) tables.shopsSettings.set(k, v);
        txSnapshot = null;
      }
      return { rows: [] };
    }
    if (/CREATE TABLE IF NOT EXISTS public\.product_images/i.test(clean)) {
      return { rows: [] };
    }
    if (/^SELECT id FROM products WHERE id = ANY\(\$1::text\[\]\) AND shop_id <> \$2$/i.test(clean)) {
      const [ids, shopId] = params;
      const rows = [];
      for (const id of ids || []) {
        const existing = tables.products.get(id);
        if (existing && existing.shop_id !== shopId) rows.push({ id });
      }
      return { rows };
    }
    if (/^DELETE FROM products WHERE shop_id = \$1 AND NOT \(id = ANY\(\$2::text\[\]\)\)$/i.test(clean)) {
      const [shopId, keepIds] = params;
      const keep = new Set(keepIds || []);
      for (const [id, row] of tables.products.entries()) {
        if (row.shop_id === shopId && !keep.has(id)) tables.products.delete(id);
      }
      return { rows: [] };
    }
    if (/^DELETE FROM products WHERE shop_id = \$1$/i.test(clean)) {
      const [shopId] = params;
      for (const [id, row] of tables.products.entries()) {
        if (row.shop_id === shopId) tables.products.delete(id);
      }
      return { rows: [] };
    }
    if (/INSERT INTO products/i.test(clean)) {
      const [
        id, shopId, name, description, category, price, original_price, stock, sku,
        is_available, status, image_url, imagesJson, createdAt
      ] = params;
      const existing = tables.products.get(id);
      if (existing && existing.shop_id !== shopId) {
        return { rows: [] };
      }
      const now = new Date().toISOString();
      tables.products.set(id, {
        id,
        shop_id: shopId,
        name,
        description,
        category,
        price,
        original_price,
        stock,
        sku,
        is_available,
        status,
        image_url,
        images: typeof imagesJson === 'string' ? JSON.parse(imagesJson) : (imagesJson || []),
        created_at: existing?.created_at || createdAt || now,
        updated_at: now
      });
      return { rows: [tables.products.get(id)] };
    }
    if (/UPDATE shops SET settings = jsonb_set/i.test(clean)) {
      const [shopId] = params;
      const prev = tables.shopsSettings.get(shopId) || {};
      tables.shopsSettings.set(shopId, { ...prev, products_initialized: true });
      return { rows: [] };
    }
    if (/SELECT \* FROM products WHERE shop_id = \$1/i.test(clean)) {
      const [shopId] = params;
      const rows = Array.from(tables.products.values()).filter(r => r.shop_id === shopId);
      return { rows };
    }
    if (/SELECT \* FROM products ORDER BY created_at ASC/i.test(clean)) {
      return { rows: Array.from(tables.products.values()) };
    }
    if (/INSERT INTO public\.product_images/i.test(clean)) {
      const [filename, shop_id, content_type, size_bytes, image_data] = params;
      const existing = tables.product_images.get(filename);
      if (existing && existing.shop_id !== shop_id) return { rows: [] };
      tables.product_images.set(filename, {
        filename,
        shop_id,
        content_type,
        size_bytes,
        image_data: Buffer.from(image_data)
      });
      return { rows: [] };
    }
    if (/SELECT content_type, image_data FROM public\.product_images WHERE filename = \$1/i.test(clean)) {
      const [filename] = params;
      const hit = tables.product_images.get(filename);
      return { rows: hit ? [{ content_type: hit.content_type, image_data: hit.image_data }] : [] };
    }
    if (/DELETE FROM public\.product_images WHERE filename = \$1 AND shop_id = \$2/i.test(clean)) {
      const [filename, shopId] = params;
      const hit = tables.product_images.get(filename);
      if (hit && hit.shop_id === shopId) tables.product_images.delete(filename);
      return { rows: [] };
    }
    throw new Error(`Unhandled fake SQL in test: ${clean}`);
  };

  return {
    mode: 'postgres',
    tables,
    pool: {
      connect: async () => ({
        query: execQuery,
        release: () => {}
      })
    },
    query: execQuery
  };
}

function createFakeSupabaseStorage() {
  const objects = new Map();
  return {
    objects,
    bucket: 'printnest-print-files',
    async uploadBuffer(key, buffer, contentType) {
      objects.set(key, { buffer: Buffer.from(buffer), contentType });
      return { path: key };
    },
    async downloadBuffer(key) {
      const item = objects.get(key);
      if (!item) throw new Error(`Not found in storage: ${key}`);
      return Buffer.from(item.buffer);
    },
    async deleteObject(key) {
      return objects.delete(key);
    }
  };
}

test('Migration 012 is registered and defines public.product_images + WebP bucket support', () => {
  assert.ok(MIGRATION_FILES.includes('012_product_persistence_and_images.sql'));
  const sql = fs.readFileSync(new URL('../database/migrations/012_product_persistence_and_images.sql', import.meta.url), 'utf8');
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.product_images/i);
  assert.match(sql, /image_data BYTEA NOT NULL/i);
  assert.match(sql, /'image\/webp'/i);
});

test('Default product IDs are unique per shop so different shops never collide on prod_1..prod_10', () => {
  const shopADefaults = createDefaultProductsForShop('shop_alpha_1');
  const shopBDefaults = createDefaultProductsForShop('shop_beta_2');
  assert.equal(shopADefaults.length, defaultStationeryProducts.length);
  assert.equal(shopBDefaults.length, defaultStationeryProducts.length);

  const idsA = new Set(shopADefaults.map(p => p.id));
  const idsB = new Set(shopBDefaults.map(p => p.id));
  for (const id of idsA) {
    assert.equal(idsB.has(id), false, `Expected shop-scoped ID ${id} not to appear in Shop B`);
    assert.ok(id.length <= 64);
  }
});

test('syncProductsToDb isolates colliding legacy prod_1 IDs, preserves created_at, and protects other shops', async () => {
  const fakeDb = createFakePostgresDb();
  const suffix = Date.now().toString(36);
  const shopA = store.createShop({ id: `shop_a_${suffix}`, name: 'Shop A', slug: `shop-a-${suffix}` });
  const shopB = store.createShop({ id: `shop_b_${suffix}`, name: 'Shop B', slug: `shop-b-${suffix}` });

  try {
    // Seed Shop A owning global legacy ID prod_1 in DB (simulating legacy pre-fix state)
    fakeDb.tables.products.set('prod_1', {
      id: 'prod_1',
      shop_id: shopA.id,
      name: 'Shop A Original Notebook',
      description: '',
      category: 'Notebooks',
      price: 120,
      original_price: null,
      stock: 35,
      sku: 'NB-A',
      is_available: true,
      status: 'active',
      image_url: '',
      images: [],
      created_at: '2026-11-29T15:00:00.000Z',
      updated_at: '2026-11-29T15:00:00.000Z'
    });

    // Now Shop B saves an array still carrying conflicting id='prod_1'
    shopB.products = [{
      id: 'prod_1',
      name: 'Spiral Binding (4S)',
      category: 'Binding',
      price: 25,
      stock: 50,
      image: `/api/products/images/prod_img_${shopB.id}_1798281811483_86e1272d.png`,
      images: [`/api/products/images/prod_img_${shopB.id}_1798281811483_86e1272d.png`],
      available: true,
      status: 'active',
      created_at: '2026-12-26T10:00:00.000Z'
    }];

    const syncRes = await store.syncProductsToDb(shopB.id, shopB.products, { throwOnError: true, db: fakeDb });
    assert.equal(syncRes.ok, true);

    // 1. Shop A's prod_1 row was NOT overwritten
    assert.equal(fakeDb.tables.products.get('prod_1').shop_id, shopA.id);
    assert.equal(fakeDb.tables.products.get('prod_1').name, 'Shop A Original Notebook');

    // 2. Shop B got its own reassigned row & ID
    const migratedId = createShopDefaultProductId(shopB.id, 'prod_1');
    assert.equal(shopB.products[0].id, migratedId);
    const savedB = fakeDb.tables.products.get(migratedId);
    assert.ok(savedB);
    assert.equal(savedB.shop_id, shopB.id);
    assert.equal(savedB.name, 'Spiral Binding (4S)');
    assert.equal(savedB.created_at, '2026-12-26T10:00:00.000Z');

    // 3. Updating Shop B preserves created_at and deleting all items stays empty after reload
    shopB.products[0].price = 30;
    await store.syncProductsToDb(shopB.id, shopB.products, { throwOnError: true, db: fakeDb });
    assert.equal(fakeDb.tables.products.get(migratedId).price, 30);
    assert.equal(fakeDb.tables.products.get(migratedId).created_at, '2026-12-26T10:00:00.000Z');

    shopB.products = [];
    await store.syncProductsToDb(shopB.id, [], { throwOnError: true, db: fakeDb });
    assert.equal(shopB.settings.products_initialized, true);
    const reloadedEmpty = await store.getShopProductsFromDb(shopB.id, shopB, { db: fakeDb });
    assert.deepEqual(reloadedEmpty, []);
  } finally {
    store.deleteShop(shopA.id);
    store.deleteShop(shopB.id);
  }
});

test('Product images persist permanently in PostgreSQL + Supabase Storage after local disk wipe and enforce ownership on delete', async () => {
  const fakeDb = createFakePostgresDb();
  const fakeStorage = createFakeSupabaseStorage();
  const shopId = `shop_img_persist_${Date.now()}`;
  const otherShopId = `shop_img_other_${Date.now()}`;

  const savedPng = await saveProductImagePersistent(shopId, samplePngBytes, '.png', {
    storageMode: 'supabase',
    dbMode: 'postgres',
    storage: fakeStorage,
    db: fakeDb
  });
  const savedWebp = await saveProductImagePersistent(shopId, sampleWebpBytes, '.webp', {
    storageMode: 'supabase',
    dbMode: 'postgres',
    storage: fakeStorage,
    db: fakeDb
  });

  assert.ok(savedPng.persistedTo.includes('postgres'));
  assert.ok(savedPng.persistedTo.includes('supabase_storage'));
  assert.ok(savedWebp.persistedTo.includes('postgres'));
  assert.ok(savedWebp.persistedTo.includes('supabase_storage'));
  assert.ok(fs.existsSync(savedPng.filePath));
  assert.ok(fs.existsSync(savedWebp.filePath));

  // Simulate Render container restart / ephemeral local disk wipe
  fs.unlinkSync(savedPng.filePath);
  fs.unlinkSync(savedWebp.filePath);
  assert.equal(getProductImagePath(savedPng.filename), null);

  // Must restore from PostgreSQL product_images
  const fromPg = await readProductImageBuffer(savedPng.filename, {
    storageMode: 'local',
    dbMode: 'postgres',
    db: fakeDb
  });
  assert.ok(fromPg);
  assert.equal(fromPg.source, 'postgres');
  assert.equal(fromPg.contentType, 'image/png');
  assert.equal(Buffer.compare(fromPg.buffer, samplePngBytes), 0);

  // Remove re-warmed local cache and simulate PG unavailable -> must restore from Supabase Storage
  fs.unlinkSync(savedPng.filePath);
  const fromBucket = await readProductImageBuffer(savedPng.filename, {
    storageMode: 'supabase',
    dbMode: 'local',
    storage: fakeStorage
  });
  assert.ok(fromBucket);
  assert.equal(fromBucket.source, 'supabase_storage');
  assert.equal(Buffer.compare(fromBucket.buffer, samplePngBytes), 0);

  // Check WebP bytes too after wiping local cache
  if (fs.existsSync(savedWebp.filePath)) fs.unlinkSync(savedWebp.filePath);
  const webpFromPg = await readProductImageBuffer(savedWebp.filename, {
    storageMode: 'supabase',
    dbMode: 'postgres',
    storage: fakeStorage,
    db: fakeDb
  });
  assert.ok(webpFromPg);
  assert.equal(webpFromPg.contentType, 'image/webp');
  assert.equal(Buffer.compare(webpFromPg.buffer, sampleWebpBytes), 0);

  // Another shop must NOT be able to delete owner's image
  const denied = await deleteProductImagePersistent(otherShopId, savedPng.filename, {
    storageMode: 'supabase',
    dbMode: 'postgres',
    storage: fakeStorage,
    db: fakeDb
  });
  assert.equal(denied.success, false);
  assert.ok(fakeDb.tables.product_images.has(savedPng.filename));

  // Owner deletion clears local cache, Supabase Storage, and PostgreSQL
  const delPng = await deleteProductImagePersistent(shopId, savedPng.filename, {
    storageMode: 'supabase',
    dbMode: 'postgres',
    storage: fakeStorage,
    db: fakeDb
  });
  const delWebp = await deleteProductImagePersistent(shopId, savedWebp.filename, {
    storageMode: 'supabase',
    dbMode: 'postgres',
    storage: fakeStorage,
    db: fakeDb
  });
  assert.equal(delPng.success, true);
  assert.equal(delWebp.success, true);
  assert.equal(fakeDb.tables.product_images.has(savedPng.filename), false);
  assert.equal(fakeStorage.objects.has(`products/${savedPng.filename}`), false);
});

test('Failed database sync in POST / PUT / DELETE /api/products/admin returns HTTP 500 and rolls back memory cleanly', async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/auth', authRouter);
  app.use('/api/products', productsRouter);
  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const suffix = Date.now().toString(36);
  const origSync = store.syncProductsToDb.bind(store);
  let shopId = null;

  try {
    const reg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        shop_name: `FailGuard Shop ${suffix}`,
        owner_name: 'Owner',
        email: `failguard_${suffix}@printnest.test`,
        phone: '9444444444',
        password: `Guard!${suffix}9A`
      })
    });
    const regJson = await reg.json();
    assert.equal(reg.status, 201);
    const token = regJson.data.session_token;
    shopId = regJson.data.shop.id;

    // Seed one valid product before injecting DB outage
    const shop = store.getShopById(shopId);
    shop.products = [{
      id: 'prod_keep_intact',
      shop_id: shopId,
      name: 'Existing Marker',
      price: 30,
      stock: 10,
      available: true,
      status: 'active'
    }];

    store.syncProductsToDb = async () => {
      throw new Error('Simulated PostgreSQL outage');
    };

    const failCreate = await fetch(`${baseUrl}/api/products/admin?shop_id=${shopId}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Should Not Stick', price: 99, stock: 5 })
    });
    assert.equal(failCreate.status, 500);
    assert.equal(shop.products.length, 1);
    assert.equal(shop.products[0].id, 'prod_keep_intact');

    const failUpdate = await fetch(`${baseUrl}/api/products/admin/prod_keep_intact?shop_id=${shopId}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ price: 999 })
    });
    assert.equal(failUpdate.status, 500);
    assert.equal(shop.products[0].price, 30);

    const failDelete = await fetch(`${baseUrl}/api/products/admin/prod_keep_intact?shop_id=${shopId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(failDelete.status, 500);
    assert.equal(shop.products.length, 1);
  } finally {
    store.syncProductsToDb = origSync;
    if (shopId) store.deleteShop(shopId);
    await new Promise(resolve => server.close(resolve));
  }
});
