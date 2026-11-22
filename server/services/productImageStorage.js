import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { v4 as uuidv4 } from 'uuid';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Product images storage directory (isolated from private order documents)
export const productImagesDir = path.resolve(__dirname, '../../uploads/products');

if (!fs.existsSync(productImagesDir)) {
  fs.mkdirSync(productImagesDir, { recursive: true });
}

const safeImageFileNameRegex = /^prod_img_[a-zA-Z0-9_.-]+\.(jpg|jpeg|png|webp)$/i;
const allowedMimeTypes = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const allowedExtensions = new Set(['.jpg', '.jpeg', '.png', '.webp']);
export const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

/**
 * Validate image buffer using size, MIME type and magic byte inspection
 */
export function validateImageBuffer(buffer, mimeType = '', originalName = '') {
  if (!buffer || !Buffer.isBuffer(buffer) || buffer.length === 0) {
    return { valid: false, error: 'No image data provided or file is empty.' };
  }

  if (buffer.length > MAX_IMAGE_SIZE_BYTES) {
    return { valid: false, error: 'Product image size exceeds the 5 MB limit.' };
  }

  const ext = path.extname(originalName || '').toLowerCase();
  if (originalName && !allowedExtensions.has(ext)) {
    return { valid: false, error: 'Invalid file extension. Only JPG, JPEG, PNG, and WebP are allowed.' };
  }

  if (mimeType && !allowedMimeTypes.has(mimeType.toLowerCase())) {
    return { valid: false, error: 'Invalid image MIME type. Only JPG, PNG, and WebP are allowed.' };
  }

  // Magic bytes inspection
  // JPEG: FF D8 FF
  const isJpeg = buffer.length >= 3 && buffer[0] === 0xFF && buffer[1] === 0xD8 && buffer[2] === 0xFF;
  // PNG: 89 50 4E 47 (0x89 'P' 'N' 'G')
  const isPng = buffer.length >= 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4E && buffer[3] === 0x47;
  // WebP: RIFF ... WEBP
  const isWebp = buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP';

  if (!isJpeg && !isPng && !isWebp) {
    return { valid: false, error: 'File content does not match a valid JPG, PNG, or WebP image format.' };
  }

  let canonicalExt = '.jpg';
  if (isPng) canonicalExt = '.png';
  else if (isWebp) canonicalExt = '.webp';
  else if (isJpeg) canonicalExt = ext === '.jpeg' ? '.jpeg' : '.jpg';

  return { valid: true, canonicalExt };
}

/**
 * Save an uploaded product image safely for a specific shop
 */
export function saveProductImage(shopId, buffer, canonicalExt = '.jpg') {
  if (!shopId || typeof shopId !== 'string') {
    throw new Error('shopId is required to store product image.');
  }

  const cleanShopId = shopId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const filename = `prod_img_${cleanShopId}_${Date.now()}_${uuidv4().slice(0, 8)}${canonicalExt}`;
  const filePath = path.join(productImagesDir, filename);

  fs.writeFileSync(filePath, buffer);

  return {
    filename,
    url: `/api/products/images/${filename}`,
    filePath
  };
}

/**
 * Resolve and validate absolute path for reading a product image
 */
export function getProductImagePath(filename) {
  if (typeof filename !== 'string' || !safeImageFileNameRegex.test(filename)) {
    return null;
  }

  const resolved = path.resolve(productImagesDir, filename);
  if (!resolved.startsWith(`${productImagesDir}${path.sep}`) && resolved !== productImagesDir) {
    return null;
  }

  if (!fs.existsSync(resolved)) {
    return null;
  }

  return resolved;
}

/**
 * Check if the given shop owns this product image
 */
export function isShopImageOwner(shopId, filename) {
  if (!shopId || !filename || typeof filename !== 'string') return false;
  const cleanShopId = shopId.replace(/[^a-zA-Z0-9_-]/g, '_');
  return filename.startsWith(`prod_img_${cleanShopId}_`);
}

/**
 * Delete a product image strictly ensuring the requesting shop is the owner
 */
export function deleteProductImage(shopId, filename) {
  if (!isShopImageOwner(shopId, filename)) {
    return { success: false, error: 'Unauthorized: Cannot delete image belonging to another shop.' };
  }

  const targetPath = getProductImagePath(filename);
  if (!targetPath) {
    return { success: true, removed: false }; // Already gone
  }

  try {
    fs.unlinkSync(targetPath);
    return { success: true, removed: true };
  } catch (err) {
    if (err.code === 'ENOENT') return { success: true, removed: false };
    throw err;
  }
}
