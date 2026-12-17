import { getRecommendedDuplexSide } from '../../client/src/utils/printLayoutGeometry.js';

export const SUPPORTED_PAPER_SIZES = ['A4', 'A3', 'A5', 'Letter', 'Legal', 'Tabloid', 'Ledger'];
export const SUPPORTED_NUP = [1, 2, 4, 6, 8, 9, 16];
export const PRINT_SETTING_TOKEN_HELP = 'SumatraPDF & Win32 DEVMODE printer mapping; N-up, custom ranges, margins, and custom scale are prepared into the PDF before printing.';

const allowedSides = new Set(['single', 'simplex', 'double', 'double_long', 'double_short']);
const rangePattern = /^\s*\d+(?:\s*-\s*\d+)?(?:\s*,\s*\d+(?:\s*-\s*\d+)?)*\s*$/;

function settingsFor(printerCapabilities, key) {
  return printerCapabilities?.capabilities?.[key] || {};
}

function requireSupported(value, supported, label, matchedRecord = null) {
  const state = supported.state || 'unknown';
  if (state === 'unsupported') throw new Error(`${label} is not supported by the selected printer.`);
  if (state === 'detected' && Array.isArray(supported.values)) {
    const supportedList = supported.values.map(v => String(v).toLowerCase());
    const valLower = String(value).toLowerCase();
    const rawLower = matchedRecord ? String(matchedRecord.raw_name).toLowerCase() : '';
    if (!supportedList.includes(valLower) && (!rawLower || !supportedList.includes(rawLower))) {
      throw new Error(`${label} "${value}" is not supported by the selected printer.`);
    }
  }
  return state === 'unknown';
}

/** Map the documented SumatraPDF print-settings grammar. PDF layout settings are preprocessed. */
export function mapPrintSettingsToCli(printConfig = {}, printerCapabilities = {}, options = {}) {
  const warnings = [];
  const settingsTokens = [];
  const cliArgs = [];
  const printerName = String(printConfig.printer_name || '').trim();
  if (!printerName) throw new Error('An explicitly selected printer is required; the agent will not use a random/default printer.');
  if (printerCapabilities.name && printerCapabilities.name !== printerName) {
    throw new Error(`Selected printer "${printerName}" does not match validated queue "${printerCapabilities.name}".`);
  }
  if (printerCapabilities.has_blocking_alert) {
    const alertMsg = (printerCapabilities.alerts || []).join(', ') || 'Active hardware error';
    throw new Error(`Selected printer "${printerName}" is blocked by alert: ${alertMsg}.`);
  }
  if (printerCapabilities.is_online === false || printerCapabilities.status?.state === 'offline') {
    throw new Error(`Selected printer "${printerName}" is offline.`);
  }
  cliArgs.push('-print-to', printerName, '-silent');

  const copies = Number(printConfig.copies ?? 1);
  if (!Number.isInteger(copies) || copies < 1 || copies > 999) throw new Error('Copies must be an integer from 1 to 999.');
  if (copies > 1) settingsTokens.push(`${copies}x`);

  const paperType = String(printConfig.paper_type ?? printConfig.paperType ?? 'plain').trim().toLowerCase();
  if (!['plain', 'plain paper', 'default', 'auto'].includes(paperType)) {
    throw new Error(`Paper type "${paperType}" cannot be selected per job by the Sumatra print engine. Choose Plain Paper or configure the printer's default media type.`);
  }
  if (printConfig.paper_type !== undefined || printConfig.paperType !== undefined) {
    warnings.push('Plain paper uses the Windows driver default; this agent cannot override the media type per job.');
  }

  const quality = String(printConfig.quality ?? 'normal').trim().toLowerCase();
  if (quality !== 'normal') {
    throw new Error(`Print quality "${quality}" cannot be selected per job by the Sumatra print engine. Choose Normal or configure the printer driver default.`);
  }
  if (printConfig.quality !== undefined) {
    warnings.push('Normal quality uses the Windows driver default; this agent cannot override print quality per job.');
  }

  const colorMode = String(printConfig.color_mode || 'bw').toLowerCase();
  if (!['bw', 'black_and_white', 'monochrome', 'color', 'colour'].includes(colorMode)) {
    throw new Error(`Unsupported colour mode "${colorMode}".`);
  }
  const colorCaps = settingsFor(printerCapabilities, 'color');
  const isColor = ['color', 'colour'].includes(colorMode);
  if (colorCaps.state === 'unsupported' && isColor) throw new Error(`Selected printer "${printerName}" does not support colour.`);
  if (colorCaps.state === 'unknown') warnings.push('Printer colour capability is unknown; the requested mode is being sent to the driver.');
  settingsTokens.push(isColor ? 'color' : 'monochrome');

  const orientation = String(printConfig.orientation || 'portrait').toLowerCase();
  if (!['portrait', 'landscape'].includes(orientation)) throw new Error(`Unsupported orientation "${orientation}".`);
  const pagesPerSheet = Number(printConfig.pages_per_sheet ?? printConfig.pagesPerSheet ?? 1);
  if (!SUPPORTED_NUP.includes(pagesPerSheet)) throw new Error(`Pages per sheet must be one of ${SUPPORTED_NUP.join(', ')}.`);

  const sides = String(printConfig.sides || 'single').toLowerCase();
  if (!allowedSides.has(sides)) throw new Error(`Unsupported print sides "${sides}".`);
  const isDuplex = ['double', 'double_long', 'double_short'].includes(sides);
  const resolvedDuplexSide = sides === 'double'
    ? getRecommendedDuplexSide(orientation, pagesPerSheet)
    : sides;
  const duplexMode = resolvedDuplexSide === 'double_short' ? 'short' : 'long';
  const duplexCaps = settingsFor(printerCapabilities, 'duplex');
  if (isDuplex && duplexCaps.state === 'unsupported') throw new Error(`Selected printer "${printerName}" does not support duplex printing.`);
  if (isDuplex && duplexCaps.state === 'unknown') warnings.push('Printer duplex capability is unknown; the requested mode is being sent to the driver.');
  settingsTokens.push(isDuplex ? (duplexMode === 'short' ? 'duplexshort' : 'duplexlong') : 'simplex');

  const paperSize = String(printConfig.paper_size || printConfig.paperSize || 'A4').trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9 _x.-]{0,63}$/.test(paperSize)) throw new Error('Paper size contains unsupported characters.');
  const paperCaps = settingsFor(printerCapabilities, 'paper_sizes');
  const unknownPaper = requireSupported(paperSize, paperCaps, 'Paper size');
  if (unknownPaper) warnings.push(`Paper size support for "${paperSize}" is unknown; the requested size is being sent to the driver.`);
  settingsTokens.push(`paper=${paperSize}`);

  // Always pass orientation so Windows printer DEVMODE (dmOrientation) matches the sheet orientation
  // (preventing landscape 9-up/1-up PDFs from shrinking onto a portrait driver feed).
  settingsTokens.push(orientation);

  const AUTO_TRAY_VALUES = new Set(['', 'auto', 'automatic', 'auto select', 'automatically select', 'default', 'any', 'printer_auto']);
  const tray = String(printConfig.paper_tray ?? printConfig.paperTray ?? 'auto').trim();
  const isAutoTray = AUTO_TRAY_VALUES.has(tray.toLowerCase());
  if (!isAutoTray) {
    const trays = settingsFor(printerCapabilities, 'trays');
    const records = Array.isArray(printerCapabilities.tray_records) ? printerCapabilities.tray_records : [];
    const matchedRecord = records.find(r =>
      r.id.toLowerCase() === tray.toLowerCase() ||
      r.name.toLowerCase() === tray.toLowerCase() ||
      r.raw_name.toLowerCase() === tray.toLowerCase() ||
      r.type.toLowerCase() === tray.toLowerCase() ||
      r.name.toLowerCase().includes(tray.toLowerCase()) ||
      r.raw_name.toLowerCase().includes(tray.toLowerCase())
    );
    const effectiveBinName = matchedRecord ? matchedRecord.raw_name : tray;
    const unknownTray = requireSupported(effectiveBinName, trays, 'Input tray', matchedRecord);
    if (unknownTray) throw new Error(`Input tray "${tray}" was requested, but this printer's tray capabilities are unknown.`);
    if (effectiveBinName.includes(',')) throw new Error('Input tray names containing commas cannot be represented safely in Sumatra settings.');
    settingsTokens.push(`bin=${effectiveBinName}`);
  }

  const pageRange = String(printConfig.page_range || printConfig.page_range_input || '').trim();
  if (pageRange && !options.pageRangeApplied) {
    if (!rangePattern.test(pageRange)) throw new Error('Page range must contain numeric pages and ranges, such as 1-3,5.');
    settingsTokens.push(pageRange.replace(/\s+/g, ''));
  }

  const scalingValue = printConfig.scaling?.mode || printConfig.scaling || 'fit';
  const scaling = String(scalingValue).toLowerCase();
  if (!['fit', 'actual', 'fill', 'custom'].includes(scaling)) throw new Error(`Unsupported scaling mode "${scaling}".`);
  if (!options.layoutApplied) {
    if (scaling === 'custom' || scaling === 'fill') {
      throw new Error(`Scaling mode "${scaling}" must be applied to the PDF before invoking Sumatra.`);
    }
    settingsTokens.push(scaling === 'actual' ? 'noscale' : 'fit');
  } else {
    // Use fit for fit/fill so Sumatra respects hardware printable margins on the oriented sheet,
    // and noscale for actual/custom so exact user percentages are preserved.
    settingsTokens.push(scaling === 'fit' ? 'fit' : 'noscale');
  }

  if (pagesPerSheet > 1 && !options.layoutApplied) throw new Error('N-up layout must be imposed into the PDF before invoking Sumatra.');

  if (settingsTokens.length) cliArgs.push('-print-settings', settingsTokens.join(','));

  const scalingArg = (scaling === 'actual') ? 'actual' : (scaling === 'fill' ? 'fill' : (scaling === 'custom' ? 'custom' : 'fit'));
  const nativeArgs = [
    '--print',
    '--printer', printerName,
    '--copies', String(copies),
    '--color', isColor ? 'color' : 'bw',
    '--sides', isDuplex ? (duplexMode === 'short' ? 'double_short' : 'double_long') : 'single',
    '--paper', paperSize,
    '--orientation', orientation,
    '--scale', options.layoutApplied && scalingArg === 'custom' ? 'actual' : scalingArg,
    '--collate', printConfig.collate === false ? 'false' : 'true'
  ];
  if (!isAutoTray) {
    nativeArgs.push('--tray', tray);
  }
  if (scaling === 'custom' && !options.layoutApplied) {
    nativeArgs.push('--scale-percent', String(printConfig.scaling?.percent ?? printConfig.scale_percent ?? printConfig.scalePercent ?? 100));
  }

  return {
    cliArgs,
    nativeArgs,
    settingsTokens,
    warnings,
    summary: { printer: printerName, copies, color: isColor ? 'color' : 'bw', sides: isDuplex ? resolvedDuplexSide : 'single', paperSize, orientation, scaling, pagesPerSheet, tray }
  };
}
