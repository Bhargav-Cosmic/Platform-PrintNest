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
import { startAgentDashboardServer } from './src/agentUi.js';
import { mergeFilePrintSettings, selectPrinterForJob } from './src/jobScheduler.js';
import { ensureSumatraProvisioned } from './src/sumatraProvisioner.js';
import { AgentUpdater } from './src/updater.js';

const packagedHome = process.env.PRINTNEST_AGENT_HOME || '';
const __dirname = path.resolve(packagedHome || path.dirname(path.resolve(process.argv[1] || '.')));
dotenv.config({ path: path.join(__dirname, packagedHome ? '.env' : '../.env') });

const AGENT_VERSION = '1.1.0';
const configPath = path.join(__dirname, 'config.json');
let config = {
  serverUrl: 'http://localhost:5000',
  shopToken: '',
  version: AGENT_VERSION,
  silentPrint: true,
  autoPrint: true,
  autoDeleteAfterPrint: true,
  sumatraPath: path.join(__dirname, 'tools', 'SumatraPDF', 'SumatraPDF.exe'),
  uiPort: 4820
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
  config.version = AGENT_VERSION;
  if (!config.sumatraPath || /^sumatrapdf(?:\.exe)?$/i.test(String(config.sumatraPath).trim()) || !fs.existsSync(config.sumatraPath)) {
    if (fs.existsSync(candidateSumatra)) {
      config.sumatraPath = path.resolve(candidateSumatra);
    }
  }
  saveConfig();
  console.log(`PrintNest Agent config migrated cleanly (v${config.version}, sumatraPath=${config.sumatraPath}).`);
  process.exit(0);
}

// Always reflect actual running code version
config.version = AGENT_VERSION;

// Installer/runtime smoke check: validates the bundled app, config, and dependencies without pairing or printing.
if (process.argv[2] === '--self-test') {
  if (!config.serverUrl) throw new Error('PrintNest server URL is not configured.');
  if (packagedHome && !fs.existsSync(configPath)) throw new Error('Installed PrintNest configuration is missing.');
  console.log(`PrintNest Agent startup check passed (${config.version}).`);
  process.exit(0);
}

// In local development, follow the backend's selected port when 5000 is occupied
try {
  const configuredUrl = new URL(config.serverUrl);
  if (['localhost', '127.0.0.1'].includes(configuredUrl.hostname)) {
    const selectedPort = fs.readFileSync(path.join(__dirname, '../server/.port'), 'utf8').trim();
    if (selectedPort) config.serverUrl = `${configuredUrl.protocol}//${configuredUrl.hostname}:${selectedPort}`;
  }
} catch { /* Use configured URL */ }

// CLI pairing mode: node agent.js --pair 123456
if (process.argv[2] === '--pair') {
  const code = process.argv[3] || '';
  if (!/^\d{6}$/.test(code)) {
    console.error('Usage: node agent.js --pair 123456');
    process.exit(1);
  }
  try {
    console.log(`[Agent] Pairing with code ${code} at ${config.serverUrl}...`);
    const result = await pairAgent(config.serverUrl, code);
    console.log(`[Agent] ✅ Paired successfully with ${result.shop_name}! Token secured with Windows DPAPI.`);
    process.exit(0);
  } catch (err) {
    console.error(`[Agent] ❌ Pairing failed:`, err.message);
    process.exit(1);
  }
}

// Local cache directory
const cacheDir = path.join(__dirname, 'cache');
if (!fs.existsSync(cacheDir)) {
  fs.mkdirSync(cacheDir, { recursive: true });
}

// Structured redacted log buffer
const agentLogs = [];
function scrubLogText(text) {
  return String(text || '')
    .replace(/pn_agent_[a-f0-9]+/gi, '[REDACTED]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/\/api\/files\/[a-f0-9]{16,}/gi, '/api/files/[TOKEN]');
}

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

let lastDiscoveryAt = 0;
let discoveryInFlight = null;

async function refreshPrinterInventory(force = false) {
  const now = Date.now();
  if (!force && cachedPrinters.length > 0 && (now - lastDiscoveryAt) < 10_000) {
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
  uiPort: config.uiPort || 4820,
  isBusy: () => busyPrinters.size > 0 || Boolean(currentExecutingJob),
  onStatusChange: (st) => {
    if (socket?.connected) socket.emit('agent:update_status', st);
  },
  onBeforeExitForUpdate: async (targetVersion) => {
    emitAgentLog('INFO', `Handing off process for silent update to v${targetVersion}...`, { source: 'updater' });
    setTimeout(() => process.exit(0), 500);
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

// Start Embedded Web GUI for local status & control
startAgentDashboardServer(agentContext, config.uiPort || 4820);

console.log('========================================================');
console.log('🖨️  PrintNest Universal Windows Print Agent');
console.log(`📡 Cloud Engine   : ${config.serverUrl}`);
console.log(`🔑 Credentials    : ${shopToken ? 'Configured (DPAPI Protected)' : 'Not Paired (Run --pair <code> or use Dashboard)'}`);
console.log(`📦 Agent Version  : ${config.version}`);
console.log(`📄 SumatraPDF     : ${sumatraHealth.status} (${sumatraHealth.executablePath || sumatraHealth.error})`);
console.log(`🖥️  Local Dashboard: http://127.0.0.1:${config.uiPort || 4820}`);
console.log('========================================================');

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
    reconnectionDelayMax: 10000
  });

  socket.on('connect', async () => {
    emitAgentLog('SUCCESS', `Connected to PrintNest Cloud Engine (${config.serverUrl})`, { source: 'socket' });
    if (cachedPrinters.length === 0) {
      await refreshPrinterInventory(true);
    }

    if (shopToken) {
      socket.emit('agent:register', {
        token: shopToken,
        version: config.version,
        device_name: os.hostname(),
        printers: cachedPrinters,
        sumatra_health: sumatraHealth,
        update_status: updater.state,
        diagnostics: lastDiagnostics
      });
    } else {
      console.log('[Agent] Waiting for pairing code. Open http://127.0.0.1:4820 or run: node agent.js --pair <code>');
    }
  });

  socket.on('agent:authenticated', (data) => {
    shopName = data.shop_name || 'Paired Shop';
    selectedPrinterNames = Array.isArray(data.selected_printers) ? data.selected_printers : [];
    deviceTypeOverrides = data.device_types || {};
    deviceConfigs = data.device_configs || {};
    emitAgentLog('SUCCESS', `Authenticated for shop "${shopName}" (${selectedPrinterNames.length} active printer(s)).`, { source: 'socket' });

    if (heartbeatTimer) clearInterval(heartbeatTimer);
    heartbeatTimer = setInterval(async () => {
      await refreshPrinterInventory(true);
      socket.emit('agent:heartbeat', {
        version: config.version,
        printers: cachedPrinters,
        sumatra_health: sumatraHealth,
        update_status: updater.state,
        current_job: currentExecutingJob
      });
      void drainJobQueue();
    }, 30_000);

    if (updateTimer) clearInterval(updateTimer);
    void updater.checkForUpdates();
    updateTimer = setInterval(() => {
      void updater.checkForUpdates();
    }, 6 * 60 * 60 * 1000);

    // Flush recent logs on reconnect
    if (agentLogs.length) {
      socket.emit('agent:logs', { entries: agentLogs.slice(-25) });
    }

    // Resume any unprinted jobs in the persistent queue
    void drainJobQueue();
  });

  socket.on('agent:error', (data) => {
    emitAgentLog('ERROR', `Authentication Error: ${data.message}`, { source: 'socket' });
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
    void updater.downloadAndApplyUpdate();
  });

  socket.on('agent:restart', () => {
    emitAgentLog('WARNING', 'Restarting PrintNest Agent as requested...', { source: 'lifecycle' });
    const launcher = path.join(__dirname, 'LaunchPrintNest.vbs');
    if (process.platform === 'win32' && fs.existsSync(launcher)) {
      const wscript = path.join(process.env.WINDIR || 'C:\\Windows', 'System32', 'wscript.exe');
      const child = spawn(wscript, [launcher, 'background'], { detached: true, stdio: 'ignore', windowsHide: true });
      child.unref();
    }
    setTimeout(() => process.exit(0), 600);
  });

  socket.on('NEW_PRINT_JOB', (job) => {
    if (!job?.job_id) {
      emitAgentLog('WARNING', 'Ignoring invalid job with no job_id.');
      return;
    }

    if (!jobQueue.enqueue(job)) {
      const existing = jobQueue.jobs.get(job.job_id);
      if ((job.payment_collected || job.auto_print || job.retry_authorized) && existing && ['waiting_approval', 'failed', 'needs_attention', 'uncertain'].includes(existing.status)) {
        jobQueue.updateStatus(job.job_id, 'pending', {
          files: Array.isArray(job.files) && job.files.length ? job.files : existing.files,
          file_url: job.file_url || existing.file_url,
          print_config: job.print_config || existing.print_config,
          error_message: null,
          wait_reason: null
        });
        emitAgentLog('INFO', `Job re-queued with fresh download grants.`, { job_id: job.job_id });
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

  socket.on('disconnect', () => {
    emitAgentLog('WARNING', 'Disconnected from server. Reconnecting automatically with backoff...', { source: 'socket' });
  });
}

setupSocket();

async function drainJobQueue() {
  const pendingJobs = jobQueue.getAllJobs().filter(item => item.status === 'pending');
  if (pendingJobs.length === 0) return;
  await refreshPrinterInventory(false);
  for (const job of pendingJobs) {
    const choice = selectPrinterForJob(job, cachedPrinters, selectedPrinterNames, busyPrinters);
    if (!choice.printer) {
      jobQueue.updateStatus(job.job_id, 'pending', { wait_reason: choice.reason });
      if (!choice.waiting) failQueuedJob(job, choice.reason);
      continue;
    }
    const printer = choice.printer;
    if (!jobQueue.claim(job.job_id)) continue;
    jobQueue.updateStatus(job.job_id, 'processing', { printer_name: printer.name, wait_reason: null });
    busyPrinters.add(printer.name);
    void processPrintJob(job, printer).finally(() => {
      busyPrinters.delete(printer.name);
      void drainJobQueue();
    });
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

async function processPrintJob(job, selectedPrinter) {
  const safeJobId = String(job.job_id).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  let jobFiles = Array.isArray(job.files) && job.files.length
    ? job.files
    : (job.file_url ? [{ url: job.file_url, original_name: job.file_name }] : []);
  let processStarted = false;
  let submitted = false;
  currentExecutingJob = { job_id: job.job_id, printer_name: selectedPrinter.name, started_at: new Date().toISOString() };

  try {
    if (jobFiles.length === 0) {
      throw new Error('This order does not include any printable document file.');
    }

    await refreshPrinterInventory(false);
    const currentPrinter = findCompatiblePrinter(cachedPrinters, {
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
    jobQueue.updateStatus(job.job_id, 'downloading', { printer_name: currentPrinter.name, error_message: null });
    socket?.emit('agent:job_update', { job_id: job.job_id, status: 'downloading', printer_name: currentPrinter.name, is_test: job.is_test });
    emitAgentLog('INFO', `Downloading ${jobFiles.length} document(s)...`, { job_id: job.job_id, printer_name: currentPrinter.name });

    const localFiles = [];
    let refreshedOnce = false;
    for (let index = 0; index < jobFiles.length; index += 1) {
      const file = jobFiles[index];
      const localFilePath = path.join(cacheDir, `${safeJobId}_${index + 1}.pdf`);
      try {
        await downloadDocument(file.url, localFilePath, config.serverUrl);
      } catch (dlErr) {
        if (dlErr.statusCode === 404 && !job.is_test && !refreshedOnce && shopToken) {
          refreshedOnce = true;
          emitAgentLog('WARNING', 'Download returned HTTP 404 (expired or consumed grant); requesting fresh authorized grant...', { job_id: job.job_id, printer_name: currentPrinter.name });
          const refreshed = await refreshJobGrants(job.job_id, Boolean(job.retry_authorized));
          if (Array.isArray(refreshed?.files) && refreshed.files[index]?.url) {
            jobFiles = refreshed.files;
            jobQueue.updateStatus(job.job_id, 'downloading', { files: refreshed.files, file_url: refreshed.file_url });
            await downloadDocument(jobFiles[index].url, localFilePath, config.serverUrl);
          } else {
            throw dlErr;
          }
        } else {
          throw dlErr;
        }
      }
      localFiles.push({ localFilePath, file });
    }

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

    const validatedFiles = [];
    for (const item of localFiles) {
      const printablePath = await ensurePrintablePdf(item.localFilePath);
      validatedFiles.push({ printablePath, settings: item.file.settings || {} });
    }

    // Stage 3: Printing
    jobQueue.updateStatus(job.job_id, 'printing', { printer_name: currentPrinter.name });
    socket?.emit('agent:job_update', { job_id: job.job_id, status: 'printing', printer_name: currentPrinter.name, is_test: job.is_test });

    let lastSpoolResult = null;
    for (const item of validatedFiles) {
      const printConfig = mergeFilePrintSettings(jobConfig, item.settings);
      printConfig.printer_name = currentPrinter.name;
      lastSpoolResult = await printPdfWithSettings(item.printablePath, printConfig, {
        sumatraPath: config.sumatraPath,
        printerCapabilities: currentPrinter,
        printers: cachedPrinters,
        tempDirectory: cacheDir,
        timeout: config.printTimeoutMs || 120000,
        onSubmitted: () => {
          processStarted = true;
          jobQueue.updateStatus(job.job_id, 'submitted', { printer_name: currentPrinter.name });
        }
      });
    }

    const spoolConfirmed = lastSpoolResult?.spoolerCompletion === 'confirmed';
    const nextQueueStatus = spoolConfirmed ? 'completed' : 'submitted';
    const nextServerStatus = spoolConfirmed ? 'ready' : 'submitted';
    const completionBasis = spoolConfirmed
      ? 'Windows Spooler confirmed print completion'
      : (lastSpoolResult?.spoolerCompletion === 'spooling' ? 'Windows Spooler actively spooling job' : 'Submitted to Windows Print Spooler');

    emitAgentLog('SUCCESS', `${completionBasis} on ${currentPrinter.name}.`, { job_id: job.job_id, printer_name: currentPrinter.name });
    jobQueue.updateStatus(job.job_id, nextQueueStatus, { printer_name: currentPrinter.name, completion_basis: completionBasis });
    submitted = true;
    socket?.emit('agent:job_update', {
      job_id: job.job_id,
      status: nextServerStatus,
      spooler_completion: lastSpoolResult?.spoolerCompletion || 'not_observable',
      printer_name: currentPrinter.name,
      is_test: job.is_test
    });
  } catch (err) {
    const uncertain = Boolean(err.submitted || processStarted);
    const localState = uncertain ? 'uncertain' : 'failed';
    const serverState = uncertain ? 'needs_attention' : 'failed';
    emitAgentLog('ERROR', `Print job ${localState}: ${err.message}`, { job_id: job.job_id, printer_name: selectedPrinter.name });
    jobQueue.updateStatus(job.job_id, localState, {
      error_message: err.message,
      printer_name: selectedPrinter.name,
      stdout: err.stdout || '',
      stderr: err.stderr || '',
      process_exit_code: err.code ?? null,
      retry_confirmation_required: uncertain
    });
    socket?.emit('agent:job_update', {
      job_id: job.job_id,
      status: serverState,
      error_message: err.message,
      printer_name: selectedPrinter.name,
      retry_confirmation_required: uncertain,
      is_test: job.is_test
    });
  } finally {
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
