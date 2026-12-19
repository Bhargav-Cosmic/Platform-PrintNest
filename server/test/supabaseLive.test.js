import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '../.env') });
dotenv.config();

import { createClient } from '@supabase/supabase-js';
import pg from 'pg';
import { PostgresShopRepository } from '../repositories/postgres/PostgresShopRepository.js';
import { PostgresOrderRepository } from '../repositories/postgres/PostgresOrderRepository.js';
import { PostgresCustomerRepository } from '../repositories/postgres/PostgresCustomerRepository.js';
import { SupabaseStorage } from '../services/storage/supabaseStorage.js';

const { Pool } = pg;

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://deeaqtsyxvdwqxdojtkh.supabase.co';
const SUPABASE_KEY = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
const DATABASE_URL = process.env.DATABASE_URL;
const LIVE_DB_ENABLED = process.env.DATABASE_MODE === 'postgres' && Boolean(DATABASE_URL) && Boolean(SUPABASE_KEY);
const SKIP_REASON = LIVE_DB_ENABLED ? false : 'Requires live DATABASE_MODE=postgres with DATABASE_URL and Supabase service key';

test('Supabase Live 1: PostgreSQL connection pooler and schema tables', { skip: SKIP_REASON }, async () => {
  assert.ok(DATABASE_URL, 'DATABASE_URL must be configured');
  const pool = new Pool({
    connectionString: DATABASE_URL,
    ssl: { rejectUnauthorized: false }
  });

  const client = await pool.connect();
  try {
    const res = await client.query('SELECT current_database() AS db, NOW() AS server_time');
    assert.equal(res.rows[0].db, 'postgres');
    assert.ok(res.rows[0].server_time);

    // Verify all 13 tables are in information_schema
    const tablesRes = await client.query(`
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_schema = 'public'
    `);
    const tableNames = new Set(tablesRes.rows.map(r => r.table_name));

    const expected = [
      'shops', 'shop_admins', 'customers', 'customer_sessions',
      'orders', 'order_items', 'products', 'printers',
      'agent_pairings', 'uploaded_files', 'subscriptions',
      'audit_logs', 'platform_settings'
    ];

    for (const t of expected) {
      assert.ok(tableNames.has(t), `Table ${t} must exist in Supabase PostgreSQL`);
    }
  } finally {
    client.release();
    await pool.end();
  }
});

test('Supabase Live 2: Live PostgreSQL Repositories fetch migrated data', { skip: SKIP_REASON }, async () => {
  const shopRepo = new PostgresShopRepository();
  const orderRepo = new PostgresOrderRepository();
  const customerRepo = new PostgresCustomerRepository();

  // Test Shop Repo
  const allShops = await shopRepo.getAll();
  assert.ok(allShops.length > 0, 'PostgresShopRepository should return live migrated shops');

  const demoShop = await shopRepo.getById('shop_smart_print');
  assert.ok(demoShop, 'shop_smart_print must exist in live Supabase');
  assert.equal(demoShop.name, 'Smart Printing & Xerox');

  // Test Order Repo
  const shopOrders = await orderRepo.getByShopId('shop_smart_print');
  assert.ok(Array.isArray(shopOrders), 'Orders should be returned as array');
  assert.ok(shopOrders.length > 0, 'shop_smart_print should have migrated orders');

  // Test Customer Repo
  const customer = await customerRepo.get('9876543210');
  assert.ok(customer, 'Customer 9876543210 must exist in live Supabase');
});

test('Supabase Live 3: Private Storage bucket upload, signed URL, and deletion', { skip: SKIP_REASON }, async () => {
  const storage = new SupabaseStorage({
    url: SUPABASE_URL,
    key: SUPABASE_KEY,
    bucket: 'printnest-print-files'
  });

  const testKey = `temporary/test_verify_${Date.now()}.pdf`;
  const dummyPdfContent = Buffer.from('%PDF-1.4 PrintNest Supabase Automated Test Verification File %EOF');

  // 1. Upload to private bucket
  const uploadResult = await storage.uploadBuffer(testKey, dummyPdfContent, 'application/pdf');
  assert.ok(uploadResult, 'Upload to private bucket must succeed');

  // 2. Generate signed download URL
  const signedUrl = await storage.createSignedDownloadUrl(testKey, 60);
  assert.ok(signedUrl, 'Signed download URL must be generated');
  assert.match(signedUrl, /^https:\/\//, 'Signed URL must use HTTPS');
  assert.ok(signedUrl.includes('token='), 'Signed URL must contain secure access token');

  // 3. Verify public direct download without token is rejected
  const publicUrl = `${SUPABASE_URL}/storage/v1/object/public/printnest-print-files/${testKey}`;
  const publicRes = await fetch(publicUrl);
  assert.notEqual(publicRes.status, 200, 'Public anonymous access to private bucket must be blocked');

  // 4. Download via authenticated buffer
  const downloaded = await storage.downloadBuffer(testKey);
  assert.equal(downloaded.toString(), dummyPdfContent.toString(), 'Downloaded content must match uploaded buffer');

  // 5. Clean up test file
  const deleted = await storage.deleteObject(testKey);
  assert.equal(deleted, true, 'Test file cleanup must succeed');
});
