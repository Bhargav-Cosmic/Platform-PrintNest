/**
 * Canonical Print Layout Geometry Engine
 * Shared identically by customer preview (PhysicalSheetPreview / DocumentCanvasPreview)
 * and the Windows print agent PDF layout generator (agent/src/pdfLayout.js).
 */

export const SUPPORTED_PAPER_SIZES = ['A4', 'A3', 'A5', 'Letter', 'Legal'];
export const SUPPORTED_NUP = [1, 2, 4, 6, 8, 9, 16];
export const MM_TO_PT = 72 / 25.4;

export const PAPER_MM = {
  A3: [297, 420],
  A4: [210, 297],
  A5: [148, 210],
  Letter: [215.9, 279.4],
  Legal: [215.9, 355.6],
  Tabloid: [279.4, 431.8],
  Ledger: [431.8, 279.4],
};

export const NUP_GRID_PORTRAIT = {
  1: { cols: 1, rows: 1 },
  // Portrait 2-up uses the same left-to-right reading order as browser print
  // previews. Stacking the pages vertically made the physical-sheet preview
  // disagree with the imposition sent to the agent.
  2: { cols: 2, rows: 1 },
  4: { cols: 2, rows: 2 },
  6: { cols: 2, rows: 3 },
  8: { cols: 2, rows: 4 },
  9: { cols: 3, rows: 3 },
  16: { cols: 4, rows: 4 },
};

export const NUP_GRID_LANDSCAPE = {
  1: { cols: 1, rows: 1 },
  2: { cols: 2, rows: 1 },
  4: { cols: 2, rows: 2 },
  6: { cols: 3, rows: 2 },
  8: { cols: 4, rows: 2 },
  9: { cols: 3, rows: 3 },
  16: { cols: 4, rows: 4 },
};

const MICRO_XEROX_MAP = {
  twoPerSheet: 2,
  fourPerSheet: 4,
  sixPerSheet: 6,
};

/**
 * Resolves the authoritative pages-per-sheet integer cleanly regardless of service mode (printer or xerox).
 */
export function resolvePagesPerSheet(settings = {}) {
  const explicitRaw = settings.pages_per_sheet ?? settings.pagesPerSheet;
  const explicitNum = Number(explicitRaw);
  if (SUPPORTED_NUP.includes(explicitNum) && (explicitNum > 1 || !settings.microXerox || settings.microXerox === 'normal')) {
    return explicitNum;
  }
  if (settings.microXerox && MICRO_XEROX_MAP[settings.microXerox]) {
    return MICRO_XEROX_MAP[settings.microXerox];
  }
  if (SUPPORTED_NUP.includes(explicitNum)) {
    return explicitNum;
  }
  return 1;
}

export function normalizeOrientation(orientation) {
  return String(orientation || 'portrait').toLowerCase() === 'landscape' ? 'landscape' : 'portrait';
}

export function getRecommendedDuplexSide(orientation = 'portrait', pagesPerSheet = 1) {
  // Portrait sheets (all N-up) flip along Long Edge (book binding) so the backside stays upright.
  // Landscape sheets are pre-rotated 90° onto Portrait sheets by printEngine, so Short Edge keeps the backside upright.
  return normalizeOrientation(orientation) === 'landscape' ? 'double_short' : 'double_long';
}

export function getNupGrid(pagesPerSheet, orientation = 'portrait') {
  const nup = SUPPORTED_NUP.includes(Number(pagesPerSheet)) ? Number(pagesPerSheet) : 1;
  const normOrient = normalizeOrientation(orientation);
  const table = normOrient === 'landscape' ? NUP_GRID_LANDSCAPE : NUP_GRID_PORTRAIT;
  const grid = table[nup] || NUP_GRID_PORTRAIT[1];
  return { cols: grid.cols, rows: grid.rows };
}

export function getSheetDimensionsPt(paperSize = 'A4', orientation = 'portrait', fallbackPageSize = null) {
  const key = String(paperSize || 'A4');
  const mm = PAPER_MM[key] || PAPER_MM[Object.keys(PAPER_MM).find((k) => k.toLowerCase() === key.toLowerCase())];
  let widthPt;
  let heightPt;
  if (mm) {
    widthPt = mm[0] * MM_TO_PT;
    heightPt = mm[1] * MM_TO_PT;
  } else if (fallbackPageSize?.width && fallbackPageSize?.height) {
    widthPt = Number(fallbackPageSize.width);
    heightPt = Number(fallbackPageSize.height);
  } else {
    widthPt = PAPER_MM.A4[0] * MM_TO_PT;
    heightPt = PAPER_MM.A4[1] * MM_TO_PT;
  }

  const normOrient = normalizeOrientation(orientation);
  if (normOrient === 'landscape' && widthPt < heightPt) {
    return { widthPt: heightPt, heightPt: widthPt, orientation: normOrient, paperSize: key };
  }
  if (normOrient === 'portrait' && widthPt > heightPt) {
    return { widthPt: heightPt, heightPt: widthPt, orientation: normOrient, paperSize: key };
  }
  return { widthPt, heightPt, orientation: normOrient, paperSize: key };
}

export function getMarginsPt(margins = 'default', pagesPerSheet = 1, scaling = 'fit', cellWidthPt = 595.28, cellHeightPt = 841.89) {
  const mode = typeof margins === 'string' ? margins.toLowerCase() : String(margins?.mode || 'custom').toLowerCase();
  if (!['default', 'minimum', 'custom', 'none'].includes(mode)) {
    throw new Error(`Unsupported margins mode "${mode}".`);
  }

  let baseMm = 0;
  if (mode === 'none') baseMm = 0;
  else if (mode === 'minimum') baseMm = 3;
  else if (mode === 'custom') baseMm = 6;
  else {
    // 'default' margin: N-up cells always keep clean 2mm separation; 1-up keeps 0 extra inset unless user chooses minimum/custom.
    baseMm = pagesPerSheet > 1 ? 2 : 0;
  }

  const obj = typeof margins === 'object' && margins !== null ? margins : {};
  const result = {
    left: Number(obj.left ?? baseMm) * MM_TO_PT,
    right: Number(obj.right ?? baseMm) * MM_TO_PT,
    top: Number(obj.top ?? baseMm) * MM_TO_PT,
    bottom: Number(obj.bottom ?? baseMm) * MM_TO_PT,
    mode,
  };

  for (const side of ['left', 'right', 'top', 'bottom']) {
    const amount = result[side];
    if (!Number.isFinite(amount) || amount < 0 || amount > Math.min(cellWidthPt, cellHeightPt) * 0.4) {
      throw new Error(`Invalid ${side} margin for this page size.`);
    }
  }
  return result;
}

/**
 * Computes physical sheet dimensions, slot grid coordinates, and cell geometry in PDF points.
 * Both CSS Preview and PDF output read these identical coordinates.
 */
export function computeSheetLayoutSpec(printConfig = {}, fallbackPageSize = null) {
  const paperSize = String(printConfig.paper_size || printConfig.paperSize || 'A4');
  const orientation = normalizeOrientation(printConfig.orientation || 'portrait');
  const pagesPerSheet = resolvePagesPerSheet(printConfig);
  const scalingRaw = printConfig.scaling?.mode ?? printConfig.scaling ?? 'fit';
  const scaling = String(scalingRaw).toLowerCase();
  const scalePercent = Math.min(200, Math.max(50, Number(printConfig.scaling?.percent ?? printConfig.scale_percent ?? printConfig.scalePercent ?? 100) || 100));

  const { widthPt: sheetWidthPt, heightPt: sheetHeightPt } = getSheetDimensionsPt(paperSize, orientation, fallbackPageSize);
  const { cols, rows } = getNupGrid(pagesPerSheet, orientation);
  const cellWidthPt = sheetWidthPt / cols;
  const cellHeightPt = sheetHeightPt / rows;
  const marginPt = getMarginsPt(printConfig.margins ?? 'default', pagesPerSheet, scaling, cellWidthPt, cellHeightPt);

  const slots = [];
  for (let cellIndex = 0; cellIndex < pagesPerSheet; cellIndex += 1) {
    const row = Math.floor(cellIndex / cols);
    const col = cellIndex % cols;
    const xPt = col * cellWidthPt;
    const domYPt = row * cellHeightPt;
    const pdfYPt = sheetHeightPt - (row + 1) * cellHeightPt;

    slots.push({
      slotIndex: cellIndex,
      row,
      col,
      xPt,
      domYPt,
      pdfYPt,
      widthPt: cellWidthPt,
      heightPt: cellHeightPt,
      leftPct: (col / cols) * 100,
      topPct: (row / rows) * 100,
      widthPct: 100 / cols,
      heightPct: 100 / rows,
    });
  }

  return {
    paperSize,
    orientation,
    pagesPerSheet,
    scaling,
    scalePercent,
    sheetWidthPt,
    sheetHeightPt,
    aspectRatio: sheetWidthPt / sheetHeightPt,
    cols,
    rows,
    cellWidthPt,
    cellHeightPt,
    marginPt,
    slots,
  };
}

/**
 * Computes exact draw dimensions and coordinates inside a single slot (upright, zero sideways rotation).
 */
export function computeSlotContentPlacementPt(
  sourceWidthPt,
  sourceHeightPt,
  slot,
  marginPt,
  scaling = 'fit',
  scalePercent = 100,
  pagesPerSheet = 1
) {
  const safeSrcW = Math.max(1, Number(sourceWidthPt) || PAPER_MM.A4[0] * MM_TO_PT);
  const safeSrcH = Math.max(1, Number(sourceHeightPt) || PAPER_MM.A4[1] * MM_TO_PT);

  const availW = slot.widthPt - marginPt.left - marginPt.right;
  const availH = slot.heightPt - marginPt.top - marginPt.bottom;
  if (availW <= 0 || availH <= 0) {
    throw new Error('Margins leave no printable page area.');
  }

  const fitScale = Math.min(availW / safeSrcW, availH / safeSrcH);
  const fillScale = Math.max(availW / safeSrcW, availH / safeSrcH);
  const effectiveMode = pagesPerSheet > 1 && scaling === 'actual' ? 'fit' : scaling;
  const pct = Math.min(200, Math.max(50, Number(scalePercent) || 100)) / 100;

  let drawW = safeSrcW;
  let drawH = safeSrcH;
  if (effectiveMode === 'fit') {
    drawW = safeSrcW * fitScale;
    drawH = safeSrcH * fitScale;
  } else if (effectiveMode === 'fill') {
    drawW = safeSrcW * fillScale;
    drawH = safeSrcH * fillScale;
  } else if (effectiveMode === 'actual') {
    drawW = safeSrcW;
    drawH = safeSrcH;
  } else if (effectiveMode === 'custom') {
    const customRatio = pagesPerSheet > 1 ? fitScale * pct : pct;
    drawW = safeSrcW * customRatio;
    drawH = safeSrcH * customRatio;
  }

  const offsetLeftPt = marginPt.left + (availW - drawW) / 2;
  const offsetTopPt = marginPt.top + (availH - drawH) / 2;
  const offsetBottomPt = marginPt.bottom + (availH - drawH) / 2;

  return {
    drawWidthPt: drawW,
    drawHeightPt: drawH,
    // Relative to slot top-left (for CSS/Canvas preview)
    offsetLeftPt,
    offsetTopPt,
    // Absolute PDF coordinates inside sheet (for pdf-lib drawPage)
    pdfXPt: slot.xPt + offsetLeftPt,
    pdfYPt: slot.pdfYPt + offsetBottomPt,
  };
}
