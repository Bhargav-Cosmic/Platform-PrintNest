import io from 'socket.io-client';
import fs from 'fs';
import path from 'path';
import os from 'os';
import dotenv from 'dotenv';
import { spawn } from 'child_process';

import { readProtectedToken, storeProtectedToken, removeProtectedToken, pairAgent } from './src/security.js';
import { discoverWindowsPrinters, findCompatiblePrinter } from './src/printerDiscovery.js';
import { DurableJobQueue } from './src/jobQueue.js';
import { downloadDocument, ensurePrintablePdf, printPdfWithSettings } from './src/printEngine.js';
import { mergeFilePrintSettings, selectPrinterForJob, resolveFileTargetPlan } from './src/jobScheduler.js';
import { ensureSumatraProvisioned } from './src/sumatraProvisioner.js';
import { AgentUpdater } from './src/updater.js';
import { assertExecutionModeMatch, interactivePreflightFailures, normalizeExecutionMode } from './src/executionPolicy.js';

const packagedHome = process.env.PRINTNEST_AGENT_HOME || '';
const __dirname = path.resolve(packagedHome || path.dirname(path.resolve(process.argv[1] || '.')));
dotenv.config({ path: path.join(__dirname, packagedHome ? '.env' : '../.env') });

const AGENT_VERSION = typeof __PRINTNEST_AGENT_VERSION__ !== 'undefined'
  ? __PRINTNEST_AGENT_VERSION__
  : '1.3.22';
const configPath = path.join(__dirname, 'config.json');
let config = {
  serverUrl: 'http://localhost:5000',
  shopToken: '',
  version: AGENT_VERSION,
  silentPrint: true,
  autoPrint: true,
  autoDeleteAfterPrint: true,
  execution_mode: 'normal',
  sumatraPath: path.join(__dirname, 'tools', 'SumatraPDF', 'SumatraPDF.exe')
};

if (fs.existsSync(configPath)) {
  try {
    const raw = fs.readFileSync(configPath, 'utf8');
    config = { ...config, ...JSON.parse(raw) };
  } catch (err) {
    console.error('[Agent] Could not read config.json, using defaults.');
  }
}

function saveConfig() {
  try {
    const tempPath = `${configPath}.tmp`;
    fs.writeFileSync(tempPath, JSON.stringify(config, null, 2), 'utf8');
    fs.renameSync(tempPath, configPath);
  } catch (err) {
    console.warn('[Agent] Could not save config.json:', err.message);
  }
}

// Config migration CLI for silent upgrades: preserves user settings and DPAPI token while updating version & Sumatra path
if (process.argv[2] === '--migrate-config') {
  const candidateSumatra = process.argv[3] || path.join(__dirname, 'tools', 'SumatraPDF', 'SumatraPDF.exe');
  const candidateServerUrl = String(process.argv[4] || '').trim().replace(/\/+$/, '');
  config.version = AGENT_VERSION;
  delete config.uiPort;
  if (candidateServerUrl && /^https?:\/\//i.test(candidateServerUrl)) {
    const currentUrl = String(config.serverUrl || '').trim().replace(/\/+$/, '');
    const isLegacyCloudUrl = /^https?:\/\/(?:printme-[a-z0-9-]+|printnest(?:-[a-z0-9-]+)?)\.onrender\.com$/i.test(currentUrl);
    if (!currentUrl || isLegacyCloudUrl) {
      config.serverUrl = candidateServerUrl;
    }
  }
  if (!config.sumatraPath || /^sumatrapdf(?:\.exe)?$/i.test(String(config.sumatraPath).trim()) || !fs.existsSync(config.sumatraPath)) {
    if (fs.existsSync(candidateSumatra)) {
      config.sumatraPath = path.resolve(candidateSumatra);
    }
  }
  saveConfig();
  console.log(`PrintNest Agent config migrated cleanly (v${config.version}, serverUrl=${config.serverUrl}, sumatraPath=${config.sumatraPath}).`);
  process.exit(0);
}

// Always reflect actual running code version on disk too
if (config.version !== AGENT_VERSION || config.uiPort !== undefined) {
  config.version = AGENT_VERSION;
  delete config.uiPort;
  if (!['normal', 'interactive'].includes(config.execution_mode)) config.execution_mode = 'normal';
  saveConfig();
} else {
  config.version = AGENT_VERSION;
  if (!['normal', 'interactive'].includes(config.execution_mode)) config.execution_mode = 'normal';
}

// Installer/runtime smoke check: validates the bundled app, config, and dependencies without pairing or printing.
if (process.argv[2] === '--self-test') {
  if (!config.serverUrl) throw new Error('PrintNest server URL is not configured.');
  if (packagedHome && !fs.existsSync(configPath)) throw new Error('Installed PrintNest configuration is missing.');
  console.log(`PrintNest Agent startup check passed (${config.version}).`);
  process.exit(0);
}

// Local cache and persistent log directories
const cacheDir = path.join(__dirname, 'cache');
if (!fs.existsSync(cacheDir)) {
  fs.mkdirSync(cacheDir, { recursive: true });
}
const logsDir = path.join(__dirname, 'logs');
if (!fs.existsSync(logsDir)) {
  fs.mkdirSync(logsDir, { recursive: true });
}
const agentLogFile = path.join(logsDir, 'agent.log');
const runtimeStatusFile = path.join(cacheDir, 'runtime-status.json');

function scrubLogText(text) {
  return String(text || '')
    .replace(/pn_agent_[a-f0-9]+/gi, '[REDACTED]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/\/api\/files\/[a-f0-9]{16,}/gi, '/api/files/[TOKEN]');
}

function appendPersistentLog(level, message, details = '') {
  try {
    const line = `[${new Date().toISOString()}] [${level}] ${scrubLogText(message)}${details ? ` (${scrubLogText(details)})` : ''}\n`;
    fs.appendFileSync(agentLogFile, line, 'utf8');
  } catch (_) { /* best-effort */ }
}

function writeRuntimeStatus(partial = {}) {
  try {
    let prev = {};
    if (fs.existsSync(runtimeStatusFile)) {
      try { prev = JSON.parse(fs.readFileSync(runtimeStatusFile, 'utf8')); } catch {}
    }
    const next = {
      ...prev,
      version: AGENT_VERSION,
      serverUrl: config.serverUrl,
      ...partial,
      updatedAt: new Date().toISOString()
    };
    fs.writeFileSync(runtimeStatusFile, JSON.stringify(next, null, 2), 'utf8');
  } catch (_) { /* best-effort */ }
}

async function showWindowsDialog({ title, message, icon = 'Information', buttons = 'OK' }) {
  if (process.platform !== 'win32') return 'OK';
  const { execFileSync } = await import('child_process');
  const ps = path.join(process.env.WINDIR || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const script = `
Add-Type -AssemblyName System.Windows.Forms
$res = [System.Windows.Forms.MessageBox]::Show($env:PN_DLG_MSG, $env:PN_DLG_TITLE, [System.Windows.Forms.MessageBoxButtons]::${buttons}, [System.Windows.Forms.MessageBoxIcon]::${icon})
Write-Output $res.ToString()
`;
  try {
    return execFileSync(ps, ['-NoProfile', '-Command', script], {
      encoding: 'utf8',
      windowsHide: true,
      env: { ...process.env, PN_DLG_TITLE: String(title), PN_DLG_MSG: String(message) }
    }).trim() || 'OK';
  } catch (_) {
    return 'OK';
  }
}

async function showWindowsPairingForm(defaultUrl, defaultCode = '', errorBanner = '') {
  if (process.platform !== 'win32') return null;
  const { execFileSync } = await import('child_process');
  const ps = path.join(process.env.WINDIR || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const script = `
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()

$form = New-Object System.Windows.Forms.Form
$form.Text = 'Pair & Connect PrintNest Agent'
$form.Size = New-Object System.Drawing.Size(480, 340)
$form.StartPosition = 'CenterScreen'
$form.FormBorderStyle = 'FixedDialog'
$form.MaximizeBox = $false
$form.MinimizeBox = $false
$form.TopMost = $true
$form.BackColor = [System.Drawing.Color]::White

$lblTitle = New-Object System.Windows.Forms.Label
$lblTitle.Text = 'Connect This PC to Your PrintNest Shop'
$lblTitle.Font = New-Object System.Drawing.Font('Segoe UI', 12, [System.Drawing.FontStyle]::Bold)
$lblTitle.Location = New-Object System.Drawing.Point(20, 16)
$lblTitle.AutoSize = $true
$form.Controls.Add($lblTitle)

$lblSub = New-Object System.Windows.Forms.Label
$lblSub.Text = 'Paste the Server URL and 6-digit code from Merchant Admin -> Print Station & Agent.'
$lblSub.Font = New-Object System.Drawing.Font('Segoe UI', 8.5)
$lblSub.ForeColor = [System.Drawing.Color]::DimGray
$lblSub.Location = New-Object System.Drawing.Point(20, 44)
$lblSub.Size = New-Object System.Drawing.Size(425, 20)
$form.Controls.Add($lblSub)

if ($env:PN_PAIR_ERR) {
  $lblErr = New-Object System.Windows.Forms.Label
  $lblErr.Text = $env:PN_PAIR_ERR
  $lblErr.Font = New-Object System.Drawing.Font('Segoe UI', 8.5, [System.Drawing.FontStyle]::Bold)
  $lblErr.ForeColor = [System.Drawing.Color]::FromArgb(185, 28, 28)
  $lblErr.BackColor = [System.Drawing.Color]::FromArgb(254, 242, 242)
  $lblErr.Location = New-Object System.Drawing.Point(20, 68)
  $lblErr.Size = New-Object System.Drawing.Size(425, 34)
  $form.Controls.Add($lblErr)
}

$lblUrl = New-Object System.Windows.Forms.Label
$lblUrl.Text = 'PrintNest Server URL:'
$lblUrl.Font = New-Object System.Drawing.Font('Segoe UI', 9, [System.Drawing.FontStyle]::Bold)
$lblUrl.Location = New-Object System.Drawing.Point(20, 112)
$lblUrl.AutoSize = $true
$form.Controls.Add($lblUrl)

$txtUrl = New-Object System.Windows.Forms.TextBox
$txtUrl.Text = $env:PN_PAIR_URL
$txtUrl.Font = New-Object System.Drawing.Font('Consolas', 10)
$txtUrl.Location = New-Object System.Drawing.Point(20, 134)
$txtUrl.Size = New-Object System.Drawing.Size(425, 26)
$form.Controls.Add($txtUrl)

$lblCode = New-Object System.Windows.Forms.Label
$lblCode.Text = '6-Digit Shop Pairing Code:'
$lblCode.Font = New-Object System.Drawing.Font('Segoe UI', 9, [System.Drawing.FontStyle]::Bold)
$lblCode.Location = New-Object System.Drawing.Point(20, 174)
$lblCode.AutoSize = $true
$form.Controls.Add($lblCode)

$txtCode = New-Object System.Windows.Forms.TextBox
$txtCode.Text = $env:PN_PAIR_CODE
$txtCode.MaxLength = 6
$txtCode.Font = New-Object System.Drawing.Font('Consolas', 14, [System.Drawing.FontStyle]::Bold)
$txtCode.Location = New-Object System.Drawing.Point(20, 196)
$txtCode.Size = New-Object System.Drawing.Size(180, 32)
$form.Controls.Add($txtCode)

$btnOk = New-Object System.Windows.Forms.Button
$btnOk.Text = 'Pair & Connect'
$btnOk.Font = New-Object System.Drawing.Font('Segoe UI', 9.5, [System.Drawing.FontStyle]::Bold)
$btnOk.BackColor = [System.Drawing.Color]::FromArgb(37, 99, 235)
$btnOk.ForeColor = [System.Drawing.Color]::White
$btnOk.FlatStyle = 'Flat'
$btnOk.Location = New-Object System.Drawing.Point(230, 250)
$btnOk.Size = New-Object System.Drawing.Size(130, 36)
$btnOk.DialogResult = [System.Windows.Forms.DialogResult]::OK
$form.Controls.Add($btnOk)

$btnCancel = New-Object System.Windows.Forms.Button
$btnCancel.Text = 'Cancel'
$btnCancel.Location = New-Object System.Drawing.Point(370, 250)
$btnCancel.Size = New-Object System.Drawing.Size(75, 36)
$btnCancel.DialogResult = [System.Windows.Forms.DialogResult]::Cancel
$form.Controls.Add($btnCancel)

$form.AcceptButton = $btnOk
$form.CancelButton = $btnCancel

$dlg = $form.ShowDialog()
if ($dlg -eq [System.Windows.Forms.DialogResult]::OK) {
  @{ url = $txtUrl.Text.Trim(); code = $txtCode.Text.Trim() } | ConvertTo-Json -Compress
}
`;
  const raw = execFileSync(ps, ['-NoProfile', '-STA', '-Command', script], {
    encoding: 'utf8',
    windowsHide: true,
    env: {
      ...process.env,
      PN_PAIR_URL: String(defaultUrl || 'http://localhost:5000'),
      PN_PAIR_CODE: String(defaultCode || ''),
      PN_PAIR_ERR: String(errorBanner || '')
    }
  }).trim();
  if (!raw) return null;
  try { return JSON.parse(raw); } catch { return null; }
}

async function restartBackgroundAgent() {
  if (process.platform === 'win32') {
    const { execFileSync } = await import('child_process');
    const ps = path.join(process.env.WINDIR || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    try {
      // Stop existing PrintNestRuntime background instances (never kill self)
      execFileSync(ps, [
        '-NoProfile', '-NonInteractive', '-Command',
        `Get-Process PrintNestRuntime -ErrorAction SilentlyContinue | Where-Object { $_.Id -ne ${process.pid} } | Stop-Process -Force -ErrorAction SilentlyContinue`
      ], { windowsHide: true });
    } catch (_) {}
  }

  const runtimeExe = process.execPath;
  const bundleScript = fs.existsSync(path.join(__dirname, 'PrintNestAgent.mjs'))
    ? path.join(__dirname, 'PrintNestAgent.mjs')
    : path.resolve(process.argv[1] || path.join(__dirname, 'agent.js'));

  const child = spawn(runtimeExe, [bundleScript, '--daemon'], {
    cwd: __dirname,
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    env: { ...process.env, PRINTNEST_AGENT_HOME: __dirname }
  });
  child.unref();
}

async function executePairingFlow({ code, serverUrl, showDialog = false, restartAgent = true }) {
  const targetUrl = String(serverUrl || config.serverUrl || 'http://localhost:5000').trim().replace(/\/+$/, '');
  const cleanCode = String(code || '').trim();
  appendPersistentLog('INFO', `Pairing attempt started with ${targetUrl}`);
  const result = await pairAgent(targetUrl, cleanCode);
  config.serverUrl = targetUrl;
  saveConfig();
  writeRuntimeStatus({
    paired: true,
    connected: false,
    shopName: result.shop_name,
    shopId: result.shop_id,
    serverUrl: targetUrl,
    lastError: null
  });
  appendPersistentLog('SUCCESS', `Paired with "${result.shop_name}" at ${targetUrl}`);
  if (restartAgent) {
    await restartBackgroundAgent();
  }
  if (showDialog) {
    await showWindowsDialog({
      title: 'PrintNest Agent Connected',
      message: `Paired successfully with "${result.shop_name}"!\n\nServer: ${targetUrl}\nSumatraPDF: ${fs.existsSync(config.sumatraPath) ? 'Available' : 'Auto-provisioning on startup'}\n\nThe Print Agent is starting in the background and your web dashboard will turn Online within a few seconds.`
    });
  }
  return result;
}

// Handle pairing, protocol links, prompt GUI, and status before starting long-lived socket daemon
const cliMode = process.argv[2] || '';

if (cliMode === '--protocol') {
  const rawUri = process.argv[3] || '';
  try {
    const parsed = new URL(rawUri);
    if (parsed.protocol !== 'printnest:') throw new Error('Unsupported protocol scheme.');
    const uriCode = parsed.searchParams.get('code') || '';
    const uriServer = parsed.searchParams.get('server') || config.serverUrl;
    await executePairingFlow({ code: uriCode, serverUrl: uriServer, showDialog: true, restartAgent: true });
    process.exit(0);
  } catch (err) {
    appendPersistentLog('ERROR', 'Protocol pairing failed', err.message);
    writeRuntimeStatus({ lastError: err.message });
    await showWindowsDialog({
      title: 'PrintNest Pairing Failed',
      icon: 'Error',
      message: `Could not connect PrintNest Agent:\n\n${err.message}\n\nPlease generate a fresh 6-digit code in Merchant Admin -> Print Station & Agent and try again.`
    });
    process.exit(1);
  }
}

if (cliMode === '--pair') {
  const args = process.argv.slice(3);
  const noRestart = args.includes('--no-restart');
  const showUi = args.includes('--ui');
  const positional = args.filter(a => !a.startsWith('--'));
  const code = positional[0] || '';
  const explicitUrl = positional[1] || '';
  const targetUrl = explicitUrl || config.serverUrl;

  if (!/^\d{6}$/.test(code)) {
    const msg = 'Usage: PrintNestAgent --pair <6-digit-code> [serverUrl] [--ui]';
    console.error(msg);
    if (showUi) await showWindowsDialog({ title: 'PrintNest Pairing Failed', icon: 'Error', message: msg });
    process.exit(1);
  }

  try {
    console.log(`[Agent] Pairing with code ${code} at ${targetUrl}...`);
    const result = await executePairingFlow({
      code,
      serverUrl: targetUrl,
      showDialog: showUi,
      restartAgent: !noRestart
    });
    console.log(`[Agent] ✅ Paired successfully with ${result.shop_name} (${targetUrl})! Token secured with Windows DPAPI.`);
    process.exit(0);
  } catch (err) {
    console.error(`[Agent] ❌ Pairing failed:`, err.message);
    appendPersistentLog('ERROR', `CLI pairing failed (${targetUrl})`, err.message);
    writeRuntimeStatus({ lastError: err.message });
    if (showUi) {
      await showWindowsDialog({
        title: 'PrintNest Pairing Failed',
        icon: 'Error',
        message: `Pairing with ${targetUrl} failed:\n\n${err.message}\n\nVerify that your Server URL and 6-digit code match your open Merchant Admin tab.`
      });
    }
    process.exit(1);
  }
}

async function runInteractivePairingLoop(initialUrl, initialCode = '', initialError = '') {
  let candidateUrl = initialUrl;
  let candidateCode = initialCode;
  let errBanner = initialError;
  while (true) {
    const submission = await showWindowsPairingForm(candidateUrl, candidateCode, errBanner);
    if (!submission) return false;
    candidateUrl = submission.url || candidateUrl;
    candidateCode = submission.code || '';
    try {
      await executePairingFlow({ code: candidateCode, serverUrl: candidateUrl, showDialog: true, restartAgent: true });
      return true;
    } catch (err) {
      appendPersistentLog('ERROR', `Interactive pairing failed (${candidateUrl})`, err.message);
      errBanner = err.message;
    }
  }
}

if (cliMode === '--pair-prompt') {
  await runInteractivePairingLoop(config.serverUrl);
  process.exit(0);
}

if (cliMode === '--status') {
  const existingToken = process.env.PRINTNEST_AGENT_TOKEN || config.shopToken || await readProtectedToken();
  let rtStatus = {};
  try {
    if (fs.existsSync(runtimeStatusFile)) rtStatus = JSON.parse(fs.readFileSync(runtimeStatusFile, 'utf8'));
  } catch (_) {}
  const sumatraExists = Boolean(config.sumatraPath && fs.existsSync(config.sumatraPath));
  let isDaemonRunning = false;
  if (process.platform === 'win32') {
    try {
      const { execFileSync } = await import('child_process');
      const ps = path.join(process.env.WINDIR || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
      const psCmd = `@(Get-CimInstance Win32_Process -Filter "Name='PrintNestRuntime.exe'" -ErrorAction SilentlyContinue | Where-Object { $_.ProcessId -ne ${process.pid} -and $_.CommandLine -match 'PrintNestAgent\\.mjs' -and $_.CommandLine -notmatch '--(protocol|pair|status|migrate-config|self-test|apply-update)' }).Count`;
      const count = execFileSync(ps, ['-NoProfile', '-Command', psCmd], { encoding: 'utf8', windowsHide: true }).trim();
      isDaemonRunning = Number(count) > 0;
    } catch (_) {}
  }
  const summaryLines = [
    `Agent Version: v${AGENT_VERSION}`,
    `Configured Server: ${config.serverUrl}`,
    `Paired Credential: ${existingToken ? 'Yes (Windows DPAPI stored)' : 'Not paired yet'}`,
    `Paired Shop: ${rtStatus.shopName || (existingToken ? 'Paired (connecting...)' : 'None')}`,
    `Background Service: ${isDaemonRunning ? 'Running' : 'Not running'}`,
    `Live Connection: ${rtStatus.connected ? 'Online & Authenticated' : (rtStatus.lastError ? `Disconnected (${rtStatus.lastError})` : 'Disconnected / Idle')}`,
    `SumatraPDF: ${sumatraExists ? 'Available' : 'Missing'} (${config.sumatraPath || 'Not configured'})`,
    '',
    'Would you like to pair or change the shop/server now?'
  ];
  const answer = await showWindowsDialog({
    title: 'PrintNest Agent Status',
    message: summaryLines.join('\n'),
    buttons: 'YesNo',
    icon: rtStatus.connected ? 'Information' : 'Warning'
  });
  if (answer === 'Yes') {
    await runInteractivePairingLoop(config.serverUrl);
  }
  process.exit(0);
}

// In local development, follow the backend's selected port when 5000 is occupied
try {
  const configuredUrl = new URL(config.serverUrl);
  if (['localhost', '127.0.0.1'].includes(configuredUrl.hostname)) {
    const devPortFile = path.join(__dirname, '../server/.port');
    if (fs.existsSync(devPortFile)) {
      const selectedPort = fs.readFileSync(devPortFile, 'utf8').trim();
      if (selectedPort) config.serverUrl = `${configuredUrl.protocol}//${configuredUrl.hostname}:${selectedPort}`;
    }
  }
} catch { /* Use configured URL */ }

// Structured redacted log buffer
const agentLogs = [];
let socket = null;
function emitAgentLog(level, message, meta = {}) {
  const entry = {
    timestamp: new Date().toISOString(),
    level: ['INFO', 'SUCCESS', 'WARNING', 'ERROR'].includes(level) ? level : 'INFO',
    job_id: meta.job_id || null,
    printer_name: meta.printer_name || null,
    message: scrubLogText(message),
    details: meta.details ? scrubLogText(meta.details) : null,
    source: meta.source || 'agent'
  };
  agentLogs.push(entry);
  if (agentLogs.length > 200) agentLogs.shift();
  appendPersistentLog(entry.level, entry.message, entry.details || '');

  const prefix = `[Agent/${entry.level}]${entry.job_id ? ` [${entry.job_id}]` : ''}`;
  if (entry.level === 'ERROR') console.error(`${prefix} ${entry.message}${entry.details ? ` (${entry.details})` : ''}`);
  else if (entry.level === 'WARNING') console.warn(`${prefix} ${entry.message}`);
  else console.log(`${prefix} ${entry.message}`);

  if (socket?.connected) {
    socket.emit('agent:logs', entry);
  }
}

// Durable local job queue
const jobQueue = new DurableJobQueue({
  storagePath: path.join(cacheDir, 'job-queue.json')
});

let shopToken = process.env.PRINTNEST_AGENT_TOKEN || config.shopToken || await readProtectedToken();
let cachedPrinters = [];
let selectedPrinterNames = [];
let deviceTypeOverrides = {};
let deviceConfigs = {};
const busyPrinters = new Set();
let heartbeatTimer = null;
let updateTimer = null;
let shopName = '';
let sumatraHealth = null;
let lastDiagnostics = null;
let currentExecutingJob = null;
let activePrintJobs = 0;
let pendingExecutionMode = null;
let agentMutexHold = null;

const nativePrinterPath = path.join(__dirname, 'bin', 'PrintNestPrinter.exe');

function runNativeHelper(args, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    if (!fs.existsSync(nativePrinterPath)) {
      reject(Object.assign(new Error('PrintNest Windows helper is missing.'), { code: 'NATIVE_HELPER_MISSING' }));
      return;
    }
    const child = spawn(nativePrinterPath, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      try { child.kill(); } catch {}
      reject(Object.assign(new Error('PrintNest Windows helper timed out.'), { code: 'NATIVE_HELPER_TIMEOUT' }));
    }, timeoutMs);
    child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk; });
    child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('close', code => {
      clearTimeout(timer);
      const line = stdout.trim().split(/\r?\n/).filter(Boolean).at(-1) || stderr.trim().split(/\r?\n/).filter(Boolean).at(-1);
      let result;
      try { result = JSON.parse(line || '{}'); } catch {}
      if (code === 0 && result?.ok) resolve(result);
      else reject(Object.assign(new Error(result?.error || stderr.trim() || `PrintNest Windows helper exited with code ${code}.`), { code: result?.code || code || 'NATIVE_HELPER_FAILED', result }));
    });
  });
}

async function queryAgentCapabilities() {
  let desktopUnlocked = false;
  if (process.platform === 'win32') {
    try {
      const result = await runNativeHelper(['--capabilities'], 4000);
      desktopUnlocked = result.desktop_unlocked === true;
    } catch { desktopUnlocked = false; }
  }
  const sumatraHealthy = sumatraHealth?.status === 'PASS';
  return {
    normal: true,
    interactive: Boolean(sumatraHealthy && desktopUnlocked),
    sumatra_healthy: sumatraHealthy,
    desktop_unlocked: desktopUnlocked,
    printer_supports: cachedPrinters.map(printer => ({
      name: printer.name,
      color: capabilityState(printer, 'color', printer.supports_color),
      duplex: capabilityState(printer, 'duplex', printer.can_duplex),
      tray: capabilityState(printer, 'tray', Array.isArray(printer.trays) ? 'supported' : 'unknown'),
      paperSize: capabilityState(printer, 'paperSize', Array.isArray(printer.paper_sizes) ? 'supported' : 'unknown')
    }))
  };
}

function capabilityState(printer, name, fallback) {
  const value = printer?.capabilities?.[name] ?? fallback;
  if (value === true || value === 'supported') return 'supported';
  if (value === false || value === 'unsupported') return 'unsupported';
  return 'unknown';
}

async function acquireNamedMutex(name, timeoutMs = 120000) {
  if (process.platform !== 'win32') return async () => {};
  if (!fs.existsSync(nativePrinterPath)) throw Object.assign(new Error('The Windows mutex helper is missing.'), { code: 'MUTEX_HELPER_MISSING' });
  const child = spawn(nativePrinterPath, ['--hold-mutex', '--mutex-name', name, '--timeout', String(Math.max(5, Math.ceil(timeoutMs / 1000)))], {
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe']
  });
  let stdout = '';
  let stderr = '';
  let settled = false;
  let closeResolve;
  const closed = new Promise(resolve => { closeResolve = resolve; });
  child.once('close', (code, signal) => closeResolve({ code, signal }));
  const control = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        try { child.kill(); } catch {}
        reject(Object.assign(new Error(`Timed out acquiring ${name}.`), { code: 'MUTEX_TIMEOUT' }));
      }
    }, timeoutMs + 5000);
    const inspect = chunk => {
      stdout += chunk;
      const line = stdout.split(/\r?\n/).find(value => value.trim().startsWith('{'));
      if (!line || settled) return;
      try {
        const data = JSON.parse(line);
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          if (data.ok && data.acquired) resolve(data);
          else reject(Object.assign(new Error(data.error || `Could not acquire ${name}.`), { code: data.code || 'MUTEX_FAILED' }));
        }
      } catch {}
    };
    child.stdout.setEncoding('utf8').on('data', inspect);
    child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
    child.once('error', error => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(error);
    });
    child.once('close', code => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(Object.assign(new Error(stderr.trim() || `Mutex helper exited with code ${code}.`), { code: 'MUTEX_HELPER_EXITED' }));
    });
  });
  if (!control.acquired) throw Object.assign(new Error(`Could not acquire ${name}.`), { code: 'MUTEX_FAILED' });
  return async () => {
    if (!child.killed && child.exitCode === null) child.stdin.end();
    await Promise.race([
      closed,
      new Promise((resolve) => setTimeout(() => {
        try { if (!child.killed && child.exitCode === null) child.kill(); } catch (_) {}
        resolve();
      }, 3000))
    ]);
  };
}

async function applyExecutionMode(mode) {
  if (!['normal', 'interactive'].includes(mode)) return false;
  config.execution_mode = mode;
  pendingExecutionMode = null;
  saveConfig();
  const capabilities = await queryAgentCapabilities();
  socket?.emit('agent:mode_updated', { execution_mode: mode, capabilities });
  writeRuntimeStatus({ executionMode: mode });
  emitAgentLog('SUCCESS', `Print execution mode set to ${mode}.`, { source: 'mode' });
  return true;
}

async function requestExecutionMode(mode) {
  if (!['normal', 'interactive'].includes(mode)) return false;
  if (activePrintJobs > 0) {
    pendingExecutionMode = mode;
    emitAgentLog('INFO', `Mode change to ${mode} queued until ${activePrintJobs} active job(s) finish.`, { source: 'mode' });
    socket?.emit('agent:mode_switch_pending', { execution_mode: mode, active_jobs: activePrintJobs });
    return true;
  }
  return applyExecutionMode(mode);
}

async function acquirePrintnestMutex(name, timeoutMs) {
  try {
    return await acquireNamedMutex(name, timeoutMs);
  } catch (error) {
    if (packagedHome) throw error;
    emitAgentLog('WARNING', `Development mode is running without the ${name} mutex (${error.message}). Build the updated helper to test cross-process exclusion.`, { source: 'mutex' });
    return async () => {};
  }
}

let lastDiscoveryAt = 0;
let discoveryInFlight = null;

async function refreshPrinterInventory(force = false) {
  const now = Date.now();
  if (!force && cachedPrinters.length > 0 && (now - lastDiscoveryAt) < 35_000) {
    return cachedPrinters;
  }
  if (discoveryInFlight) return discoveryInFlight;
  discoveryInFlight = (async () => {
    try {
      const discovered = await discoverWindowsPrinters();
      if (discovered.length > 0 || cachedPrinters.length === 0) {
        cachedPrinters = applyDeviceTypeOverrides(discovered);
      }
      lastDiscoveryAt = Date.now();
    } finally {
      discoveryInFlight = null;
    }
    return cachedPrinters;
  })();
  return discoveryInFlight;
}

// Phase 1: Automatic SumatraPDF Provisioning & PDF Engine Verification at startup
sumatraHealth = await ensureSumatraProvisioned({
  config,
  agentHome: __dirname,
  saveConfig,
  autoDownload: true,
  verifyExecution: true,
  logger: console
});

if (sumatraHealth.status === 'PASS') {
  emitAgentLog('SUCCESS', `SumatraPDF v${sumatraHealth.version || '3.6.1'} verified at ${sumatraHealth.executablePath}`, { source: 'sumatra' });
} else {
  emitAgentLog('ERROR', `SumatraPDF health check failed: ${sumatraHealth.error}`, { source: 'sumatra' });
}

// Discover Windows printers immediately on startup so hardware status is available offline or online
try {
  await refreshPrinterInventory(true);
  emitAgentLog('INFO', `Initial detection found ${cachedPrinters.length} Windows printer(s).`, { source: 'spooler' });
  if (cachedPrinters.length === 0) {
    setTimeout(async () => {
      try {
        const retried = await refreshPrinterInventory(true);
        if (retried.length > 0) {
          emitAgentLog('INFO', `Retry detection found ${retried.length} Windows printer(s).`, { source: 'spooler' });
          if (socket?.connected) socket.emit('agent:heartbeat', { printers: cachedPrinters, sumatra_health: sumatraHealth });
        }
      } catch (_) {}
    }, 3000);
  }
} catch (err) {
  emitAgentLog('WARNING', `Initial printer detection warning: ${err.message}`, { source: 'spooler' });
}

async function runDiagnostics() {
  sumatraHealth = await ensureSumatraProvisioned({
    config,
    agentHome: __dirname,
    saveConfig,
    autoDownload: true,
    verifyExecution: true,
    logger: console
  });

  await refreshPrinterInventory(true).catch(() => {});

  // Test backend dispatch endpoint reachability (test-page PDF)
  let dispatchCheck = { status: 'UNKNOWN', detail: 'Backend URL not configured.' };
  if (config.serverUrl) {
    try {
      const resp = await fetch(`${config.serverUrl.replace(/\/+$/, '')}/api/agent/test-page.pdf`, { cache: 'no-store' });
      dispatchCheck = resp.ok
        ? { status: 'PASS', detail: `Backend test endpoint reachable (HTTP ${resp.status}).` }
        : { status: 'FAIL', detail: `Backend test endpoint returned HTTP ${resp.status}.` };
    } catch (err) {
      dispatchCheck = { status: 'FAIL', detail: `Cannot reach backend (${err.message}).` };
    }
  }

  const activeName = config.defaultPrinter || selectedPrinterNames[0] || null;
  const activePrinter = cachedPrinters.find(p => p.name === activeName) || null;
  const printerCheck = !activePrinter
    ? { status: cachedPrinters.length ? 'WARNING' : 'FAIL', detail: cachedPrinters.length ? 'No active printer selected.' : 'No Windows printers found.' }
    : (activePrinter.has_blocking_alert
      ? { status: 'FAIL', detail: `Printer alert: ${(activePrinter.alerts || []).join(', ')}` }
      : (activePrinter.is_online === false
        ? { status: 'FAIL', detail: `Printer "${activePrinter.name}" is offline.` }
        : { status: 'PASS', detail: `Printer "${activePrinter.name}" is ready.` }));

  const report = {
    checked_at: new Date().toISOString(),
    sumatra_health: sumatraHealth,
    spooler: cachedPrinters.length > 0
      ? { status: 'PASS', detail: `Windows Spooler active (${cachedPrinters.length} device(s)).` }
      : { status: 'WARNING', detail: 'Windows Spooler returned 0 printers.' },
    job_dispatch: dispatchCheck,
    printer_queue: printerCheck
  };

  lastDiagnostics = report;
  emitAgentLog(
    sumatraHealth.status === 'PASS' && dispatchCheck.status === 'PASS' ? 'SUCCESS' : 'WARNING',
    `Diagnostics finished: Sumatra=${sumatraHealth.status}, Dispatch=${dispatchCheck.status}, Printer=${printerCheck.status}`,
    { source: 'diagnostics' }
  );
  if (socket?.connected) {
    socket.emit('agent:diagnostics_report', report);
  }
  return report;
}

const updater = new AgentUpdater({
  agentHome: __dirname,
  currentVersion: config.version,
  serverUrl: config.serverUrl,
  isBusy: () => busyPrinters.size > 0 || Boolean(currentExecutingJob),
  onStatusChange: (st) => {
    if (!socket?.connected) return;
    const prev = globalThis.__lastUpdateEmitState || { status: null, bucket: -1 };
    const bucket = Math.floor((Number(st?.progress) || 0) / 10);
    if (prev.status !== st?.status || (st?.status === 'downloading' && bucket !== prev.bucket) || st?.progress === 100) {
      globalThis.__lastUpdateEmitState = { status: st?.status, bucket };
      socket.emit('agent:update_status', st);
    }
  },
  onBeforeExitForUpdate: async (targetVersion) => {
    emitAgentLog('INFO', `Handing off process for silent update to v${targetVersion}...`, { source: 'updater' });
    setTimeout(() => process.exit(0), 1500);
  },
  logger: console
});

const agentContext = {
  config,
  get shopToken() { return shopToken; },
  set shopToken(val) { shopToken = val; },
  get shopName() { return shopName; },
  get cachedPrinters() { return cachedPrinters; },
  get sumatraHealth() { return sumatraHealth; },
  get diagnostics() { return lastDiagnostics; },
  get updateStatus() { return updater.state; },
  get logs() { return agentLogs; },
  jobQueue,
  get socket() { return socket; },
  runDiagnostics,
  checkForUpdates: () => updater.checkForUpdates(),
  applyUpdate: () => updater.downloadAndApplyUpdate(),
  async pair(code, targetServerUrl) {
    if (targetServerUrl && String(targetServerUrl).trim()) {
      config.serverUrl = String(targetServerUrl).trim().replace(/\/+$/, '');
      updater.serverUrl = config.serverUrl;
      saveConfig();
    }
    const res = await pairAgent(config.serverUrl, code);
    shopToken = res.agent_token;
    shopName = res.shop_name;
    setupSocket();
    return res;
  },
  async unpair() {
    shopToken = '';
    shopName = '';
    config.shopToken = '';
    removeProtectedToken();
    saveConfig();
    if (socket) {
      try {
        socket.removeAllListeners();
        socket.disconnect();
      } catch {}
    }
    return { success: true };
  },
  async setServerUrl(newUrl) {
    if (!newUrl || !String(newUrl).trim()) throw new Error('Provide a valid server URL');
    config.serverUrl = String(newUrl).trim().replace(/\/+$/, '');
    updater.serverUrl = config.serverUrl;
    saveConfig();
    setupSocket();
    return { success: true, serverUrl: config.serverUrl };
  },
  async refreshPrinters() {
    await refreshPrinterInventory(true);
    if (socket && socket.connected) {
      socket.emit('agent:heartbeat', { printers: cachedPrinters, sumatra_health: sumatraHealth, update_status: updater.state });
    }
    return cachedPrinters;
  },
  async approveJob(jobId) {
    const job = jobQueue.jobs.get(jobId);
    if (job && job.status === 'waiting_approval') {
      job.status = 'pending';
      jobQueue.saveToDisk();
      void drainJobQueue();
    }
  },
  async retryJob(jobId, confirmUncertainOutput = false) {
    const result = jobQueue.retry(jobId, { confirmUncertainOutput });
    if (!result.success) throw new Error(result.message);
    // Refresh file download grants from backend before draining locally so retries never hit stale 404 tokens
    if (!result.job.is_test && shopToken && config.serverUrl) {
      try {
        const refreshed = await refreshJobGrants(jobId, true);
        if (refreshed?.files?.length) {
          jobQueue.updateStatus(jobId, 'pending', {
            files: refreshed.files,
            file_url: refreshed.file_url,
            print_config: refreshed.print_config || result.job.print_config
          });
        }
      } catch (err) {
        emitAgentLog('WARNING', `Could not refresh file grant prior to retry: ${err.message}`, { job_id: jobId });
      }
    }
    if (socket && socket.connected) {
      socket.emit('agent:job_update', { job_id: jobId, status: 'queued', retry_authorized: true });
    }
    void drainJobQueue();
    return result.job;
  }
};

async function refreshJobGrants(jobId, retryAuthorized = false) {
  const url = `${config.serverUrl.replace(/\/+$/, '')}/api/agent/jobs/${encodeURIComponent(jobId)}/refresh-grants`;
  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${shopToken}`
    },
    body: JSON.stringify({ retry_authorized: retryAuthorized })
  });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok || !json.success) {
    throw new Error(json.message || `Refresh grants failed with HTTP ${resp.status}`);
  }
  return json.data;
}

console.log('========================================================');
console.log('🖨️  PrintNest Universal Windows Print Agent (Cloud-Managed)');
console.log(`📡 Cloud Engine   : ${config.serverUrl}`);
console.log(`🔑 Credentials    : ${shopToken ? 'Configured (DPAPI Protected)' : 'Not Paired (Enter 6-digit code in Installer or --pair <code>)'}`);
console.log(`📦 Agent Version  : ${config.version}`);
console.log(`📄 SumatraPDF     : ${sumatraHealth.status} (${sumatraHealth.executablePath || sumatraHealth.error})`);
console.log(`⚙️  Control Mode   : Merchant Admin Portal Only (No local port open)`);
console.log('========================================================');

const autoAttemptedUpdateVersions = new Set();
let printerInventoryTimer = null;

function setupSocket() {
  if (socket) {
    try {
      socket.removeAllListeners();
      socket.disconnect();
    } catch {}
  }

  socket = io(config.serverUrl, {
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 5000,
    timeout: 10000
  });

  socket.on('connect', async () => {
    emitAgentLog('SUCCESS', `Connected to PrintNest Cloud Engine (${config.serverUrl})`, { source: 'socket' });
    if (cachedPrinters.length === 0) {
      await refreshPrinterInventory(true);
    }

    if (shopToken) {
      const capabilities = await queryAgentCapabilities();
      socket.emit('agent:register', {
        token: shopToken,
        version: config.version,
        execution_mode: config.execution_mode,
        capabilities,
        device_name: os.hostname(),
        printers: cachedPrinters,
        sumatra_health: sumatraHealth,
        update_status: updater.state,
        diagnostics: lastDiagnostics
      });
    } else {
      console.log('[Agent] Waiting for pairing code. Generate a 6-digit code in Merchant Admin -> Print Station & Agent and run --pair <code>.');
    }
  });

  socket.on('agent:authenticated', (data) => {
    shopName = data.shop_name || 'Paired Shop';
    selectedPrinterNames = Array.isArray(data.selected_printers) ? data.selected_printers : [];
    deviceTypeOverrides = data.device_types || {};
    deviceConfigs = data.device_configs || {};
    const serverMode = normalizeExecutionMode(data.execution_mode);
    if (serverMode) {
      config.execution_mode = serverMode;
      saveConfig();
    }
    cachedPrinters = applyDeviceTypeOverrides(cachedPrinters);
    writeRuntimeStatus({
      paired: true,
      connected: true,
      shopName,
      lastError: null,
      printerCount: cachedPrinters.length
    });
    void queryAgentCapabilities().then(capabilities => {
      socket?.emit('agent:mode_updated', { execution_mode: config.execution_mode, capabilities });
    });
    emitAgentLog('SUCCESS', `Authenticated for shop "${shopName}" (${selectedPrinterNames.length} active printer(s)).`, { source: 'socket' });

    if (heartbeatTimer) clearInterval(heartbeatTimer);
    let lastSentPrintersSig = '';
    let lastSentPrintersAt = 0;
    heartbeatTimer = setInterval(() => {
      if (!socket?.connected) return;
      void queryAgentCapabilities().then((capabilities) => {
        if (!socket?.connected) return;
        const printersSig = JSON.stringify(cachedPrinters.map(p => [p.name, p.is_online, p.is_busy, p.status?.state, p.alerts]));
        const nowMs = Date.now();
        const includePrinters = printersSig !== lastSentPrintersSig || (nowMs - lastSentPrintersAt) > 5 * 60 * 1000;
        if (includePrinters) {
          lastSentPrintersSig = printersSig;
          lastSentPrintersAt = nowMs;
        }
        socket.emit('agent:heartbeat', {
          version: config.version,
          ...(includePrinters ? { printers: cachedPrinters } : {}),
          capabilities,
          sumatra_health: sumatraHealth,
          update_status: updater.state,
          current_job: currentExecutingJob
        });
      }).catch(() => {});
      void drainJobQueue();
    }, 60_000);

    if (printerInventoryTimer) clearInterval(printerInventoryTimer);
    printerInventoryTimer = setInterval(async () => {
      await refreshPrinterInventory(true).catch(() => {});
    }, 45_000);

    const runAutoUpdateCheck = async () => {
      const checked = await updater.checkForUpdates();
      if (
        checked?.status === 'update_available' &&
        checked?.latest_version &&
        config.autoUpdate !== false &&
        !autoAttemptedUpdateVersions.has(checked.latest_version)
      ) {
        autoAttemptedUpdateVersions.add(checked.latest_version);
        emitAgentLog('INFO', `New PrintNest Agent v${checked.latest_version} available; starting automatic in-app update...`, { source: 'updater' });
        await updater.downloadAndApplyUpdate();
      }
    };
    if (updateTimer) clearInterval(updateTimer);
    void runAutoUpdateCheck();
    updateTimer = setInterval(() => {
      void runAutoUpdateCheck();
    }, 15 * 60 * 1000);

    // Detect Windows sleep/hibernation wake-up cleanly without disconnecting healthy live sockets
    if (globalThis.__printnestWakeWatchdog) {
      clearInterval(globalThis.__printnestWakeWatchdog);
    }
    let lastWakeTick = Date.now();
    globalThis.__printnestWakeWatchdog = setInterval(async () => {
      const now = Date.now();
      const elapsed = now - lastWakeTick;
      lastWakeTick = now;
      if (elapsed > 25_000 && shopToken) {
        await refreshPrinterInventory(true).catch(() => {});
        if (!socket?.connected || elapsed > 60_000) {
          emitAgentLog('INFO', `System wake-up detected (${Math.round(elapsed / 1000)}s pause); refreshing printers and reconnecting...`, { source: 'power' });
          try {
            if (socket) {
              socket.disconnect();
              socket.connect();
            }
          } catch (_) {}
        }
      }
    }, 10_000);

    // Flush recent logs on reconnect
    if (agentLogs.length) {
      socket.emit('agent:logs', { entries: agentLogs.slice(-25) });
    }

    // Automatically run non-printing diagnostic health probe on first connect so Backend Dispatch & Sumatra checks populate immediately
    if (!lastDiagnostics) {
      void runDiagnostics();
    }

    // Re-sync recently finished jobs whose terminal state was created while disconnected so the UI never stays stuck on "Processing & Printing...".
    const twoHoursAgo = Date.now() - 2 * 60 * 60 * 1000;
    for (const qJob of jobQueue.getAllJobs()) {
      if (!qJob?.job_id || qJob.server_synced) continue;
      const updatedMs = Date.parse(qJob.updated_at || qJob.enqueued_at || 0);
      if (Number.isFinite(updatedMs) && updatedMs < twoHoursAgo) continue;
      if (qJob.status === 'completed' || qJob.status === 'submitted') {
        socket?.emit('agent:job_update', {
          job_id: qJob.job_id,
          status: qJob.status === 'completed' ? 'ready' : 'submitted',
          printer_name: qJob.printer_name || null,
          is_test: qJob.is_test
        });
        jobQueue.updateStatus(qJob.job_id, qJob.status, { server_synced: true });
      } else if (qJob.status === 'failed' || qJob.status === 'uncertain') {
        socket?.emit('agent:job_update', {
          job_id: qJob.job_id,
          status: qJob.status === 'uncertain' ? 'needs_attention' : 'failed',
          error_message: qJob.error_message || null,
          printer_name: qJob.printer_name || null,
          retry_confirmation_required: qJob.status === 'uncertain',
          is_test: qJob.is_test
        });
        jobQueue.updateStatus(qJob.job_id, qJob.status, { server_synced: true });
      }
    }

    // Resume any unprinted jobs in the persistent queue
    void drainJobQueue();
  });

  socket.on('agent:error', (data) => {
    const errMsg = data?.message || 'Agent authentication failed';
    writeRuntimeStatus({ connected: false, lastError: errMsg, lastErrorCode: data?.code || null, requiredAgentVersion: data?.required_version || null });
    emitAgentLog('ERROR', `Authentication Error: ${errMsg}`, { source: 'socket', error_code: data?.code || null });
  });

  socket.on('agent:set_execution_mode', (data = {}) => {
    const nextMode = normalizeExecutionMode(data.execution_mode);
    if (!nextMode) {
      socket.emit('agent:mode_updated', { execution_mode: config.execution_mode, error_code: 'INVALID_EXECUTION_MODE' });
      return;
    }
    void requestExecutionMode(nextMode);
  });

  socket.on('connect_error', (err) => {
    writeRuntimeStatus({ connected: false, lastError: err?.message || 'Socket connect error' });
    appendPersistentLog('ERROR', `Connection to ${config.serverUrl} failed`, err?.message || '');
  });

  socket.on('agent:query_printers', async () => {
    emitAgentLog('INFO', 'Re-querying Windows Print Spooler...', { source: 'spooler' });
    await refreshPrinterInventory(true);
    socket.emit('agent:heartbeat', { printers: cachedPrinters, sumatra_health: sumatraHealth });
    void drainJobQueue();
  });

  socket.on('agent:set_default_printer', (data) => {
    if (data?.printer_name) {
      emitAgentLog('INFO', `Default printer preference updated: ${data.printer_name}`, { printer_name: data.printer_name });
      config.defaultPrinter = data.printer_name;
      saveConfig();
    }
  });

  socket.on('agent:set_printers', (data = {}) => {
    selectedPrinterNames = Array.isArray(data.printer_names) ? data.printer_names : [];
    if (data.device_types && typeof data.device_types === 'object') deviceTypeOverrides = data.device_types;
    if (data.device_configs && typeof data.device_configs === 'object') deviceConfigs = data.device_configs;
    cachedPrinters = applyDeviceTypeOverrides(cachedPrinters);
    if (data.default_printer !== undefined) {
      config.defaultPrinter = data.default_printer;
      saveConfig();
    }
    void drainJobQueue();
  });

  socket.on('agent:run_diagnostics', () => {
    void runDiagnostics();
  });

  socket.on('agent:check_updates', () => {
    void updater.checkForUpdates();
  });

  socket.on('agent:apply_update', () => {
    void updater.downloadAndApplyUpdate({ force: true });
  });

  socket.on('agent:restart', () => {
    emitAgentLog('WARNING', 'Restarting PrintNest Agent as requested...', { source: 'lifecycle' });
    const launcher = path.join(__dirname, 'LaunchPrintNest.vbs');
    if (process.platform === 'win32' && fs.existsSync(launcher)) {
      const ps = path.join(process.env.WINDIR || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
      const wscript = path.join(process.env.WINDIR || 'C:\\Windows', 'System32', 'wscript.exe');
      // Wait for this process to exit first so LaunchPrintNest.vbs's single-instance WMI check does not skip restart.
      const escapedWscript = wscript.replace(/'/g, "''");
      const escapedLauncher = launcher.replace(/'/g, "''");
      const restartCmd = `Start-Sleep -Milliseconds 1300; Start-Process -FilePath '${escapedWscript}' -ArgumentList '"${escapedLauncher}"','background' -WindowStyle Hidden`;
      const child = spawn(ps, ['-NoProfile', '-NonInteractive', '-Command', restartCmd], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true
      });
      child.unref();
    }
    setTimeout(() => process.exit(0), 250);
  });

  socket.on('NEW_PRINT_JOB', (job) => {
    if (!job?.job_id) {
      emitAgentLog('WARNING', 'Ignoring invalid job with no job_id.');
      return;
    }

    if (!jobQueue.enqueue(job)) {
      const existing = jobQueue.jobs.get(job.job_id);
      const canRequeueExisting = existing && (
        (['waiting_approval', 'failed', 'needs_attention', 'uncertain'].includes(existing.status) && (job.payment_collected || job.auto_print || job.retry_authorized))
        || (job.retry_authorized && !['downloading', 'printing'].includes(existing.status))
      );
      if (canRequeueExisting) {
        jobQueue.updateStatus(job.job_id, 'pending', {
          files: Array.isArray(job.files) && job.files.length ? job.files : existing.files,
          file_url: job.file_url || existing.file_url,
          print_config: job.print_config || existing.print_config,
          error_message: null,
          wait_reason: null
        });
        emitAgentLog('INFO', `Job re-queued (${job.retry_authorized ? 'authorized reprint' : 'fresh download grants'}).`, { job_id: job.job_id });
        void drainJobQueue();
        return;
      }
      emitAgentLog('WARNING', `Duplicate job ignored (local status: ${existing?.status || 'unknown'}).`, { job_id: job.job_id });
      if (existing?.status === 'completed' || existing?.status === 'submitted') {
        socket.emit('agent:job_update', { job_id: job.job_id, status: existing.status === 'completed' ? 'ready' : 'submitted', printer_name: existing.printer_name || null });
      } else if (['failed', 'uncertain', 'needs_attention'].includes(existing?.status)) {
        socket.emit('agent:job_update', {
          job_id: job.job_id,
          status: existing.status === 'needs_attention' ? 'needs_attention' : 'failed',
          error_message: existing.error_message || `Agent has this job recorded as ${existing.status}.`,
          retry_confirmation_required: existing.status === 'uncertain'
        });
      }
      return;
    }

    emitAgentLog('INFO', `Received job for ${job.customer_name || 'Walk-in'} (${job.file_name || 'Document.pdf'})`, { job_id: job.job_id });

    if (config.autoPrint === false && !job.is_test && !job.payment_collected && !job.auto_print) {
      jobQueue.updateStatus(job.job_id, 'waiting_approval');
      emitAgentLog('INFO', 'Job waiting for manual approval on local dashboard.', { job_id: job.job_id });
      return;
    }

    void drainJobQueue();
  });

  socket.on('disconnect', (reason) => {
    writeRuntimeStatus({ connected: false, lastError: reason ? `Disconnected (${reason})` : 'Disconnected' });
    emitAgentLog('WARNING', 'Disconnected from server. Reconnecting automatically with backoff...', { source: 'socket' });
  });
}

if (process.platform === 'win32') {
  try {
    agentMutexHold = await acquirePrintnestMutex('Global\\PrintNest_Agent', 5000);
  } catch (error) {
    console.error(`[Agent] Another PrintNest agent is already active or single-instance protection failed: ${error.message}`);
    if (packagedHome) process.exit(1);
  }
  process.once('exit', () => {
    try { agentMutexHold?.(); } catch {}
  });
}

setupSocket();

let isDrainingQueue = false;
let rerunDrainQueue = false;
let busyRetryTimer = null;

async function drainJobQueue() {
  if (pendingExecutionMode) return;
  if (isDrainingQueue) {
    rerunDrainQueue = true;
    return;
  }
  isDrainingQueue = true;
  try {
    do {
      rerunDrainQueue = false;
      const pendingJobs = jobQueue.getAllJobs().filter(item => item.status === 'pending');
      if (pendingJobs.length === 0) break;
      if (cachedPrinters.length === 0) {
      await refreshPrinterInventory(false);
    } else if ((Date.now() - lastDiscoveryAt) >= 35_000) {
      void refreshPrinterInventory(false).catch(() => {});
    }
      for (const job of pendingJobs) {
        if (pendingExecutionMode) return;
        const plan = resolveFileTargetPlan(job, cachedPrinters, selectedPrinterNames, busyPrinters);
        if (!plan.ready) {
          const previous = jobQueue.getJob?.(job.job_id) || job;
          jobQueue.updateStatus(job.job_id, 'pending', { wait_reason: plan.reason });
          // Keep the server/customer tracker in sync while this job waits for a
          // compatible selected device. Report only when the reason changes to
          // avoid emitting a status update on every heartbeat.
          if (socket?.connected && previous.wait_reason !== plan.reason) {
            socket.emit('agent:job_update', {
              job_id: job.job_id,
              status: 'waiting_for_printer',
              wait_reason: plan.reason,
              requested_device: plan.requestedDevice || ((job.print_config?.print_type === 'xerox' || job.print_config?.service_type === 'xerox') ? 'Xerox machine' : 'printer')
            });
          }
          if (!plan.waiting) failQueuedJob(job, plan.reason);
          else if (busyPrinters.size === 0 && !busyRetryTimer && /busy/i.test(String(plan.reason || ''))) {
            busyRetryTimer = setTimeout(() => {
              busyRetryTimer = null;
              void refreshPrinterInventory(true).then(() => drainJobQueue()).catch(() => {});
            }, 2500);
            busyRetryTimer.unref?.();
          }
          continue;
        }
        const printer = plan.primaryPrinter;
        const assignedPrinters = plan.printers?.length ? plan.printers : [printer];
        const assignedDeviceLabel = assignedPrinters.map(p => p.name).join(' + ');
        if (!jobQueue.claim(job.job_id)) continue;
        jobQueue.updateStatus(job.job_id, 'processing', { printer_name: assignedDeviceLabel, wait_reason: null });
        for (const p of assignedPrinters) busyPrinters.add(p.name);
        activePrintJobs += 1;
        void processPrintJob(job, printer, plan).finally(() => {
          for (const p of assignedPrinters) busyPrinters.delete(p.name);
          // Clear stale Windows is_busy flags for freed devices so the next queued job starts immediately
          // instead of waiting up to 45s for the next background inventory poll.
          const freedNames = new Set(assignedPrinters.map(p => p.name));
          let clearedStaleBusy = false;
          for (const cp of cachedPrinters) {
            if (freedNames.has(cp.name) && cp.is_busy && !busyPrinters.has(cp.name)) {
              cp.is_busy = false;
              if (cp.status?.state === 'busy') cp.status.state = 'idle';
              clearedStaleBusy = true;
            }
          }
          if (clearedStaleBusy) {
            void refreshPrinterInventory(true).then(() => drainJobQueue()).catch(() => {});
          }
          activePrintJobs = Math.max(0, activePrintJobs - 1);
          if (activePrintJobs === 0 && pendingExecutionMode) {
            void applyExecutionMode(pendingExecutionMode).finally(() => drainJobQueue());
          } else {
            void drainJobQueue();
          }
        });
      }
    } while (rerunDrainQueue);
  } finally {
    isDrainingQueue = false;
  }
}

function applyDeviceTypeOverrides(printers) {
  return printers.map(printer => ({
    ...printer,
    device_type: deviceConfigs[printer.name]?.device_type || deviceTypeOverrides[printer.name] || printer.device_type || 'printer'
  }));
}

function failQueuedJob(job, message) {
  jobQueue.updateStatus(job.job_id, 'failed', { error_message: message });
  emitAgentLog('ERROR', message, { job_id: job.job_id, printer_name: job.printer_name || null });
  socket?.emit('agent:job_update', { job_id: job.job_id, status: 'failed', error_message: message, printer_name: job.printer_name || null });
}

async function cleanupHungSumatraProcesses() {
  if (process.platform !== 'win32') return;
  await new Promise((resolve) => {
    try {
      const tk = spawn('taskkill', ['/F', '/IM', 'SumatraPDF.exe', '/T'], { windowsHide: true, stdio: 'ignore' });
      const t = setTimeout(() => { try { tk.kill(); } catch {} resolve(); }, 3000);
      tk.once('close', () => { clearTimeout(t); resolve(); });
      tk.once('error', () => { clearTimeout(t); resolve(); });
    } catch { resolve(); }
  });
}

async function processPrintJob(job, selectedPrinter, targetPlan = null) {
  const safeJobId = String(job.job_id).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  let jobFiles = Array.isArray(job.files) && job.files.length
    ? job.files
    : (job.file_url ? [{ url: job.file_url, original_name: job.file_name }] : []);
  let processStarted = false;
  let submitted = false;
  let releasePrintMutex = async () => {};
  const targetPrintersList = Array.isArray(targetPlan?.printers) && targetPlan.printers.length
    ? targetPlan.printers
    : [selectedPrinter];
  const deviceSummaryLabel = targetPrintersList.map(p => p.name).join(' + ');
  currentExecutingJob = { job_id: job.job_id, printer_name: deviceSummaryLabel, started_at: new Date().toISOString() };

  try {
    const requestedMode = assertExecutionModeMatch(job.execution_mode || config.execution_mode || 'normal', config.execution_mode || 'normal');
    if (requestedMode === 'interactive') {
      const capabilities = await queryAgentCapabilities();
      if (!capabilities.desktop_unlocked) {
        throw Object.assign(new Error('Windows desktop is locked or non-interactive. Unlock this PC to print.'), {
          code: 'DESKTOP_LOCKED',
          error_code: 'DESKTOP_LOCKED',
          submitted: false
        });
      }
      const expectedSumatra = String(config.sumatraVersion || '3.6.1');
      const reasons = interactivePreflightFailures({
        desktopUnlocked: capabilities.desktop_unlocked,
        sumatraHealthy: capabilities.sumatra_healthy,
        sumatraVersion: sumatraHealth?.version,
        requiredSumatraVersion: expectedSumatra
      });
      if (reasons.length) {
        throw Object.assign(new Error(reasons.join(' ')), {
          code: 'INTERACTIVE_PRECHECK_FAILED',
          error_code: 'INTERACTIVE_PRECHECK_FAILED',
          submitted: false
        });
      }
      await cleanupHungSumatraProcesses();
    }
    if (jobFiles.length === 0) {
      throw new Error('This order does not include any printable document file.');
    }

    if (cachedPrinters.length === 0) {
      await refreshPrinterInventory(false);
    } else if ((Date.now() - lastDiscoveryAt) >= 35_000) {
      void refreshPrinterInventory(false).catch(() => {});
    }
    const verifiedPrintersByName = new Map();
    if (Array.isArray(targetPlan?.assignments) && targetPlan.assignments.length > 0) {
      for (const assignment of targetPlan.assignments) {
        const cfg = assignment.printConfig || job.print_config || {};
        const matched = findCompatiblePrinter(cachedPrinters, {
          colorMode: cfg.color_mode || 'bw',
          sides: cfg.sides || 'single',
          paperSize: cfg.paper_size || 'A4',
          preferredName: assignment.printer?.name || selectedPrinter.name
        });
        if (!matched) throw new Error(`Selected printer "${assignment.printer?.name || selectedPrinter.name}" is offline, busy, or incompatible.`);
        if (!job.is_test && !selectedPrinterNames.includes(matched.name)) {
          throw new Error(`Selected printer "${matched.name}" is no longer enabled for this shop.`);
        }
        verifiedPrintersByName.set(matched.name, matched);
      }
    }
    const currentPrinter = verifiedPrintersByName.get(selectedPrinter.name) || findCompatiblePrinter(cachedPrinters, {
      colorMode: job.print_config?.color_mode || 'bw',
      sides: job.print_config?.sides || 'single',
      paperSize: job.print_config?.paper_size || 'A4',
      preferredName: selectedPrinter.name
    });
    if (!currentPrinter) throw new Error(`Selected printer "${selectedPrinter.name}" is offline, busy, or incompatible.`);
    if (!job.is_test && !selectedPrinterNames.includes(currentPrinter.name)) {
      throw new Error(`Selected printer "${currentPrinter.name}" is no longer enabled for this shop.`);
    }

    const jobConfig = { ...job.print_config, printer_name: currentPrinter.name };

    // Stage 1: Downloading
    jobQueue.updateStatus(job.job_id, 'downloading', { printer_name: deviceSummaryLabel, error_message: null });
    socket?.emit('agent:job_update', { job_id: job.job_id, status: 'downloading', printer_name: deviceSummaryLabel, is_test: job.is_test });
    emitAgentLog('INFO', `Downloading ${jobFiles.length} document(s)...`, { job_id: job.job_id, printer_name: deviceSummaryLabel });

    let refreshPromise = null;
    const downloadOne = async (index) => {
      const file = jobFiles[index];
      const localFilePath = path.join(cacheDir, `${safeJobId}_${index + 1}.pdf`);
      try {
        await downloadDocument(file.url, localFilePath, config.serverUrl);
      } catch (dlErr) {
        if (dlErr.statusCode === 404 && !job.is_test && shopToken) {
          if (!refreshPromise) {
            emitAgentLog('WARNING', 'Download returned HTTP 404 (expired or consumed grant); requesting fresh authorized grant...', { job_id: job.job_id, printer_name: currentPrinter.name });
            refreshPromise = refreshJobGrants(job.job_id, Boolean(job.retry_authorized)).then((refreshed) => {
              if (Array.isArray(refreshed?.files)) {
                jobFiles = refreshed.files;
                jobQueue.updateStatus(job.job_id, 'downloading', { files: refreshed.files, file_url: refreshed.file_url });
              }
              return refreshed;
            });
          }
          const refreshed = await refreshPromise;
          if (Array.isArray(refreshed?.files) && refreshed.files[index]?.url) {
            await downloadDocument(refreshed.files[index].url, localFilePath, config.serverUrl);
          } else {
            throw dlErr;
          }
        } else {
          throw dlErr;
        }
      }
      return { localFilePath, file };
    };
    const localFiles = await Promise.all(jobFiles.map((_, index) => downloadOne(index)));

    // Stage 2: Validating PDF and SumatraPDF executable
    jobQueue.updateStatus(job.job_id, 'validating', { printer_name: currentPrinter.name });
    socket?.emit('agent:job_update', { job_id: job.job_id, status: 'validating', printer_name: currentPrinter.name, is_test: job.is_test });

    if (sumatraHealth?.status !== 'PASS') {
      sumatraHealth = await ensureSumatraProvisioned({
        config,
        agentHome: __dirname,
        saveConfig,
        autoDownload: true,
        verifyExecution: true,
        logger: console
      });
      if (sumatraHealth.status === 'FAIL') {
        throw new Error(sumatraHealth.error || 'SumatraPDF print engine is unavailable or failed health verification.');
      }
    }

    const validatedFiles = await Promise.all(localFiles.map(async (item) => ({
      printablePath: await ensurePrintablePdf(item.localFilePath),
      settings: item.file.settings || {}
    })));

    // Stage 3: Printing
    jobQueue.updateStatus(job.job_id, 'printing', { printer_name: deviceSummaryLabel });
    socket?.emit('agent:job_update', { job_id: job.job_id, status: 'printing', printer_name: deviceSummaryLabel, is_test: job.is_test });

    let lastSpoolResult = null;
    releasePrintMutex = await acquirePrintnestMutex('Global\\PrintNest_JobExec', config.printMutexTimeoutMs || 120000);
    try {
      // Group files by target physical printer so independent devices (e.g., Printer + Xerox) print concurrently
      // while files targeting the same device strictly execute in their original file order.
      const filesByPrinter = new Map();
      for (let fileIdx = 0; fileIdx < validatedFiles.length; fileIdx += 1) {
        const item = validatedFiles[fileIdx];
        const assignment = targetPlan?.assignments?.[fileIdx] || null;
        const targetPrinter = (assignment?.printer?.name && verifiedPrintersByName.get(assignment.printer.name)) || assignment?.printer || currentPrinter;
        const printConfig = assignment?.printConfig
          ? { ...assignment.printConfig }
          : mergeFilePrintSettings(jobConfig, item.settings);
        printConfig.printer_name = targetPrinter.name;
        const key = String(targetPrinter.name || '__default__').toLowerCase();
        if (!filesByPrinter.has(key)) filesByPrinter.set(key, []);
        filesByPrinter.get(key).push({ item, targetPrinter, printConfig, fileIdx });
      }

      const aggregatedWarnings = [];
      let anyFallback = false;
      const resultsInOrder = new Array(validatedFiles.length);

      await Promise.all(Array.from(filesByPrinter.values()).map(async (group) => {
        for (const entry of group) {
          const res = await printPdfWithSettings(entry.item.printablePath, entry.printConfig, {
            sumatraPath: config.sumatraPath,
            printerCapabilities: entry.targetPrinter,
            printers: cachedPrinters,
            tempDirectory: cacheDir,
            interactiveUi: requestedMode === 'interactive',
            nativePrinterPath,
            engine: config.printEngine || (requestedMode === 'normal' ? 'sumatra' : undefined),
            uiAutomationTimeoutMs: requestedMode === 'interactive' ? 15000 : (config.uiAutomationTimeoutMs || 15000),
            spoolerTimeoutMs: config.spoolerTimeoutMs || 1200,
            timeout: requestedMode === 'interactive' ? 45000 : (config.printTimeoutMs || 120000),
            onProgress: progress => socket?.emit('agent:job_update', {
              job_id: job.job_id,
              status: 'printing',
              printer_name: entry.targetPrinter.name,
              progress
            }),
            onSubmitted: () => {
              if (!processStarted) {
                processStarted = true;
                jobQueue.updateStatus(job.job_id, 'submitted', { printer_name: deviceSummaryLabel });
              }
            }
          });
          resultsInOrder[entry.fileIdx] = res;
          if (Array.isArray(res?.warnings)) aggregatedWarnings.push(...res.warnings);
          if (res?.settingsFallback) anyFallback = true;
        }
      }));

      const validResults = resultsInOrder.filter(Boolean);
      const tailResult = validResults.at(-1) || null;
      if (tailResult) {
        lastSpoolResult = {
          ...tailResult,
          spoolerCompletion: validResults.every(r => r.spoolerCompletion === 'confirmed') ? 'confirmed' : tailResult.spoolerCompletion,
          settingsFallback: anyFallback,
          warnings: aggregatedWarnings
        };
      }
    } finally {
      await releasePrintMutex();
      releasePrintMutex = async () => {};
    }

    const spoolConfirmed = lastSpoolResult?.spoolerCompletion === 'confirmed';
    const nextQueueStatus = spoolConfirmed ? 'completed' : 'submitted';
    const nextServerStatus = spoolConfirmed ? 'ready' : 'submitted';
    const completionBasis = spoolConfirmed
      ? 'Windows Spooler confirmed print completion'
      : (lastSpoolResult?.spoolerCompletion === 'spooling' ? 'Windows Spooler actively spooling job' : 'Submitted to Windows Print Spooler');

    if (lastSpoolResult?.settingsFallback || (lastSpoolResult?.warnings || []).length) {
      emitAgentLog('WARNING', `Print submitted with driver setting fallback: ${(lastSpoolResult.warnings || []).join('; ') || 'one or more requested settings used driver defaults.'}`, {
        job_id: job.job_id, printer_name: deviceSummaryLabel, settings_fallback: true
      });
    }
    emitAgentLog('SUCCESS', `${completionBasis} on ${deviceSummaryLabel}${requestedMode === 'interactive' ? ' through the Automated Print Agent dialog' : ''}.`, { job_id: job.job_id, printer_name: deviceSummaryLabel });
    const syncedNow = Boolean(socket?.connected);
    jobQueue.updateStatus(job.job_id, nextQueueStatus, { printer_name: deviceSummaryLabel, completion_basis: completionBasis, server_synced: syncedNow });
    submitted = true;
    socket?.emit('agent:job_update', {
      job_id: job.job_id,
      status: nextServerStatus,
      spooler_completion: lastSpoolResult?.spoolerCompletion || 'not_observable',
      spooler_job_id: lastSpoolResult?.spoolerJobId || null,
      settings_fallback: Boolean(lastSpoolResult?.settingsFallback || (lastSpoolResult?.warnings || []).length),
      warnings: lastSpoolResult?.warnings || [],
      printer_name: deviceSummaryLabel,
      is_test: job.is_test
    });
  } catch (err) {
    const uncertain = Boolean(err.submitted || processStarted);
    const localState = uncertain ? 'uncertain' : 'failed';
    const serverState = uncertain ? 'needs_attention' : 'failed';
    emitAgentLog('ERROR', `Print job ${localState}: ${err.message}`, { job_id: job.job_id, printer_name: selectedPrinter.name });
    const errSyncedNow = Boolean(socket?.connected);
    jobQueue.updateStatus(job.job_id, localState, {
      error_message: err.message,
      error_code: err.error_code || err.code || null,
      printer_name: selectedPrinter.name,
      stdout: err.stdout || '',
      stderr: err.stderr || '',
      process_exit_code: err.code ?? null,
      retry_confirmation_required: uncertain,
      server_synced: errSyncedNow
    });
    socket?.emit('agent:job_update', {
      job_id: job.job_id,
      status: serverState,
      error_message: err.message,
      message: err.message,
      error_code: err.error_code || err.code || null,
      printer_name: selectedPrinter.name,
      retry_confirmation_required: uncertain,
      is_test: job.is_test
    });
  } finally {
    try { await releasePrintMutex(); } catch {}
    currentExecutingJob = null;
    if (config.autoDeleteAfterPrint || !submitted) {
      for (const name of fs.readdirSync(cacheDir).filter(name => name.startsWith(`${safeJobId}_`) && (name.endsWith('.pdf') || name.endsWith('.tmp')))) {
        const fullPath = path.resolve(cacheDir, name);
        if (!fullPath.startsWith(`${path.resolve(cacheDir)}${path.sep}`)) continue;
        try { fs.unlinkSync(fullPath); } catch (_) { /* best-effort cleanup */ }
      }
    }
  }
}
