import http from 'http';

/**
 * Embedded Lightweight Web GUI for Windows Print Agent
 * Serves an interactive dashboard at http://127.0.0.1:4820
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
          const parsed = JSON.parse(body);
          if (!parsed.code) throw new Error('Provide 6-digit pairing code.');
          const result = await agentContext.pair(parsed.code, parsed.serverUrl);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true, message: `Paired successfully with ${result.shop_name}` }));
        } catch (err) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, message: err.message }));
        }
      });
      return;
    }

    // API: POST /api/set-server
    if (url.pathname === '/api/set-server' && req.method === 'POST') {
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', async () => {
        try {
          const parsed = JSON.parse(body);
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
          const { jobId } = JSON.parse(body);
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

    // API: POST /api/retry-job (operator-controlled; uncertain jobs require an explicit confirmation)
    if (url.pathname === '/api/retry-job' && req.method === 'POST') {
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', async () => {
        try {
          const { jobId, confirmUncertainOutput = false } = JSON.parse(body);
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

    // Serve HTML Dashboard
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
  const printers = ctx.cachedPrinters || [];
  const jobs = ctx.jobQueue ? ctx.jobQueue.getAllJobs().slice(-15).reverse() : [];
  const autoPrint = ctx.config.autoPrint !== false;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>PrintNest Desktop Agent</title>
  <style>
    :root {
      --primary: #2563eb;
      --bg: #f8fafc;
      --card: #ffffff;
      --text: #0f172a;
      --border: #e2e8f0;
      --success: #16a34a;
      --danger: #dc2626;
      --warning: #d97706;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
    body { background: var(--bg); color: var(--text); padding: 24px; max-width: 960px; margin: 0 auto; }
    header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 24px; padding-bottom: 16px; border-bottom: 1px solid var(--border); }
    .brand { display: flex; align-items: center; gap: 12px; }
    .logo { width: 36px; height: 36px; background: var(--primary); color: white; border-radius: 8px; display: flex; align-items: center; justify-content: center; font-size: 20px; font-weight: bold; }
    .badge { display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 999px; font-size: 12px; font-weight: 600; }
    .badge-online { background: #dcfce7; color: var(--success); }
    .badge-offline { background: #fee2e2; color: var(--danger); }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 16px; margin-bottom: 24px; }
    .card { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 18px; box-shadow: 0 1px 3px rgba(0,0,0,0.05); }
    .card h3 { font-size: 14px; text-transform: uppercase; letter-spacing: 0.05em; color: #64748b; margin-bottom: 12px; }
    .stat-val { font-size: 20px; font-weight: 800; color: #1e293b; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th { text-align: left; padding: 10px 12px; background: #f1f5f9; color: #475569; font-weight: 600; border-bottom: 1px solid var(--border); }
    td { padding: 10px 12px; border-bottom: 1px solid var(--border); }
    .btn { display: inline-flex; align-items: center; justify-content: center; padding: 8px 14px; border-radius: 6px; border: none; font-size: 13px; font-weight: 600; cursor: pointer; background: var(--primary); color: white; transition: 0.2s; }
    .btn:hover { opacity: 0.9; }
    .btn-secondary { background: #e2e8f0; color: #334155; }
    .pill { display: inline-block; padding: 2px 6px; border-radius: 4px; font-size: 11px; font-weight: 600; }
    .pill-green { background: #dcfce7; color: #15803d; }
    .pill-blue { background: #dbeafe; color: #1d4ed8; }
    .pill-gray { background: #f1f5f9; color: #64748b; }
    .pair-box { display: flex; gap: 8px; margin-top: 10px; }
    .input { padding: 8px 12px; border: 1px solid var(--border); border-radius: 6px; font-size: 14px; flex: 1; }
  </style>
</head>
<body>
  <header>
    <div class="brand">
      <div class="logo">🖨️</div>
      <div>
        <h1 style="font-size: 20px; font-weight: 800;">PrintNest Agent</h1>
        <p style="font-size: 12px; color: #64748b;">Universal Windows Spooler & Hardware Bridge</p>
      </div>
    </div>
    <div style="display: flex; align-items: center; gap: 12px;">
      <span class="badge ${isConnected ? 'badge-online' : 'badge-offline'}">
        <span style="width: 8px; height: 8px; border-radius: 50%; background: currentColor;"></span>
        ${isConnected ? 'Cloud Connected' : 'Disconnected'}
      </span>
      <span style="font-size: 11px; color: #94a3b8; font-family: monospace;">${ctx.config.version}</span>
    </div>
  </header>

  <div class="grid">
    <div class="card">
      <h3>Shop Pairing & Connection</h3>
      <div class="stat-val" style="color: ${isConnected ? 'var(--success)' : 'var(--danger)'};">
        ${isConnected ? `✅ ${ctx.shopName || 'Paired Shop'}` : '🔴 Not Connected'}
      </div>
      <p style="font-size: 12px; color: #64748b; margin-top: 4px;">Server: <code id="currentServerLabel">${ctx.config.serverUrl}</code></p>
      
      <div style="margin-top: 12px; padding: 12px; background: #f8fafc; border: 1px solid var(--border); border-radius: 8px;">
        <label style="font-size: 11px; font-weight: 700; color: #475569; display: block; margin-bottom: 3px;">1. PrintNest Server URL</label>
        <div style="display: flex; gap: 6px; margin-bottom: 8px;">
          <input type="text" id="serverInput" class="input" value="${ctx.config.serverUrl || 'http://localhost:5000'}" style="font-size: 12px;">
          <button class="btn btn-secondary" style="font-size: 11px; white-space: nowrap;" onclick="updateServer()">Set URL</button>
        </div>
        <label style="font-size: 11px; font-weight: 700; color: #475569; display: block; margin-bottom: 3px;">2. 6-Digit Shop Pairing Code</label>
        <div class="pair-box" style="margin-top: 0;">
          <input type="text" id="pairInput" class="input" placeholder="e.g. 123456" maxlength="6" style="letter-spacing: 2px; font-weight: bold; font-size: 14px;">
          <button class="btn" onclick="submitPair()">Pair Now</button>
        </div>
        <p style="font-size: 10.5px; color: #64748b; margin-top: 5px;">Generate code from Merchant Dashboard &gt; Printer &amp; Agent Setup</p>
      </div>
    </div>

    <div class="card">
      <h3>Print Mode</h3>
      <div class="stat-val" style="color: ${autoPrint ? 'var(--success)' : 'var(--warning)'};">
        ${autoPrint ? '⚡ Automatic Print' : '✋ Manual Approval'}
      </div>
      <p style="font-size: 12px; color: #64748b; margin-top: 4px;">
        ${autoPrint ? 'Incoming customer orders print automatically.' : 'Requires manual click before sending to printer.'}
      </p>
      <button class="btn btn-secondary" style="margin-top: 10px;" onclick="toggleAutoPrint()">Toggle Mode</button>
    </div>

    <div class="card">
      <h3>Connected Hardware</h3>
      <div class="stat-val">${printers.filter(p => p.is_online).length} of ${printers.length} Online</div>
      <p style="font-size: 12px; color: #64748b; margin-top: 4px;">Local spooler queried every 30s.</p>
      <button class="btn btn-secondary" style="margin-top: 10px; font-size: 12px;" onclick="refreshPrinters()">🔄 Query Windows Spooler</button>
    </div>
  </div>

  <div class="card" style="margin-bottom: 24px;">
    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px;">
      <h3 style="margin-bottom: 0;">Detected Windows Printers</h3>
      <button class="btn btn-secondary" style="font-size: 11px; padding: 4px 10px;" onclick="refreshPrinters()">🔄 Refresh Local Printers</button>
    </div>
    <table>
      <thead>
        <tr>
          <th>Printer Name</th>
          <th>Driver</th>
          <th>Type</th>
          <th>Duplex</th>
          <th>Status</th>
        </tr>
      </thead>
      <tbody>
        ${printers.length ? printers.map(p => `
          <tr>
            <td><strong>${p.name}</strong> ${p.is_default ? '<span class="pill pill-blue">Default</span>' : ''}</td>
            <td style="color: #64748b; font-size: 12px;">${p.driver_name || 'Generic'}</td>
            <td><span class="pill ${p.type === 'color' ? 'pill-blue' : 'pill-gray'}">${p.type.toUpperCase()}</span></td>
            <td>${p.supports_duplex ? '✅ Yes' : '❌ No'}</td>
            <td><span class="pill ${p.is_online ? 'pill-green' : 'pill-gray'}">${p.status_text || (p.is_online ? 'Ready' : 'Offline')}</span></td>
          </tr>
        `).join('') : '<tr><td colspan="5" style="text-align: center; color: #94a3b8; padding: 20px;">No printers detected. Confirm Windows Print Spooler is running.</td></tr>'}
      </tbody>
    </table>
  </div>

  <div class="card">
    <h3>Recent Print Jobs</h3>
    <table>
      <thead>
        <tr>
          <th>Job ID</th>
          <th>Customer</th>
          <th>Document</th>
          <th>Settings</th>
          <th>Printer</th>
          <th>Status</th>
        </tr>
      </thead>
      <tbody>
        ${jobs.length ? jobs.map(j => `
          <tr>
            <td style="font-family: monospace; font-size: 12px;">${j.job_id}</td>
            <td>${j.customer_name || 'Walk-in'}</td>
            <td>${j.file_name || 'Document.pdf'}</td>
            <td style="font-size: 12px; color: #64748b;">
              ${j.print_config?.color_mode?.toUpperCase()} · ${j.print_config?.sides?.toUpperCase()} · ${j.print_config?.copies || 1} copy
            </td>
            <td style="font-size: 12px; color: #64748b;">${j.printer_name || '—'}</td>
            <td>
              <span class="pill ${j.status === 'ready' || j.status === 'completed' ? 'pill-green' : (j.status === 'failed' ? 'badge-offline' : 'pill-blue')}">
                ${j.status?.toUpperCase()}
              </span>
              ${j.status === 'failed' ? `<button class="btn btn-secondary" onclick="retryJob('${j.job_id}', false)">Retry</button>` : ''}
              ${j.status === 'uncertain' ? `<button class="btn btn-secondary" onclick="retryJob('${j.job_id}', true)">Confirm no output & retry</button>` : ''}
            </td>
          </tr>
        `).join('') : '<tr><td colspan="6" style="text-align: center; color: #94a3b8; padding: 20px;">No print jobs received yet.</td></tr>'}
      </tbody>
    </table>
  </div>

  <script>
    async function submitPair() {
      const code = document.getElementById('pairInput').value.trim();
      const serverUrl = document.getElementById('serverInput') ? document.getElementById('serverInput').value.trim() : '';
      if (!code || !/^\\d{6}$/.test(code)) return alert('Enter a valid 6-digit pairing code.');
      try {
        const res = await fetch('/api/pair', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code, serverUrl })
        });
        const data = await res.json();
        alert(data.message || (data.success ? 'Paired successfully!' : 'Pairing failed.'));
        location.reload();
      } catch (err) {
        alert('Pairing error: ' + err.message);
      }
    }

    async function updateServer() {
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

    async function refreshPrinters() {
      try {
        const res = await fetch('/api/refresh-printers', { method: 'POST' });
        const data = await res.json();
        if (data.success) {
          location.reload();
        } else {
          alert('Refresh failed: ' + data.message);
        }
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
      if (confirmUncertainOutput && !confirm('Confirm that the printer did not produce this job. Retrying may create a duplicate if it did.')) return;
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

    // Auto-refresh status every 5 seconds
    setInterval(() => {
      fetch('/api/status').then(r => r.json()).then(data => {
        // Soft refresh if socket connection state changed
      }).catch(() => {});
    }, 5000);
  </script>
</body>
</html>`;
}
