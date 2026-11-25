import { DatabaseClient } from './dbClient.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const dataDir = path.resolve(__dirname, '../data');

async function cleanData() {
  console.log('--- Cleaning Test Accounts & Fake Records ---');

  // 1. Clean PostgreSQL
  const db = new DatabaseClient();
  if (db.mode === 'postgres') {
    console.log('Purging test records from Supabase PostgreSQL...');
    // Keep shop_smart_print
    await db.query(`
      DELETE FROM orders WHERE shop_id NOT IN ('shop_smart_print', 'shop_metro_print');
    `);
    await db.query(`
      DELETE FROM shop_admins WHERE shop_id NOT IN ('shop_smart_print', 'shop_metro_print');
    `);
    await db.query(`
      DELETE FROM shops WHERE id NOT IN ('shop_smart_print', 'shop_metro_print');
    `);
    await db.query(`
      DELETE FROM customers WHERE id NOT IN ('cust_4eb110a8', 'cust_e062912d');
    `);
    // Delete all test orders for smart print
    await db.query(`
      DELETE FROM orders WHERE id NOT IN ('ORD-9412', 'ORD-9411');
    `);
    // Update shop_smart_print pricing to guarantee min_order_amount = 0
    await db.query(`
      UPDATE shops 
      SET pricing = jsonb_set(
        jsonb_set(pricing, '{min_order_amount}', '0'::jsonb, true),
        '{services,min_order_amount}', '0'::jsonb, true
      )
      WHERE id = 'shop_smart_print';
    `);

    const finalShops = await db.query('SELECT id, name, slug FROM shops');
    const finalCustomers = await db.query('SELECT id, name, phone, email FROM customers');
    const finalOrders = await db.query('SELECT id, customer_name, status FROM orders');
    console.log('PostgreSQL shops count:', finalShops.rows.length);
    console.log('PostgreSQL customers count:', finalCustomers.rows.length);
    console.log('PostgreSQL orders count:', finalOrders.rows.length);
  }

  // 2. Clean local JSON files
  console.log('Purging test records from local JSON files...');
  
  // Clean shops.json
  const shopsFile = path.join(dataDir, 'shops.json');
  if (fs.existsSync(shopsFile)) {
    let shops = JSON.parse(fs.readFileSync(shopsFile, 'utf8'));
    shops = shops.filter(s => s.id === 'shop_smart_print' || s.id === 'shop_metro_print');
    if (shops.length === 0 || !shops.some(s => s.id === 'shop_smart_print')) {
      // restore seed shop
      shops.unshift({
        id: "shop_smart_print",
        name: "Smart Printing & Xerox",
        slug: "smart-printing",
        owner_name: "Nani",
        email: "smartprint@printnest.local",
        phone: "+91 98765 43210",
        address: "Shop 12, Main College Road, Tech Zone",
        city: "Bengaluru",
        state: "Karnataka",
        pincode: "560100",
        status: "active",
        pricing_version: 1,
        subscription_plan: "Growth",
        subscription_status: "trial",
        trial_days_left: 30,
        agent_token: "pn_agent_5d74a60473adbb013130d0897348afaeb6f79f5b4dd49bb7e65ec79ed7abe1f9",
        agent_status: { connected: true, detected_printers: [] },
        settings: { min_order_amount: 0 },
        pricing: { min_order_amount: 0, services: { min_order_amount: 0 } }
      });
    }
    for (const s of shops) {
      if (s.pricing) {
        s.pricing.min_order_amount = 0;
        if (s.pricing.services) s.pricing.services.min_order_amount = 0;
      }
      if (s.settings) {
        s.settings.min_order_amount = 0;
      }
    }
    fs.writeFileSync(shopsFile, JSON.stringify(shops, null, 2), 'utf8');
    console.log('Cleaned shops.json - count:', shops.length);
  }

  // Clean customers.json
  const custFile = path.join(dataDir, 'customers.json');
  if (fs.existsSync(custFile)) {
    let customers = JSON.parse(fs.readFileSync(custFile, 'utf8'));
    customers = customers.filter(c => c.id === 'cust_4eb110a8' || c.id === 'cust_e062912d');
    fs.writeFileSync(custFile, JSON.stringify(customers, null, 2), 'utf8');
    console.log('Cleaned customers.json - count:', customers.length);
  }

  // Clean accounts.json
  const accFile = path.join(dataDir, 'accounts.json');
  if (fs.existsSync(accFile)) {
    let accs = JSON.parse(fs.readFileSync(accFile, 'utf8'));
    accs = accs.filter(a => a.email === 'smartprint@printnest.local' || a.email === 'admin@smartprint.com' || a.email === 'fg120213@gmail.com');
    fs.writeFileSync(accFile, JSON.stringify(accs, null, 2), 'utf8');
    console.log('Cleaned accounts.json - count:', accs.length);
  }

  // Clean orders.json
  const ordersFile = path.join(dataDir, 'orders.json');
  if (fs.existsSync(ordersFile)) {
    let orders = JSON.parse(fs.readFileSync(ordersFile, 'utf8'));
    orders = orders.filter(o => o.id === 'ORD-9412' || o.id === 'ORD-9411');
    fs.writeFileSync(ordersFile, JSON.stringify(orders, null, 2), 'utf8');
    console.log('Cleaned orders.json - count:', orders.length);
  }

  console.log('--- Cleanup Finished Successfully ---');
  process.exit(0);
}

cleanData().catch(err => {
  console.error('Cleanup failed:', err);
  process.exit(1);
});
