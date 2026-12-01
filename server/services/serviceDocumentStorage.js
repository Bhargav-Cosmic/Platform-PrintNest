import fs from 'fs';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';
import { localStorageRoot } from './storage/localFileStorage.js';
import { validateImageBuffer } from './productImageStorage.js';

export const serviceDocsDir = path.resolve(localStorageRoot, 'services');
if (!fs.existsSync(serviceDocsDir)) {
  fs.mkdirSync(serviceDocsDir, { recursive: true });
}

export const MAX_SERVICE_DOC_BYTES = 10 * 1024 * 1024; // 10 MB per supporting doc
const ALLOWED_EXTS = new Set(['.pdf', '.jpg', '.jpeg', '.png', '.webp']);
const SAFE_DOC_REGEX = /^srv_doc_[a-zA-Z0-9_.-]+\.(pdf|jpg|jpeg|png|webp)$/i;

export function validateServiceDocumentBuffer(buffer, mimeType = '', originalName = '') {
  if (!buffer || !Buffer.isBuffer(buffer) || buffer.length === 0) {
    return { valid: false, error: 'Uploaded file is empty.' };
  }
  if (buffer.length > MAX_SERVICE_DOC_BYTES) {
    return { valid: false, error: 'Supporting document exceeds 10 MB limit.' };
  }

  const ext = path.extname(originalName || '').toLowerCase();
  if (!ALLOWED_EXTS.has(ext)) {
    return { valid: false, error: 'Only PDF, JPG, PNG, and WebP files are allowed for service documents.' };
  }

  if (ext === '.pdf' || mimeType === 'application/pdf') {
    const header = buffer.subarray(0, 5).toString('ascii');
    if (header !== '%PDF-') {
      return { valid: false, error: 'Uploaded PDF file appears invalid or corrupted.' };
    }
    return { valid: true, canonicalExt: '.pdf', mimeType: 'application/pdf' };
  }

  const imgCheck = validateImageBuffer(buffer, mimeType, originalName);
  if (!imgCheck.valid) return imgCheck;
  const normalizedMime = imgCheck.canonicalExt === '.png'
    ? 'image/png'
    : (imgCheck.canonicalExt === '.webp' ? 'image/webp' : 'image/jpeg');
  return { valid: true, canonicalExt: imgCheck.canonicalExt, mimeType: normalizedMime };
}

export function saveServiceDocument(shopId, buffer, canonicalExt = '.pdf') {
  if (!shopId || typeof shopId !== 'string') {
    throw new Error('shopId is required for service document storage.');
  }
  const cleanShopId = shopId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const filename = `srv_doc_${cleanShopId}_${Date.now()}_${uuidv4().slice(0, 8)}${canonicalExt}`;
  const fullPath = path.join(serviceDocsDir, filename);
  fs.writeFileSync(fullPath, buffer);
  return { filename, fullPath };
}

export function resolveServiceDocumentPath(shopId, storedName) {
  if (!shopId || !storedName || typeof storedName !== 'string') return null;
  if (!SAFE_DOC_REGEX.test(storedName)) return null;
  const cleanShopId = shopId.replace(/[^a-zA-Z0-9_-]/g, '_');
  if (!storedName.startsWith(`srv_doc_${cleanShopId}_`)) return null;

  const resolved = path.resolve(serviceDocsDir, storedName);
  if (!resolved.startsWith(`${serviceDocsDir}${path.sep}`)) return null;
  if (!fs.existsSync(resolved)) return null;
  return resolved;
}
