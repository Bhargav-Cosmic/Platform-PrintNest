import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const localKeyFile = path.join(__dirname, '../data/.payment-master-key');

let cachedMasterKey = null;

function resolveMasterKey() {
  const configured = (process.env.PAYMENT_ENCRYPTION_KEY || '').trim();
  if (configured) {
    if (/^[0-9a-f]{64}$/i.test(configured)) {
      return Buffer.from(configured, 'hex');
    }
    return crypto.createHash('sha256').update(configured, 'utf8').digest();
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error('PAYMENT_ENCRYPTION_KEY environment variable is required in production to encrypt payment secrets at rest.');
  }

  if (cachedMasterKey) return cachedMasterKey;

  try {
    if (fs.existsSync(localKeyFile)) {
      const hex = fs.readFileSync(localKeyFile, 'utf8').trim();
      if (/^[0-9a-f]{64}$/i.test(hex)) {
        cachedMasterKey = Buffer.from(hex, 'hex');
        return cachedMasterKey;
      }
    }
  } catch (_) {}

  const generated = crypto.randomBytes(32);
  try {
    fs.mkdirSync(path.dirname(localKeyFile), { recursive: true });
    fs.writeFileSync(localKeyFile, generated.toString('hex'), { encoding: 'utf8', mode: 0o600 });
  } catch (_) {}
  cachedMasterKey = generated;
  return generated;
}

export function encryptPaymentSecret(plaintext) {
  if (plaintext === undefined || plaintext === null || plaintext === '') return null;
  const text = String(plaintext);
  const key = resolveMasterKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptPaymentSecret(payload) {
  if (!payload || typeof payload !== 'string') return null;
  if (!payload.startsWith('v1:')) return null;
  const parts = payload.split(':');
  if (parts.length !== 4) return null;
  const [, ivHex, tagHex, dataHex] = parts;
  const key = resolveMasterKey();
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]);
  return decrypted.toString('utf8');
}

export function maskSecretPreview(keyId) {
  const s = String(keyId || '').trim();
  if (!s) return '';
  if (s.length <= 8) return `${s.slice(0, 2)}****`;
  return `${s.slice(0, 9)}****${s.slice(-4)}`;
}

export function clearCachedPaymentKeyForTests() {
  cachedMasterKey = null;
}
