import http from 'http';

/**
 * Embedded Lightweight Web GUI for Windows Print Agent
 * Serves an interactive hardware bridge dashboard at http://127.0.0.1:4820
 */
export function startAgentDashboardServer(agentContext, port = 4820) {
  const server = http.createServer(async (req, res) => {
    // Enable local CORS
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      return res.end();
    }

    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

    // API: GET /api/status
    if (url.pathname === '/api/status' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      return res.end(JSON.stringify({
        success: true,
        data: {
          paired: Boolean(agentContext.shopToken),
          shop_name: agentContext.shopName || (agentContext.shopToken ? 'Paired Shop' : 'Not Paired'),
          server_url: agentContext.config.serverUrl,
          connected: Boolean(agentContext.socket?.connected),
          version: agentContext.config.version,
          auto_print: Boolean(agentContext.config.autoPrint !== false),
          sumatra_health: agentContext.sumatraHealth || null,
          diagnostics: agentContext.diagnostics || null,
          update_status: agentContext.updateStatus || null,
          printers: agentContext.cachedPrinters || [],
          queue: agentContext.jobQueue ? agentContext.jobQueue.getAllJobs().slice(-20).reverse() : [],
          logs: agentContext.logs ? agentContext.logs.slice(-50) : []
        }
      }));
    }

    // API: POST /api/pair
    if (url.pathname === '/api/pair' && req.method === 'POST') {
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', async () => {
        try {
          const parsed = JSON.parse(body || '{}');
          if (!parsed.code) throw new Error('Provide 6-digit pairing code.');
          const result = await agentContext.pair(parsed.code, parsed.serverUrl);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true, message: `Paired successfully with ${result.shop_name}`, data: result }));
        } catch (err) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, message: err.message }));
        }
      });
      return;
    }

    // API: POST /api/unpair
    if (url.pathname === '/api/unpair' && req.method === 'POST') {
      try {
        if (agentContext.unpair) await agentContext.unpair();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: true, message: 'Shop unpaired successfully.' }));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: false, message: err.message }));
      }
    }

    // API: POST /api/set-server
    if (url.pathname === '/api/set-server' && req.method === 'POST') {
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', async () => {
        try {
          const parsed = JSON.parse(body || '{}');
          if (!parsed.serverUrl) throw new Error('Provide serverUrl.');
          const result = await agentContext.setServerUrl(parsed.serverUrl);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true, server_url: result.serverUrl }));
        } catch (err) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, message: err.message }));
        }
      });
      return;
    }

    // API: POST /api/refresh-printers
    if (url.pathname === '/api/refresh-printers' && req.method === 'POST') {
      try {
        const printers = await agentContext.refreshPrinters();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: true, printers }));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: false, message: err.message }));
      }
    }

    // API: POST /api/toggle-autoprint
    if (url.pathname === '/api/toggle-autoprint' && req.method === 'POST') {
      agentContext.config.autoPrint = !agentContext.config.autoPrint;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ success: true, auto_print: agentContext.config.autoPrint }));
    }

    // API: POST /api/approve-job
    if (url.pathname === '/api/approve-job' && req.method === 'POST') {
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', async () => {
        try {
          const { jobId } = JSON.parse(body || '{}');
          if (agentContext.approveJob) {
            await agentContext.approveJob(jobId);
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true }));
        } catch (err) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, message: err.message }));
        }
      });
      return;
    }

    // API: POST /api/retry-job
    if (url.pathname === '/api/retry-job' && req.method === 'POST') {
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', async () => {
        try {
          const { jobId, confirmUncertainOutput = false } = JSON.parse(body || '{}');
          if (!jobId || typeof jobId !== 'string') throw new Error('Provide a valid job ID.');
          await agentContext.retryJob(jobId, confirmUncertainOutput === true);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true }));
        } catch (err) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, message: err.message }));
        }
      });
      return;
    }

    // API: POST /api/run-diagnostics
    if (url.pathname === '/api/run-diagnostics' && req.method === 'POST') {
      try {
        const result = agentContext.runDiagnostics ? await agentContext.runDiagnostics() : null;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: true, data: result }));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: false, message: err.message }));
      }
    }

    // API: POST /api/check-updates
    if (url.pathname === '/api/check-updates' && req.method === 'POST') {
      try {
        const result = agentContext.checkForUpdates ? await agentContext.checkForUpdates() : null;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: true, data: result }));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: false, message: err.message }));
      }
    }

    // API: POST /api/apply-update
    if (url.pathname === '/api/apply-update' && req.method === 'POST') {
      try {
        const result = agentContext.applyUpdate ? await agentContext.applyUpdate() : null;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: true, data: result }));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: false, message: err.message }));
      }
    }

    // Serve Modern HTML Dashboard
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(renderDashboardHtml(agentContext));
  });

  server.listen(port, '127.0.0.1', () => {
    console.log(`[Agent UI] 🖥️  Desktop Dashboard available at: http://127.0.0.1:${port}`);
  });

  return server;
}

function renderDashboardHtml(ctx) {
  const isConnected = Boolean(ctx.socket?.connected);
  const isPaired = Boolean(ctx.shopToken);
  const printers = ctx.cachedPrinters || [];
  const jobs = ctx.jobQueue ? ctx.jobQueue.getAllJobs().slice(-15).reverse() : [];
  const autoPrint = ctx.config.autoPrint !== false;
  const currentUrl = ctx.config.serverUrl || 'http://localhost:5000';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>PrintNest Desktop Agent • Hardware Spooler</title>
  <style>
    :root {
      --bg: #0b0f19;
      --card: #111827;
      --card-border: rgba(255, 255, 255, 0.08);
      --card-hover: rgba(255, 255, 255, 0.12);
      --text: #f9fafb;
      --muted: #94a3b8;
      --primary: #3b82f6;
      --primary-gradient: linear-gradient(135deg, #2563eb, #4f46e5);
      --primary-hover: #2563eb;
      --success: #10b981;
      --success-bg: rgba(16, 185, 129, 0.12);
      --success-border: rgba(16, 185, 129, 0.25);
      --danger: #ef4444;
      --danger-bg: rgba(239, 68, 68, 0.12);
      --danger-border: rgba(239, 68, 68, 0.25);
      --warning: #f59e0b;
      --warning-bg: rgba(245, 158, 11, 0.12);
      --warning-border: rgba(245, 158, 11, 0.25);
      --font-mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
    body {
      background: var(--bg);
      color: var(--text);
      padding: 24px 16px;
      max-width: 1080px;
      margin: 0 auto;
      line-height: 1.5;
      -webkit-font-smoothing: antialiased;
    }

    /* Top Obsidian Header */
    header {
      background: linear-gradient(180deg, #161f33 0%, #0f172a 100%);
      border: 1px solid var(--card-border);
      color: white;
      padding: 22px 28px;
      border-radius: 20px;
      margin-bottom: 24px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 16px;
      box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.4);
    }
    .brand-wrap { display: flex; align-items: center; gap: 16px; }
    .brand-icon {
      width: 48px; height: 48px;
      background: var(--primary-gradient);
      color: white;
      border-radius: 14px;
      display: flex; align-items: center; justify-content: center;
      font-size: 24px;
      box-shadow: 0 4px 14px rgba(37, 99, 235, 0.4);
    }
    .brand-title { font-size: 20px; font-weight: 800; letter-spacing: -0.02em; color: #ffffff; }
    .brand-sub { font-size: 12.5px; color: var(--muted); margin-top: 1px; }

    .status-badge {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 7px 16px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.02em;
    }
    .status-live {
      background: rgba(16, 185, 129, 0.15);
      color: #34d399;
      border: 1px solid rgba(16, 185, 129, 0.35);
    }
    .status-off {
      background: rgba(239, 68, 68, 0.15);
      color: #f87171;
      border: 1px solid rgba(239, 68, 68, 0.35);
    }

    .dot { width: 9px; height: 9px; border-radius: 50%; background: currentColor; }
    .dot.live { box-shadow: 0 0 10px #34d399; animation: pulse 2s infinite; }
    @keyframes pulse {
      0% { opacity: 1; transform: scale(1); }
      50% { opacity: 0.6; transform: scale(1.15); }
      100% { opacity: 1; transform: scale(1); }
    }

    .grid-main {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
      gap: 20px;
      margin-bottom: 24px;
    }

    .card {
      background: var(--card);
      border: 1px solid var(--card-border);
      border-radius: 18px;
      padding: 24px;
      box-shadow: 0 4px 20px rgba(0, 0, 0, 0.25);
    }
    .card-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 18px;
      padding-bottom: 12px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.06);
    }
    .card-title {
      font-size: 13px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: #cbd5e1;
    }

    .input-group { margin-bottom: 16px; }
    .label { display: block; font-size: 12px; font-weight: 700; color: #cbd5e1; margin-bottom: 6px; }
    .input {
      width: 100%;
      padding: 10px 14px;
      background: #0f172a;
      border: 1px solid rgba(255, 255, 255, 0.12);
      border-radius: 10px;
      font-size: 13.5px;
      color: #f8fafc;
      transition: all 0.15s;
    }
    .input:focus {
      outline: none;
      border-color: #3b82f6;
      box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.25);
    }

    .preset-chips { display: flex; flex-wrap: wrap; gap: 7px; margin-top: 8px; }
    .chip {
      background: rgba(255, 255, 255, 0.05);
      border: 1px solid rgba(255, 255, 255, 0.1);
      padding: 4px 10px;
      border-radius: 8px;
      font-size: 11.5px;
      font-weight: 600;
      color: #cbd5e1;
      cursor: pointer;
      transition: all 0.15s;
    }
    .chip:hover {
      background: rgba(255, 255, 255, 0.1);
      color: #ffffff;
      border-color: rgba(255, 255, 255, 0.2);
    }

    .pair-row { display: flex; gap: 10px; margin-top: 8px; }
    .pair-input {
      font-family: var(--font-mono);
      font-size: 20px;
      font-weight: 800;
      letter-spacing: 5px;
      text-align: center;
      max-width: 170px;
      padding: 9px 12px;
      background: #0f172a;
      color: #60a5fa;
      border: 1px solid rgba(96, 165, 250, 0.4);
    }

    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 7px;
      padding: 9px 18px;
      border-radius: 10px;
      border: none;
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
      transition: all 0.15s;
    }
    .btn-primary {
      background: var(--primary-gradient);
      color: white;
      box-shadow: 0 2px 10px rgba(37, 99, 235, 0.3);
    }
    .btn-primary:hover { opacity: 0.92; transform: translateY(-1px); }
    .btn-outline {
      background: rgba(255, 255, 255, 0.06);
      border: 1px solid rgba(255, 255, 255, 0.12);
      color: #e2e8f0;
    }
    .btn-outline:hover {
      background: rgba(255, 255, 255, 0.12);
      border-color: rgba(255, 255, 255, 0.2);
    }
    .btn-danger {
      background: var(--danger-bg);
      border: 1px solid var(--danger-border);
      color: #f87171;
    }
    .btn-danger:hover { background: rgba(239, 68, 68, 0.2); }

    .stat-hero { font-size: 26px; font-weight: 800; letter-spacing: -0.02em; margin-bottom: 4px; }
    .stat-desc { font-size: 12.5px; color: var(--muted); }

    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th {
      text-align: left;
      padding: 12px 16px;
      background: rgba(255, 255, 255, 0.03);
      color: #94a3b8;
      font-weight: 700;
      border-bottom: 1px solid rgba(255, 255, 255, 0.08);
      font-size: 11.5px;
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }
    td {
      padding: 14px 16px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.04);
      vertical-align: middle;
      color: #e2e8f0;
    }
    tr:last-child td { border-bottom: none; }
    tr:hover td { background: rgba(255, 255, 255, 0.025); }

    .badge-pill {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 4px 10px;
      border-radius: 7px;
      font-size: 11.5px;
      font-weight: 700;
    }
    .badge-emerald { background: var(--success-bg); color: #34d399; border: 1px solid var(--success-border); }
    .badge-blue { background: rgba(59, 130, 246, 0.15); color: #60a5fa; border: 1px solid rgba(59, 130, 246, 0.3); }
    .badge-amber { background: var(--warning-bg); color: #fbbf24; border: 1px solid var(--warning-border); }
    .badge-slate { background: rgba(255, 255, 255, 0.06); color: #94a3b8; border: 1px solid rgba(255, 255, 255, 0.1); }

    .alert-box {
      padding: 14px 16px;
      border-radius: 12px;
      font-size: 12.5px;
      margin-top: 14px;
      display: flex;
      align-items: flex-start;
      gap: 12px;
    }
    .alert-info { background: rgba(59, 130, 246, 0.12); border: 1px solid rgba(59, 130, 246, 0.3); color: #bfdbfe; }
    .alert-warn { background: var(--warning-bg); border: 1px solid var(--warning-border); color: #fde68a; }
  </style>
</head>
<body>

  <!-- Top Hardware Engine Header -->
  <header>
    <div class="brand-wrap">
      <div class="brand-icon">🖨️</div>
      <div>
        <div class="brand-title">PrintNest Desktop Agent</div>
        <div class="brand-sub">Universal Windows Print Spooler &amp; Realtime Hardware Dispatcher</div>
      </div>
    </div>
    <div style="display: flex; align-items: center; gap: 12px;">
      <button class="btn btn-outline" style="font-size: 11.5px; padding: 6px 12px;" onclick="checkForAgentUpdates()">Check Updates</button>
      <span class="status-badge ${isConnected ? 'status-live' : 'status-off'}" id="cloudStatusBadge">
        <span class="dot ${isConnected ? 'live' : ''}"></span>
        <span id="cloudStatusText">${isConnected ? 'Cloud Connected' : 'Disconnected from Cloud'}</span>
      </span>
      <span style="font-size: 11.5px; color: #64748b; font-family: var(--font-mono);">v${ctx.config.version}</span>
    </div>
  </header>

  <!-- Update Available Banner / Modal Card -->
  <div id="agentUpdateCard" style="display: none; background: #ffffff; color: #0f172a; border-radius: 16px; padding: 18px 20px; margin-bottom: 22px; box-shadow: 0 18px 40px rgba(0,0,0,0.35); border: 1px solid #e2e8f0;">
    <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap;">
      <div style="display: flex; align-items: center; gap: 14px;">
        <div style="width: 44px; height: 44px; border-radius: 12px; background: linear-gradient(135deg, #f97316, #ec4899); display: flex; align-items: center; justify-content: center; font-size: 22px; color: #fff; flex-shrink: 0;">🖨️</div>
        <div>
          <div style="font-size: 10.5px; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase; color: #64748b;">PrintNest Agent</div>
          <div style="font-size: 17px; font-weight: 800; color: #0f172a;" id="updateCardTitle">Update available</div>
          <div style="font-size: 12.5px; color: #475569; margin-top: 2px;" id="updateCardSubtitle">Checking latest release...</div>
        </div>
      </div>
      <div style="display: flex; align-items: center; gap: 10px;">
        <button id="btnApplyAgentUpdate" onclick="applyAgentUpdateNow()" style="padding: 10px 20px; border-radius: 10px; border: none; background: linear-gradient(90deg, #f59e0b, #7c3aed); color: #fff; font-weight: 700; font-size: 13px; cursor: pointer;">Update now</button>
        <button id="btnLaterAgentUpdate" onclick="dismissAgentUpdate()" style="padding: 10px 16px; border-radius: 10px; border: 1px solid #e2e8f0; background: #f8fafc; color: #334155; font-weight: 700; font-size: 13px; cursor: pointer;">Later</button>
      </div>
    </div>
    <div style="margin-top: 12px; padding: 9px 12px; border-radius: 10px; background: #ecfdf5; border: 1px solid #a7f3d0; color: #047857; font-size: 12px; font-weight: 600;">
      ✓ Your shop pairing &amp; printer settings stay intact. No keys to enter again.
    </div>
    <div id="updateProgressWrap" style="display: none; margin-top: 10px;">
      <div style="display: flex; justify-content: space-between; font-size: 11.5px; color: #334155; font-weight: 700; margin-bottom: 4px;">
        <span id="updateProgressLabel">Downloading update...</span>
        <span id="updateProgressPct">0%</span>
      </div>
      <div style="height: 6px; border-radius: 99px; background: #e2e8f0; overflow: hidden;">
        <div id="updateProgressBar" style="height: 100%; width: 0%; background: linear-gradient(90deg, #3b82f6, #7c3aed); transition: width 0.25s ease;"></div>
      </div>
    </div>
  </div>

  <!-- Control Grid -->
  <div class="grid-main">

    <!-- Card 1: Cloud Server & Shop Pairing -->
    <div class="card">
      <div class="card-header">
        <span class="card-title">1. Cloud Server &amp; Shop Pairing</span>
        <span class="badge-pill ${isPaired ? 'badge-emerald' : 'badge-slate'}">
          ${isPaired ? 'Shop Paired' : 'Not Paired'}
        </span>
      </div>

      <!-- Server URL configuration -->
      <div class="input-group">
        <label class="label">Target PrintNest Cloud URL</label>
        <div style="display: flex; gap: 8px;">
          <input type="text" id="serverInput" class="input" value="${currentUrl}">
          <button class="btn btn-outline" onclick="saveServerUrl()">Save</button>
        </div>
        <div class="preset-chips">
          <span style="font-size: 11px; color: #64748b; align-self: center;">Presets:</span>
          <button class="chip" onclick="setPreset('https://printnest-a56o.onrender.com')">☁️ Render Cloud</button>
          <button class="chip" onclick="setPreset('http://localhost:5000')">💻 Local Dev</button>
        </div>
      </div>

      <!-- Shop Pairing Code -->
      <div class="input-group" style="margin-bottom: 0;">
        <label class="label">6-Digit Shop Pairing Code</label>
        <div class="pair-row">
          <input type="text" id="pairInput" class="input pair-input" placeholder="123456" maxlength="6">
          <button class="btn btn-primary" onclick="submitPair()">Pair Shop</button>
          ${isPaired ? `<button class="btn btn-danger" onclick="unpairShop()" title="Unpair and clear DPAPI credentials">Unpair</button>` : ''}
        </div>
        <p style="font-size: 12px; color: #94a3b8; margin-top: 8px;">
          ${isPaired 
            ? `Currently linked to: <strong style="color: #60a5fa;">${ctx.shopName || 'Paired Shop'}</strong>` 
            : 'Generate your 6-digit code in Merchant Dashboard &gt; Hardware Setup.'}
        </p>
      </div>

      ${!isConnected ? `
        <div class="alert-box alert-warn">
          <span>⚠️</span>
          <div>
            <strong>Agent is currently offline.</strong> Ensure the target URL above is set to <code>https://printnest-a56o.onrender.com</code>, enter your 6-digit code, and click <strong>Pair Shop</strong>.
          </div>
        </div>
      ` : `
        <div class="alert-box alert-info">
          <span>✅</span>
          <div>
            <strong>Connected to PrintNest Cloud.</strong> Incoming customer print jobs will stream in realtime.
          </div>
        </div>
      `}
    </div>

    <!-- Card 2: Print Mode & Hardware Status -->
    <div class="card">
      <div class="card-header">
        <span class="card-title">2. Spooler Automation &amp; Mode</span>
        <button class="btn btn-outline" style="font-size: 11.5px; padding: 5px 12px;" onclick="refreshPrinters()">
          🔄 Query Spooler
        </button>
      </div>

      <div style="margin-bottom: 20px;">
        <div class="stat-hero" style="color: ${autoPrint ? 'var(--success)' : 'var(--warning)'};">
          ${autoPrint ? '⚡ Automatic Print' : '✋ Manual Approval'}
        </div>
        <p class="stat-desc">
          ${autoPrint 
            ? 'Incoming customer orders dispatch directly to selected Windows spooler.' 
            : 'Orders wait in local queue until approved by operator.'}
        </p>
        <button class="btn btn-outline" style="margin-top: 12px;" onclick="toggleAutoPrint()">
          Toggle to ${autoPrint ? 'Manual Approval' : 'Automatic Print'}
        </button>
      </div>

      <div style="padding-top: 16px; border-top: 1px solid rgba(255, 255, 255, 0.06);">
        <div style="display: flex; justify-content: space-between; align-items: baseline;">
          <span style="font-size: 12.5px; font-weight: 700; color: #cbd5e1;">Connected Windows Printers</span>
          <span class="badge-pill badge-emerald">
            ${printers.filter(p => p.is_online).length} of ${printers.length} Online
          </span>
        </div>
        <p style="font-size: 11.5px; color: #64748b; margin-top: 4px;">
          Hardware queried via Windows System.Printing and WMI spooler every 30s.
        </p>
      </div>
    </div>

  </div>

  <!-- Detected Printers Table -->
  <div class="card" style="margin-bottom: 24px;">
    <div class="card-header">
      <span class="card-title">Detected Windows Printers &amp; Hardware Capabilities</span>
      <span style="font-size: 12px; color: #94a3b8;">${printers.length} device${printers.length === 1 ? '' : 's'} discovered</span>
    </div>

    <table>
      <thead>
        <tr>
          <th>Printer Device</th>
          <th>Type</th>
          <th>Color Support</th>
          <th>Duplex Capability</th>
          <th>Spooler Status</th>
        </tr>
      </thead>
      <tbody>
        ${printers.length ? printers.map(p => {
          const isColor = p.type === 'color' || p.supports_color === true;
          const isDuplex = Boolean(p.supports_duplex);
          const isOnline = Boolean(p.is_online);
          const statusText = p.status_text || (isOnline ? 'Ready' : 'Offline');
          const isStandby = /standby|power save/i.test(statusText);

          return `
            <tr>
              <td>
                <div style="font-weight: 800; color: #ffffff; font-size: 13.5px;">
                  ${p.name}
                  ${p.is_default ? '<span class="badge-pill badge-blue" style="margin-left: 6px; font-size: 10px;">Default</span>' : ''}
                </div>
                <div style="font-size: 11.5px; color: #94a3b8; margin-top: 2px;">
                  ${p.driver_name || 'Windows Driver'} · <span style="font-family: var(--font-mono);">${p.port_name || 'Local'}</span>
                </div>
              </td>
              <td>
                <span class="badge-pill badge-slate">
                  ${p.is_virtual ? 'Virtual PDF' : (p.device_type === 'xerox' ? 'Xerox Copier' : 'Physical Printer')}
                </span>
              </td>
              <td>
                <span class="badge-pill ${isColor ? 'badge-blue' : 'badge-slate'}">
                  ${isColor ? '🎨 Color (RGB)' : '📄 Monochrome (B&W)'}
                </span>
              </td>
              <td>
                <span class="badge-pill ${isDuplex ? 'badge-emerald' : 'badge-slate'}">
                  ${isDuplex ? '✅ Automatic 2-Sided' : '1-Sided (Simplex)'}
                </span>
              </td>
              <td>
                <span class="badge-pill ${isOnline ? (isStandby ? 'badge-slate' : 'badge-emerald') : 'badge-amber'}">
                  ● ${statusText}
                </span>
              </td>
            </tr>
          `;
        }).join('') : `
          <tr>
            <td colspan="5" style="text-align: center; color: #64748b; padding: 28px;">
              No printers detected. Verify that Windows Print Spooler service is running.
            </td>
          </tr>
        `}
      </tbody>
    </table>
  </div>

  <!-- Recent Print Jobs -->
  <div class="card">
    <div class="card-header">
      <span class="card-title">Recent Print Jobs Stream</span>
      <span style="font-size: 12px; color: #94a3b8;">${jobs.length} cached</span>
    </div>

    <table>
      <thead>
        <tr>
          <th>Job ID</th>
          <th>Customer</th>
          <th>Document</th>
          <th>Configuration</th>
          <th>Printer</th>
          <th>Status</th>
        </tr>
      </thead>
      <tbody>
        ${jobs.length ? jobs.map(j => `
          <tr>
            <td style="font-family: var(--font-mono); font-weight: 700; font-size: 12px; color: #60a5fa;">${j.job_id}</td>
            <td style="font-weight: 600; color: #ffffff;">${j.customer_name || 'Walk-in'}</td>
            <td style="color: #cbd5e1;">${j.file_name || 'Document.pdf'}</td>
            <td style="font-size: 12px; color: #94a3b8;">
              ${(j.print_config?.color_mode || 'BW').toUpperCase()} · ${(j.print_config?.sides || 'SINGLE').toUpperCase()} · ${j.print_config?.copies || 1} copy
            </td>
            <td style="font-size: 12px; color: #cbd5e1;">${j.printer_name || 'Auto-selected'}</td>
            <td>
              <span class="badge-pill ${
                j.status === 'ready' || j.status === 'completed' 
                  ? 'badge-emerald' 
                  : (j.status === 'failed' ? 'badge-amber' : 'badge-blue')
              }">
                ${(j.status || 'QUEUED').toUpperCase()}
              </span>
              ${j.status === 'failed' ? `<button class="btn btn-outline" style="padding: 3px 8px; font-size: 10px; margin-left: 6px;" onclick="retryJob('${j.job_id}', false)">Retry</button>` : ''}
            </td>
          </tr>
        `).join('') : `
          <tr>
            <td colspan="6" style="text-align: center; color: #64748b; padding: 28px;">
              No print jobs received yet. Customer orders will appear here automatically.
            </td>
          </tr>
        `}
      </tbody>
    </table>
  </div>

  <script>
    function setPreset(url) {
      document.getElementById('serverInput').value = url;
    }

    async function saveServerUrl() {
      const serverUrl = document.getElementById('serverInput').value.trim();
      if (!serverUrl) return alert('Enter a valid server URL');
      try {
        const res = await fetch('/api/set-server', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ serverUrl })
        });
        const data = await res.json();
        if (data.success) {
          alert('Server URL set to ' + data.server_url + '. Reconnecting...');
          location.reload();
        } else {
          alert('Failed: ' + data.message);
        }
      } catch (err) {
        alert('Error: ' + err.message);
      }
    }

    async function submitPair() {
      const code = document.getElementById('pairInput').value.trim();
      const serverUrl = document.getElementById('serverInput').value.trim();
      if (!code || !/^\\d{6}$/.test(code)) return alert('Enter a valid 6-digit pairing code.');
      try {
        const res = await fetch('/api/pair', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code, serverUrl })
        });
        const data = await res.json();
        if (data.success) {
          alert(data.message || 'Paired successfully!');
          location.reload();
        } else {
          alert('Pairing failed: ' + data.message);
        }
      } catch (err) {
        alert('Pairing error: ' + err.message);
      }
    }

    async function unpairShop() {
      if (!confirm('Are you sure you want to unpair this shop?')) return;
      try {
        const res = await fetch('/api/unpair', { method: 'POST' });
        const data = await res.json();
        alert(data.message || 'Unpaired.');
        location.reload();
      } catch (err) {
        alert('Unpair error: ' + err.message);
      }
    }

    async function refreshPrinters() {
      try {
        const res = await fetch('/api/refresh-printers', { method: 'POST' });
        const data = await res.json();
        if (data.success) location.reload();
        else alert('Refresh failed: ' + data.message);
      } catch (err) {
        alert('Refresh error: ' + err.message);
      }
    }

    async function toggleAutoPrint() {
      try {
        await fetch('/api/toggle-autoprint', { method: 'POST' });
        location.reload();
      } catch (err) {
        alert('Toggle error: ' + err.message);
      }
    }

    async function retryJob(jobId, confirmUncertainOutput) {
      if (confirmUncertainOutput && !confirm('Confirm printer did not produce this job?')) return;
      try {
        const res = await fetch('/api/retry-job', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ jobId, confirmUncertainOutput })
        });
        const data = await res.json();
        if (!data.success) alert(data.message || 'Retry was rejected.');
        else location.reload();
      } catch (err) {
        alert('Retry error: ' + err.message);
      }
    }

    let updateDismissedVersion = null;
    function dismissAgentUpdate() {
      const card = document.getElementById('agentUpdateCard');
      if (card?.dataset?.latestVersion) {
        updateDismissedVersion = card.dataset.latestVersion;
      }
      if (card) card.style.display = 'none';
    }

    function renderAgentUpdateCard(updateStatus, currentVersion) {
      const card = document.getElementById('agentUpdateCard');
      if (!card || !updateStatus) return;
      const latest = updateStatus.latest_version;
      const st = updateStatus.status || 'idle';
      const inProgress = ['downloading', 'verifying', 'waiting_for_idle_queue', 'installing'].includes(st);
      const showAvailable = st === 'update_available' && latest && latest !== updateDismissedVersion;
      const showFailed = st === 'failed' && latest && latest !== updateDismissedVersion;
      if (!inProgress && !showAvailable && !showFailed) {
        card.style.display = 'none';
        return;
      }
      card.dataset.latestVersion = latest || '';
      card.style.display = 'block';
      document.getElementById('updateCardTitle').textContent = inProgress
        ? 'Updating PrintNest Agent...'
        : (showFailed ? 'Agent update paused' : 'Update available');
      document.getElementById('updateCardSubtitle').textContent = latest
        ? ('Version ' + latest + ' is ready · you have ' + currentVersion + (updateStatus.error ? ' — ' + updateStatus.error : ''))
        : (updateStatus.error || 'Checking version...');
      const btnApply = document.getElementById('btnApplyAgentUpdate');
      const btnLater = document.getElementById('btnLaterAgentUpdate');
      const progWrap = document.getElementById('updateProgressWrap');
      if (inProgress) {
        btnApply.disabled = true;
        btnApply.textContent = 'Updating...';
        btnLater.style.display = 'none';
        progWrap.style.display = 'block';
        const pct = Number(updateStatus.progress || 0);
        document.getElementById('updateProgressLabel').textContent = 'Status: ' + st.replace(/_/g, ' ');
        document.getElementById('updateProgressPct').textContent = pct + '%';
        document.getElementById('updateProgressBar').style.width = pct + '%';
      } else {
        btnApply.disabled = false;
        btnApply.textContent = showFailed ? 'Retry update' : 'Update now';
        btnLater.style.display = 'inline-block';
        progWrap.style.display = 'none';
      }
    }

    async function checkForAgentUpdates() {
      try {
        updateDismissedVersion = null;
        const r = await fetch('/api/check-updates', { method: 'POST' });
        const json = await r.json();
        if (json?.data) {
          renderAgentUpdateCard(json.data, '${ctx.config.version}');
          if (json.data.status === 'up_to_date') {
            alert('You are on the latest version (v${ctx.config.version}).');
          } else if (json.data.status === 'failed') {
            alert('Update check failed: ' + (json.data.error || 'Unable to reach update server.'));
          }
        }
      } catch (err) {
        alert('Update check error: ' + err.message);
      }
    }

    async function applyAgentUpdateNow() {
      try {
        const btn = document.getElementById('btnApplyAgentUpdate');
        if (btn) { btn.disabled = true; btn.textContent = 'Starting update...'; }
        const r = await fetch('/api/apply-update', { method: 'POST' });
        const json = await r.json();
        if (!json?.success) {
          alert(json?.message || 'Could not start update.');
        } else if (json?.data) {
          renderAgentUpdateCard(json.data, '${ctx.config.version}');
        }
      } catch (err) {
        alert('Update error: ' + err.message);
      }
    }

    // Auto-poll status every 3 seconds to update connection badge and updater card dynamically
    async function pollAgentUiStatus() {
      try {
        const r = await fetch('/api/status');
        const json = await r.json();
        if (json && json.data) {
          const badge = document.getElementById('cloudStatusBadge');
          const text = document.getElementById('cloudStatusText');
          if (json.data.connected) {
            badge.className = 'status-badge status-live';
            badge.querySelector('.dot').className = 'dot live';
            text.textContent = 'Cloud Connected';
          } else {
            badge.className = 'status-badge status-off';
            badge.querySelector('.dot').className = 'dot';
            text.textContent = 'Disconnected from Cloud';
          }
          if (json.data.update_status) {
            renderAgentUpdateCard(json.data.update_status, json.data.version || '${ctx.config.version}');
          }
        }
      } catch (_) {}
    }
    pollAgentUiStatus();
    setInterval(pollAgentUiStatus, 3000);
  </script>
</body>
</html>`;
}
