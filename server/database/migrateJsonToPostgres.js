import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import pg from 'pg';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const serverRoot = path.resolve(__dirname, '..');

dotenv.config({ path: path.join(serverRoot, '.env') });
dotenv.config();

const { Pool } = pg;

export async function migrateJsonToPostgres() {
  const databaseUrl = process.env.DATABASE_URL || process.env.SUPABASE_DB_URL;
  if (!databaseUrl || databaseUrl.includes('<I_WILL_ADD') || databaseUrl.includes('[YOUR-DATABASE-PASSWORD]')) {
    throw new Error('DATABASE_URL must be configured with a valid connection string to migrate data.');
  }

  const pool = new Pool({
    connectionString: databaseUrl,
    ssl: { rejectUnauthorized: false }
  });

  const client = await pool.connect();
  console.log('[Migration] Connected to PostgreSQL / Supabase.');

  try {
    // 1. Migrate Shops
    const shopsPath = path.join(serverRoot, 'data/shops.json');
    if (fs.existsSync(shopsPath)) {
      const shops = JSON.parse(fs.readFileSync(shopsPath, 'utf8'));
      console.log(`[Migration] Migrating ${shops.length} shops...`);
      for (const shop of shops) {
        await client.query(`
          INSERT INTO shops (
            id, name, slug, owner_name, email, phone, address, city, state, pincode,
            status, pricing_version, subscription_plan, subscription_status, trial_days_left,
            agent_token, agent_status, settings, pricing, services, created_at, updated_at
          ) VALUES (
            $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
            $11, $12, $13, $14, $15,
            $16, $17, $18, $19, $20, $21, $22
          )
          ON CONFLICT (id) DO UPDATE SET
            name = EXCLUDED.name,
            slug = EXCLUDED.slug,
            agent_token = EXCLUDED.agent_token,
            agent_status = EXCLUDED.agent_status,
            settings = EXCLUDED.settings,
            pricing = EXCLUDED.pricing,
            updated_at = NOW();
        `, [
          shop.id,
          shop.name || 'Print Shop',
          shop.slug,
          shop.owner_name || 'Owner',
          shop.email || null,
          shop.phone || null,
          shop.address || null,
          shop.city || null,
          shop.state || null,
          shop.pincode || null,
          shop.status || 'active',
          shop.pricing_version || 1,
          shop.subscription_plan || 'Growth',
          shop.subscription_status || 'trial',
          shop.trial_days_left || 30,
          shop.agent_token || null,
          JSON.stringify(shop.agent_status || {}),
          JSON.stringify(shop.settings || {}),
          JSON.stringify(shop.pricing || {}),
          JSON.stringify(shop.services || []),
          shop.created_at || new Date().toISOString(),
          shop.updated_at || new Date().toISOString()
        ]);
      }
      console.log('[Migration] Shops migrated successfully.');
    }

    // 2. Migrate Customers
    const customersPath = path.join(serverRoot, 'data/customers.json');
    if (fs.existsSync(customersPath)) {
      const customers = JSON.parse(fs.readFileSync(customersPath, 'utf8'));
      console.log(`[Migration] Migrating ${customers.length} customers...`);
      for (const cust of customers) {
        await client.query(`
          INSERT INTO customers (
            id, name, phone, email, password_hash, preferences, created_at, updated_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
          ON CONFLICT (id) DO UPDATE SET
            name = EXCLUDED.name,
            email = EXCLUDED.email,
            updated_at = NOW();
        `, [
          cust.id,
          cust.name || 'Customer',
          cust.phone,
          cust.email || null,
          cust.hash || cust.password_hash || 'migrated_hash',
          JSON.stringify(cust.preferences || {}),
          cust.created_at || new Date().toISOString(),
          cust.updated_at || new Date().toISOString()
        ]);
      }
      console.log('[Migration] Customers migrated successfully.');
    }

    // 3. Migrate Orders
    const ordersPath = path.join(serverRoot, 'data/orders.json');
    if (fs.existsSync(ordersPath)) {
      const orders = JSON.parse(fs.readFileSync(ordersPath, 'utf8'));
      console.log(`[Migration] Migrating ${orders.length} orders...`);
      for (const order of orders) {
        await client.query(`
          INSERT INTO orders (
            id, shop_id, customer_id, customer_name, customer_phone, customer_email,
            type, status, payment, files, summary, pickup_code, notes, file_expired, created_at, updated_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
          ON CONFLICT (id) DO UPDATE SET
            status = EXCLUDED.status,
            payment = EXCLUDED.payment,
            files = EXCLUDED.files,
            updated_at = NOW();
        `, [
          order.id,
          order.shop_id || 'shop_smart_print',
          order.customer_id || null,
          order.customer_name || 'Guest',
          order.customer_phone || null,
          order.customer_email || null,
          order.type || 'print',
          order.status || 'queued',
          JSON.stringify(order.payment || {}),
          JSON.stringify(order.files || []),
          JSON.stringify(order.summary || {}),
          order.pickup_code || null,
          order.notes || null,
          order.file_expired || false,
          order.created_at || new Date().toISOString(),
          order.updated_at || new Date().toISOString()
        ]);
      }
      console.log('[Migration] Orders migrated successfully.');
    }

    console.log('[Migration] All data migrated successfully to Supabase PostgreSQL!');
  } finally {
    client.release();
    await pool.end();
  }
}

// Allow running from command line: node server/database/migrateJsonToPostgres.js
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  migrateJsonToPostgres().catch(err => {
    console.error('[Migration Error]', err);
    process.exit(1);
  });
}
