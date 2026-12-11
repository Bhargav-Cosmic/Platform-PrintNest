import express from 'express';
import { createHmac, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'crypto';
import { promisify } from 'util';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { v4 as uuidv4 } from 'uuid';
import { store } from '../data/store.js';
import { dbClient } from '../database/dbClient.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { shopMembershipMatches } from '../services/orderAccess.js';
import { validateEmail, validateStrongPassword, computePasswordFingerprint, normalizeEmail } from '../services/validation.js';

const router = express.Router();
const scrypt = promisify(scryptCallback);
const accountsFile = path.join(path.dirname(fileURLToPath(import.meta.url)), '../data/accounts.json');
let savedAccounts = [];
try { savedAccounts = JSON.parse(fs.readFileSync(accountsFile, 'utf8')); } catch { savedAccounts = []; }
const accounts = new Map(savedAccounts.map(account => [account.email, account]));

async function ensureSeededShopAdmins() {
  const defaultSeeds = [
    {
      id: 'usr_smart_01',
      name: 'Nani',
      email: 'admin@smartprint.com',
      shop_id: 'shop_smart_print',
      role: 'shop_owner'
    },
    {
      id: 'usr_smart_02',
      name: 'Nani',
      email: 'smartprint@printnest.local',
      shop_id: 'shop_smart_print',
      role: 'shop_owner'
    }
  ];

  // Deterministic scrypt hash for Password@123 using fixed seed salt when not already present
  const defaultSalt = 'c2c9e74031fc932c24289038091a58bd';
  const defaultHash = '916712afeb1f982cf2a0878b4499f33c481519f8961e80b8f068b68e9d006a012b06e906ae5b780f89569ad736b0789326e96004789455250ba07ad2b56feeb3';
  const defaultFingerprint = computePasswordFingerprint('Password@123');

  let updatedLocal = false;
  for (const seed of defaultSeeds) {
    if (!accounts.has(seed.email)) {
      accounts.set(seed.email, {
        ...seed,
        shop_memberships: [{ shop_id: seed.shop_id, role: seed.role, status: 'active', created_at: '2026-11-21T06:47:07.136Z' }],
        salt: defaultSalt,
        hash: defaultHash,
        password_fingerprint: defaultFingerprint
      });
      updatedLocal = true;
    }
  }
  if (updatedLocal) {
    try { saveAccounts(); } catch (_) {}
  }

  if (process.env.DATABASE_MODE === 'postgres' || process.env.DATABASE_MODE === 'supabase') {
    try {
      await dbClient.query(`
        INSERT INTO shop_admins (id, shop_id, username, password_hash, role, permissions, created_at, updated_at)
        VALUES ($1, $2, $3, $4, $5, $6, NOW(), NOW())
        ON CONFLICT (shop_id, username) DO NOTHING;
      `, ['usr_smart_01', 'shop_smart_print', 'admin@smartprint.com', `${defaultSalt}:${defaultHash}`, 'shop_owner', JSON.stringify(['all'])]);
      await dbClient.query(`
        INSERT INTO shop_admins (id, shop_id, username, password_hash, role, permissions, created_at, updated_at)
        VALUES ($1, $2, $3, $4, $5, $6, NOW(), NOW())
        ON CONFLICT (shop_id, username) DO NOTHING;
      `, ['usr_smart_02', 'shop_smart_print', 'smartprint@printnest.local', `${defaultSalt}:${defaultHash}`, 'shop_owner', JSON.stringify(['all'])]);
    } catch (err) {
      console.warn('[Auth] Default shop_admin seed skipped:', err.message);
    }
  }
}
void ensureSeededShopAdmins();
const sessions = new Map();
const ACCESS_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days persistent admin session

function getSessionSigningSecret() {
  return process.env.SESSION_SECRET
    || process.env.PAYMENT_ENCRYPTION_KEY
    || process.env.SUPER_ADMIN_TOKEN
    || 'printnest-persistent-session-secret-v1';
}

function signSessionPayload(payloadObj) {
  const encoded = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
  const sig = createHmac('sha256', getSessionSigningSecret()).update(encoded).digest('base64url');
  return `pnsess.${encoded}.${sig}`;
}

function verifySignedSessionToken(token) {
  if (!token || typeof token !== 'string' || !token.startsWith('pnsess.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, encoded, sig] = parts;
  const expectedSig = createHmac('sha256', getSessionSigningSecret()).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!payload?.exp || payload.exp <= Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

function membershipsFor(account) {
  if (Array.isArray(account.shop_memberships)) return account.shop_memberships;
  return account.shop_id ? [{ shop_id: account.shop_id, role: account.role || 'shop_owner', status: 'active' }] : [];
}

function findSessionAccount(token) {
  if (!token) return null;
  const session = sessions.get(token);
  if (session) {
    if (session.expiresAt <= Date.now()) {
      sessions.delete(token);
      return null;
    }
    const existing = [...accounts.values()].find(item => item.id === session.accountId);
    if (existing) return existing;
  }

  // Stateless HMAC fallback so Render restarts/redeploys never log out active shop admins
  const verified = verifySignedSessionToken(token);
  if (!verified) return null;
  const byId = [...accounts.values()].find(item => item.id === verified.accountId || item.email === verified.email);
  if (byId) {
    sessions.set(token, { accountId: byId.id, expiresAt: verified.exp });
    return byId;
  }
  const hydrated = {
    id: verified.accountId,
    name: verified.name || verified.email || 'Shop Owner',
    email: verified.email || '',
    shop_id: verified.shop_id,
    role: verified.role || 'shop_owner',
    shop_memberships: Array.isArray(verified.memberships) && verified.memberships.length > 0
      ? verified.memberships
      : (verified.shop_id ? [{ shop_id: verified.shop_id, role: verified.role || 'shop_owner', status: 'active' }] : [])
  };
  sessions.set(token, { accountId: hydrated.id, expiresAt: verified.exp });
  return hydrated;
}

export function isAuthorizedShopSession(token, shopId) {
  const account = findSessionAccount(token);
  return Boolean(account && membershipsFor(account).some(item => item.shop_id === shopId && item.status !== 'revoked'));
}

export function isLocalDemoRequest(req) {
  if (process.env.NODE_ENV === 'production') return false;
  const address = String(req.ip || req.socket?.remoteAddress || '').replace(/^::ffff:/, '');
  return address === '::1' || address === '127.0.0.1' || address.startsWith('127.');
}

function saveAccounts() {
  const temporaryPath = `${accountsFile}.tmp`;
  fs.writeFileSync(temporaryPath, JSON.stringify([...accounts.values()], null, 2), 'utf8');
  fs.renameSync(temporaryPath, accountsFile);
}

export async function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  const key = await scrypt(password, salt, 64);
  return { salt, hash: key.toString('hex'), password_fingerprint: computePasswordFingerprint(password) };
}

export async function isEmailUsedAnywhere(rawEmail, excludeAccountId = null) {
  const email = normalizeEmail(rawEmail);
  if (!email) return false;

  for (const acc of accounts.values()) {
    if (acc.id !== excludeAccountId && normalizeEmail(acc.email) === email) return true;
  }
  if (store.shops.some(s => s.id !== excludeAccountId && normalizeEmail(s.email) === email)) return true;
  if (store.customers.some(c => c.id !== excludeAccountId && normalizeEmail(c.email) === email)) return true;

  if (process.env.DATABASE_MODE === 'postgres' || process.env.DATABASE_MODE === 'supabase') {
    try {
      const adminRes = await dbClient.query('SELECT id FROM shop_admins WHERE LOWER(username) = $1 LIMIT 1', [email]);
      if (adminRes.rows.some(r => r.id !== excludeAccountId)) return true;
      const custRes = await dbClient.query('SELECT id FROM customers WHERE LOWER(email) = $1 LIMIT 1', [email]);
      if (custRes.rows.some(r => r.id !== excludeAccountId)) return true;
    } catch (_) {}
  }
  return false;
}

export async function isPasswordUsedAnywhere(password, excludeAccountId = null) {
  const fp = computePasswordFingerprint(password);

  const checkCollection = async (items, isCustomer = false) => {
    for (const item of items) {
      if (!item || (excludeAccountId && item.id === excludeAccountId)) continue;
      if (item.password_fingerprint && item.password_fingerprint === fp) return true;
      if (!item.password_fingerprint && item.salt && item.hash) {
        try {
          const supplied = await scrypt(password, item.salt, 64);
          const expected = Buffer.from(item.hash, 'hex');
          if (expected.length === supplied.length && timingSafeEqual(expected, supplied)) {
            item.password_fingerprint = fp;
            if (isCustomer) store.persistCustomers();
            else saveAccounts();
            return true;
          }
        } catch (_) {}
      }
    }
    return false;
  };

  if (await checkCollection(accounts.values(), false)) return true;
  if (await checkCollection(store.customers, true)) return true;
  return false;
}

function createSession(account) {
  const memberships = membershipsFor(account);
  const shop = store.getShopById(memberships[0]?.shop_id);
  const expiresAt = Date.now() + ACCESS_TTL_MS;
  const sessionToken = signSessionPayload({
    accountId: account.id,
    name: account.name,
    email: account.email,
    shop_id: memberships[0]?.shop_id || account.shop_id || null,
    role: account.role || 'shop_owner',
    memberships,
    exp: expiresAt
  });
  sessions.set(sessionToken, { accountId: account.id, expiresAt });
  return {
    session_token: sessionToken,
    expires_in: Math.floor(ACCESS_TTL_MS / 1000),
    user: { id: account.id, name: account.name, email: account.email, role: account.role || 'shop_owner' },
    shop: shop ? { id: shop.id, name: shop.name, slug: shop.slug, role: memberships[0]?.role || 'shop_owner' } : null,
    memberships
  };
}

export function verifyShopSession(req, res, next, requestedShopId) {
  if (req.shopMembership && req.shopAccount) return next();
  const authorization = (typeof req.get === 'function' ? req.get('authorization') : (req.headers?.authorization || req.headers?.Authorization)) || '';
  const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
  const account = findSessionAccount(token);

  // Keep the seeded shop available for a local demo without exposing a remote admin bypass.
  if (!account && (!requestedShopId || requestedShopId === 'shop_smart_print') && isLocalDemoRequest(req)) return next();
  if (!account) return res.status(401).json({ success: false, message: 'Please log in to manage this shop.' });

  const memberships = membershipsFor(account);
  const targetShopId = requestedShopId || memberships[0]?.shop_id;
  const membership = memberships.find(item => shopMembershipMatches(item, targetShopId));
  if (!membership) return res.status(403).json({ success: false, message: 'This session cannot access the selected shop.' });

  req.shopAccount = account;
  req.shopMembership = membership;
  return next();
}

router.post('/register', rateLimit({ windowMs: 15 * 60 * 1000, max: 8, keyPrefix: 'auth-register' }), async (req, res) => {
  const shopName = String(req.body.shop_name || '').trim();
  const ownerName = String(req.body.owner_name || '').trim();
  const rawEmail = String(req.body.email || '');
  const phone = String(req.body.phone || '').trim();
  const password = String(req.body.password || '');

  if (shopName.length < 2 || ownerName.length < 2) {
    return res.status(400).json({ success: false, message: 'Shop name and owner full name must each be at least 2 characters.' });
  }

  const emailCheck = validateEmail(rawEmail);
  if (!emailCheck.valid) {
    return res.status(400).json({ success: false, message: emailCheck.message });
  }
  const email = emailCheck.email;

  if (await isEmailUsedAnywhere(email)) {
    return res.status(409).json({ success: false, message: 'This email address is already registered. Please sign in or use a unique email address.' });
  }

  const pwdCheck = validateStrongPassword(password, { email, phone, shopName });
  if (!pwdCheck.valid) {
    return res.status(400).json({ success: false, message: pwdCheck.message });
  }

  if (await isPasswordUsedAnywhere(password)) {
    return res.status(409).json({ success: false, message: 'This password is already used by an existing account. Choose a completely unique strong password.' });
  }

  const id = `shop_${uuidv4().replaceAll('-', '').slice(0, 12)}`;
  const baseShop = store.getShopById('shop_smart_print') || store.getAllShops()[0] || {};
  const slugBase = shopName.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 35) || 'print-shop';
  let slug = slugBase;
  while (store.getShopBySlug(slug)) slug = `${slugBase}-${randomBytes(2).toString('hex')}`;
  const trialStartedAt = new Date();
  const shop = structuredClone(baseShop);
  Object.assign(shop, {
    id, name: shopName, slug, owner_name: ownerName, email, phone,
    address: 'Add your shop address in settings', city: '', state: '', pincode: '',
    subscription_plan: 'Starter', subscription_status: 'trial', trial_days_left: 3,
    trial_started_at: trialStartedAt.toISOString(),
    trial_ends_at: new Date(trialStartedAt.getTime() + 72 * 60 * 60 * 1000).toISOString(),
    created_at: trialStartedAt.toISOString(),
    agent_token: `pn_agent_${randomBytes(16).toString('hex')}`,
    status: 'active',
    agent_status: { ...(shop.agent_status || {}), connected: false, detected_printers: [], selected_printers: [] },
    settings: { ...(shop.settings || {}), upi_id: '' }
  });
  const credentials = await hashPassword(password);
  const account = { id: `usr_${uuidv4().slice(0, 8)}`, name: ownerName, email, shop_id: id, role: 'shop_owner', shop_memberships: [{ shop_id: id, role: 'shop_owner', status: 'active', created_at: new Date().toISOString() }], ...credentials };
  await store.createShopAndSync(shop);
  accounts.set(email, account);
  saveAccounts();

  if (process.env.DATABASE_MODE === 'postgres' || process.env.DATABASE_MODE === 'supabase') {
    try {
      await dbClient.query(`
        INSERT INTO shop_admins (id, shop_id, username, password_hash, role, permissions, created_at, updated_at)
        VALUES ($1, $2, $3, $4, $5, $6, NOW(), NOW())
        ON CONFLICT (shop_id, username) DO UPDATE SET password_hash = EXCLUDED.password_hash;
      `, [account.id, shop.id, account.email, `${credentials.salt}:${credentials.hash}`, 'shop_owner', JSON.stringify(['all'])]);
    } catch (dbErr) {
      console.warn('[Auth] Could not sync shop admin to PostgreSQL:', dbErr.message);
    }
  }

  return res.status(201).json({ success: true, data: createSession(account) });
});

router.post('/login', rateLimit({ windowMs: 15 * 60 * 1000, max: 10, keyPrefix: 'auth-login' }), async (req, res) => {
  const emailCheck = validateEmail(req.body.email);
  if (!emailCheck.valid) {
    return res.status(400).json({ success: false, message: emailCheck.message });
  }
  const email = emailCheck.email;
  const password = String(req.body.password || '');
  if (!password) {
    return res.status(400).json({ success: false, message: 'Password is required.' });
  }

  let account = accounts.get(email);

  if (!account && (process.env.DATABASE_MODE === 'postgres' || process.env.DATABASE_MODE === 'supabase')) {
    try {
      const dbRes = await dbClient.query('SELECT * FROM shop_admins WHERE LOWER(username) = $1', [email]);
      if (dbRes.rows.length > 0) {
        const row = dbRes.rows[0];
        const [salt, hash] = (row.password_hash || '').split(':');
        account = {
          id: row.id,
          name: row.username,
          email: row.username,
          shop_id: row.shop_id,
          role: row.role || 'shop_owner',
          salt,
          hash,
          shop_memberships: [{ shop_id: row.shop_id, role: row.role || 'shop_owner', status: 'active', created_at: row.created_at }]
        };
        accounts.set(email, account);
      }
    } catch (e) {
      console.warn('[Auth] Error querying shop_admins from DB:', e.message);
    }
  }

  if (!account) return res.status(401).json({ success: false, message: 'Email or password is incorrect.' });

  const supplied = await scrypt(password, account.salt, 64);
  const expected = Buffer.from(account.hash, 'hex');
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) {
    return res.status(401).json({ success: false, message: 'Email or password is incorrect.' });
  }
  return res.json({ success: true, data: createSession(account) });
});

export const customerSessions = new Map();
export const CUSTOMER_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export function findCustomerSession(token) {
  if (!token) return null;
  const session = customerSessions.get(token);
  if (!session) return null;
  if (session.expiresAt <= Date.now()) {
    customerSessions.delete(token);
    return null;
  }
  return store.getCustomer(session.customerId);
}

export function verifyCustomerSession(req, res, next) {
  const authorization = req.get('authorization') || '';
  const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : (req.get('x-customer-token') || '');
  const customer = findCustomerSession(token);
  if (!customer) {
    return res.status(401).json({ success: false, message: 'Please log in to your customer account.' });
  }
  req.customer = customer;
  req.customerSessionToken = token;
  return next();
}

export function optionalCustomerSession(req, res, next) {
  const authorization = req.get('authorization') || '';
  const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : (req.get('x-customer-token') || '');
  if (token) {
    const customer = findCustomerSession(token);
    if (customer) {
      req.customer = customer;
      req.customerSessionToken = token;
    }
  }
  return next();
}

/**
 * Customer Register & Login (Simple and fast as in PrintOnlineQR)
 */
router.post('/customer/register', rateLimit({ windowMs: 15 * 60 * 1000, max: 10, keyPrefix: 'auth-customer-register' }), async (req, res) => {
  const name = String(req.body.name || req.body.fullName || '').trim();
  const phone = String(req.body.phone || req.body.mobile || '').trim();
  const rawEmail = String(req.body.email || '');
  const password = String(req.body.password || '');
  const confirmPassword = req.body.confirmPassword || req.body.confirm_password;

  if (name.length < 2) {
    return res.status(400).json({ success: false, message: 'Please enter your full name (minimum 2 characters).' });
  }

  const cleanPhone = phone.replace(/[^0-9]/g, '');
  if (!phone || cleanPhone.length < 10) {
    return res.status(400).json({ success: false, message: 'Please provide a valid 10-digit mobile number.' });
  }

  const emailCheck = validateEmail(rawEmail);
  if (!emailCheck.valid) {
    return res.status(400).json({ success: false, message: emailCheck.message });
  }
  const email = emailCheck.email;

  const pwdCheck = validateStrongPassword(password, { email, phone: cleanPhone });
  if (!pwdCheck.valid) {
    return res.status(400).json({ success: false, message: pwdCheck.message });
  }

  if (confirmPassword && confirmPassword !== password) {
    return res.status(400).json({ success: false, message: 'Passwords do not match.' });
  }

  const existingPhone = store.getCustomer(cleanPhone);
  if (existingPhone && existingPhone.salt && existingPhone.hash) {
    return res.status(409).json({ success: false, message: 'An account with this mobile number already exists. Please sign in.' });
  }

  if (await isEmailUsedAnywhere(email, existingPhone?.id || null)) {
    return res.status(409).json({ success: false, message: 'This email address is already registered. Please sign in or use a unique email address.' });
  }

  if (await isPasswordUsedAnywhere(password, existingPhone?.id || null)) {
    return res.status(409).json({ success: false, message: 'This password is already used by an existing account. Choose a completely unique strong password.' });
  }

  const credentials = await hashPassword(password);
  let customer;
  if (existingPhone) {
    // Upgrade a passwordless walk-in/guest record created during counter/guest orders
    customer = store.updateCustomer(existingPhone.id, {
      name,
      phone: cleanPhone,
      email,
      ...credentials
    });
    await store._syncCustomerToDb?.(customer).catch(() => {});
  } else {
    const customerId = `cust_${uuidv4().slice(0, 8)}`;
    customer = {
      id: customerId,
      name,
      phone: cleanPhone,
      email,
      created_at: new Date().toISOString(),
      ...credentials
    };
    store.createCustomer(customer);
    await (store._pendingCustomerSyncs?.get(customer.id)?.catch(() => {}) || Promise.resolve());
  }
  const sessionToken = `csess_${randomBytes(24).toString('hex')}`;
  customerSessions.set(sessionToken, { customerId: customer.id, expiresAt: Date.now() + CUSTOMER_SESSION_TTL_MS });

  return res.status(201).json({
    success: true,
    data: {
      session_token: sessionToken,
      customer: { id: customer.id, name: customer.name, phone: customer.phone, email: customer.email, created_at: customer.created_at }
    }
  });
});

router.post('/customer/login', rateLimit({ windowMs: 15 * 60 * 1000, max: 20, keyPrefix: 'auth-customer-login' }), async (req, res) => {
  const identifier = String(req.body.identifier || req.body.phone || req.body.email || '').trim();
  const password = String(req.body.password || '');

  if (!identifier || !password) {
    return res.status(400).json({ success: false, message: 'Email or mobile number and password are required.' });
  }

  if (identifier.includes('@')) {
    const emailCheck = validateEmail(identifier);
    if (!emailCheck.valid) {
      return res.status(400).json({ success: false, message: emailCheck.message });
    }
  } else if (identifier.replace(/[^0-9]/g, '').length < 10) {
    return res.status(400).json({ success: false, message: 'Enter a valid email address (e.g. name@gmail.com) or 10-digit mobile number.' });
  }

  let customer = store.getCustomer(identifier);

  if ((!customer || !customer.salt || !customer.hash) && (process.env.DATABASE_MODE === 'postgres' || process.env.DATABASE_MODE === 'supabase')) {
    try {
      const cleanPhone = identifier.replace(/[^0-9]/g, '');
      const last10Phone = cleanPhone.length >= 10 ? cleanPhone.slice(-10) : cleanPhone;
      const dbRes = await dbClient.query(
        "SELECT * FROM customers WHERE ($1 <> '' AND (phone = $1 OR RIGHT(REGEXP_REPLACE(COALESCE(phone, ''), '[^0-9]', '', 'g'), 10) = $2)) OR LOWER(email) = $3 ORDER BY (password_hash IS NOT NULL) DESC LIMIT 1",
        [cleanPhone || '', last10Phone || '', identifier.toLowerCase()]
      );
      if (dbRes.rows.length > 0) {
        const row = dbRes.rows[0];
        const [salt, hash] = (row.password_hash || '').split(':');
        const hydrated = {
          id: row.id,
          name: row.name,
          phone: row.phone,
          email: row.email,
          salt: salt || '',
          hash: hash || '',
          created_at: row.created_at
        };
        const existingIdx = store.customers.findIndex(c => c.id === row.id);
        if (existingIdx !== -1) store.customers[existingIdx] = { ...store.customers[existingIdx], ...hydrated };
        else store.customers.push(hydrated);
        customer = hydrated;
      }
    } catch (e) {
      console.warn('[Auth] Error querying customer from DB:', e.message);
    }
  }

  if (!customer) {
    return res.status(401).json({ success: false, message: 'No customer account found with this mobile number or email.' });
  }

  if (!customer.salt || !customer.hash) {
    return res.status(401).json({ success: false, message: 'Account does not have a password configured. Please register.' });
  }

  const supplied = await scrypt(password, customer.salt, 64);
  const expected = Buffer.from(customer.hash, 'hex');
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) {
    return res.status(401).json({ success: false, message: 'Incorrect password. Please try again.' });
  }

  const sessionToken = `csess_${randomBytes(24).toString('hex')}`;
  customerSessions.set(sessionToken, { customerId: customer.id, expiresAt: Date.now() + CUSTOMER_SESSION_TTL_MS });

  return res.json({
    success: true,
    data: {
      session_token: sessionToken,
      customer: { id: customer.id, name: customer.name, phone: customer.phone, email: customer.email, created_at: customer.created_at }
    }
  });
});

router.post('/customer/logout', (req, res) => {
  const authorization = req.get('authorization') || '';
  const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : (req.get('x-customer-token') || req.body.token || '');
  if (token) {
    customerSessions.delete(token);
  }
  return res.json({ success: true, message: 'Successfully logged out.' });
});

router.get('/customer/me', verifyCustomerSession, (req, res) => {
  const { id, name, phone, email, created_at } = req.customer;
  return res.json({
    success: true,
    data: { id, name, phone, email, created_at }
  });
});

export default router;
