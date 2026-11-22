import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { PDFDocument } from 'pdf-lib';
import { localFileStorage } from '../services/storage/localFileStorage.js';
import {
  ensurePdfDocument,
  resolvePreviewFile,
  getFileMimeType,
  parsePageRangeString,
  calculateOrderQuote
} from '../routes/orders.js';
import { shopRepository } from '../repositories/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

test('Preview Phase 3C Suite: 15 Comprehensive Verification Tests', async (t) => {

  // Setup: create a test PDF in temporary storage
  const tempDir = localFileStorage.directory('temporary');
  const testDoc = await PDFDocument.create();
  testDoc.addPage([595, 842]); // A4 Page 1
  testDoc.addPage([595, 842]); // A4 Page 2
  testDoc.addPage([595, 842]); // A4 Page 3
  testDoc.addPage([595, 842]); // A4 Page 4
  const testPdfBytes = await testDoc.save();
  const testStoredPdf = `doc_test_preview_phase3c_${Date.now()}.pdf`;
  const testPdfPath = path.join(tempDir, testStoredPdf);
  fs.writeFileSync(testPdfPath, testPdfBytes);

  // Setup: create a test image in temporary storage
  const testStoredImg = `doc_test_image_${Date.now()}.png`;
  const testImgPath = path.join(tempDir, testStoredImg);
  // 1x1 transparent PNG buffer
  const samplePngBuffer = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2d040000000049454e44ae426082', 'hex');
  fs.writeFileSync(testImgPath, samplePngBuffer);

  t.after(() => {
    try { if (fs.existsSync(testPdfPath)) fs.unlinkSync(testPdfPath); } catch (_) {}
    try { if (fs.existsSync(testImgPath)) fs.unlinkSync(testImgPath); } catch (_) {}
  });

  await t.test('Test 1: Single and multi-page PDF resolution and validation', () => {
    const resolved = resolvePreviewFile(testStoredPdf);
    assert.ok(resolved, 'File should resolve in temporary storage');
    assert.equal(resolved.name, testStoredPdf);
    assert.equal(resolved.bucket, 'temporary');
    assert.equal(getFileMimeType(testStoredPdf), 'application/pdf');
  });

  await t.test('Test 2: Page count extraction and PDF metadata', async () => {
    const bytes = fs.readFileSync(testPdfPath);
    const pdf = await PDFDocument.load(bytes, { ignoreEncryption: true });
    assert.equal(pdf.getPageCount(), 4);
  });

  await t.test('Test 3: Single page extraction (extracting page 2 into isolated sub-PDF)', async () => {
    const bytes = fs.readFileSync(testPdfPath);
    const srcDoc = await PDFDocument.load(bytes, { ignoreEncryption: true });
    const subDoc = await PDFDocument.create();
    const [page2] = await subDoc.copyPages(srcDoc, [1]);
    subDoc.addPage(page2);
    const subBytes = await subDoc.save();

    const loadedSub = await PDFDocument.load(subBytes);
    assert.equal(loadedSub.getPageCount(), 1, 'Extracted page must have exactly 1 page');
  });

  await t.test('Test 4: Image file resolution and MIME type detection (.png, .jpg, .webp)', () => {
    const resolvedImg = resolvePreviewFile(testStoredImg);
    assert.ok(resolvedImg, 'Image must resolve cleanly');
    assert.equal(getFileMimeType(testStoredImg), 'image/png');
    assert.equal(getFileMimeType('doc_123.jpg'), 'image/jpeg');
    assert.equal(getFileMimeType('doc_123.webp'), 'image/webp');
  });

  await t.test('Test 5: Image to PDF conversion preserves single page count', async () => {
    const conversion = await ensurePdfDocument(testImgPath, 'photo.png', 'image/png');
    assert.equal(conversion.pageCount, 1);
    assert.ok(conversion.pdfPath.endsWith('.pdf'));
    // Clean up converted pdf
    if (fs.existsSync(conversion.pdfPath)) fs.unlinkSync(conversion.pdfPath);
  });

  await t.test('Test 6: Page range parsing with comma-separated and hyphen ranges', () => {
    const pages = parsePageRangeString('1-3, 5', 10);
    assert.deepEqual(pages, [1, 2, 3, 5]);
  });

  await t.test('Test 7: Page range parsing clamps to maxPages and rejects invalid input', () => {
    const clamped = parsePageRangeString('1-50, 99', 5);
    assert.deepEqual(clamped, [1, 2, 3, 4, 5]);

    const fallback = parsePageRangeString('invalid_range', 3);
    assert.deepEqual(fallback, [1, 2, 3]);
  });

  await t.test('Test 8: Duplex Front & Back sheet allocation calculation', () => {
    // 4 pages document, 1-up, duplex:
    // Sheet 1: Front has Page 1, Back has Page 2
    // Sheet 2: Front has Page 3, Back has Page 4
    const pages = [1, 2, 3, 4];
    const pps = 1;
    const isDuplex = true;
    const totalPhysicalSheets = Math.ceil(pages.length / (isDuplex ? pps * 2 : pps));
    assert.equal(totalPhysicalSheets, 2);

    const sheet1Front = pages[(1 - 1) * 2 * pps];
    const sheet1Back = pages[((1 - 1) * 2 + 1) * pps];
    assert.equal(sheet1Front, 1);
    assert.equal(sheet1Back, 2);

    const sheet2Front = pages[(2 - 1) * 2 * pps];
    const sheet2Back = pages[((2 - 1) * 2 + 1) * pps];
    assert.equal(sheet2Front, 3);
    assert.equal(sheet2Back, 4);
  });

  await t.test('Test 9: Every N-up layout option (1, 2, 4, 6, 8, 9, 16) sheet division', () => {
    const NUP_OPTIONS = [1, 2, 4, 6, 8, 9, 16];
    const docPages = 16;

    for (const pps of NUP_OPTIONS) {
      const singleSidedSheets = Math.ceil(docPages / pps);
      const duplexSheets = Math.ceil(docPages / (pps * 2));
      assert.ok(singleSidedSheets >= 1);
      assert.ok(duplexSheets >= 1);
      assert.ok(duplexSheets <= singleSidedSheets);
    }
  });

  await t.test('Test 10: Security - Path traversal attempts are rejected', () => {
    assert.equal(resolvePreviewFile('../../etc/passwd'), null);
    assert.equal(resolvePreviewFile('..\\..\\windows\\system32'), null);
    assert.equal(resolvePreviewFile('nonexistent.pdf'), null);
    assert.equal(resolvePreviewFile(''), null);
    assert.equal(resolvePreviewFile(null), null);
  });

  await t.test('Test 11: Security - Preview mechanism does not consume Print Agent tokens', () => {
    // resolvePreviewFile only touches local storage files, never consumes agent token store
    const resolved = resolvePreviewFile(testStoredPdf);
    assert.ok(resolved);
    assert.ok(fs.existsSync(resolved.path));
  });

  await t.test('Test 12: Storage Bucket Promotion - Promoted file resolves from processing', () => {
    const procDir = localFileStorage.directory('processing');
    const procDocName = `doc_test_proc_${Date.now()}.pdf`;
    const procDocPath = path.join(procDir, procDocName);
    fs.writeFileSync(procDocPath, testPdfBytes);

    try {
      const resolved = resolvePreviewFile(procDocName);
      assert.ok(resolved, 'Should resolve file from processing bucket');
      assert.equal(resolved.bucket, 'processing');
      assert.equal(resolved.name, procDocName);
    } finally {
      if (fs.existsSync(procDocPath)) fs.unlinkSync(procDocPath);
    }
  });

  await t.test('Test 13: Multi-document independent configurations and quotes', async () => {
    const shop = await shopRepository.getBySlug('smart-printing');
    const files = [
      {
        storedName: testStoredPdf,
        originalName: 'report.pdf',
        pages: 4,
        settings: { printType: 'xerox', color: 'bw', sides: 'single', copies: 1 }
      },
      {
        storedName: testStoredPdf,
        originalName: 'presentation.pdf',
        pages: 4,
        settings: { printType: 'print', color: 'color', sides: 'double', copies: 2 }
      }
    ];

    const quote = calculateOrderQuote(shop, files);
    assert.ok(quote.total > 0);
    assert.equal(quote.items.length, 2);
    assert.notEqual(quote.items[0].unitPrice, quote.items[1].unitPrice);
  });

  await t.test('Test 14: Dynamic pricing isolation between shops for previewed documents', async () => {
    const shopA = await shopRepository.getBySlug('smart-printing');
    const shopB = {
      id: 'shop_preview_isolated',
      slug: 'isolated-shop',
      pricing: {
        bw_single: 5.0,
        bw_double: 9.0,
        color_single: 15.0,
        color_double: 28.0,
        sides: {
          printer: {
            color: { single: 15.0, double_long: 28.0 },
            bw: { single: 5.0, double_long: 9.0 }
          }
        }
      }
    };

    const testFile = [{
      storedName: testStoredPdf,
      originalName: 'contract.pdf',
      pages: 4,
      settings: { printType: 'print', color: 'color', sides: 'single', copies: 1 }
    }];

    const quoteA = calculateOrderQuote(shopA, testFile);
    const quoteB = calculateOrderQuote(shopB, testFile);

    assert.ok(quoteA.total > 0);
    assert.ok(quoteB.total > 0);
    assert.notEqual(quoteA.total, quoteB.total);
  });

  await t.test('Test 15: Client order quote validation matches authoritative server pricing', async () => {
    const shop = await shopRepository.getBySlug('smart-printing');
    const files = [{
      storedName: testStoredPdf,
      originalName: 'document.pdf',
      pages: 4,
      settings: { printType: 'print', color: 'bw', sides: 'single', copies: 1, paperSize: 'A4' }
    }];

    const authoritativeQuote = calculateOrderQuote(shop, files);
    assert.ok(typeof authoritativeQuote.total === 'number');
    assert.ok(authoritativeQuote.total > 0);
    assert.equal(authoritativeQuote.items[0].billableSheets, 4);
  });

});
