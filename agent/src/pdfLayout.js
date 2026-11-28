import fs from 'fs';
import path from 'path';
import { PDFDocument, degrees } from 'pdf-lib';
import { SUPPORTED_NUP } from './capabilityMapper.js';

const PAPER_MM = {
  A3: [297, 420], A4: [210, 297], A5: [148, 210],
  Letter: [215.9, 279.4], Legal: [215.9, 355.6],
  Tabloid: [279.4, 431.8], Ledger: [431.8, 279.4]
};
const NUP_GRID_LANDSCAPE = { 1: [1, 1], 2: [2, 1], 3: [3, 1], 4: [2, 2], 6: [3, 2], 8: [4, 2], 9: [3, 3], 16: [4, 4] };
const NUP_GRID_PORTRAIT = { 1: [1, 1], 2: [1, 2], 3: [1, 3], 4: [2, 2], 6: [2, 3], 8: [2, 4], 9: [3, 3], 16: [4, 4] };

export function getNupGrid(pagesPerSheet, orientation = 'portrait') {
  const nup = Number(pagesPerSheet) || 1;
  const isLandscape = String(orientation || 'portrait').toLowerCase() === 'landscape';
  const table = isLandscape ? NUP_GRID_LANDSCAPE : NUP_GRID_PORTRAIT;
  return table[nup] || [1, 1];
}
const MM_TO_PT = 72 / 25.4;

export function parseNumericPageRange(input, pageCount) {
  const value = String(input || '').trim();
  if (!value) return Array.from({ length: pageCount }, (_, index) => index);
  if (!/^\d+(?:\s*-\s*\d+)?(?:\s*,\s*\d+(?:\s*-\s*\d+)?)*$/.test(value)) {
    throw new Error('Page range must contain numeric pages and ranges, such as 1-3,5.');
  }
  const selected = new Set();
  for (const token of value.split(',')) {
    const parts = token.trim().split('-').map(Number);
    const start = parts[0];
    const end = parts.length === 1 ? start : parts[1];
    if (start < 1 || end < 1 || start > pageCount || end > pageCount) {
      throw new Error(`Page range "${token.trim()}" is outside this ${pageCount}-page document.`);
    }
    const step = start <= end ? 1 : -1;
    for (let page = start; page !== end + step; page += step) selected.add(page - 1);
  }
  return [...selected].sort((a, b) => a - b);
}

function marginsInPoints(margins, width, height) {
  const mode = typeof margins === 'string' ? margins : String(margins?.mode || 'default');
  const baseMm = mode === 'minimum' ? 3 : (mode === 'custom' ? 6 : 0);
  const result = {
    left: Number(margins?.left ?? baseMm) * MM_TO_PT,
    right: Number(margins?.right ?? baseMm) * MM_TO_PT,
    top: Number(margins?.top ?? baseMm) * MM_TO_PT,
    bottom: Number(margins?.bottom ?? baseMm) * MM_TO_PT
  };
  for (const [side, amount] of Object.entries(result)) {
    if (!Number.isFinite(amount) || amount < 0 || amount > Math.min(width, height) * 0.4) {
      throw new Error(`Invalid ${side} margin for this page size.`);
    }
  }
  return result;
}

function getScale(printConfig) {
  const raw = printConfig.scaling?.mode ?? printConfig.scaling ?? 'fit';
  const mode = String(raw).toLowerCase();
  if (!['fit', 'actual', 'fill', 'custom'].includes(mode)) throw new Error(`Unsupported scaling mode "${mode}".`);
  const percent = Number(printConfig.scaling?.percent ?? printConfig.scale_percent ?? printConfig.scalePercent ?? 100);
  if (mode === 'custom' && (!Number.isFinite(percent) || percent < 50 || percent > 200)) {
    throw new Error('Custom scaling must be between 50% and 200%.');
  }
  return { mode, percent: percent / 100 };
}

function getSheetSize(printConfig, firstPage) {
  const name = String(printConfig.paper_size || printConfig.paperSize || 'A4');
  const mm = PAPER_MM[name];
  let [width, height] = mm ? mm.map(value => value * MM_TO_PT) : [firstPage.getWidth(), firstPage.getHeight()];
  if (printConfig.orientation === 'landscape' && width < height) [width, height] = [height, width];
  if (printConfig.orientation === 'portrait' && width > height) [width, height] = [height, width];
  return [width, height];
}

function placeOnPage(target, embeddedPage, sourceWidth, sourceHeight, cell, scaleMode, percent, margin, allowAutoRotate = false) {
  const availableWidth = cell.width - margin.left - margin.right;
  const availableHeight = cell.height - margin.top - margin.bottom;
  if (availableWidth <= 0 || availableHeight <= 0) throw new Error('Margins leave no printable page area.');

  // Only auto-rotate inside multi-page N-up cells where rotating significantly improves legibility.
  // For 1-up single pages, keep content upright in the user's selected portrait or landscape sheet orientation.
  const normalFit = Math.min(availableWidth / sourceWidth, availableHeight / sourceHeight);
  const rotatedFit = Math.min(availableWidth / sourceHeight, availableHeight / sourceWidth);
  const rotate = Boolean(allowAutoRotate && rotatedFit > normalFit * 1.05);
  const contentWidth = rotate ? sourceHeight : sourceWidth;
  const contentHeight = rotate ? sourceWidth : sourceHeight;
  let width = contentWidth;
  let height = contentHeight;
  if (scaleMode === 'fit') {
    const ratio = Math.min(availableWidth / contentWidth, availableHeight / contentHeight);
    width *= ratio;
    height *= ratio;
  } else if (scaleMode === 'fill') {
    const ratio = Math.max(availableWidth / contentWidth, availableHeight / contentHeight);
    width *= ratio;
    height *= ratio;
  } else if (scaleMode === 'actual') {
    // True 100% real-world original scale (72 PDF points = 1 inch)
    width = contentWidth;
    height = contentHeight;
  } else {
    width *= percent;
    height *= percent;
  }

  const x = cell.x + margin.left + (availableWidth - width) / 2;
  const y = cell.y + margin.bottom + (availableHeight - height) / 2;
  if (rotate) {
    // Rotate 90deg clockwise (degrees(-90)) and anchor bottom-left of rotated frame at (x, y + height)
    // so the rotated rectangle occupies [x, x + width] x [y, y + height] with zero clipping.
    target.drawPage(embeddedPage, {
      x,
      y: y + height,
      width: height,
      height: width,
      rotate: degrees(-90)
    });
  } else {
    target.drawPage(embeddedPage, { x, y, width, height });
  }
}

/** Creates a print-only transformed PDF when ranges, orientation, margins, custom/actual scale, or N-up require layout work. */
export async function preparePrintPdf(inputPath, outputPath, printConfig = {}) {
  const pagesPerSheet = Number(printConfig.pages_per_sheet ?? printConfig.pagesPerSheet ?? 1);
  if (!SUPPORTED_NUP.includes(pagesPerSheet)) throw new Error(`Pages per sheet must be one of ${SUPPORTED_NUP.join(', ')}.`);
  const marginsValue = printConfig.margins ?? 'default';
  const marginsMode = typeof marginsValue === 'string' ? marginsValue : String(marginsValue?.mode || 'custom');
  if (!['default', 'minimum', 'custom', 'none'].includes(marginsMode)) throw new Error(`Unsupported margins mode "${marginsMode}".`);
  const { mode: scalingMode, percent } = getScale(printConfig);
  const targetOrientation = String(printConfig.orientation || 'portrait').toLowerCase();
  const reverseOrder = String(printConfig.print_order || printConfig.printOrder || 'normal').toLowerCase() === 'reverse';
  const pageRange = String(printConfig.page_range || printConfig.page_range_input || '').trim();
  const needsLayout = pagesPerSheet > 1 || Boolean(pageRange) || reverseOrder || targetOrientation === 'landscape' || ['minimum', 'custom', 'none'].includes(marginsMode) || ['custom', 'fill', 'actual'].includes(scalingMode);
  if (!needsLayout) return { path: inputPath, generated: false, pageRangeApplied: false, layoutApplied: false };

  const source = await PDFDocument.load(fs.readFileSync(inputPath), { ignoreEncryption: true });
  const indices = parseNumericPageRange(pageRange, source.getPageCount());
  if (reverseOrder) indices.reverse();
  for (const idx of indices) {
    const srcPage = source.getPage(idx);
    if (!srcPage.node.Contents()) {
      srcPage.drawRectangle({ x: 0, y: 0, width: 0, height: 0 });
    }
  }
  const output = await PDFDocument.create();
  const embeddedPages = await output.embedPdf(source, indices);
  const mode = scalingMode === 'custom' || scalingMode === 'fill' || scalingMode === 'actual'
    ? scalingMode
    : (pagesPerSheet > 1 ? 'fit' : scalingMode);

  if (pagesPerSheet === 1) {
    const hasExplicitSheet = Boolean(printConfig.paper_size || printConfig.paperSize || printConfig.orientation);
    for (let index = 0; index < embeddedPages.length; index += 1) {
      const sourcePage = source.getPage(indices[index]);
      const [width, height] = hasExplicitSheet
        ? getSheetSize(printConfig, sourcePage)
        : [sourcePage.getWidth(), sourcePage.getHeight()];
      const page = output.addPage([width, height]);
      const margin = (scalingMode === 'actual' && marginsMode === 'default')
        ? { left: 0, right: 0, top: 0, bottom: 0 }
        : marginsInPoints(marginsValue, width, height);
      placeOnPage(page, embeddedPages[index], sourcePage.getWidth(), sourcePage.getHeight(), { x: 0, y: 0, width, height }, mode, percent, margin, false);
    }
  } else {
    const [columns, rows] = getNupGrid(pagesPerSheet, targetOrientation);
    const [sheetWidth, sheetHeight] = getSheetSize(printConfig, source.getPage(0));
    const cellWidth = sheetWidth / columns;
    const cellHeight = sheetHeight / rows;
    const margin = marginsMode === 'default'
      ? { left: 2 * MM_TO_PT, right: 2 * MM_TO_PT, top: 2 * MM_TO_PT, bottom: 2 * MM_TO_PT }
      : marginsInPoints(marginsValue, cellWidth, cellHeight);
    for (let offset = 0; offset < embeddedPages.length; offset += pagesPerSheet) {
      const sheet = output.addPage([sheetWidth, sheetHeight]);
      const sheetPages = embeddedPages.slice(offset, offset + pagesPerSheet);
      for (let cellIndex = 0; cellIndex < sheetPages.length; cellIndex += 1) {
        const sourcePage = source.getPage(indices[offset + cellIndex]);
        const row = Math.floor(cellIndex / columns);
        const column = cellIndex % columns;
        placeOnPage(sheet, sheetPages[cellIndex], sourcePage.getWidth(), sourcePage.getHeight(), {
          x: column * cellWidth,
          y: sheetHeight - (row + 1) * cellHeight,
          width: cellWidth,
          height: cellHeight
        }, mode === 'actual' ? 'fit' : mode, percent, margin, true);
      }
    }
  }

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, await output.save());
  return { path: outputPath, generated: true, pageRangeApplied: Boolean(pageRange), layoutApplied: true };
}
