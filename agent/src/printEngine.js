import fs from 'fs';
import path from 'path';
import http from 'http';
import https from 'https';
import { spawn, execFile } from 'child_process';
import { randomUUID } from 'crypto';
import { fileURLToPath } from 'url';
import { PDFDocument } from 'pdf-lib';
import { mapPrintSettingsToCli } from './capabilityMapper.js';
import { preparePrintPdf } from './pdfLayout.js';
import { isLocalOfficeExtension, convertOfficeFileLocally } from './localOfficeConverter.js';

export class PrintDownloadError extends Error {
  constructor(message, { statusCode = null, url = '', code = 'DOWNLOAD_FAILED', cause = null } = {}) {
    super(message, cause ? { cause } : undefined);
    this.name = 'PrintDownloadError';
    this.statusCode = statusCode;
    this.url = url;
    this.code = code;
  }
}

/**
 * Download a file from the server via private file grant URL
 */
export async function downloadDocument(fileUrl, destPath, serverUrl = 'http://localhost:5000', options = {}) {
  const { maxRetries = 3, timeoutMs = 60000 } = options;
  const fullUrl = fileUrl.startsWith('http') ? fileUrl : `${serverUrl.replace(/\/+$/, '')}${fileUrl}`;
  const safePathLabel = (() => {
    try { return new URL(fullUrl).pathname.replace(/\/api\/files\/[a-f0-9]+/i, '/api/files/[TOKEN]'); }
    catch { return '/api/files/[TOKEN]'; }
  })();

  const attemptOnce = () => new Promise((resolve, reject) => {
    const client = fullUrl.startsWith('https') ? https : http;
    let settled = false;

    const fail = (error, response, stream) => {
      if (settled) return;
      settled = true;
      response?.destroy();
      stream?.destroy();
      if (fs.existsSync(destPath)) {
        try { fs.unlinkSync(destPath); } catch (_) {}
      }
      reject(error);
    };

    const stream = fs.createWriteStream(destPath);
    const request = client.get(fullUrl, (response) => {
      if (response.statusCode !== 200) {
        response.resume();
        const status = response.statusCode;
        return fail(
          new PrintDownloadError(`Download failed with HTTP ${status} (${safePathLabel})`, {
            statusCode: status,
            url: safePathLabel,
            code: status === 404 ? 'HTTP_404' : `HTTP_${status}`
          }),
          response,
          stream
        );
      }

      const maxBytes = 100 * 1024 * 1024;
      const contentLength = Number(response.headers['content-length'] || 0);
      if (contentLength > maxBytes) {
        return fail(new PrintDownloadError('Document exceeds maximum agent size limit (100 MB).', { code: 'SIZE_LIMIT' }), response, stream);
      }

      let receivedBytes = 0;
      response.on('data', chunk => {
        receivedBytes += chunk.length;
        if (receivedBytes > maxBytes) fail(new PrintDownloadError('Document exceeds maximum agent size limit (100 MB).', { code: 'SIZE_LIMIT' }), response, stream);
      });
      response.pipe(stream);
      stream.on('finish', () => {
        stream.close(() => {
          if (settled) return;
          settled = true;
          resolve(destPath);
        });
      });
    });

    request.setTimeout(timeoutMs, () => request.destroy(new PrintDownloadError('Document download timed out.', { code: 'TIMEOUT' })));
    request.on('error', (err) => fail(err, null, stream));
    stream.on('error', (err) => fail(err, null, stream));
  });

  let lastErr;
  for (let attempt = 1; attempt <= maxRetries; attempt += 1) {
    try {
      return await attemptOnce();
    } catch (err) {
      lastErr = err;
      // Do not retry deterministic 4xx client/grant errors
      if (err.statusCode && err.statusCode >= 400 && err.statusCode < 500) {
        throw err;
      }
      if (attempt < maxRetries) {
        await new Promise(r => setTimeout(r, 800 * attempt));
      }
    }
  }
  throw lastErr;
}

/**
 * Convert standard image files (JPG, PNG) to a single-page PDF if not already converted, and validate PDF structure
 */
export async function ensurePrintablePdf(filePath) {
  const ext = path.extname(filePath).toLowerCase();

  const wrapImageBufferToPdf = async (imageBytes, isPng) => {
    const pdfDoc = await PDFDocument.create();
    const img = isPng ? await pdfDoc.embedPng(imageBytes) : await pdfDoc.embedJpg(imageBytes);
    const page = pdfDoc.addPage([img.width, img.height]);
    page.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height });
    const pdfBytes = await pdfDoc.save();
    const pdfPath = filePath.replace(/\.[^/.]+$/, '.pdf');
    fs.writeFileSync(pdfPath, pdfBytes);
    if (pdfPath !== filePath && fs.existsSync(filePath)) {
      try { fs.unlinkSync(filePath); } catch (_) {}
    }
    return pdfPath;
  };

  if (ext === '.pdf') {
    const descriptor = fs.openSync(filePath, 'r');
    const header = Buffer.alloc(8);
    try { fs.readSync(descriptor, header, 0, 8, 0); } finally { fs.closeSync(descriptor); }

    // Detect image bytes even when temporary download path used a .pdf extension
    if (header[0] === 0x89 && header[1] === 0x50 && header[2] === 0x4e && header[3] === 0x47) {
      return wrapImageBufferToPdf(fs.readFileSync(filePath), true);
    }
    if (header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) {
      return wrapImageBufferToPdf(fs.readFileSync(filePath), false);
    }

    if (header.subarray(0, 5).toString('ascii') !== '%PDF-') {
      throw new Error('Downloaded document is not a valid PDF file.');
    }
    try {
      const pdfBytes = fs.readFileSync(filePath);
      const parsed = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
      if (parsed.getPageCount() < 1) {
        throw new Error('PDF contains zero pages.');
      }
    } catch (parseErr) {
      throw new Error(`PDF validation failed: ${parseErr.message}`);
    }
    return filePath;
  }

  // If image, convert to PDF using pure JS pdf-lib
  if (['.jpg', '.jpeg', '.png'].includes(ext)) {
    const imageBytes = fs.readFileSync(filePath);
    return wrapImageBufferToPdf(imageBytes, ext === '.png');
  }

  // Fallback: convert local Word, Excel, PowerPoint, ODF, or RTF files when delivered raw to the agent
  if (isLocalOfficeExtension(filePath)) {
    const convertedPdf = await convertOfficeFileLocally(filePath);
    if (convertedPdf !== filePath && fs.existsSync(filePath)) {
      try { fs.unlinkSync(filePath); } catch (_) {}
    }
    return convertedPdf;
  }

  throw new Error(`Unsupported document extension for local printing: ${ext}`);
}

/**
 * Print a PDF document using SumatraPDF
 */
export class PrintExecutionError extends Error {
  constructor(message, { code = null, stdout = '', stderr = '', submitted = false, cause = null } = {}) {
    super(message, cause ? { cause } : undefined);
    this.name = 'PrintExecutionError';
    this.code = code;
    this.stdout = stdout;
    this.stderr = stderr;
    this.submitted = submitted;
  }
}

function resolveExecutable(executable, pathExists = fs.existsSync) {
  if (!executable || typeof executable !== 'string') throw new Error('SumatraPDF executable path is not configured.');
  if (path.isAbsolute(executable) || executable.includes(path.sep) || executable.includes('/')) {
    const configuredPath = path.isAbsolute(executable)
      ? executable
      : path.resolve(process.env.PRINTNEST_AGENT_HOME || path.dirname(process.execPath), executable);
    if (!pathExists(configuredPath)) throw new Error(`SumatraPDF was not found at "${configuredPath}".`);
    return configuredPath;
  }
  if (process.platform === 'win32' && /sumatrapdf(?:\.exe)?$/i.test(executable)) {
    const execDir = path.dirname(process.execPath);
    const homeDir = process.env.PRINTNEST_AGENT_HOME || '';
    const installedCopies = [
      homeDir && path.join(homeDir, 'tools', 'SumatraPDF', 'SumatraPDF.exe'),
      homeDir && path.join(homeDir, 'tools', 'SumatraPDF.exe'),
      homeDir && path.join(homeDir, 'SumatraPDF.exe'),
      path.join(execDir, 'tools', 'SumatraPDF', 'SumatraPDF.exe'),
      path.join(execDir, 'tools', 'SumatraPDF.exe'),
      path.join(execDir, 'SumatraPDF.exe'),
      process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs', 'PrintNest Agent', 'tools', 'SumatraPDF', 'SumatraPDF.exe'),
      process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs', 'PrintNest Agent', 'tools', 'SumatraPDF.exe'),
      process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'SumatraPDF', 'SumatraPDF.exe'),
      process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs', 'SumatraPDF', 'SumatraPDF.exe'),
      process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'SumatraPDF', 'SumatraPDF.exe'),
      process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'PrintNest Agent', 'tools', 'SumatraPDF', 'SumatraPDF.exe'),
      process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'PrintNest Agent', 'tools', 'SumatraPDF.exe'),
      process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'PrintQR Agent', 'tools', 'SumatraPDF.exe'),
      process.env['ProgramFiles(x86)'] && path.join(process.env['ProgramFiles(x86)'], 'SumatraPDF', 'SumatraPDF.exe'),
      process.env['ProgramFiles(x86)'] && path.join(process.env['ProgramFiles(x86)'], 'PrintQR Agent', 'tools', 'SumatraPDF.exe'),
      process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'PrintQR Agent', 'tools', 'SumatraPDF.exe'),
      process.env.ProgramData && path.join(process.env.ProgramData, 'chocolatey', 'bin', 'SumatraPDF.exe'),
      process.env.USERPROFILE && path.join(process.env.USERPROFILE, 'scoop', 'shims', 'SumatraPDF.exe')
    ].filter(Boolean);
    const installedCopy = installedCopies.find(candidate => pathExists(candidate));
    if (installedCopy) return installedCopy;
  }
  const pathEntries = String(process.env.PATH || '').split(path.delimiter).filter(Boolean);
  const executableNames = process.platform === 'win32' && !/\.exe$/i.test(executable)
    ? [executable, `${executable}.exe`]
    : [executable];
  for (const entry of pathEntries) {
    for (const candidate of executableNames) {
      const candidatePath = path.join(entry, candidate);
      if (pathExists(candidatePath)) return candidatePath;
    }
  }
  throw new Error(`SumatraPDF executable "${executable}" was not found on PATH. Install SumatraPDF or configure its full path.`);
}

function resolveNativePrinterExecutable(customPath = null, pathExists = fs.existsSync) {
  if (customPath && pathExists(customPath)) return customPath;
  if (process.platform !== 'win32') return null;
  const localDir = path.dirname(fileURLToPath(import.meta.url));
  const homeDir = process.env.PRINTNEST_AGENT_HOME || '';
  const execDir = path.dirname(process.execPath);
  const candidates = [
    homeDir && path.join(homeDir, 'bin', 'PrintNestPrinter.exe'),
    path.join(execDir, 'bin', 'PrintNestPrinter.exe'),
    path.resolve(localDir, '../bin/PrintNestPrinter.exe'),
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs', 'PrintNest Agent', 'bin', 'PrintNestPrinter.exe')
  ].filter(Boolean);
  return candidates.find(candidate => pathExists(candidate)) || null;
}

const SUMATRA_EXIT_MESSAGES = {
  2: 'SumatraPDF could not open the print file.',
  3: 'The document does not allow printing.',
  4: 'The selected printer does not exist.',
  5: 'The printer driver or device reported a failure.',
  6: 'Printing is disabled by Windows policy.'
};

export function executeSumatraPrint(filePath, printConfig = {}, options = {}) {
  const {
    sumatraPath = 'SumatraPDF.exe',
    printerCapabilities = {},
    printers = null,
    mockSpooler = null,
    timeout = 120000,
    spawnProcess = spawn,
    pathExists = fs.existsSync,
    onSubmitted = () => {},
    layoutApplied = false,
    pageRangeApplied = false
  } = options;

  if (!fs.existsSync(filePath)) throw new Error(`Print file does not exist: ${filePath}`);
  const descriptor = fs.openSync(filePath, 'r');
  const header = Buffer.alloc(5);
  try { fs.readSync(descriptor, header, 0, 5, 0); } finally { fs.closeSync(descriptor); }
  if (header.toString('ascii') !== '%PDF-') throw new Error('Print engine accepts only validated PDF documents.');

  const printerName = String(printConfig.printer_name || '').trim();
  if (Array.isArray(printers) && !printers.some(printer => printer.name === printerName)) {
    throw new Error(`Selected printer "${printerName || '(none)'}" is not installed.`);
  }
  if (Array.isArray(printers)) {
    const selected = printers.find(printer => printer.name === printerName);
    if (!selected || selected.is_online === false || selected.status?.state === 'offline' || selected.status?.state === 'error') {
      throw new Error(`Selected printer "${printerName}" is offline or unavailable.`);
    }
  }
  const mapping = mapPrintSettingsToCli(printConfig, printerCapabilities, { layoutApplied, pageRangeApplied });
  if (typeof mockSpooler === 'function') {
    return Promise.resolve(mockSpooler(filePath, printConfig, mapping)).then(result => ({
      success: true, status: 'submitted', spoolerCompletion: 'not_observable', exitCode: 0,
      stdout: '', stderr: '', warnings: mapping.warnings, mock: true, ...result
    }));
  }

  let resolvedExecutable;
  const nativePrinterExe = (options.engine !== 'sumatra' && spawnProcess === spawn && process.platform === 'win32' && !printerCapabilities?.is_virtual)
    ? resolveNativePrinterExecutable(options.nativePrinterPath, pathExists)
    : null;
  if (!nativePrinterExe) {
    try { resolvedExecutable = resolveExecutable(sumatraPath, pathExists); }
    catch (error) {
      throw new PrintExecutionError(error.message, { code: 'SUMATRA_NOT_FOUND', submitted: false, cause: error });
    }
  }
  const args = nativePrinterExe
    ? [...mapping.nativeArgs, '--file', filePath, ...(options.outputFile ? ['--output-file', options.outputFile] : [])]
    : [...mapping.cliArgs, filePath];

  const runPsConfig = (script) => new Promise((resolvePs) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      windowsHide: true,
      timeout: 5000
    }, (error, stdout) => {
      resolvePs({ ok: !error, stdout: String(stdout || '').trim() });
    });
  });

  const applyDriverConfig = async () => {
    if (process.platform !== 'win32' || spawnProcess !== spawn || !printerName) return null;
    const escaped = printerName.replace(/'/g, "''");
    const targetDuplex = mapping.summary.sides === 'double_short'
      ? 'TwoSidedShortEdge'
      : (['double', 'double_long'].includes(mapping.summary.sides) ? 'TwoSidedLongEdge' : 'OneSided');
    const targetColor = mapping.summary.color === 'color' ? '$true' : '$false';
    const targetCollate = printConfig.collate === false ? '$false' : '$true';
    const rawPaper = String(mapping.summary.paperSize || 'A4').trim();
    const safePaper = /^(A3|A4|A5|Letter|Legal|Tabloid|Ledger)$/i.test(rawPaper) ? rawPaper : '';
    const script = [
      "$ErrorActionPreference = 'SilentlyContinue'",
      `$p = '${escaped}'`,
      '$wmi = Get-CimInstance Win32_Printer | Where-Object { $_.Name -eq $p } | Select-Object -First 1',
      '$workOffline = [bool]($wmi.WorkOffline) -or (($wmi.PrinterState -band 128) -ne 0)',
      'if ($workOffline) { @{ blockedOffline = $true } | ConvertTo-Json -Compress; exit 0 }',
      '$existingJobs = @(Get-PrintJob -PrinterName $p | Select-Object -ExpandProperty ID)',
      '$orig = Get-PrintConfiguration -PrinterName $p',
      'if ($orig) {',
      '  $saved = @{ origDuplex = [string]$orig.DuplexingMode; origColor = [bool]$orig.Color; origCollate = [bool]$orig.Collate; origPaper = [string]$orig.PaperSize; existingJobs = $existingJobs }',
      `  if ([string]$orig.DuplexingMode -ne '${targetDuplex}') { Set-PrintConfiguration -PrinterName $p -DuplexingMode '${targetDuplex}' | Out-Null }`,
      `  if ([bool]$orig.Color -ne ${targetColor}) { Set-PrintConfiguration -PrinterName $p -Color ${targetColor} | Out-Null }`,
      `  if ([bool]$orig.Collate -ne ${targetCollate}) { Set-PrintConfiguration -PrinterName $p -Collate ${targetCollate} | Out-Null }`,
      safePaper ? `  if ([string]$orig.PaperSize -ne '${safePaper}') { Set-PrintConfiguration -PrinterName $p -PaperSize '${safePaper}' | Out-Null }` : '',
      '  $saved | ConvertTo-Json -Compress',
      '} else {',
      '  @{ existingJobs = $existingJobs } | ConvertTo-Json -Compress',
      '}'
    ].filter(Boolean).join('; ');
    const res = await runPsConfig(script);
    try { return res.stdout ? JSON.parse(res.stdout) : null; } catch { return null; }
  };

  const restoreDriverConfig = async (saved) => {
    if (process.platform !== 'win32' || spawnProcess !== spawn || !printerName || !saved) return;
    const escaped = printerName.replace(/'/g, "''");
    const cmds = ["$ErrorActionPreference = 'SilentlyContinue'", `$p = '${escaped}'`];
    if (saved.origDuplex && /^(OneSided|TwoSidedLongEdge|TwoSidedShortEdge)$/.test(saved.origDuplex)) {
      cmds.push(`Set-PrintConfiguration -PrinterName $p -DuplexingMode '${saved.origDuplex}' | Out-Null`);
    }
    if (typeof saved.origColor === 'boolean') {
      cmds.push(`Set-PrintConfiguration -PrinterName $p -Color ${saved.origColor ? '$true' : '$false'} | Out-Null`);
    }
    if (typeof saved.origCollate === 'boolean') {
      cmds.push(`Set-PrintConfiguration -PrinterName $p -Collate ${saved.origCollate ? '$true' : '$false'} | Out-Null`);
    }
    if (saved.origPaper && /^[A-Za-z0-9]+$/.test(saved.origPaper)) {
      cmds.push(`Set-PrintConfiguration -PrinterName $p -PaperSize '${saved.origPaper}' | Out-Null`);
    }
    if (cmds.length > 2) await runPsConfig(cmds.join('; '));
  };

  const observeSpoolerAfterSumatra = async (saved) => {
    if (process.platform !== 'win32' || spawnProcess !== spawn || !printerName || printerCapabilities?.is_virtual) {
      return { status: 'submitted', spoolerCompletion: 'not_observable', error: null };
    }
    const escaped = printerName.replace(/'/g, "''");
    const priorIds = new Set(Array.isArray(saved?.existingJobs) ? saved.existingJobs.map(Number) : []);
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const res = await runPsConfig([
        "$ErrorActionPreference = 'SilentlyContinue'",
        `$p = '${escaped}'`,
        '$wmi = Get-CimInstance Win32_Printer | Where-Object { $_.Name -eq $p } | Select-Object -First 1',
        '$jobs = @(Get-PrintJob -PrinterName $p | Select-Object ID, JobStatus, DocumentName)',
        '@{ workOffline = [bool]$wmi.WorkOffline; errState = [int]$wmi.DetectedErrorState; jobs = $jobs } | ConvertTo-Json -Depth 4 -Compress'
      ].join('; '));
      let snap = null;
      try { snap = res.stdout ? JSON.parse(res.stdout) : null; } catch {}
      if (snap?.workOffline) {
        return {
          status: 'failed',
          spoolerCompletion: 'failed',
          error: `Printer "${printerName}" is set to "Use Printer Offline" or disconnected in Windows. Connect/turn on the printer to complete printing.`
        };
      }
      const activeJobs = Array.isArray(snap?.jobs) ? snap.jobs : [];
      const newJobs = activeJobs.filter(j => !priorIds.has(Number(j?.ID)));
      const errored = newJobs.find(j => /error|paperout|offline|blocked|userintervention/i.test(String(j?.JobStatus || '')));
      if (errored) {
        return {
          status: 'failed',
          spoolerCompletion: 'failed',
          error: `Windows Spooler reported "${errored.JobStatus}" on "${printerName}". Check paper/ink/cable and retry.`
        };
      }
      if (newJobs.length === 0) {
        return { status: 'ready', spoolerCompletion: 'confirmed', error: null };
      }
      await new Promise(r => setTimeout(r, 300));
    }
    return { status: 'submitted', spoolerCompletion: 'spooling', error: null };
  };

  return new Promise((resolve, reject) => {
    let child;
    let spawned = false;
    let settled = false;
    let stdout = '';
    let stderr = '';
    let timer = null;
    let savedDriverConfig = null;
    const finish = async (handler, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (savedDriverConfig && !savedDriverConfig.blockedOffline) {
        await restoreDriverConfig(savedDriverConfig).catch(() => {});
      }
      handler(value);
    };

    (async () => {
      if (nativePrinterExe) {
        // Native per-job DEVMODE engine patches private job handle directly without mutating global defaults.
        const existingRes = await runPsConfig([
          "$ErrorActionPreference = 'SilentlyContinue'",
          `$p = '${printerName.replace(/'/g, "''")}'`,
          '$wmi = Get-CimInstance Win32_Printer | Where-Object { $_.Name -eq $p } | Select-Object -First 1',
          '$workOffline = [bool]($wmi.WorkOffline) -or (($wmi.PrinterState -band 128) -ne 0)',
          'if ($workOffline) { @{ blockedOffline = $true } | ConvertTo-Json -Compress; exit 0 }',
          '$existingJobs = @(Get-PrintJob -PrinterName $p | Select-Object -ExpandProperty ID)',
          '@{ existingJobs = $existingJobs } | ConvertTo-Json -Compress'
        ].join('; ')).catch(() => ({ stdout: '' }));
        try { savedDriverConfig = existingRes.stdout ? JSON.parse(existingRes.stdout) : null; } catch {}
      } else {
        savedDriverConfig = await applyDriverConfig().catch(() => null);
      }
      if (settled) return;
      if (savedDriverConfig?.blockedOffline) {
        void finish(reject, new PrintExecutionError(
          `Selected printer "${printerName}" is offline or set to "Use Printer Offline" in Windows. Connect the printer and uncheck "Use Printer Offline".`,
          { code: 'PRINTER_WORK_OFFLINE', submitted: false }
        ));
        return;
      }

      const targetBinary = nativePrinterExe || resolvedExecutable;
      try { child = spawnProcess(targetBinary, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); }
      catch (error) {
        void finish(reject, new PrintExecutionError(`Could not start ${nativePrinterExe ? 'PrintNestPrinter' : 'SumatraPDF'}: ${error.message}`, { code: error.code || 'SPAWN_FAILED', submitted: false, cause: error }));
        return;
      }
      child.stdout?.setEncoding?.('utf8');
      child.stderr?.setEncoding?.('utf8');
      child.stdout?.on('data', chunk => { stdout += chunk; });
      child.stderr?.on('data', chunk => { stderr += chunk; });
      child.once('spawn', () => {
        spawned = true;
        onSubmitted({ printer: printerName, processStarted: true });
      });
      child.once('error', error => {
        void finish(reject, new PrintExecutionError(
          error.code === 'ENOENT' ? `SumatraPDF executable "${resolvedExecutable}" could not be started.` : `Could not start SumatraPDF: ${error.message}`,
          { code: error.code || 'SPAWN_FAILED', stdout, stderr, submitted: spawned, cause: error }
        ));
      });
      child.once('close', (code, signal) => {
        if (code === 0) {
          void (async () => {
            const spool = await observeSpoolerAfterSumatra(savedDriverConfig);
            if (spool.status === 'failed') {
              void finish(reject, new PrintExecutionError(spool.error, {
                code: 'SPOOLER_FAILED', stdout, stderr, submitted: true
              }));
              return;
            }
            void finish(resolve, {
              success: true,
              status: spool.status,
              spoolerCompletion: spool.spoolerCompletion,
              exitCode: code,
              signal: signal || null,
              stdout,
              stderr,
              warnings: mapping.warnings,
              printer: printerName
            });
          })();
          return;
        }
        let message = SUMATRA_EXIT_MESSAGES[code] || `${nativePrinterExe ? 'PrintNestPrinter' : 'SumatraPDF'} exited with code ${code ?? 'unknown'}${signal ? ` (${signal})` : ''}.`;
        if (nativePrinterExe && stderr) {
          try {
            const parsedErr = JSON.parse(stderr.trim().split('\n').pop());
            if (parsedErr?.error) message = parsedErr.error;
          } catch (_) {
            message = `${message} ${stderr.trim()}`;
          }
        } else if (stderr) {
          message = `${message} ${stderr.trim()}`;
        }
        void finish(reject, new PrintExecutionError(message, {
          code: code ?? signal ?? 'UNKNOWN_EXIT', stdout, stderr, submitted: spawned
        }));
      });

      timer = setTimeout(() => {
        try { child.kill('SIGTERM'); } catch (_) { /* process may already have exited */ }
        void finish(reject, new PrintExecutionError(`SumatraPDF timed out after ${timeout} ms.`, {
          code: 'TIMEOUT', stdout, stderr, submitted: spawned
        }));
      }, timeout);
    })();
  });
}

/** Applies N-up/margins/custom scale in a temporary PDF, then invokes Sumatra. */
export async function printPdfWithSettings(filePath, printConfig = {}, options = {}) {
  const ext = path.extname(filePath);
  const preparedPath = path.join(options.tempDirectory || path.dirname(filePath), `${path.basename(filePath, ext)}_${randomUUID()}_layout.pdf`);
  let prepared;
  try {
    prepared = await preparePrintPdf(filePath, preparedPath, printConfig);
    const execOpts = {
      ...options,
      layoutApplied: prepared.layoutApplied,
      pageRangeApplied: prepared.pageRangeApplied
    };
    try {
      return await executeSumatraPrint(prepared.path, printConfig, execOpts);
    } catch (nativeErr) {
      // If PrintNestPrinter.exe failed before submitting to Windows spooler (e.g., WinRT/COM issue on older Windows),
      // fall back automatically to SumatraPDF.exe when no blocking offline/policy error occurred.
      const isDriverOrPolicyBlock = ['PRINTER_WORK_OFFLINE', 'SPOOLER_FAILED', 'SUMATRA_NOT_FOUND'].includes(nativeErr?.code)
        || /does not support|not supported|not installed|offline/i.test(nativeErr?.message || '');
      if (!execOpts.engine && !isDriverOrPolicyBlock && process.platform === 'win32' && !options.mockSpooler && !options.outputFile) {
        return await executeSumatraPrint(prepared.path, printConfig, { ...execOpts, engine: 'sumatra' });
      }
      throw nativeErr;
    }
  } finally {
    if (prepared?.generated && fs.existsSync(prepared.path)) {
      try { fs.unlinkSync(prepared.path); } catch (_) { /* best-effort cleanup of generated temporary output */ }
    }
  }
}
