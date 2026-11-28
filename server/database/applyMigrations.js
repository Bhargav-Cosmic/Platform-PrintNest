import pg from 'pg';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '../.env') });
dotenv.config();

const { Client } = pg;
const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  console.error('DATABASE_URL is not set.');
  process.exit(1);
}

const client = new Client({
  connectionString: databaseUrl,
  ssl: { rejectUnauthorized: false }
});

async function runMigrations() {
  await client.connect();
  console.log('[Supabase] Connected to PostgreSQL successfully.');

  const migrationsDir = path.join(__dirname, 'migrations');
  const files = [
    '001_initial_schema.sql',
    '002_row_level_security.sql',
    '003_storage_policies.sql',
    '004_multi_shop_payments.sql'
  ];

  for (const file of files) {
    console.log(`[Supabase] Applying ${file}...`);
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    await client.query(sql);
    console.log(`[Supabase] Applied ${file} successfully.`);
  }

  const res = await client.query(`
    SELECT table_name 
    FROM information_schema.tables 
    WHERE table_schema = 'public' 
    ORDER BY table_name;
  `);

  console.log('[Supabase] Active public tables:', res.rows.map(r => r.table_name));

  await client.end();
}

runMigrations().catch(err => {
  console.error('[Supabase Migration Error]:', err.message);
  process.exit(1);
});
