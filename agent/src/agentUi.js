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
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({
        success: true,
        data: {
          paired: Boolean(agentContext.shopToken),
          shop_name: agentContext.shopName || (agentContext.shopToken ? 'Paired Shop' : 'Not Paired'),
          server_url: agentContext.config.serverUrl,
          connected: Boolean(agentContext.socket?.connected),
          version: agentContext.config.version,
          auto_print: Boolean(agentContext.config.autoPrint !== false),
          printers: agentContext.cachedPrinters || [],
          queue: agentContext.jobQueue ? agentContext.jobQueue.getAllJobs().slice(-20).reverse() : []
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
  <title>PrintNest Windows Hardware Bridge</title>
  <style>
    :root {
      --bg: #f8fafc;
      --card: #ffffff;
      --border: #e2e8f0;
      --border-focus: #3b82f6;
      --text: #0f172a;
      --muted: #64748b;
      --primary: #1d4ed8;
      --primary-hover: #1e40af;
      --success: #059669;
      --success-bg: #ecfdf5;
      --danger: #dc2626;
      --danger-bg: #fef2f2;
      --warning: #d97706;
      --warning-bg: #fffbeb;
      --header-bg: #090d16;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
    body { background: var(--bg); color: var(--text); padding: 24px; max-width: 1040px; margin: 0 auto; line-height: 1.5; }

    header {
      background: var(--header-bg);
      color: white;
      padding: 20px 24px;
      border-radius: 18px;
      margin-bottom: 24px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 16px;
      box-shadow: 0 4px 12px rgba(0,0,0,0.08);
    }
    .brand-wrap { display: flex; align-items: center; gap: 14px; }
    .brand-icon {
      width: 44px; height: 44px;
      background: linear-gradient(135deg, #2563eb, #1d4ed8);
      color: white;
      border-radius: 12px;
      display: flex; align-items: center; justify-content: center;
      font-size: 22px;
    }
    .brand-title { font-size: 19px; font-weight: 800; letter-spacing: -0.02em; }
    .brand-sub { font-size: 12px; color: #94a3b8; }

    .status-badge {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 6px 14px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.02em;
    }
    .status-live { background: #064e3b; color: #34d399; border: 1px solid #059669; }
    .status-off { background: #4c0519; color: #fda4af; border: 1px solid #e11d48; }

    .dot { width: 8px; height: 8px; border-radius: 50%; background: currentColor; }
    .dot.live { box-shadow: 0 0 8px #34d399; }

    .grid-main {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
      gap: 20px;
      margin-bottom: 24px;
    }

    .card {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 16px;
      padding: 22px;
      box-shadow: 0 1px 3px rgba(0,0,0,0.03);
    }
    .card-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 14px;
      padding-bottom: 10px;
      border-bottom: 1px solid #f1f5f9;
    }
    .card-title {
      font-size: 13px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: #475569;
    }

    .input-group { margin-bottom: 14px; }
    .label { display: block; font-size: 11.5px; font-weight: 700; color: #334155; margin-bottom: 5px; }
    .input {
      width: 100%;
      padding: 9px 12px;
      border: 1px solid var(--border);
      border-radius: 8px;
      font-size: 13px;
      color: #0f172a;
      transition: border 0.15s;
    }
    .input:focus { outline: none; border-color: var(--border-focus); ring: 2px solid #bfdbfe; }

    .preset-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
    .chip {
      background: #f1f5f9;
      border: 1px solid #cbd5e1;
      padding: 3px 8px;
      border-radius: 6px;
      font-size: 11px;
      font-weight: 600;
      color: #334155;
      cursor: pointer;
      transition: all 0.15s;
    }
    .chip:hover { background: #e2e8f0; color: #0f172a; border-color: #94a3b8; }
    .chip.active { background: #dbeafe; color: #1e40af; border-color: #93c5fd; }

    .pair-row { display: flex; gap: 8px; margin-top: 6px; }
    .pair-input {
      font-family: monospace;
      font-size: 18px;
      font-weight: 800;
      letter-spacing: 4px;
      text-align: center;
      max-width: 160px;
      padding: 8px;
    }

    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      padding: 8px 16px;
      border-radius: 8px;
      border: none;
      font-size: 12.5px;
      font-weight: 700;
      cursor: pointer;
      transition: all 0.15s;
    }
    .btn-primary { background: var(--primary); color: white; }
    .btn-primary:hover { background: var(--primary-hover); }
    .btn-outline { background: white; border: 1px solid var(--border); color: #334155; }
    .btn-outline:hover { background: #f8fafc; border-color: #cbd5e1; }
    .btn-danger { background: var(--danger-bg); border: 1px solid #fca5a5; color: var(--danger); }
    .btn-danger:hover { background: #fee2e2; }

    .stat-hero { font-size: 24px; font-weight: 800; color: #0f172a; letter-spacing: -0.02em; margin-bottom: 4px; }
    .stat-desc { font-size: 12px; color: var(--muted); }

    table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
    th {
      text-align: left;
      padding: 10px 14px;
      background: #f8fafc;
      color: #475569;
      font-weight: 700;
      border-bottom: 1px solid var(--border);
      font-size: 11.5px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    td { padding: 12px 14px; border-bottom: 1px solid #f1f5f9; vertical-align: middle; }
    tr:last-child td { border-bottom: none; }
    tr:hover td { background: #fafafa; }

    .badge-pill {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 3px 8px;
      border-radius: 6px;
      font-size: 11px;
      font-weight: 700;
    }
    .badge-emerald { background: var(--success-bg); color: var(--success); border: 1px solid #a7f3d0; }
    .badge-blue { background: #eff6ff; color: #1d4ed8; border: 1px solid #bfdbfe; }
    .badge-amber { background: var(--warning-bg); color: var(--warning); border: 1px solid #fde68a; }
    .badge-slate { background: #f1f5f9; color: #475569; border: 1px solid #e2e8f0; }

    .alert-box {
      padding: 12px 14px;
      border-radius: 10px;
      font-size: 12px;
      margin-top: 12px;
      display: flex;
      align-items: flex-start;
      gap: 10px;
    }
    .alert-info { background: #eff6ff; border: 1px solid #bfdbfe; color: #1e40af; }
    .alert-warn { background: var(--warning-bg); border: 1px solid #fde68a; color: #92400e; }
  </style>
</head>
<body>

  <!-- Top Hardware Engine Header -->
  <header>
    <div class="brand-wrap">
      <div class="brand-icon">🖨️</div>
      <div>
        <div class="brand-title">PrintNest Desktop Agent</div>
        <div class="brand-sub">Universal Windows Print Spooler & Hardware Dispatcher</div>
      </div>
    </div>
    <div style="display: flex; align-items: center; gap: 12px;">
      <span class="status-badge ${isConnected ? 'status-live' : 'status-off'}" id="cloudStatusBadge">
        <span class="dot ${isConnected ? 'live' : ''}"></span>
        <span id="cloudStatusText">${isConnected ? 'Cloud Connected' : 'Disconnected from Cloud'}</span>
      </span>
      <span style="font-size: 11px; color: #94a3b8; font-family: monospace;">${ctx.config.version}</span>
    </div>
  </header>

  <!-- Control Grid -->
  <div class="grid-main">

    <!-- Card 1: Cloud Server & Shop Pairing -->
    <div class="card">
      <div class="card-header">
        <span class="card-title">1. Cloud Server & Shop Pairing</span>
        <span class="badge-pill ${isPaired ? 'badge-emerald' : 'badge-slate'}">
          ${isPaired ? 'Shop Paired' : 'Not Paired'}
        </span>
      </div>

      <!-- Server URL configuration -->
      <div class="input-group">
        <label class="label">Target PrintNest Cloud URL</label>
        <div style="display: flex; gap: 6px;">
          <input type="text" id="serverInput" class="input" value="${currentUrl}">
          <button class="btn btn-outline" onclick="saveServerUrl()">Save</button>
        </div>
        <div class="preset-chips">
          <span style="font-size: 10.5px; color: #94a3b8; align-self: center;">Presets:</span>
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
        <p style="font-size: 11px; color: #64748b; margin-top: 6px;">
          ${isPaired 
            ? `Currently linked to: <strong>${ctx.shopName || 'Paired Shop'}</strong>` 
            : 'Generate your 6-digit code in Merchant Dashboard > Hardware Setup.'}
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
        <span class="card-title">2. Spooler Automation & Mode</span>
        <button class="btn btn-outline" style="font-size: 11px; padding: 4px 10px;" onclick="refreshPrinters()">
          🔄 Query Spooler
        </button>
      </div>

      <div style="margin-bottom: 18px;">
        <div class="stat-hero" style="color: ${autoPrint ? 'var(--success)' : 'var(--warning)'};">
          ${autoPrint ? '⚡ Automatic Print' : '✋ Manual Approval'}
        </div>
        <p class="stat-desc">
          ${autoPrint 
            ? 'Incoming customer orders dispatch directly to selected Windows spooler.' 
            : 'Orders wait in local queue until approved by operator.'}
        </p>
        <button class="btn btn-outline" style="margin-top: 10px;" onclick="toggleAutoPrint()">
          Toggle to ${autoPrint ? 'Manual Approval' : 'Automatic Print'}
        </button>
      </div>

      <div style="padding-top: 14px; border-top: 1px solid #f1f5f9;">
        <div style="display: flex; justify-content: space-between; align-items: baseline;">
          <span style="font-size: 12px; font-weight: 700; color: #475569;">Connected Windows Printers</span>
          <span class="badge-pill badge-emerald">
            ${printers.filter(p => p.is_online).length} of ${printers.length} Online
          </span>
        </div>
        <p style="font-size: 11px; color: #94a3b8; margin-top: 4px;">
          Hardware queried via Windows System.Printing and WMI spooler every 30s.
        </p>
      </div>
    </div>

  </div>

  <!-- Detected Printers Table -->
  <div class="card" style="margin-bottom: 24px;">
    <div class="card-header">
      <span class="card-title">Detected Windows Printers & Hardware Capabilities</span>
      <span style="font-size: 11.5px; color: #64748b;">${printers.length} device${printers.length === 1 ? '' : 's'} discovered</span>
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
                <div style="font-weight: 800; color: #0f172a; font-size: 13px;">
                  ${p.name}
                  ${p.is_default ? '<span class="badge-pill badge-blue" style="margin-left: 6px; font-size: 10px;">Default</span>' : ''}
                </div>
                <div style="font-size: 11px; color: #64748b; margin-top: 1px;">
                  ${p.driver_name || 'Windows Driver'} · <span style="font-family: monospace;">${p.port_name || 'Local'}</span>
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
            <td colspan="5" style="text-align: center; color: #94a3b8; padding: 24px;">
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
      <span style="font-size: 11.5px; color: #64748b;">${jobs.length} cached</span>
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
            <td style="font-family: monospace; font-weight: 700; font-size: 12px; color: #1e40af;">${j.job_id}</td>
            <td style="font-weight: 600;">${j.customer_name || 'Walk-in'}</td>
            <td style="color: #334155;">${j.file_name || 'Document.pdf'}</td>
            <td style="font-size: 11.5px; color: #64748b;">
              ${(j.print_config?.color_mode || 'BW').toUpperCase()} · ${(j.print_config?.sides || 'SINGLE').toUpperCase()} · ${j.print_config?.copies || 1} copy
            </td>
            <td style="font-size: 11.5px; color: #475569;">${j.printer_name || 'Auto-selected'}</td>
            <td>
              <span class="badge-pill ${
                j.status === 'ready' || j.status === 'completed' 
                  ? 'badge-emerald' 
                  : (j.status === 'failed' ? 'badge-amber' : 'badge-blue')
              }">
                ${(j.status || 'QUEUED').toUpperCase()}
              </span>
              ${j.status === 'failed' ? `<button class="btn btn-outline" style="padding: 2px 8px; font-size: 10px; margin-left: 6px;" onclick="retryJob('${j.job_id}', false)">Retry</button>` : ''}
            </td>
          </tr>
        `).join('') : `
          <tr>
            <td colspan="6" style="text-align: center; color: #94a3b8; padding: 24px;">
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

    // Auto-poll status every 4 seconds to update connection badge dynamically
    setInterval(async () => {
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
        }
      } catch (_) {}
    }, 4000);
  </script>
</body>
</html>`;
}
