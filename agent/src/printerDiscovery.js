import { execFile } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

export const PAPER_SIZE_ALIASES = {
  isoa2: 'A2', isoa3: 'A3', isoa4: 'A4', isoa5: 'A5', isoa6: 'A6',
  northamericaletter: 'Letter', northamericalegal: 'Legal', northamericatabloid: 'Tabloid',
  a2: 'A2', a3: 'A3', a4: 'A4', a5: 'A5', a6: 'A6',
  letter: 'Letter', legal: 'Legal', tabloid: 'Tabloid', ledger: 'Ledger'
};

export function normalizePaperSize(rawName) {
  if (!rawName) return '';
  const clean = String(rawName).trim();
  const lower = clean.toLowerCase();
  for (const [alias, canonical] of Object.entries(PAPER_SIZE_ALIASES)) {
    if (lower === alias || lower.startsWith(`${alias} `) || lower.includes(`(${alias})`)) return canonical;
  }
  return clean;
}

function list(value) { return Array.isArray(value) ? value : (value == null || value === '' ? [] : [value]); }

export const KNOWN_MANUFACTURERS = [
  { name: 'Xerox', pattern: /\bxerox|docucentre|versalink|altalink|workcentre|phaser\b/i },
  { name: 'Canon', pattern: /\bcanon|imagerunner|ir\b|lbp|pixma|imageclass|maxify\b/i },
  { name: 'HP', pattern: /\bhp\b|hewlett-packard|laserjet|deskjet|officejet|pagewide|envy\b/i },
  { name: 'Brother', pattern: /\bbrother|dcp|mfc|hl-\b/i },
  { name: 'Epson', pattern: /\bepson|ecotank|workforce|stylus|surecolor|l\d{3,4}\b/i },
  { name: 'Ricoh', pattern: /\bricoh|aficio|lanier|savin|gestetner\b/i },
  { name: 'Kyocera', pattern: /\bkyocera|ecosys|taskalfa\b/i },
  { name: 'Konica Minolta', pattern: /\bkonica|minolta|bizhub|magicolor\b/i },
  { name: 'Sharp', pattern: /\bsharp|ar-\b|mx-\b/i },
  { name: 'Pantum', pattern: /\bpantum\b/i },
  { name: 'Lexmark', pattern: /\blexmark\b/i },
  { name: 'Samsung', pattern: /\bsamsung|xpress|proxpress\b/i },
  { name: 'Toshiba', pattern: /\btoshiba|e-studio\b/i },
  { name: 'Microsoft', pattern: /\bmicrosoft\b/i }
];

export function detectManufacturer(name = '', driverName = '') {
  const combined = `${name} ${driverName}`;
  for (const m of KNOWN_MANUFACTURERS) {
    if (m.pattern.test(combined)) return m.name;
  }
  return 'Generic';
}

export function detectClassification(name = '', driverName = '', portName = '') {
  const combined = `${name} ${driverName} ${portName}`.toLowerCase();
  if (/pdf|onenote|xps|fax|virtual|print to|writer|cute|software/i.test(combined) || /^(nul:|portprompt:)/i.test(portName)) {
    return 'virtual';
  }
  return 'physical';
}

export function normalizeTrayRecord(rawTrayName, index = 0) {
  if (!rawTrayName) return null;
  const raw = String(rawTrayName).trim();

  let id = `tray_${index + 1}`;
  let canonicalName = raw;
  let type = 'cassette';

  if (/auto|automatic|default/i.test(raw)) {
    id = 'auto';
    canonicalName = 'Auto Select';
    type = 'auto';
  } else if (/bypass|manual|multipurpose|mp\b|envelope/i.test(raw)) {
    id = 'bypass';
    canonicalName = /bypass/i.test(raw) ? 'Bypass Tray' : 'Manual / Multi-Purpose Feed';
    type = 'bypass';
  } else if (/tray\s*1|cassette\s*1/i.test(raw)) {
    id = 'tray_1';
    canonicalName = 'Tray 1 (Cassette 1)';
    type = 'cassette';
  } else if (/tray\s*2|cassette\s*2/i.test(raw)) {
    id = 'tray_2';
    canonicalName = 'Tray 2 (Cassette 2)';
    type = 'cassette';
  } else if (/tray\s*3|cassette\s*3/i.test(raw)) {
    id = 'tray_3';
    canonicalName = 'Tray 3 (Cassette 3)';
    type = 'cassette';
  } else if (/tray\s*4|cassette\s*4/i.test(raw)) {
    id = 'tray_4';
    canonicalName = 'Tray 4 (Cassette 4)';
    type = 'cassette';
  }

  return {
    id,
    name: canonicalName,
    raw_name: raw,
    type,
    is_bypass: type === 'bypass',
    is_auto: type === 'auto'
  };
}

export function normalizePrinterRecord(record = {}) {
  const name = String(record.Name ?? record.name ?? '').trim();
  if (!name) return null;
  const portName = String(record.PortName ?? record.port_name ?? '').trim();
  const portAddress = String(record.PrinterHostAddress ?? record.port_address ?? '').trim();
  const local = record.Local ?? record.local;
  const network = record.Network ?? record.network;
  const driverName = String(record.DriverName ?? record.driver_name ?? '').trim();
  const driverVersion = String(record.DriverVersion ?? record.driver_version ?? '').trim();

  const classification = detectClassification(name, driverName, portName);
  const manufacturer = detectManufacturer(name, driverName);
  const isVirtual = classification === 'virtual';

  const connection = isVirtual ? 'virtual'
    : (/^usb\d*/i.test(portName) ? 'usb'
      : (network === true || portAddress || /^(ip_|tcp|wsd|\\\\)/i.test(portName) ? 'network'
        : (local === true ? 'local' : 'unknown')));

  const statusCodeRaw = Number(record.PrinterStatus ?? record.printer_status ?? 0);
  const stateCodeRaw = Number(record.PrinterState ?? record.printer_state ?? 0);
  const workOffline = Boolean(record.WorkOffline ?? record.work_offline);
  const statusTextRaw = String(record.Status ?? record.status_text ?? '').trim();

  // Fine-grained health and sensor alerts
  const isPaperJammed = Boolean(record.IsPaperJammed || record.is_paper_jammed || ((stateCodeRaw & 8) !== 0) || Number(record.DetectedErrorState) === 8);
  const isOutOfPaper = Boolean(record.IsOutOfPaper || record.is_out_of_paper || ((stateCodeRaw & 16) !== 0) || Number(record.DetectedErrorState) === 4);
  const isDoorOpened = Boolean(record.IsDoorOpened || record.is_door_opened || ((stateCodeRaw & 0x00400000) !== 0) || Number(record.DetectedErrorState) === 7);
  const isInError = Boolean(record.IsInError || record.is_in_error || ((stateCodeRaw & 2) !== 0) || Number(record.DetectedErrorState) === 9);
  const isTonerLow = Boolean(record.IsTonerLow || record.is_toner_low || ((stateCodeRaw & 0x00020000) !== 0) || Number(record.DetectedErrorState) === 5);
  const isPaperLow = Boolean(record.IsPaperLow || record.is_paper_low || Number(record.DetectedErrorState) === 3);
  const isOffline = Boolean(workOffline || [6, 7].includes(statusCodeRaw) || ((stateCodeRaw & 128) !== 0) || record.IsOffline || record.is_offline || /offline/i.test(statusTextRaw));
  const queueCount = Number(record.QueueCount ?? record.queue_count ?? 0);

  const alerts = [];
  if (isPaperJammed) alerts.push('Paper Jam Detected');
  if (isOutOfPaper) alerts.push('Paper Empty in Input Bin');
  if (isDoorOpened) alerts.push('Cover or Door Open');
  if (isTonerLow) alerts.push('Toner / Ink Low');
  if (isPaperLow) alerts.push('Paper Low');
  if (isInError) alerts.push('Device Hardware Error');
  if (isOffline) alerts.push('Printer Offline');

  let statusState = 'unknown';
  if (isPaperJammed || isOutOfPaper || isDoorOpened || isInError) {
    statusState = 'error';
  } else if (isOffline) {
    statusState = 'offline';
  } else if ((statusCodeRaw === 4 && record.QueueCount !== 0) || record.IsBusy || record.is_busy || (record.QueueCount !== 0 && /printing|busy/i.test(statusTextRaw))) {
    statusState = 'busy';
  } else if (statusCodeRaw === 3 || statusCodeRaw === 4 || record.is_online === true || /idle|ready|normal|printing/i.test(statusTextRaw)) {
    statusState = 'idle';
  }

  const isOnline = statusState === 'idle' || statusState === 'busy';
  const hasBlockingAlert = isPaperJammed || isOutOfPaper || isDoorOpened || isInError || isOffline;

  const capabilities = record.capabilities || {};
  const rawColorValues = list(capabilities.color?.values ?? record.ColorValues);
  const rawDuplexValues = list(capabilities.duplex?.values ?? record.DuplexValues);
  const rawPaperSizes = list(capabilities.paper_sizes?.values ?? record.PaperSizes ?? record.paper_sizes)
    .map(normalizePaperSize).filter(Boolean);
  const rawTrays = list(capabilities.trays?.values ?? record.Trays ?? record.tray_values);
  const rawQuality = list(capabilities.quality?.values ?? record.QualityValues);
  const rawResolution = list(capabilities.resolution?.values ?? record.ResolutionValues);
  const rawMediaTypes = list(capabilities.media_types?.values ?? record.MediaTypeValues);

  const colorConfigured = record.ColorConfigured ?? record.Color;
  const duplexConfigured = record.DuplexConfigured ?? record.DuplexingMode;
  const capabilityDescriptions = list(record.CapabilityDescriptions ?? record.CapDesc ?? record.capability_descriptions).map(String);
  const hasWmiDuplexDesc = capabilityDescriptions.some(desc => /\bduplex\b/i.test(desc));
  const hasWmiColorDesc = capabilityDescriptions.some(desc => /\bcolou?r\b/i.test(desc));
  const hasDuplexCapValue = rawDuplexValues.some(value => !/^(none|simplex|onesided)$/i.test(String(value).trim()));
  const duplexStateFallback = record.DuplexCapabilityState || (hasWmiDuplexDesc ? 'detected' : 'unknown');

  const detectedCapabilities = {
    color: {
      state: capabilities.color?.state || (rawColorValues.length
        ? (rawColorValues.some(value => /color|colour/i.test(String(value))) ? 'detected' : 'unsupported')
        : (record.ColorCapabilityState || (hasWmiColorDesc ? 'detected' : 'unknown'))),
      values: rawColorValues.map(String),
      configured: colorConfigured ?? null
    },
    duplex: {
      state: capabilities.duplex?.state || (rawDuplexValues.length
        ? (hasDuplexCapValue ? 'detected' : 'unsupported')
        : duplexStateFallback),
      values: rawDuplexValues.map(String),
      configured: duplexConfigured ?? null
    },
    paper_sizes: {
      state: capabilities.paper_sizes?.state || (rawPaperSizes.length ? 'detected' : (record.PaperCapabilityState || 'unknown')),
      values: [...new Set(rawPaperSizes)],
      configured: record.ConfiguredPaperSize ?? null
    },
    trays: {
      state: capabilities.trays?.state || (rawTrays.length ? 'detected' : (record.TrayCapabilityState || 'unknown')),
      values: [...new Set(rawTrays.map(String))],
      configured: record.ConfiguredTray ?? null
    },
    quality: {
      state: capabilities.quality?.state || (rawQuality.length ? 'detected' : 'unknown'),
      values: [...new Set(rawQuality.map(String))]
    },
    resolution: {
      state: capabilities.resolution?.state || (rawResolution.length ? 'detected' : 'unknown'),
      values: [...new Set(rawResolution.map(String))]
    },
    media_types: {
      state: capabilities.media_types?.state || (rawMediaTypes.length ? 'detected' : 'unknown'),
      values: [...new Set(rawMediaTypes.map(String))]
    }
  };

  const combinedName = `${name} ${driverName}`.toLowerCase();

  const colorState = detectedCapabilities.color.state;
  const colorValues = detectedCapabilities.color.values.join(' ').toLowerCase();
  const legacyColor = record.supports_color ?? (record.type === 'color' ? true : (record.type === 'bw' ? false : null));
  let supportsColor = colorValues ? /color|colour/i.test(colorValues) : (colorState === 'unsupported' ? false : (typeof legacyColor === 'boolean' ? legacyColor : null));

  // Heuristic Color Inference for common drivers and models when capabilities XML is not exposed
  if (supportsColor === null) {
    if (isVirtual || /pdf|onenote|xps|color|colour|ecotank|pixma|inktank|dcp-t|mfc-t|deskjet|officejet|laserjet.*color/i.test(combinedName)) {
      supportsColor = true;
    } else if (/ir\s*3\d{3}|imagerunner|laserjet|monochrome|mono|bizhub\s*\d{3}\b/i.test(combinedName)) {
      supportsColor = false;
    }
  }

  const duplexValueList = detectedCapabilities.duplex.values;
  const duplexConfiguredStr = String(duplexConfigured ?? '').toLowerCase();
  const hasDuplexConfigured = /twosided|duplex|^2$|^3$/i.test(duplexConfiguredStr);
  let supportsDuplex = duplexValueList.length > 0
    ? duplexValueList.some(v => !/^(none|simplex|onesided)$/i.test(String(v).trim()))
    : (hasWmiDuplexDesc || hasDuplexConfigured ? true : (typeof record.supports_duplex === 'boolean' ? record.supports_duplex : null));

  // Heuristic Duplex Inference for commercial photocopiers and duplex printers
  if (supportsDuplex === null || supportsDuplex === false) {
    if (/ir\s*3\d{3}|imagerunner|workcentre|versalink|altalink|\bdw\b|\bdn\b/i.test(combinedName)) {
      supportsDuplex = true;
    } else if (isVirtual) {
      supportsDuplex = false;
    }
  }

  // Refined Status Normalization
  let friendlyStatusText = statusTextRaw;
  if (!friendlyStatusText || friendlyStatusText.toLowerCase() === 'unknown' || friendlyStatusText.toLowerCase() === 'ok') {
    if (!hasBlockingAlert && (isOnline || statusCodeRaw === 3 || !isOffline)) {
      friendlyStatusText = 'Ready';
      statusState = 'idle';
    } else if (isOffline) {
      friendlyStatusText = 'Offline';
    } else if (hasBlockingAlert) {
      friendlyStatusText = alerts[0] || 'Error';
    }
  } else if (!hasBlockingAlert && /degraded/i.test(friendlyStatusText)) {
    friendlyStatusText = 'Ready (Standby)';
    statusState = 'idle';
  }

  const normalizedTrays = detectedCapabilities.trays.values.map((tray, i) => normalizeTrayRecord(tray, i)).filter(Boolean);

  // Synthesize capabilities for common manufacturers if driver didn't expose full XML ticket
  const paperSizesList = detectedCapabilities.paper_sizes.values.length
    ? detectedCapabilities.paper_sizes.values
    : (isVirtual ? ['A4', 'Letter', 'Legal', 'Tabloid', 'A3', 'A5'] : ['A4', 'Legal', 'Letter']);

  const supportedSettings = {
    copies: { supported: true, min: 1, max: 999 },
    color: {
      supported: supportsColor === true,
      state: detectedCapabilities.color.state,
      modes: supportsColor ? ['bw', 'color'] : ['bw']
    },
    sides: {
      supported: supportsDuplex === true,
      state: detectedCapabilities.duplex.state,
      modes: supportsDuplex ? ['single', 'double_long', 'double_short'] : ['single']
    },
    paper_sizes: {
      supported: paperSizesList.length > 0,
      state: detectedCapabilities.paper_sizes.state,
      sizes: paperSizesList
    },
    trays: {
      supported: normalizedTrays.length > 0,
      state: detectedCapabilities.trays.state,
      trays: normalizedTrays
    },
    quality: {
      supported: detectedCapabilities.quality.values.length > 0,
      state: detectedCapabilities.quality.state,
      values: detectedCapabilities.quality.values
    },
    resolution: {
      supported: detectedCapabilities.resolution.values.length > 0,
      state: detectedCapabilities.resolution.state,
      values: detectedCapabilities.resolution.values
    },
    orientation: {
      supported: true,
      modes: ['portrait', 'landscape']
    },
    scaling: {
      supported: true,
      modes: ['fit', 'actual', 'fill', 'custom']
    },
    margins: {
      supported: true,
      modes: ['default', 'minimum', 'custom']
    },
    nup: {
      supported: true,
      options: [1, 2, 4, 6, 8, 9, 16]
    }
  };

  return {
    name,
    manufacturer,
    device_type: record.device_type || (/xerox|copier|photocop|multifunction|mfp|imagerunner|\bir\s*\d{3,4}|bizhub|taskalfa|ecosys|workcentre|altalink|versalink|aficio|e-studio/i.test(`${name} ${driverName}`) ? 'xerox' : 'printer'),
    classification,
    is_virtual: isVirtual,
    driver_name: driverName,
    driver_version: driverVersion || null,
    port_name: portName,
    port_address: portAddress || null,
    connection,
    connection_state: portName ? 'detected' : 'unknown',
    is_online: isOnline,
    is_busy: statusState === 'busy',
    has_blocking_alert: hasBlockingAlert,
    queue_count: queueCount,
    is_default: Boolean(record.Default ?? record.is_default),
    status: {
      state: statusState,
      text: friendlyStatusText || (statusState === 'unknown' ? 'Ready' : statusState),
      alerts
    },
    alerts,
    status_text: friendlyStatusText || (statusState === 'unknown' ? 'Ready' : statusState),
    type: supportsColor === true ? 'color' : (supportsColor === false ? 'bw' : 'color'),
    supports_color: supportsColor,
    supports_duplex: supportsDuplex,
    duplex_mode: String(duplexConfigured || 'unknown'),
    paper_sizes: paperSizesList,
    trays: normalizedTrays.map(t => t.name),
    tray_records: normalizedTrays,
    capabilities: detectedCapabilities,
    supported_settings: supportedSettings,
    last_seen: new Date().toISOString()
  };
}

const inventoryScript = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -AssemblyName ReachFramework
Add-Type -AssemblyName System.Printing
$server = New-Object System.Printing.LocalPrintServer
$portsMap = @{}; Get-PrinterPort | ForEach-Object { $portsMap[$_.Name] = $_ }
$driversMap = @{}; Get-PrinterDriver | ForEach-Object { $driversMap[$_.Name] = $_ }
$records = @(Get-CimInstance Win32_Printer | ForEach-Object {
  $p = $_
  $cfg = Get-PrintConfiguration -PrinterName $p.Name
  $jobs = @(Get-PrintJob -PrinterName $p.Name)
  $activeJobs = @($jobs | Where-Object { ([string]$_.JobStatus) -notmatch 'Printed|Complete|Deleted' })
  $port = $portsMap[$p.PortName]
  $driver = $driversMap[$p.DriverName]

  $colorValues = @(); $duplexValues = @(); $paperValues = @(); $trayValues = @(); $qualityValues = @(); $resValues = @(); $mediaValues = @(); $capQuery = $false
  $q = $null
  try {
    $q = $server.GetPrintQueue($p.Name)
    $cap = $q.GetPrintCapabilities()
    $colorValues = @($cap.OutputColorCapability | ForEach-Object { $_.ToString() })
    $duplexValues = @($cap.DuplexingCapability | ForEach-Object { $_.ToString() })
    $paperValues = @($cap.PageMediaSizeCapability | ForEach-Object { if ($_.PageMediaSizeName) { $_.PageMediaSizeName.ToString() } })
    $trayValues = @($cap.InputBinCapability | ForEach-Object { $_.ToString() })
    $qualityValues = @($cap.OutputQualityCapability | ForEach-Object { $_.ToString() })
    $resValues = @($cap.PageResolutionCapability | ForEach-Object { "$($_.XResolution)x$($_.YResolution)" })
    $mediaValues = @($cap.PageMediaTypeCapability | ForEach-Object { $_.ToString() })
    $capQuery = $true
  } catch {}

  $isOffline = [bool]$p.WorkOffline -or (($p.PrinterState -band 128) -ne 0) -or ($q -and [bool]$q.IsOffline)
  $isPaperJammed = if ($q) { [bool]$q.IsPaperJammed } else { (($p.PrinterState -band 8) -ne 0) -or ($p.DetectedErrorState -eq 8) }
  $isOutOfPaper = if ($q) { [bool]$q.IsOutOfPaper } else { (($p.PrinterState -band 16) -ne 0) -or ($p.DetectedErrorState -eq 4) }
  $isDoorOpened = if ($q) { [bool]$q.IsDoorOpened } else { (($p.PrinterState -band 0x00400000) -ne 0) -or ($p.DetectedErrorState -eq 7) }
  $isBusy = ($activeJobs.Count -gt 0) -or (if ($q) { [bool]$q.IsBusy -and ($jobs.Count -gt 0) } else { ($p.PrinterState -band 0x00000200) -ne 0 })
  $isInError = if ($q) { [bool]$q.IsInError } else { (($p.PrinterState -band 2) -ne 0) -or ($p.DetectedErrorState -eq 9) }
  $isTonerLow = if ($q) { [bool]$q.IsTonerLow } else { (($p.PrinterState -band 0x00020000) -ne 0) -or ($p.DetectedErrorState -eq 5) }

  [PSCustomObject]@{
    Name = $p.Name
    DriverName = $p.DriverName
    DriverVersion = $driver.DriverVersion
    PortName = $p.PortName
    PrinterHostAddress = $port.PrinterHostAddress
    Default = $p.Default
    PrinterStatus = $p.PrinterStatus
    PrinterState = $p.PrinterState
    WorkOffline = $p.WorkOffline
    Local = $p.Local
    Network = $p.Network
    Status = [string]$p.Status
    QueueCount = $activeJobs.Count
    ColorConfigured = $cfg.Color
    DuplexConfigured = $cfg.DuplexingMode
    ConfiguredPaperSize = $cfg.PaperSize
    ColorValues = $colorValues
    DuplexValues = $duplexValues
    PaperSizes = $paperValues
    Trays = $trayValues
    QualityValues = $qualityValues
    ResolutionValues = $resValues
    MediaTypeValues = $mediaValues
    CapabilityDescriptions = @($p.CapabilityDescriptions | ForEach-Object { [string]$_ })
    IsOffline = $isOffline
    IsPaperJammed = $isPaperJammed
    IsOutOfPaper = $isOutOfPaper
    IsDoorOpened = $isDoorOpened
    IsBusy = $isBusy
    IsInError = $isInError
    IsTonerLow = $isTonerLow
    DetectedErrorState = $p.DetectedErrorState
    ExtendedPrinterStatus = $p.ExtendedPrinterStatus
  }
})
ConvertTo-Json -InputObject @($records) -Depth 5 -Compress
`;

function findNativePrinterHelper() {
  const homeDir = process.env.PRINTNEST_AGENT_HOME || '';
  const localDir = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    homeDir && path.join(homeDir, 'bin', 'PrintNestPrinter.exe'),
    path.join(path.dirname(process.execPath), 'bin', 'PrintNestPrinter.exe'),
    path.resolve(localDir, '../bin/PrintNestPrinter.exe'),
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs', 'PrintNest Agent', 'bin', 'PrintNestPrinter.exe')
  ].filter(Boolean);
  return candidates.find(c => fs.existsSync(c)) || null;
}

function queryNativePrinterCaps(runner, helperPath, timeout = 8000) {
  return new Promise(resolve => {
    if (!helperPath) return resolve(new Map());
    runner(helperPath, ['--list-printers'], { windowsHide: true, timeout, maxBuffer: 4 * 1024 * 1024 }, (err, stdout) => {
      if (err || !stdout) return resolve(new Map());
      try {
        const parsed = JSON.parse(stdout);
        const map = new Map();
        for (const p of (parsed.printers || [])) {
          if (p?.name) map.set(p.name.toLowerCase(), p);
        }
        resolve(map);
      } catch {
        resolve(new Map());
      }
    });
  });
}

export async function discoverWindowsPrinters(options = {}) {
  if (Array.isArray(options.mockPrinters)) return options.mockPrinters.map(normalizePrinterRecord).filter(Boolean);
  if (process.platform !== 'win32') return [];
  const runner = options.execFile || execFile;
  const timeout = options.timeout || 45000;
  const nativeHelper = options.execFile ? null : findNativePrinterHelper();
  const [psRecords, nativeMap] = await Promise.all([
    new Promise(resolve => {
      runner('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', inventoryScript], {
        windowsHide: true, timeout, maxBuffer: 8 * 1024 * 1024
      }, (error, stdout) => {
        if (error || !String(stdout || '').trim()) return resolve([]);
        try {
          const parsed = JSON.parse(stdout);
          resolve(Array.isArray(parsed) ? parsed : [parsed]);
        } catch (_) { resolve([]); }
      });
    }),
    queryNativePrinterCaps(runner, nativeHelper)
  ]);

  return psRecords.map(rec => {
    const n = rec?.Name ? nativeMap.get(String(rec.Name).toLowerCase()) : null;
    if (n) {
      if (!rec.ColorValues?.length && typeof n.supports_color === 'boolean') {
        rec.ColorValues = n.supports_color ? ['Color', 'Monochrome'] : ['Monochrome'];
      }
      if (!rec.DuplexValues?.length && typeof n.can_duplex === 'boolean') {
        rec.DuplexValues = n.can_duplex ? ['OneSided', 'TwoSidedLongEdge', 'TwoSidedShortEdge'] : ['OneSided'];
      }
      if (!rec.PaperSizes?.length && Array.isArray(n.paper_sizes)) {
        rec.PaperSizes = n.paper_sizes.map(ps => ps.name).filter(Boolean);
      }
      if (!rec.Trays?.length && Array.isArray(n.trays)) {
        rec.Trays = n.trays.map(t => t.name).filter(Boolean);
      }
    }
    return normalizePrinterRecord(rec);
  }).filter(Boolean);
}

function capabilityState(printer, name, legacyValue) {
  const value = printer.capabilities?.[name]?.state;
  if (value && value !== 'unknown') return value;
  if (legacyValue === false) return 'unsupported';
  if (legacyValue === true) return 'detected';
  return 'unknown';
}

/** Returns an installed, online queue only if it does not have a known capability conflict or blocking alert. */
export function findCompatiblePrinter(printers = [], requirements = {}) {
  const { colorMode = 'bw', sides = 'single', paperSize = '', tray = '', preferredName = '' } = requirements;
  const requestedDuplex = ['double', 'double_long', 'double_short'].includes(String(sides).toLowerCase());
  const requestedTray = String(tray || '').trim().toLowerCase();

  const candidates = printers.filter(printer => {
    if (!printer?.name || printer.is_online === false || printer.status?.state === 'offline' || printer.status?.state === 'error') return false;
    if (printer.has_blocking_alert) return false;
    if (preferredName && printer.name !== preferredName) return false;

    const colorState = capabilityState(printer, 'color', printer.supports_color ?? (printer.type === 'bw' ? false : undefined));
    if (['color', 'colour'].includes(String(colorMode).toLowerCase()) && colorState === 'unsupported') return false;

    const duplexState = capabilityState(printer, 'duplex', printer.supports_duplex);
    if (requestedDuplex && duplexState === 'unsupported') return false;

    const sizes = printer.capabilities?.paper_sizes;
    if (paperSize && sizes?.state === 'detected' && !sizes.values.includes(paperSize)) return false;

    // Tray requirement matching (independent of duplex/simplex)
    if (requestedTray && !['default', 'auto', 'automatic', 'auto select', 'automatically select', 'any', 'printer_auto'].includes(requestedTray)) {
      const trayCaps = printer.capabilities?.trays;
      if (trayCaps?.state === 'detected') {
        const records = Array.isArray(printer.tray_records) ? printer.tray_records : [];
        const hasMatchingTray = records.some(r =>
          r.id.toLowerCase() === requestedTray ||
          r.name.toLowerCase() === requestedTray ||
          r.raw_name.toLowerCase() === requestedTray ||
          r.type.toLowerCase() === requestedTray ||
          r.name.toLowerCase().includes(requestedTray) ||
          r.raw_name.toLowerCase().includes(requestedTray)
        ) || trayCaps.values.some(v => String(v).toLowerCase().includes(requestedTray));
        if (!hasMatchingTray) return false;
      }
    }

    return true;
  });

  return candidates.find(printer => printer.name === preferredName)
    || candidates.find(printer => printer.is_default)
    || candidates[0]
    || null;
}
