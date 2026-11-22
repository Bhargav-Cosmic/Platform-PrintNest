import { randomBytes } from 'crypto';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { normalizeShopPricing, getDefaultShopPricing } from '../services/printOptions.js';
dotenv.config();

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
  { id: "prod_5", name: "SanDisk 32GB Ultra USB 3.0 Flash Drive", category: "Accessories", price: 380, stock: 12, sku: "USB-SD-32G", enabled: true }
];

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
  return {
    ...order,
    files: (order.files || []).map(({ original_name, page_count, size_kb }) => ({ original_name, page_count, size_kb }))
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
      shop.products ||= structuredClone(defaultStationeryProducts);
      shop.trial_days_left ??= 3;
    }
    const savedOrders = readPersistedOrders();
    this.orders = [...savedOrders, ...initialOrders.filter(seed => !savedOrders.some(saved => saved.id === seed.id))];
    this.customers = readPersistedCustomers();
    this.notifications = readPersistedNotifications();
    this.supportRequests = readPersistedSupport();
    this.subscriptions = [
      { id: "sub_1", name: "Starter", price: 99, period: "monthly", max_printers: 1, max_orders: 300, commission: "0.1%" },
      { id: "sub_2", name: "Growth", price: 249, period: "monthly", max_printers: 2, max_orders: 1500, commission: "0.1%", popular: true },
      { id: "sub_3", name: "Professional", price: 499, period: "monthly", max_printers: 5, max_orders: 5000, commission: "0.0%" },
      { id: "sub_4", name: "Business", price: 999, period: "monthly", max_printers: 999, max_orders: 999999, commission: "0.0%" }
    ];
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

  updateShop(id, updates) {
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
    shopData.products ||= structuredClone(defaultStationeryProducts);
    shopData.trial_days_left ??= 3;
    this.shops.push(shopData);
    this.persistShops();
    return shopData;
  }

  deleteShop(id) {
    const idx = this.shops.findIndex(s => s.id === id);
    if (idx === -1) return false;
    this.shops.splice(idx, 1);
    this.persistShops();
    return true;
  }

  // Customer Operations
  getCustomer(phoneOrEmailOrId) {
    if (!phoneOrEmailOrId) return null;
    const raw = String(phoneOrEmailOrId).trim();
    // 1. Direct ID match first
    const byId = this.customers.find(c => c.id === raw);
    if (byId) return byId;

    // 2. Email match
    const lower = raw.toLowerCase();
    const byEmail = this.customers.find(c => c.email && c.email.toLowerCase() === lower);
    if (byEmail) return byEmail;

    // 3. Exact 10-digit phone match
    const digits = raw.replace(/[^0-9]/g, '');
    if (digits.length >= 10) {
      return this.customers.find(c => {
        const cDigits = (c.phone || '').replace(/[^0-9]/g, '');
        return cDigits && cDigits.endsWith(digits.slice(-10));
      }) || null;
    }
    return null;
  }

  createCustomer(data) {
    this.customers.push(data);
    this.persistCustomers();
    return data;
  }

  updateCustomer(id, updates) {
    const idx = this.customers.findIndex(c => c.id === id);
    if (idx === -1) return null;
    this.customers[idx] = { ...this.customers[idx], ...updates, updated_at: new Date().toISOString() };
    this.persistCustomers();
    return this.customers[idx];
  }

  persistCustomers() {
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
    safeWriteJsonSync(persistedSupportPath, this.supportRequests);
  }

  persistShops() {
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

  createOrder(orderData) {
    this.orders.unshift(orderData);
    this.persistOrders();
    return orderData;
  }

  updateOrder(id, updates) {
    const idx = this.orders.findIndex(o => o.id === id);
    if (idx === -1) return null;
    this.orders[idx] = { ...this.orders[idx], ...updates };
    this.persistOrders();
    return this.orders[idx];
  }

  persistOrders() {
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
