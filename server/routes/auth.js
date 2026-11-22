import express from 'express';
import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'crypto';
import { promisify } from 'util';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { v4 as uuidv4 } from 'uuid';
import { store } from '../data/store.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { shopMembershipMatches } from '../services/orderAccess.js';

const router = express.Router();
const scrypt = promisify(scryptCallback);
const accountsFile = path.join(path.dirname(fileURLToPath(import.meta.url)), '../data/accounts.json');
let savedAccounts = [];
try { savedAccounts = JSON.parse(fs.readFileSync(accountsFile, 'utf8')); } catch { savedAccounts = []; }
const accounts = new Map(savedAccounts.map(account => [account.email, account]));
const sessions = new Map();
const ACCESS_TTL_MS = 15 * 60 * 1000;

function membershipsFor(account) {
  if (Array.isArray(account.shop_memberships)) return account.shop_memberships;
  return account.shop_id ? [{ shop_id: account.shop_id, role: account.role || 'shop_owner', status: 'active' }] : [];
}

function findSessionAccount(token) {
  const session = sessions.get(token);
  if (!session) return null;
  if (session.expiresAt <= Date.now()) { sessions.delete(token); return null; }
  return [...accounts.values()].find(item => item.id === session.accountId) || null;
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
  return { salt, hash: key.toString('hex') };
}

function createSession(account) {
  const memberships = membershipsFor(account);
  const shop = store.getShopById(memberships[0]?.shop_id);
  const sessionToken = randomBytes(32).toString('hex');
  sessions.set(sessionToken, { accountId: account.id, expiresAt: Date.now() + ACCESS_TTL_MS });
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
  const email = String(req.body.email || '').trim().toLowerCase();
  const phone = String(req.body.phone || '').trim();
  const password = String(req.body.password || '');

  if (shopName.length < 2 || ownerName.length < 2 || !/^\S+@\S+\.\S+$/.test(email) || password.length < 8) {
    return res.status(400).json({ success: false, message: 'Add a shop name, your name, a valid email and a password with at least 8 characters.' });
  }
  if (accounts.has(email)) return res.status(409).json({ success: false, message: 'An account already exists for this email. Log in instead.' });

  const id = `shop_${uuidv4().replaceAll('-', '').slice(0, 12)}`;
  const baseShop = store.getShopById('shop_smart_print');
  const slugBase = shopName.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 35) || 'print-shop';
  let slug = slugBase;
  while (store.getShopBySlug(slug)) slug = `${slugBase}-${randomBytes(2).toString('hex')}`;
  const shop = structuredClone(baseShop);
  Object.assign(shop, {
    id, name: shopName, slug, owner_name: ownerName, email, phone,
    address: 'Add your shop address in settings', city: '', state: '', pincode: '',
    subscription_plan: 'Starter', subscription_status: 'trial', trial_days_left: 3,
    agent_token: `pn_agent_${randomBytes(16).toString('hex')}`,
    status: 'active',
    agent_status: { ...shop.agent_status, connected: false, detected_printers: [] },
    settings: { ...shop.settings, upi_id: '' }
  });
  const credentials = await hashPassword(password);
  const account = { id: `usr_${uuidv4().slice(0, 8)}`, name: ownerName, email, shop_id: id, role: 'shop_owner', shop_memberships: [{ shop_id: id, role: 'shop_owner', status: 'active', created_at: new Date().toISOString() }], ...credentials };
  store.createShop(shop);
  accounts.set(email, account);
  saveAccounts();
  return res.status(201).json({ success: true, data: createSession(account) });
});

router.post('/login', rateLimit({ windowMs: 15 * 60 * 1000, max: 10, keyPrefix: 'auth-login' }), async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const account = accounts.get(email);
  if (!account || !password) return res.status(401).json({ success: false, message: 'Email or password is incorrect.' });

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
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const confirmPassword = req.body.confirmPassword || req.body.confirm_password;

  if (name.length < 2) {
    return res.status(400).json({ success: false, message: 'Please enter your full name (minimum 2 characters).' });
  }

  const cleanPhone = phone.replace(/[^0-9]/g, '');
  if (!phone || cleanPhone.length < 10) {
    return res.status(400).json({ success: false, message: 'Please provide a valid 10-digit mobile number.' });
  }

  if (email && !/^\S+@\S+\.\S+$/.test(email)) {
    return res.status(400).json({ success: false, message: 'Please provide a valid email address.' });
  }

  if (!password || password.length < 4) {
    return res.status(400).json({ success: false, message: 'Password must be at least 4 characters long.' });
  }

  if (confirmPassword && confirmPassword !== password) {
    return res.status(400).json({ success: false, message: 'Passwords do not match.' });
  }

  const existingPhone = store.getCustomer(cleanPhone);
  if (existingPhone) {
    return res.status(409).json({ success: false, message: 'An account with this mobile number already exists. Please log in.' });
  }

  if (email) {
    const existingEmail = store.getCustomer(email);
    if (existingEmail) {
      return res.status(409).json({ success: false, message: 'An account with this email address already exists. Please log in.' });
    }
  }

  const credentials = await hashPassword(password);
  const customerId = `cust_${uuidv4().slice(0, 8)}`;
  const customer = {
    id: customerId,
    name,
    phone: cleanPhone,
    email: email || '',
    created_at: new Date().toISOString(),
    ...credentials
  };

  store.createCustomer(customer);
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
    return res.status(400).json({ success: false, message: 'Mobile number or email and password are required.' });
  }

  const customer = store.getCustomer(identifier);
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
