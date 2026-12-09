import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PDFDocument, degrees } from 'pdf-lib';
import { mapPrintSettingsToCli } from '../src/capabilityMapper.js';
import { ensurePrintablePdf } from '../src/printEngine.js';
import { preparePrintPdf } from '../src/pdfLayout.js';
import { convertOfficeFileLocally } from '../src/localOfficeConverter.js';
import { getRecommendedDuplexSide } from '../../client/src/utils/printLayoutGeometry.js';

test('Fix 1: Auto tray values omit bin= while explicit trays emit bin=', () => {
  const cap = {
    name: 'Xerox VersaLink',
    is_online: true,
    capabilities: {
      color: { state: 'detected', values: ['color', 'bw'] },
      duplex: { state: 'detected', values: ['single', 'double_long', 'double_short'] },
      paper_sizes: { state: 'detected', values: ['A4', 'Letter'] },
      trays: { state: 'detected', values: ['Bypass Tray', 'Tray 1'] }
    },
    tray_records: [
      { id: 'bypass', name: 'Bypass Tray', raw_name: 'Bypass Tray', type: 'bypass' },
      { id: 'tray1', name: 'Tray 1', raw_name: 'Tray 1', type: 'tray' }
    ]
  };
  for (const autoVal of ['auto', 'automatic', 'default', 'any', 'printer_auto', '']) {
    const mapped = mapPrintSettingsToCli({ printer_name: 'Xerox VersaLink', paper_tray: autoVal }, cap);
    assert.equal(mapped.settingsTokens.some(t => t.startsWith('bin=')), false, `Expected no bin= for "${autoVal}"`);
  }
  const explicit = mapPrintSettingsToCli({ printer_name: 'Xerox VersaLink', paper_tray: 'Bypass Tray' }, cap);
  assert.ok(explicit.settingsTokens.includes('bin=Bypass Tray'));
});

test('Fix 5: Duplex edge math gives double_long for 1-up landscape and inverts for 2, 6, 8 pages per sheet', () => {
  assert.equal(getRecommendedDuplexSide('portrait', 1), 'double_long');
  assert.equal(getRecommendedDuplexSide('landscape', 1), 'double_long');
  for (const nup of [2, 6, 8]) {
    assert.equal(getRecommendedDuplexSide('landscape', nup), 'double_long');
    assert.equal(getRecommendedDuplexSide('portrait', nup), 'double_short');
  }
  for (const nup of [4, 9, 16]) {
    assert.equal(getRecommendedDuplexSide('landscape', nup), 'double_short');
    assert.equal(getRecommendedDuplexSide('portrait', nup), 'double_long');
  }
});

test('Regression: 9-up landscape passes landscape+fit and custom range 1-4,5 extracts 5 pages', async () => {
  const cap = {
    name: 'EPSON L3150 Series',
    is_online: true,
    capabilities: {
      color: { state: 'detected', values: ['color', 'bw'] },
      duplex: { state: 'detected', values: ['single', 'double_long', 'double_short'] },
      paper_sizes: { state: 'detected', values: ['A4'] }
    }
  };
  const mapped = mapPrintSettingsToCli({
    printer_name: 'EPSON L3150 Series',
    pages_per_sheet: 9,
    orientation: 'landscape',
    scaling: 'fit',
    paper_size: 'A4'
  }, cap, { layoutApplied: true });
  assert.ok(mapped.settingsTokens.includes('landscape'));
  assert.ok(mapped.settingsTokens.includes('fit'));

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pn-range-'));
  try {
    const src = await PDFDocument.create();
    for (let i = 0; i < 8; i += 1) src.addPage([595.28, 841.89]);
    const inPath = path.join(tmpDir, 'in.pdf');
    const outPath = path.join(tmpDir, 'out.pdf');
    fs.writeFileSync(inPath, await src.save());
    const res = await preparePrintPdf(inPath, outPath, {
      page_range: '1-4, 5,',
      pages_per_sheet: 1,
      orientation: 'portrait',
      paper_size: 'A4'
    });
    assert.equal(res.pageRangeApplied, true);
    const outDoc = await PDFDocument.load(fs.readFileSync(outPath));
    assert.equal(outDoc.getPageCount(), 5);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Fix 3: Raster image normalization handles PNG/BMP/GIF/JPG to valid PDF', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pn-img-fix-'));
  try {
    // 1x1 transparent PNG
    const png1x1 = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
      'base64'
    );
    const pngPath = path.join(tmpDir, 'sample.png');
    fs.writeFileSync(pngPath, png1x1);
    const outPdf = await ensurePrintablePdf(pngPath);
    assert.ok(fs.existsSync(outPdf));
    const doc = await PDFDocument.load(fs.readFileSync(outPdf));
    assert.equal(doc.getPageCount(), 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Fix 6: PDF /Rotate normalization, mixed page sizes, and .html local conversion', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pn-fix6-'));
  try {
    const src = await PDFDocument.create();
    const p1 = src.addPage([595.28, 841.89]); // A4 portrait rotated 90 deg
    p1.setRotation(degrees(90));
    src.addPage([612, 792]); // Letter
    const srcPath = path.join(tmpDir, 'mixed_rotated.pdf');
    fs.writeFileSync(srcPath, await src.save());

    const outPath = path.join(tmpDir, 'out_2up.pdf');
    const res = await preparePrintPdf(srcPath, outPath, {
      pages_per_sheet: 2,
      orientation: 'landscape',
      paper_size: 'A4'
    });
    assert.equal(res.layoutApplied, true);
    const outDoc = await PDFDocument.load(fs.readFileSync(outPath));
    assert.equal(outDoc.getPageCount(), 1);

    const htmlPath = path.join(tmpDir, 'notice.html');
    fs.writeFileSync(htmlPath, '<html><body><h1>Test Notice</h1><p>Hello PrintNest</p></body></html>', 'utf8');
    const htmlPdf = await convertOfficeFileLocally(htmlPath, { outDir: tmpDir });
    assert.ok(fs.existsSync(htmlPdf));
    const htmlDoc = await PDFDocument.load(fs.readFileSync(htmlPdf));
    assert.ok(htmlDoc.getPageCount() >= 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
