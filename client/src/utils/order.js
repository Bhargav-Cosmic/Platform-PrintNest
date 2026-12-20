// Authoritative rates mirror PrintOnlineQR / server pricing
export const DEFAULT_PRICING = {
  sides: {
    printer: {
      bw: { single: 3, double_long: 3, double_short: 3 },
      color: { single: 10, double_long: 10, double_short: 10 }
    },
    xerox: {
      bw: { single: 2, double_long: 2, double_short: 2 },
      color: { single: 10, double_long: 10, double_short: 10 }
    }
  },
  print: {
    A4: { bw: { single: 3, double: 3 }, color: { single: 10, double: 10 } },
    A3: { bw: { single: 3, double: 3 }, color: { single: 10, double: 10 } },
    A5: { bw: { single: 3, double: 3 }, color: { single: 10, double: 10 } },
    Legal: { bw: { single: 3, double: 3 }, color: { single: 10, double: 10 } },
    Letter: { bw: { single: 3, double: 3 }, color: { single: 10, double: 10 } },
  },
  xerox: {
    A4: { bw: 2, color: 2 },
    A3: { bw: 2, color: 2 },
    A5: { bw: 2, color: 2 },
    Legal: { bw: 2, color: 2 },
    Letter: { bw: 2, color: 2 },
  },
  paper_sizes: {
    A4: 0,
    A3: 0,
    A5: 0,
    Legal: 0,
    Letter: 0
  }
};

export const SUPPORTED_PAPER_SIZES = ['A4', 'A3', 'A5', 'Legal', 'Letter'];
export const PAGES_PER_SHEET = [1, 2, 4, 6, 8, 9, 16];

export const SIDES_OPTIONS = [
  { id: 'single', label: 'Single Sided', desc: 'Printed on front only', short: 'Single' },
  { id: 'double_long', label: 'Double Sided (Long Edge)', desc: 'Standard flip (books, reports)', short: 'Duplex (Long)' },
  { id: 'double_short', label: 'Double Sided (Short Edge)', desc: 'Flip along short edge (pads, calendars)', short: 'Duplex (Short)' },
];

export const SCALING_OPTIONS = [
  { id: 'fit', label: 'Fit to Paper', desc: 'Shrinks or enlarges to fit page margins' },
  { id: 'actual', label: 'Actual Size (100%)', desc: 'Keep document original dimensions' },
  { id: 'fill', label: 'Fill Entire Page', desc: 'Crop slightly to fill sheet without borders' },
  { id: 'custom', label: 'Custom Scale', desc: 'Custom percentage (50% – 200%)' },
];

export const MARGINS_OPTIONS = [
  { id: 'default', label: 'Default Margins', desc: 'Standard printer safe margins' },
  { id: 'minimum', label: 'Minimum Margins', desc: 'Expand content edge-to-edge' },
  { id: 'custom', label: 'Custom Margins', desc: 'Configure top/bottom/left/right in mm' },
];

export function createDefaultSettings() {
  return {
    copies: 1,
    color: 'bw',
    sides: 'single',
    paperSize: 'A4',
    orientation: 'portrait',
    printType: 'xerox',
    pageRange: 'all',
    pageRangeInput: '',
    pagesPerSheet: 1,
    microXerox: 'normal',
    scaling: 'fit',
    scalePercent: 100,
    margins: 'default',
    paperTray: 'default'
  };
}

export function getFileName(file) {
  return file.originalName || file.name || 'Untitled document';
}

export function getSelectedPages(pageCount, settings) {
  const safePageCount = Number.isInteger(pageCount) && pageCount > 0 ? pageCount : 0;

  if (settings?.pageRange === 'all' || !settings?.pageRange) {
    return {
      count: safePageCount,
      pages: new Set(Array.from({ length: safePageCount }, (_, index) => index + 1)),
      errors: []
    };
  }

  if (settings?.pageRange === 'current') {
    return {
      count: Math.min(1, safePageCount),
      pages: new Set(safePageCount >= 1 ? [1] : []),
      errors: []
    };
  }

  const input = settings?.pageRangeInput?.trim() || '';
  if (!input) {
    return {
      count: 0,
      pages: new Set(),
      errors: ['Enter the page numbers you want to print (e.g. 1-5, 8).']
    };
  }

  // Check valid characters
  if (!/^[\d\s,-]+$/.test(input)) {
    return {
      count: 0,
      pages: new Set(),
      errors: ['Invalid characters. Only numbers, commas, and hyphens are allowed.']
    };
  }

  const pages = new Set();
  const errors = [];

  input.split(',').forEach((rawPart) => {
    const part = rawPart.trim();
    if (!part) return;

    if (/^\d+$/.test(part)) {
      const page = Number(part);
      if (page < 1) {
        errors.push(`Page number ${page} must be 1 or greater.`);
      } else if (page > safePageCount) {
        errors.push(`Page ${page} is outside the document. This file has ${safePageCount} pages.`);
      } else {
        pages.add(page);
      }
      return;
    }

    const range = part.match(/^(\d+)\s*-\s*(\d+)$/);
    if (!range) {
      errors.push(`“${part}” is not a valid page or range.`);
      return;
    }

    const start = Number(range[1]);
    const end = Number(range[2]);
    if (start < 1) {
      errors.push(`Range “${part}” start must be 1 or greater.`);
      return;
    }
    if (start > end) {
      errors.push(`“${part}” must start with the smaller page number.`);
      return;
    }
    if (end > safePageCount) {
      errors.push(`“${part}” exceeds document length (${safePageCount} pages).`);
      return;
    }
    for (let page = start; page <= end; page += 1) pages.add(page);
  });

  return { count: pages.size, pages, errors };
}

export function getPricePerUnit(settings, shopPricing = null) {
  const safeSettings = { ...createDefaultSettings(), ...settings };
  const pricing = shopPricing || DEFAULT_PRICING;
  const isDuplex = safeSettings.sides === 'double' || safeSettings.sides === 'double_long' || safeSettings.sides === 'double_short';
  const duplexKey = isDuplex ? 'double' : 'single';
  const sidesKey = safeSettings.sides === 'double'
    ? (String(safeSettings.orientation || 'portrait').toLowerCase() === 'landscape' ? 'double_short' : 'double_long')
    : (safeSettings.sides || 'single');
  const paperSize = safeSettings.paperSize || 'A4';
  const colorMode = safeSettings.color === 'color' ? 'color' : 'bw';
  const serviceType = safeSettings.printType === 'xerox' ? 'xerox' : 'printer';
  const paperType = safeSettings.paperType || 'plain';

  let baseRate = 0;

  // 1. Dynamic shop sides matrix
  if (pricing.sides?.[serviceType]?.[colorMode]) {
    const modeRates = pricing.sides[serviceType][colorMode];
    if (modeRates[sidesKey] !== undefined) {
      baseRate = Number(modeRates[sidesKey]);
    } else if (isDuplex && modeRates.double_long !== undefined) {
      baseRate = Number(modeRates.double_long);
    } else if (!isDuplex && modeRates.single !== undefined) {
      baseRate = Number(modeRates.single);
    }
  }

  // 2. Structured tables fallback
  if (!baseRate && serviceType === 'xerox') {
    if (safeSettings.microXerox && safeSettings.microXerox !== 'normal') {
      baseRate = pricing.microXerox?.[safeSettings.microXerox] ?? 2;
    } else {
      const xeroxRate = pricing.xerox?.[paperSize]?.[colorMode] ?? pricing.xerox?.[paperSize]?.bw ?? pricing.xerox?.[paperSize] ?? 2;
      baseRate = typeof xeroxRate === 'number' ? xeroxRate : 2;
    }
  } else if (!baseRate && serviceType === 'printer') {
    const paperTable = pricing.print?.[paperSize] || pricing.print?.A4;
    const colorTable = paperTable?.[colorMode] || paperTable?.bw;
    if (colorTable && colorTable[duplexKey] !== undefined) {
      baseRate = Number(colorTable[duplexKey]);
    }
  }

  // 3. Fallback to top-level rates
  if (!baseRate) {
    if (colorMode === 'color') {
      baseRate = isDuplex ? Number(pricing.color_double ?? 12.0) : Number(pricing.color_single ?? 6.0);
    } else {
      baseRate = isDuplex ? Number(pricing.bw_double ?? 3.0) : Number(pricing.bw_single ?? 2.0);
    }
  }

  // Paper size surcharge
  const paperSurcharge = Number(pricing.paper_sizes?.[paperSize] || 0);

  // Paper type surcharge
  const paperTypeSurcharge = Number(pricing.paper_types?.[paperType] || 0);

  // N-up discount
  const nupVal = safeSettings.pagesPerSheet || 1;
  const nupDiscount = Number(pricing.nup_discounts?.[nupVal] || 0);

  const unitRateBeforeDiscount = baseRate + paperSurcharge + paperTypeSurcharge;
  return Number(Math.max(0, unitRateBeforeDiscount * (1 - nupDiscount / 100)).toFixed(2));
}

export function calculateFilePrice(file, settings, shopPricing = null) {
  const safeSettings = { ...createDefaultSettings(), ...(settings || file?.settings) };
  const pricing = shopPricing || DEFAULT_PRICING;
  const selected = getSelectedPages(file?.pages, safeSettings);
  const copies = Math.max(1, Number(safeSettings.copies) || 1);
  const normalizedSettings = {
    ...safeSettings,
    color: safeSettings.printType === 'xerox' ? 'bw' : (safeSettings.color === 'color' ? 'color' : 'bw'),
  };

  const isDuplex = normalizedSettings.sides === 'double' || normalizedSettings.sides === 'double_long' || normalizedSettings.sides === 'double_short';
  const microMode = normalizedSettings.printType === 'xerox' ? normalizedSettings.microXerox : 'normal';

  let perSheet = 1;
  if (microMode !== 'normal') {
    perSheet = { twoPerSheet: 2, fourPerSheet: 4, sixPerSheet: 6 }[microMode] || 1;
  } else if (normalizedSettings.pagesPerSheet !== undefined) {
    const n = Number(normalizedSettings.pagesPerSheet);
    if (PAGES_PER_SHEET.includes(n)) perSheet = n;
  }

  const pagesPerPhysicalSheet = isDuplex ? perSheet * 2 : perSheet;
  const billableSheets = Math.ceil(selected.count / pagesPerPhysicalSheet);
  const billableUnits = billableSheets;
  const pricePerUnit = getPricePerUnit(normalizedSettings, pricing);
  const printCost = billableUnits * copies * pricePerUnit;

  // Add custom margins & scaling fees
  let customMarginsCost = 0;
  if (normalizedSettings.margins === 'custom' && Number(pricing.custom_margins_fee) > 0) {
    customMarginsCost = Number(pricing.custom_margins_fee) * copies;
  }
  let customScalingCost = 0;
  if (normalizedSettings.scaling === 'custom' && Number(pricing.custom_scaling_fee) > 0) {
    customScalingCost = Number(pricing.custom_scaling_fee) * copies;
  }

  // Finishing costs
  let finishingCost = 0;
  if (Array.isArray(normalizedSettings.finishing) && pricing.finishing) {
    for (const fKey of normalizedSettings.finishing) {
      const fItem = pricing.finishing[fKey];
      if (fItem && fItem.enabled) {
        finishingCost += Number(fItem.price || 0) * copies;
      }
    }
  }

  const total = printCost + customMarginsCost + customScalingCost + finishingCost;

  return {
    ...selected,
    copies,
    billableUnits,
    billableSheets,
    perSheet,
    pagesPerPhysicalSheet,
    isDuplex,
    pricePerUnit,
    printCost: Math.round(printCost * 100) / 100,
    finishingCost: Math.round(finishingCost * 100) / 100,
    customMarginsCost: Math.round(customMarginsCost * 100) / 100,
    customScalingCost: Math.round(customScalingCost * 100) / 100,
    total: Number.isFinite(total) ? Math.round(total * 100) / 100 : 0,
    calculation: `${billableSheets} sheet${billableSheets !== 1 ? 's' : ''} × ${copies} cop${copies !== 1 ? 'ies' : 'y'} × ₹${pricePerUnit.toFixed(2)}`,
  };
}

export function calculateOrderQuoteDetails(filePricesOrFiles, shopPricing = null) {
  const pricing = shopPricing || DEFAULT_PRICING;
  const fileItems = Array.isArray(filePricesOrFiles) ? filePricesOrFiles : [];
  let grossTotal = 0;
  let totalImpressions = 0;

  for (const item of fileItems) {
    if (item.total !== undefined && item.billableSheets !== undefined) {
      grossTotal += item.total;
      totalImpressions += (item.billableSheets * (item.copies || 1));
    } else {
      const calc = calculateFilePrice(item, item.settings, pricing);
      grossTotal += calc.total;
      totalImpressions += (calc.billableSheets * (calc.copies || 1));
    }
  }

  grossTotal = Math.round(grossTotal * 100) / 100;

  // Volume discounts
  let discountPercent = 0;
  if (Array.isArray(pricing.volume_discounts)) {
    for (const slab of pricing.volume_discounts) {
      if (totalImpressions >= Number(slab.min_pages) && totalImpressions <= Number(slab.max_pages)) {
        discountPercent = Number(slab.discount_percent) || 0;
        break;
      }
    }
  }

  const discountAmount = Math.round(((grossTotal * discountPercent) / 100) * 100) / 100;
  const serviceCharge = Number(pricing.services?.service_charge || 0);
  const minOrderAmount = Number(pricing.services?.min_order_amount ?? pricing.min_order_amount ?? 0);

  let calculatedTotal = Math.max(0, grossTotal - discountAmount + serviceCharge);
  let minOrderAdjustment = 0;
  if (minOrderAmount > 0 && calculatedTotal < minOrderAmount) {
    minOrderAdjustment = Math.round((minOrderAmount - calculatedTotal) * 100) / 100;
    calculatedTotal = minOrderAmount;
  }

  return {
    grossTotal,
    discountPercent,
    discountAmount,
    serviceCharge,
    minOrderAmount: minOrderAmount > 0 ? minOrderAmount : 0,
    minOrderAdjustment,
    total: Math.round(calculatedTotal * 100) / 100,
  };
}

export function calculateOrderTotal(filePricesOrFiles, shopPricing = null) {
  return calculateOrderQuoteDetails(filePricesOrFiles, shopPricing).total;
}

export function formatCurrency(value) {
  return `₹${(Number.isFinite(Number(value)) ? Number(value) : 0).toFixed(2)}`;
}

export function formatFileSize(bytes) {
  const value = Number(bytes) || 0;
  if (value < 1024 * 1024) return `${Math.max(1, Math.round(value / 1024))} KB`;
  return `${(value / 1024 / 1024).toFixed(2)} MB`;
}
