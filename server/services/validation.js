import { createHmac } from 'crypto';

const EMAIL_REGEX = /^[a-zA-Z0-9](?:[a-zA-Z0-9._%+-]{0,62}[a-zA-Z0-9])?@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*\.[a-zA-Z]{2,}$/;

const COMMON_DOMAIN_TYPOS = new Map([
  ['gmail.con', 'gmail.com'],
  ['gmial.com', 'gmail.com'],
  ['gmai.com', 'gmail.com'],
  ['gamil.com', 'gmail.com'],
  ['gmal.com', 'gmail.com'],
  ['yaho.com', 'yahoo.com'],
  ['yahoo.con', 'yahoo.com'],
  ['outlok.com', 'outlook.com'],
  ['outlook.con', 'outlook.com'],
  ['hotmal.com', 'hotmail.com']
]);

const WEAK_PASSWORDS = new Set([
  'password', 'password123', 'password@123', 'qwerty123', 'qwerty@123',
  '12345678', '123456789', 'admin123', 'admin@123', 'welcome123',
  'printnest123', 'changeme123', 'test1234', 'abc12345'
]);

const FINGERPRINT_SECRET = process.env.PASSWORD_FINGERPRINT_SECRET || 'printnest-password-uniqueness-key-v1';

export function normalizeEmail(raw = '') {
  return String(raw || '').trim().toLowerCase();
}

export function validateEmail(rawEmail) {
  const email = normalizeEmail(rawEmail);
  if (!email) {
    return { valid: false, message: 'Email address is required (e.g. name@gmail.com).' };
  }
  if (email.includes('..') || !EMAIL_REGEX.test(email)) {
    return {
      valid: false,
      message: 'Please enter a valid email address including @ and a valid domain (e.g. name@gmail.com).'
    };
  }
  const domain = email.split('@')[1] || '';
  if (COMMON_DOMAIN_TYPOS.has(domain)) {
    return {
      valid: false,
      message: `Email domain "@${domain}" looks like a typo. Did you mean "@${COMMON_DOMAIN_TYPOS.get(domain)}"?`
    };
  }
  return { valid: true, email };
}

export function validateStrongPassword(password, context = {}) {
  const pwd = String(password || '');
  if (pwd.length < 8) {
    return { valid: false, message: 'Password must be at least 8 characters long.' };
  }
  if (pwd.length > 128) {
    return { valid: false, message: 'Password cannot exceed 128 characters.' };
  }
  if (/\s/.test(pwd)) {
    return { valid: false, message: 'Password cannot contain spaces.' };
  }
  if (!/[A-Z]/.test(pwd)) {
    return { valid: false, message: 'Password must include at least 1 uppercase letter (A-Z).' };
  }
  if (!/[a-z]/.test(pwd)) {
    return { valid: false, message: 'Password must include at least 1 lowercase letter (a-z).' };
  }
  if (!/[0-9]/.test(pwd)) {
    return { valid: false, message: 'Password must include at least 1 number (0-9).' };
  }
  if (!/[^A-Za-z0-9\s]/.test(pwd)) {
    return { valid: false, message: 'Password must include at least 1 special character (e.g. @, #, $, !, %, &).' };
  }

  const lowerPwd = pwd.toLowerCase();
  if (WEAK_PASSWORDS.has(lowerPwd)) {
    return { valid: false, message: 'This password is too common. Choose a unique, unpredictable password.' };
  }

  const emailLocal = context.email ? normalizeEmail(context.email).split('@')[0] : '';
  if (emailLocal && emailLocal.length >= 3 && lowerPwd.includes(emailLocal)) {
    return { valid: false, message: 'Password must not contain your email username.' };
  }

  const cleanPhone = context.phone ? String(context.phone).replace(/[^0-9]/g, '') : '';
  if (cleanPhone.length >= 6 && pwd.includes(cleanPhone.slice(-6))) {
    return { valid: false, message: 'Password must not contain your phone number.' };
  }

  const shopName = context.shopName ? String(context.shopName).trim().toLowerCase() : '';
  if (shopName && shopName.length >= 4) {
    const firstWord = shopName.split(/\s+/)[0];
    if (firstWord && firstWord.length >= 4 && lowerPwd.includes(firstWord)) {
      return { valid: false, message: 'Password must not contain your shop name.' };
    }
  }

  return { valid: true };
}

export function computePasswordFingerprint(password) {
  return createHmac('sha256', FINGERPRINT_SECRET).update(String(password || '')).digest('hex');
}
