import { findCompatiblePrinter } from './printerDiscovery.js';

export function selectPrinterForJob(job, printers, selectedPrinterNames, busyPrinterNames = new Set()) {
  const config = job?.print_config || {};
  const isTestJob = Boolean(job?.is_test);
  const requestedName = String(config.printer_name || '').trim();

  // 1. Direct Targeting for Test Print Jobs (never fallback to another printer)
  if (isTestJob && requestedName) {
    const target = printers.find(p => p.name === requestedName);
    if (!target) return { printer: null, waiting: false, reason: `Target test printer "${requestedName}" not found in detected printers.` };
    if (target.is_online === false || ['offline', 'error'].includes(target.status?.state)) {
      return { printer: null, waiting: true, reason: `Target test printer "${requestedName}" is currently offline.` };
    }
    if (target.has_blocking_alert) {
      const alertList = (target.alerts || []).join(', ') || 'Paper Jam / Cover Open';
      return { printer: null, waiting: true, reason: `Target test printer "${requestedName}" has active blocking alert: ${alertList}.` };
    }
    if (target.is_busy || busyPrinterNames.has(target.name)) {
      return { printer: null, waiting: true, reason: `Target test printer "${requestedName}" is currently busy processing another job.` };
    }
    return { printer: target, waiting: false, reason: null };
  }

  // 2. Regular Customer Orders: Check selected printers
  const selected = new Set(Array.isArray(selectedPrinterNames) ? selectedPrinterNames : []);
  if (!selected.size) return { printer: null, waiting: true, reason: 'No printers are selected for this shop.' };

  const wantsXerox = config.print_type === 'xerox' || config.service_type === 'xerox';
  const selectedQueues = printers.filter(printer => selected.has(printer.name)
    && (!requestedName || printer.name === requestedName)
    && (requestedName ? true : (wantsXerox ? printer.device_type === 'xerox' : printer.device_type !== 'xerox')));

  if (!selectedQueues.length) {
    return { printer: null, waiting: true, reason: `No selected ${wantsXerox ? 'Xerox machine' : 'printer'} configured for this shop.` };
  }

  const onlineQueues = selectedQueues.filter(printer => printer.is_online !== false
    && !['offline', 'error'].includes(printer.status?.state)
    && !printer.has_blocking_alert);

  if (!onlineQueues.length) {
    const blockedQueue = selectedQueues.find(p => p.has_blocking_alert);
    if (blockedQueue) {
      return { printer: null, waiting: true, reason: `Selected device "${blockedQueue.name}" is blocked by alert (${(blockedQueue.alerts || []).join(', ')}).` };
    }
    return { printer: null, waiting: true, reason: `No selected ${wantsXerox ? 'Xerox machine' : 'printer'} is currently online.` };
  }

  const filesList = Array.isArray(job?.files) && job.files.length > 0 ? job.files : [];
  const mergedConfigs = filesList.length
    ? filesList.map(file => mergeFilePrintSettings(config, file?.settings || {}))
    : [config];

  const wantsColor = mergedConfigs.some(c => ['color', 'colour'].includes(String(c.color_mode || '').toLowerCase()));
  const duplexConfig = mergedConfigs.find(c => ['double', 'double_long', 'double_short'].includes(String(c.sides || '').toLowerCase()));
  const requirements = {
    colorMode: wantsColor ? 'color' : (config.color_mode || 'bw'),
    sides: duplexConfig?.sides || config.sides || 'single',
    paperSize: config.paper_size || 'A4',
    tray: config.paper_tray || config.paperTray || ''
  };

  const compatible = onlineQueues.filter(printer =>
    mergedConfigs.every(cfg => findCompatiblePrinter([printer], {
      colorMode: cfg.color_mode || 'bw',
      sides: cfg.sides || 'single',
      paperSize: cfg.paper_size || 'A4',
      tray: cfg.paper_tray || cfg.paperTray || ''
    }) !== null)
  );
  if (!compatible.length) {
    const details = [];
    if (requirements.colorMode === 'color') details.push('colour');
    if (['double', 'double_long', 'double_short'].includes(requirements.sides)) details.push('duplex');
    if (requirements.paperSize && requirements.paperSize !== 'A4') details.push(requirements.paperSize);
    if (requirements.tray && requirements.tray !== 'default') details.push(`tray ${requirements.tray}`);
    return { printer: null, waiting: false, reason: `No selected online device supports requested settings (${details.join(', ') || 'compatibility conflict'}).` };
  }

  const available = compatible.filter(printer => !printer.is_busy && !busyPrinterNames.has(printer.name));
  if (!available.length) return { printer: null, waiting: true, reason: 'All compatible selected printers are busy.' };
  available.sort((a, b) => (Number(a.queue_count) || 0) - (Number(b.queue_count) || 0)
    || Number(Boolean(b.is_default)) - Number(Boolean(a.is_default))
    || a.name.localeCompare(b.name));
  return { printer: available[0], waiting: false, reason: null };
}

/**
 * Resolve compatible target device(s) per file so mixed multi-file orders
 * (e.g., File 1 = Xerox and File 2 = General Printer) route each file strictly
 * to its matching machine instead of sending all files to File 1's device.
 */
export function resolveFileTargetPlan(job, printers, selectedPrinterNames, busyPrinterNames = new Set()) {
  const config = job?.print_config || {};
  const isTestJob = Boolean(job?.is_test);
  const filesList = Array.isArray(job?.files) && job.files.length > 0 ? job.files : [];

  if (isTestJob || filesList.length === 0) {
    const choice = selectPrinterForJob(job, printers, selectedPrinterNames, busyPrinterNames);
    const wantsXerox = String(config.print_type || config.service_type || '').toLowerCase() === 'xerox';
    if (!choice.printer) {
      return {
        ready: false,
        waiting: choice.waiting,
        reason: choice.reason,
        requestedDevice: wantsXerox ? 'Xerox machine' : 'printer',
        printers: [],
        primaryPrinter: null,
        assignments: []
      };
    }
    return {
      ready: true,
      waiting: false,
      reason: null,
      requestedDevice: wantsXerox ? 'Xerox machine' : 'printer',
      printers: [choice.printer],
      primaryPrinter: choice.printer,
      assignments: filesList.map((file, index) => ({
        file,
        index,
        printer: choice.printer,
        printConfig: mergeFilePrintSettings(config, file?.settings || {})
      }))
    };
  }

  const perFile = filesList.map((file, index) => {
    const printConfig = mergeFilePrintSettings(config, file?.settings || {});
    const role = String(printConfig.print_type || 'printer').toLowerCase() === 'xerox' ? 'xerox' : 'printer';
    return { file, index, printConfig, role };
  });

  const xeroxItems = perFile.filter(item => item.role === 'xerox');
  const printerItems = perFile.filter(item => item.role !== 'xerox');

  // Uniform single-role job (all printer OR all xerox): keep exact existing behavior
  if (xeroxItems.length === 0 || printerItems.length === 0) {
    const role = xeroxItems.length > 0 ? 'xerox' : 'printer';
    const subJob = {
      ...job,
      files: perFile.map(item => item.file),
      print_config: {
        ...config,
        ...perFile[0].printConfig,
        print_type: role,
        ...(role === 'xerox' ? { color_mode: 'bw' } : {})
      }
    };
    const choice = selectPrinterForJob(subJob, printers, selectedPrinterNames, busyPrinterNames);
    if (!choice.printer) {
      return {
        ready: false,
        waiting: choice.waiting,
        reason: choice.reason,
        requestedDevice: role === 'xerox' ? 'Xerox machine' : 'printer',
        printers: [],
        primaryPrinter: null,
        assignments: []
      };
    }
    return {
      ready: true,
      waiting: false,
      reason: null,
      requestedDevice: role === 'xerox' ? 'Xerox machine' : 'printer',
      printers: [choice.printer],
      primaryPrinter: choice.printer,
      assignments: perFile.map(item => ({
        file: item.file,
        index: item.index,
        printer: choice.printer,
        printConfig: item.printConfig
      }))
    };
  }

  // Mixed multi-file job: resolve one compatible Xerox machine and one compatible Printer independently
  const requestedName = String(config.printer_name || '').trim();
  const buildRoleJob = (role, items) => ({
    ...job,
    files: items.map(item => item.file),
    print_config: {
      ...config,
      ...items[0].printConfig,
      print_type: role,
      ...(role === 'xerox' ? { color_mode: 'bw' } : {}),
      ...(requestedName ? { printer_name: requestedName } : {})
    }
  });

  const xeroxChoice = selectPrinterForJob(buildRoleJob('xerox', xeroxItems), printers, selectedPrinterNames, busyPrinterNames);
  const printerChoice = selectPrinterForJob(buildRoleJob('printer', printerItems), printers, selectedPrinterNames, busyPrinterNames);

  if (!xeroxChoice.printer || !printerChoice.printer) {
    const missingXerox = !xeroxChoice.printer;
    const missingPrinter = !printerChoice.printer;
    const waiting = (missingXerox ? xeroxChoice.waiting : true) && (missingPrinter ? printerChoice.waiting : true);
    const reason = missingPrinter && missingXerox
      ? `${printerChoice.reason} ${xeroxChoice.reason}`.trim()
      : (missingPrinter ? printerChoice.reason : xeroxChoice.reason);
    const requestedDevice = missingPrinter && missingXerox
      ? 'printer & Xerox machine'
      : (missingXerox ? 'Xerox machine' : 'printer');
    return {
      ready: false,
      waiting,
      reason,
      requestedDevice,
      printers: [],
      primaryPrinter: null,
      assignments: []
    };
  }

  const assignmentByIndex = new Map();
  for (const item of xeroxItems) {
    assignmentByIndex.set(item.index, {
      file: item.file,
      index: item.index,
      printer: xeroxChoice.printer,
      printConfig: item.printConfig
    });
  }
  for (const item of printerItems) {
    assignmentByIndex.set(item.index, {
      file: item.file,
      index: item.index,
      printer: printerChoice.printer,
      printConfig: item.printConfig
    });
  }

  const assignments = perFile.map(item => assignmentByIndex.get(item.index));
  const uniquePrinters = [];
  const seenNames = new Set();
  for (const assignment of assignments) {
    if (assignment?.printer && !seenNames.has(assignment.printer.name)) {
      seenNames.add(assignment.printer.name);
      uniquePrinters.push(assignment.printer);
    }
  }

  return {
    ready: true,
    waiting: false,
    reason: null,
    requestedDevice: 'printer & Xerox machine',
    printers: uniquePrinters,
    primaryPrinter: uniquePrinters[0] || printerChoice.printer,
    assignments
  };
}

export function mergeFilePrintSettings(jobConfig = {}, fileSettings = {}) {
  const merged = { ...jobConfig };
  const aliases = {
    color_mode: ['color_mode', 'color'],
    paper_size: ['paper_size', 'paperSize'],
    pages_per_sheet: ['pages_per_sheet', 'pagesPerSheet'],
    paper_tray: ['paper_tray', 'paperTray'],
    printer_name: ['printer_name', 'printerName'],
    print_order: ['print_order', 'printOrder']
  };
  for (const [key, candidates] of Object.entries(aliases)) {
    for (const candidate of candidates) {
      if (fileSettings[candidate] !== undefined && fileSettings[candidate] !== '') {
        merged[key] = fileSettings[candidate];
        break;
      }
    }
  }
  const pageSelectionMode = String(fileSettings.pageRange || fileSettings.page_selection || '').toLowerCase();
  if (pageSelectionMode === 'all') {
    merged.page_range = '';
  } else if (pageSelectionMode === 'current') {
    merged.page_range = '1';
  } else {
    for (const candidate of ['page_range', 'page_range_input', 'pageRangeInput']) {
      if (fileSettings[candidate] !== undefined && fileSettings[candidate] !== '') {
        merged.page_range = fileSettings[candidate];
        break;
      }
    }
  }
  for (const key of ['copies', 'sides', 'orientation', 'scaling', 'margins', 'quality', 'paper_type', 'paperType', 'scalePercent', 'scale_percent', 'collate', 'selected_pages', 'selectedPages']) {
    if (fileSettings[key] !== undefined) merged[key] = fileSettings[key];
  }
  const selectedPages = fileSettings.selected_pages ?? fileSettings.selectedPages;
  if (Array.isArray(selectedPages) && selectedPages.length > 0 && pageSelectionMode !== 'all' && !merged.page_range) {
    merged.page_range = [...new Set(selectedPages.map(Number))].sort((a, b) => a - b).join(',');
  }
  const rawFilePrintType = String(fileSettings.printType || fileSettings.print_type || '').trim().toLowerCase();
  const rawFallbackType = String(merged.print_type || merged.service_type || 'printer').trim().toLowerCase();
  const effectivePrintType = rawFilePrintType || rawFallbackType;
  if (effectivePrintType === 'xerox') {
    merged.print_type = 'xerox';
    merged.color_mode = 'bw';
  } else if (effectivePrintType === 'print' || effectivePrintType === 'printer') {
    merged.print_type = 'printer';
  }
  return merged;
}
