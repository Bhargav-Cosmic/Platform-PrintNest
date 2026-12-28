import { createHash, randomBytes, randomUUID } from 'crypto';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { normalizeShopPricing, getDefaultShopPricing } from '../services/printOptions.js';
import { DatabaseClient } from '../database/dbClient.js';
import { ensureProductImagesTable } from '../services/productImageStorage.js';
dotenv.config();

let dbClientInstance = null;
function getDb() {
  const mode = (process.env.DATABASE_MODE || 'local').toLowerCase().trim();
  if (mode !== 'postgres' && mode !== 'supabase') return null;
  if (!dbClientInstance) {
    try {
      dbClientInstance = new DatabaseClient();
    } catch (e) {
      console.warn('[Store] Could not initialize PostgreSQL client:', e.message);
    }
  }
  return dbClientInstance;
}

const localAgentTokenPath = path.join(path.dirname(fileURLToPath(import.meta.url)), 'local-agent-token');
function getLocalAgentToken() {
  try { return fs.readFileSync(localAgentTokenPath, 'utf8').trim(); } catch {
    const token = `pn_agent_sec_${randomBytes(32).toString('hex')}`;
    fs.writeFileSync(localAgentTokenPath, token, { encoding: 'utf8', mode: 0o600 });
    return token;
  }
}

/**
 * PrintNest local-first store. Shops, accounts, and orders persist to JSON while
 * uploaded documents remain in the private local uploads directory. Cloud
 * database adapters are intentionally not selected from environment variables.
 */

// Initial seed data for PrintNest demo shop
const initialShops = [
  {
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
    trial_days_left: 26,
    agent_token: getLocalAgentToken(),
    agent_status: {
      connected: false,
      version: "v1.2.0",
      last_seen: null,
      ink_status: "All OK (3 printers)",
      paper_status: "Ready - No jams",
      detected_printers: [
        { name: "Canon LBP2900 (High-Speed B&W)", is_online: true, is_default: true, type: "bw" },
        { name: "Brother DCP-L2541DW (Duplex Laser)", is_online: true, is_default: false, type: "bw" },
        { name: "Epson EcoTank L3250 (Color/Photo)", is_online: true, is_default: false, type: "color" }
      ]
    },
    settings: {
      accept_online_payments: true,
      accept_cash_at_counter: true,
      accept_orders: true,
      timezone: 'Asia/Kolkata',
      whatsapp_notifications: true,
      upi_id: "smartprint@upi",
      google_maps_url: "https://maps.google.com/?q=Smart+Printing",
      working_hours: {
        mon: { open: "08:30", close: "21:30", closed: false },
        tue: { open: "08:30", close: "21:30", closed: false },
        wed: { open: "08:30", close: "21:30", closed: false },
        thu: { open: "08:30", close: "21:30", closed: false },
        fri: { open: "08:30", close: "21:30", closed: false },
        sat: { open: "09:00", close: "21:00", closed: false },
        sun: { open: "10:00", close: "18:00", closed: false }
      }
    },
    pricing: {
      bw_single: 2.0,
      bw_double: 3.0,
      color_single: 10.0,
      color_double: 18.0,
      paper_sizes: {
        A4: 0,
        A3: 6.0,
        Legal: 1.0,
        A5: 0
      },
      volume_discounts: [
        { min_pages: 1, max_pages: 50, discount_percent: 0 },
        { min_pages: 51, max_pages: 200, discount_percent: 15 },
        { min_pages: 201, max_pages: 9999, discount_percent: 25 }
      ],
      finishing: {
        staple: { name: "Staple Pinning", price: 2.0, enabled: true },
        spiral: { name: "Spiral Soft Binding", price: 35.0, enabled: true },
        hard_binding: { name: "Project Hard Binding (Gold Foil)", price: 180.0, enabled: true },
        lamination: { name: "Gloss Lamination", price: 20.0, enabled: true }
      },
      min_order_amount: 0
    },
    services: [
      { id: "srv_pan_new", category: "PAN Card", name: "New PAN Card Registration", price: 150, turnaround: "5-7 working days", enabled: true },
      { id: "srv_pan_instant", category: "PAN Card", name: "Instant e-PAN Reprint", price: 50, turnaround: "Same day (15 min)", enabled: true },
      { id: "srv_aadhaar_update", category: "Aadhaar", name: "Aadhaar Address Update Assist", price: 100, turnaround: "2-4 working days", enabled: true },
      { id: "srv_voter_new", category: "Voter ID", name: "New Voter ID Form 6", price: 80, turnaround: "7-10 working days", enabled: true },
      { id: "srv_pvc_aadhaar", category: "PVC Cards", name: "Aadhaar High-Gloss PVC Card", price: 70, turnaround: "1 working day", enabled: true },
      { id: "srv_pvc_pan", category: "PVC Cards", name: "PAN Card PVC Replacement", price: 70, turnaround: "1 working day", enabled: true },
      { id: "srv_ayushman", category: "Health & Welfare", name: "Ayushman Golden Card PVC", price: 50, turnaround: "Same day", enabled: true }
    ]
  }
];

const initialOrders = [
  {
    id: "ORD-9412",
    shop_id: "shop_smart_print",
    customer_name: "Rahul Sharma",
    customer_phone: "+91 99887 76655",
    type: "print",
    files: [
      {
        original_name: "Machine_Learning_Project_Report.pdf",
        stored_path: "sample_doc_1.pdf",
        url: "/uploads/sample_doc_1.pdf",
        page_count: 36,
        size_kb: 4200
      }
    ],
    print_config: {
      copies: 1,
      color_mode: "bw",
      sides: "double",
      paper_size: "A4",
      finishing: ["spiral"],
      notes: "Front sheet should be transparent plastic cover"
    },
    pricing_breakdown: {
      pages: 36,
      sheets: 18,
      base_rate: 3.0,
      print_cost: 54.0,
      finishing_cost: 35.0,
      total_amount: 89.0
    },
    payment: {
      method: "upi",
      status: "paid",
      transaction_id: "UPI_TXN_8819283719"
    },
    status: "printing", // queued, printing, ready, completed
    created_at: new Date(Date.now() - 15 * 60 * 1000).toISOString()
  },
  {
    id: "ORD-9411",
    shop_id: "shop_smart_print",
    customer_name: "Pooja Verma",
    customer_phone: "+91 91234 56789",
    type: "service",
    service_item: {
      id: "srv_pvc_aadhaar",
      name: "Aadhaar High-Gloss PVC Card",
      category: "PVC Cards"
    },
    files: [
      {
        original_name: "aadhaar_masked_download.pdf",
        stored_path: "sample_doc_2.pdf",
        url: "/uploads/sample_doc_2.pdf",
        page_count: 1,
        size_kb: 1200
      }
    ],
    pricing_breakdown: {
      total_amount: 70.0
    },
    payment: {
      method: "upi",
      status: "paid",
      transaction_id: "UPI_TXN_5541890213"
    },
    status: "ready",
    created_at: new Date(Date.now() - 45 * 60 * 1000).toISOString()
  }
];

const persistedShopsPath = path.join(path.dirname(fileURLToPath(import.meta.url)), 'shops.json');
const persistedOrdersPath = path.join(path.dirname(fileURLToPath(import.meta.url)), 'orders.json');
const persistedCustomersPath = path.join(path.dirname(fileURLToPath(import.meta.url)), 'customers.json');
const persistedNotificationsPath = path.join(path.dirname(fileURLToPath(import.meta.url)), 'notifications.json');
const persistedSupportPath = path.join(path.dirname(fileURLToPath(import.meta.url)), 'support_requests.json');

function isLocalJsonPersistenceEnabled() {
  const mode = (process.env.DATABASE_MODE || 'local').toLowerCase().trim();
  return mode === 'local';
}

function safeWriteJsonSync(targetPath, data) {
  const temporaryPath = `${targetPath}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`;
  try {
    fs.writeFileSync(temporaryPath, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(temporaryPath, targetPath);
  } catch (err) {
    if (err.code === 'EPERM' || err.code === 'EBUSY') {
      try {
        fs.copyFileSync(temporaryPath, targetPath);
      } catch (_) {
        fs.writeFileSync(targetPath, JSON.stringify(data, null, 2), 'utf8');
      }
    } else {
      fs.writeFileSync(targetPath, JSON.stringify(data, null, 2), 'utf8');
    }
  } finally {
    try {
      if (fs.existsSync(temporaryPath)) fs.unlinkSync(temporaryPath);
    } catch (_) {}
  }
}

export const defaultStationeryProducts = [
  { id: "prod_1", name: "Classmate Spiral Notebook (A4, 200 pgs)", category: "Notebooks", price: 120, stock: 35, sku: "NB-A4-200", enabled: true },
  { id: "prod_2", name: "Reynolds Blue Ballpoint Pens (Pack of 5)", category: "Pens & Markers", price: 50, stock: 50, sku: "PEN-REY-BLU", enabled: true },
  { id: "prod_3", name: "Clear Document File Folder (A4 Clip)", category: "Folders", price: 25, stock: 75, sku: "FLD-A4-CLR", enabled: true },
  { id: "prod_4", name: "JK Copier 75GSM A4 Paper Ream (500 Sheets)", category: "Paper", price: 340, stock: 20, sku: "PPR-JK-75G", enabled: true },
  { id: "prod_5", name: "SanDisk 32GB Ultra USB 3.0 Flash Drive", category: "Accessories", price: 380, stock: 12, sku: "USB-SD-32G", enabled: true },
  { id: "prod_6", name: "A4 Spiral Binding Cover Pair (Clear + Matte)", category: "Files & Binders", price: 20, stock: 90, sku: "BND-COV-A4", enabled: true },
  { id: "prod_7", name: "A4 Glossy Photo Paper 180GSM (Pack of 20)", category: "Paper", price: 140, stock: 25, sku: "PPR-GLS-20", enabled: true },
  { id: "prod_8", name: "Transparent Sheet Protectors (Pack of 10)", category: "Folders", price: 35, stock: 60, sku: "FLD-PRO-10", enabled: true },
  { id: "prod_9", name: "Faber-Castell Highlighter + Sticky Notes Combo", category: "Pens & Markers", price: 65, stock: 40, sku: "PEN-HLT-01", enabled: true },
  { id: "prod_10", name: "Kraft Brown A4 Project Envelope (Pack of 5)", category: "Office Supplies", price: 45, stock: 50, sku: "ENV-A4-05", enabled: true }
];

export function createShopDefaultProductId(shopId, templateId = '1') {
  const shopHash = createHash('sha256').update(String(shopId || 'default')).digest('hex').slice(0, 10);
  const cleanTemplate = String(templateId || '1').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || '1';
  return `p_${shopHash}_${cleanTemplate}`;
}

export function createDefaultProductsForShop(shopId) {
  return defaultStationeryProducts.map((p) => ({
    ...structuredClone(p),
    shop_id: shopId,
    id: createShopDefaultProductId(shopId, p.id)
  }));
}

function mapDbProductRow(p, toIso = (val) => (val instanceof Date ? val.toISOString() : val)) {
  const imgList = Array.isArray(p.images)
    ? p.images.filter(u => typeof u === 'string' && u.trim())
    : [];
  const primaryImg = p.image_url || imgList[0] || '';
  const normalizedImages = imgList.length > 0 ? imgList : (primaryImg ? [primaryImg] : []);
  return {
    id: p.id,
    shop_id: p.shop_id,
    name: p.name,
    description: p.description || '',
    category: p.category || 'Stationery',
    price: Number(p.price || 0),
    original_price: p.original_price !== null && p.original_price !== undefined ? Number(p.original_price) : null,
    stock: Number(p.stock || 0),
    sku: p.sku || '',
    available: p.is_available !== false,
    status: p.status || 'active',
    enabled: p.status !== 'disabled',
    image: primaryImg,
    images: normalizedImages,
    created_at: toIso(p.created_at),
    updated_at: toIso(p.updated_at)
  };
}

function readPersistedCustomers() {
  try {
    const data = JSON.parse(fs.readFileSync(persistedCustomersPath, 'utf8'));
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

function readPersistedNotifications() {
  try {
    const data = JSON.parse(fs.readFileSync(persistedNotificationsPath, 'utf8'));
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

function readPersistedSupport() {
  try {
    const data = JSON.parse(fs.readFileSync(persistedSupportPath, 'utf8'));
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

export function publicOrder(order) {
  if (!order) return order;
  const { tracking_token, summary, ...safeOrder } = order;
  let safeSummary = summary;
  let unlockedUntil = null;
  if (summary && typeof summary === 'object') {
    const { tracking_token: _ignoredTrackToken, file_privacy, ...restSummary } = summary;
    if (file_privacy && typeof file_privacy === 'object') {
      unlockedUntil = file_privacy.unlocked_until || null;
      restSummary.file_privacy = {
        protected: true,
        unlocked_until: unlockedUntil
      };
    }
    safeSummary = restSummary;
  }
  const fileAccessUnlocked = Boolean(unlockedUntil && Number.isFinite(Date.parse(unlockedUntil)) && Date.parse(unlockedUntil) > Date.now());
  return {
    ...safeOrder,
    file_access_unlocked: fileAccessUnlocked,
    file_access_unlocked_until: fileAccessUnlocked ? unlockedUntil : null,
    ...(safeSummary !== undefined ? { summary: safeSummary } : {}),
    files: (safeOrder.files || []).map(({ original_name, page_count, size_kb }) => ({ original_name, page_count, size_kb }))
  };
}

export function customerOrder(order) {
  const safe = publicOrder(order);
  if (!safe) return safe;
  const { customer_id, customer_email, customer_phone, pricing_snapshot, ...customerSafe } = safe;
  return {
    ...customerSafe,
    payment: safe.payment ? { method: safe.payment.method, status: safe.payment.status } : undefined
  };
}

export function merchantOrder(order) {
  return publicOrder(order);
}

function readPersistedShops() {
  try {
    const data = JSON.parse(fs.readFileSync(persistedShopsPath, 'utf8'));
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

function readPersistedOrders() {
  try {
    const data = JSON.parse(fs.readFileSync(persistedOrdersPath, 'utf8'));
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

// In-Memory state
class DataStore {
  constructor() {
    const savedShops = readPersistedShops();
    this.shops = [
      ...initialShops.map(seed => {
        const saved = savedShops.find(item => item.id === seed.id);
        return saved ? { ...seed, ...saved } : seed;
      }),
      ...savedShops.filter(saved => !initialShops.some(seed => seed.id === saved.id))
    ];
    for (const shop of this.shops) {
      shop.pricing = normalizeShopPricing(shop.pricing);
      shop.pricing_version ||= 1;
      shop.pricing_history ||= [{ version: shop.pricing_version, pricing: structuredClone(shop.pricing), created_at: new Date().toISOString() }];
      shop.settings ||= {};
      shop.settings.accept_orders ??= true;
      shop.settings.timezone ||= 'Asia/Kolkata';
      shop.agent_status ||= { connected: false, detected_printers: [] };
      // Never assume an agent is connected across server restarts until it sends a live socket register
      shop.agent_status.connected = false;
      if (!Array.isArray(shop.products)) {
        shop.products = shop.settings?.products_initialized === true ? [] : createDefaultProductsForShop(shop.id);
      }
      shop.trial_days_left ??= 3;
    }
    const savedOrders = readPersistedOrders();
    this.orders = [...savedOrders, ...initialOrders.filter(seed => !savedOrders.some(saved => saved.id === seed.id))];
    this.customers = readPersistedCustomers();
    this.notifications = readPersistedNotifications();
    this.supportRequests = readPersistedSupport();
    this.subscriptions = [
      { id: "sub_1", name: "Starter", price: 99, period: "monthly", max_printers: 1, max_xerox: 1, max_orders: 999999, commission: "0.1%" },
      { id: "sub_2", name: "Growth", price: 299, period: "monthly", max_printers: 2, max_xerox: 2, max_orders: 999999, commission: "0.1%", popular: true },
      { id: "sub_3", name: "Professional", price: 499, period: "monthly", max_printers: 999, max_xerox: 999, max_orders: 999999, commission: "0.0%" }
    ];
    this._pendingShopSyncs = new Map();
    this._pendingCustomerSyncs = new Map();
    this._pendingProductSyncs = new Map();
  }

  ensureShopProducts(shop) {
    if (!shop) return [];
    if (Array.isArray(shop.products)) return shop.products;
    shop.products = shop.settings?.products_initialized === true ? [] : createDefaultProductsForShop(shop.id);
    return shop.products;
  }

  // Database Sync Helpers for Supabase PostgreSQL
  async initFromDatabase() {
    const db = getDb();
    if (!db || db.mode !== 'postgres') return;
    const toIso = (val) => (val instanceof Date ? val.toISOString() : val);
    try {
      await ensureProductImagesTable(db).catch((err) => {
        console.warn('[Store] Could not ensure product_images table:', err.message);
      });

      // 1. Sync shops
      const shopsRes = await db.query('SELECT * FROM shops');
      if (shopsRes.rows.length > 0) {
        this.shops = shopsRes.rows.map(r => {
          const settings = r.settings || {};
          return {
            ...r,
            created_at: toIso(r.created_at),
            updated_at: toIso(r.updated_at),
            pricing: normalizeShopPricing(r.pricing),
            agent_status: { ...(r.agent_status || { detected_printers: [] }), connected: false },
            settings,
            services: r.services || [],
            products: settings.products_initialized === true ? [] : createDefaultProductsForShop(r.id)
          };
        });
      } else {
        for (const s of this.shops) {
          await this._syncShopToDb(s);
        }
      }

      // 1.5 Load persisted shop products from PostgreSQL (and repair any prior prod_1..prod_10 collisions)
      try {
        let prodRes = await db.query('SELECT * FROM products ORDER BY created_at ASC');
        const byShopCount = new Map();
        for (const r of prodRes.rows) {
          byShopCount.set(r.shop_id, (byShopCount.get(r.shop_id) || 0) + 1);
        }
        const shopIds = new Set(this.shops.map(s => s.id));
        const rowsToRecover = [];
        for (const r of prodRes.rows) {
          const candidateImg = [r.image_url, ...(Array.isArray(r.images) ? r.images : [])].find(u => typeof u === 'string' && u.includes('prod_img_')) || '';
          const m = candidateImg.match(/prod_img_(shop_[a-zA-Z0-9_-]+?)_\d{10,16}_[a-f0-9]{6,12}\./i);
          const imageOwnerShopId = m ? m[1] : null;
          if (imageOwnerShopId && imageOwnerShopId !== r.shop_id && shopIds.has(imageOwnerShopId) && !byShopCount.has(imageOwnerShopId)) {
            rowsToRecover.push({ row: r, targetShopId: imageOwnerShopId });
          }
        }
        if (rowsToRecover.length > 0) {
          const recoveredByShop = new Map();
          for (const { row, targetShopId } of rowsToRecover) {
            if (!recoveredByShop.has(targetShopId)) recoveredByShop.set(targetShopId, []);
            recoveredByShop.get(targetShopId).push(mapDbProductRow({
              ...row,
              id: createShopDefaultProductId(targetShopId, row.id),
              shop_id: targetShopId
            }, toIso));
          }
          for (const [targetShopId, recovered] of recoveredByShop.entries()) {
            await this.syncProductsToDb(targetShopId, recovered, { markInitialized: true, db });
          }
          prodRes = await db.query('SELECT * FROM products ORDER BY created_at ASC');
        }

        if (prodRes.rows.length > 0) {
          const byShop = new Map();
          for (const p of prodRes.rows) {
            if (!byShop.has(p.shop_id)) byShop.set(p.shop_id, []);
            byShop.get(p.shop_id).push(mapDbProductRow(p, toIso));
          }
          for (const shop of this.shops) {
            if (byShop.has(shop.id)) {
              shop.products = byShop.get(shop.id);
            } else if (shop.settings?.products_initialized === true) {
              shop.products = [];
            } else {
              shop.products = createDefaultProductsForShop(shop.id);
            }
          }
        }
      } catch (prodErr) {
        console.warn('[Store] Could not load products from PostgreSQL:', prodErr.message);
      }

      // 2. Sync customers
      const custRes = await db.query('SELECT * FROM customers');
      if (custRes.rows.length > 0) {
        this.customers = custRes.rows.map(r => {
          const [salt, hash] = (r.password_hash || '').split(':');
          return {
            id: r.id,
            name: r.name,
            phone: r.phone,
            email: r.email,
            salt: salt || '',
            hash: hash || '',
            created_at: toIso(r.created_at)
          };
        });
      }

      // 3. Sync orders
      const ordersRes = await db.query('SELECT * FROM orders ORDER BY created_at DESC');
      if (ordersRes.rows.length > 0) {
        this.orders = ordersRes.rows.map(r => ({
          id: r.id,
          order_number: r.order_number || r.id,
          shop_id: r.shop_id,
          customer_id: r.customer_id,
          customer_name: r.customer_name,
          customer_phone: r.customer_phone,
          customer_email: r.customer_email,
          type: r.type || 'print',
          status: r.status || 'queued',
          payment: r.payment || {},
          files: r.files || [],
          summary: r.summary || {},
          pickup_code: r.pickup_code,
          notes: r.notes,
          file_expired: r.file_expired,
          print_config: r.print_config || {},
          pricing_breakdown: r.pricing_breakdown || {},
          pricing_snapshot: r.pricing_snapshot || {},
          pricing_version: r.pricing_version || 1,
          created_at: toIso(r.created_at),
          updated_at: toIso(r.updated_at)
        }));
      }
      this.persistShops();
      this.persistCustomers();
      this.persistOrders();
      console.log(`[Store] Synced from Supabase PostgreSQL: ${this.shops.length} shops, ${this.customers.length} customers, ${this.orders.length} orders.`);
    } catch (err) {
      console.error('[Store] Error syncing from Supabase PostgreSQL:', err.message);
    }
  }

  async _syncShopToDb(shopData) {
    const db = getDb();
    if (!db || db.mode !== 'postgres') return;
    const syncPromise = (async () => {
      try {
        if (!db.pool && db.supabaseClient) {
          const { error } = await db.supabaseClient.from('shops').upsert({
            id: shopData.id,
            name: shopData.name,
            slug: shopData.slug,
            owner_name: shopData.owner_name || 'Owner',
            email: shopData.email || null,
            phone: shopData.phone || null,
            whatsapp_number: shopData.whatsapp_number || null,
            address: shopData.address || null,
            city: shopData.city || null,
            state: shopData.state || null,
            pincode: shopData.pincode || null,
            status: shopData.status || 'active',
            pricing_version: Number(shopData.pricing_version || 1),
            subscription_plan: shopData.subscription_plan || 'Growth',
            subscription_status: shopData.subscription_status || 'trial',
            trial_days_left: Number(shopData.trial_days_left || 30),
            agent_token: shopData.agent_token || null,
            agent_status: shopData.agent_status || {},
            settings: shopData.settings || {},
            pricing: shopData.pricing || {},
            services: shopData.services || []
          }, { onConflict: 'id' });
          if (error) throw error;
          return;
        }
        await db.query(`
          INSERT INTO shops (
            id, name, slug, owner_name, email, phone, whatsapp_number, address, city, state, pincode,
            status, pricing_version, subscription_plan, subscription_status, trial_days_left,
            agent_token, agent_status, settings, pricing, services, created_at, updated_at
          ) VALUES (
            $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11,
            $12, $13, $14, $15, $16,
            $17, $18, $19, $20, $21, NOW(), NOW()
          )
          ON CONFLICT (id) DO UPDATE SET
            name = EXCLUDED.name,
            slug = EXCLUDED.slug,
            owner_name = EXCLUDED.owner_name,
            email = EXCLUDED.email,
            phone = EXCLUDED.phone,
            whatsapp_number = EXCLUDED.whatsapp_number,
            address = EXCLUDED.address,
            city = EXCLUDED.city,
            state = EXCLUDED.state,
            pincode = EXCLUDED.pincode,
            status = EXCLUDED.status,
            pricing_version = EXCLUDED.pricing_version,
            subscription_plan = EXCLUDED.subscription_plan,
            subscription_status = EXCLUDED.subscription_status,
            trial_days_left = EXCLUDED.trial_days_left,
            agent_token = EXCLUDED.agent_token,
            agent_status = EXCLUDED.agent_status,
            settings = EXCLUDED.settings,
            pricing = EXCLUDED.pricing,
            services = EXCLUDED.services,
            updated_at = NOW();
        `, [
          shopData.id,
          shopData.name,
          shopData.slug,
          shopData.owner_name || 'Owner',
          shopData.email || null,
          shopData.phone || null,
          shopData.whatsapp_number || null,
          shopData.address || null,
          shopData.city || null,
          shopData.state || null,
          shopData.pincode || null,
          shopData.status || 'active',
          Number(shopData.pricing_version || 1),
          shopData.subscription_plan || 'Growth',
          shopData.subscription_status || 'trial',
          Number(shopData.trial_days_left || 30),
          shopData.agent_token || null,
          JSON.stringify(shopData.agent_status || {}),
          JSON.stringify(shopData.settings || {}),
          JSON.stringify(shopData.pricing || {}),
          JSON.stringify(shopData.services || [])
        ]);
      } catch (err) {
        console.warn(`[Store] Failed to sync shop ${shopData.id} to PostgreSQL:`, err.message);
      } finally {
        this._pendingShopSyncs.delete(shopData.id);
      }
    })();
    this._pendingShopSyncs.set(shopData.id, syncPromise);
    return syncPromise;
  }

  async _syncShopUpdateToDb(id, updates) {
    const db = getDb();
    if (!db || db.mode !== 'postgres') return;
    try {
      const shop = this.getShopById(id);
      if (!shop) return;
      if (!db.pool && db.supabaseClient) {
        const allowedUpdates = [
          'name', 'slug', 'owner_name', 'email', 'phone', 'whatsapp_number', 'address',
          'city', 'state', 'pincode', 'status', 'pricing_version', 'subscription_plan',
          'subscription_status', 'trial_days_left', 'agent_token', 'agent_status', 'settings',
          'pricing', 'services'
        ];
        const payload = Object.fromEntries(allowedUpdates
          .filter(key => updates[key] !== undefined)
          .map(key => [key, shop[key] ?? updates[key]]));
        if (Object.keys(payload).length === 0) return;
        const { error } = await db.supabaseClient.from('shops').update(payload).eq('id', id);
        if (error) throw error;
        return;
      }
      await db.query(`
        UPDATE shops SET
          name = COALESCE($2, name),
          slug = COALESCE($3, slug),
          owner_name = COALESCE($4, owner_name),
          email = COALESCE($5, email),
          phone = COALESCE($6, phone),
          whatsapp_number = COALESCE($7, whatsapp_number),
          address = COALESCE($8, address),
          city = COALESCE($9, city),
          state = COALESCE($10, state),
          pincode = COALESCE($11, pincode),
          status = COALESCE($12, status),
          pricing_version = COALESCE($13, pricing_version),
          subscription_plan = COALESCE($14, subscription_plan),
          subscription_status = COALESCE($15, subscription_status),
          trial_days_left = COALESCE($16, trial_days_left),
          agent_token = COALESCE($17, agent_token),
          agent_status = COALESCE($18::jsonb, agent_status),
          settings = COALESCE($19::jsonb, settings),
          pricing = COALESCE($20::jsonb, pricing),
          services = COALESCE($21::jsonb, services),
          updated_at = NOW()
        WHERE id = $1;
      `, [
        id,
        updates.name || null,
        updates.slug || null,
        updates.owner_name || null,
        updates.email || null,
        updates.phone || null,
        updates.whatsapp_number !== undefined ? updates.whatsapp_number : null,
        updates.address || null,
        updates.city || null,
        updates.state || null,
        updates.pincode || null,
        updates.status || null,
        updates.pricing_version !== undefined ? updates.pricing_version : null,
        updates.subscription_plan || null,
        updates.subscription_status || null,
        updates.trial_days_left !== undefined ? updates.trial_days_left : null,
        updates.agent_token || null,
        updates.agent_status ? JSON.stringify(shop.agent_status) : null,
        updates.settings ? JSON.stringify(shop.settings) : null,
        updates.pricing ? JSON.stringify(shop.pricing) : null,
        updates.services ? JSON.stringify(shop.services) : null
      ]);
    } catch (err) {
      console.warn(`[Store] Failed to sync shop update for ${id} to PostgreSQL:`, err.message);
    }
  }

  async _syncShopDeleteToDb(id) {
    const db = getDb();
    if (!db || db.mode !== 'postgres') return;
    try {
      if (!db.pool && db.supabaseClient) {
        const { error } = await db.supabaseClient.from('shops').delete().eq('id', id);
        if (error) throw error;
        return;
      }
      await db.query('DELETE FROM shops WHERE id = $1', [id]);
    } catch (err) {
      console.warn(`[Store] Failed to delete shop ${id} from PostgreSQL:`, err.message);
    }
  }

  async _syncCustomerToDb(customer) {
    const db = getDb();
    if (!db || db.mode !== 'postgres') return;
    const syncPromise = (async () => {
      try {
        const passwordHash = (customer.salt && customer.hash) ? `${customer.salt}:${customer.hash}` : (customer.password_hash || null);
        await db.query(`
          INSERT INTO customers (id, name, phone, email, password_hash, preferences, created_at, updated_at)
          VALUES ($1, $2, $3, $4, $5, $6, COALESCE($7::timestamptz, NOW()), NOW())
          ON CONFLICT (id) DO UPDATE SET
            name = EXCLUDED.name,
            phone = EXCLUDED.phone,
            email = EXCLUDED.email,
            password_hash = COALESCE(EXCLUDED.password_hash, customers.password_hash),
            preferences = EXCLUDED.preferences,
            updated_at = NOW();
        `, [
          customer.id,
          customer.name || 'Customer',
          customer.phone || null,
          customer.email || null,
          passwordHash,
          JSON.stringify(customer.preferences || {}),
          customer.created_at || null
        ]);
      } catch (err) {
        console.warn(`[Store] Failed to sync customer ${customer.id} to PostgreSQL:`, err.message);
      } finally {
        this._pendingCustomerSyncs.delete(customer.id);
      }
    })();
    this._pendingCustomerSyncs.set(customer.id, syncPromise);
    return syncPromise;
  }

  async _syncCustomerUpdateToDb(id, updates) {
    const db = getDb();
    if (!db || db.mode !== 'postgres') return;
    try {
      const customer = this.getCustomer(id);
      if (!customer) return;
      const passwordHash = (updates.salt && updates.hash) ? `${updates.salt}:${updates.hash}` : (updates.password_hash || null);
      await db.query(`
        UPDATE customers SET
          name = COALESCE($2, name),
          phone = COALESCE($3, phone),
          email = COALESCE($4, email),
          password_hash = COALESCE($5, password_hash),
          preferences = COALESCE($6::jsonb, preferences),
          updated_at = NOW()
        WHERE id = $1;
      `, [
        id,
        updates.name || null,
        updates.phone || null,
        updates.email || null,
        passwordHash,
        updates.preferences ? JSON.stringify(updates.preferences) : null
      ]);
    } catch (err) {
      console.warn(`[Store] Failed to sync customer update for ${id} to PostgreSQL:`, err.message);
    }
  }

  async _syncOrderToDb(order) {
    const db = getDb();
    if (!db || db.mode !== 'postgres') return;
    try {
      if (order.shop_id && this._pendingShopSyncs.has(order.shop_id)) {
        await this._pendingShopSyncs.get(order.shop_id);
      }
      let customerId = order.customer_id || null;
      if (customerId) {
        if (this._pendingCustomerSyncs.has(customerId)) {
          await this._pendingCustomerSyncs.get(customerId);
        }
        const cRes = await db.query('SELECT id FROM customers WHERE id = $1', [customerId]);
        if (cRes.rows.length === 0) customerId = null;
      }

      await db.query(`
        INSERT INTO orders (
          id, order_number, shop_id, customer_id, customer_name, customer_phone, customer_email,
          type, status, payment, files, summary, pickup_code, notes, file_expired,
          print_config, pricing_breakdown, pricing_snapshot, pricing_version, created_at, updated_at
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7,
          $8, $9, $10, $11, $12, $13, $14, $15,
          $16, $17, $18, $19, COALESCE($20::timestamptz, NOW()), NOW()
        )
        ON CONFLICT (id) DO UPDATE SET
          status = EXCLUDED.status,
          payment = EXCLUDED.payment,
          files = EXCLUDED.files,
          summary = EXCLUDED.summary,
          pickup_code = EXCLUDED.pickup_code,
          notes = EXCLUDED.notes,
          file_expired = EXCLUDED.file_expired,
          print_config = EXCLUDED.print_config,
          pricing_breakdown = EXCLUDED.pricing_breakdown,
          pricing_snapshot = EXCLUDED.pricing_snapshot,
          pricing_version = EXCLUDED.pricing_version,
          updated_at = NOW();
      `, [
        order.id,
        order.order_number || order.id,
        order.shop_id,
        customerId,
        order.customer_name || 'Customer',
        order.customer_phone || null,
        order.customer_email || null,
        order.type || 'print',
        order.status || 'queued',
        JSON.stringify(order.payment || {}),
        JSON.stringify(order.files || []),
        JSON.stringify({
          ...(order.summary || {}),
          ...(order.tracking_token && !(order.summary && order.summary.tracking_token) ? { tracking_token: order.tracking_token } : {})
        }),
        order.pickup_code || null,
        order.notes || null,
        Boolean(order.file_expired),
        JSON.stringify(order.print_config || {}),
        JSON.stringify(order.pricing_breakdown || {}),
        JSON.stringify(order.pricing_snapshot || {}),
        Number(order.pricing_version || 1),
        order.created_at || null
      ]);
    } catch (err) {
      console.warn(`[Store] Failed to sync order ${order.id} to PostgreSQL:`, err.message);
    }
  }

  async _syncOrderUpdateToDb(id, updates) {
    const db = getDb();
    if (!db || db.mode !== 'postgres') return;
    try {
      const order = this.getOrderById(id);
      if (!order) return;
      await db.query(`
        UPDATE orders SET
          status = COALESCE($2, status),
          payment = COALESCE($3::jsonb, payment),
          files = COALESCE($4::jsonb, files),
          summary = COALESCE($5::jsonb, summary),
          pickup_code = COALESCE($6, pickup_code),
          notes = COALESCE($7, notes),
          file_expired = COALESCE($8, file_expired),
          print_config = COALESCE($9::jsonb, print_config),
          pricing_breakdown = COALESCE($10::jsonb, pricing_breakdown),
          pricing_snapshot = COALESCE($11::jsonb, pricing_snapshot),
          pricing_version = COALESCE($12, pricing_version),
          updated_at = NOW()
        WHERE id = $1;
      `, [
        id,
        updates.status || null,
        updates.payment ? JSON.stringify(order.payment) : null,
        updates.files ? JSON.stringify(order.files) : null,
        updates.summary ? JSON.stringify(order.summary) : null,
        updates.pickup_code || null,
        updates.notes || null,
        updates.file_expired !== undefined ? Boolean(updates.file_expired) : null,
        updates.print_config ? JSON.stringify(order.print_config) : null,
        updates.pricing_breakdown ? JSON.stringify(order.pricing_breakdown) : null,
        updates.pricing_snapshot ? JSON.stringify(order.pricing_snapshot) : null,
        updates.pricing_version !== undefined ? Number(updates.pricing_version) : null
      ]);
    } catch (err) {
      console.warn(`[Store] Failed to sync order update for ${id} to PostgreSQL:`, err.message);
    }
  }

  // Shop operations
  getShopBySlug(slug) {
    if (!slug || typeof slug !== 'string') return null;
    const lower = slug.toLowerCase();
    return this.shops.find(s => s.slug?.toLowerCase() === lower || s.id?.toLowerCase() === lower) || null;
  }

  getShopById(id) {
    return this.shops.find(s => s.id === id) || null;
  }

  getShopByAgentToken(token) {
    return this.shops.find(s => s.agent_token === token) || null;
  }

  getAllShops() {
    return this.shops;
  }

  updateShop(id, updates, { skipDatabaseSync = false } = {}) {
    const idx = this.shops.findIndex(s => s.id === id);
    if (idx === -1) return null;
    const finalUpdates = { ...updates };
    if (finalUpdates.pricing) {
      finalUpdates.pricing = normalizeShopPricing(finalUpdates.pricing);
    }
    this.shops[idx] = { ...this.shops[idx], ...finalUpdates };
    if (id === 'shop_smart_print' && updates.agent_token) {
      fs.writeFileSync(localAgentTokenPath, updates.agent_token, { encoding: 'utf8', mode: 0o600 });
    }
    this.persistShops();
    if (!skipDatabaseSync) this._syncShopUpdateToDb(id, finalUpdates);
    return this.shops[idx];
  }

  createShop(shopData) {
    shopData.pricing = normalizeShopPricing(shopData.pricing);
    shopData.pricing_version ||= 1;
    shopData.pricing_history ||= [{
      version: shopData.pricing_version,
      pricing: structuredClone(shopData.pricing),
      created_at: new Date().toISOString()
    }];
    shopData.services ||= [];
    shopData.agent_status ||= { connected: false, detected_printers: [] };
    shopData.settings ||= {};
    shopData.settings.accept_orders ??= true;
    shopData.settings.timezone ||= 'Asia/Kolkata';
    if (!Array.isArray(shopData.products)) {
      shopData.products = shopData.settings?.products_initialized === true ? [] : createDefaultProductsForShop(shopData.id);
    }
    shopData.trial_days_left ??= 3;
    this.shops.push(shopData);
    this.persistShops();
    this._syncShopToDb(shopData);
    return shopData;
  }

  async createShopAndSync(shopData) {
    this.createShop(shopData);
    if (this._pendingShopSyncs.has(shopData.id)) {
      await this._pendingShopSyncs.get(shopData.id);
    }
    const db = getDb();
    if (db?.mode === 'postgres') {
      let persisted;
      try {
        if (db.pool) {
          persisted = await db.query('SELECT id FROM shops WHERE id = $1 LIMIT 1', [shopData.id]);
          persisted = persisted.rows[0] || null;
        } else if (db.supabaseClient) {
          const result = await db.supabaseClient.from('shops').select('id').eq('id', shopData.id).maybeSingle();
          if (result.error) throw result.error;
          persisted = result.data;
        } else {
          throw new Error('No PostgreSQL pool or privileged Supabase client is configured.');
        }
      } catch (error) {
        this.shops = this.shops.filter(shop => shop.id !== shopData.id);
        this.persistShops();
        throw new Error(`Shop registration could not be verified in the database: ${error.message}`);
      }
      if (!persisted) {
        this.shops = this.shops.filter(shop => shop.id !== shopData.id);
        this.persistShops();
        throw new Error('Shop registration could not be saved to the database. Please retry after checking the database connection.');
      }
    }
    return shopData;
  }

  deleteShop(id) {
    const idx = this.shops.findIndex(s => s.id === id);
    if (idx === -1) return false;
    this.shops.splice(idx, 1);
    this.persistShops();
    this._syncShopDeleteToDb(id);
    return true;
  }

  // Customer Operations
  getCustomer(phoneOrEmailOrId) {
    if (!phoneOrEmailOrId) return null;
    const raw = String(phoneOrEmailOrId).trim();
    // 1. Direct ID match first
    const byId = this.customers.find(c => c.id === raw);
    if (byId) return byId;

    // 2. Email match (prefer accounts with credentials)
    const lower = raw.toLowerCase();
    const byEmailCred = this.customers.find(c => c.email && c.email.toLowerCase() === lower && c.salt && c.hash);
    if (byEmailCred) return byEmailCred;
    const byEmail = this.customers.find(c => c.email && c.email.toLowerCase() === lower);
    if (byEmail) return byEmail;

    // 3. Exact 10-digit phone match (prefer accounts with credentials)
    const digits = raw.replace(/[^0-9]/g, '');
    if (digits.length >= 10) {
      const target10 = digits.slice(-10);
      const matchesPhone = (c) => {
        const cDigits = (c.phone || '').replace(/[^0-9]/g, '');
        return cDigits && cDigits.endsWith(target10);
      };
      return this.customers.find(c => matchesPhone(c) && c.salt && c.hash)
        || this.customers.find(matchesPhone)
        || null;
    }
    return null;
  }

  createCustomer(data) {
    this.customers.push(data);
    this.persistCustomers();
    this._syncCustomerToDb(data);
    return data;
  }

  updateCustomer(id, updates) {
    const idx = this.customers.findIndex(c => c.id === id);
    if (idx === -1) return null;
    this.customers[idx] = { ...this.customers[idx], ...updates, updated_at: new Date().toISOString() };
    this.persistCustomers();
    this._syncCustomerUpdateToDb(id, updates);
    return this.customers[idx];
  }

  persistCustomers() {
    if (!isLocalJsonPersistenceEnabled()) return;
    safeWriteJsonSync(persistedCustomersPath, this.customers);
  }

  getOrdersByCustomerId(customerId) {
    if (!customerId) return [];
    return this.orders.filter(o => o.customer_id && o.customer_id === customerId)
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  }

  getOrdersByCustomer(query) {
    if (!query) return [];
    const clean = String(query).trim().toLowerCase();
    const cleanDigits = clean.replace(/[^0-9]/g, '');
    return this.orders.filter(o => {
      if (o.customer_id && o.customer_id === query) return true;
      const oPhone = String(o.customer_phone || '').replace(/[^0-9]/g, '');
      const oEmail = String(o.customer_email || '').toLowerCase();
      return (cleanDigits && oPhone && oPhone.endsWith(cleanDigits.slice(-10))) || (oEmail && oEmail === clean);
    }).sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  }

  // Notification Operations
  createNotification(notifData) {
    const notif = {
      id: notifData.id || `notif_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      customer_id: notifData.customer_id || '',
      customer_phone: notifData.customer_phone || '',
      order_id: notifData.order_id || '',
      title: notifData.title || 'Notification',
      message: notifData.message || '',
      type: notifData.type || 'info',
      read: false,
      created_at: notifData.created_at || new Date().toISOString()
    };
    this.notifications.unshift(notif);
    this.persistNotifications();
    return notif;
  }

  getNotificationsByCustomerId(customerId) {
    if (!customerId) return [];
    return this.notifications.filter(n => n.customer_id && n.customer_id === customerId)
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  }

  getNotificationsByCustomer(customerId, phone) {
    if (customerId) return this.getNotificationsByCustomerId(customerId);
    const cleanPhone = phone ? String(phone).replace(/[^0-9]/g, '') : '';
    return this.notifications.filter(n => {
      if (cleanPhone && n.customer_phone) {
        const nPhone = String(n.customer_phone).replace(/[^0-9]/g, '');
        if (nPhone.endsWith(cleanPhone.slice(-10))) return true;
      }
      return false;
    }).sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  }

  markNotificationRead(id, customerId, phone) {
    if (!id) return null;
    const notif = this.notifications.find(n => {
      if (n.id !== id) return false;
      if (customerId) return n.customer_id === customerId;
      if (phone) {
        const cleanPhone = String(phone).replace(/[^0-9]/g, '');
        return cleanPhone && String(n.customer_phone || '').replace(/[^0-9]/g, '').endsWith(cleanPhone.slice(-10));
      }
      return false;
    });
    if (notif) {
      notif.read = true;
      this.persistNotifications();
      return notif;
    }
    return null;
  }

  markAllNotificationsRead(customerId, phone) {
    let updated = false;
    for (const n of this.notifications) {
      let matches = false;
      if (customerId) {
        matches = n.customer_id === customerId;
      } else if (phone) {
        const cleanPhone = String(phone).replace(/[^0-9]/g, '');
        matches = cleanPhone && String(n.customer_phone || '').replace(/[^0-9]/g, '').endsWith(cleanPhone.slice(-10));
      }
      if (matches && !n.read) {
        n.read = true;
        updated = true;
      }
    }
    if (updated) this.persistNotifications();
    return true;
  }

  persistNotifications() {
    if (!isLocalJsonPersistenceEnabled()) return;
    safeWriteJsonSync(persistedNotificationsPath, this.notifications);
  }

  // Support Operations
  createSupportRequest(data) {
    const req = {
      id: `TKT-${Date.now().toString(36).toUpperCase()}-${Math.floor(1000 + Math.random() * 9000)}`,
      customer_id: data.customer_id || '',
      customer_name: data.customer_name || 'Customer',
      customer_phone: data.customer_phone || '',
      customer_email: data.customer_email || '',
      order_id: data.order_id || null,
      subject: data.subject || 'General Inquiry',
      message: data.message || '',
      status: 'open',
      created_at: new Date().toISOString()
    };
    this.supportRequests.unshift(req);
    this.persistSupport();
    return req;
  }

  getSupportRequestsByCustomerId(customerId) {
    if (!customerId) return [];
    return this.supportRequests.filter(s => s.customer_id && s.customer_id === customerId)
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  }

  getSupportRequestsByCustomer(customerId, phone) {
    if (customerId) return this.getSupportRequestsByCustomerId(customerId);
    const cleanPhone = phone ? String(phone).replace(/[^0-9]/g, '') : '';
    return this.supportRequests.filter(s => {
      if (cleanPhone && s.customer_phone) {
        return String(s.customer_phone).replace(/[^0-9]/g, '').endsWith(cleanPhone.slice(-10));
      }
      return false;
    }).sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  }

  persistSupport() {
    if (!isLocalJsonPersistenceEnabled()) return;
    safeWriteJsonSync(persistedSupportPath, this.supportRequests);
  }

  async getShopProductsFromDb(shopId, shopObj = null, options = {}) {
    const shop = shopObj || this.getShopById(shopId);
    const db = options.db || getDb();
    if (!db || !['postgres', 'supabase'].includes(db.mode) || !shopId) {
      return this.ensureShopProducts(shop);
    }

    try {
      let rows = [];
      if (db.pool) {
        const res = await db.query('SELECT * FROM products WHERE shop_id = $1 ORDER BY created_at ASC', [shopId]);
        rows = res.rows || [];
      } else if (db.supabaseClient) {
        const { data, error } = await db.supabaseClient
          .from('products')
          .select('*')
          .eq('shop_id', shopId)
          .order('created_at', { ascending: true });
        if (error) throw new Error(error.message);
        rows = data || [];
      }

      if (rows.length > 0) {
        const mapped = rows.map((row) => mapDbProductRow(row));
        if (shop) shop.products = mapped;
        return mapped;
      }
      if (shop?.settings?.products_initialized === true) {
        if (shop) shop.products = [];
        return [];
      }
      return this.ensureShopProducts(shop);
    } catch (err) {
      console.warn(`[Store] Could not fetch products for ${shopId} from database:`, err.message);
      return this.ensureShopProducts(shop);
    }
  }

  async syncProductsToDb(shopId, products = [], options = {}) {
    const { throwOnError = false, markInitialized = true } = options;
    const db = options.db || getDb();
    if (!db || !['postgres', 'supabase'].includes(db.mode) || !shopId) return { ok: true, mode: 'local' };

    const priorSync = this._pendingProductSyncs.get(shopId) || Promise.resolve();
    const runSync = priorSync.catch(() => {}).then(async () => {
      if (this._pendingShopSyncs.has(shopId)) {
        await this._pendingShopSyncs.get(shopId);
      }

      const shop = this.getShopById(shopId);
      const list = Array.isArray(products) ? products : [];
      const usedIds = new Set();
      const normalizeImgs = (p) => {
        const imgs = Array.isArray(p.images)
          ? p.images.filter(u => typeof u === 'string' && u.trim())
          : (p.image ? [p.image] : []);
        const primaryImage = p.image || imgs[0] || '';
        const normalizedImgs = imgs.length > 0 ? imgs : (primaryImage ? [primaryImage] : []);
        return { primaryImage, normalizedImgs };
      };

      const mintUniqueId = (baseId) => {
        let candidate = baseId && /^prod_[0-9]+$/i.test(String(baseId))
          ? createShopDefaultProductId(shopId, baseId)
          : `prod_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
        while (usedIds.has(candidate)) {
          candidate = `prod_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
        }
        return candidate;
      };

      if (db.pool) {
        const client = await db.pool.connect();
        try {
          await client.query('BEGIN');
          const candidateIds = list.map(p => String(p.id || '').trim()).filter(Boolean);
          const foreignIds = new Set();
          if (candidateIds.length > 0) {
            const conflictRes = await client.query(
              'SELECT id FROM products WHERE id = ANY($1::text[]) AND shop_id <> $2',
              [candidateIds, shopId]
            );
            for (const row of conflictRes.rows) {
              foreignIds.add(row.id);
            }
          }

          for (const p of list) {
            let finalId = String(p.id || '').trim();
            if (!finalId || foreignIds.has(finalId) || usedIds.has(finalId)) {
              finalId = mintUniqueId(finalId);
              p.id = finalId;
            }
            p.shop_id = shopId;
            usedIds.add(finalId);
          }

          const finalIds = Array.from(usedIds);
          if (finalIds.length > 0) {
            await client.query(
              'DELETE FROM products WHERE shop_id = $1 AND NOT (id = ANY($2::text[]))',
              [shopId, finalIds]
            );
          } else {
            await client.query('DELETE FROM products WHERE shop_id = $1', [shopId]);
          }

          for (const p of list) {
            const { primaryImage, normalizedImgs } = normalizeImgs(p);
            await client.query(`
              INSERT INTO products (id, shop_id, name, description, category, price, original_price, stock, sku, is_available, status, image_url, images, created_at, updated_at)
              VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, COALESCE($14::timestamptz, NOW()), NOW())
              ON CONFLICT (id) DO UPDATE SET
                name = EXCLUDED.name, description = EXCLUDED.description, category = EXCLUDED.category,
                price = EXCLUDED.price, original_price = EXCLUDED.original_price, stock = EXCLUDED.stock, sku = EXCLUDED.sku,
                is_available = EXCLUDED.is_available, status = EXCLUDED.status, image_url = EXCLUDED.image_url,
                images = EXCLUDED.images, updated_at = NOW()
              WHERE public.products.shop_id = EXCLUDED.shop_id;
            `, [
              p.id,
              shopId,
              p.name || 'Product',
              p.description || '',
              p.category || 'Stationery',
              Number(p.price || 0),
              p.original_price !== null && p.original_price !== undefined ? Number(p.original_price) : null,
              Number(p.stock || 0),
              p.sku || null,
              p.available !== false,
              p.status || (p.enabled === false ? 'disabled' : 'active'),
              primaryImage,
              JSON.stringify(normalizedImgs),
              p.created_at || null
            ]);
          }

          if (markInitialized) {
            await client.query(
              `UPDATE shops SET settings = jsonb_set(COALESCE(settings, '{}'::jsonb), '{products_initialized}', 'true'::jsonb, true), updated_at = NOW() WHERE id = $1`,
              [shopId]
            );
            if (shop) {
              shop.settings = { ...(shop.settings || {}), products_initialized: true };
            }
          }

          await client.query('COMMIT');
          return { ok: true, mode: 'postgres', count: list.length };
        } catch (err) {
          await client.query('ROLLBACK').catch(() => {});
          console.warn(`[Store] Failed to sync products for ${shopId} to PostgreSQL:`, err.message);
          if (throwOnError) throw err;
          return { ok: false, error: err.message };
        } finally {
          client.release();
        }
      }

      if (db.supabaseClient) {
        try {
          const candidateIds = list.map(p => String(p.id || '').trim()).filter(Boolean);
          const foreignIds = new Set();
          if (candidateIds.length > 0) {
            const { data: conflicts, error: conflictErr } = await db.supabaseClient
              .from('products')
              .select('id')
              .in('id', candidateIds)
              .neq('shop_id', shopId);
            if (conflictErr) throw new Error(conflictErr.message);
            for (const row of conflicts || []) foreignIds.add(row.id);
          }

          for (const p of list) {
            let finalId = String(p.id || '').trim();
            if (!finalId || foreignIds.has(finalId) || usedIds.has(finalId)) {
              finalId = mintUniqueId(finalId);
              p.id = finalId;
            }
            p.shop_id = shopId;
            usedIds.add(finalId);
          }

          const { data: existingRows, error: existingErr } = await db.supabaseClient
            .from('products')
            .select('id')
            .eq('shop_id', shopId);
          if (existingErr) throw new Error(existingErr.message);

          const toDelete = (existingRows || []).map(r => r.id).filter(id => !usedIds.has(id));
          if (toDelete.length > 0) {
            const { error: delErr } = await db.supabaseClient
              .from('products')
              .delete()
              .eq('shop_id', shopId)
              .in('id', toDelete);
            if (delErr) throw new Error(delErr.message);
          }

          if (list.length > 0) {
            const nowIso = new Date().toISOString();
            const upsertPayload = list.map((p) => {
              const { primaryImage, normalizedImgs } = normalizeImgs(p);
              return {
                id: p.id,
                shop_id: shopId,
                name: p.name || 'Product',
                description: p.description || '',
                category: p.category || 'Stationery',
                price: Number(p.price || 0),
                original_price: p.original_price !== null && p.original_price !== undefined ? Number(p.original_price) : null,
                stock: Number(p.stock || 0),
                sku: p.sku || null,
                is_available: p.available !== false,
                status: p.status || (p.enabled === false ? 'disabled' : 'active'),
                image_url: primaryImage,
                images: normalizedImgs,
                created_at: p.created_at || nowIso,
                updated_at: nowIso
              };
            });
            const { error: upsertErr } = await db.supabaseClient
              .from('products')
              .upsert(upsertPayload, { onConflict: 'id' });
            if (upsertErr) throw new Error(upsertErr.message);
          }

          if (markInitialized && shop) {
            shop.settings = { ...(shop.settings || {}), products_initialized: true };
            await this._syncShopUpdateToDb(shopId, { settings: shop.settings });
          }

          return { ok: true, mode: 'supabase_rest', count: list.length };
        } catch (err) {
          console.warn(`[Store] Failed to sync products for ${shopId} via Supabase REST:`, err.message);
          if (throwOnError) throw err;
          return { ok: false, error: err.message };
        }
      }

      if (throwOnError) {
        throw new Error('No PostgreSQL pool or Supabase client is configured for product persistence.');
      }
      return { ok: false, error: 'No PostgreSQL pool or Supabase client configured.' };
    });

    const lockPromise = runSync.catch(() => {});
    this._pendingProductSyncs.set(shopId, lockPromise);
    try {
      return await runSync;
    } finally {
      if (this._pendingProductSyncs.get(shopId) === lockPromise) {
        this._pendingProductSyncs.delete(shopId);
      }
    }
  }

  persistShops() {
    if (!isLocalJsonPersistenceEnabled()) return;
    safeWriteJsonSync(persistedShopsPath, this.shops);
  }

  // Order operations
  getOrdersByShopId(shopId) {
    return this.orders
      .filter(o => o.shop_id === shopId)
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  }

  getOrderById(id) {
    return this.orders.find(o => o.id === id) || null;
  }

  createOrder(orderData, options = {}) {
    this.orders.unshift(orderData);
    this.persistOrders();
    if (!options?.skipDatabaseSync) {
      this._syncOrderToDb(orderData);
    }
    return orderData;
  }

  updateOrder(id, updates, options = {}) {
    const idx = this.orders.findIndex(o => o.id === id);
    if (idx === -1) return null;
    this.orders[idx] = { ...this.orders[idx], ...updates };
    this.persistOrders();
    if (!options?.skipDatabaseSync) {
      this._syncOrderUpdateToDb(id, updates);
    }
    return this.orders[idx];
  }

  persistOrders() {
    if (!isLocalJsonPersistenceEnabled()) return;
    safeWriteJsonSync(persistedOrdersPath, this.orders);
  }

  // Pricing Calculation Engine
  calculatePrice(shop, { pageCount, copies = 1, colorMode = "bw", sides = "single", paperSize = "A4", finishing = [] }) {
    const pricing = shop.pricing;
    let baseRate = 0;

    if (colorMode === "color") {
      baseRate = sides === "double" ? (pricing.color_double / 2) : pricing.color_single;
    } else {
      baseRate = sides === "double" ? (pricing.bw_double / 2) : pricing.bw_single;
    }

    const paperSurcharge = (pricing.paper_sizes && pricing.paper_sizes[paperSize]) || 0;
    const effectivePerPageRate = baseRate + paperSurcharge;

    const totalImpressions = pageCount * copies;
    let grossPrintCost = effectivePerPageRate * totalImpressions;

    // Apply Volume Slabs / Bulk discounts
    let discountPercent = 0;
    if (pricing.volume_discounts && pricing.volume_discounts.length > 0) {
      for (const slab of pricing.volume_discounts) {
        if (totalImpressions >= slab.min_pages && totalImpressions <= slab.max_pages) {
          discountPercent = slab.discount_percent;
          break;
        }
      }
    }

    const discountAmount = (grossPrintCost * discountPercent) / 100;
    const netPrintCost = grossPrintCost - discountAmount;

    // Add finishing items
    let finishingCost = 0;
    const finishingItems = [];
    if (finishing && Array.isArray(finishing)) {
      finishing.forEach(key => {
        const item = pricing.finishing && pricing.finishing[key];
        if (item && item.enabled) {
          finishingCost += item.price * copies;
          finishingItems.push({ key, name: item.name, price: item.price });
        }
      });
    }

    const finalTotal = Math.round((netPrintCost + finishingCost) * 100) / 100;

    return {
      pageCount,
      copies,
      totalImpressions,
      colorMode,
      sides,
      paperSize,
      effectivePerPageRate,
      grossPrintCost,
      discountPercent,
      discountAmount,
      finishingItems,
      finishingCost,
      finalTotal
    };
  }
}

export const store = new DataStore();
