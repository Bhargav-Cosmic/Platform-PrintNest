import fs from 'fs';
import path from 'path';
import { PDFDocument } from 'pdf-lib';
import { SUPPORTED_NUP } from './capabilityMapper.js';
import {
  computeSheetLayoutSpec,
  computeSlotContentPlacementPt,
  getNupGrid as getSharedNupGrid,
  getMarginsPt,
  normalizeOrientation,
} from '../../client/src/utils/printLayoutGeometry.js';

export function getNupGrid(pagesPerSheet, orientation = 'portrait') {
  const { cols, rows } = getSharedNupGrid(pagesPerSheet, orientation);
  return [cols, rows];
}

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

function getScale(printConfig) {
  const raw = printConfig.scaling?.mode ?? printConfig.scaling ?? 'fit';
  const mode = String(raw).toLowerCase();
  if (!['fit', 'actual', 'fill', 'custom'].includes(mode)) throw new Error(`Unsupported scaling mode "${mode}".`);
  const percent = Number(printConfig.scaling?.percent ?? printConfig.scale_percent ?? printConfig.scalePercent ?? 100);
  if (mode === 'custom' && (!Number.isFinite(percent) || percent < 50 || percent > 200)) {
    throw new Error('Custom scaling must be between 50% and 200%.');
  }
  return { mode, percent };
}

/** Creates a print-only transformed PDF when ranges, orientation, margins, custom/actual scale, or N-up require layout work. */
export async function preparePrintPdf(inputPath, outputPath, printConfig = {}) {
  const pagesPerSheet = Number(printConfig.pages_per_sheet ?? printConfig.pagesPerSheet ?? 1);
  if (!SUPPORTED_NUP.includes(pagesPerSheet)) throw new Error(`Pages per sheet must be one of ${SUPPORTED_NUP.join(', ')}.`);
  const marginsValue = printConfig.margins ?? 'default';
  const marginsMode = typeof marginsValue === 'string' ? marginsValue : String(marginsValue?.mode || 'custom');
  if (!['default', 'minimum', 'custom', 'none'].includes(marginsMode)) throw new Error(`Unsupported margins mode "${marginsMode}".`);
  const { mode: scalingMode, percent } = getScale(printConfig);
  const targetOrientation = normalizeOrientation(printConfig.orientation || 'portrait');
  const reverseOrder = String(printConfig.print_order || printConfig.printOrder || 'normal').toLowerCase() === 'reverse';
  const pageRange = String(printConfig.page_range || printConfig.page_range_input || '').trim();
  const explicitPaperSize = String(printConfig.paper_size || printConfig.paperSize || '').trim();
  const explicitOrientation = String(printConfig.orientation || '').trim().toLowerCase();
  const baseNeedsLayout = pagesPerSheet > 1 || Boolean(pageRange) || reverseOrder || targetOrientation === 'landscape' || ['minimum', 'custom', 'none'].includes(marginsMode) || ['custom', 'fill', 'actual'].includes(scalingMode);

  const sourceBytes = fs.readFileSync(inputPath);
  const source = await PDFDocument.load(sourceBytes, { ignoreEncryption: true });
  let needsPaperOrOrientSync = false;
  if (!baseNeedsLayout && (explicitPaperSize || explicitOrientation)) {
    const firstPage = source.getPage(0);
    const targetSpec = computeSheetLayoutSpec({
      paper_size: explicitPaperSize || 'A4',
      orientation: targetOrientation,
      pages_per_sheet: 1,
    }, { width: firstPage.getWidth(), height: firstPage.getHeight() });
    for (let i = 0; i < source.getPageCount(); i += 1) {
      const sp = source.getPage(i);
      if (Math.abs(sp.getWidth() - targetSpec.sheetWidthPt) > 2 || Math.abs(sp.getHeight() - targetSpec.sheetHeightPt) > 2) {
        needsPaperOrOrientSync = true;
        break;
      }
    }
  }

  if (!baseNeedsLayout && !needsPaperOrOrientSync) {
    return { path: inputPath, generated: false, pageRangeApplied: false, layoutApplied: false };
  }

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

  const hasExplicitSheet = Boolean(printConfig.paper_size || printConfig.paperSize || printConfig.orientation);
  const normalizedConfig = {
    ...printConfig,
    pages_per_sheet: pagesPerSheet,
    orientation: targetOrientation,
    scaling: { mode: scalingMode, percent },
    margins: marginsValue,
  };

  if (pagesPerSheet === 1) {
    for (let index = 0; index < embeddedPages.length; index += 1) {
      const sourcePage = source.getPage(indices[index]);
      const srcSize = { width: sourcePage.getWidth(), height: sourcePage.getHeight() };
      const layout = computeSheetLayoutSpec(
        hasExplicitSheet ? normalizedConfig : { ...normalizedConfig, paper_size: '__SOURCE__' },
        srcSize
      );
      const sheetW = hasExplicitSheet ? layout.sheetWidthPt : srcSize.width;
      const sheetH = hasExplicitSheet ? layout.sheetHeightPt : srcSize.height;
      const marginPt = (scalingMode === 'actual' && marginsMode === 'default')
        ? { left: 0, right: 0, top: 0, bottom: 0 }
        : getMarginsPt(marginsValue, 1, scalingMode, sheetW, sheetH);
      const slot = { xPt: 0, pdfYPt: 0, widthPt: sheetW, heightPt: sheetH };
      const placement = computeSlotContentPlacementPt(
        srcSize.width,
        srcSize.height,
        slot,
        marginPt,
        scalingMode,
        percent,
        1
      );
      const page = output.addPage([sheetW, sheetH]);
      page.drawPage(embeddedPages[index], {
        x: placement.pdfXPt,
        y: placement.pdfYPt,
        width: placement.drawWidthPt,
        height: placement.drawHeightPt,
      });
    }
  } else {
    const firstSource = source.getPage(indices[0] ?? 0);
    const layout = computeSheetLayoutSpec(normalizedConfig, {
      width: firstSource.getWidth(),
      height: firstSource.getHeight(),
    });
    for (let offset = 0; offset < embeddedPages.length; offset += pagesPerSheet) {
      const sheet = output.addPage([layout.sheetWidthPt, layout.sheetHeightPt]);
      const sheetPages = embeddedPages.slice(offset, offset + pagesPerSheet);
      for (let cellIndex = 0; cellIndex < sheetPages.length; cellIndex += 1) {
        const sourcePage = source.getPage(indices[offset + cellIndex]);
        const slot = layout.slots[cellIndex];
        const placement = computeSlotContentPlacementPt(
          sourcePage.getWidth(),
          sourcePage.getHeight(),
          slot,
          layout.marginPt,
          scalingMode,
          percent,
          pagesPerSheet
        );
        sheet.drawPage(sheetPages[cellIndex], {
          x: placement.pdfXPt,
          y: placement.pdfYPt,
          width: placement.drawWidthPt,
          height: placement.drawHeightPt,
        });
      }
    }
  }

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, await output.save());
  return { path: outputPath, generated: true, pageRangeApplied: Boolean(pageRange), layoutApplied: true };
}
