/**
 * PrintNest - Advanced Print Settings & Authoritative Pricing Engine
 * Phase 3 Implementation
 */

export const SUPPORTED_PAPER_SIZES = ['A4', 'A3', 'A5', 'Legal', 'Letter'];
export const SUPPORTED_NUP_VALUES = [1, 2, 4, 6, 8, 9, 16];
export const SUPPORTED_SIDES = ['single', 'double', 'double_long', 'double_short'];
export const SUPPORTED_SCALING = ['fit', 'actual', 'fill', 'custom'];
export const SUPPORTED_MARGINS = ['default', 'minimum', 'custom'];
export const SUPPORTED_SERVICES = ['xerox', 'printer'];
export const SUPPORTED_PAPER_TYPES = ['plain', 'bond', 'glossy', 'cardstock'];

export function getDefaultShopPricing() {
  return {
    bw_single: 2.0,
    bw_double: 3.0,
    color_single: 10.0,
    color_double: 18.0,
    services: {
      xerox_base: 2.0,
      printer_base: 3.0,
      min_order_amount: 0.0,
      service_charge: 0.0
    },
    sides: {
      xerox: {
        bw: { single: 2.0, double_long: 2.0, double_short: 2.0 },
        color: { single: 10.0, double_long: 10.0, double_short: 10.0 }
      },
      printer: {
        bw: { single: 3.0, double_long: 3.0, double_short: 3.0 },
        color: { single: 10.0, double_long: 10.0, double_short: 10.0 }
      }
    },
    paper_sizes: {
      A4: 0,
      A3: 6.0,
      A5: 0,
      Legal: 1.0,
      Letter: 0.5
    },
    nup_discounts: {
      1: 0,
      2: 0,
      3: 0,
      4: 0,
      6: 0,
      8: 0,
      9: 0,
      16: 0
    },
    paper_types: {
      plain: 0,
      bond: 2.0,
      glossy: 8.0,
      cardstock: 6.0
    },
    custom_margins_fee: 0,
    custom_scaling_fee: 0,
    volume_discounts: [
      { min_pages: 1, max_pages: 50, discount_percent: 0 },
      { min_pages: 51, max_pages: 200, discount_percent: 15 },
      { min_pages: 201, max_pages: 9999, discount_percent: 25 }
    ],
    finishing: {
      staple: { name: "Staple Pinning", price: 2.0, enabled: true },
      spiral: { name: "Spiral Soft Binding", price: 35.0, enabled: true },
      hard_binding: { name: "Project Hard Binding (Gold Foil)", price: 180.0, enabled: true },
      lamination: { name: "Gloss Lamination", price: 20.0, enabled: true }
    },
    min_order_amount: 0
  };
}

export function normalizeShopPricing(inputPricing = {}) {
  const defaults = getDefaultShopPricing();
  if (!inputPricing || typeof inputPricing !== 'object' || Array.isArray(inputPricing) || Object.keys(inputPricing).length === 0) {
    return defaults;
  }

  const hasExplicitBwSingle = inputPricing.bw_single !== undefined;
  const hasExplicitBwDouble = inputPricing.bw_double !== undefined;
  const hasExplicitColorSingle = inputPricing.color_single !== undefined;
  const hasExplicitColorDouble = inputPricing.color_double !== undefined;

  const bw_single = Number(inputPricing.bw_single ?? defaults.bw_single);
  const bw_double = Number(inputPricing.bw_double ?? defaults.bw_double);
  const color_single = Number(inputPricing.color_single ?? defaults.color_single);
  const color_double = Number(inputPricing.color_double ?? defaults.color_double);
  const min_order_amount = Number(inputPricing.services?.min_order_amount ?? inputPricing.min_order_amount ?? defaults.min_order_amount);

  const services = {
    xerox_base: Number(inputPricing.services?.xerox_base ?? (hasExplicitBwSingle ? bw_single : defaults.services.xerox_base)),
    printer_base: Number(inputPricing.services?.printer_base ?? (hasExplicitBwSingle ? bw_single : defaults.services.printer_base)),
    min_order_amount: min_order_amount,
    service_charge: Number(inputPricing.services?.service_charge ?? 0)
  };

  const sides = {
    xerox: {
      bw: {
        single: Number(inputPricing.sides?.xerox?.bw?.single ?? (hasExplicitBwSingle ? bw_single : defaults.sides.xerox.bw.single)),
        double_long: Number(inputPricing.sides?.xerox?.bw?.double_long ?? (hasExplicitBwDouble ? bw_double : defaults.sides.xerox.bw.double_long)),
        double_short: Number(inputPricing.sides?.xerox?.bw?.double_short ?? (hasExplicitBwDouble ? bw_double : defaults.sides.xerox.bw.double_short))
      },
      color: {
        single: Number(inputPricing.sides?.xerox?.color?.single ?? (hasExplicitColorSingle ? color_single : defaults.sides.xerox.color.single)),
        double_long: Number(inputPricing.sides?.xerox?.color?.double_long ?? (hasExplicitColorDouble ? color_double : defaults.sides.xerox.color.double_long)),
        double_short: Number(inputPricing.sides?.xerox?.color?.double_short ?? (hasExplicitColorDouble ? color_double : defaults.sides.xerox.color.double_short))
      }
    },
    printer: {
      bw: {
        single: Number(inputPricing.sides?.printer?.bw?.single ?? (hasExplicitBwSingle ? bw_single : defaults.sides.printer.bw.single)),
        double_long: Number(inputPricing.sides?.printer?.bw?.double_long ?? (hasExplicitBwDouble ? bw_double : defaults.sides.printer.bw.double_long)),
        double_short: Number(inputPricing.sides?.printer?.bw?.double_short ?? (hasExplicitBwDouble ? bw_double : defaults.sides.printer.bw.double_short))
      },
      color: {
        single: Number(inputPricing.sides?.printer?.color?.single ?? (hasExplicitColorSingle ? color_single : defaults.sides.printer.color.single)),
        double_long: Number(inputPricing.sides?.printer?.color?.double_long ?? (hasExplicitColorDouble ? color_double : defaults.sides.printer.color.double_long)),
        double_short: Number(inputPricing.sides?.printer?.color?.double_short ?? (hasExplicitColorDouble ? color_double : defaults.sides.printer.color.double_short))
      }
    }
  };

  const paper_sizes = {
    A4: Number(inputPricing.paper_sizes?.A4 ?? defaults.paper_sizes.A4),
    A3: Number(inputPricing.paper_sizes?.A3 ?? defaults.paper_sizes.A3),
    A5: Number(inputPricing.paper_sizes?.A5 ?? defaults.paper_sizes.A5),
    Legal: Number(inputPricing.paper_sizes?.Legal ?? defaults.paper_sizes.Legal),
    Letter: Number(inputPricing.paper_sizes?.Letter ?? defaults.paper_sizes.Letter),
    ...(inputPricing.paper_sizes || {})
  };

  const nup_discounts = {
    1: Number(inputPricing.nup_discounts?.[1] ?? 0),
    2: Number(inputPricing.nup_discounts?.[2] ?? 0),
    3: Number(inputPricing.nup_discounts?.[3] ?? 0),
    4: Number(inputPricing.nup_discounts?.[4] ?? 0),
    6: Number(inputPricing.nup_discounts?.[6] ?? 0),
    8: Number(inputPricing.nup_discounts?.[8] ?? 0),
    9: Number(inputPricing.nup_discounts?.[9] ?? 0),
    16: Number(inputPricing.nup_discounts?.[16] ?? 0),
    ...(inputPricing.nup_discounts || {})
  };

  const paper_types = {
    plain: Number(inputPricing.paper_types?.plain ?? 0),
    bond: Number(inputPricing.paper_types?.bond ?? 2.0),
    glossy: Number(inputPricing.paper_types?.glossy ?? 8.0),
    cardstock: Number(inputPricing.paper_types?.cardstock ?? 6.0),
    ...(inputPricing.paper_types || {})
  };

  const finishing = inputPricing.finishing ? { ...defaults.finishing, ...inputPricing.finishing } : defaults.finishing;
  const volume_discounts = Array.isArray(inputPricing.volume_discounts) ? inputPricing.volume_discounts : defaults.volume_discounts;

  return {
    ...inputPricing,
    bw_single,
    bw_double,
    color_single,
    color_double,
    services,
    sides,
    paper_sizes,
    nup_discounts,
    paper_types,
    custom_margins_fee: Number(inputPricing.custom_margins_fee ?? 0),
    custom_scaling_fee: Number(inputPricing.custom_scaling_fee ?? 0),
    volume_discounts,
    finishing,
    min_order_amount
  };
}

/**
 * Parse and strictly validate a page range string like "1-5, 8, 10-12"
 * against the actual document page count.
 *
 * Rules:
 * - Rejects non-numeric/invalid format (e.g. letters, negative numbers, zero, trailing commas with nothing)
 * - Rejects inverted ranges (e.g. "5-2")
 * - Rejects out-of-bounds page numbers (> totalPages or < 1)
 * - Deduplicates and sorts page numbers
 */
export function parseAndValidatePageRange(rangeStr, totalPages = 1) {
  const maxPages = Math.max(1, Number(totalPages) || 1);
  if (!rangeStr || typeof rangeStr !== 'string' || !rangeStr.trim()) {
    return {
      valid: false,
      error: 'Page range string cannot be empty.'
    };
  }

  const trimmed = rangeStr.trim();
  // Valid characters: digits, comma, hyphen, space
  if (!/^[\d\s,-]+$/.test(trimmed)) {
    return {
      valid: false,
      error: `Invalid characters in page range "${trimmed}". Only numbers, commas, and hyphens are allowed.`
    };
  }

  const parts = trimmed.split(',').map(p => p.trim()).filter(Boolean);
  if (parts.length === 0) {
    return {
      valid: false,
      error: 'Please provide at least one valid page number or range.'
    };
  }

  const pagesSet = new Set();

  for (const part of parts) {
    // Single page: e.g. "5"
    if (/^\d+$/.test(part)) {
      const pageNum = parseInt(part, 10);
      if (pageNum < 1) {
        return {
          valid: false,
          error: `Page number ${pageNum} is invalid. Page numbers must start from 1.`
        };
      }
      if (pageNum > maxPages) {
        return {
          valid: false,
          error: `Page ${pageNum} exceeds document length (${maxPages} page${maxPages !== 1 ? 's' : ''}).`
        };
      }
      pagesSet.add(pageNum);
      continue;
    }

    // Range: e.g. "1-5"
    const rangeMatch = part.match(/^(\d+)\s*-\s*(\d+)$/);
    if (rangeMatch) {
      const start = parseInt(rangeMatch[1], 10);
      const end = parseInt(rangeMatch[2], 10);

      if (start < 1) {
        return {
          valid: false,
          error: `Range start ${start} is invalid. Page numbers must start from 1.`
        };
      }
      if (start > end) {
        return {
          valid: false,
          error: `Inverted page range "${part}" is invalid. Start page (${start}) cannot be greater than end page (${end}).`
        };
      }
      if (end > maxPages) {
        return {
          valid: false,
          error: `Page range "${part}" exceeds document length (${maxPages} page${maxPages !== 1 ? 's' : ''}).`
        };
      }

      for (let p = start; p <= end; p++) {
        pagesSet.add(p);
      }
      continue;
    }

    return {
      valid: false,
      error: `Malformed page range segment "${part}". Use formats like "1-5" or "8".`
    };
  }

  if (pagesSet.size === 0) {
    return {
      valid: false,
      error: 'No valid pages could be parsed from the provided range.'
    };
  }

  const sortedPages = Array.from(pagesSet).sort((a, b) => a - b);
  return {
    valid: true,
    pages: sortedPages,
    count: sortedPages.length
  };
}

/**
 * Validate and normalize print settings for a document against shop capabilities.
 */
export function normalizeAndValidatePrintSettings(shop = {}, input = {}, totalDocPages = 1) {
  const maxPages = Math.max(1, Number(totalDocPages) || 1);
  const shopPricing = shop.pricing || {};
  const shopSettings = shop.settings || {};

  // 1. Color mode
  const rawColor = input.color_mode || input.color || 'bw';
  if (!['bw', 'color'].includes(rawColor)) {
    return { valid: false, error: 'Color mode must be either "bw" or "color".' };
  }
  const colorMode = rawColor;

  // 2. Copies
  const minCopies = Number.isInteger(Number(shopSettings.min_copies)) ? Math.max(1, Number(shopSettings.min_copies)) : 1;
  const maxCopies = Number.isInteger(Number(shopSettings.max_copies)) ? Math.min(1000, Number(shopSettings.max_copies)) : 500;
  const rawCopies = input.copies !== undefined ? Number(input.copies) : 1;
  if (!Number.isInteger(rawCopies) || rawCopies < minCopies || rawCopies > maxCopies) {
    return {
      valid: false,
      error: `Number of copies must be an integer between ${minCopies} and ${maxCopies}. Received: ${input.copies}`
    };
  }
  const copies = rawCopies;

  // 3. Page selection & range
  const pageSelection = input.page_selection || input.pageRange || 'all';
  if (!['all', 'current', 'custom'].includes(pageSelection)) {
    return { valid: false, error: 'Page selection must be "all", "current", or "custom".' };
  }

  let selectedPages = [];
  let pageRangeInput = input.page_range_input || input.pageRangeInput || '';

  if (pageSelection === 'all') {
    selectedPages = Array.from({ length: maxPages }, (_, i) => i + 1);
  } else if (pageSelection === 'current') {
    selectedPages = [1];
  } else if (pageSelection === 'custom') {
    const rangeResult = parseAndValidatePageRange(pageRangeInput, maxPages);
    if (!rangeResult.valid) {
      return { valid: false, error: rangeResult.error };
    }
    selectedPages = rangeResult.pages;
  }

  // 4. Orientation
  const rawOrientation = input.orientation || 'portrait';
  if (!['portrait', 'landscape'].includes(rawOrientation)) {
    return { valid: false, error: 'Page orientation must be "portrait" or "landscape".' };
  }
  const orientation = rawOrientation;

  // Service Type (Xerox vs Printer)
  const rawService = input.service_type || input.serviceType || input.service || input.printType || 'printer';
  const serviceType = rawService === 'xerox' ? 'xerox' : 'printer';

  // Paper Type
  const rawPaperType = input.paper_type || input.paperType || 'plain';
  const paperType = SUPPORTED_PAPER_TYPES.includes(rawPaperType) ? rawPaperType : 'plain';

  // 5. Paper size
  const rawPaperSize = input.paper_size || input.paperSize || 'A4';
  if (!SUPPORTED_PAPER_SIZES.includes(rawPaperSize)) {
    return { valid: false, error: `Paper size "${rawPaperSize}" is not supported. Supported sizes: ${SUPPORTED_PAPER_SIZES.join(', ')}.` };
  }
  // Check shop pricing compatibility for paper size if shop specifies paper sizes
  if (shopPricing.paper_sizes && !Object.hasOwn(shopPricing.paper_sizes, rawPaperSize) && !['A4', 'Legal', 'Letter'].includes(rawPaperSize)) {
    return { valid: false, error: `Paper size "${rawPaperSize}" is not offered by this shop.` };
  }
  const paperSize = rawPaperSize;

  // 6. Sides (Duplex)
  const rawSides = input.sides || 'single';
  if (!SUPPORTED_SIDES.includes(rawSides)) {
    return { valid: false, error: `Sides setting "${rawSides}" is invalid. Must be one of: ${SUPPORTED_SIDES.join(', ')}.` };
  }
  // Normalize legacy 'double' based on orientation so landscape flips cleanly like a book
  const rawOrientForDuplex = String(input.orientation || 'portrait').toLowerCase();
  const sides = rawSides === 'double'
    ? (rawOrientForDuplex === 'landscape' ? 'double_short' : 'double_long')
    : rawSides;
  const isDuplex = sides === 'double_long' || sides === 'double_short';

  // 7. Pages per sheet (N-up)
  const rawNup = input.pages_per_sheet !== undefined ? Number(input.pages_per_sheet) : (input.pagesPerSheet !== undefined ? Number(input.pagesPerSheet) : 1);
  if (!SUPPORTED_NUP_VALUES.includes(rawNup)) {
    return {
      valid: false,
      error: `Pages per sheet (N-up) must be one of [${SUPPORTED_NUP_VALUES.join(', ')}]. Received: ${input.pages_per_sheet || input.pagesPerSheet}`
    };
  }
  const pagesPerSheet = rawNup;

  // 8. Scaling
  const rawScaling = input.scaling || 'fit';
  if (!SUPPORTED_SCALING.includes(rawScaling)) {
    return { valid: false, error: `Scaling mode "${rawScaling}" is invalid. Must be one of: ${SUPPORTED_SCALING.join(', ')}.` };
  }
  let scalePercent = 100;
  if (rawScaling === 'custom') {
    const rawPercent = Number(input.scale_percent ?? input.scalePercent ?? 100);
    if (!Number.isFinite(rawPercent) || rawPercent < 50 || rawPercent > 200) {
      return { valid: false, error: 'Custom scale percentage must be between 50% and 200%.' };
    }
    scalePercent = Math.round(rawPercent);
  }
  const scaling = {
    mode: rawScaling,
    percent: scalePercent
  };

  // 9. Margins
  const rawMargins = input.margins || 'default';
  if (typeof rawMargins === 'string' && !SUPPORTED_MARGINS.includes(rawMargins)) {
    return { valid: false, error: `Margins setting "${rawMargins}" is invalid. Must be one of: ${SUPPORTED_MARGINS.join(', ')}.` };
  }
  let margins = typeof rawMargins === 'string' ? { mode: rawMargins } : { mode: 'custom', ...rawMargins };

  // 10. Paper tray
  const paperTray = input.paper_tray || input.paperTray || 'default';

  // 11. Finishing
  const rawFinishing = Array.isArray(input.finishing) ? input.finishing : [];
  if (shopPricing.finishing) {
    for (const fKey of rawFinishing) {
      if (!shopPricing.finishing[fKey] || !shopPricing.finishing[fKey].enabled) {
        return { valid: false, error: `Selected finishing option "${fKey}" is unavailable at this shop.` };
      }
    }
  }

  // 12. Printer verification if specified
  const availablePrinters = shop.agent_status?.detected_printers || [];
  const printerName = input.printer_name ? String(input.printer_name) : '';
  if (printerName && !availablePrinters.some(p => p.name === printerName && p.is_online)) {
    return { valid: false, error: 'The selected printer is not currently online at this shop.' };
  }
  if (colorMode === 'color' && printerName) {
    const printer = availablePrinters.find(p => p.name === printerName);
    if (printer?.type === 'bw') {
      return { valid: false, error: 'The selected printer does not support colour.' };
    }
  }

  return {
    valid: true,
    normalized: {
      service_type: serviceType,
      paper_type: paperType,
      color_mode: colorMode,
      copies,
      page_selection: pageSelection,
      page_range_input: pageRangeInput,
      selected_pages: selectedPages,
      selected_page_count: selectedPages.length,
      orientation,
      paper_size: paperSize,
      sides,
      is_duplex: isDuplex,
      pages_per_sheet: pagesPerSheet,
      scaling,
      margins,
      paper_tray: paperTray,
      finishing: rawFinishing,
      printer_name: printerName || undefined
    }
  };
}

/**
 * Authoritative Server-Side Pricing Engine
 * Calculates itemized quote, physical sheet division, volume discounts,
 * finishing options, and shop-configured minimum order amounts.
 */
export function calculateShopOrderQuote(shop = {}, files = []) {
  const pricing = shop.pricing || {};
  const settings = shop.settings || {};
  let totalOrderImpressions = 0;
  const quoteItems = [];

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const totalPages = Math.max(1, Number(file.pages) || 1);
    const fileSettings = { ...(file.settings || {}) };

    // Gracefully clamp copies to valid range for quote calculation
    if (fileSettings.copies !== undefined) {
      const rawC = Number(fileSettings.copies);
      if (Number.isFinite(rawC)) {
        const minC = Number.isInteger(Number(settings.min_copies)) ? Math.max(1, Number(settings.min_copies)) : 1;
        const maxC = Number.isInteger(Number(settings.max_copies)) ? Math.min(1000, Number(settings.max_copies)) : 100;
        fileSettings.copies = Math.min(maxC, Math.max(minC, Math.round(rawC)));
      }
    }

    // Validate and normalize settings
    const validation = normalizeAndValidatePrintSettings(shop, fileSettings, totalPages);
    if (!validation.valid) {
      throw new Error(`Document #${i + 1} (${file.originalName || 'Untitled'}): ${validation.error}`);
    }
    const norm = validation.normalized;

    // Physical Sheet Division Calculation:
    // When N pages are packed onto a single sheet face (N-up):
    // If duplex: sheet has 2 faces -> 2 * N pages per physical sheet.
    // If single: sheet has 1 face  -> 1 * N pages per physical sheet.
    const duplexMultiplier = norm.is_duplex ? 2 : 1;
    const pagesPerPhysicalSheet = norm.pages_per_sheet * duplexMultiplier;
    const billableSheets = Math.ceil(norm.selected_page_count / pagesPerPhysicalSheet);
    const impressions = billableSheets * norm.copies;
    totalOrderImpressions += impressions;

    // Determine Base Rate
    let baseRate = 0;
    const duplexSideKey = norm.is_duplex ? 'double' : 'single';
    const serviceType = norm.service_type || 'printer';

    // 1. Check shop-specific dynamic sides matrix
    if (pricing.sides?.[serviceType]?.[norm.color_mode]) {
      const modeRates = pricing.sides[serviceType][norm.color_mode];
      if (modeRates[norm.sides] !== undefined) {
        baseRate = Number(modeRates[norm.sides]);
      } else if (norm.is_duplex && modeRates.double_long !== undefined) {
        baseRate = Number(modeRates.double_long);
      } else if (!norm.is_duplex && modeRates.single !== undefined) {
        baseRate = Number(modeRates.single);
      }
    }

    // 2. Fallback to legacy structured tables if sides matrix did not resolve
    if (!baseRate && pricing.print && serviceType === 'printer') {
      const paperTable = pricing.print[norm.paper_size] || pricing.print['A4'];
      const colorTable = paperTable ? paperTable[norm.color_mode] : null;
      if (colorTable && colorTable[duplexSideKey] !== undefined) {
        baseRate = Number(colorTable[duplexSideKey]);
      }
    } else if (!baseRate && pricing.xerox && serviceType === 'xerox') {
      const xeroxTable = pricing.xerox[norm.paper_size] || pricing.xerox['A4'];
      const colorTable = xeroxTable ? (xeroxTable[norm.color_mode] || xeroxTable) : null;
      if (colorTable && typeof colorTable === 'object' && colorTable[duplexSideKey] !== undefined) {
        baseRate = Number(colorTable[duplexSideKey]);
      } else if (typeof colorTable === 'number') {
        baseRate = colorTable;
      }
    }

    // 3. Fallback to top-level shop rates (guarantees shop-specific isolation)
    if (!baseRate) {
      if (norm.color_mode === 'color') {
        baseRate = norm.is_duplex ? Number(pricing.color_double ?? 12.0) : Number(pricing.color_single ?? 6.0);
      } else {
        baseRate = norm.is_duplex ? Number(pricing.bw_double ?? 3.0) : Number(pricing.bw_single ?? 2.0);
      }
    }

    // Paper size surcharge
    const paperSurcharge = (pricing.paper_sizes && Number(pricing.paper_sizes[norm.paper_size])) || 0;

    // Paper type surcharge
    const paperTypeSurcharge = (pricing.paper_types && Number(pricing.paper_types[norm.paper_type])) || 0;

    // Pages per sheet (N-up) discount or rate adjustment
    const nupDiscount = (pricing.nup_discounts && Number(pricing.nup_discounts[norm.pages_per_sheet])) || 0;

    const baseUnitRate = baseRate + paperSurcharge + paperTypeSurcharge;
    const unitPrice = Number(Math.max(0, baseUnitRate * (1 - nupDiscount / 100)).toFixed(2));
    const printCost = Number((impressions * unitPrice).toFixed(2));

    // Custom Margins Fee
    let customMarginsCost = 0;
    if ((norm.margins?.mode === 'custom' || norm.margins === 'custom') && Number(pricing.custom_margins_fee) > 0) {
      customMarginsCost = Number((Number(pricing.custom_margins_fee) * norm.copies).toFixed(2));
    }

    // Custom Scaling Fee
    let customScalingCost = 0;
    if ((norm.scaling?.mode === 'custom' || norm.scaling === 'custom') && Number(pricing.custom_scaling_fee) > 0) {
      customScalingCost = Number((Number(pricing.custom_scaling_fee) * norm.copies).toFixed(2));
    }

    // Finishing costs
    let finishingCost = 0;
    const finishingItems = [];
    if (Array.isArray(norm.finishing)) {
      for (const fKey of norm.finishing) {
        const fItem = pricing.finishing && pricing.finishing[fKey];
        if (fItem && fItem.enabled) {
          const itemCost = Number((Number(fItem.price) * norm.copies).toFixed(2));
          finishingCost += itemCost;
          finishingItems.push({
            key: fKey,
            name: fItem.name || fKey,
            unit_price: Number(fItem.price),
            copies: norm.copies,
            total: itemCost
          });
        }
      }
    }

    const fileTotal = Number((printCost + finishingCost + customMarginsCost + customScalingCost).toFixed(2));

    quoteItems.push({
      fileIndex: i,
      storedName: file.storedName,
      originalName: file.originalName || `Document-${i + 1}`,
      serviceType,
      pageCount: totalPages,
      count: norm.selected_page_count,
      selectedPagesCount: norm.selected_page_count,
      selectedPages: norm.selected_pages,
      pagesPerSheet: norm.pages_per_sheet,
      sides: norm.sides,
      isDuplex: norm.is_duplex,
      orientation: norm.orientation,
      paperSize: norm.paper_size,
      paperType: norm.paper_type,
      colorMode: norm.color_mode,
      scaling: norm.scaling,
      margins: norm.margins,
      copies: norm.copies,
      pagesPerPhysicalSheet,
      billableUnits: billableSheets,
      billableSheets,
      impressions,
      unitPrice,
      printCost,
      customMarginsCost: customMarginsCost > 0 ? customMarginsCost : undefined,
      customScalingCost: customScalingCost > 0 ? customScalingCost : undefined,
      finishingItems,
      finishingCost,
      total: fileTotal,
      calculation: `${billableSheets} sheet${billableSheets !== 1 ? 's' : ''} × ${norm.copies} cop${norm.copies !== 1 ? 'ies' : 'y'} × ₹${unitPrice.toFixed(2)}`
    });
  }

  // Volume discounts check
  let discountPercent = 0;
  if (Array.isArray(pricing.volume_discounts)) {
    for (const slab of pricing.volume_discounts) {
      if (totalOrderImpressions >= Number(slab.min_pages) && totalOrderImpressions <= Number(slab.max_pages)) {
        discountPercent = Number(slab.discount_percent) || 0;
        break;
      }
    }
  }

  const grossTotal = Number(quoteItems.reduce((acc, item) => acc + item.total, 0).toFixed(2));
  const discountAmount = Number(((grossTotal * discountPercent) / 100).toFixed(2));

  // Service charge
  const serviceCharge = Number(pricing.services?.service_charge || 0);

  let calculatedTotal = Number((grossTotal - discountAmount + serviceCharge).toFixed(2));

  // Minimum Order Amount Check (0 disables minimum order)
  const minOrderAmount = Number(pricing.services?.min_order_amount ?? pricing.min_order_amount ?? settings.min_order_amount ?? 0);
  let minOrderAdjustment = 0;
  if (minOrderAmount > 0 && calculatedTotal < minOrderAmount) {
    minOrderAdjustment = Number((minOrderAmount - calculatedTotal).toFixed(2));
    calculatedTotal = minOrderAmount;
  }

  const totalPagesCount = quoteItems.reduce((acc, item) => acc + item.selectedPagesCount, 0);
  const totalCopiesCount = quoteItems.reduce((acc, item) => acc + item.copies, 0);
  const totalSheetsCount = quoteItems.reduce((acc, item) => acc + item.billableSheets, 0);

  return {
    items: quoteItems,
    grossTotal,
    discountPercent,
    discountAmount,
    serviceCharge: serviceCharge > 0 ? serviceCharge : 0,
    minOrderAmount: minOrderAmount > 1 ? minOrderAmount : undefined,
    minOrderAdjustment: minOrderAdjustment > 0 ? minOrderAdjustment : 0,
    total: calculatedTotal,
    totalPages: totalPagesCount,
    totalCopies: totalCopiesCount,
    totalSheets: totalSheetsCount,
    totalImpressions: totalOrderImpressions,
    pricing_version: shop.pricing_version || 1,
    pricing_snapshot: structuredClone(shop.pricing || {})
  };
}

/**
 * Backward compatibility functions for legacy endpoints and tests
 */
export function validatePrintOptions(shop, input = {}) {
  const pageCount = Number(input.page_count ?? 1);
  const copies = Number(input.copies ?? 1);
  const colorMode = input.color_mode || 'bw';
  const sides = input.sides || 'single';
  const paperSize = input.paper_size || 'A4';
  const finishing = Array.isArray(input.finishing) ? input.finishing : [];

  if (!Number.isInteger(pageCount) || pageCount < 1 || pageCount > 10_000) return { error: 'Page count must be between 1 and 10,000.' };
  if (!Number.isInteger(copies) || copies < 1 || copies > 99) return { error: 'Copies must be between 1 and 99.' };
  if (!['bw', 'color'].includes(colorMode)) return { error: 'Choose black-and-white or colour printing.' };
  if (!['single', 'double'].includes(sides)) return { error: 'Choose single-sided or double-sided printing.' };
  if (!Object.hasOwn(shop.pricing?.paper_sizes || {}, paperSize)) return { error: 'That paper size is not currently offered by this shop.' };
  if (!Array.isArray(input.finishing ?? []) || finishing.some(key => !shop.pricing?.finishing?.[key]?.enabled)) {
    return { error: 'One or more selected finishing options are unavailable.' };
  }

  const availablePrinters = shop.agent_status?.detected_printers || [];
  const printerName = input.printer_name ? String(input.printer_name) : '';
  if (printerName && !availablePrinters.some(printer => printer.name === printerName && printer.is_online)) {
    return { error: 'The selected printer is not currently online at this shop.' };
  }
  if (colorMode === 'color' && printerName) {
    const printer = availablePrinters.find(item => item.name === printerName);
    if (printer?.type === 'bw') return { error: 'The selected printer does not support colour.' };
  }

  return {
    value: {
      page_count: pageCount,
      copies,
      color_mode: colorMode,
      sides,
      paper_size: paperSize,
      finishing,
      printer_name: printerName || undefined
    }
  };
}

export function validatePricingConfiguration(pricing) {
  if (!pricing || typeof pricing !== 'object' || Array.isArray(pricing)) {
    return { error: 'Pricing must be a valid configuration object.' };
  }

  // Base legacy rate fields
  for (const key of ['bw_single', 'bw_double', 'color_single', 'color_double']) {
    if (pricing[key] !== undefined) {
      if (!Number.isFinite(Number(pricing[key])) || Number(pricing[key]) < 0 || Number(pricing[key]) > 100_000) {
        return { error: `${key} must be a non-negative price.` };
      }
    }
  }

  // Service pricing checks
  if (pricing.services !== undefined) {
    if (!pricing.services || typeof pricing.services !== 'object' || Array.isArray(pricing.services)) {
      return { error: 'Services pricing must be a valid configuration object.' };
    }
    for (const [key, val] of Object.entries(pricing.services)) {
      if (!Number.isFinite(Number(val)) || Number(val) < 0 || Number(val) > 100_000) {
        return { error: `Service price "${key}" must be a non-negative number.` };
      }
    }
  }

  // Sides pricing checks (matrix for xerox & printer)
  if (pricing.sides !== undefined) {
    if (!pricing.sides || typeof pricing.sides !== 'object' || Array.isArray(pricing.sides)) {
      return { error: 'Sides pricing must be a valid configuration object.' };
    }
    for (const service of ['xerox', 'printer']) {
      if (pricing.sides[service]) {
        for (const color of ['bw', 'color']) {
          if (pricing.sides[service][color]) {
            for (const side of ['single', 'double_long', 'double_short']) {
              const val = pricing.sides[service][color][side];
              if (val !== undefined && (!Number.isFinite(Number(val)) || Number(val) < 0 || Number(val) > 100_000)) {
                return { error: `${service} ${color} ${side} rate must be a non-negative number.` };
              }
            }
          }
        }
      }
    }
  }

  // Paper sizes check
  if (pricing.paper_sizes !== undefined) {
    if (!pricing.paper_sizes || typeof pricing.paper_sizes !== 'object' || Array.isArray(pricing.paper_sizes) || !Object.hasOwn(pricing.paper_sizes, 'A4')) {
      return { error: 'Add an A4 paper size and valid surcharges.' };
    }
    for (const [name, surcharge] of Object.entries(pricing.paper_sizes)) {
      if (!name.trim() || !Number.isFinite(Number(surcharge)) || Number(surcharge) < 0) {
        return { error: 'Paper size surcharges must be valid non-negative prices.' };
      }
    }
  }

  // N-up discounts / rules check
  if (pricing.nup_discounts !== undefined) {
    if (!pricing.nup_discounts || typeof pricing.nup_discounts !== 'object' || Array.isArray(pricing.nup_discounts)) {
      return { error: 'N-up discounts must be a valid configuration object.' };
    }
    for (const [nup, discount] of Object.entries(pricing.nup_discounts)) {
      if (!Number.isFinite(Number(discount)) || Number(discount) < 0 || Number(discount) > 100) {
        return { error: `N-up discount for ${nup}-up must be between 0% and 100%.` };
      }
    }
  }

  // Paper types check
  if (pricing.paper_types !== undefined) {
    if (!pricing.paper_types || typeof pricing.paper_types !== 'object' || Array.isArray(pricing.paper_types)) {
      return { error: 'Paper types must be a valid configuration object.' };
    }
    for (const [ptype, price] of Object.entries(pricing.paper_types)) {
      if (!Number.isFinite(Number(price)) || Number(price) < 0) {
        return { error: `Paper type price for ${ptype} must be a non-negative number.` };
      }
    }
  }

  // Custom margins & scaling fees
  if (pricing.custom_margins_fee !== undefined && (!Number.isFinite(Number(pricing.custom_margins_fee)) || Number(pricing.custom_margins_fee) < 0)) {
    return { error: 'Custom margins fee must be a non-negative number.' };
  }
  if (pricing.custom_scaling_fee !== undefined && (!Number.isFinite(Number(pricing.custom_scaling_fee)) || Number(pricing.custom_scaling_fee) < 0)) {
    return { error: 'Custom scaling fee must be a non-negative number.' };
  }

  // Minimum order amount
  if (pricing.min_order_amount !== undefined && (!Number.isFinite(Number(pricing.min_order_amount)) || Number(pricing.min_order_amount) < 0)) {
    return { error: 'Minimum order amount must be a non-negative number.' };
  }

  // Volume discounts check
  if (pricing.volume_discounts !== undefined) {
    if (!Array.isArray(pricing.volume_discounts)) return { error: 'Volume discounts must be a list.' };
    const slabs = [...pricing.volume_discounts].sort((a, b) => Number(a.min_pages) - Number(b.min_pages));
    for (let index = 0; index < slabs.length; index += 1) {
      const slab = slabs[index];
      if (!Number.isInteger(Number(slab.min_pages)) || !Number.isInteger(Number(slab.max_pages)) || Number(slab.min_pages) < 1 || Number(slab.max_pages) < Number(slab.min_pages) || !Number.isFinite(Number(slab.discount_percent)) || Number(slab.discount_percent) < 0 || Number(slab.discount_percent) > 100) {
        return { error: 'Each volume discount needs a valid page range and a discount from 0 to 100%.' };
      }
      if (index > 0 && Number(slab.min_pages) <= Number(slabs[index - 1].max_pages)) {
        return { error: 'Volume discount page ranges cannot overlap.' };
      }
    }
  }

  // Finishing options check
  if (pricing.finishing !== undefined) {
    if (!pricing.finishing || typeof pricing.finishing !== 'object' || Array.isArray(pricing.finishing)) {
      return { error: 'Finishing options must be configured as a list.' };
    }
    for (const [name, item] of Object.entries(pricing.finishing)) {
      if (!name.trim() || !item || !Number.isFinite(Number(item.price)) || Number(item.price) < 0 || typeof item.enabled !== 'boolean') {
        return { error: 'Each finishing option needs a valid price and enabled state.' };
      }
    }
  }

  const normalized = normalizeShopPricing(pricing);
  return { value: normalized };
}
