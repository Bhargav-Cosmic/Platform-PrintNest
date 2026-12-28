import express from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { execFileSync } from 'child_process';
import { randomBytes, randomInt, timingSafeEqual } from 'crypto';
import { v4 as uuidv4 } from 'uuid';
import { PDFDocument } from 'pdf-lib';
import { customerOrder, publicOrder, store, defaultStationeryProducts } from '../data/store.js';
import { createAgentJobPayload } from '../services/fileAccess.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { getShopAvailability } from '../services/shopAvailability.js';
import { validatePrintOptions, calculateShopOrderQuote, normalizeAndValidatePrintSettings, SUPPORTED_NUP_VALUES } from '../services/printOptions.js';
import { evaluateShopCoupon, getShopCoupons, normalizeCouponCode } from '../services/coupons.js';
import { localFileStorage, localStorageRoot } from '../services/storage/localFileStorage.js';
import { fileStorage, activeStorageMode } from '../services/storage/index.js';
import { shopRepository, orderRepository, customerRepository, activeDatabaseMode } from '../repositories/index.js';
import { isOfficeDocument, convertOfficeDocumentToPdf } from '../services/officeConverter.js';
import { findCustomerSession, verifyCustomerSession, verifyShopSession } from './auth.js';
import { prepareProductOrder } from './products.js';
import { customerOwnsOrder, customerOrderQueryMatches } from '../services/orderAccess.js';
import { persistOrder } from '../services/orderPersistence.js';
import { commitOrderQuota, releaseOrderQuota, reserveOrderQuota } from '../services/subscriptions/orderQuota.js';
import { dispatchActiveAgentJob } from '../services/printAgentMethod.js';

const router = express.Router();

export async function resolveOrderShop(shopId, shopSlug) {
  if (activeDatabaseMode !== 'local') {
    const byId = shopId ? await shopRepository.getById(shopId) : null;
    const bySlug = shopSlug ? await shopRepository.getBySlug(shopSlug) : null;
    if (shopId && shopSlug) {
      if (byId && bySlug) return byId.id === bySlug.id ? bySlug : null;
      if (!byId && !bySlug && shopId === shopSlug) return null;
      if (!byId && shopId === shopSlug && bySlug) return bySlug;
      return null;
    }
    if (byId || bySlug) return byId || bySlug;
    if (shopId || shopSlug) return null;
    return shopRepository.getById('shop_smart_print');
  }
  const byId = shopId && (store.getShopById(shopId) || await shopRepository.getById(shopId));
  const bySlug = shopSlug && (store.getShopBySlug(shopSlug) || await shopRepository.getBySlug(shopSlug));
  if (shopId && shopSlug) {
    if (byId && bySlug) return byId.id === bySlug.id ? bySlug : null;
    if (!byId && shopId === shopSlug && bySlug) return bySlug;
    return null;
  }
  if (byId || bySlug) return byId || bySlug;
  return store.getShopById('shop_smart_print') || await shopRepository.getById('shop_smart_print');
}

function scanPdf(filePath) {
  const scannerPath = process.env.CLAMSCAN_PATH;
  if (!scannerPath) {
    if (process.env.REQUIRE_MALWARE_SCAN === 'true') {
      return { status: 'unavailable', error: 'A malware scanner is required but is not configured.' };
    }
    return { status: 'not_configured' };
  }
  try {
    execFileSync(scannerPath, ['--no-summary', filePath], { stdio: 'pipe', timeout: 30_000 });
    return { status: 'clean' };
  } catch (error) {
    if (error.status === 1) return { status: 'infected' };
    return { status: 'unavailable', error: 'The malware scanner could not complete this file scan.' };
  }
}

function removeUploadedFiles(files = []) {
  for (const file of files) {
    try { localFileStorage.deleteObject(`temporary/${file.filename}`); } catch { /* best-effort cleanup */ }
  }
}

// Upload configuration for temporary uploads
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, localFileStorage.directory('temporary'));
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const uniqueName = `doc_${Date.now()}_${uuidv4().substring(0, 8)}${ext}`;
    cb(null, uniqueName);
  }
});

function fileFilter(req, file, callback) {
  const ext = path.extname(file.originalname).toLowerCase();
  const allowed = [
    '.pdf', '.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp',
    '.doc', '.docx', '.dot', '.dotx', '.docm',
    '.xls', '.xlsx', '.xlsm', '.xlsb', '.xlt', '.xltx',
    '.ppt', '.pptx', '.pptm', '.pot', '.potx', '.pps', '.ppsx',
    '.odt', '.ods', '.odp', '.rtf', '.txt', '.csv', '.md', '.json', '.xml', '.log'
  ];
  const mime = String(file.mimetype || '').toLowerCase();
  if (allowed.includes(ext) || isOfficeDocument(file.originalname, mime) || mime.startsWith('image/') || mime === 'application/pdf') {
    return callback(null, true);
  }
  callback(new Error('Unsupported file format. Upload PDF, Word, Excel, PowerPoint, OpenDocument, Text/CSV, or Image files.'));
}

const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: 100 * 1024 * 1024, files: 20 }
});

const legacyUpload = multer({
  storage,
  fileFilter: (req, file, cb) => {
    if (path.extname(file.originalname).toLowerCase() !== '.pdf' || (file.mimetype && file.mimetype !== 'application/pdf' && file.mimetype !== 'application/octet-stream')) {
      return cb(new Error('Only PDF documents are currently supported by the print agent.'));
    }
    cb(null, true);
  },
  limits: { fileSize: 20 * 1024 * 1024, files: 5 }
});

/**
 * Helper to convert an image file (.jpg, .jpeg, .png) to a standard single-page PDF
 */
export async function ensurePdfDocument(filePath, originalName, mimeType) {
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
      console.warn('[Orders] pdf-lib could not parse catalog, using regex fallback:', pdfErr.message);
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

  // Convert Office Document (Word, Excel, PowerPoint, Text, CSV)
  if (isOfficeDocument(originalName, mimeType)) {
    const outputDir = path.dirname(filePath);
    const converted = await convertOfficeDocumentToPdf(filePath, originalName, outputDir);
    try {
      if (fs.existsSync(filePath) && filePath !== converted.pdfPath) {
        fs.unlinkSync(filePath);
      }
    } catch (_) {}
    return {
      pdfPath: converted.pdfPath,
      pageCount: Math.max(1, converted.pageCount)
    };
  }

  // Convert image to PDF
  const imageBytes = fs.readFileSync(filePath);
  const pdfDoc = await PDFDocument.create();
  let img = null;
  try {
    if (mimeType === 'image/png' || ext === '.png') {
      img = await pdfDoc.embedPng(imageBytes);
    } else if (mimeType === 'image/jpeg' || mimeType === 'image/jpg' || ext === '.jpg' || ext === '.jpeg') {
      img = await pdfDoc.embedJpg(imageBytes);
    } else {
      try {
        img = await pdfDoc.embedPng(imageBytes);
      } catch (_) {
        img = await pdfDoc.embedJpg(imageBytes);
      }
    }
  } catch (imgErr) {
    console.warn(`[Orders] Could not directly embed image ${originalName} with pdf-lib:`, imgErr.message);
    const outputDir = path.dirname(filePath);
    try {
      const converted = await convertOfficeDocumentToPdf(filePath, originalName, outputDir);
      if (converted && converted.pdfPath && fs.existsSync(converted.pdfPath)) {
        if (fs.existsSync(filePath) && filePath !== converted.pdfPath) {
          try { fs.unlinkSync(filePath); } catch (_) {}
        }
        return converted;
      }
    } catch (_) {}

    // Fallback: create a clean valid A4 PDF
    const fallbackPage = pdfDoc.addPage([595.28, 841.89]);
    fallbackPage.drawText(`Image Document: ${originalName || 'Image'}`, {
      x: 50,
      y: 780,
      size: 14
    });
  }

  if (img) {
    const page = pdfDoc.addPage([img.width, img.height]);
    page.drawImage(img, {
      x: 0,
      y: 0,
      width: img.width,
      height: img.height
    });
  }

  const pdfBytes = await pdfDoc.save();
  // Overwrite file with PDF bytes and ensure .pdf extension
  const baseNoExt = filePath.replace(/\.[^/.]+$/, '');
  const newPdfPath = `${baseNoExt}.pdf`;
  fs.writeFileSync(newPdfPath, pdfBytes);
  if (newPdfPath !== filePath) {
    try { fs.unlinkSync(filePath); } catch { /* cleanup */ }
  }

  return {
    pdfPath: newPdfPath,
    pageCount: 1
  };
}

/**
 * Parse a custom page range string like "1-3, 5, 8-10" safely
 */
export function parsePageRangeString(input = '', maxPages = 1) {
  const pages = new Set();
  const safeMax = Math.max(1, Number(maxPages) || 1);
  const parts = String(input).split(',');
  for (const raw of parts) {
    const part = raw.trim();
    if (!part) continue;
    if (/^\d+$/.test(part)) {
      const p = parseInt(part, 10);
      if (p >= 1 && p <= safeMax) pages.add(p);
    } else {
      const match = part.match(/^(\d+)\s*-\s*(\d+)$/);
      if (match) {
        const start = parseInt(match[1], 10);
        const end = parseInt(match[2], 10);
        if (start <= end) {
          const clampedStart = Math.max(1, start);
          const clampedEnd = Math.min(safeMax, end);
          for (let i = clampedStart; i <= clampedEnd; i++) pages.add(i);
        }
      }
    }
  }
  return pages.size > 0 ? Array.from(pages).sort((a, b) => a - b) : Array.from({ length: safeMax }, (_, i) => i + 1);
}

/**
 * Authoritative Server-Side Pricing Engine
 * Delegates to the centralized calculateShopOrderQuote in printOptions.js
 */
export function calculateOrderQuote(shop, files = []) {
  return calculateShopOrderQuote(shop, files);
}

async function mapWithConcurrency(items, concurrency, fn) {
  if (!Array.isArray(items) || items.length === 0) return [];
  const results = new Array(items.length);
  const limit = Math.max(1, Math.min(concurrency, items.length));
  let nextIdx = 0;
  async function worker() {
    while (nextIdx < items.length) {
      const idx = nextIdx++;
      results[idx] = await fn(items[idx], idx);
    }
  }
  await Promise.all(Array.from({ length: limit }, worker));
  return results;
}

/**
 * CANONICAL MULTI-FILE UPLOAD ENDPOINT
 * POST /api/orders/upload
 */
router.post('/upload', upload.array('documents', 20), async (req, res) => {
  try {
    if (!req.files || req.files.length === 0) {
      return res.status(400).json({ success: false, message: 'No documents were uploaded.' });
    }

    const jobId = `JOB-${Date.now().toString(36).toUpperCase()}-${uuidv4().substring(0, 4).toUpperCase()}`;

    const fileResults = await mapWithConcurrency(req.files, 4, async (file) => {
      const sourceScan = scanPdf(file.path);
      if (sourceScan.status === 'infected') {
        localFileStorage.quarantineUpload(file.filename);
        return { errorStatus: 400, errorMessage: `${file.originalname} was quarantined because the malware scanner detected a threat.`, handledFilename: file.filename };
      }
      if (sourceScan.status === 'unavailable') {
        localFileStorage.quarantineUpload(file.filename);
        return { errorStatus: 503, errorMessage: sourceScan.error, handledFilename: file.filename };
      }

      // Ensure file is converted to a PDF and count pages
      const { pdfPath, pageCount } = await ensurePdfDocument(file.path, file.originalname, file.mimetype);
      const storedFileName = path.basename(pdfPath);

      // Validate PDF signature asynchronously
      const fh = await fs.promises.open(pdfPath, 'r');
      const header = Buffer.alloc(5);
      try {
        await fh.read(header, 0, 5, 0);
      } finally {
        await fh.close();
      }

      if (header.toString('ascii') !== '%PDF-') {
        localFileStorage.quarantineUpload(storedFileName);
        return { errorStatus: 400, errorMessage: `${file.originalname} is not a valid PDF or image document.`, handledFilename: storedFileName };
      }

      const scan = scanPdf(pdfPath);
      if (scan.status === 'infected') {
        localFileStorage.quarantineUpload(storedFileName);
        return { errorStatus: 400, errorMessage: `${file.originalname} was quarantined because the malware scanner detected a threat.`, handledFilename: storedFileName };
      }
      if (scan.status === 'unavailable') {
        localFileStorage.quarantineUpload(storedFileName);
        return { errorStatus: 503, errorMessage: scan.error, handledFilename: storedFileName };
      }

      const stat = await fs.promises.stat(pdfPath);
      if (activeStorageMode === 'supabase') {
        try {
          const pdfBuffer = await fs.promises.readFile(pdfPath);
          await fileStorage.uploadBuffer(`temporary/${storedFileName}`, pdfBuffer, 'application/pdf');
        } catch (cloudErr) {
          console.warn(`[Orders] Cloud temporary upload failed for ${storedFileName}:`, cloudErr.message);
        }
      }

      return {
        file: {
          storedName: storedFileName,
          originalName: file.originalname,
          size: stat.size,
          mimeType: 'application/pdf',
          pages: pageCount
        }
      };
    });

    const firstFailure = fileResults.find(r => r && r.errorStatus);
    if (firstFailure) {
      removeUploadedFiles(req.files.filter(item => item.filename !== firstFailure.handledFilename));
      return res.status(firstFailure.errorStatus).json({ success: false, message: firstFailure.errorMessage });
    }

    const processedFiles = fileResults.map(r => r.file);

    return res.json({
      success: true,
      jobId,
      files: processedFiles
    });
  } catch (error) {
    console.error('[Orders] Upload error:', error);
    return res.status(500).json({ success: false, message: error.message || 'Error processing document upload.' });
  }
});

export function resolvePreviewFile(storedName) {
  if (typeof storedName !== 'string' || !storedName) return null;
  const cleanName = path.basename(storedName);
  if (!/^[a-zA-Z0-9_.-]+\.(pdf|jpg|jpeg|png|webp|gif|bmp)$/i.test(cleanName)) {
    return null;
  }
  const tempPath = path.join(localFileStorage.directory('temporary'), cleanName);
  if (fs.existsSync(tempPath)) return { path: tempPath, name: cleanName, bucket: 'temporary' };
  const procPath = path.join(localFileStorage.directory('processing'), cleanName);
  if (fs.existsSync(procPath)) return { path: procPath, name: cleanName, bucket: 'processing' };
  const rootPath = path.join(localStorageRoot, cleanName);
  if (fs.existsSync(rootPath)) return { path: rootPath, name: cleanName, bucket: 'root' };
  return null;
}

export function getFileMimeType(fileName) {
  const ext = path.extname(fileName).toLowerCase();
  switch (ext) {
    case '.pdf': return 'application/pdf';
    case '.jpg':
    case '.jpeg': return 'image/jpeg';
    case '.png': return 'image/png';
    case '.webp': return 'image/webp';
    default: return 'application/octet-stream';
  }
}

/**
 * TEMPORARY PREVIEW ENDPOINT FOR CUSTOMER UPLOADS
 * GET /api/orders/preview/:storedName/info
 */
router.get('/preview/:storedName/info', async (req, res) => {
  const { storedName } = req.params;
  const fileInfo = resolvePreviewFile(storedName);
  if (!fileInfo) {
    return res.status(404).json({ success: false, message: 'Preview not available.' });
  }

  try {
    const stats = fs.statSync(fileInfo.path);
    const mimeType = getFileMimeType(fileInfo.name);
    let pageCount = 1;

    if (mimeType === 'application/pdf') {
      try {
        const bytes = fs.readFileSync(fileInfo.path);
        const pdf = await PDFDocument.load(bytes, { ignoreEncryption: true });
        pageCount = Math.max(1, pdf.getPageCount());
      } catch (err) {
        console.warn('[Preview] PDF info read fallback:', err.message);
      }
    }

    return res.json({
      success: true,
      fileName: fileInfo.name,
      size: stats.size,
      mimeType,
      pageCount
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Error retrieving preview metadata.' });
  }
});

/**
 * EXTRACT SINGLE PAGE PREVIEW
 * GET /api/orders/preview/:storedName/page/:pageNum
 */
router.get('/preview/:storedName/page/:pageNum', async (req, res) => {
  const { storedName, pageNum } = req.params;
  const fileInfo = resolvePreviewFile(storedName);
  if (!fileInfo) {
    return res.status(404).json({ success: false, message: 'Preview not available.' });
  }

  const mimeType = getFileMimeType(fileInfo.name);
  if (mimeType !== 'application/pdf') {
    res.setHeader('Content-Type', mimeType);
    res.setHeader('Content-Disposition', `inline; filename="${fileInfo.name}"`);
    return fs.createReadStream(fileInfo.path).pipe(res);
  }

  try {
    const bytes = fs.readFileSync(fileInfo.path);
    const srcDoc = await PDFDocument.load(bytes, { ignoreEncryption: true });
    const totalPages = srcDoc.getPageCount();
    const reqPage = parseInt(pageNum, 10);
    const pageIdx = Math.max(0, Math.min(totalPages - 1, (isNaN(reqPage) ? 1 : reqPage) - 1));

    const subDoc = await PDFDocument.create();
    const [copiedPage] = await subDoc.copyPages(srcDoc, [pageIdx]);
    subDoc.addPage(copiedPage);
    const singlePdfBytes = await subDoc.save();

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="page_${pageIdx + 1}.pdf"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.send(Buffer.from(singlePdfBytes));
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Error extracting page preview.' });
  }
});

/**
 * TEMPORARY PREVIEW ENDPOINT FOR CUSTOMER UPLOADS
 * GET /api/orders/preview/:storedName
 */
router.get('/preview/:storedName', (req, res) => {
  const { storedName } = req.params;
  const fileInfo = resolvePreviewFile(storedName);
  if (!fileInfo) {
    return res.status(404).send('Preview not available.');
  }

  try {
    const stats = fs.statSync(fileInfo.path);
    const mimeType = getFileMimeType(fileInfo.name);
    const range = req.headers.range;

    res.setHeader('Content-Type', mimeType);
    res.setHeader('Content-Disposition', `inline; filename="${fileInfo.name}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Accept-Ranges', 'bytes');

    if (range) {
      const parts = range.replace(/bytes=/, '').split('-');
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? parseInt(parts[1], 10) : stats.size - 1;

      if (start >= stats.size || end >= stats.size) {
        res.setHeader('Content-Range', `bytes */${stats.size}`);
        return res.status(416).end();
      }

      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${stats.size}`);
      res.setHeader('Content-Length', (end - start) + 1);
      return fs.createReadStream(fileInfo.path, { start, end }).pipe(res);
    }

    res.setHeader('Content-Length', stats.size);
    return fs.createReadStream(fileInfo.path).pipe(res);
  } catch (err) {
    return res.status(500).send('Error streaming preview.');
  }
});

/**
 * CANONICAL SERVER PRICING QUOTE ENDPOINT
 * POST /api/orders/quote
 */
router.post('/quote', async (req, res) => {
  try {
    const { shopId, shopSlug, files } = req.body;
    const shop = await resolveOrderShop(shopId, shopSlug);

    if (!shop) {
      return res.status(404).json({ success: false, message: 'Shop not found' });
    }

    if (!Array.isArray(files) || files.length === 0) {
      return res.status(400).json({ success: false, message: 'Provide at least one file to quote.' });
    }

    const quote = calculateOrderQuote(shop, files);
    return res.json({
      success: true,
      data: quote,
      quote
    });
  } catch (error) {
    console.error('[Orders] Quote error:', error);
    return res.status(500).json({ success: false, message: 'Unable to calculate quote.' });
  }
});

/**
 * VALIDATE & APPLY SHOP COUPON ENDPOINT
 * POST /api/orders/validate-coupon
 */
router.post('/validate-coupon', async (req, res) => {
  try {
    const { shopId, shopSlug, couponCode, code, files = [], products = [] } = req.body || {};
    const shop = await resolveOrderShop(shopId, shopSlug);
    if (!shop) {
      return res.status(404).json({ success: false, message: 'Shop not found.' });
    }

    let printingSubtotal = Number(req.body?.printingSubtotal);
    if (Array.isArray(files) && files.length > 0) {
      printingSubtotal = calculateOrderQuote(shop, files).total;
    } else if (!Number.isFinite(printingSubtotal) || printingSubtotal < 0) {
      printingSubtotal = 0;
    }

    let productSubtotal = Number(req.body?.productSubtotal);
    if (Array.isArray(products) && products.length > 0) {
      const catalog = activeDatabaseMode !== 'local'
        ? await store.getShopProductsFromDb(shop.id, store.getShopById(shop.id) || shop)
        : store.ensureShopProducts(shop);
      const prepared = prepareProductOrder(catalog, products);
      if (prepared.error) {
        return res.status(400).json({ success: false, message: prepared.error });
      }
      productSubtotal = prepared.totalAmount;
    } else if (!Number.isFinite(productSubtotal) || productSubtotal < 0) {
      productSubtotal = 0;
    }

    const evaluation = evaluateShopCoupon({
      shop,
      code: couponCode || code || '',
      printingSubtotal,
      productSubtotal,
    });
    if (!evaluation.valid) {
      return res.status(400).json({ success: false, message: evaluation.error });
    }

    return res.json({
      success: true,
      data: evaluation,
    });
  } catch (error) {
    console.error('[Orders] Coupon validation error:', error);
    return res.status(500).json({ success: false, message: 'Unable to validate coupon right now.' });
  }
});

/**
 * CANONICAL ORDER CREATION ENDPOINT
 * POST /api/orders (and alias POST /api/orders/create)
 */
export async function buildCanonicalOrderQuoteContext({ body = {}, authenticatedCustomer = null } = {}) {
  const {
    shopId,
    shopSlug,
    customer_name,
    customer_phone,
    customer_email,
    files = []
  } = body;

  // SECURITY PRECHECK: Customer Identity Verification
  if (body.customer_id) {
    if (!authenticatedCustomer) {
      return { errorStatus: 401, errorMessage: 'Unauthenticated requests cannot specify customer_id.' };
    }
    if (body.customer_id !== authenticatedCustomer.id) {
      return { errorStatus: 403, errorMessage: 'Supplied customer_id does not match the authenticated session.' };
    }
  }

  const finalCustomerId = authenticatedCustomer ? authenticatedCustomer.id : null;
  const finalCustomerEmail = authenticatedCustomer ? (authenticatedCustomer.email || customer_email || '') : (customer_email || '');
  const finalCustomerName = customer_name || (authenticatedCustomer ? authenticatedCustomer.name : 'Walk-in Customer');

  const shop = await resolveOrderShop(shopId, shopSlug);
  if (!shop) return { errorStatus: 404, errorMessage: 'Shop not found' };

  // Shop availability check
  if (shop.status === 'suspended') {
    return { errorStatus: 403, errorMessage: 'This shop is currently suspended.' };
  }

  const productsInput = body.products || body.product_items || body.items || [];
  const hasFiles = Array.isArray(files) && files.length > 0;
  const hasProducts = Array.isArray(productsInput) && productsInput.length > 0;

  if (!hasFiles && !hasProducts) {
    return { errorStatus: 400, errorMessage: 'No documents or products provided for order creation.' };
  }

  let preparedProducts = null;
  let catalog = null;
  if (hasProducts) {
    catalog = activeDatabaseMode !== 'local'
      ? await store.getShopProductsFromDb(shop.id, store.getShopById(shop.id) || shop)
      : store.ensureShopProducts(shop);
    preparedProducts = prepareProductOrder(catalog, productsInput);
    if (preparedProducts.error) {
      return { errorStatus: 400, errorMessage: preparedProducts.error };
    }
  }

  // Authoritative Server-Side Quote Calculation (NEVER trust client total!)
  const quote = hasFiles ? calculateOrderQuote(shop, files) : null;
  const printingCharges = quote ? quote.total : 0;
  const productCharges = preparedProducts ? preparedProducts.totalAmount : 0;

  let appliedCoupon = null;
  let couponDiscount = 0;
  const rawCouponCode = body.couponCode || body.coupon_code || '';
  if (String(rawCouponCode).trim()) {
    const couponEval = evaluateShopCoupon({
      shop,
      code: rawCouponCode,
      printingSubtotal: printingCharges,
      productSubtotal: productCharges,
    });
    if (!couponEval.valid) {
      return { errorStatus: 400, errorMessage: couponEval.error };
    }
    appliedCoupon = couponEval.coupon;
    couponDiscount = couponEval.discountAmount;
  }

  const authoritativeTotal = Number(Math.max(0, printingCharges + productCharges - couponDiscount).toFixed(2));

  return {
    shop,
    files,
    hasFiles,
    hasProducts,
    catalog,
    preparedProducts,
    quote,
    printingCharges,
    productCharges,
    appliedCoupon,
    couponDiscount,
    authoritativeTotal,
    finalCustomerId,
    finalCustomerEmail,
    finalCustomerName,
    customer_phone
  };
}

async function createCanonicalOrderWithReservation(ctx, options, orderId, quotaReservationIds, state) {
  const { payment = null, status = 'queued', app = null, emitCreatedEvent = true } = options;
  const {
    shop, files, hasFiles, hasProducts, catalog, preparedProducts,
    quote, printingCharges, productCharges, appliedCoupon, couponDiscount, authoritativeTotal,
    finalCustomerId, finalCustomerEmail, finalCustomerName, customer_phone
  } = ctx;

  if (preparedProducts && catalog) {
    for (const update of preparedProducts.inventoryUpdates) {
      const prod = catalog.find(p => p.id === update.id);
      if (prod) {
        prod.stock = update.stock;
        if (prod.stock === 0) prod.available = false;
      }
    }
    store.persistShops();
    await store.syncProductsToDb(shop.id, catalog, { markInitialized: true }).catch((err) => {
      console.warn('[Orders] Stock sync warning after order creation:', err.message);
    });
  }

  if (appliedCoupon) {
    const currentCoupons = getShopCoupons(shop);
    const updatedCoupons = currentCoupons.map(c =>
      normalizeCouponCode(c.code) === normalizeCouponCode(appliedCoupon.code)
        ? { ...c, used_count: Number(c.used_count || 0) + 1, updated_at: new Date().toISOString() }
        : c
    );
    store.updateShop(shop.id, {
      settings: { ...(shop.settings || {}), coupons: updatedCoupons }
    });
  }

  // Promote files from temporary to processing storage (in parallel so multi-file checkouts don't block sequentially)
  const promotedFiles = hasFiles
    ? await mapWithConcurrency(files, 6, async (f) => {
      const storedName = path.basename(f.storedName || '');
      let storageKey;
      try {
        storageKey = localFileStorage.promoteUpload(storedName);
      } catch (err) {
        // If already promoted, or local temporary copy was wiped on restart
        storageKey = `processing/${storedName}`;
      }

      const filePath = localFileStorage.getPath(storageKey);
      const localExists = fs.existsSync(filePath);
      const checksum = localExists ? localFileStorage.checksumFile(filePath) : null;

      if (activeStorageMode === 'supabase') {
        let promotedCloud = false;
        if (typeof fileStorage.promoteUpload === 'function') {
          try {
            storageKey = await fileStorage.promoteUpload(storedName);
            promotedCloud = true;
          } catch (_) {
            // Fall through to uploadBuffer below if temporary object wasn't uploaded to cloud yet
          }
        }
        if (!promotedCloud && localExists) {
          try {
            const pdfBuffer = await fs.promises.readFile(filePath);
            await fileStorage.uploadBuffer(storageKey, pdfBuffer, 'application/pdf');
          } catch (cloudErr) {
            console.warn(`[Orders] Cloud storage sync skipped for ${storageKey}:`, cloudErr.message);
          }
        }
      }

      const rawFileSettings = (f.settings && typeof f.settings === 'object') ? { ...f.settings } : {};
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
        original_name: f.originalName || 'Document.pdf',
        stored_name: storedName,
        storage_key: storageKey,
        checksum_sha256: checksum,
        pages: Number(f.pages) || 1,
        settings: rawFileSettings
      };
    })
    : [];

  const orderNumber = `PN-${Math.floor(1000 + Math.random() * 9000)}`;
  const primarySettings = promotedFiles[0]?.settings || {};
  const trackingTokenValue = randomBytes(24).toString('hex');
  const fileAccessPin = hasFiles ? String(randomInt(1000, 10000)) : null;

  const newOrder = {
    id: orderId,
    order_number: orderNumber,
    tracking_token: trackingTokenValue,
    summary: {
      tracking_token: trackingTokenValue,
      subscription_quota_reservations: quotaReservationIds,
      ...(fileAccessPin ? {
        file_privacy: {
          pin: fileAccessPin,
          unlocked_until: null,
          last_unlocked_by: null
        }
      } : {})
    },
    shop_id: shop.id,
    customer_name: finalCustomerName,
    customer_phone: customer_phone || '',
    customer_email: finalCustomerEmail || '',
    customer_id: finalCustomerId,
    type: hasFiles && hasProducts ? 'mixed' : (hasProducts ? 'product_pickup' : 'print'),
    files: promotedFiles.map(f => ({
      original_name: f.original_name,
      stored_name: f.stored_name,
      storage_key: f.storage_key,
      checksum_sha256: f.checksum_sha256,
      pages: f.pages,
      settings: f.settings
    })),
    products: preparedProducts ? preparedProducts.orderItems : [],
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
      page_range: (primarySettings.pageRange || primarySettings.page_selection) === 'custom'
        ? (primarySettings.pageRangeInput || primarySettings.page_range_input || primarySettings.page_range || '')
        : ((primarySettings.pageRange || primarySettings.page_selection) === 'current'
          ? '1'
          : (primarySettings.pageRangeInput || primarySettings.page_range_input || primarySettings.page_range || '')),
      print_order: (primarySettings.printOrder || primarySettings.print_order || 'normal').toLowerCase(),
      collate: primarySettings.collate !== false
    },
    pricing_version: quote?.pricing_version || shop.pricing_version || 1,
    pricing_snapshot: structuredClone(shop.pricing || {}),
    pricing_breakdown: {
      printing_charges: printingCharges,
      product_charges: productCharges,
      coupon_code: appliedCoupon?.code || null,
      coupon_discount: couponDiscount || 0,
      total_amount: authoritativeTotal,
      pages: quote?.totalPages || 0,
      copies: quote?.totalCopies || 0,
      sheets: quote?.totalSheets || quote?.totalImpressions || 0,
      physical_sheets: quote?.totalSheets || 0,
      gross_total: quote ? quote.grossTotal : productCharges,
      discount_amount: quote ? quote.discountAmount : 0,
      discount_percent: quote ? quote.discountPercent : 0,
      service_charge: quote?.serviceCharge || 0,
      min_order_amount: quote?.minOrderAmount || 0,
      min_order_adjustment: quote?.minOrderAdjustment || 0,
      items: quote?.items || [],
      products: preparedProducts ? preparedProducts.orderItems : [],
      pricing_version: quote?.pricing_version || shop.pricing_version || 1,
      pricing_snapshot: structuredClone(shop.pricing || {})
    },
    coupon: appliedCoupon ? { ...appliedCoupon, discount_amount: couponDiscount } : null,
    subscription_quota_reservations: quotaReservationIds,
    payment: payment || { method: 'cash', status: 'pay_at_counter' },
    status,
    created_at: new Date().toISOString()
  };

  const io = app?.get ? app.get('io') : null;
  const shouldDispatchNow = Boolean(io && emitCreatedEvent && hasFiles && newOrder.payment.status === 'paid');
  if (shouldDispatchNow) {
    newOrder.dispatched_to_agent_at = new Date().toISOString();
  }

  await persistOrder(newOrder);
  state.persisted = true;

  const postPersistTasks = [
    commitOrderQuota({ shopId: shop.id, reservationIds: quotaReservationIds }).catch((error) => {
      console.error('[Orders] Quota reservation remains held after order persistence:', {
        shopId: shop.id,
        orderId,
        reservationIds: quotaReservationIds,
        error: error.message
      });
    })
  ];

  // If customer phone is present, update or create customer record in parallel with quota commit
  if (customer_phone) {
    postPersistTasks.push((async () => {
      const existingCustomer = await customerRepository.get(customer_phone);
      if (!existingCustomer) {
        await customerRepository.create({
          id: `cust_${uuidv4().substring(0, 8)}`,
          name: finalCustomerName || 'Customer',
          phone: customer_phone,
          created_at: new Date().toISOString()
        });
      }
    })());
  }

  await Promise.all(postPersistTasks);

  // Create real notification for customer
  try {
    store.createNotification({
      customer_id: newOrder.customer_id,
      customer_phone: newOrder.customer_phone,
      order_id: newOrder.id,
      title: 'Order Placed Successfully',
      message: `Your print order #${newOrder.order_number || newOrder.id} has been submitted to ${shop.name}.`,
      type: 'order_created'
    });
  } catch (_) {}

  // Broadcast Realtime Events with CORRECT Room Names
  if (io && emitCreatedEvent) {
    // 1. Send live order event to merchant dashboard room
    io.to(`shop_${shop.id}`).emit('ORDER_CREATED', publicOrder(newOrder));

    // 2. Dispatch to Desktop Print Agent room ONLY once payment is completed (paid).
    // Cash-at-counter (pay_at_counter) orders wait until shop admin collects cash in Dashboard.
    if (shouldDispatchNow) {
      const payload = createAgentJobPayload(newOrder);
      dispatchActiveAgentJob(io, shop, payload);
    }
  }

  return newOrder;
}

export async function finalizeCanonicalOrderCreation(ctx, options = {}) {
  const { shop, quote, files, hasFiles } = ctx;
  const orderId = `ORD-${Date.now().toString(36).toUpperCase()}-${Math.floor(1000 + Math.random() * 9000)}`;
  const quotaReservationIds = await reserveOrderQuota({
    shop,
    orderId,
    quote,
    files,
    hasFiles
  });
  const state = { persisted: false };

  try {
    return await createCanonicalOrderWithReservation(
      ctx,
      options,
      orderId,
      quotaReservationIds,
      state
    );
  } catch (error) {
    if (!state.persisted && quotaReservationIds.length > 0) {
      try {
        await releaseOrderQuota({ shopId: shop.id, reservationIds: quotaReservationIds });
      } catch (releaseError) {
        console.error('[Orders] Failed to release quota reservations after order creation failed:', {
          shopId: shop.id,
          orderId,
          reservationIds: quotaReservationIds,
          error: releaseError.message
        });
      }
    }
    throw error;
  }
}

export async function handleCanonicalOrderCreation(req, res) {
  try {
    const { paymentMethod = 'cash' } = req.body;

    const getHeader = (h) => (typeof req.get === 'function' ? req.get(h) : (req.headers && req.headers[h.toLowerCase()])) || '';
    const authorization = getHeader('authorization');
    const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : getHeader('x-customer-token');
    const authenticatedCustomer = token ? findCustomerSession(token) : null;

    const ctx = await buildCanonicalOrderQuoteContext({ body: req.body, authenticatedCustomer });
    if (ctx.errorStatus) {
      return res.status(ctx.errorStatus).json({ success: false, message: ctx.errorMessage });
    }

    const isCash = paymentMethod === 'cash' || paymentMethod === 'pay_at_counter';
    const paymentStatus = isCash ? 'pay_at_counter' : 'pending';
    const newOrder = await finalizeCanonicalOrderCreation(ctx, {
      payment: {
        method: isCash ? 'cash' : 'upi',
        status: paymentStatus
      },
      status: isCash ? 'queued' : 'awaiting_payment',
      app: req.app,
      emitCreatedEvent: true
    });

    return res.status(201).json({
      success: true,
      orderId: newOrder.id,
      orderNumber: newOrder.order_number,
      trackingToken: newOrder.tracking_token,
      amount: ctx.quote ? ctx.quote.total : ctx.authoritativeTotal,
      totalPages: ctx.quote ? ctx.quote.totalPages : 0,
      status: newOrder.status,
      paymentStatus: newOrder.payment.status,
      quote: ctx.quote,
      data: customerOrder(newOrder)
    });
  } catch (error) {
    console.error('[Orders] Creation error:', error);
    return res.status(Number.isInteger(error.statusCode) ? error.statusCode : 500)
      .json({ success: false, code: error.code, message: error.message || 'Error creating order.' });
  }
}

router.post('/', (req, res, next) => {
  // If multipart form data from legacy tests, hand off to legacy handler
  if (req.is('multipart/form-data')) return next();
  return handleCanonicalOrderCreation(req, res);
});

router.post('/create', (req, res, next) => {
  if (req.is('multipart/form-data')) return next();
  return handleCanonicalOrderCreation(req, res);
});

/**
 * DEVELOPMENT-ONLY PAYMENT SIMULATOR
 * POST /api/orders/:id/simulate-payment
 */
router.post('/:id/simulate-payment', async (req, res) => {
  if (process.env.NODE_ENV === 'production') {
    return res.status(403).json({ success: false, message: 'Payment simulation is disabled in production.' });
  }

  const order = await orderRepository.getById(req.params.id);
  if (!order) return res.status(404).json({ success: false, message: 'Order not found' });

  const updated = await orderRepository.update(order.id, {
    status: 'queued',
    payment: {
      ...order.payment,
      status: 'paid',
      simulated: true,
      verified_at: new Date().toISOString()
    }
  });

  const io = req.app.get('io');
  if (io) {
      io.to(`order_${order.id}`).emit('ORDER_STATUS_CHANGED', customerOrder(updated));
    io.to(`shop_${order.shop_id}`).emit('ORDER_PAID', publicOrder(updated));
    dispatchActiveAgentJob(io, store.getShopById(order.shop_id), createAgentJobPayload(updated));
  }

  return res.json({
    success: true,
    message: '[DEV ONLY] Payment simulated successfully. Order dispatched for printing.',
    data: customerOrder(updated)
  });
});

/**
 * CUSTOMER PAST ORDERS LOOKUP
 * GET /api/orders/customer/:phone
 */
router.get('/customer/:phone', verifyCustomerSession, async (req, res) => {
  if (!customerOrderQueryMatches(req.customer, req.params.phone)) {
    return res.status(403).json({ success: false, message: 'You are not authorized to view these orders.' });
  }
  const orders = await orderRepository.getByCustomer(req.customer.phone);
  return res.json({
    success: true,
    data: orders.map(customerOrder)
  });
});

/**
 * Existing Legacy/Single-file multipart /create endpoint for backward compatibility with tests
 */
router.post('/create', rateLimit({ windowMs: 60 * 60 * 1000, max: 20, keyPrefix: 'order-upload' }), legacyUpload.array('files', 5), async (req, res) => {
  const promotedStorageKeys = [];
  let quotaReservationIds = [];
  let createdOrderId = null;
  let orderPersisted = false;
  try {
    const {
      shop_id,
      customer_name,
      customer_phone,
      type = "print",
      page_count = 1,
      copies = 1,
      color_mode = "bw",
      sides = "single",
      paper_size = "A4",
      finishing,
      service_id
    } = req.body;

    const getHeader = (h) => (typeof req.get === 'function' ? req.get(h) : (req.headers && req.headers[h.toLowerCase()])) || '';
    const authorization = getHeader('authorization');
    const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : getHeader('x-customer-token');
    const authenticatedCustomer = token ? findCustomerSession(token) : null;

    if (req.body.customer_id) {
      if (!authenticatedCustomer) {
        removeUploadedFiles(req.files);
        return res.status(401).json({ success: false, message: 'Unauthenticated requests cannot specify customer_id.' });
      }
      if (req.body.customer_id !== authenticatedCustomer.id) {
        removeUploadedFiles(req.files);
        return res.status(403).json({ success: false, message: 'Supplied customer_id does not match the authenticated session.' });
      }
    }
    const finalCustomerId = authenticatedCustomer ? authenticatedCustomer.id : null;

    const shop = await shopRepository.getById(shop_id);
    if (!shop) {
      removeUploadedFiles(req.files);
      return res.status(404).json({ success: false, message: 'Shop not found' });
    }

    if (shop.status === 'suspended') {
      removeUploadedFiles(req.files);
      return res.status(403).json({ success: false, message: 'This shop is currently suspended by platform administrator.' });
    }
    const availability = getShopAvailability(shop);
    if (!availability.available) {
      removeUploadedFiles(req.files);
      return res.status(409).json({ success: false, message: availability.reason, code: 'SHOP_UNAVAILABLE' });
    }

    if (!['print', 'service'].includes(type)) {
      removeUploadedFiles(req.files);
      return res.status(400).json({ success: false, message: 'Choose a supported order type.' });
    }

    let parsedFinishing = finishing ?? [];
    if (typeof parsedFinishing === 'string') {
      try { parsedFinishing = JSON.parse(parsedFinishing); } catch {
        removeUploadedFiles(req.files);
        return res.status(400).json({ success: false, message: 'Invalid finishing options.' });
      }
    }

    let validatedOptions = null;
    if (type === 'print') {
      const result = validatePrintOptions(shop, { page_count, copies, color_mode, sides, paper_size, finishing: parsedFinishing });
      if (result.error) {
        removeUploadedFiles(req.files);
        return res.status(400).json({ success: false, message: result.error });
      }
      validatedOptions = result.value;
    }
    const selectedService = type === 'service' ? (shop.services || []).find(service => service.id === service_id && service.enabled) : null;
    if (type === 'service' && !selectedService) {
      removeUploadedFiles(req.files);
      return res.status(400).json({ success: false, message: 'That service is unavailable.' });
    }

    if (type === 'print' && (!req.files || req.files.length === 0)) {
      return res.status(400).json({ success: false, message: 'Upload at least one PDF to create a print order.' });
    }

    for (const file of req.files || []) {
      const descriptor = fs.openSync(file.path, 'r');
      const header = Buffer.alloc(5);
      fs.readSync(descriptor, header, 0, 5, 0);
      fs.closeSync(descriptor);
      if (header.toString('ascii') !== '%PDF-') {
        const quarantined = localFileStorage.quarantineUpload(file.filename);
        removeUploadedFiles((req.files || []).filter(item => item.filename !== file.filename));
        return res.status(400).json({ success: false, message: `${file.originalname} is not a valid PDF.` });
      }
      const scan = scanPdf(file.path);
      if (scan.status === 'infected') {
        localFileStorage.quarantineUpload(file.filename);
        removeUploadedFiles((req.files || []).filter(item => item.filename !== file.filename));
        return res.status(400).json({ success: false, message: `${file.originalname} was quarantined because the malware scanner detected a threat.` });
      }
      if (scan.status === 'unavailable') {
        removeUploadedFiles(req.files);
        return res.status(503).json({ success: false, message: scan.error });
      }
      file.malwareScanStatus = scan.status;
    }

    createdOrderId = `ORD-${uuidv4().replaceAll('-', '').toUpperCase()}`;
    quotaReservationIds = await reserveOrderQuota({
      shop,
      orderId: createdOrderId,
      quote: type === 'print'
        ? { items: [{ selectedPagesCount: validatedOptions.page_count, copies: validatedOptions.copies }] }
        : null,
      hasFiles: type === 'print'
    });

    const acceptedFiles = (req.files || []).map(file => {
      const storageKey = localFileStorage.promoteUpload(file.filename);
      promotedStorageKeys.push(storageKey);
      return { file, storageKey, checksum: localFileStorage.checksumFile(localFileStorage.getPath(storageKey)) };
    });

    const orderId = createdOrderId;
    const uploadedFiles = acceptedFiles.map(({ file: f, storageKey, checksum }) => ({
      original_name: f.originalname,
      stored_name: f.filename,
      storage_key: storageKey,
      checksum_sha256: checksum,
      malware_scan_status: f.malwareScanStatus,
      size_kb: Math.round(f.size / 1024),
      page_count: Number(page_count),
      expires_at: new Date(Date.now() + Number(process.env.UNPAID_FILE_RETENTION_HOURS || 24) * 60 * 60 * 1000).toISOString()
    }));

    let pricingBreakdown = {};
    if (type === "service") {
      pricingBreakdown = { total_amount: selectedService.price };
    } else {
      const quote = store.calculatePrice(shop, {
        pageCount: validatedOptions.page_count,
        copies: validatedOptions.copies,
        colorMode: validatedOptions.color_mode,
        sides: validatedOptions.sides,
        paperSize: validatedOptions.paper_size,
        finishing: validatedOptions.finishing
      });

      pricingBreakdown = {
        pages: validatedOptions.page_count,
        copies: validatedOptions.copies,
        effective_rate: quote.effectivePerPageRate,
        print_cost: quote.grossPrintCost,
        discount_amount: quote.discountAmount,
        finishing_cost: quote.finishingCost,
        total_amount: quote.finalTotal,
        pricing_version: shop.pricing_version || 1
      };
    }

    const legacyFilePin = uploadedFiles.length > 0 ? String(randomInt(1000, 10000)) : null;
    const newOrder = {
      id: orderId,
      shop_id: shop.id,
      customer_name: customer_name || "Walk-in Customer",
      customer_phone: customer_phone || "",
      customer_id: finalCustomerId,
      type,
      files: uploadedFiles,
      summary: {
        subscription_quota_reservations: quotaReservationIds,
        ...(legacyFilePin ? {
          file_privacy: {
            pin: legacyFilePin,
            unlocked_until: null,
            last_unlocked_by: null
          }
        } : {})
      },
      print_config: validatedOptions || {},
      pricing_version: shop.pricing_version || 1,
      pricing_snapshot: structuredClone(shop.pricing || {}),
      pricing_breakdown: {
        ...pricingBreakdown,
        pricing_version: shop.pricing_version || 1,
        pricing_snapshot: structuredClone(shop.pricing || {})
      },
      subscription_quota_reservations: quotaReservationIds,
      payment: { method: "pending", status: "pending" },
      status: "queued",
      created_at: new Date().toISOString()
    };

    await persistOrder(newOrder);
    orderPersisted = true;
    try {
      await commitOrderQuota({ shopId: shop.id, reservationIds: quotaReservationIds });
    } catch (error) {
      console.error('[Orders] Quota reservation remains held after legacy order persistence:', {
        shopId: shop.id,
        orderId,
        reservationIds: quotaReservationIds,
        error: error.message
      });
    }

    // Create real notification for customer
    try {
      store.createNotification({
        customer_id: newOrder.customer_id,
        customer_phone: newOrder.customer_phone,
        order_id: newOrder.id,
        title: 'Order Placed Successfully',
        message: `Your print order #${newOrder.order_number || newOrder.id} has been submitted to ${shop.name}.`,
        type: 'order_created'
      });
    } catch (_) {}

    const io = req.app.get('io');
    if (io) {
      io.to(`shop_${shop.id}`).emit('ORDER_CREATED', publicOrder(newOrder));
    }

    return res.status(201).json({
      success: true,
      message: 'Order created successfully',
      data: customerOrder(newOrder)
    });
  } catch (error) {
    for (const key of promotedStorageKeys) {
      try { localFileStorage.deleteObject(key); } catch { /* best effort */ }
    }
    removeUploadedFiles(req.files);
    if (!orderPersisted && quotaReservationIds.length > 0) {
      try {
        await releaseOrderQuota({
          shopId: req.body.shop_id,
          reservationIds: quotaReservationIds
        });
      } catch (releaseError) {
        console.error('[Orders] Failed to release quota reservations after legacy order creation failed:', {
          shopId: req.body.shop_id,
          orderId: createdOrderId,
          reservationIds: quotaReservationIds,
          error: releaseError.message
        });
      }
    }
    return res.status(Number.isInteger(error.statusCode) ? error.statusCode : 500)
      .json({ success: false, code: error.code, message: error.message });
  }
});

/**
 * Price Estimator endpoint
 * POST /api/orders/calculate
 */
router.post('/calculate', async (req, res) => {
  const { shop_id } = req.body;
  const shop = await shopRepository.getById(shop_id);
  if (!shop) return res.status(404).json({ success: false, message: 'Shop not found' });

  let finishing = req.body.finishing ?? [];
  if (typeof finishing === 'string') {
    try { finishing = JSON.parse(finishing); } catch { return res.status(400).json({ success: false, message: 'Invalid finishing options.' }); }
  }
  const validated = validatePrintOptions(shop, { ...req.body, finishing });
  if (validated.error) return res.status(400).json({ success: false, message: validated.error });

  const quote = store.calculatePrice(shop, {
    pageCount: validated.value.page_count,
    copies: validated.value.copies,
    colorMode: validated.value.color_mode,
    sides: validated.value.sides,
    paperSize: validated.value.paper_size,
    finishing: validated.value.finishing
  });

  return res.json({ success: true, data: { ...quote, pricing_version: shop.pricing_version || 1 } });
});

/**
 * Pay / Confirm endpoint
 * POST /api/orders/:id/pay
 */
router.post('/:id/pay', async (req, res) => {
  const { id } = req.params;
  const { payment_method = "upi", transaction_id } = req.body;

  const order = await orderRepository.getById(id);
  if (!order) return res.status(404).json({ success: false, message: 'Order not found' });

  if (['paid', 'pay_at_counter'].includes(order.payment?.status) || ['queued', 'printing', 'ready', 'completed'].includes(order.status)) {
    return res.json({ success: true, data: customerOrder(order), already_processed: true });
  }

  const isCash = payment_method === "cash";
  const shop = await shopRepository.getById(order.shop_id);
  const availability = getShopAvailability(shop);
  if (!availability.available) return res.status(409).json({ success: false, message: availability.reason, code: 'SHOP_UNAVAILABLE' });
  if (!isCash) return res.status(503).json({ success: false, message: 'Online payments are not configured yet. Choose pay at counter or connect a payment provider.' });
  if (order.type === 'print' && (order.file_expired || !order.files?.length)) return res.status(410).json({ success: false, message: 'The uploaded document has expired. Please create a new order.' });
  if (!shop?.settings?.accept_cash_at_counter) return res.status(400).json({ success: false, message: 'Pay at counter is disabled for this shop.' });

  const updatedOrder = await orderRepository.update(id, {
    status: "queued",
    payment: {
      method: payment_method,
      status: "pay_at_counter",
      transaction_id: transaction_id || `TXN_${Date.now()}`
    }
  });

  const io = req.app.get('io');
  if (io) {
    io.to(`shop_${order.shop_id}`).emit('ORDER_PAID', publicOrder(updatedOrder));
    if (updatedOrder.type === 'print' && updatedOrder.payment?.status === 'paid') {
      dispatchActiveAgentJob(io, store.getShopById(order.shop_id), createAgentJobPayload(updatedOrder));
    }
  }

  return res.json({ success: true, data: customerOrder(updatedOrder) });
});

function authorizeOrderTrackRequest(req, res, next) {
  const getHeader = (name) => (typeof req.get === 'function' ? req.get(name) : req.headers?.[name.toLowerCase()]) || '';
  const authorization = getHeader('authorization');
  const customerToken = authorization.startsWith('Bearer ') ? authorization.slice(7) : getHeader('x-customer-token');
  const customer = customerToken ? findCustomerSession(customerToken) : null;
  if (customer) {
    req.customer = customer;
  }
  const trackingToken = String(req.query?.token || getHeader('x-track-token') || '').trim();
  if (trackingToken) {
    req.trackingToken = trackingToken;
  }
  if (req.customer || req.trackingToken) {
    return next();
  }
  return res.status(401).json({ success: false, message: 'Please log in to your customer account.' });
}

function trackingTokenMatches(supplied, expected) {
  if (!supplied || !expected) return false;
  const a = Buffer.from(String(supplied));
  const b = Buffer.from(String(expected));
  return a.length === b.length && timingSafeEqual(a, b);
}

function withOrderAgentSummary(order) {
  return order
    ? {
        ...order,
        print_agent: order.print_agent || order.summary?.print_agent || null
      }
    : null;
}

async function findOrderForTracking(identifier) {
  const value = String(identifier || '').trim().replace(/^#/, '');
  if (!value) {
    return null;
  }
  const byId = await orderRepository.getById(value);
  if (byId) {
    return withOrderAgentSummary(byId);
  }
  if (typeof orderRepository.getByTrackingIdentifier === 'function') {
    const found = await orderRepository.getByTrackingIdentifier(value);
    if (found) {
      return withOrderAgentSummary(found);
    }
  }
  const lower = value.toLowerCase();
  const memMatch = store.getOrderById(value)
    || (store.orders || []).find((item) => {
      const itemId = String(item?.id || '').toLowerCase();
      const itemNumber = String(item?.order_number || '').toLowerCase();
      return itemId === lower || itemNumber === lower;
    })
    || null;
  return memMatch;
}

// Public tracking deliberately returns an allow-listed status summary only.
// Private order fields and receipts continue to require customer ownership or
// the unguessable guest tracking token on /:id/track.
router.get('/:id/public-status', rateLimit({ windowMs: 15 * 60 * 1000, max: 120, keyPrefix: 'order-public-status' }), async (req, res) => {
  res.setHeader?.('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  const { id } = req.params;
  let order;
  try {
    order = await findOrderForTracking(id);
  } catch (error) {
    console.error('[Orders] Public status lookup failed:', error);
    return res.status(503).json({ success: false, message: 'Order tracking is temporarily unavailable.' });
  }
  order = order || store.getOrderById(id);
  const requestedShopSlug = String(req.query?.shopSlug || '').trim();
  if (!order || !requestedShopSlug) return res.status(404).json({ success: false, message: 'Order not found' });
  const shop = store.getShopBySlug(requestedShopSlug) || (await shopRepository.getBySlug(requestedShopSlug).catch(() => null));
  if (!shop || shop.id !== order.shop_id) return res.status(404).json({ success: false, message: 'Order not found' });
  const rawPayment = order.payment || {};
  const paymentMethod = ['razorpay', 'cash', 'pay_at_counter'].includes(String(rawPayment.method || '').toLowerCase())
    ? String(rawPayment.method).toLowerCase()
    : '';
  const paymentStatus = ['pending', 'paid', 'failed', 'pay_at_counter'].includes(String(rawPayment.status || '').toLowerCase())
    ? String(rawPayment.status).toLowerCase()
    : '';
  return res.json({
    success: true,
    data: {
      id: order.id,
      order_number: order.order_number || order.id,
      status: String(order.status || 'queued'),
      created_at: order.created_at || null,
      updated_at: order.updated_at || null,
      shop_name: shop.name,
      payment: { status: paymentStatus, method: paymentMethod },
      // Tracking is public, so only expose a small, non-sensitive printer
      // availability hint. Never return internal errors, printer metadata,
      // customer data, files, or print configuration here.
      print_agent_status: ['waiting_for_printer', 'downloading', 'validating', 'printing', 'submitted', 'ready', 'completed', 'failed', 'needs_attention'].includes(String(order.print_agent?.status || '').toLowerCase())
        ? String(order.print_agent.status).toLowerCase()
        : null,
      print_wait_reason: order.print_agent?.status === 'waiting_for_printer'
        ? String(order.print_agent.wait_reason || 'Waiting for a compatible selected printer.').slice(0, 180)
        : null,
      public_status: true
    }
  });
});

/**
 * Verify phone number linked to an order to recover guest tracking token across tabs/devices
 * POST /api/orders/:id/track-access
 */
router.post('/:id/track-access', rateLimit({ windowMs: 15 * 60 * 1000, max: 5, keyPrefix: 'order-track-access' }), async (req, res) => {
  res.setHeader?.('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader?.('Pragma', 'no-cache');
  const { id } = req.params;
  const rawPhone = String(req.body?.phone || '').replace(/[^0-9]/g, '');
  if (rawPhone.length < 10) {
    return res.status(400).json({ success: false, message: 'Enter the full phone number used for this order.' });
  }
  let order;
  try {
    order = await findOrderForTracking(id);
  } catch (error) {
    console.error('[Orders] Tracking access lookup failed:', error);
    return res.status(503).json({ success: false, message: 'Order tracking is temporarily unavailable. Please try again shortly.' });
  }
  order = order || store.getOrderById(id);
  if (!order) {
    return res.status(404).json({ success: false, message: 'Order not found' });
  }
  const requestedShopSlug = String(req.body?.shopSlug || req.query?.shopSlug || '').trim();
  if (requestedShopSlug) {
    const requestedShop = store.getShopBySlug(requestedShopSlug) || (await shopRepository.getBySlug(requestedShopSlug).catch(() => null));
    if (!requestedShop || requestedShop.id !== order.shop_id) {
      return res.status(404).json({ success: false, message: 'Order not found' });
    }
  }
  const orderPhone = String(order.customer_phone || '').replace(/[^0-9]/g, '');
  if (!orderPhone || orderPhone.slice(-10) !== rawPhone.slice(-10)) {
    return res.status(403).json({ success: false, message: 'Phone number does not match this order.' });
  }
  const trackingToken = order.tracking_token || order.summary?.tracking_token || '';
  if (!trackingToken) {
    return res.status(403).json({ success: false, message: 'Tracking token not available. Please sign in.' });
  }
  return res.json({ success: true, trackingToken });
});

/**
 * Customer Live Order Tracking
 * GET /api/orders/:id/track
 */
router.get('/:id/track', authorizeOrderTrackRequest, async (req, res) => {
  res.setHeader?.('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader?.('Pragma', 'no-cache');
  const { id } = req.params;
  let pgOrder;
  try {
    pgOrder = await findOrderForTracking(id);
  } catch (error) {
    console.error('[Orders] Tracking lookup failed:', error);
    return res.status(503).json({ success: false, message: 'Order tracking is temporarily unavailable. Please try again shortly.' });
  }
  const memOrder = store.getOrderById(id);
  const order = pgOrder
    ? {
        ...pgOrder,
        tracking_token: pgOrder.tracking_token || pgOrder.summary?.tracking_token || memOrder?.tracking_token || memOrder?.summary?.tracking_token
      }
    : memOrder;
  if (!order) return res.status(404).json({ success: false, message: 'Order not found' });
  const requestedShopSlug = String(req.query?.shopSlug || '').trim();
  if (requestedShopSlug) {
    const requestedShop = store.getShopBySlug(requestedShopSlug) || (await shopRepository.getBySlug(requestedShopSlug).catch(() => null));
    if (!requestedShop || requestedShop.id !== order.shop_id) {
      return res.status(404).json({ success: false, message: 'Order not found' });
    }
  }
  const expectedToken = order.tracking_token || order.summary?.tracking_token;
  const hasCustomerAccess = req.customer && customerOwnsOrder(order, req.customer.id);
  const hasTrackToken = req.trackingToken && trackingTokenMatches(req.trackingToken, expectedToken);
  if (!hasCustomerAccess && !hasTrackToken) {
    return res.status(403).json({ success: false, message: 'You are not authorized to view this order.' });
  }

  let resolvedPin = order.summary?.file_privacy?.pin || null;
  if (!resolvedPin && Array.isArray(order.files) && order.files.length > 0 && !order.file_expired) {
    resolvedPin = String(randomInt(1000, 10000));
    const nextSummary = {
      ...(order.summary || {}),
      file_privacy: {
        ...(order.summary?.file_privacy || {}),
        pin: resolvedPin,
        unlocked_until: order.summary?.file_privacy?.unlocked_until || null,
        last_unlocked_by: order.summary?.file_privacy?.last_unlocked_by || null
      }
    };
    order.summary = nextSummary;
    store.updateOrder(order.id, { summary: nextSummary });
    await orderRepository.update(order.id, { summary: nextSummary }).catch(() => null);
  }

  const shop = (await shopRepository.getById(order.shop_id).catch(() => null)) || store.getShopById(order.shop_id);
  return res.json({
    success: true,
    data: {
      ...customerOrder(order),
      file_access_pin: resolvedPin,
      shop_name: shop ? shop.name : 'Print Shop',
      shop_phone: shop ? shop.phone : ''
    }
  });
});

/**
 * Customer Document Privacy Grant / Revoke (10-minute shop preview/download window)
 * POST /api/orders/:id/privacy-grant
 */
router.post('/:id/privacy-grant', async (req, res) => {
  const repoOrder = activeDatabaseMode !== 'local'
    ? await orderRepository.getById(req.params.id).catch(() => null)
    : null;
  const order = repoOrder || store.getOrderById(req.params.id) || (await orderRepository.getById(req.params.id).catch(() => null));
  if (!order) return res.status(404).json({ success: false, message: 'Order not found' });

  const tokenCandidate = String(req.get('x-track-token') || req.body?.trackingToken || req.query?.track || '').trim();
  const expectedToken = order.tracking_token || order.summary?.tracking_token;
  const hasTrackToken = tokenCandidate && trackingTokenMatches(tokenCandidate, expectedToken);

  let hasCustomerAccess = false;
  if (!hasTrackToken) {
    const authHeader = req.get('authorization') || '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (bearer) {
      const sess = await findCustomerSession(bearer).catch(() => null);
      if (sess?.customer && customerOwnsOrder(order, sess.customer.id)) {
        hasCustomerAccess = true;
      }
    }
  }

  if (!hasTrackToken && !hasCustomerAccess) {
    return res.status(403).json({ success: false, message: 'Unauthorized to manage file privacy for this order.' });
  }

  const action = String(req.body?.action || 'grant').toLowerCase();
  const existingPrivacy = order.summary?.file_privacy || { pin: String(randomInt(1000, 10000)) };
  const unlockedUntil = action === 'revoke'
    ? null
    : new Date(Date.now() + 10 * 60 * 1000).toISOString();

  const updatedSummary = {
    ...(order.summary || {}),
    file_privacy: {
      ...existingPrivacy,
      unlocked_until: unlockedUntil,
      last_unlocked_by: action === 'revoke' ? 'customer_revoked' : 'customer_shared'
    }
  };

  const updatedAt = new Date().toISOString();
  const updatedInRepo = await orderRepository.update(order.id, {
    summary: updatedSummary,
    updated_at: updatedAt
  }).catch(() => null);
  const updatedInStore = store.updateOrder(order.id, {
    summary: updatedSummary,
    updated_at: updatedAt
  });
  const updated = updatedInRepo || updatedInStore || { ...order, summary: updatedSummary, updated_at: updatedAt };

  const io = req.app?.get ? req.app.get('io') : null;
  if (io) {
    io.to(`shop_${order.shop_id}`).emit('ORDER_UPDATED', publicOrder(updated));
    io.to(`order_${order.id}`).emit('ORDER_STATUS_CHANGED', customerOrder(updated));
  }

  return res.json({
    success: true,
    data: {
      ...customerOrder(updated),
      file_access_pin: updatedSummary.file_privacy.pin
    }
  });
});

/**
 * Single Order Fetch
 * GET /api/orders/:id
 */
router.get('/:id', verifyCustomerSession, async (req, res) => {
  const order = await orderRepository.getById(req.params.id);
  if (!order) return res.status(404).json({ success: false, message: 'Order not found' });
  if (!customerOwnsOrder(order, req.customer.id)) return res.status(403).json({ success: false, message: 'You are not authorized to view this order.' });
  return res.json({
    success: true,
    data: {
      ...customerOrder(order),
      file_access_pin: order.summary?.file_privacy?.pin || null
    }
  });
});

/**
 * Shop Orders List
 * GET /api/orders/shop/:shop_id
 */
router.get('/shop/:shop_id', (req, res, next) => verifyShopSession(req, res, next, req.params.shop_id), async (req, res) => {
  const orders = await orderRepository.getByShopId(req.params.shop_id);
  return res.json({ success: true, data: orders.map(publicOrder) });
});

export default router;
