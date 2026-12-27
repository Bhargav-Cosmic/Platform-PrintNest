import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import pg from 'pg';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MIGRATION_LOCK = [1347175750, 1];

export const MIGRATION_FILES = Object.freeze([
  '001_initial_schema.sql',
  '002_row_level_security.sql',
  '003_storage_policies.sql',
  '004_multi_shop_payments.sql',
  '005_services_and_product_gallery.sql',
  '006_shop_whatsapp_number.sql',
  '007_product_gallery.sql',
  '008_subscription_lifecycle.sql',
  '009_subscription_billing_rpcs.sql',
  '010_subscription_features_and_entitlements.sql',
  '011_whatsapp_upload_sessions.sql',
  '012_product_persistence_and_images.sql'
]);

export function validateMigrationTarget(databaseUrl, {
  target = '',
  allowRemote = false,
  allowProduction = false
} = {}) {
  let url;
  try {
    url = new URL(databaseUrl);
  } catch {
    throw new TypeError('DATABASE_URL must be a valid PostgreSQL connection URL.');
  }
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) {
    throw new TypeError('DATABASE_URL must use the postgres or postgresql protocol.');
  }

  const hostname = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  const isLoopback = ['localhost', '127.0.0.1', '::1'].includes(hostname);
  const normalizedTarget = String(target || '').trim().toLowerCase();

  if (isLoopback) {
    if (normalizedTarget && !['local', 'test'].includes(normalizedTarget)) {
      throw new Error('Loopback databases must use the local or test migration target.');
    }
    return normalizedTarget || 'local';
  }

  if (!['test', 'production'].includes(normalizedTarget)) {
    throw new Error('Remote databases require DATABASE_MIGRATIONS_TARGET=test or production.');
  }
  if (!allowRemote) {
    throw new Error('Remote migration access is disabled; set MIGRATIONS_ALLOW_REMOTE=true only after review.');
  }
  if (normalizedTarget === 'production' && !allowProduction) {
    throw new Error('Production migrations require MIGRATIONS_ALLOW_PRODUCTION=true and an approved change window.');
  }
  return normalizedTarget;
}

function checksum(contents) {
  return createHash('sha256').update(contents).digest('hex');
}

export async function applyMigrations({
  databaseUrl,
  target,
  allowRemote = false,
  allowProduction = false,
  dryRun = false,
  migrationDir = path.join(__dirname, 'migrations'),
  migrationFiles = MIGRATION_FILES,
  clientFactory = options => new pg.Client(options),
  logger = console
} = {}) {
  if (!databaseUrl) throw new TypeError('DATABASE_URL is required.');
  const migrationTarget = validateMigrationTarget(databaseUrl, {
    target,
    allowRemote,
    allowProduction
  });
  const hostname = new URL(databaseUrl).hostname.replace(/^\[|\]$/g, '').toLowerCase();
  const isLoopback = ['localhost', '127.0.0.1', '::1'].includes(hostname);
  const client = clientFactory({
    connectionString: databaseUrl,
    ...(isLoopback ? {} : { ssl: { rejectUnauthorized: true } })
  });
  let connected = false;
  let locked = false;
  const applied = [];
  const skipped = [];

  try {
    await client.connect();
    connected = true;
    await client.query('SELECT pg_advisory_lock($1, $2)', MIGRATION_LOCK);
    locked = true;
    const table = await client.query(
      `SELECT to_regclass('public.printnest_schema_migrations') AS table_name`
    );
    const hasLedger = Boolean(table.rows[0]?.table_name);
    if (!hasLedger) {
      const schema = await client.query(`
        SELECT
          to_regclass('public.shops') AS shops,
          to_regclass('public.orders') AS orders,
          to_regclass('public.products') AS products,
          to_regclass('public.subscriptions') AS subscriptions
      `);
      const hasExistingApplicationSchema = Object.values(schema.rows[0] || {}).some(Boolean);
      if (hasExistingApplicationSchema) {
        throw new Error(
          'Migration history is missing for a database that already contains PrintNest tables. Reconcile the schema and migration ledger manually before applying any migrations.'
        );
      }
      if (!dryRun) {
        await client.query(`
          CREATE TABLE public.printnest_schema_migrations (
            migration_name VARCHAR(255) PRIMARY KEY,
            checksum_sha256 CHAR(64) NOT NULL,
            applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          )
        `);
      }
    }
    const result = hasLedger
      ? await client.query(
        'SELECT migration_name, checksum_sha256 FROM public.printnest_schema_migrations'
      )
      : { rows: [] };
    const recorded = new Map(result.rows.map(row => [row.migration_name, row.checksum_sha256]));
    const migrationSet = new Set(migrationFiles);
    const unknownMigrations = [...recorded.keys()].filter(name => !migrationSet.has(name));
    if (unknownMigrations.length) {
      throw new Error(`Migration history contains unrecognized entries: ${unknownMigrations.join(', ')}.`);
    }
    let missingRecordedMigration = false;
    for (const migrationName of migrationFiles) {
      if (recorded.has(migrationName)) {
        if (missingRecordedMigration) {
          throw new Error(
            `Migration history is not a contiguous prefix at ${migrationName}; reconcile the ledger before continuing.`
          );
        }
      } else {
        missingRecordedMigration = true;
      }
    }

    for (const migrationName of migrationFiles) {
      const contents = await fs.readFile(path.join(migrationDir, migrationName), 'utf8');
      const digest = checksum(contents);
      const existingDigest = recorded.get(migrationName);
      if (existingDigest) {
        if (existingDigest.trim() !== digest) {
          throw new Error(`Applied migration ${migrationName} has changed; create a new migration instead.`);
        }
        skipped.push(migrationName);
        logger.info(`[Database] Already applied: ${migrationName}`);
        continue;
      }

      if (dryRun) {
        logger.info(`[Database] Pending migration (${migrationTarget}): ${migrationName}`);
        continue;
      }

      logger.info(`[Database] Applying ${migrationName} to ${migrationTarget}...`);
      await client.query('BEGIN');
      try {
        await client.query(contents);
        await client.query(
          `INSERT INTO public.printnest_schema_migrations (migration_name, checksum_sha256)
           VALUES ($1, $2)`,
          [migrationName, digest]
        );
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw new Error(`Migration ${migrationName} failed: ${error.message}`, { cause: error });
      }
      applied.push(migrationName);
      recorded.set(migrationName, digest);
      logger.info(`[Database] Applied ${migrationName}.`);
    }

    return { target: migrationTarget, applied, skipped };
  } finally {
    if (locked) await client.query('SELECT pg_advisory_unlock($1, $2)', MIGRATION_LOCK);
    if (connected) await client.end();
  }
}

async function main() {
  dotenv.config({ path: path.resolve(__dirname, '../.env') });
  dotenv.config();
  const databaseUrl = process.env.DATABASE_URL || process.env.SUPABASE_DB_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is not set.');
  const result = await applyMigrations({
    databaseUrl,
    target: process.env.DATABASE_MIGRATIONS_TARGET,
    allowRemote: process.env.MIGRATIONS_ALLOW_REMOTE === 'true',
    allowProduction: process.env.MIGRATIONS_ALLOW_PRODUCTION === 'true',
    dryRun: process.env.MIGRATIONS_DRY_RUN === 'true'
  });
  console.log(`[Database] Migration summary: ${result.applied.length} applied, ${result.skipped.length} already applied.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(error => {
    console.error(`[Database Migration Error] ${error.message}`);
    process.exitCode = 1;
  });
}
