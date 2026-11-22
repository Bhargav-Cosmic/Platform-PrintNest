import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import { shopRepository, orderRepository, customerRepository, activeDatabaseMode } from '../repositories/index.js';
import { fileStorage, localFileStorage, activeStorageMode } from '../services/storage/index.js';
import { SupabaseStorage } from '../services/storage/supabaseStorage.js';
import { DatabaseClient } from '../database/dbClient.js';
import { cleanupExpiredOrderFiles } from '../services/fileCleanup.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const migrationsDir = path.resolve(__dirname, '../database/migrations');

test('Supabase Migration Prep 1: Local mode runs reliably without Supabase credentials', async () => {
  assert.equal(activeDatabaseMode, 'local', 'Default database mode must remain local');
  assert.equal(activeStorageMode, 'local', 'Default storage mode must remain local');

  // Verify repositories function in local mode
  const allShops = await shopRepository.getAll();
  assert.ok(Array.isArray(allShops), 'Shops should return an array');
  assert.ok(allShops.length > 0, 'Local store should have seeded shops');

  const demoShop = await shopRepository.getById('shop_smart_print');
  assert.ok(demoShop, 'Demo shop should be retrievable in local mode');
  assert.equal(demoShop.slug, 'smart-printing');

  // Storage should be local disk
  assert.ok(localFileStorage.directory('temporary'), 'Temporary directory must exist');
  assert.ok(localFileStorage.directory('processing'), 'Processing directory must exist');
});

test('Supabase Migration Prep 2: Migration SQL scripts are complete and well-formed', () => {
  const schemaFile = path.join(migrationsDir, '001_initial_schema.sql');
  const rlsFile = path.join(migrationsDir, '002_row_level_security.sql');
  const storageFile = path.join(migrationsDir, '003_storage_policies.sql');

  assert.ok(fs.existsSync(schemaFile), '001_initial_schema.sql must exist');
  assert.ok(fs.existsSync(rlsFile), '002_row_level_security.sql must exist');
  assert.ok(fs.existsSync(storageFile), '003_storage_policies.sql must exist');

  const schemaContent = fs.readFileSync(schemaFile, 'utf8');
  const rlsContent = fs.readFileSync(rlsFile, 'utf8');
  const storageContent = fs.readFileSync(storageFile, 'utf8');

  // Check 13 core tables exist in schema
  const requiredTables = [
    'shops',
    'shop_admins',
    'customers',
    'customer_sessions',
    'orders',
    'order_items',
    'products',
    'printers',
    'agent_pairings',
    'uploaded_files',
    'subscriptions',
    'audit_logs',
    'platform_settings'
  ];

  for (const table of requiredTables) {
    assert.match(
      schemaContent,
      new RegExp(`CREATE TABLE IF NOT EXISTS ${table}`, 'i'),
      `Schema must define table: ${table}`
    );
  }

  // Check RLS enabled on all tables
  for (const table of requiredTables) {
    assert.match(
      rlsContent,
      new RegExp(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY;`, 'i'),
      `RLS must be enabled on: ${table}`
    );
  }

  // Check helper functions
  assert.match(rlsContent, /CREATE OR REPLACE FUNCTION current_shop_id/i);
  assert.match(rlsContent, /CREATE OR REPLACE FUNCTION is_service_or_admin/i);

  // Check storage bucket
  assert.match(storageContent, /printnest-print-files/i);
  assert.match(storageContent, /public\s*=\s*false/i, 'Storage bucket must be strictly private');
  assert.match(storageContent, /Deny Public Anonymous Downloads/i);
});

test('Supabase Migration Prep 3: Postgres & Storage adapters enforce credential validation', () => {
  // Test DatabaseClient missing credentials in postgres mode
  const origDbMode = process.env.DATABASE_MODE;
  const origDbUrl = process.env.DATABASE_URL;
  const origSbUrl = process.env.SUPABASE_URL;
  const origSbKey = process.env.SUPABASE_SECRET_KEY;

  try {
    process.env.DATABASE_MODE = 'postgres';
    delete process.env.DATABASE_URL;
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SECRET_KEY;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;

    assert.throws(
      () => new DatabaseClient(),
      /Database Configuration Error/,
      'DatabaseClient must throw clear error when postgres credentials are missing'
    );
  } finally {
    process.env.DATABASE_MODE = origDbMode || 'local';
    if (origDbUrl) process.env.DATABASE_URL = origDbUrl;
    if (origSbUrl) process.env.SUPABASE_URL = origSbUrl;
    if (origSbKey) process.env.SUPABASE_SECRET_KEY = origSbKey;
  }

  // Test SupabaseStorage missing credentials
  try {
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SECRET_KEY;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;

    assert.throws(
      () => new SupabaseStorage({ lazy: false }),
      /Storage Configuration Error/,
      'SupabaseStorage must throw clear error when Supabase credentials are missing'
    );
  } finally {
    if (origSbUrl) process.env.SUPABASE_URL = origSbUrl;
    if (origSbKey) process.env.SUPABASE_SECRET_KEY = origSbKey;
  }
});

test('Supabase Migration Prep 4: Multi-Tenant Shop Isolation', async () => {
  const shopA = await shopRepository.getById('shop_smart_print');
  assert.ok(shopA, 'Shop A should exist');

  // Verify Shop A cannot access unassigned random shop ID
  const shopNonExistent = await shopRepository.getById('shop_isolated_tenant_xyz');
  assert.equal(shopNonExistent, null, 'Non-existent shop should return null');

  // Orders for Shop A are strictly filtered by shop_id
  const orders = await orderRepository.getByShopId(shopA.id);
  assert.ok(Array.isArray(orders));
  for (const ord of orders) {
    assert.equal(ord.shop_id, shopA.id, 'Every retrieved order must match requested shop_id');
  }
});

test('Supabase Migration Prep 5: File Cleanup Safety Rules', async () => {
  const now = Date.now();
  const thirtyOneMinutesAgo = new Date(now - 31 * 60 * 1000).toISOString();
  const tenMinutesAgo = new Date(now - 10 * 60 * 1000).toISOString();

  const mockDeletedKeys = [];
  const mockStorage = {
    deleteObject: async (key) => {
      mockDeletedKeys.push(key);
      return true;
    },
    reapTemporaryFiles: async () => 2
  };

  const testOrders = [
    {
      id: 'ord_active_1',
      status: 'printing', // ACTIVE: Must NEVER be deleted
      completed_at: null,
      updated_at: thirtyOneMinutesAgo,
      files: [{ file_name: 'active.pdf', storage_key: 'processing/active.pdf' }]
    },
    {
      id: 'ord_active_2',
      status: 'pending', // ACTIVE / PENDING: Must NEVER be deleted
      updated_at: thirtyOneMinutesAgo,
      files: [{ file_name: 'pending.pdf', storage_key: 'processing/pending.pdf' }]
    },
    {
      id: 'ord_active_3',
      status: 'ready', // ACTIVE: Ready for pickup, must NEVER be deleted
      updated_at: thirtyOneMinutesAgo,
      files: [{ file_name: 'ready.pdf', storage_key: 'processing/ready.pdf' }]
    },
    {
      id: 'ord_completed_recent',
      status: 'completed',
      completed_at: tenMinutesAgo, // Completed only 10 mins ago (< 30 min retention): Must NOT be deleted yet
      files: [{ file_name: 'recent.pdf', storage_key: 'processing/recent.pdf' }]
    },
    {
      id: 'ord_completed_expired',
      status: 'completed',
      completed_at: thirtyOneMinutesAgo, // Completed 31 mins ago (> 30 min retention): ELIGIBLE for deletion
      files: [{ file_name: 'expired_completed.pdf', storage_key: 'processing/expired_completed.pdf' }]
    },
    {
      id: 'ord_failed_expired',
      status: 'failed',
      cancelled_at: thirtyOneMinutesAgo, // Failed 31 mins ago: ELIGIBLE for deletion
      files: [{ file_name: 'expired_failed.pdf', storage_key: 'processing/expired_failed.pdf' }]
    }
  ];

  const result = await cleanupExpiredOrderFiles(now, {
    orders: testOrders,
    storage: mockStorage,
    retentionMs: 30 * 60 * 1000
  });

  // Verify only the 2 expired terminal orders were cleaned
  assert.equal(result.removedOrders, 2, 'Only the 2 expired terminal orders should be deleted');
  assert.equal(result.deletedFiles, 2, 'Only 2 files should be deleted');
  assert.ok(mockDeletedKeys.includes('processing/expired_completed.pdf'));
  assert.ok(mockDeletedKeys.includes('processing/expired_failed.pdf'));

  // CRITICAL SAFETY: Ensure active/pending files were NOT touched
  assert.ok(!mockDeletedKeys.includes('processing/active.pdf'), 'Active printing files must NEVER be deleted');
  assert.ok(!mockDeletedKeys.includes('processing/pending.pdf'), 'Pending files must NEVER be deleted');
  assert.ok(!mockDeletedKeys.includes('processing/ready.pdf'), 'Ready files must NEVER be deleted');
  assert.ok(!mockDeletedKeys.includes('processing/recent.pdf'), 'Files within 30-min retention must NOT be deleted');
  assert.equal(result.reapedTemporary, 2, 'Temporary abandoned files should be reaped');
});

test('Supabase Migration Prep 6: Storage signed URL and private download contract', async () => {
  // Test local storage signed URL generator
  const localUrl = localFileStorage.createSignedDownloadUrl('processing/doc_123.pdf');
  assert.ok(localUrl.includes('/api/files/download?key='), 'Local storage should provide secured download link');

  // Test SupabaseStorage checksum utility
  const sbStorage = new SupabaseStorage({ lazy: true });
  const testBuffer = Buffer.from('PrintNest Private Secure File Content');
  const checksum = sbStorage.checksumFile(testBuffer);
  assert.ok(checksum, 'Checksum must be computed from buffer');
  assert.equal(typeof checksum, 'string');
  assert.equal(checksum.length, 64, 'SHA-256 hex checksum is 64 characters');
});
