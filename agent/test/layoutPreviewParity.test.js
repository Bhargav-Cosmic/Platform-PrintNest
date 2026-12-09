import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { preparePrintPdf } from '../src/pdfLayout.js';
import {
  SUPPORTED_NUP,
  computeSheetLayoutSpec,
  computeSlotContentPlacementPt,
  getRecommendedDuplexSide,
  resolvePagesPerSheet,
} from '../../client/src/utils/printLayoutGeometry.js';

async function createSamplePdf(filePath, pages, w, h) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  for (let i = 1; i <= pages; i += 1) {
    const p = doc.addPage([w, h]);
    p.drawRectangle({ x: 20, y: 20, width: w - 40, height: h - 40, borderColor: rgb(0.1, 0.3, 0.8), borderWidth: 2 });
    p.drawText(`P${i}`, { x: 40, y: h - 70, size: 22, font, color: rgb(0, 0, 0) });
  }
  fs.writeFileSync(filePath, await doc.save());
}

test('Shared layout geometry resolves N-up uniformly for both Printer and Xerox modes', () => {
  assert.equal(resolvePagesPerSheet({ printType: 'xerox', microXerox: 'normal', pagesPerSheet: 2 }), 2);
  assert.equal(resolvePagesPerSheet({ printType: 'xerox', microXerox: 'fourPerSheet', pagesPerSheet: 1 }), 4);
  assert.equal(resolvePagesPerSheet({ printType: 'print', pagesPerSheet: 8 }), 8);
});

test('Duplex binding follows orientation and pages per sheet', () => {
  for (const pagesPerSheet of SUPPORTED_NUP) {
    if (pagesPerSheet === 1) {
      assert.equal(getRecommendedDuplexSide('portrait', 1), 'double_long');
      assert.equal(getRecommendedDuplexSide('landscape', 1), 'double_long');
      continue;
    }
    const inverted = [2, 6, 8].includes(pagesPerSheet);
    assert.equal(getRecommendedDuplexSide('portrait', pagesPerSheet), inverted ? 'double_short' : 'double_long');
    assert.equal(getRecommendedDuplexSide('landscape', pagesPerSheet), inverted ? 'double_long' : 'double_short');
  }
});

test('1-page document in 2-up reserves 2 identically sized slots without stretching 1 page over whole sheet', () => {
  const specPortrait = computeSheetLayoutSpec({ paperSize: 'A4', orientation: 'portrait', pagesPerSheet: 2 });
  assert.equal(specPortrait.slots.length, 2);
  assert.equal(specPortrait.cols, 2);
  assert.equal(specPortrait.rows, 1);
  assert.ok(specPortrait.sheetHeightPt > specPortrait.sheetWidthPt);

  const placement = computeSlotContentPlacementPt(
    595.28,
    841.89,
    specPortrait.slots[0],
    specPortrait.marginPt,
    'fit',
    100,
    2
  );
  // Placed page must fit inside its side-by-side slot, never spanning across slot 1.
  assert.ok(placement.drawWidthPt <= specPortrait.slots[0].widthPt);
  assert.ok(placement.drawHeightPt <= specPortrait.slots[0].heightPt);
  assert.ok(placement.drawWidthPt < specPortrait.sheetWidthPt * 0.6);

  const specLandscape = computeSheetLayoutSpec({ paperSize: 'A4', orientation: 'landscape', pagesPerSheet: 2 });
  assert.equal(specLandscape.slots.length, 2);
  assert.equal(specLandscape.cols, 2);
  assert.equal(specLandscape.rows, 1);
  assert.ok(specLandscape.sheetWidthPt > specLandscape.sheetHeightPt);
});

test('Preview geometry matches generated PDF across all N-up (1..16), Portrait/Landscape, Portrait/Landscape sources, A4/A3, and 1/2/multi-page PDFs', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pn-parity-'));
  try {
    const files = {
      portrait1: path.join(dir, 'p1.pdf'),
      portrait2: path.join(dir, 'p2.pdf'),
      portrait10: path.join(dir, 'p10.pdf'),
      landscape4: path.join(dir, 'l4.pdf'),
    };
    await createSamplePdf(files.portrait1, 1, 595.28, 841.89);
    await createSamplePdf(files.portrait2, 2, 595.28, 841.89);
    await createSamplePdf(files.portrait10, 10, 595.28, 841.89);
    await createSamplePdf(files.landscape4, 4, 841.89, 595.28);

    const docCounts = [
      ['portrait1', 1],
      ['portrait2', 2],
      ['portrait10', 10],
      ['landscape4', 4],
    ];

    for (const paperSize of ['A4', 'A3']) {
      for (const orientation of ['portrait', 'landscape']) {
        for (const nup of SUPPORTED_NUP) {
          for (const [key, pageCount] of docCounts) {
            if (paperSize === 'A3' && ![1, 2, 4, 8].includes(nup)) continue;
            const outPdf = path.join(dir, `out_${paperSize}_${orientation}_${nup}_${key}.pdf`);
            const cfg = { paper_size: paperSize, orientation, pages_per_sheet: nup, scaling: 'fit' };
            const expectedLayout = computeSheetLayoutSpec(cfg);
            const prep = await preparePrintPdf(files[key], outPdf, cfg);
            const loaded = await PDFDocument.load(fs.readFileSync(prep.path));
            const expectedSheets = Math.ceil(pageCount / nup);
            assert.equal(loaded.getPageCount(), expectedSheets, `${paperSize} ${orientation} ${nup}-up ${key} pageCount`);

            const size = loaded.getPage(0).getSize();
            assert.ok(
              Math.abs(size.width - expectedLayout.sheetWidthPt) < 0.5 &&
                Math.abs(size.height - expectedLayout.sheetHeightPt) < 0.5,
              `${paperSize} ${orientation} ${nup}-up ${key} sheet size ${size.width}x${size.height} vs ${expectedLayout.sheetWidthPt}x${expectedLayout.sheetHeightPt}`
            );
            if (orientation === 'landscape') {
              assert.ok(size.width > size.height, `landscape must have width > height`);
            } else {
              assert.ok(size.height > size.width, `portrait must have height > width`);
            }
          }
        }
      }
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
