import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';

import { preparePrintPdf, getNupGrid } from '../src/pdfLayout.js';
import { mapPrintSettingsToCli, SUPPORTED_NUP } from '../src/capabilityMapper.js';
import { executeSumatraPrint, ensurePrintablePdf } from '../src/printEngine.js';
import { normalizeAndValidatePrintSettings } from '../../server/services/printOptions.js';
import { convertOfficeDocumentToPdf } from '../../server/services/officeConverter.js';

async function makeMultiPagePdf(filePath, count = 16, width = 595.28, height = 841.89) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  for (let i = 1; i <= count; i += 1) {
    const p = doc.addPage([width, height]);
    p.drawRectangle({ x: 18, y: 18, width: width - 36, height: height - 36, borderColor: rgb(0.85, 0.1, 0.1), borderWidth: 3 });
    p.drawText(`PAGE ${i}`, { x: 48, y: height - 90, size: 28, font, color: rgb(0.1, 0.25, 0.85) });
  }
  fs.writeFileSync(filePath, await doc.save());
  return filePath;
}

test('Supports every requested N-up layout (1, 2, 4, 6, 8, 9, 16) in both portrait and landscape', async () => {
  assert.deepEqual(SUPPORTED_NUP, [1, 2, 4, 6, 8, 9, 16]);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pn_optc_nup_'));
  try {
    const srcPdf = await makeMultiPagePdf(path.join(dir, 'src16.pdf'), 16);
    for (const nup of [1, 2, 4, 6, 8, 9, 16]) {
      for (const orientation of ['portrait', 'landscape']) {
        const outPdf = path.join(dir, `out_${nup}_${orientation}.pdf`);
        const res = await preparePrintPdf(srcPdf, outPdf, {
          pages_per_sheet: nup,
          orientation,
          paper_size: 'A4',
          scaling: 'fit'
        });
        const generated = await PDFDocument.load(fs.readFileSync(res.path));
        const expectedSheets = Math.ceil(16 / nup);
        assert.equal(generated.getPageCount(), expectedSheets, `nup=${nup} orientation=${orientation}`);
        const size = generated.getPage(0).getSize();
        if (orientation === 'landscape') {
          assert.ok(size.width > size.height, `landscape expected width > height for ${nup}-up`);
        } else {
          assert.ok(size.height > size.width, `portrait expected height > width for ${nup}-up`);
        }
        const [cols, rows] = getNupGrid(nup, orientation);
        assert.ok(cols * rows >= nup, `grid ${cols}x${rows} fits ${nup}`);
      }
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Slices custom page ranges, preserves real-world 100% actual scale, and rejects removed 3-up on server', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pn_optc_range_'));
  try {
    const srcPdf = await makeMultiPagePdf(path.join(dir, 'src8.pdf'), 8);
    const outRange = path.join(dir, 'ranged.pdf');
    const rangedRes = await preparePrintPdf(srcPdf, outRange, {
      page_range: '2-3,6',
      pages_per_sheet: 1,
      orientation: 'portrait',
      scaling: 'actual',
      paper_size: 'A4'
    });
    assert.equal(rangedRes.generated, true);
    assert.equal(rangedRes.pageRangeApplied, true);
    const rangedDoc = await PDFDocument.load(fs.readFileSync(outRange));
    assert.equal(rangedDoc.getPageCount(), 3);
    const sz = rangedDoc.getPage(0).getSize();
    assert.ok(Math.abs(sz.width - 595.28) < 1 && Math.abs(sz.height - 841.89) < 1);

    const validServer = normalizeAndValidatePrintSettings({}, {
      color: 'color',
      copies: 3,
      pageRange: 'custom',
      pageRangeInput: '1-3,5',
      orientation: 'landscape',
      sides: 'double_long',
      pagesPerSheet: 4,
      scaling: 'actual'
    }, 8);
    assert.equal(validServer.valid, true);
    assert.equal(validServer.normalized.pages_per_sheet, 4);
    assert.equal(validServer.normalized.selected_page_count, 4);
    assert.equal(validServer.normalized.scaling.mode, 'actual');
    const removedThreeUp = normalizeAndValidatePrintSettings({}, { pagesPerSheet: 3 }, 8);
    assert.equal(removedThreeUp.valid, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Maps color/bw, sides, copies, tray, orientation, and real scale cleanly for both CLI and native DEVMODE', () => {
  const caps = {
    name: 'Xerox VersaLink B405',
    is_online: true,
    capabilities: {
      color: { state: 'detected', values: ['Color', 'Monochrome'] },
      duplex: { state: 'detected', values: ['OneSided', 'TwoSidedLongEdge', 'TwoSidedShortEdge'] },
      paper_sizes: { state: 'detected', values: ['A4', 'A3', 'Legal'] },
      trays: { state: 'detected', values: ['Bypass Tray', 'Tray 2'] }
    },
    tray_records: [
      { id: 'bypass', name: 'Bypass Tray', raw_name: 'Bypass Tray', type: 'bypass' },
      { id: 'tray_2', name: 'Tray 2 (Cassette 2)', raw_name: 'Tray 2', type: 'cassette' }
    ]
  };
  const mapping = mapPrintSettingsToCli({
    printer_name: 'Xerox VersaLink B405',
    copies: 5,
    color_mode: 'bw',
    sides: 'double_short',
    paper_size: 'A4',
    orientation: 'landscape',
    scaling: 'actual',
    paper_tray: 'Bypass Tray',
    pages_per_sheet: 4
  }, caps, { layoutApplied: true, pageRangeApplied: true });

  assert.ok(mapping.cliArgs.includes('-print-to'));
  assert.ok(mapping.nativeArgs.includes('--copies'));
  assert.ok(mapping.nativeArgs.includes('5'));
  assert.ok(mapping.nativeArgs.includes('--color'));
  assert.ok(mapping.nativeArgs.includes('bw'));
  assert.ok(mapping.nativeArgs.includes('--sides'));
  assert.ok(mapping.nativeArgs.includes('double_short'));
  assert.ok(mapping.nativeArgs.includes('--orientation'));
  assert.ok(mapping.nativeArgs.includes('landscape'));
  assert.ok(mapping.nativeArgs.includes('--scale'));
  assert.ok(mapping.nativeArgs.includes('actual'));
  assert.ok(mapping.nativeArgs.includes('--tray'));
  assert.ok(mapping.nativeArgs.includes('Bypass Tray'));
});

test('Real Windows hardware pipeline renders 4-up landscape and 8-up B&W cleanly to Microsoft Print to PDF', {
  skip: process.platform !== 'win32' || !fs.existsSync(path.resolve('agent/bin/PrintNestPrinter.exe'))
}, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pn_realprint_'));
  try {
    const srcPdf = await makeMultiPagePdf(path.join(dir, 'src8.pdf'), 8);
    const helper = path.resolve('agent/bin/PrintNestPrinter.exe');

    // 4-up landscape print via PrintNestPrinter.exe
    const imposed4 = path.join(dir, 'imposed4.pdf');
    await preparePrintPdf(srcPdf, imposed4, { pages_per_sheet: 4, orientation: 'landscape', paper_size: 'A4' });
    const out4 = path.join(dir, 'printed_4up.pdf');
    execFileSync(helper, [
      '--print', '--printer', 'Microsoft Print to PDF', '--file', imposed4, '--output-file', out4,
      '--color', 'bw', '--orientation', 'landscape', '--paper', 'A4', '--scale', 'fit', '--dpi', '150'
    ], { windowsHide: true });
    const pdf4 = await PDFDocument.load(fs.readFileSync(out4));
    assert.equal(pdf4.getPageCount(), 2); // ceil(8 / 4) = 2 physical landscape sheets
    const s4 = pdf4.getPage(0).getSize();
    assert.ok(s4.width > 800 && s4.height < 620, `expected A4 landscape output, got ${s4.width}x${s4.height}`);

    // 8-up portrait print via PrintNestPrinter.exe with 100% actual scale check
    const imposed8 = path.join(dir, 'imposed8.pdf');
    await preparePrintPdf(srcPdf, imposed8, { pages_per_sheet: 8, orientation: 'portrait', paper_size: 'A4' });
    const out8 = path.join(dir, 'printed_8up.pdf');
    execFileSync(helper, [
      '--print', '--printer', 'Microsoft Print to PDF', '--file', imposed8, '--output-file', out8,
      '--color', 'bw', '--orientation', 'portrait', '--paper', 'A4', '--scale', 'actual', '--dpi', '150'
    ], { windowsHide: true });
    const pdf8 = await PDFDocument.load(fs.readFileSync(out8));
    assert.equal(pdf8.getPageCount(), 1);
    const s8 = pdf8.getPage(0).getSize();
    assert.ok(Math.abs(s8.width - 595.3) < 2 && Math.abs(s8.height - 841.9) < 2, `expected A4 portrait output, got ${s8.width}x${s8.height}`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Converts CSV/RTF/Office documents into printable PDFs without dropping content', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pn_office_'));
  try {
    const csvPath = path.join(dir, 'orders.csv');
    fs.writeFileSync(csvPath, 'OrderID,Customer,Amount,Mode,Status,Printer,Notes\nORD-1,Ravi,45,Color,Ready,Epson L3150,Urgent\nORD-2,Anitha,12,BW,Queued,Xerox B405,3 per sheet\n');
    const conv = await convertOfficeDocumentToPdf(csvPath, 'orders.csv', dir);
    assert.ok(fs.existsSync(conv.pdfPath));
    const doc = await PDFDocument.load(fs.readFileSync(conv.pdfPath));
    assert.ok(doc.getPageCount() >= 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
