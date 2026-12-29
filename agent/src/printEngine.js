import fs from 'fs';
import path from 'path';
import os from 'os';
import http from 'http';
import https from 'https';
import { spawn, execFile } from 'child_process';
import { randomUUID } from 'crypto';
import { fileURLToPath } from 'url';
import { PDFDocument, rgb, degrees } from 'pdf-lib';
import { mapPrintSettingsToCli } from './capabilityMapper.js';
import { preparePrintPdf } from './pdfLayout.js';
import { isLocalOfficeExtension, convertOfficeFileLocally } from './localOfficeConverter.js';
import { readSpoolerState } from './spoolerStatus.js';

/**
 * Rotates landscape PDF pages (width > height) 90° onto a standard Portrait sheet
 * so SumatraPDF + physical GDI printer drivers (e.g. Epson L3150, Xerox, HP)
 * never shrink landscape content upright into the center of a portrait feed.
 */
async function rotateLandscapePdfToPortraitSheet(inputPdfPath, outputPdfPath) {
  const srcDoc = await PDFDocument.load(fs.readFileSync(inputPdfPath), { ignoreEncryption: true });
  const indices = srcDoc.getPageIndices();
  let hasLandscapePage = false;
  for (const idx of indices) {
    const { width, height } = srcDoc.getPage(idx).getSize();
    if (width > height + 1) {
      hasLandscapePage = true;
      break;
    }
  }
  if (!hasLandscapePage) return false;

  const outDoc = await PDFDocument.create();
  const embedded = await outDoc.embedPdf(srcDoc, indices);
  for (let i = 0; i < embedded.length; i += 1) {
    const { width, height } = srcDoc.getPage(indices[i]).getSize();
    if (width > height + 1) {
      const page = outDoc.addPage([height, width]);
      page.drawPage(embedded[i], {
        x: height,
        y: 0,
        width,
        height,
        rotate: degrees(90)
      });
    } else {
      const page = outDoc.addPage([width, height]);
      page.drawPage(embedded[i], { x: 0, y: 0, width, height });
    }
  }
  fs.writeFileSync(outputPdfPath, await outDoc.save());
  return true;
}

const printerLocks = new Map();

function withPrinterLock(printerName, taskFn) {
  const key = String(printerName || '__default__').toLowerCase();
  const prev = printerLocks.get(key) || Promise.resolve();
  const next = prev.catch(() => {}).then(() => taskFn());
  const tracked = next.catch(() => {}).finally(() => {
    if (printerLocks.get(key) === tracked) {
      printerLocks.delete(key);
    }
  });
  printerLocks.set(key, tracked);
  return next;
}

const SUPPORTED_RASTER_IMAGE_EXTENSIONS = new Set([
  '.jpg', '.jpeg', '.png', '.webp', '.bmp', '.tif', '.tiff', '.gif'
]);

async function normalizeImageToPngBuffer(inputPath) {
  const rawBytes = fs.readFileSync(inputPath);
  const sharpMod = await import('sharp').catch(() => null);
  if (sharpMod?.default) {
    return sharpMod.default(rawBytes)
      .rotate()
      .flatten({ background: '#ffffff' })
      .png()
      .toBuffer();
  }

  if (process.platform === 'win32') {
    const tempPng = path.join(os.tmpdir(), `pn_img_${randomUUID()}.png`);
    const escapedSrc = path.resolve(inputPath).replace(/'/g, "''");
    const escapedDst = path.resolve(tempPng).replace(/'/g, "''");
    const psScript = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$img = [System.Drawing.Image]::FromFile('${escapedSrc}')
try {
  $orientProp = $null
  try { $orientProp = $img.GetPropertyItem(0x0112) } catch {}
  if ($orientProp -and $orientProp.Value.Length -ge 2) {
    $val = [BitConverter]::ToUInt16($orientProp.Value, 0)
    switch ($val) {
      2 { $img.RotateFlip([System.Drawing.RotateFlipType]::RotateNoneFlipX) }
      3 { $img.RotateFlip([System.Drawing.RotateFlipType]::Rotate180FlipNone) }
      4 { $img.RotateFlip([System.Drawing.RotateFlipType]::Rotate180FlipX) }
      5 { $img.RotateFlip([System.Drawing.RotateFlipType]::Rotate90FlipX) }
      6 { $img.RotateFlip([System.Drawing.RotateFlipType]::Rotate90FlipNone) }
      7 { $img.RotateFlip([System.Drawing.RotateFlipType]::Rotate270FlipX) }
      8 { $img.RotateFlip([System.Drawing.RotateFlipType]::Rotate270FlipNone) }
    }
  }
  $bmp = New-Object System.Drawing.Bitmap($img.Width, $img.Height, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  try {
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    try {
      $g.Clear([System.Drawing.Color]::White)
      $g.DrawImage($img, 0, 0, $img.Width, $img.Height)
    } finally { $g.Dispose() }
    $bmp.Save('${escapedDst}', [System.Drawing.Imaging.ImageFormat]::Png)
  } finally { $bmp.Dispose() }
} finally { $img.Dispose() }`;
    try {
      await new Promise((resolve, reject) => {
        execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], { windowsHide: true, timeout: 15000 }, (err) => {
          if (err) reject(err);
          else resolve();
        });
      });
      if (fs.existsSync(tempPng) && fs.statSync(tempPng).size > 0) {
        return fs.readFileSync(tempPng);
      }
    } finally {
      try { if (fs.existsSync(tempPng)) fs.unlinkSync(tempPng); } catch (_) {}
    }
  }

  return rawBytes;
}

let cachedGhostscriptExe = undefined;

function findGhostscriptExecutable(pathExists = fs.existsSync) {
  if (pathExists === fs.existsSync && cachedGhostscriptExe !== undefined) {
    return cachedGhostscriptExe;
  }
  const candidates = [];
  if (process.env.GHOSTSCRIPT_PATH) candidates.push(process.env.GHOSTSCRIPT_PATH);
  if (process.platform === 'win32') {
    for (const baseDir of [process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter(Boolean)) {
      const gsRoot = path.join(baseDir, 'gs');
      if (pathExists(gsRoot)) {
        try {
          for (const entry of fs.readdirSync(gsRoot)) {
            candidates.push(path.join(gsRoot, entry, 'bin', 'gswin64c.exe'));
            candidates.push(path.join(gsRoot, entry, 'bin', 'gswin32c.exe'));
          }
        } catch (_) {}
      }
    }
  }
  for (const dir of String(process.env.PATH || '').split(path.delimiter).filter(Boolean)) {
    for (const bin of process.platform === 'win32' ? ['gswin64c.exe', 'gswin32c.exe', 'gs.exe'] : ['gs']) {
      candidates.push(path.join(dir, bin));
    }
  }
  const resolved = candidates.find(c => c && pathExists(c)) || null;
  if (pathExists === fs.existsSync) {
    cachedGhostscriptExe = resolved;
  }
  return resolved;
}

async function convertPdfToGrayscale(inputPdfPath, outputPdfPath, timeoutMs = 45000) {
  const gsBin = findGhostscriptExecutable();
  if (!gsBin) return { converted: false, path: inputPdfPath };
  await new Promise((resolve, reject) => {
    execFile(gsBin, [
      '-sDEVICE=pdfwrite',
      '-sColorConversionStrategy=Gray',
      '-dProcessColorModel=/DeviceGray',
      '-dPDFUseOldCMS=false',
      '-dNOPAUSE',
      '-dBATCH',
      '-dQUIET',
      `-sOutputFile=${outputPdfPath}`,
      inputPdfPath
    ], { windowsHide: true, timeout: timeoutMs }, (err) => {
      if (err) reject(err);
      else resolve();
    });
  });
  if (fs.existsSync(outputPdfPath) && fs.statSync(outputPdfPath).size > 0) {
    return { converted: true, path: outputPdfPath };
  }
  return { converted: false, path: inputPdfPath };
}

export async function convertPdfToGrayscaleNative(inputPdfPath, outputPdfPath, helperPath, timeoutMs = 180000) {
  if (!helperPath || !fs.existsSync(helperPath)) {
    return { converted: false, path: inputPdfPath, error: 'Native helper executable not found.' };
  }
  try {
    const payload = await runPrinterHelperJson(
      helperPath,
      ['--pdf-to-gray', '--file', inputPdfPath, '--output-file', outputPdfPath],
      timeoutMs
    );
    if (payload?.ok && fs.existsSync(outputPdfPath) && fs.statSync(outputPdfPath).size > 0) {
      return { converted: true, path: outputPdfPath };
    }
    return {
      converted: false,
      path: inputPdfPath,
      error: payload?.error || 'Native --pdf-to-gray produced no output file.'
    };
  } catch (err) {
    return {
      converted: false,
      path: inputPdfPath,
      error: err?.message || String(err)
    };
  }
}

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

  const attemptOnce = (targetUrl = fullUrl, redirectsLeft = 4) => new Promise((resolve, reject) => {
    const client = targetUrl.startsWith('https') ? https : http;
    let settled = false;
    let stream = null;

    const fail = (error, response, activeStream) => {
      if (settled) return;
      settled = true;
      response?.destroy();
      activeStream?.destroy();
      if (fs.existsSync(destPath)) {
        try { fs.unlinkSync(destPath); } catch (_) {}
      }
      reject(error);
    };

    const request = client.get(targetUrl, (response) => {
      if (response.statusCode >= 300 && response.statusCode < 400 && response.headers.location && redirectsLeft > 0) {
        const nextUrl = new URL(response.headers.location, targetUrl).toString();
        response.resume();
        settled = true;
        return attemptOnce(nextUrl, redirectsLeft - 1).then(resolve, reject);
      }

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
          null
        );
      }

      const maxBytes = 100 * 1024 * 1024;
      const contentLength = Number(response.headers['content-length'] || 0);
      if (contentLength > maxBytes) {
        return fail(new PrintDownloadError('Document exceeds maximum agent size limit (100 MB).', { code: 'SIZE_LIMIT' }), response, null);
      }

      stream = fs.createWriteStream(destPath);
      stream.on('error', (err) => fail(err, response, stream));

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

  const wrapNormalizedImageToPdf = async (sourcePath) => {
    const pngBytes = await normalizeImageToPngBuffer(sourcePath);
    const pdfDoc = await PDFDocument.create();
    let img;
    try {
      img = await pdfDoc.embedPng(pngBytes);
    } catch (_) {
      img = await pdfDoc.embedJpg(pngBytes);
    }
    const page = pdfDoc.addPage([img.width, img.height]);
    page.drawRectangle({ x: 0, y: 0, width: img.width, height: img.height, color: rgb(1, 1, 1) });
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
    const header = Buffer.alloc(12);
    try { fs.readSync(descriptor, header, 0, 12, 0); } finally { fs.closeSync(descriptor); }

    const isPng = header[0] === 0x89 && header[1] === 0x50 && header[2] === 0x4e && header[3] === 0x47;
    const isJpg = header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
    const isGif = header.subarray(0, 4).toString('ascii') === 'GIF8';
    const isBmp = header.subarray(0, 2).toString('ascii') === 'BM';
    const isWebp = header.subarray(0, 4).toString('ascii') === 'RIFF' && header.subarray(8, 12).toString('ascii') === 'WEBP';
    const isTiff = (header[0] === 0x49 && header[1] === 0x49 && header[2] === 0x2a && header[3] === 0x00)
      || (header[0] === 0x4d && header[1] === 0x4d && header[2] === 0x00 && header[3] === 0x2a);
    if (isPng || isJpg || isGif || isBmp || isWebp || isTiff) {
      return wrapNormalizedImageToPdf(filePath);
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
      if (parsed.isEncrypted) {
        try {
          const probe = await PDFDocument.create();
          await probe.embedPdf(parsed, [0]);
        } catch (_) {
          throw new PrintExecutionError('This PDF is password-protected. Please upload an unlocked PDF.', {
            code: 'ENCRYPTED_PDF_NOT_SUPPORTED',
            submitted: false
          });
        }
      }
    } catch (parseErr) {
      if (parseErr?.code === 'ENCRYPTED_PDF_NOT_SUPPORTED') throw parseErr;
      if (/encrypted|password/i.test(parseErr?.message || '')) {
        throw new PrintExecutionError('This PDF is password-protected. Please upload an unlocked PDF.', {
          code: 'ENCRYPTED_PDF_NOT_SUPPORTED',
          submitted: false,
          cause: parseErr
        });
      }
      throw new Error(`PDF validation failed: ${parseErr.message}`);
    }
    return filePath;
  }

  // If raster image, normalize EXIF + flatten transparency onto white + convert to PDF
  if (SUPPORTED_RASTER_IMAGE_EXTENSIONS.has(ext)) {
    return wrapNormalizedImageToPdf(filePath);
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

function runPrinterHelperJson(helperPath, args, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    if (!helperPath || !fs.existsSync(helperPath)) {
      reject(new PrintExecutionError('The Windows printer helper is unavailable for spooler verification.', { code: 'SPOOLER_HELPER_MISSING', submitted: true }));
      return;
    }
    execFile(helperPath, args, { windowsHide: true, timeout: timeoutMs, maxBuffer: 1024 * 1024 }, (error, stdout, stderr) => {
      const line = String(stdout || '').trim().split(/\r?\n/).filter(Boolean).at(-1) || String(stderr || '').trim().split(/\r?\n/).filter(Boolean).at(-1);
      let payload;
      try { payload = JSON.parse(line || '{}'); } catch {}
      if (!error && payload?.ok) resolve(payload);
      else {
        const extraDiag = [
          error?.killed ? `killed=${error.killed}` : '',
          error?.signal ? `signal=${error.signal}` : '',
          error?.code !== undefined && error?.code !== null ? `exitCode=${error.code}` : ''
        ].filter(Boolean).join(', ');
        const baseMsg = payload?.error || String(stderr || '').trim() || error?.message || 'Windows spooler query failed.';
        const fullMsg = extraDiag && !payload?.error && !String(stderr || '').trim() ? `${baseMsg} (${extraDiag})` : baseMsg;
        reject(new PrintExecutionError(fullMsg, {
          code: payload?.code || (error?.killed ? 'HELPER_TIMEOUT' : 'SPOOLER_QUERY_FAILED'),
          stdout: String(stdout || ''),
          stderr: String(stderr || ''),
          submitted: true
        }));
      }
    });
  });
}

async function observeExactSpoolerJob(helperPath, printerName, documentName, { timeoutMs = 1200, onProgress = null } = {}) {
  const effectiveHelper = (helperPath && fs.existsSync(helperPath)) ? helperPath : resolveNativePrinterExecutable();
  if (effectiveHelper) {
    try {
      const clampedMs = Math.max(200, Math.min(60000, Number(timeoutMs) || 1200));
      const combined = await runPrinterHelperJson(
        effectiveHelper,
        ['--find-and-poll-job', '--printer', printerName, '--document', documentName, '--timeout-ms', String(clampedMs)],
        Math.max(5000, clampedMs + 3000)
      );
      const jobId = Number.isInteger(Number(combined.job_id)) && Number(combined.job_id) > 0 ? Number(combined.job_id) : null;
      const observed = String(combined.state || 'not_found').toLowerCase();
      if (jobId !== null) {
        onProgress?.({ step: 'spooler_status', state: observed, spooler_job_id: jobId });
      }
      if (observed === 'printed') return { status: 'ready', spoolerCompletion: 'confirmed', jobId };
      if (observed === 'error' || observed === 'deleted') {
        return { status: 'failed', spoolerCompletion: 'failed', jobId, error: `Windows Spooler reported ${observed} for job ${jobId} on "${printerName}".` };
      }
      if (observed === 'not_found' || jobId === null) {
        return { status: 'submitted', spoolerCompletion: 'not_observable', jobId };
      }
      return { status: 'submitted', spoolerCompletion: 'spooling', jobId, lastObservedState: observed };
    } catch (_) {
      // Fall back to multi-call --find-job / --poll-job only if single-shot helper failed unexpectedly
    }
  }
  const deadline = Date.now() + timeoutMs;
  const findDeadline = Date.now() + Math.min(timeoutMs, 1500);
  let jobId = null;
  while (Date.now() < findDeadline && jobId === null) {
    try {
      const found = await runPrinterHelperJson(helperPath, ['--find-job', '--printer', printerName, '--document', documentName]);
      if (Number.isInteger(Number(found.job_id)) && Number(found.job_id) > 0) jobId = Number(found.job_id);
    } catch (error) {
      if (error.code === 'SPOOLER_QUERY_FAILED') break;
    }
    if (jobId === null) await new Promise(resolve => setTimeout(resolve, 250));
  }
  if (jobId === null) return { status: 'submitted', spoolerCompletion: 'not_observable', jobId: null };

  let observed = null;
  while (Date.now() < deadline) {
    const result = await runPrinterHelperJson(helperPath, ['--poll-job', '--printer', printerName, '--job-id', String(jobId)]);
    observed = readSpoolerState(result);
    onProgress?.({ step: 'spooler_status', state: observed, spooler_job_id: jobId });
    if (observed === 'printed') return { status: 'ready', spoolerCompletion: 'confirmed', jobId };
    if (observed === 'error' || observed === 'deleted') {
      return { status: 'failed', spoolerCompletion: 'failed', jobId, error: `Windows Spooler reported ${observed} for job ${jobId} on "${printerName}".` };
    }
    if (observed === 'not_found') return { status: 'submitted', spoolerCompletion: 'not_observable', jobId };
    await new Promise(resolve => setTimeout(resolve, 600));
  }
  return { status: 'submitted', spoolerCompletion: 'spooling', jobId, lastObservedState: observed };
}

async function observeSpoolerJobId(helperPath, printerName, jobId, { timeoutMs = 5000, onProgress = null } = {}) {
  const deadline = Date.now() + timeoutMs;
  let lastState = null;
  while (Date.now() < deadline) {
    const result = await runPrinterHelperJson(helperPath, ['--poll-job', '--printer', printerName, '--job-id', String(jobId)]);
    lastState = readSpoolerState(result);
    onProgress?.({ step: 'spooler_status', state: lastState, spooler_job_id: jobId });
    if (lastState === 'printed') return { status: 'ready', spoolerCompletion: 'confirmed', jobId };
    if (lastState === 'error' || lastState === 'deleted') {
      return { status: 'failed', spoolerCompletion: 'failed', jobId, error: `Windows Spooler reported ${lastState} for job ${jobId} on "${printerName}".` };
    }
    if (lastState === 'not_found') return { status: 'submitted', spoolerCompletion: 'not_observable', jobId };
    await new Promise(resolve => setTimeout(resolve, 600));
  }
  return { status: 'submitted', spoolerCompletion: 'spooling', jobId, lastObservedState: lastState };
}

function forceKillInteractiveProcesses(automation, sumatra) {
  try { automation?.kill('SIGKILL'); } catch (_) { try { automation?.kill(); } catch (_) {} }
  try { sumatra?.kill('SIGKILL'); } catch (_) { try { sumatra?.kill(); } catch (_) {} }
  if (process.platform === 'win32') {
    try {
      const tk = spawn('taskkill', ['/F', '/IM', 'SumatraPDF.exe', '/T'], { windowsHide: true, stdio: 'ignore' });
      tk.unref?.();
    } catch (_) {}
  }
}

function executeInteractiveSumatraPrint(filePath, mapping, printerName, resolvedExecutable, options = {}) {
  if (process.platform !== 'win32') {
    return Promise.reject(new PrintExecutionError('Interactive print automation is available only on Windows.', { code: 'INTERACTIVE_WINDOWS_REQUIRED' }));
  }
  const uiAutomationExe = resolveNativePrinterExecutable(options.nativePrinterPath, fs.existsSync);
  if (!uiAutomationExe) {
    return Promise.reject(new PrintExecutionError('The Windows UI Automation component is missing. Reinstall or rebuild the latest PrintNest Agent.', { code: 'INTERACTIVE_COMPONENT_MISSING' }));
  }

  const appDataDir = path.join(options.tempDirectory || os.tmpdir(), `printnest-sumatra-ui-${randomUUID()}`);
  fs.mkdirSync(appDataDir, { recursive: true });
  const safeCliArgs = (mapping.cliArgs || []).filter(arg => String(arg).toLowerCase() !== '-silent');
  const args = [
    '-appdata', appDataDir,
    '-new-window',
    ...safeCliArgs,
    '-print-dialog',
    '-exit-when-done',
    filePath
  ];
  const timeout = Math.min(Number(options.timeout) > 0 ? Number(options.timeout) : 45000, 45000);
  const uiAutomationTimeout = Math.min(Number(options.uiAutomationTimeoutMs) > 0 ? Number(options.uiAutomationTimeoutMs) : 15000, 15000);

  return new Promise((resolve, reject) => {
    let sumatra;
    let automation;
    let settled = false;
    let clickedPrint = false;
    let sumatraExit = null;
    let automationExit = null;
    let automationOut = '';
    let automationErr = '';
    let sumatraOut = '';
    let sumatraErr = '';
    const finish = (error, result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { fs.rmSync(appDataDir, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 }); } catch (_) {}
      if (error) reject(error); else resolve(result);
    };
    const maybeFinish = () => {
      if (automationExit === null) return;
      if (automationExit.code !== 0) {
        const uncertain = clickedPrint || (sumatraExit?.code === 0);
        forceKillInteractiveProcesses(automation, sumatra);
        let parsedErr = {};
        try {
          const lastJsonLine = `${automationOut}\n${automationErr}`.trim().split(/\r?\n/).filter(Boolean).at(-1) || '{}';
          parsedErr = JSON.parse(lastJsonLine);
        } catch (_) {}
        const errCode = parsedErr.error_code || parsedErr.code || 'UI_AUTOMATION_FAILED';
        finish(new PrintExecutionError(
          parsedErr.reason || parsedErr.error || automationErr.trim() || `Windows UI Automation could not confirm and submit the Sumatra Print dialog (exit ${automationExit.code ?? automationExit.signal ?? 'unknown'}).`,
          { code: errCode, error_code: errCode, stdout: `${automationOut}${sumatraOut}`, stderr: `${automationErr}${sumatraErr}`, submitted: uncertain }
        ));
        return;
      }
      try {
        const report = JSON.parse(automationOut.trim().split(/\r?\n/).filter(Boolean).at(-1) || '{}');
        clickedPrint = report.clicked_print === true;
      } catch (_) {}
      if (!clickedPrint) {
        forceKillInteractiveProcesses(automation, sumatra);
        finish(new PrintExecutionError('The PrintNest automation could not verify the Sumatra Print button. No print was submitted.', {
          code: 'PRINT_BUTTON_NOT_VERIFIED', error_code: 'PRINT_BUTTON_NOT_VERIFIED', stdout: automationOut, stderr: automationErr, submitted: false
        }));
        return;
      }
      if (sumatraExit) {
        if (sumatraExit.code !== 0) {
          finish(new PrintExecutionError(SUMATRA_EXIT_MESSAGES[sumatraExit.code] || `SumatraPDF exited with code ${sumatraExit.code ?? sumatraExit.signal ?? 'unknown'} after the print dialog was submitted.`, {
            code: sumatraExit.code ?? sumatraExit.signal ?? 'SUMATRA_EXIT', stdout: `${automationOut}${sumatraOut}`, stderr: `${automationErr}${sumatraErr}`, submitted: true
          }));
          return;
        }
        clearTimeout(timer);
        options.onSubmitted?.({ printer: printerName, processStarted: true, interactiveUi: true });
        void (async () => {
          const spool = await observeExactSpoolerJob(uiAutomationExe, printerName, path.basename(filePath), {
            timeoutMs: Number(options.spoolerTimeoutMs) > 0 ? Number(options.spoolerTimeoutMs) : 120000,
            onProgress: options.onProgress
          });
          if (spool.status === 'failed') {
            finish(new PrintExecutionError(spool.error, { code: 'SPOOLER_FAILED', stdout: `${automationOut}${sumatraOut}`, stderr: `${automationErr}${sumatraErr}`, submitted: true }));
            return;
          }
          finish(null, {
            success: true,
            status: spool.status,
            spoolerCompletion: spool.spoolerCompletion,
            spoolerJobId: spool.jobId || null,
            exitCode: sumatraExit.code,
            stdout: `${automationOut}${sumatraOut}`,
            stderr: `${automationErr}${sumatraErr}`,
            warnings: mapping.warnings,
            printer: printerName,
            executionMode: 'interactive'
          });
        })().catch(error => finish(error));
      }
    };

    const timer = setTimeout(() => {
      forceKillInteractiveProcesses(automation, sumatra);
      finish(new PrintExecutionError('Print dialog hung or timed out', {
        code: 'UI_HANG_TIMEOUT', error_code: 'UI_HANG_TIMEOUT', stdout: `${automationOut}${sumatraOut}`, stderr: `${automationErr}${sumatraErr}`, submitted: clickedPrint
      }));
    }, timeout);

    try {
      sumatra = spawn(resolvedExecutable, args, { windowsHide: false, stdio: ['ignore', 'pipe', 'pipe'] });
      sumatra.stdout?.setEncoding?.('utf8');
      sumatra.stderr?.setEncoding?.('utf8');
      sumatra.stdout?.on('data', chunk => { sumatraOut += chunk; });
      sumatra.stderr?.on('data', chunk => { sumatraErr += chunk; });
      sumatra.once('error', error => finish(new PrintExecutionError(`Could not open SumatraPDF for interactive printing: ${error.message}`, { code: error.code || 'SPAWN_FAILED', submitted: false, cause: error })));
      sumatra.once('close', (code, signal) => {
        sumatraExit = { code, signal };
        maybeFinish();
      });

      automation = spawn(uiAutomationExe, [
        '--automate-print-dialog', '--pid', String(sumatra.pid), '--printer', printerName,
        '--timeout', String(Math.max(5, Math.ceil(uiAutomationTimeout / 1000)))
      ], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      automation.stdout?.setEncoding?.('utf8');
      automation.stderr?.setEncoding?.('utf8');
      automation.stdout?.on('data', chunk => {
        automationOut += chunk;
        if (automationOut.length > 8192) automationOut = automationOut.slice(-8192);
        for (const line of String(chunk).split(/\r?\n/).filter(Boolean)) {
          try {
            const record = JSON.parse(line);
            if (record.step) options.onProgress?.({ step: record.step, ok: record.ok === true });
          } catch {}
        }
      });
      automation.stderr?.on('data', chunk => {
        automationErr += chunk;
        if (automationErr.length > 8192) automationErr = automationErr.slice(-8192);
      });
      automation.once('error', error => finish(new PrintExecutionError(`Windows UI Automation could not start: ${error.message}`, { code: error.code || 'UI_AUTOMATION_START_FAILED', submitted: false, cause: error })));
      automation.once('close', (code, signal) => {
        automationExit = { code, signal };
        try { clickedPrint = JSON.parse(automationOut.trim().split(/\r?\n/).filter(Boolean).at(-1) || '{}').clicked_print === true; } catch (_) {}
        maybeFinish();
      });
    } catch (error) {
      finish(new PrintExecutionError(`Could not start interactive printing: ${error.message}`, { code: error.code || 'SPAWN_FAILED', submitted: false, cause: error }));
    }
  });
}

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
  const helperExe = (spawnProcess === spawn && process.platform === 'win32' && !printerCapabilities?.is_virtual)
    ? resolveNativePrinterExecutable(options.nativePrinterPath, pathExists)
    : null;
  const nativePrinterExe = options.engine !== 'sumatra' ? helperExe : null;
  if (!nativePrinterExe) {
    try { resolvedExecutable = resolveExecutable(sumatraPath, pathExists); }
    catch (error) {
      throw new PrintExecutionError(error.message, { code: 'SUMATRA_NOT_FOUND', submitted: false, cause: error });
    }
  }
  if (options.interactiveUi === true) {
    if (nativePrinterExe) {
      // Interactive mode uses Sumatra's documented print dialog. Keep the
      // native silent path isolated so the selected mode is never ignored.
      try { resolvedExecutable = resolveExecutable(sumatraPath, pathExists); }
      catch (error) { throw new PrintExecutionError(error.message, { code: 'SUMATRA_NOT_FOUND', submitted: false, cause: error }); }
      return executeInteractiveSumatraPrint(filePath, mapping, printerName, resolvedExecutable, options);
    }
    return executeInteractiveSumatraPrint(filePath, mapping, printerName, resolvedExecutable, options);
  }
  const args = nativePrinterExe
    ? [...mapping.nativeArgs, '--file', filePath, ...(options.outputFile ? ['--output-file', options.outputFile] : [])]
    : [...mapping.cliArgs, filePath];

  const runPsConfig = (script, psTimeoutMs = 10000) => new Promise((resolvePs) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      windowsHide: true,
      timeout: psTimeoutMs
    }, (error, stdout, stderr) => {
      resolvePs({
        ok: !error,
        stdout: String(stdout || '').trim(),
        stderr: String(stderr || '').trim(),
        error: error ? `${error.message}${error.killed ? ' (timed out)' : ''}` : null
      });
    });
  });

  const applyDriverConfig = async () => {
    if (process.platform !== 'win32' || spawnProcess !== spawn || !printerName) return null;
    const targetSides = ['double', 'double_long', 'double_short'].includes(mapping.summary.sides)
      ? mapping.summary.sides
      : 'single';
    const targetDuplex = targetSides === 'double_short'
      ? 'TwoSidedShortEdge'
      : (targetSides === 'single' ? 'OneSided' : 'TwoSidedLongEdge');
    const targetColorStr = mapping.summary.color === 'color' ? 'color' : 'bw';
    const targetColor = targetColorStr === 'color' ? '$true' : '$false';
    const targetCollate = printConfig.collate === false ? '$false' : '$true';
    const rawPaper = String(mapping.summary.paperSize || 'A4').trim();
    const safePaper = /^(A3|A4|A5|Letter|Legal|Tabloid|Ledger)$/i.test(rawPaper) ? rawPaper : '';
    const rawTray = String(mapping.summary.tray || '').trim();
    const isAutoTray = ['', 'auto', 'automatic', 'default', 'any', 'printer_auto'].includes(rawTray.toLowerCase());
    const safeTray = (!isAutoTray && /^[A-Za-z0-9 _.-]{1,64}$/.test(rawTray)) ? rawTray.replace(/'/g, "''") : '';

    if (helperExe) {
      try {
        const nativeCfgArgs = [
          '--apply-driver-config',
          '--printer', printerName,
          '--sides', targetSides,
          '--color', targetColorStr,
          '--collate', printConfig.collate === false ? 'false' : 'true',
          ...(safePaper ? ['--paper', safePaper] : []),
          ...(!isAutoTray && rawTray ? ['--tray', rawTray] : [])
        ];
        const parsed = await runPrinterHelperJson(helperExe, nativeCfgArgs, 4000);
        if (Array.isArray(parsed?.warnings)) {
          for (const w of parsed.warnings) mapping.warnings.push(w);
        }
        let colorApplied = parsed?.color_applied === true
          && (parsed?.dm_color_matches !== false || parsed?.wmi_color_applied === true);
        let origColorPs = null;
        // If Windows driver PrintTicket or DEVMODE/Config.Color does not match requested color mode, enforce Set-PrintConfiguration -Color directly.
        if (!parsed?.blockedOffline && !colorApplied) {
          try {
            const colorScript = [
              "$ErrorActionPreference = 'Stop'",
              `$p = '${printerName.replace(/'/g, "''")}'`,
              '$orig = Get-PrintConfiguration -PrinterName $p',
              '$origColor = [bool]$orig.Color',
              `if ($origColor -ne ${targetColor}) { Set-PrintConfiguration -PrinterName $p -Color ${targetColor} | Out-Null }`,
              `$afterColor = [bool](Get-PrintConfiguration -PrinterName $p).Color`,
              `@{ origColor = $origColor; changedColor = ($origColor -ne ${targetColor}); colorApplied = ($afterColor -eq ${targetColor}) } | ConvertTo-Json -Compress`
            ].join('; ');
            const psRes = await runPsConfig(colorScript, 10000);
            const psParsed = psRes.stdout ? JSON.parse(psRes.stdout) : null;
            if (psParsed?.colorApplied) {
              colorApplied = true;
              console.log(`[PrintEngine] Driver color forced to ${targetColorStr} on "${printerName}" (changed=${Boolean(psParsed.changedColor)}).`);
            } else {
              console.warn(`[PrintEngine] Driver color switch to ${targetColorStr} on "${printerName}" did not confirm (${psRes.error || psRes.stderr || 'unknown'}).`);
            }
            if (psParsed?.changedColor) origColorPs = psParsed.origColor;
          } catch (psErr) {
            console.warn(`[PrintEngine] Driver color PowerShell fallback failed on "${printerName}": ${psErr?.message || psErr}`);
            // Fall through gracefully; --pdf-to-gray fallback handles unswitchable color drivers
          }
        }
        return { ...parsed, usedNative: true, colorApplied, origColorPs };
      } catch (_) {
        // Fall through to PowerShell fallback below
      }
    }

    const escaped = printerName.replace(/'/g, "''");
    const script = [
      "$ErrorActionPreference = 'Stop'",
      `$p = '${escaped}'`,
      '$existingJobs = @(); try { $existingJobs = @(Get-PrintJob -PrinterName $p | Select-Object -ExpandProperty ID) } catch {}',
      '$warnings = @()',
      '$orig = $null; try { $orig = Get-PrintConfiguration -PrinterName $p } catch {}',
      'if ($orig) {',
      '  $saved = @{ origDuplex = [string]$orig.DuplexingMode; origColor = [bool]$orig.Color; origCollate = [bool]$orig.Collate; origPaper = [string]$orig.PaperSize; existingJobs = $existingJobs }',
      `  try { if ([string]$orig.DuplexingMode -ne '${targetDuplex}') { Set-PrintConfiguration -PrinterName $p -DuplexingMode '${targetDuplex}' | Out-Null } } catch { $warnings += "Duplex DEVMODE skipped: $($_.Exception.Message)" }`,
      `  try { $ptApplied = $false; if ($orig.PrintTicketXML) { [xml]$xml = $orig.PrintTicketXML; $dNode = $xml.SelectSingleNode('//*[local-name()="Feature" and (contains(@name,"JobDuplexAllDocumentsContiguously") or contains(@name,"Duplex"))]/*[local-name()="Option"]'); if ($dNode) { $dNode.SetAttribute("name", "psk:${targetDuplex}"); Set-PrintConfiguration -PrinterName $p -PrintTicketXml $xml.OuterXml -ErrorAction Stop | Out-Null; $ptApplied = $true } }; if (-not $ptApplied) { Add-Type -AssemblyName ReachFramework -ErrorAction SilentlyContinue; Add-Type -AssemblyName System.Printing -ErrorAction SilentlyContinue; $srv = New-Object System.Printing.LocalPrintServer; $q = $srv.GetPrintQueue($p); $t = $q.UserPrintTicket; if ($null -eq $t) { $t = New-Object System.Printing.PrintTicket }; $t.Duplexing = [System.Printing.Duplexing]::'${targetDuplex}'; $q.UserPrintTicket = $t; $q.Commit() } } catch {}`,
      `  try { if ([bool]$orig.Color -ne ${targetColor}) { Set-PrintConfiguration -PrinterName $p -Color ${targetColor} | Out-Null } } catch { $warnings += "Color DEVMODE skipped: $($_.Exception.Message)" }`,
      `  try { if ([bool]$orig.Collate -ne ${targetCollate}) { Set-PrintConfiguration -PrinterName $p -Collate ${targetCollate} | Out-Null } } catch { $warnings += "Collate DEVMODE skipped: $($_.Exception.Message)" }`,
      safePaper ? `  try { if ([string]$orig.PaperSize -ne '${safePaper}') { Set-PrintConfiguration -PrinterName $p -PaperSize '${safePaper}' | Out-Null } } catch { $warnings += "PaperSize DEVMODE skipped: $($_.Exception.Message)" }` : '',
      safeTray ? `  try { Set-PrintConfiguration -PrinterName $p -PaperSource '${safeTray}' | Out-Null } catch { $warnings += "PaperSource '${safeTray}' rejected by driver; falling back to default tray." }` : '',
      '  $saved.warnings = $warnings',
      '  $saved | ConvertTo-Json -Compress',
      '} else {',
      '  @{ existingJobs = $existingJobs; warnings = $warnings } | ConvertTo-Json -Compress',
      '}'
    ].filter(Boolean).join('; ');
    try {
      const res = await runPsConfig(script);
      const parsed = res.stdout ? JSON.parse(res.stdout) : null;
      if (Array.isArray(parsed?.warnings)) {
        for (const w of parsed.warnings) mapping.warnings.push(w);
      }
      return parsed;
    } catch {
      return null;
    }
  };

  const restoreDriverConfig = async (saved) => {
    if (process.platform !== 'win32' || spawnProcess !== spawn || !printerName || !saved) return;
    if (saved.usedNative) {
      if ((saved.changed || saved.dm_color_changed || saved.wmi_color_changed) && helperExe) {
        const restoreArgs = ['--restore-driver-config', '--printer', printerName];
        if (saved.changed && saved.origXmlB64) {
          restoreArgs.push('--orig-xml-b64', saved.origXmlB64);
        }
        if (saved.dm_color_changed && saved.orig_dm_color > 0) {
          restoreArgs.push('--orig-dm-color', String(saved.orig_dm_color));
        }
        if (saved.wmi_color_changed && typeof saved.orig_wmi_color === 'boolean') {
          restoreArgs.push('--orig-wmi-color', saved.orig_wmi_color ? 'true' : 'false');
        }
        await runPrinterHelperJson(helperExe, restoreArgs, 4000).catch(() => {});
      }
      if (typeof saved.origColorPs === 'boolean') {
        const escaped = printerName.replace(/'/g, "''");
        await runPsConfig(`$ErrorActionPreference = 'SilentlyContinue'; try { Set-PrintConfiguration -PrinterName '${escaped}' -Color ${saved.origColorPs ? '$true' : '$false'} | Out-Null } catch {}`).catch(() => {});
      }
      return;
    }
    const escaped = printerName.replace(/'/g, "''");
    const cmds = ["$ErrorActionPreference = 'SilentlyContinue'", `$p = '${escaped}'`];
    if (saved.origDuplex && /^(OneSided|TwoSidedLongEdge|TwoSidedShortEdge)$/.test(saved.origDuplex)) {
      cmds.push(`try { Set-PrintConfiguration -PrinterName $p -DuplexingMode '${saved.origDuplex}' | Out-Null } catch {}`);
    }
    if (typeof saved.origColor === 'boolean') {
      cmds.push(`try { Set-PrintConfiguration -PrinterName $p -Color ${saved.origColor ? '$true' : '$false'} | Out-Null } catch {}`);
    }
    if (typeof saved.origCollate === 'boolean') {
      cmds.push(`try { Set-PrintConfiguration -PrinterName $p -Collate ${saved.origCollate ? '$true' : '$false'} | Out-Null } catch {}`);
    }
    if (saved.origPaper && /^[A-Za-z0-9]+$/.test(saved.origPaper)) {
      cmds.push(`try { Set-PrintConfiguration -PrinterName $p -PaperSize '${saved.origPaper}' | Out-Null } catch {}`);
    }
    if (cmds.length > 2) await runPsConfig(cmds.join('; ')).catch(() => {});
  };

  return withPrinterLock(printerName, () => new Promise((resolve, reject) => {
    let child;
    let spawned = false;
    let settled = false;
    let stdout = '';
    let stderr = '';
    let timer = null;
    let savedDriverConfig = null;
    let sumatraRotatedPath = null;
    let grayFallbackPath = null;
    let sumatraAppDataDir = null;
    const finish = async (handler, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (sumatraRotatedPath && fs.existsSync(sumatraRotatedPath)) {
        try { fs.unlinkSync(sumatraRotatedPath); } catch (_) {}
      }
      if (grayFallbackPath && fs.existsSync(grayFallbackPath)) {
        try { fs.unlinkSync(grayFallbackPath); } catch (_) {}
      }
      if (sumatraAppDataDir && fs.existsSync(sumatraAppDataDir)) {
        try { fs.rmSync(sumatraAppDataDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 }); } catch (_) {}
      }
      if (savedDriverConfig && !savedDriverConfig.blockedOffline) {
        await Promise.race([
          restoreDriverConfig(savedDriverConfig).catch(() => {}),
          new Promise((r) => setTimeout(r, 12000))
        ]);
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

    const isBwRequested = mapping.summary.color !== 'color';
    try {
      if (
        isBwRequested &&
        !nativePrinterExe &&
        !options.nativeGrayAttempted &&
        spawnProcess === spawn &&
        process.platform === 'win32' &&
        options.bwGrayFallbackPath &&
        helperExe
      ) {
        const grayRes = await convertPdfToGrayscaleNative(filePath, options.bwGrayFallbackPath, helperExe);
        if (grayRes.converted) {
          grayFallbackPath = grayRes.path;
        }
      }
    } catch (_) {}

    const targetBinary = nativePrinterExe || resolvedExecutable;
    let spawnArgs = grayFallbackPath
      ? args.map((arg, idx) => (idx === args.length - 1 && arg === filePath ? grayFallbackPath : arg))
      : args;
    const activeInputPath = grayFallbackPath || filePath;
    if (
      !nativePrinterExe &&
      spawnProcess === spawn &&
      process.platform === 'win32' &&
      !printerCapabilities?.is_virtual &&
      !options.outputFile &&
      mapping.summary.orientation === 'landscape'
    ) {
      try {
        const rotCandidate = path.join(path.dirname(filePath), `${path.basename(filePath, path.extname(filePath))}_${randomUUID()}_rot.pdf`);
        const rotated = await rotateLandscapePdfToPortraitSheet(activeInputPath, rotCandidate);
        if (rotated) {
          sumatraRotatedPath = rotCandidate;
          spawnArgs = spawnArgs.map((arg, idx) => {
            if (idx === spawnArgs.length - 1 && arg === activeInputPath) return rotCandidate;
            if (idx > 0 && spawnArgs[idx - 1] === '-print-settings') {
              const tokens = arg.split(',').filter(Boolean).map(tok => (tok === 'landscape' ? 'portrait' : tok));
              if (!tokens.includes('disable-auto-rotation')) tokens.push('disable-auto-rotation');
              return tokens.join(',');
            }
            return arg;
          });
        }
      } catch (_) {
        // Fall back to original filePath + driver landscape if rotation fails
      }
    }
    if (!nativePrinterExe && spawnProcess === spawn && process.platform === 'win32' && !options.outputFile) {
      try {
        sumatraAppDataDir = path.join(options.tempDirectory || os.tmpdir(), `pn-sumatra-${randomUUID()}`);
        fs.mkdirSync(sumatraAppDataDir, { recursive: true });
        spawnArgs = ['-appdata', sumatraAppDataDir, ...spawnArgs];
      } catch (_) {
        sumatraAppDataDir = null;
      }
    }
      try { child = spawnProcess(targetBinary, spawnArgs, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); }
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
            let nativeResponse = {};
            if (nativePrinterExe) {
              try { nativeResponse = JSON.parse(stdout.trim().split(/\r?\n/).filter(Boolean).at(-1) || '{}'); } catch {}
            }
            let spool;
            if (printerCapabilities?.is_virtual) {
              spool = { status: 'submitted', spoolerCompletion: 'not_observable', error: null, jobId: null };
            } else if (nativePrinterExe) {
              const spoolJobIds = Array.isArray(nativeResponse.spooler_job_ids) ? nativeResponse.spooler_job_ids.map(Number).filter(id => Number.isInteger(id) && id > 0) : [];
              if (!spoolJobIds.length) {
                spool = { status: 'submitted', spoolerCompletion: 'not_observable', error: null, jobId: null };
              } else {
                spool = { status: 'ready', spoolerCompletion: 'confirmed', error: null, jobId: null };
                for (const jobId of spoolJobIds) {
                  const observed = await observeSpoolerJobId(nativePrinterExe, printerName, jobId, {
                    timeoutMs: Number(options.spoolerTimeoutMs) > 0 ? Number(options.spoolerTimeoutMs) : 5000,
                    onProgress: options.onProgress
                  });
                  spool = observed;
                  if (spool.status === 'failed' || spool.spoolerCompletion !== 'confirmed') break;
                }
              }
            } else if (process.platform !== 'win32' || spawnProcess !== spawn) {
              spool = { status: 'submitted', spoolerCompletion: 'not_observable', error: null, jobId: null };
            } else {
              spool = await observeExactSpoolerJob(options.nativePrinterPath || helperExe, printerName, path.basename(sumatraRotatedPath || grayFallbackPath || filePath), {
                timeoutMs: Number(options.spoolerTimeoutMs) > 0 ? Number(options.spoolerTimeoutMs) : 800,
                onProgress: options.onProgress
              });
            }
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
              spoolerJobId: spool.jobId || null,
              exitCode: code,
              signal: signal || null,
              stdout,
              stderr,
              warnings: [...mapping.warnings, ...(Array.isArray(nativeResponse.warnings) ? nativeResponse.warnings : []), ...(spool.warnings || [])],
              settingsFallback: nativeResponse.settings_fallback === true,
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
        try { child.kill('SIGKILL'); } catch (_) {
          try { child.kill(); } catch (_) {}
        }
        void finish(reject, new PrintExecutionError(`SumatraPDF timed out after ${timeout} ms.`, {
          code: 'TIMEOUT', stdout, stderr, submitted: spawned
        }));
      }, timeout);
    })();
  }));
}

/** Applies N-up/margins/custom scale in a temporary PDF, converts to grayscale if requested and Ghostscript is available, then invokes Sumatra. */
export async function printPdfWithSettings(filePath, printConfig = {}, options = {}) {
  const ext = path.extname(filePath);
  const baseDir = options.tempDirectory || path.dirname(filePath);
  const preparedPath = path.join(baseDir, `${path.basename(filePath, ext)}_${randomUUID()}_layout.pdf`);
  const grayPath = path.join(baseDir, `${path.basename(filePath, ext)}_${randomUUID()}_gray.pdf`);
  let prepared;
  let grayGenerated = false;
  try {
    prepared = await preparePrintPdf(filePath, preparedPath, printConfig);
    let finalPrintPath = prepared.path;
    const isBw = ['bw', 'black_and_white', 'monochrome'].includes(String(printConfig.color_mode || 'bw').toLowerCase());
    let nativeGrayAttempted = false;
    if (isBw && (!options.mockSpooler || options.forceNativeGrayscale) && (!options.spawnProcess || options.forceNativeGrayscale)) {
      let grayRes = { converted: false, path: prepared.path };
      let gsFailureReason = null;
      let nativeFailureReason = null;

      try {
        grayRes = await convertPdfToGrayscale(prepared.path, grayPath);
        if (grayRes.converted) {
          console.log(`[PrintEngine] B&W grayscale conversion succeeded via Ghostscript -> ${path.basename(grayRes.path)}`);
        } else {
          gsFailureReason = 'Ghostscript unavailable or returned converted:false';
        }
      } catch (gsErr) {
        gsFailureReason = gsErr?.message || String(gsErr);
        grayRes = { converted: false, path: prepared.path };
      }

      if (!grayRes.converted) {
        nativeGrayAttempted = true;
        try {
          const nativeHelper = resolveNativePrinterExecutable(options.nativePrinterPath);
          if (!nativeHelper) {
            nativeFailureReason = 'PrintNestPrinter.exe helper executable not found';
          } else {
            grayRes = await convertPdfToGrayscaleNative(prepared.path, grayPath, nativeHelper);
            if (grayRes.converted) {
              console.log(`[PrintEngine] B&W grayscale conversion succeeded via PrintNestPrinter --pdf-to-gray -> ${path.basename(grayRes.path)}`);
            } else {
              nativeFailureReason = grayRes.error || 'PrintNestPrinter --pdf-to-gray returned converted:false';
            }
          }
        } catch (nativeErr) {
          nativeFailureReason = nativeErr?.message || String(nativeErr);
          grayRes = { converted: false, path: prepared.path };
        }
      }

      if (grayRes.converted) {
        finalPrintPath = grayRes.path;
        grayGenerated = true;
      } else {
        const failureReason = `Ghostscript: ${gsFailureReason || 'failed'}; Native: ${nativeFailureReason || 'failed'}`;
        console.warn(`[PrintEngine] B&W grayscale conversion unavailable (${failureReason}); relying on driver monochrome configuration.`);
      }
    }
    const execOpts = {
      ...options,
      layoutApplied: prepared.layoutApplied,
      pageRangeApplied: prepared.pageRangeApplied,
      nativeGrayAttempted,
      ...(isBw && !grayGenerated ? { bwGrayFallbackPath: grayPath } : {})
    };
    try {
      return await executeSumatraPrint(finalPrintPath, printConfig, execOpts);
    } catch (nativeErr) {
      // If PrintNestPrinter.exe failed before submitting to Windows spooler (e.g., WinRT/COM issue on older Windows),
      // fall back automatically to SumatraPDF.exe when no blocking offline/policy error occurred.
      const isDriverOrPolicyBlock = ['PRINTER_WORK_OFFLINE', 'SPOOLER_FAILED', 'SUMATRA_NOT_FOUND', 'ENCRYPTED_PDF_NOT_SUPPORTED', 'GRAYSCALE_FAILED'].includes(nativeErr?.code)
        || /does not support|not supported|not installed|offline|password-protected/i.test(nativeErr?.message || '');
      if (!execOpts.engine && !nativeErr?.submitted && !isDriverOrPolicyBlock && process.platform === 'win32' && !options.mockSpooler && !options.outputFile) {
        return await executeSumatraPrint(finalPrintPath, printConfig, { ...execOpts, engine: 'sumatra' });
      }
      throw nativeErr;
    }
  } finally {
    if (prepared?.generated && fs.existsSync(prepared.path)) {
      try { fs.unlinkSync(prepared.path); } catch (_) { /* best-effort cleanup of generated temporary output */ }
    }
    if (grayGenerated && fs.existsSync(grayPath)) {
      try { fs.unlinkSync(grayPath); } catch (_) { /* best-effort cleanup of temporary grayscale output */ }
    }
  }
}
