import express from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import crypto from 'crypto';
import { PDFDocument } from 'pdf-lib';
import { store, publicOrder } from '../data/store.js';
import { createAgentJobPayload } from '../services/fileAccess.js';
import { localFileStorage } from '../services/storage/localFileStorage.js';
import { fileStorage, activeStorageMode } from '../services/storage/index.js';
import { calculateOrderQuote } from './orders.js';
import { persistOrder } from '../services/orderPersistence.js';
import { commitOrderQuota, releaseOrderQuota, reserveOrderQuota } from '../services/subscriptions/orderQuota.js';
import { dispatchActiveAgentJob } from '../services/printAgentMethod.js';

const router = express.Router();

// Upload to temporary bucket using localFileStorage
const storage = multer.diskStorage({
  destination(req, file, callback) {
    callback(null, localFileStorage.directory('temporary'));
  },
  filename(req, file, callback) {
    const ext = path.extname(file.originalname).toLowerCase();
    const uniqueName = `doc_${Date.now()}_${crypto.randomBytes(4).toString('hex')}${ext}`;
    callback(null, uniqueName);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 100 * 1024 * 1024, files: 20 },
  fileFilter(req, file, callback) {
    const allowed = ['application/pdf', 'image/jpeg', 'image/png', 'image/jpg'];
    if (allowed.includes(file.mimetype) || file.originalname.match(/\.(pdf|jpe?g|png)$/i)) {
      return callback(null, true);
    }
    callback(new Error('Only PDF, JPG, JPEG and PNG files are allowed.'));
  }
});

/**
 * Convert image to PDF if necessary
 */
async function ensurePdf(filePath, originalName, mimeType) {
  const ext = path.extname(originalName).toLowerCase();
  if (ext === '.pdf') {
    try {
      const bytes = fs.readFileSync(filePath);
      const pdf = await PDFDocument.load(bytes, { ignoreEncryption: true });
      return {
        pdfPath: filePath,
        pageCount: Math.max(1, pdf.getPageCount())
      };
    } catch (pdfErr) {
      console.warn('[Jobs] pdf-lib could not parse catalog, using regex fallback:', pdfErr.message);
      try {
        const raw = fs.readFileSync(filePath, 'binary');
        const matches = raw.match(/\/Type\s*\/Page[^s]/g);
        const count = matches ? matches.length : 1;
        return { pdfPath: filePath, pageCount: Math.max(1, count) };
      } catch (_) {
        return { pdfPath: filePath, pageCount: 1 };
      }
    }
  }

  const imageBytes = fs.readFileSync(filePath);
  const pdfDoc = await PDFDocument.create();
  let img;
  if (mimeType === 'image/png' || ext === '.png') {
    img = await pdfDoc.embedPng(imageBytes);
  } else {
    img = await pdfDoc.embedJpg(imageBytes);
  }
  const page = pdfDoc.addPage([img.width, img.height]);
  page.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height });
  const pdfBytes = await pdfDoc.save();
  const newPdfPath = filePath.replace(/\.[^/.]+$/, '') + '.pdf';
  fs.writeFileSync(newPdfPath, pdfBytes);
  if (newPdfPath !== filePath) {
    try { fs.unlinkSync(filePath); } catch {}
  }
  return { pdfPath: newPdfPath, pageCount: 1 };
}

/**
 * Legacy Document Upload Endpoint
 * POST /api/jobs -> redirects into canonical temporary storage
 */
router.post('/jobs', upload.array('documents', 20), async (req, res) => {
  try {
    if (!req.files || req.files.length === 0) {
      return res.status(400).json({ success: false, message: 'No documents were uploaded.' });
    }

    const jobId = `JOB-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const processedFiles = [];

    for (const file of req.files) {
      const { pdfPath, pageCount } = await ensurePdf(file.path, file.originalname, file.mimetype);
      const storedFileName = path.basename(pdfPath);

      processedFiles.push({
        storedName: storedFileName,
        originalName: file.originalname,
        size: fs.statSync(pdfPath).size,
        mimeType: 'application/pdf',
        pages: pageCount
      });
    }

    return res.json({
      success: true,
      jobId,
      files: processedFiles
    });
  } catch (error) {
    console.error('[Jobs] Upload error:', error);
    return res.status(500).json({ success: false, message: error.message || 'Error processing upload.' });
  }
});

/**
 * Legacy Pay-at-counter endpoint
 * POST /api/payment/cash
 */
router.post('/payment/cash', async (req, res) => {
  try { return await handleOrderSubmission(req, res, 'pay_at_counter'); }
  catch (error) { console.error('[Jobs] Order persistence failed:', error); return res.status(Number.isInteger(error.statusCode) ? error.statusCode : 503).json({ success: false, code: error.code, message: error.message || 'Order could not be saved. Please retry.' }); }
});

/**
 * Legacy Online confirmation endpoint
 * POST /api/payment/confirm
 */
router.post('/payment/confirm', async (req, res) => {
  // Safe payment transition: online payments without real gateway are marked pending verification
  try { return await handleOrderSubmission(req, res, 'pending'); }
  catch (error) { console.error('[Jobs] Order persistence failed:', error); return res.status(Number.isInteger(error.statusCode) ? error.statusCode : 503).json({ success: false, code: error.code, message: error.message || 'Order could not be saved. Please retry.' }); }
});

async function handleOrderSubmission(req, res, paymentStatus) {
  const {
    shopId,
    shopSlug,
    jobId,
    customer_name,
    customer_phone,
    paymentMethod,
    files = []
  } = req.body;

  let shop = store.getShopById(shopId) || store.getShopBySlug(shopSlug) || store.getShopById('shop_smart_print');
  if (!shop) return res.status(404).json({ success: false, message: 'Shop not found' });

  if (shop.status === 'suspended') {
    return res.status(403).json({
      success: false,
      message: 'This shop cannot accept orders because its subscription or free trial has expired.'
    });
  }

  // Authoritative server-side price calculation
  const quote = calculateOrderQuote(shop, files);
  const orderId = `ORD-${Date.now().toString(36).toUpperCase()}-${Math.floor(1000 + Math.random() * 9000)}`;
  const quotaReservationIds = await reserveOrderQuota({
    shop,
    orderId,
    quote,
    files,
    hasFiles: Array.isArray(files) && files.length > 0
  });
  let orderPersisted = false;

  // Promote files to processing bucket
  let orderFiles;
  try {
    orderFiles = await Promise.all(files.map(async (file, idx) => {
      const storedName = path.basename(file.storedName || '');
      let storageKey;
      try {
        storageKey = localFileStorage.promoteUpload(storedName);
      } catch {
        storageKey = `processing/${storedName}`;
      }
      const fullPath = localFileStorage.getPath(storageKey);
      const checksum = fs.existsSync(fullPath) ? localFileStorage.checksumFile(fullPath) : null;
      if (activeStorageMode === 'supabase') {
        if (fs.existsSync(fullPath)) {
          try {
            await fileStorage.uploadBuffer(storageKey, fs.readFileSync(fullPath), 'application/pdf');
          } catch (cloudErr) {
            console.warn(`[Jobs] Cloud storage upload failed for ${storageKey}:`, cloudErr.message);
          }
        } else {
          try {
            storageKey = await fileStorage.promoteUpload(storedName);
          } catch (cloudErr) {
            console.warn(`[Jobs] Cloud storage promote note for ${storedName}:`, cloudErr.message);
          }
        }
      }

      const rawFileSettings = (file.settings && typeof file.settings === 'object') ? { ...file.settings } : {};
      const isXeroxFile = String(rawFileSettings.printType || rawFileSettings.print_type || rawFileSettings.serviceType || rawFileSettings.service_type || '').toLowerCase() === 'xerox';
      if (isXeroxFile) {
        rawFileSettings.printType = 'xerox';
        rawFileSettings.print_type = 'xerox';
        rawFileSettings.color = 'bw';
        rawFileSettings.color_mode = 'bw';
      } else {
        const normalizedFileColor = String(rawFileSettings.color || rawFileSettings.color_mode || 'bw').toLowerCase() === 'color' ? 'color' : 'bw';
        rawFileSettings.color = normalizedFileColor;
        rawFileSettings.color_mode = normalizedFileColor;
      }

      return {
        stored_name: storedName,
        original_name: file.originalName || `Document-${idx + 1}`,
        storage_key: storageKey,
        checksum_sha256: checksum,
        pages: file.pages || 1,
        settings: rawFileSettings
      };
    }));
  } catch (error) {
    try {
      await releaseOrderQuota({ shopId: shop.id, reservationIds: quotaReservationIds });
    } catch (releaseError) {
      console.error('[Jobs] Failed to release quota reservations after file promotion failed:', {
        shopId: shop.id,
        orderId,
        reservationIds: quotaReservationIds,
        error: releaseError.message
      });
    }
    throw error;
  }

  const orderNumber = `PN-${orderId.split('-')[1] || Math.floor(1000 + Math.random() * 9000)}`;
  const primarySettings = orderFiles[0]?.settings || {};

  const isCash = paymentStatus === 'pay_at_counter' || paymentMethod === 'cash';
  const effectivePaymentStatus = isCash ? 'pay_at_counter' : 'pending';

  const trackingTokenValue = crypto.randomBytes(24).toString('hex');
  const newOrder = {
    id: orderId,
    order_number: orderNumber,
    tracking_token: trackingTokenValue,
    summary: {
      tracking_token: trackingTokenValue,
      subscription_quota_reservations: quotaReservationIds
    },
    shop_id: shop.id,
    customer_name: customer_name || 'Walk-in Customer',
    customer_phone: customer_phone || '',
    type: 'print',
    files: orderFiles,
    print_config: {
      print_type: (primarySettings.printType || primarySettings.print_type) === 'xerox' ? 'xerox' : 'printer',
      color_mode: (primarySettings.printType || primarySettings.print_type) === 'xerox'
        ? 'bw'
        : (String(primarySettings.color || primarySettings.color_mode || 'bw').toLowerCase() === 'color' ? 'color' : 'bw'),
      sides: primarySettings.sides === 'double'
        ? (String(primarySettings.orientation || 'portrait').toLowerCase() === 'landscape' ? 'double_short' : 'double_long')
        : (primarySettings.sides || 'single'),
      paper_size: primarySettings.paperSize || primarySettings.paper_size || 'A4',
      copies: Number(primarySettings.copies) || 1,
      orientation: primarySettings.orientation || 'portrait',
      pages_per_sheet: Number(primarySettings.pagesPerSheet ?? primarySettings.pages_per_sheet ?? 1),
      scaling: primarySettings.scaling || 'fit',
      scale_percent: Number(primarySettings.scalePercent ?? primarySettings.scale_percent ?? 100),
      margins: primarySettings.margins || 'default',
      paper_tray: primarySettings.paperTray || primarySettings.paper_tray || 'default',
      page_range: primarySettings.pageRange === 'custom'
        ? (primarySettings.pageRangeInput || primarySettings.page_range || '')
        : (primarySettings.pageRange === 'current' ? '1' : ''),
      print_order: (primarySettings.printOrder || primarySettings.print_order || 'normal').toLowerCase(),
      collate: primarySettings.collate !== false
    },
    pricing_breakdown: {
      pages: quote.totalPages,
      copies: quote.totalCopies,
      total_amount: quote.total,
      discount_amount: quote.discountAmount,
      discount_percent: quote.discountPercent,
      items: quote.items,
      pricing_version: quote.pricing_version
    },
    payment: {
      method: isCash ? 'cash' : 'upi',
      status: effectivePaymentStatus
    },
    subscription_quota_reservations: quotaReservationIds,
    status: 'queued',
    created_at: new Date().toISOString()
  };

  try {
    await persistOrder(newOrder);
    orderPersisted = true;
    try {
      await commitOrderQuota({ shopId: shop.id, reservationIds: quotaReservationIds });
    } catch (error) {
      console.error('[Jobs] Quota reservation remains held after order persistence:', {
        shopId: shop.id,
        orderId,
        reservationIds: quotaReservationIds,
        error: error.message
      });
    }
  } catch (error) {
    if (!orderPersisted) {
      try {
        await releaseOrderQuota({ shopId: shop.id, reservationIds: quotaReservationIds });
      } catch (releaseError) {
        console.error('[Jobs] Failed to release quota reservations after persistence failure:', {
          shopId: shop.id,
          orderId,
          reservationIds: quotaReservationIds,
          error: releaseError.message
        });
      }
    }
    throw error;
  }

  // Broadcast WebSocket events to CORRECT rooms
  const io = req.app.get('io');
  if (io) {
    // 1. Send live order event to merchant dashboard room
    io.to(`shop_${shop.id}`).emit('ORDER_CREATED', publicOrder(newOrder));

    // 2. Dispatch to Desktop Print Agent room ONLY once payment is completed (paid)
    if (newOrder.payment.status === 'paid') {
      const payload = createAgentJobPayload(newOrder);
      dispatchActiveAgentJob(io, shop, payload);
    }
  }

  return res.json({
    success: true,
    orderId,
    orderNumber,
    trackingToken: newOrder.tracking_token,
    amount: quote.total,
    totalPages: quote.totalPages,
    status: 'queued',
    paymentStatus: effectivePaymentStatus,
    quote
  });
}

/**
 * Legacy agent file download redirecting through private storage
 */
router.get('/agent/jobs/:jobId/files/:storedName', (req, res) => {
  const { storedName } = req.params;
  const safeName = path.basename(storedName || '');
  try {
    const filePath = localFileStorage.resolveForRead(null, safeName);
    res.sendFile(filePath);
  } catch {
    return res.status(404).json({ success: false, message: 'File not found on server.' });
  }
});

export default router;
