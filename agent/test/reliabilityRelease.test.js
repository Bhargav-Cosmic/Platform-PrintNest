import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import os from 'os';
import http from 'http';
import crypto from 'crypto';
import { PDFDocument } from 'pdf-lib';

import {
  ensureSumatraProvisioned,
  verifySumatraExecution,
  SUMATRA_ARCHIVE_SHA256,
  SUMATRA_EXECUTABLE_SHA256
} from '../src/sumatraProvisioner.js';
import {
  AgentUpdater,
  verifyManifestSignature,
  verifyDownloadedPackageSha256,
  createBackupSnapshot,
  restoreBackupSnapshot,
  compareSemver
} from '../src/updater.js';
import { signManifest } from '../installer/Sign-UpdateManifest.mjs';
import { downloadDocument, ensurePrintablePdf } from '../src/printEngine.js';
import { DurableJobQueue } from '../src/jobQueue.js';
import { selectPrinterForJob } from '../src/jobScheduler.js';
import { normalizePrinterRecord } from '../src/printerDiscovery.js';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'printnest-rel-test-'));
after(() => fs.rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));

test('Sumatra provisioner detects existing valid binary without downloading and updates config path', async () => {
  const agentHome = path.join(tmpRoot, 'existing-agent');
  const exePath = path.join(agentHome, 'tools', 'SumatraPDF', 'SumatraPDF.exe');
  fs.mkdirSync(path.dirname(exePath), { recursive: true });
  // Create valid PE header binary > 1MB
  const peBuf = Buffer.alloc(1200 * 1024, 0x90);
  peBuf[0] = 0x4d; peBuf[1] = 0x5a;
  fs.writeFileSync(exePath, peBuf);

  const config = { sumatraPath: 'SumatraPDF.exe' };
  let saved = false;
  let downloaded = false;

  const result = await ensureSumatraProvisioned({
    config,
    agentHome,
    saveConfig: () => { saved = true; },
    autoDownload: true,
    checkSignature: async () => ({ valid: true, status: 'Valid', version: '3.6.1' }),
    downloadFn: async () => { downloaded = true; },
    execFn: (_exe, _args, _opts, cb) => cb(null, 'OK', '')
  });

  assert.equal(downloaded, false);
  assert.equal(saved, true);
  assert.equal(config.sumatraPath, path.resolve(exePath));
  assert.equal(result.status, 'PASS');
  assert.equal(result.pdfEngineVerified, true);
});

test('Sumatra provisioner handles missing binary, insufficient disk space, corrupted downloads, and AV quarantine cleanly', async () => {
  const agentHome = path.join(tmpRoot, 'missing-agent');
  fs.mkdirSync(agentHome, { recursive: true });

  // 1. Insufficient disk space
  const lowDiskRes = await ensureSumatraProvisioned({
    config: {},
    agentHome,
    candidatePaths: [path.join(agentHome, 'tools', 'SumatraPDF', 'SumatraPDF.exe')],
    autoDownload: true,
    checkDiskFn: () => 10 * 1024 * 1024
  });
  assert.equal(lowDiskRes.status, 'FAIL');
  assert.match(lowDiskRes.error, /Insufficient disk space/i);

  // 2. Corrupted download (SHA-256 mismatch)
  const corruptRes = await ensureSumatraProvisioned({
    config: {},
    agentHome,
    candidatePaths: [path.join(agentHome, 'tools', 'SumatraPDF', 'SumatraPDF.exe')],
    autoDownload: true,
    checkDiskFn: () => 500 * 1024 * 1024,
    downloadFn: async (_url, dest) => { fs.writeFileSync(dest, 'corrupt-zip-bytes'); }
  });
  assert.equal(corruptRes.status, 'FAIL');
  assert.match(corruptRes.error, /SHA-256 mismatch/i);

  // 3. AV quarantine / missing executable during probe
  const probeBlocked = await verifySumatraExecution(path.join(agentHome, 'quarantined.exe'), {
    execFn: (_exe, _args, _opts, cb) => {
      const err = new Error('ENOENT');
      err.code = 'EACCES';
      cb(err, '', '');
    }
  });
  assert.equal(probeBlocked.status, 'FAIL');
  assert.match(probeBlocked.error, /Antivirus|blocked|executed/i);
});

test('Download document fails explicitly on HTTP 404 and retries transient 503 errors', async () => {
  let reqCount = 0;
  const server = http.createServer((req, res) => {
    reqCount += 1;
    if (req.url === '/404.pdf') {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }
    if (req.url === '/flaky.pdf' && reqCount === 2) {
      res.writeHead(503);
      res.end('Retry');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/pdf' });
    res.end(Buffer.from('%PDF-1.4\n'));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    await assert.rejects(
      () => downloadDocument('/404.pdf', path.join(tmpRoot, 'dl-404.pdf'), baseUrl),
      (err) => err.statusCode === 404 && /HTTP 404/.test(err.message)
    );

    const outFlaky = path.join(tmpRoot, 'dl-flaky.pdf');
    await downloadDocument('/flaky.pdf', outFlaky, baseUrl);
    assert.equal(fs.existsSync(outFlaky), true);

    // Invalid PDF bytes fail PDF validation
    await assert.rejects(() => ensurePrintablePdf(outFlaky), /PDF validation failed/i);
  } finally {
    server.close();
  }
});

test('Signed auto-updater verifies Ed25519 manifest, rejects tampering/corrupt packages, stages, and rolls back cleanly', async () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const pubPem = publicKey.export({ type: 'spki', format: 'pem' });
  const privPem = privateKey.export({ type: 'pkcs8', format: 'pem' });

  const pkgBytes = Buffer.from('MOCK_INNO_INSTALLER_BINARY_v1_1_0');
  const pkgSha = crypto.createHash('sha256').update(pkgBytes).digest('hex');

  const manifest = signManifest({
    version: '1.1.0',
    download_url: '/api/agent/download',
    sha256: pkgSha,
    size_bytes: pkgBytes.length,
    release_notes: 'Reliability update',
    minimum_supported_version: '1.0.0',
    signed_at: new Date().toISOString()
  }, privPem);

  assert.equal(verifyManifestSignature(manifest, pubPem).valid, true);
  assert.equal(verifyManifestSignature({ ...manifest, version: '9.9.9' }, pubPem).valid, false);
  assert.equal(compareSemver('1.1.0', '1.0.0'), 1);

  const agentHome = path.join(tmpRoot, 'PrintNest Agent Test');
  fs.mkdirSync(agentHome, { recursive: true });
  fs.writeFileSync(path.join(agentHome, 'PrintNestAgent.mjs'), 'v1.0.0');
  fs.writeFileSync(path.join(agentHome, 'config.json'), JSON.stringify({ serverUrl: 'http://127.0.0.1:5000', version: '1.0.0' }));

  const updater = new AgentUpdater({
    agentHome,
    currentVersion: '1.0.0',
    serverUrl: 'http://127.0.0.1:5000',
    publicKeyPem: pubPem
  });

  // Corrupted download rejected before execution
  const corruptState = await updater.downloadAndApplyUpdate({
    customFetch: async () => ({ ok: true, status: 200, json: async () => ({ success: true, data: manifest }) }),
    downloadFn: async (_url, dest) => { fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.writeFileSync(dest, 'TAMPERED'); },
    spawnRunner: false
  });
  assert.equal(corruptState.status, 'failed');
  assert.match(corruptState.error, /checksum mismatch/i);

  // Valid download stages and creates backup snapshot; simulate rollback restore
  const validState = await updater.downloadAndApplyUpdate({
    customFetch: async () => ({ ok: true, status: 200, json: async () => ({ success: true, data: manifest }) }),
    downloadFn: async (_url, dest, opts) => {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, pkgBytes);
      opts.onProgress?.(100);
    },
    spawnRunner: false
  });
  assert.equal(validState.status, 'installing');

  const runnerScript = fs.readFileSync(path.join(agentHome, 'updates', 'apply-update.ps1'), 'utf8');
  assert.match(runnerScript, /\/DIR="' \+ \$AgentHome \+ '"/, 'Updater runner script must quote /DIR path with spaces');
  assert.match(runnerScript, /--migrate-config/, 'Updater runner script must migrate config and Sumatra path');

  const backupDir = createBackupSnapshot(agentHome, '1.0.0');
  fs.writeFileSync(path.join(agentHome, 'PrintNestAgent.mjs'), 'BROKEN_NEW_VERSION');
  restoreBackupSnapshot(agentHome, backupDir);
  assert.equal(fs.readFileSync(path.join(agentHome, 'PrintNestAgent.mjs'), 'utf8'), 'v1.0.0');
});

test('Multi-printer scheduling blocks offline/inactive/virtual printers and reconnect during printing blocks duplicate output', () => {
  const virtualPrinter = normalizePrinterRecord({ Name: 'Microsoft Print to PDF', PortName: 'PORTPROMPT:', PrinterStatus: 3 });
  const offlinePrinter = normalizePrinterRecord({ Name: 'HP Offline', PortName: 'USB001', WorkOffline: true, PrinterStatus: 6 });
  const activeTrayPrinter = normalizePrinterRecord({
    Name: 'Xerox 4-Tray', PortName: 'IP_10.0.0.5', PrinterStatus: 3,
    ColorValues: ['Monochrome'], DuplexValues: ['OneSided', 'TwoSidedLongEdge'],
    Trays: ['Tray 1', 'Tray 2', 'Tray 3', 'Bypass Tray'], PaperSizes: ['A4', 'A3']
  });

  const all = [virtualPrinter, offlinePrinter, activeTrayPrinter];
  const choice = selectPrinterForJob(
    { print_config: { print_type: 'xerox', color_mode: 'bw', sides: 'double_long', paper_size: 'A4', paper_tray: 'Tray 2' } },
    all,
    ['Xerox 4-Tray', 'HP Offline']
  );
  assert.equal(choice.printer.name, 'Xerox 4-Tray');

  // Inactive / offline / virtual printers cannot receive jobs
  assert.equal(selectPrinterForJob({ print_config: { print_type: 'xerox' } }, all, []).printer, null);
  assert.equal(selectPrinterForJob({ print_config: { print_type: 'printer' } }, all, ['HP Offline']).printer, null);

  // Reconnect during printing marks uncertain and requires operator confirmation
  const qPath = path.join(tmpRoot, 'reconnect-queue.json');
  const q = new DurableJobQueue({ storagePath: qPath });
  q.enqueue({ job_id: 'ORD-RECONN-1' });
  q.claim('ORD-RECONN-1');
  q.updateStatus('ORD-RECONN-1', 'printing');
  const recovered = new DurableJobQueue({ storagePath: qPath });
  assert.equal(recovered.jobs.get('ORD-RECONN-1').status, 'uncertain');
  assert.equal(recovered.retry('ORD-RECONN-1').success, false);
  assert.equal(recovered.retry('ORD-RECONN-1', { confirmUncertainOutput: true }).success, true);
});
