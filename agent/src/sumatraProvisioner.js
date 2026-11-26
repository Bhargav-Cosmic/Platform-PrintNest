import fs from 'fs';
import path from 'path';
import os from 'os';
import https from 'https';
import http from 'http';
import crypto from 'crypto';
import { execFile } from 'child_process';
import { PDFDocument } from 'pdf-lib';

export const SUMATRA_VERSION = '3.6.1';
export const SUMATRA_ARCHIVE_NAME = `SumatraPDF-${SUMATRA_VERSION}-64.zip`;
export const SUMATRA_ARCHIVE_URL = `https://www.sumatrapdfreader.org/dl/rel/${SUMATRA_VERSION}/${SUMATRA_ARCHIVE_NAME}`;
export const SUMATRA_ARCHIVE_SHA256 = '98b33a518d42986856d225064b0cd2d3643ecf78cbf84ab873d26cc51877a544';
export const SUMATRA_EXECUTABLE_SHA256 = '719f689b34f47be8ca105ce8484948474dafde0e106bab599e4a89326070c3d0';
export const MIN_REQUIRED_DISK_BYTES = 50 * 1024 * 1024; // 50 MB

export function resolvePowerShellExe() {
  const winDir = process.env.WINDIR || process.env.SystemRoot || 'C:\\Windows';
  const full = path.join(winDir, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return fs.existsSync(full) ? full : 'powershell.exe';
}

export function getDefaultSumatraTargetPath(agentHome) {
  const baseDir = agentHome
    || process.env.PRINTNEST_AGENT_HOME
    || (process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Programs', 'PrintNest Agent') : path.dirname(process.execPath));
  return path.join(baseDir, 'tools', 'SumatraPDF', 'SumatraPDF.exe');
}

export function findCandidateSumatraPaths(configuredPath = '', agentHome = '') {
  const home = agentHome || process.env.PRINTNEST_AGENT_HOME || path.dirname(process.execPath);
  const candidates = [];

  // Only treat configuredPath as a path if it is explicit (not bare "SumatraPDF.exe" relying on PATH)
  if (configuredPath && typeof configuredPath === 'string') {
    const trimmed = configuredPath.trim();
    if (trimmed && !/^sumatrapdf(?:\.exe)?$/i.test(trimmed)) {
      candidates.push(path.isAbsolute(trimmed) ? trimmed : path.resolve(home, trimmed));
    }
  }

  const localAppData = process.env.LOCALAPPDATA || '';
  const programFiles = process.env.ProgramFiles || '';
  const programFilesX86 = process.env['ProgramFiles(x86)'] || '';
  const programData = process.env.ProgramData || '';

  const known = [
    path.join(home, 'tools', 'SumatraPDF', 'SumatraPDF.exe'),
    path.join(home, 'tools', 'SumatraPDF.exe'),
    path.join(home, 'SumatraPDF.exe'),
    localAppData && path.join(localAppData, 'Programs', 'PrintNest Agent', 'tools', 'SumatraPDF', 'SumatraPDF.exe'),
    localAppData && path.join(localAppData, 'Programs', 'PrintNest Agent', 'tools', 'SumatraPDF.exe'),
    localAppData && path.join(localAppData, 'SumatraPDF', 'SumatraPDF.exe'),
    localAppData && path.join(localAppData, 'Programs', 'SumatraPDF', 'SumatraPDF.exe'),
    programFiles && path.join(programFiles, 'SumatraPDF', 'SumatraPDF.exe'),
    programFiles && path.join(programFiles, 'PrintNest Agent', 'tools', 'SumatraPDF', 'SumatraPDF.exe'),
    programFiles && path.join(programFiles, 'PrintNest Agent', 'tools', 'SumatraPDF.exe'),
    programFilesX86 && path.join(programFilesX86, 'SumatraPDF', 'SumatraPDF.exe'),
    programData && path.join(programData, 'chocolatey', 'bin', 'SumatraPDF.exe')
  ].filter(Boolean);

  for (const p of known) {
    const resolved = path.resolve(p);
    if (!candidates.includes(resolved)) candidates.push(resolved);
  }
  return candidates;
}

export function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  const data = fs.readFileSync(filePath);
  hash.update(data);
  return hash.digest('hex').toLowerCase();
}

export function hasPeHeader(filePath) {
  try {
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(2);
    try {
      const bytesRead = fs.readSync(fd, buf, 0, 2, 0);
      return bytesRead === 2 && buf[0] === 0x4d && buf[1] === 0x5a; // "MZ"
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return false;
  }
}

export function verifyAuthenticodeSignature(filePath) {
  if (process.platform !== 'win32') {
    return Promise.resolve({ valid: true, status: 'NonWindowsSkipped' });
  }
  const escaped = String(filePath).replace(/'/g, "''");
  return new Promise((resolve) => {
    execFile(
      resolvePowerShellExe(),
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `$sig = Get-AuthenticodeSignature -LiteralPath '${escaped}'; $ver = (Get-Item -LiteralPath '${escaped}').VersionInfo.ProductVersion; @{ status = [string]$sig.Status; subject = [string]$sig.SignerCertificate.Subject; version = [string]$ver } | ConvertTo-Json -Compress`
      ],
      { windowsHide: true, timeout: 10000 },
      (err, stdout) => {
        if (err) {
          return resolve({ valid: false, status: 'Error', error: err.message });
        }
        try {
          const parsed = JSON.parse(String(stdout || '').trim() || '{}');
          return resolve({
            valid: parsed.status === 'Valid',
            status: parsed.status || 'Unknown',
            subject: parsed.subject || '',
            version: parsed.version || ''
          });
        } catch (parseErr) {
          return resolve({ valid: false, status: 'ParseError', error: parseErr.message });
        }
      }
    );
  });
}

export async function validateSumatraBinary(exePath, { requirePinnedHash = false, checkSignature = verifyAuthenticodeSignature } = {}) {
  if (!exePath || !fs.existsSync(exePath)) {
    return { valid: false, code: 'MISSING', error: `SumatraPDF executable not found at "${exePath}".` };
  }
  let stat;
  try {
    stat = fs.statSync(exePath);
  } catch (err) {
    return { valid: false, code: 'ACCESS_ERROR', error: `Cannot access SumatraPDF executable (${err.code || err.message}). Antivirus may have quarantined it.` };
  }
  if (!stat.isFile() || stat.size < 1024 * 1024) {
    return { valid: false, code: 'CORRUPT_OR_QUARANTINED', error: `SumatraPDF binary at "${exePath}" is incomplete or corrupted (${stat.size} bytes).` };
  }
  if (!hasPeHeader(exePath)) {
    return { valid: false, code: 'INVALID_BINARY', error: `File at "${exePath}" is not a valid Windows executable.` };
  }

  let sha256 = '';
  try {
    sha256 = sha256File(exePath);
  } catch (err) {
    return { valid: false, code: 'READ_ERROR', error: `Unable to read SumatraPDF binary (${err.code || err.message}).` };
  }

  if (requirePinnedHash && sha256 !== SUMATRA_EXECUTABLE_SHA256) {
    return {
      valid: false,
      code: 'HASH_MISMATCH',
      sha256,
      error: `SumatraPDF binary hash (${sha256}) does not match pinned official v${SUMATRA_VERSION} (${SUMATRA_EXECUTABLE_SHA256}).`
    };
  }

  const sig = await checkSignature(exePath);
  if (sha256 !== SUMATRA_EXECUTABLE_SHA256 && !sig.valid && process.platform === 'win32') {
    return {
      valid: false,
      code: 'SIGNATURE_INVALID',
      sha256,
      signatureStatus: sig.status,
      error: `SumatraPDF executable at "${exePath}" failed digital signature verification (${sig.status}).`
    };
  }

  const version = sig.version || (sha256 === SUMATRA_EXECUTABLE_SHA256 ? SUMATRA_VERSION : 'unknown');
  return {
    valid: true,
    executablePath: path.resolve(exePath),
    version,
    sha256,
    sizeBytes: stat.size,
    signatureValid: Boolean(sig.valid || sha256 === SUMATRA_EXECUTABLE_SHA256),
    signatureStatus: sig.status || 'Verified'
  };
}

export async function verifySumatraExecution(exePath, { execFn = execFile, validatePdf = true } = {}) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'printnest-sumatra-probe-'));
  const probePdfPath = path.join(tmpDir, 'health-probe.pdf');
  try {
    if (validatePdf) {
      const doc = await PDFDocument.create();
      const page = doc.addPage([200, 200]);
      page.drawText('PrintNest SumatraPDF Health Probe');
      const bytes = await doc.save();
      fs.writeFileSync(probePdfPath, bytes);
      const loaded = await PDFDocument.load(fs.readFileSync(probePdfPath));
      if (loaded.getPageCount() < 1) {
        return { status: 'FAIL', pdfVerified: false, error: 'Test PDF validation produced 0 pages.' };
      }
    }

    if (process.platform !== 'win32' && execFn === execFile) {
      return { status: 'UNKNOWN', pdfVerified: true, error: 'Non-Windows environment cannot run SumatraPDF.exe directly.' };
    }

    const result = await new Promise((resolve) => {
      execFn(
        exePath,
        ['-silent', '-appdata', tmpDir, '-exit-when-done', '-print-to', '__PRINTNEST_HEALTH_PROBE__', probePdfPath],
        { windowsHide: true, timeout: 10000 },
        (err, stdout = '', stderr = '') => {
          if (err && err.killed) {
            return resolve({ status: 'FAIL', pdfVerified: true, error: 'SumatraPDF health probe timed out.' });
          }
          if (err && ['ENOENT', 'EACCES', 'EPERM'].includes(err.code)) {
            return resolve({
              status: 'FAIL',
              pdfVerified: true,
              error: `SumatraPDF could not be executed (${err.code}). Antivirus or Windows SmartScreen/AppLocker may be blocking "${exePath}".`
            });
          }
          const exitCode = err ? (typeof err.code === 'number' ? err.code : 1) : 0;
          // Exit code 1 or 4 is expected when targeting the non-existent probe queue; confirms process launched & processed flags cleanly.
          if ([0, 1, 4].includes(exitCode)) {
            return resolve({
              status: 'PASS',
              pdfVerified: true,
              exitCode,
              stdout: String(stdout || '').trim(),
              stderr: String(stderr || '').trim()
            });
          }
          return resolve({
            status: 'FAIL',
            pdfVerified: true,
            exitCode,
            error: `SumatraPDF health probe exited unexpectedly with code ${exitCode}. ${String(stderr || '').trim()}`.trim()
          });
        }
      );
    });
    return result;
  } catch (err) {
    return { status: 'FAIL', pdfVerified: false, error: err.message };
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
  }
}

export function checkDiskSpaceBytes(targetDir) {
  try {
    fs.mkdirSync(targetDir, { recursive: true });
    if (typeof fs.statfsSync === 'function') {
      const statfs = fs.statfsSync(targetDir);
      return Number(statfs.bavail) * Number(statfs.bsize);
    }
  } catch (_) {}
  return null;
}

export function downloadFileWithRetries(url, destPath, { maxRetries = 3, timeoutMs = 45000, logger = console } = {}) {
  const attemptDownload = (currentUrl, redirectsLeft = 5) => new Promise((resolve, reject) => {
    const client = currentUrl.startsWith('https://') ? https : http;
    const tempFile = `${destPath}.part`;
    let settled = false;
    const fail = (err, resObj, streamObj) => {
      if (settled) return;
      settled = true;
      resObj?.destroy();
      streamObj?.destroy();
      try { if (fs.existsSync(tempFile)) fs.unlinkSync(tempFile); } catch (_) {}
      reject(err);
    };

    const req = client.get(currentUrl, { headers: { 'User-Agent': 'PrintNest-Agent-Provisioner/1.1' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirectsLeft > 0) {
        const nextUrl = new URL(res.headers.location, currentUrl).toString();
        res.resume();
        settled = true;
        return attemptDownload(nextUrl, redirectsLeft - 1).then(resolve, reject);
      }
      if (res.statusCode !== 200) {
        res.resume();
        return fail(new Error(`HTTP ${res.statusCode} downloading SumatraPDF`), res, null);
      }
      const stream = fs.createWriteStream(tempFile);
      res.pipe(stream);
      stream.on('finish', () => {
        stream.close(() => {
          if (settled) return;
          settled = true;
          try {
            fs.renameSync(tempFile, destPath);
            resolve(destPath);
          } catch (renameErr) {
            reject(renameErr);
          }
        });
      });
      stream.on('error', (err) => fail(err, res, stream));
      res.on('error', (err) => fail(err, res, stream));
    });

    req.setTimeout(timeoutMs, () => req.destroy(new Error(`Download timed out after ${timeoutMs}ms`)));
    req.on('error', (err) => fail(err, null, null));
  });

  return (async () => {
    let lastErr;
    for (let attempt = 1; attempt <= maxRetries; attempt += 1) {
      try {
        return await attemptDownload(url);
      } catch (err) {
        lastErr = err;
        logger.warn?.(`[SumatraProvisioner] Download attempt ${attempt}/${maxRetries} failed: ${err.message}`);
        if (attempt < maxRetries) {
          await new Promise(r => setTimeout(r, 1000 * attempt));
        }
      }
    }
    throw lastErr;
  })();
}

function extractArchiveWindows(zipPath, destDir) {
  const escZip = String(zipPath).replace(/'/g, "''");
  const escDest = String(destDir).replace(/'/g, "''");
  return new Promise((resolve, reject) => {
    execFile(
      resolvePowerShellExe(),
      ['-NoProfile', '-NonInteractive', '-Command', `Expand-Archive -LiteralPath '${escZip}' -DestinationPath '${escDest}' -Force`],
      { windowsHide: true, timeout: 60000 },
      (err, stdout, stderr) => {
        if (err) return reject(new Error(stderr?.trim() || err.message));
        resolve(destDir);
      }
    );
  });
}

function findExeRecursive(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const nested = findExeRecursive(full);
      if (nested) return nested;
    } else if (/^sumatrapdf.*\.exe$/i.test(entry.name)) {
      return full;
    }
  }
  return null;
}

export async function downloadAndInstallSumatra({
  targetExePath,
  downloadUrl = SUMATRA_ARCHIVE_URL,
  expectedArchiveSha256 = SUMATRA_ARCHIVE_SHA256,
  expectedExeSha256 = SUMATRA_EXECUTABLE_SHA256,
  downloadFn = downloadFileWithRetries,
  extractFn = extractArchiveWindows,
  checkSignature = verifyAuthenticodeSignature,
  checkDiskFn = checkDiskSpaceBytes,
  logger = console
} = {}) {
  const toolsDir = path.dirname(targetExePath);
  const freeBytes = checkDiskFn(toolsDir);
  if (freeBytes !== null && freeBytes < MIN_REQUIRED_DISK_BYTES) {
    const freeMb = Math.round(freeBytes / (1024 * 1024));
    throw new Error(`Insufficient disk space to install SumatraPDF (${freeMb} MB free, 50 MB required). Free disk space and retry.`);
  }

  const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'printnest-sumatra-dl-'));
  const zipPath = path.join(stageDir, SUMATRA_ARCHIVE_NAME);
  const extractDir = path.join(stageDir, 'extracted');

  try {
    logger.log?.(`[SumatraProvisioner] Downloading official SumatraPDF v${SUMATRA_VERSION} from ${downloadUrl}...`);
    await downloadFn(downloadUrl, zipPath, { maxRetries: 3, timeoutMs: 45000, logger });

    const archiveHash = sha256File(zipPath);
    if (archiveHash !== expectedArchiveSha256) {
      throw new Error(`Corrupted or tampered SumatraPDF download (archive SHA-256 mismatch: expected ${expectedArchiveSha256}, got ${archiveHash}).`);
    }

    fs.mkdirSync(extractDir, { recursive: true });
    await extractFn(zipPath, extractDir);

    const extractedExe = findExeRecursive(extractDir);
    if (!extractedExe) {
      throw new Error('Official SumatraPDF archive did not contain the expected SumatraPDF executable.');
    }

    const exeCheck = await validateSumatraBinary(extractedExe, {
      requirePinnedHash: true,
      checkSignature
    });
    if (!exeCheck.valid) {
      throw new Error(exeCheck.error);
    }

    fs.mkdirSync(toolsDir, { recursive: true });
    const tempTarget = `${targetExePath}.tmp`;
    try {
      fs.copyFileSync(extractedExe, tempTarget);
      fs.renameSync(tempTarget, targetExePath);
    } catch (ioErr) {
      throw new Error(`Failed installing SumatraPDF to "${targetExePath}" (${ioErr.code || ioErr.message}). Check antivirus exclusions or folder permissions.`);
    }

    if (!fs.existsSync(targetExePath)) {
      throw new Error(`SumatraPDF disappeared immediately after installation at "${targetExePath}" — Windows Defender or antivirus may have quarantined it.`);
    }

    logger.log?.(`[SumatraProvisioner] Installed SumatraPDF v${SUMATRA_VERSION} at ${targetExePath} (SHA-256 verified).`);
    return {
      executablePath: path.resolve(targetExePath),
      version: SUMATRA_VERSION,
      sha256: expectedExeSha256,
      signatureValid: exeCheck.signatureValid
    };
  } finally {
    try { fs.rmSync(stageDir, { recursive: true, force: true }); } catch (_) {}
  }
}

export async function ensureSumatraProvisioned({
  config = {},
  agentHome = '',
  saveConfig = null,
  autoDownload = true,
  verifyExecution = true,
  candidatePaths = null,
  execFn = execFile,
  checkSignature = verifyAuthenticodeSignature,
  downloadFn = downloadFileWithRetries,
  extractFn = extractArchiveWindows,
  checkDiskFn = checkDiskSpaceBytes,
  logger = console
} = {}) {
  const checkedAt = new Date().toISOString();
  const targetExePath = getDefaultSumatraTargetPath(agentHome);
  const candidates = Array.isArray(candidatePaths) ? candidatePaths : findCandidateSumatraPaths(config.sumatraPath, agentHome);

  let selected = null;
  const candidateErrors = [];

  for (const candidate of candidates) {
    if (!fs.existsSync(candidate)) continue;
    const validation = await validateSumatraBinary(candidate, { checkSignature });
    if (validation.valid) {
      selected = validation;
      break;
    }
    candidateErrors.push(`${candidate}: ${validation.error}`);
  }

  if (!selected && autoDownload) {
    try {
      const installed = await downloadAndInstallSumatra({
        targetExePath,
        downloadFn,
        extractFn,
        checkSignature,
        checkDiskFn,
        logger
      });
      selected = { valid: true, ...installed };
    } catch (installErr) {
      return {
        status: 'FAIL',
        installed: false,
        executablePath: null,
        version: null,
        sha256: null,
        signatureValid: false,
        pdfEngineVerified: false,
        error: installErr.message,
        candidateErrors,
        checkedAt
      };
    }
  }

  if (!selected) {
    return {
      status: 'FAIL',
      installed: false,
      executablePath: null,
      version: null,
      sha256: null,
      signatureValid: false,
      pdfEngineVerified: false,
      error: candidateErrors[0] || `SumatraPDF was not found in "${targetExePath}" or any supported per-user/system location.`,
      candidateErrors,
      checkedAt
    };
  }

  // Persist exact resolved full path so the agent never relies on PATH
  if (config.sumatraPath !== selected.executablePath) {
    config.sumatraPath = selected.executablePath;
    if (typeof saveConfig === 'function') {
      saveConfig();
    }
  }

  let execResult = { status: 'UNKNOWN', pdfVerified: false };
  if (verifyExecution) {
    execResult = await verifySumatraExecution(selected.executablePath, { execFn });
  }

  const companionFiles = ['SumatraPDF-COPYING.txt', 'SumatraPDF-NOTICE.txt'].map(name => ({
    name,
    present: fs.existsSync(path.join(path.dirname(path.dirname(selected.executablePath)), name))
      || fs.existsSync(path.join(path.dirname(selected.executablePath), name))
  }));

  const overallStatus = execResult.status === 'FAIL' ? 'FAIL' : (execResult.status === 'PASS' ? 'PASS' : 'WARNING');
  return {
    status: overallStatus,
    installed: true,
    executablePath: selected.executablePath,
    version: selected.version,
    sha256: selected.sha256,
    signatureValid: selected.signatureValid,
    pdfEngineVerified: Boolean(execResult.pdfVerified && execResult.status === 'PASS'),
    probeStatus: execResult.status,
    companionFiles,
    error: execResult.error || null,
    checkedAt
  };
}
