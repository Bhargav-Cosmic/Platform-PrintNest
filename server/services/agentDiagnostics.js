const MAX_LOGS_PER_SHOP = 250;
const shopLogBuffers = new Map();

const SECRET_PATTERNS = [
  /pn_agent_[a-f0-9]+/gi,
  /csess_[a-f0-9]+/gi,
  /Bearer\s+[A-Za-z0-9._-]+/gi,
  /\/api\/files\/[a-f0-9]{16,}/gi,
  /token=[A-Za-z0-9._-]+/gi,
  /\b\d{10,12}\b/g
];

export function redactSensitiveText(value) {
  if (value == null) return '';
  let text = String(value);
  for (const pattern of SECRET_PATTERNS) {
    text = text.replace(pattern, (match) => {
      if (match.startsWith('/api/files/')) return '/api/files/[REDACTED]';
      if (match.toLowerCase().startsWith('bearer ')) return 'Bearer [REDACTED]';
      if (match.toLowerCase().startsWith('token=')) return 'token=[REDACTED]';
      return '[REDACTED]';
    });
  }
  return text;
}

export function appendShopAgentLog(shopId, entry = {}) {
  if (!shopId) return null;
  const level = ['INFO', 'SUCCESS', 'WARNING', 'ERROR'].includes(String(entry.level || '').toUpperCase())
    ? String(entry.level).toUpperCase()
    : 'INFO';
  const normalized = {
    id: entry.id || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: entry.timestamp || new Date().toISOString(),
    level,
    job_id: entry.job_id ? String(entry.job_id).slice(0, 64) : null,
    printer_name: entry.printer_name ? String(entry.printer_name).slice(0, 120) : null,
    message: redactSensitiveText(entry.message || '').slice(0, 500),
    details: entry.details ? redactSensitiveText(entry.details).slice(0, 800) : null,
    source: entry.source ? String(entry.source).slice(0, 40) : 'agent'
  };
  if (!normalized.message) return null;

  const list = shopLogBuffers.get(shopId) || [];
  list.push(normalized);
  if (list.length > MAX_LOGS_PER_SHOP) {
    list.splice(0, list.length - MAX_LOGS_PER_SHOP);
  }
  shopLogBuffers.set(shopId, list);
  return normalized;
}

export function getShopAgentLogs(shopId) {
  return [...(shopLogBuffers.get(shopId) || [])];
}

export function buildHonestDiagnosticsSummary(shop) {
  const status = shop?.agent_status || {};
  const printers = Array.isArray(status.detected_printers) ? status.detected_printers : [];
  const selectedPrinters = Array.isArray(status.selected_printers) ? status.selected_printers : [];
  const defaultPrinterName = status.default_printer || selectedPrinters[0] || null;
  const activePrinter = printers.find(p => p.name === defaultPrinterName) || printers.find(p => selectedPrinters.includes(p.name)) || null;
  const sumatra = status.sumatra_health || null;
  const reportedDiag = status.diagnostics || null;
  const lastTest = status.last_test_print || null;
  const connected = Boolean(status.connected);

  // 1. Agent connection check
  const agentConnection = connected
    ? {
        status: 'PASS',
        detail: `Connected (${status.device_name || 'Print PC'}) · Heartbeat ${status.last_seen || 'live'}`
      }
    : {
        status: shop?.agent_token ? 'FAIL' : 'UNKNOWN',
        detail: shop?.agent_token
          ? 'Agent is paired but currently offline or heartbeat timed out.'
          : 'No agent has been paired with this shop yet.'
      };

  // 2. SumatraPDF engine check (PASS only if executable + PDF health probe actually passed)
  let sumatraCheck;
  if (!connected && !sumatra) {
    sumatraCheck = { status: 'UNKNOWN', detail: 'Agent must connect to verify SumatraPDF executable.' };
  } else if (sumatra?.status === 'PASS' && sumatra?.pdfEngineVerified === true) {
    sumatraCheck = {
      status: 'PASS',
      detail: `SumatraPDF v${sumatra.version || '3.6.1'} verified at ${sumatra.executablePath}`
    };
  } else if (sumatra?.status === 'WARNING') {
    sumatraCheck = {
      status: 'WARNING',
      detail: sumatra.error || `SumatraPDF found at ${sumatra.executablePath || 'configured path'}, probe warning.`
    };
  } else if (sumatra?.status === 'FAIL' || (connected && !sumatra)) {
    sumatraCheck = {
      status: 'FAIL',
      detail: sumatra?.error || 'SumatraPDF has not passed executable PDF health verification.'
    };
  } else {
    sumatraCheck = { status: 'UNKNOWN', detail: 'SumatraPDF status not reported yet.' };
  }

  // 3. Printer queue availability check
  let printerCheck;
  if (!connected) {
    printerCheck = { status: 'UNKNOWN', detail: 'Agent offline; cannot verify live Windows printer queue.' };
  } else if (!activePrinter) {
    printerCheck = {
      status: printers.length > 0 ? 'WARNING' : 'FAIL',
      detail: printers.length > 0
        ? 'Printers detected, but no physical device is currently activated for customer orders.'
        : 'No Windows printers detected on the shop PC.'
    };
  } else if (activePrinter.classification === 'virtual') {
    printerCheck = {
      status: 'WARNING',
      detail: `Selected printer "${activePrinter.name}" is a virtual printer, not a physical device.`
    };
  } else if (activePrinter.has_blocking_alert) {
    printerCheck = {
      status: 'FAIL',
      detail: `Printer "${activePrinter.name}" reported hardware alert: ${(activePrinter.alerts || []).join(', ')}.`
    };
  } else if (activePrinter.is_online === false || activePrinter.status?.state === 'offline') {
    printerCheck = {
      status: 'FAIL',
      detail: `Selected printer "${activePrinter.name}" is offline in Windows.`
    };
  } else {
    printerCheck = {
      status: 'PASS',
      detail: `Physical queue "${activePrinter.name}" is Online / ${activePrinter.status?.state || 'Ready'}.`
    };
  }

  const staleSumatraFailure = Boolean(
    sumatra?.status === 'PASS'
    && lastTest?.status === 'failed'
    && /sumatrapdf|PATH/i.test(lastTest?.error_message || '')
  );

  // 4. Job dispatch check (never claim PASS unless reported or a recent job/test succeeded without 404/failure)
  let dispatchCheck;
  if (reportedDiag?.job_dispatch?.status) {
    dispatchCheck = reportedDiag.job_dispatch;
  } else if (lastTest?.status === 'failed' && !staleSumatraFailure) {
    dispatchCheck = {
      status: 'FAIL',
      detail: lastTest.error_message || 'Last dispatched job failed.'
    };
  } else if (lastTest?.status === 'ready' || lastTest?.status === 'submitted') {
    dispatchCheck = {
      status: 'PASS',
      detail: `Backend successfully delivered job ${lastTest.job_id} to agent.`
    };
  } else {
    dispatchCheck = {
      status: 'UNKNOWN',
      detail: staleSumatraFailure
        ? 'SumatraPDF is now verified — click Test Printer or Run Diagnostics to verify job dispatch.'
        : 'No test or print job dispatch verified in this session yet.'
    };
  }

  // 5. Test print check
  let testPrintCheck;
  if (!lastTest || staleSumatraFailure) {
    testPrintCheck = {
      status: 'UNKNOWN',
      detail: staleSumatraFailure
        ? 'SumatraPDF is now verified — run a new Test Print to confirm physical printer output.'
        : 'No test print has been executed yet.'
    };
  } else if (lastTest.status === 'failed') {
    testPrintCheck = {
      status: 'FAIL',
      detail: lastTest.error_message || `Test print failed on "${lastTest.printer_name || 'printer'}".`
    };
  } else if (lastTest.status === 'ready') {
    testPrintCheck = {
      status: 'PASS',
      detail: `Windows Spooler accepted & cleared test job ${lastTest.job_id} on "${lastTest.printer_name}". Physical paper output unverified unless confirmed at printer.`
    };
  } else if (lastTest.status === 'submitted') {
    testPrintCheck = {
      status: 'WARNING',
      detail: `Test job ${lastTest.job_id} submitted to spooler on "${lastTest.printer_name}", completion unconfirmed.`
    };
  } else {
    testPrintCheck = {
      status: 'WARNING',
      detail: `Test print ${lastTest.job_id} is currently ${lastTest.status}.`
    };
  }

  // 6. Windows Spooler service check
  const spoolerCheck = reportedDiag?.spooler
    || (connected
      ? (printers.length > 0
        ? { status: 'PASS', detail: `Windows Print Spooler responding (${printers.length} queue(s) reported).` }
        : { status: 'WARNING', detail: 'Agent connected, but spooler returned 0 printers.' })
      : { status: 'UNKNOWN', detail: 'Agent offline.' });

  const checks = {
    agent_connection: agentConnection,
    sumatra: sumatraCheck,
    printer_queue: printerCheck,
    job_dispatch: dispatchCheck,
    test_print: testPrintCheck,
    spooler: spoolerCheck
  };

  const statuses = Object.values(checks).map(c => c.status);
  const overallStatus = statuses.includes('FAIL')
    ? 'FAIL'
    : (statuses.includes('WARNING') ? 'WARNING' : (statuses.includes('UNKNOWN') ? 'UNKNOWN' : 'PASS'));

  const setupReady = agentConnection.status === 'PASS'
    && sumatraCheck.status === 'PASS'
    && printerCheck.status === 'PASS'
    && testPrintCheck.status === 'PASS';

  return {
    overall_status: overallStatus,
    setup_ready: setupReady,
    checks,
    checked_at: new Date().toISOString()
  };
}
