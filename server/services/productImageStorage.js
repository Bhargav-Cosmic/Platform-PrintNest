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

const BUCKET_ALLOWED_MIME_TYPES = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'image/jpeg',
  'image/png',
  'image/webp'
];

const ensuredImagePools = new WeakSet();

export function getProductImageContentType(filenameOrExt = '') {
  const lower = String(filenameOrExt || '').toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

function decodeBytea(raw) {
  if (!raw) return null;
  if (Buffer.isBuffer(raw)) return raw;
  if (raw instanceof Uint8Array) return Buffer.from(raw);
  if (Array.isArray(raw)) return Buffer.from(raw);
  if (raw && typeof raw === 'object' && Array.isArray(raw.data)) {
    return Buffer.from(raw.data);
  }
  if (typeof raw === 'string') {
    if (raw.startsWith('\\x') || raw.startsWith('\\X')) {
      return Buffer.from(raw.slice(2), 'hex');
    }
    return Buffer.from(raw, 'base64');
  }
  return null;
}

export async function ensureProductImagesTable(db) {
  if (!db?.pool || ensuredImagePools.has(db.pool)) return;
  await db.query(`
    CREATE TABLE IF NOT EXISTS public.product_images (
      filename VARCHAR(255) PRIMARY KEY,
      shop_id VARCHAR(64) NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
      content_type VARCHAR(64) NOT NULL DEFAULT 'image/jpeg',
      size_bytes INT NOT NULL DEFAULT 0,
      image_data BYTEA NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_product_images_shop_id ON public.product_images(shop_id);
    DO $$
    BEGIN
      ALTER TABLE public.product_images ENABLE ROW LEVEL SECURITY;
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END $$;
  `);
  ensuredImagePools.add(db.pool);
}

async function resolveCloudImageAdapters(deps = {}) {
  const storageMode = String(deps.storageMode ?? process.env.STORAGE_MODE ?? 'local').toLowerCase().trim();
  const dbMode = String(deps.dbMode ?? process.env.DATABASE_MODE ?? 'local').toLowerCase().trim();
  let storage = deps.storage ?? null;
  let db = deps.db ?? null;

  if (!storage && storageMode === 'supabase') {
    const mod = await import('./storage/index.js');
    storage = mod.fileStorage;
  }
  if (!db && (dbMode === 'postgres' || dbMode === 'supabase')) {
    const dbMod = await import('../database/dbClient.js');
    db = dbMod.dbClient;
  }
  return { storage, storageMode, db, dbMode };
}

function cacheProductImageLocallyBestEffort(filename, buffer) {
  try {
    if (!safeImageFileNameRegex.test(filename)) return;
    if (!fs.existsSync(productImagesDir)) {
      fs.mkdirSync(productImagesDir, { recursive: true });
    }
    const resolved = path.resolve(productImagesDir, filename);
    if (!resolved.startsWith(`${productImagesDir}${path.sep}`)) return;
    fs.writeFileSync(resolved, buffer);
  } catch {
    // Non-fatal: cloud response still succeeds even if local cache write fails
  }
}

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

/**
 * Save a product image to local cache AND permanently to Supabase Storage / PostgreSQL
 * when cloud modes are active so images survive Render restarts and redeploys.
 */
export async function saveProductImagePersistent(shopId, buffer, canonicalExt = '.jpg', deps = {}) {
  const saved = saveProductImage(shopId, buffer, canonicalExt);
  const contentType = getProductImageContentType(canonicalExt);
  const { storage, storageMode, db, dbMode } = await resolveCloudImageAdapters(deps);
  const isStorageCloud = storageMode === 'supabase';
  const isDbCloud = dbMode === 'postgres' || dbMode === 'supabase';

  if (!isStorageCloud && !isDbCloud) {
    return { ...saved, contentType, persistedTo: ['local'] };
  }

  const persistedTo = [];
  const errors = [];

  if (isDbCloud && db) {
    try {
      if (db.pool) {
        await ensureProductImagesTable(db);
        await db.query(`
          INSERT INTO public.product_images (filename, shop_id, content_type, size_bytes, image_data, created_at, updated_at)
          VALUES ($1, $2, $3, $4, $5, NOW(), NOW())
          ON CONFLICT (filename) DO UPDATE SET
            content_type = EXCLUDED.content_type,
            size_bytes = EXCLUDED.size_bytes,
            image_data = EXCLUDED.image_data,
            updated_at = NOW()
          WHERE public.product_images.shop_id = EXCLUDED.shop_id;
        `, [saved.filename, shopId, contentType, buffer.length, buffer]);
        persistedTo.push('postgres');
      } else if (db.supabaseClient) {
        const { error } = await db.supabaseClient.from('product_images').upsert({
          filename: saved.filename,
          shop_id: shopId,
          content_type: contentType,
          size_bytes: buffer.length,
          image_data: `\\x${buffer.toString('hex')}`,
          updated_at: new Date().toISOString()
        }, { onConflict: 'filename' });
        if (error) throw new Error(error.message);
        persistedTo.push('postgres');
      }
    } catch (err) {
      errors.push(`postgres: ${err.message}`);
    }
  }

  if (isStorageCloud && storage && typeof storage.uploadBuffer === 'function') {
    const objectKey = `products/${saved.filename}`;
    try {
      await storage.uploadBuffer(objectKey, buffer, contentType);
      persistedTo.push('supabase_storage');
    } catch (err) {
      const msg = String(err?.message || '');
      if (/mime/i.test(msg) && storage.client?.storage?.updateBucket && storage.bucket) {
        try {
          await storage.client.storage.updateBucket(storage.bucket, {
            public: false,
            fileSizeLimit: 524288000,
            allowedMimeTypes: BUCKET_ALLOWED_MIME_TYPES
          });
          await storage.uploadBuffer(objectKey, buffer, contentType);
          persistedTo.push('supabase_storage');
        } catch (retryErr) {
          errors.push(`supabase_storage: ${retryErr.message}`);
        }
      } else {
        errors.push(`supabase_storage: ${msg}`);
      }
    }
  }

  const requirePostgresRow = isDbCloud && Boolean(db?.pool);
  if (persistedTo.length === 0 || (requirePostgresRow && !persistedTo.includes('postgres'))) {
    try { fs.unlinkSync(saved.filePath); } catch {}
    throw new Error(`Could not persist product image in Supabase: ${errors.join('; ') || 'No durable store available.'}`);
  }

  return {
    ...saved,
    contentType,
    persistedTo,
    ...(errors.length ? { warnings: errors } : {})
  };
}

/**
 * Read a product image from local disk first, falling back to PostgreSQL product_images
 * or Supabase Storage so images survive container restarts/redeploys seamlessly.
 */
export async function readProductImageBuffer(filename, deps = {}) {
  if (typeof filename !== 'string' || !safeImageFileNameRegex.test(filename)) {
    return null;
  }

  const localPath = getProductImagePath(filename);
  if (localPath) {
    return {
      filename,
      filePath: localPath,
      buffer: fs.readFileSync(localPath),
      contentType: getProductImageContentType(filename),
      source: 'local'
    };
  }

  const { storage, storageMode, db, dbMode } = await resolveCloudImageAdapters(deps);
  const isStorageCloud = storageMode === 'supabase';
  const isDbCloud = dbMode === 'postgres' || dbMode === 'supabase';

  if (isDbCloud && db) {
    try {
      if (db.pool) {
        await ensureProductImagesTable(db);
        const res = await db.query(
          'SELECT content_type, image_data FROM public.product_images WHERE filename = $1 LIMIT 1',
          [filename]
        );
        const row = res.rows[0];
        const buf = decodeBytea(row?.image_data);
        if (buf && buf.length > 0) {
          cacheProductImageLocallyBestEffort(filename, buf);
          return {
            filename,
            buffer: buf,
            contentType: row.content_type || getProductImageContentType(filename),
            source: 'postgres'
          };
        }
      } else if (db.supabaseClient) {
        const { data, error } = await db.supabaseClient
          .from('product_images')
          .select('content_type, image_data')
          .eq('filename', filename)
          .maybeSingle();
        if (!error && data) {
          const buf = decodeBytea(data.image_data);
          if (buf && buf.length > 0) {
            cacheProductImageLocallyBestEffort(filename, buf);
            return {
              filename,
              buffer: buf,
              contentType: data.content_type || getProductImageContentType(filename),
              source: 'postgres'
            };
          }
        }
      }
    } catch (err) {
      console.warn(`[ProductImages] Failed reading "${filename}" from PostgreSQL:`, err.message);
    }
  }

  if (isStorageCloud && storage && typeof storage.downloadBuffer === 'function') {
    try {
      const buf = await storage.downloadBuffer(`products/${filename}`);
      if (buf && buf.length > 0) {
        cacheProductImageLocallyBestEffort(filename, buf);
        return {
          filename,
          buffer: buf,
          contentType: getProductImageContentType(filename),
          source: 'supabase_storage'
        };
      }
    } catch {
      // Missing in bucket -> fall through to 404
    }
  }

  return null;
}

/**
 * Delete a product image across local disk, Supabase Storage, and PostgreSQL
 * while strictly verifying shop ownership.
 */
export async function deleteProductImagePersistent(shopId, filename, deps = {}) {
  const localResult = deleteProductImage(shopId, filename);
  if (!localResult.success) return localResult;

  const { storage, storageMode, db, dbMode } = await resolveCloudImageAdapters(deps);
  const isStorageCloud = storageMode === 'supabase';
  const isDbCloud = dbMode === 'postgres' || dbMode === 'supabase';

  if (isStorageCloud && storage && typeof storage.deleteObject === 'function') {
    try {
      await storage.deleteObject(`products/${filename}`);
    } catch (err) {
      console.warn(`[ProductImages] Cloud storage cleanup warning for "${filename}":`, err.message);
    }
  }

  if (isDbCloud && db) {
    try {
      if (db.pool) {
        await ensureProductImagesTable(db);
        await db.query('DELETE FROM public.product_images WHERE filename = $1 AND shop_id = $2', [filename, shopId]);
      } else if (db.supabaseClient) {
        await db.supabaseClient.from('product_images').delete().eq('filename', filename).eq('shop_id', shopId);
      }
    } catch (err) {
      console.warn(`[ProductImages] PostgreSQL cleanup warning for "${filename}":`, err.message);
    }
  }

  return localResult;
}
