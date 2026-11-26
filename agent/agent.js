import io from 'socket.io-client';
import fs from 'fs';
import path from 'path';
import os from 'os';
import dotenv from 'dotenv';

import { readProtectedToken, storeProtectedToken, removeProtectedToken, pairAgent } from './src/security.js';
import { discoverWindowsPrinters, findCompatiblePrinter } from './src/printerDiscovery.js';
import { DurableJobQueue } from './src/jobQueue.js';
import { downloadDocument, ensurePrintablePdf, printPdfWithSettings } from './src/printEngine.js';
import { startAgentDashboardServer } from './src/agentUi.js';
import { mergeFilePrintSettings, selectPrinterForJob } from './src/jobScheduler.js';

const packagedHome = process.env.PRINTNEST_AGENT_HOME || '';
const __dirname = path.resolve(packagedHome || path.dirname(path.resolve(process.argv[1] || '.')));
dotenv.config({ path: path.join(__dirname, packagedHome ? '.env' : '../.env') });

// Load configuration
const configPath = path.join(__dirname, 'config.json');
let config = {
  serverUrl: 'http://localhost:5000',
  shopToken: '',
  version: 'v1.4.0-win64',
  silentPrint: true,
  autoPrint: true,
  autoDeleteAfterPrint: true,
  sumatraPath: 'SumatraPDF.exe',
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

function saveConfig() {
  try {
    fs.writeFileSync(configPath, JSON.stringify(config, null, 2), 'utf8');
  } catch (err) {
    console.warn('[Agent] Could not save config.json:', err.message);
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
const busyPrinters = new Set();
let heartbeatTimer = null;
let shopName = '';
let socket = null;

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

// Discover Windows printers immediately on startup so hardware status is available offline or online
try {
  await refreshPrinterInventory(true);
  console.log(`[Agent] Initial detection found ${cachedPrinters.length} Windows printer(s).`);
  if (cachedPrinters.length === 0) {
    setTimeout(async () => {
      try {
        const retried = await refreshPrinterInventory(true);
        if (retried.length > 0) {
          console.log(`[Agent] Retry detection found ${retried.length} Windows printer(s).`);
          if (socket?.connected) socket.emit('agent:heartbeat', { printers: cachedPrinters });
        }
      } catch (_) {}
    }, 3000);
  }
} catch (err) {
  console.warn('[Agent] Initial printer detection warning:', err.message);
}

const agentContext = {
  config,
  get shopToken() { return shopToken; },
  set shopToken(val) { shopToken = val; },
  get shopName() { return shopName; },
  get cachedPrinters() { return cachedPrinters; },
  jobQueue,
  get socket() { return socket; },
  async pair(code, targetServerUrl) {
    if (targetServerUrl && String(targetServerUrl).trim()) {
      config.serverUrl = String(targetServerUrl).trim().replace(/\/+$/, '');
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
    saveConfig();
    setupSocket();
    return { success: true, serverUrl: config.serverUrl };
  },
  async refreshPrinters() {
    await refreshPrinterInventory(true);
    if (socket && socket.connected) {
      socket.emit('agent:heartbeat', { printers: cachedPrinters });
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
    if (socket && socket.connected) {
      socket.emit('agent:job_update', { job_id: jobId, status: 'queued', retry_authorized: true });
    }
    void drainJobQueue();
    return result.job;
  }
};

// Start Embedded Web GUI for local status & control
startAgentDashboardServer(agentContext, config.uiPort || 4820);

console.log('========================================================');
console.log('🖨️  PrintNest Universal Windows Print Agent');
console.log(`📡 Cloud Engine   : ${config.serverUrl}`);
console.log(`🔑 Credentials    : ${shopToken ? 'Configured (DPAPI Protected)' : 'Not Paired (Run --pair <code> or use Dashboard)'}`);
console.log(`📦 Agent Version  : ${config.version}`);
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
    console.log(`\n[Agent] ✅ Connected to PrintNest Cloud Engine (Socket ID: ${socket.id})`);
    if (cachedPrinters.length === 0) {
      await refreshPrinterInventory(true);
    }
    console.log(`[Agent] Synchronizing ${cachedPrinters.length} local printer(s):`);
    cachedPrinters.forEach((p, idx) => {
      console.log(`   ${idx + 1}. [${p.is_default ? 'DEFAULT' : 'PRINTER'}] ${p.name} (${p.type.toUpperCase()}) - ${p.is_online ? 'Ready' : 'Offline'}`);
    });

    if (shopToken) {
      socket.emit('agent:register', {
        token: shopToken,
        version: config.version,
        device_name: os.hostname(),
        printers: cachedPrinters
      });
    } else {
      console.log('[Agent] Waiting for pairing code. Open http://127.0.0.1:4820 or run: node agent.js --pair <code>');
    }
  });

  socket.on('agent:authenticated', (data) => {
    shopName = data.shop_name || 'Paired Shop';
    selectedPrinterNames = Array.isArray(data.selected_printers) ? data.selected_printers : [];
    deviceTypeOverrides = data.device_types || {};
    console.log(`\n========================================================`);
    console.log(`🎉 AGENT ACTIVE & AUTHENTICATED: ${shopName}`);
    console.log(`⚡ Listening for customer print orders...`);
    console.log(`========================================================\n`);

    if (heartbeatTimer) clearInterval(heartbeatTimer);
    heartbeatTimer = setInterval(async () => {
      await refreshPrinterInventory(true);
      socket.emit('agent:heartbeat', { printers: cachedPrinters });
      void drainJobQueue();
    }, 30_000);

    // Resume any unprinted jobs in the persistent queue
    void drainJobQueue();
  });

  socket.on('agent:error', (data) => {
    console.error(`\n[Agent] ❌ Authentication Error: ${data.message}`);
    console.error(`Re-pair this computer from the shop dashboard with a fresh one-time code.\n`);
  });

  // Real-time printer query and configuration events
  socket.on('agent:query_printers', async () => {
    console.log('[Agent] 🔄 Re-querying Windows Print Spooler...');
    await refreshPrinterInventory(true);
    socket.emit('agent:heartbeat', { printers: cachedPrinters });
    void drainJobQueue();
  });

  socket.on('agent:set_default_printer', (data) => {
    if (data?.printer_name) {
      console.log(`[Agent] Default printer preference updated: ${data.printer_name}`);
      config.defaultPrinter = data.printer_name;
    }
  });
  socket.on('agent:set_printers', (data = {}) => {
    selectedPrinterNames = Array.isArray(data.printer_names) ? data.printer_names : [];
    if (data.device_types && typeof data.device_types === 'object') deviceTypeOverrides = data.device_types;
    void drainJobQueue();
  });

  // Incoming customer order event
  socket.on('NEW_PRINT_JOB', (job) => {
    if (!job?.job_id) {
      console.warn('[Agent] Ignoring invalid job with no job_id.');
      return;
    }

    // Delivery may be replayed after reconnect; retry requires an explicit operator action unless counter payment was just collected.
    if (!jobQueue.enqueue(job)) {
      const existing = jobQueue.jobs.get(job.job_id);
      if ((job.payment_collected || job.auto_print || job.retry_authorized) && existing && ['waiting_approval', 'failed'].includes(existing.status)) {
        jobQueue.updateStatus(job.job_id, 'pending', {
          files: Array.isArray(job.files) && job.files.length ? job.files : existing.files,
          file_url: job.file_url || existing.file_url,
          print_config: job.print_config || existing.print_config,
          error_message: null,
          wait_reason: null
        });
        console.log(`[Agent] 💳 Payment confirmed for Order #${job.job_id} -> automatically queuing for device assignment.`);
        void drainJobQueue();
        return;
      }
      console.log(`[Agent] Duplicate job ${job.job_id} ignored (local status: ${existing?.status || 'unknown'}).`);
      if (existing?.status === 'completed' || existing?.status === 'submitted') {
        socket.emit('agent:job_update', { job_id: job.job_id, status: 'submitted', printer_name: existing.printer_name || null });
      } else if (['failed', 'uncertain'].includes(existing?.status)) {
        socket.emit('agent:job_update', { job_id: job.job_id, status: 'failed', error_message: existing.error_message || `Agent has this job recorded as ${existing.status}.` });
      }
      return;
    }

    console.log(`\n--------------------------------------------------------`);
    console.log(`📥 [NEW_PRINT_JOB] Order #${job.job_id}`);
    console.log(`👤 Customer      : ${job.customer_name || 'Walk-in'}`);
    console.log(`📄 Document      : ${job.file_name || 'Document.pdf'}`);
    console.log(`⚙️  Options       : ${job.print_config?.color_mode?.toUpperCase()} | ${job.print_config?.sides?.toUpperCase()} | Copies: ${job.print_config?.copies || 1}`);
    console.log(`--------------------------------------------------------`);

    if (config.autoPrint === false && !job.is_test && !job.payment_collected && !job.auto_print) {
      jobQueue.updateStatus(job.job_id, 'waiting_approval');
      console.log(`[Agent] Job #${job.job_id} waiting for manual approval on dashboard.`);
      return;
    }

    void drainJobQueue();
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
    device_type: deviceTypeOverrides[printer.name] || printer.device_type || 'printer'
  }));
}

function failQueuedJob(job, message) {
  jobQueue.updateStatus(job.job_id, 'failed', { error_message: message });
  socket.emit('agent:job_update', { job_id: job.job_id, status: 'failed', error_message: message, printer_name: job.printer_name || null });
}

async function processPrintJob(job, selectedPrinter) {
  const safeJobId = String(job.job_id).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  const jobFiles = Array.isArray(job.files) && job.files.length
    ? job.files
    : (job.file_url ? [{ url: job.file_url, original_name: job.file_name }] : []);
  let processStarted = false;
  let submitted = false;

  try {
    if (jobFiles.length === 0) {
      throw new Error('This order does not include any printable document file.');
    }

    // Revalidate this exact queue before downloading/printing without spawning overlapping PowerShell scans.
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
    jobQueue.updateStatus(job.job_id, 'processing', { printer_name: currentPrinter.name, error_message: null });
    socket.emit('agent:job_update', { job_id: job.job_id, status: 'printing', printer_name: currentPrinter.name });

    let lastSpoolResult = null;
    for (let index = 0; index < jobFiles.length; index += 1) {
      const file = jobFiles[index];
      const localFilePath = path.join(cacheDir, `${safeJobId}_${index + 1}.pdf`);
      try {
        await downloadDocument(file.url, localFilePath, config.serverUrl);
        const printablePath = await ensurePrintablePdf(localFilePath);
        const printConfig = mergeFilePrintSettings(jobConfig, file.settings || {});
        printConfig.printer_name = currentPrinter.name;
        lastSpoolResult = await printPdfWithSettings(printablePath, printConfig, {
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
      } finally {
        if (config.autoDeleteAfterPrint && fs.existsSync(localFilePath)) {
          try { fs.unlinkSync(localFilePath); } catch (_) { /* best-effort privacy cleanup */ }
        }
      }
    }

    const spoolConfirmed = lastSpoolResult?.spoolerCompletion === 'confirmed';
    const nextQueueStatus = spoolConfirmed ? 'completed' : 'submitted';
    const nextServerStatus = spoolConfirmed ? 'ready' : 'submitted';
    const completionBasis = spoolConfirmed
      ? 'Windows Spooler confirmed print completion'
      : (lastSpoolResult?.spoolerCompletion === 'spooling' ? 'Windows Spooler actively spooling job' : 'Submitted to Windows Print Spooler');

    if (spoolConfirmed) {
      console.log(`[Agent] ✅ Printed Order #${job.job_id} cleanly on ${currentPrinter.name} (Windows Spooler confirmed).`);
    } else {
      console.log(`[Agent] ✅ Order #${job.job_id} sent to ${currentPrinter.name} (${completionBasis}).`);
    }
    jobQueue.updateStatus(job.job_id, nextQueueStatus, { printer_name: currentPrinter.name, completion_basis: completionBasis });
    submitted = true;
    socket.emit('agent:job_update', { job_id: job.job_id, status: nextServerStatus, printer_name: currentPrinter.name });

  } catch (err) {
    console.error(`[Agent] ❌ Error executing print job ${job.job_id}:`, err.message);
    const uncertain = Boolean(err.submitted || processStarted);
    jobQueue.updateStatus(job.job_id, uncertain ? 'uncertain' : 'failed', {
      error_message: err.message,
      printer_name: selectedPrinter.name,
      stdout: err.stdout || '',
      stderr: err.stderr || '',
      process_exit_code: err.code ?? null,
      retry_confirmation_required: uncertain
    });
    socket.emit('agent:job_update', {
      job_id: job.job_id,
      status: 'failed',
      error_message: err.message,
      printer_name: selectedPrinter.name,
      retry_confirmation_required: uncertain
    });

  } finally {
    if (config.autoDeleteAfterPrint || !submitted) {
      for (const name of fs.readdirSync(cacheDir).filter(name => name.startsWith(`${safeJobId}_`) && (name.endsWith('.pdf') || name.endsWith('.tmp')))) {
        const fullPath = path.resolve(cacheDir, name);
        if (!fullPath.startsWith(`${path.resolve(cacheDir)}${path.sep}`)) continue;
        try { fs.unlinkSync(fullPath); } catch (_) { /* best-effort cleanup */ }
      }
    }
  }
}

socket.on('disconnect', () => {
  console.warn('[Agent] ⚠️ Disconnected from server. Reconnecting automatically with backoff...');
});
