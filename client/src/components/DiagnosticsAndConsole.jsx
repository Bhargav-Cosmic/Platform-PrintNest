import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Activity, Terminal, RefreshCw, Play, RotateCw, DownloadCloud,
  CheckCircle2, AlertTriangle, XCircle, HelpCircle, Search,
  Pause, Trash2, Printer, Cpu, HardDrive, ShieldCheck
} from 'lucide-react';

function compareSemverDiag(a = '0.0.0', b = '0.0.0') {
  const parse = (v) => String(v || '0').replace(/^v/i, '').split('-')[0].split('.').map(n => parseInt(n, 10) || 0);
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < Math.max(pa.length, pb.length, 3); i += 1) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

function StatusBadge({ status }) {
  const normalized = String(status || 'UNKNOWN').toUpperCase();
  if (normalized === 'PASS') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800 border border-emerald-200">
        <CheckCircle2 className="w-3 h-3 text-emerald-600" />
        PASS
      </span>
    );
  }
  if (normalized === 'WARNING') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-800 border border-amber-200">
        <AlertTriangle className="w-3 h-3 text-amber-600" />
        WARNING
      </span>
    );
  }
  if (normalized === 'FAIL') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-red-100 text-red-800 border border-red-200">
        <XCircle className="w-3 h-3 text-red-600" />
        FAIL
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-slate-100 text-slate-600 border border-slate-200">
      <HelpCircle className="w-3 h-3 text-slate-500" />
      UNKNOWN
    </span>
  );
}

export default function DiagnosticsAndConsole({
  shopId,
  authHeaders = {},
  socket = null,
  orders = []
}) {
  const [diagData, setDiagData] = useState(null);
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Live Console Controls
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [paused, setPaused] = useState(false);
  const [clearedAt, setClearedAt] = useState(null);
  const [levelFilter, setLevelFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  // Action busy flags
  const [runningDiag, setRunningDiag] = useState(false);
  const [restartingAgent, setRestartingAgent] = useState(false);
  const [refreshingPrinters, setRefreshingPrinters] = useState(false);
  const [testingPrinter, setTestingPrinter] = useState(false);
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [applyingUpdate, setApplyingUpdate] = useState(false);
  const [retryingJobId, setRetryingJobId] = useState(null);
  const [confirmDuplicateMap, setConfirmDuplicateMap] = useState({});

  const consoleEndRef = useRef(null);

  const safeJson = async (url, options = {}) => {
    const res = await fetch(url, options);
    const ct = res.headers.get('content-type') || '';
    const json = ct.includes('application/json') ? await res.json() : { success: false, message: `HTTP ${res.status}` };
    if (!res.ok || !json.success) {
      throw new Error(json.message || `Request failed (${res.status})`);
    }
    return json;
  };

  const fetchDiagnostics = async () => {
    try {
      const q = shopId ? `?shop_id=${encodeURIComponent(shopId)}` : '';
      const json = await safeJson(`/api/admin/agent/diagnostics${q}`, { headers: authHeaders });
      setDiagData(json.data);
      if (!paused && Array.isArray(json.data.logs)) {
        setLogs(json.data.logs);
      }
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDiagnostics();
  }, [shopId]);

  useEffect(() => {
    if (!autoRefresh || paused) return undefined;
    const timer = setInterval(fetchDiagnostics, 5000);
    return () => clearInterval(timer);
  }, [autoRefresh, paused, shopId]);

  useEffect(() => {
    if (!socket) return undefined;
    const onLog = (entry) => {
      if (paused || !entry) return;
      setLogs(prev => [...prev.slice(-249), entry]);
    };
    const onDiag = () => { void fetchDiagnostics(); };
    const onUpdateStatus = (updateStatus) => {
      setDiagData(prev => prev ? { ...prev, update_status: updateStatus } : prev);
    };
    const onAgentStatus = () => { void fetchDiagnostics(); };

    socket.on('AGENT_LOG_ENTRY', onLog);
    socket.on('AGENT_DIAGNOSTICS_UPDATE', onDiag);
    socket.on('AGENT_UPDATE_STATUS', onUpdateStatus);
    socket.on('AGENT_STATUS_CHANGED', onAgentStatus);
    socket.on('AGENT_TEST_PRINT_UPDATE', onDiag);

    return () => {
      socket.off('AGENT_LOG_ENTRY', onLog);
      socket.off('AGENT_DIAGNOSTICS_UPDATE', onDiag);
      socket.off('AGENT_UPDATE_STATUS', onUpdateStatus);
      socket.off('AGENT_STATUS_CHANGED', onAgentStatus);
      socket.off('AGENT_TEST_PRINT_UPDATE', onDiag);
    };
  }, [socket, paused]);

  const visibleLogs = useMemo(() => {
    return logs.filter(entry => {
      if (clearedAt && entry.timestamp && new Date(entry.timestamp).getTime() <= clearedAt) return false;
      if (levelFilter !== 'ALL' && entry.level !== levelFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const hay = `${entry.message || ''} ${entry.job_id || ''} ${entry.printer_name || ''} ${entry.details || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [logs, clearedAt, levelFilter, searchQuery]);

  const failedOrders = useMemo(
    () => (Array.isArray(orders) ? orders : []).filter(o => ['failed', 'needs_attention'].includes(o.status) && o.payment?.status === 'paid'),
    [orders]
  );

  const runAction = async (setter, fn, successText) => {
    setter(true);
    setError('');
    setNotice('');
    try {
      const res = await fn();
      if (successText) setNotice(typeof successText === 'function' ? successText(res) : successText);
      setTimeout(fetchDiagnostics, 800);
    } catch (err) {
      setError(err.message);
    } finally {
      setter(false);
    }
  };

  if (loading && !diagData) {
    return (
      <div className="p-8 bg-white rounded-3xl border border-slate-200 text-center">
        <RefreshCw className="w-6 h-6 animate-spin mx-auto text-blue-600 mb-2" />
        <p className="text-xs font-bold text-slate-600">Loading Diagnostics &amp; Live Console...</p>
      </div>
    );
  }

  const checks = diagData?.diagnostics?.checks || {};
  const overallStatus = diagData?.diagnostics?.overall_status || 'UNKNOWN';
  const printers = diagData?.detected_printers || [];
  const activePrinter = printers.find(p => p.name === diagData?.default_printer)
    || printers.find(p => (diagData?.selected_printers || []).includes(p.name))
    || null;
  const updateState = diagData?.update_status || {};
  const installedVersion = diagData?.version || '1.0.0';
  const latestVersion = diagData?.latest_version || null;
  const updateAvailable = Boolean(latestVersion && installedVersion && compareSemverDiag(latestVersion, installedVersion) > 0);
  const supportsRemoteUpdate = compareSemverDiag(installedVersion, '1.1.0') >= 0;
  const sumatraAvailable = Boolean(diagData?.sumatra_health?.installed && checks.sumatra?.status === 'PASS');

  return (
    <div className="space-y-5 max-w-5xl">
      {/* Quick Hardware & Engine Readiness Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className={`p-4 rounded-2xl border flex items-center justify-between gap-3 ${
          diagData?.connected ? 'bg-emerald-50/70 border-emerald-200' : 'bg-amber-50/70 border-amber-200'
        }`}>
          <div>
            <span className="text-[11px] font-bold uppercase text-slate-500 block">Agent Status</span>
            <strong className={`text-sm font-black ${diagData?.connected ? 'text-emerald-800' : 'text-amber-800'}`}>
              {diagData?.connected ? `Online (${diagData?.device_name || 'Connected'})` : 'Offline — Not Connected'}
            </strong>
          </div>
          <StatusBadge status={checks.agent_connection?.status} />
        </div>

        <div className={`p-4 rounded-2xl border flex items-center justify-between gap-3 ${
          sumatraAvailable ? 'bg-emerald-50/70 border-emerald-200' : 'bg-red-50/70 border-red-200'
        }`}>
          <div>
            <span className="text-[11px] font-bold uppercase text-slate-500 block">SumatraPDF Print Engine</span>
            <strong className={`text-sm font-black ${sumatraAvailable ? 'text-emerald-800' : 'text-red-700'}`}>
              {sumatraAvailable
                ? `Sumatra Available (v${diagData?.sumatra_health?.version || '3.6.1'})`
                : 'Sumatra Not Verified'}
            </strong>
          </div>
          <StatusBadge status={checks.sumatra?.status} />
        </div>

        <div className={`p-4 rounded-2xl border flex items-center justify-between gap-3 ${
          updateAvailable ? 'bg-indigo-50/80 border-indigo-200' : 'bg-white border-slate-200'
        }`}>
          <div>
            <span className="text-[11px] font-bold uppercase text-slate-500 block">Agent Version</span>
            <strong className="text-sm font-black text-slate-900">
              v{installedVersion}
              {updateAvailable && latestVersion ? ` → v${latestVersion} available` : ' (Up to date)'}
            </strong>
          </div>
          <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black border ${
            updateAvailable
              ? 'bg-indigo-600 text-white border-indigo-600'
              : 'bg-emerald-100 text-emerald-800 border-emerald-200'
          }`}>
            {updateAvailable ? 'UPDATE READY' : 'CURRENT'}
          </span>
        </div>
      </div>

      {/* Alerts */}
      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-semibold">
            <XCircle className="w-4 h-4 text-red-600 shrink-0" />
            <span>{error}</span>
          </div>
          <button type="button" onClick={() => setError('')} className="text-red-700 font-bold underline">Dismiss</button>
        </div>
      )}
      {notice && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-semibold">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{notice}</span>
          </div>
          <button type="button" onClick={() => setNotice('')} className="text-emerald-700 font-bold underline">Dismiss</button>
        </div>
      )}

      {/* Overall Honest Diagnostics Header + Actions */}
      <div className={`p-5 rounded-3xl border bg-white space-y-4 ${
        overallStatus === 'PASS' ? 'border-emerald-200' : (overallStatus === 'FAIL' ? 'border-red-200' : 'border-amber-200')
      }`}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className={`w-11 h-11 rounded-2xl flex items-center justify-center ${
              overallStatus === 'PASS' ? 'bg-emerald-100 text-emerald-700' : (overallStatus === 'FAIL' ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-700')
            }`}>
              <Activity className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-black text-slate-900">Diagnostics &amp; Live Console</h2>
                <StatusBadge status={overallStatus} />
              </div>
              <p className="text-xs text-slate-500">
                {overallStatus === 'PASS'
                  ? 'All mandatory agent, SumatraPDF, spooler, and printer checks are verified.'
                  : 'Diagnostics reflect real executed checks. Green PASS is never reported when a check is failing or unverified.'}
              </p>
            </div>
          </div>

          {/* Section E: Actions Toolbar */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={runningDiag || !diagData?.connected}
              onClick={() => runAction(setRunningDiag, () => safeJson('/api/admin/agent/diagnostics/run', {
                method: 'POST', headers: { ...authHeaders, 'Content-Type': 'application/json' }, body: JSON.stringify({ shop_id: shopId })
              }), 'Live diagnostics probe completed on Print Agent.')}
              className="px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-40"
            >
              <Activity className={`w-3.5 h-3.5 ${runningDiag ? 'animate-spin' : ''}`} />
              Run Diagnostics
            </button>

            <button
              type="button"
              disabled={refreshingPrinters || !diagData?.connected}
              onClick={() => runAction(setRefreshingPrinters, () => safeJson('/api/admin/agent/refresh-printers', {
                method: 'POST', headers: { ...authHeaders, 'Content-Type': 'application/json' }, body: JSON.stringify({ shop_id: shopId })
              }), 'Printer list refresh triggered on Windows Spooler.')}
              className="px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-40"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshingPrinters ? 'animate-spin' : ''}`} />
              Refresh Printers
            </button>

            <button
              type="button"
              disabled={testingPrinter || !diagData?.connected || !activePrinter}
              onClick={() => runAction(setTestingPrinter, () => safeJson('/api/admin/agent/test-print', {
                method: 'POST',
                headers: { ...authHeaders, 'Content-Type': 'application/json' },
                body: JSON.stringify({ shop_id: shopId, printer_name: activePrinter?.name })
              }), `Test print dispatched to "${activePrinter?.name}".`)}
              className="px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-40"
            >
              <Play className="w-3.5 h-3.5 text-blue-600" />
              Test Selected Printer
            </button>

            <button
              type="button"
              disabled={checkingUpdates}
              onClick={() => runAction(setCheckingUpdates, () => safeJson('/api/admin/agent/check-updates', {
                method: 'POST', headers: { ...authHeaders, 'Content-Type': 'application/json' }, body: JSON.stringify({ shop_id: shopId })
              }), (r) => r.data?.latest_version ? `Latest signed release: v${r.data.latest_version}` : 'No update manifest published yet.')}
              className="px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-40"
            >
              <DownloadCloud className="w-3.5 h-3.5 text-indigo-600" />
              Check Updates
            </button>

            <button
              type="button"
              disabled={restartingAgent || !diagData?.connected}
              onClick={() => runAction(setRestartingAgent, () => safeJson('/api/admin/agent/restart', {
                method: 'POST', headers: { ...authHeaders, 'Content-Type': 'application/json' }, body: JSON.stringify({ shop_id: shopId })
              }), 'Restart command sent to Windows Print Agent.')}
              className="px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-40"
            >
              <RotateCw className={`w-3.5 h-3.5 ${restartingAgent ? 'animate-spin' : ''}`} />
              Restart Agent
            </button>
          </div>
        </div>

        {/* Honest Check Summary Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-2 border-t border-slate-100">
          {[
            { key: 'agent_connection', label: 'Agent Connection' },
            { key: 'sumatra', label: 'SumatraPDF Engine' },
            { key: 'printer_queue', label: 'Printer Queue' },
            { key: 'job_dispatch', label: 'Backend Job Dispatch' },
            { key: 'test_print', label: 'Test Print Verification' },
            { key: 'spooler', label: 'Windows Print Spooler' }
          ].map(({ key, label }) => {
            const item = checks[key] || { status: 'UNKNOWN', detail: 'Not reported' };
            return (
              <div key={key} className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-slate-800">{label}</span>
                  <StatusBadge status={item.status} />
                </div>
                <p className="text-[11px] text-slate-600 leading-snug break-words">{item.detail}</p>
              </div>
            );
          })}
        </div>
      </div>

      {/* Sections A, B, C: Agent Health | Print Engine | Printer Health */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* A. Agent Health & Updater */}
        <div className="p-5 rounded-3xl bg-white border border-slate-200 space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <h3 className="font-black text-slate-900 flex items-center gap-1.5">
              <Cpu className="w-4 h-4 text-blue-600" />
              A. Agent Health &amp; Updates
            </h3>
            <StatusBadge status={checks.agent_connection?.status} />
          </div>

          <div className="space-y-1.5 text-[11px] font-mono">
            <div className="flex justify-between"><span className="text-slate-500">Connection:</span><strong className={diagData?.connected ? 'text-emerald-700' : 'text-red-600'}>{diagData?.connected ? 'Online' : 'Offline'}</strong></div>
            <div className="flex justify-between"><span className="text-slate-500">Pairing:</span><strong>{diagData?.installed ? 'Paired (DPAPI)' : 'Not Paired'}</strong></div>
            <div className="flex justify-between"><span className="text-slate-500">PC Name:</span><strong>{diagData?.device_name || '—'}</strong></div>
            <div className="flex justify-between"><span className="text-slate-500">Installed Ver:</span><strong>v{installedVersion}</strong></div>
            <div className="flex justify-between"><span className="text-slate-500">Latest Ver:</span><strong>{latestVersion ? `v${latestVersion}` : '—'}</strong></div>
            <div className="flex justify-between"><span className="text-slate-500">Last Heartbeat:</span><strong>{diagData?.last_seen ? new Date(diagData.last_seen).toLocaleTimeString() : 'Never'}</strong></div>
            <div className="flex justify-between"><span className="text-slate-500">Current Job:</span><strong>{diagData?.current_job?.job_id || 'Idle'}</strong></div>
            <div className="flex justify-between"><span className="text-slate-500">Update Status:</span><strong className="uppercase">{updateState.status || (updateAvailable ? 'update_available' : 'up_to_date')}</strong></div>
            {updateState.last_successful_update && (
              <div className="flex justify-between"><span className="text-slate-500">Last Updated:</span><strong>{new Date(updateState.last_successful_update).toLocaleDateString()}</strong></div>
            )}
          </div>

          {(updateState.status === 'downloading' || updateState.status === 'verifying' || updateState.status === 'installing') && (
            <div className="space-y-1">
              <div className="flex justify-between text-[10px] font-bold text-blue-700">
                <span>Updating agent ({updateState.status})...</span>
                <span>{updateState.progress || 0}%</span>
              </div>
              <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                <div className="h-full bg-blue-600 transition-all" style={{ width: `${updateState.progress || 0}%` }} />
              </div>
            </div>
          )}

          {updateState.error && (
            <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-[11px] text-red-700">
              <strong>Update Error:</strong> {updateState.error}
            </div>
          )}

          {(updateAvailable || updateState.status === 'failed' || updateState.status === 'rolled_back') && diagData?.connected && (
            supportsRemoteUpdate ? (
              <button
                type="button"
                disabled={applyingUpdate}
                onClick={() => runAction(setApplyingUpdate, () => safeJson('/api/admin/agent/apply-update', {
                  method: 'POST', headers: { ...authHeaders, 'Content-Type': 'application/json' }, body: JSON.stringify({ shop_id: shopId })
                }), `Update to v${latestVersion} initiated on shop PC.`)}
                className="w-full py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs inline-flex items-center justify-center gap-1.5"
              >
                <DownloadCloud className="w-3.5 h-3.5" />
                {updateState.status === 'failed' || updateState.status === 'rolled_back' ? 'Retry Signed Update' : `Install Update v${latestVersion}`}
              </button>
            ) : (
              <div className="space-y-2">
                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-800">
                  Agent <strong>v{installedVersion}</strong> predates 1-click remote updates. Run the latest installer once on this shop PC; future updates (v1.1.0+) apply automatically.
                </div>
                <a
                  href="/api/agent/download"
                  download
                  className="w-full py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs inline-flex items-center justify-center gap-1.5"
                >
                  <DownloadCloud className="w-3.5 h-3.5" />
                  Download Latest Installer (v{latestVersion})
                </a>
              </div>
            )
          )}
        </div>

        {/* B. Print Engine */}
        <div className="p-5 rounded-3xl bg-white border border-slate-200 space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <h3 className="font-black text-slate-900 flex items-center gap-1.5">
              <HardDrive className="w-4 h-4 text-indigo-600" />
              B. Print Engine (SumatraPDF)
            </h3>
            <StatusBadge status={checks.sumatra?.status} />
          </div>

          <div className="space-y-1.5 text-[11px] font-mono">
            <div className="flex justify-between"><span className="text-slate-500">Installed:</span><strong className={sumatraAvailable ? 'text-emerald-700' : 'text-red-600'}>{sumatraAvailable ? 'Yes — Sumatra Available' : (diagData?.sumatra_health?.installed ? 'Yes (Unverified)' : (diagData?.connected ? 'No' : 'Unknown'))}</strong></div>
            <div className="flex justify-between"><span className="text-slate-500">Version:</span><strong>{diagData?.sumatra_health?.version || '—'}</strong></div>
            <div>
              <span className="text-slate-500 block">Executable Path:</span>
              <code className="block mt-0.5 p-1.5 rounded bg-slate-50 border border-slate-200 text-[10px] break-all text-slate-800">
                {diagData?.sumatra_health?.executablePath || 'Not configured'}
              </code>
            </div>
            <div className="flex justify-between"><span className="text-slate-500">PDF Validation:</span><strong>{diagData?.sumatra_health?.pdfEngineVerified ? 'PASS (Real Test PDF)' : 'Unverified'}</strong></div>
            <div className="flex justify-between"><span className="text-slate-500">Windows Spooler:</span><strong>{checks.spooler?.status || 'UNKNOWN'}</strong></div>
            <div className="flex justify-between"><span className="text-slate-500">Last Print Result:</span><strong>{diagData?.last_test_print?.status || 'None'}</strong></div>
          </div>

          {diagData?.sumatra_health?.error && (
            <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-[11px] text-red-700">
              {diagData.sumatra_health.error}
            </div>
          )}
        </div>

        {/* C. Printer Health */}
        <div className="p-5 rounded-3xl bg-white border border-slate-200 space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <h3 className="font-black text-slate-900 flex items-center gap-1.5">
              <Printer className="w-4 h-4 text-emerald-600" />
              C. Active Printer Health
            </h3>
            <StatusBadge status={checks.printer_queue?.status} />
          </div>

          {activePrinter ? (
            <div className="space-y-1.5 text-[11px] font-mono">
              <div className="flex justify-between"><span className="text-slate-500">Active Printer:</span><strong className="truncate max-w-[170px]">{activePrinter.name}</strong></div>
              <div className="flex justify-between"><span className="text-slate-500">State:</span><strong className={activePrinter.is_online ? 'text-emerald-700' : 'text-red-600'}>{activePrinter.is_online ? `Online (${activePrinter.status?.state || 'Idle'})` : 'Offline'}</strong></div>
              <div className="flex justify-between"><span className="text-slate-500">Driver:</span><strong className="truncate max-w-[170px]">{activePrinter.driver_name || 'Generic'}</strong></div>
              <div className="flex justify-between"><span className="text-slate-500">Trays Reported:</span><strong>{(activePrinter.tray_records || []).length || (activePrinter.trays || []).length || 0}</strong></div>
              <div className="flex justify-between"><span className="text-slate-500">Color Support:</span><strong>{activePrinter.supports_color === true ? 'Color & B&W' : (activePrinter.supports_color === false ? 'Mono' : 'Unknown')}</strong></div>
              <div className="flex justify-between"><span className="text-slate-500">Duplex Support:</span><strong>{activePrinter.supports_duplex === true ? 'Two-Sided' : (activePrinter.supports_duplex === false ? 'Single-Sided' : 'Unknown')}</strong></div>
              <div className="flex justify-between"><span className="text-slate-500">Last Test Print:</span><strong>{diagData?.last_test_print ? `${diagData.last_test_print.status} (physical unverified)` : 'None'}</strong></div>
            </div>
          ) : (
            <p className="text-[11px] text-slate-500">No active physical printer selected or agent is offline.</p>
          )}
        </div>
      </div>

      {/* Safe Retry for Failed / Needs-Attention Jobs */}
      {failedOrders.length > 0 && (
        <div className="p-5 rounded-3xl bg-amber-50/60 border border-amber-200 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-black uppercase tracking-wider text-amber-900">
              Jobs Needing Attention / Safe Retry ({failedOrders.length})
            </h3>
            <span className="text-[11px] text-amber-800">Retries generate fresh private grants and prevent duplicate prints.</span>
          </div>
          <div className="space-y-2">
            {failedOrders.map(order => {
              const needsConfirm = Boolean(order.print_agent?.retry_confirmation_required);
              return (
                <div key={order.id} className="p-3 rounded-2xl bg-white border border-amber-200 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className="font-mono font-bold text-slate-900">#{order.id} · <span className="text-red-600 uppercase">{order.status}</span></div>
                    <div className="text-[11px] text-slate-600 truncate">{order.print_agent?.error_message || 'Print execution error'}</div>
                    {needsConfirm && (
                      <label className="mt-1.5 inline-flex items-center gap-1.5 text-[11px] font-semibold text-amber-900 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(confirmDuplicateMap[order.id])}
                          onChange={(e) => setConfirmDuplicateMap(prev => ({ ...prev, [order.id]: e.target.checked }))}
                        />
                        Confirm printer did not output pages (safe to retry)
                      </label>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={retryingJobId === order.id || (needsConfirm && !confirmDuplicateMap[order.id])}
                    onClick={() => runAction(
                      (v) => setRetryingJobId(v ? order.id : null),
                      () => safeJson(`/api/admin/agent/retry-job/${encodeURIComponent(order.id)}`, {
                        method: 'POST',
                        headers: { ...authHeaders, 'Content-Type': 'application/json' },
                        body: JSON.stringify({ shop_id: shopId, confirm_no_duplicate_output: Boolean(confirmDuplicateMap[order.id]) })
                      }),
                      `Job #${order.id} safely re-queued with fresh download grants.`
                    )}
                    className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold disabled:opacity-40"
                  >
                    {retryingJobId === order.id ? 'Retrying...' : 'Retry Failed Job'}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Section D: Live Agent Console */}
      <div className="rounded-3xl bg-slate-950 text-slate-100 border border-slate-800 overflow-hidden shadow-lg">
        <div className="p-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-slate-900/70">
          <div className="flex items-center gap-2">
            <Terminal className="w-4 h-4 text-emerald-400" />
            <h3 className="text-xs font-black uppercase tracking-wider text-white">D. Live Agent Console</h3>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-slate-800 text-slate-300">
              {visibleLogs.length} events
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter job, printer, error..."
                className="pl-8 pr-2.5 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-[11px] text-white placeholder-slate-400 focus:outline-none focus:border-blue-500"
              />
            </div>

            <select
              value={levelFilter}
              onChange={(e) => setLevelFilter(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-[11px] font-bold text-slate-200"
            >
              <option value="ALL">All Levels</option>
              <option value="INFO">INFO</option>
              <option value="SUCCESS">SUCCESS</option>
              <option value="WARNING">WARNING</option>
              <option value="ERROR">ERROR</option>
            </select>

            <button
              type="button"
              onClick={() => setAutoRefresh(v => !v)}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border ${
                autoRefresh ? 'bg-emerald-950/60 border-emerald-700 text-emerald-300' : 'bg-slate-800 border-slate-700 text-slate-400'
              }`}
            >
              Auto: {autoRefresh ? 'ON' : 'OFF'}
            </button>

            <button
              type="button"
              onClick={() => setPaused(v => !v)}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border inline-flex items-center gap-1 ${
                paused ? 'bg-amber-950/60 border-amber-700 text-amber-300' : 'bg-slate-800 border-slate-700 text-slate-200'
              }`}
            >
              <Pause className="w-3 h-3" />
              {paused ? 'Resume' : 'Pause'}
            </button>

            <button
              type="button"
              onClick={() => setClearedAt(Date.now())}
              className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 inline-flex items-center gap-1"
              title="Clear console view only (stored server logs remain preserved)"
            >
              <Trash2 className="w-3 h-3" />
              Clear View
            </button>
          </div>
        </div>

        <div className="p-4 h-72 overflow-y-auto font-mono text-[11px] space-y-1.5">
          {visibleLogs.length === 0 ? (
            <div className="h-full flex items-center justify-center text-slate-500">
              No console events matching current filters.
            </div>
          ) : (
            visibleLogs.map((entry, idx) => {
              const badgeColor = entry.level === 'ERROR'
                ? 'text-red-400 bg-red-950/60 border-red-800'
                : (entry.level === 'WARNING'
                  ? 'text-amber-300 bg-amber-950/60 border-amber-800'
                  : (entry.level === 'SUCCESS'
                    ? 'text-emerald-300 bg-emerald-950/60 border-emerald-800'
                    : 'text-sky-300 bg-sky-950/60 border-sky-800'));
              return (
                <div key={entry.id || idx} className="flex flex-wrap items-baseline gap-2 py-0.5 border-b border-slate-900/80">
                  <span className="text-slate-500 shrink-0">{entry.timestamp ? new Date(entry.timestamp).toLocaleTimeString() : '--:--:--'}</span>
                  <span className={`px-1.5 py-0.2 rounded border text-[9.5px] font-bold shrink-0 ${badgeColor}`}>{entry.level}</span>
                  {entry.job_id && <span className="text-indigo-300 font-bold shrink-0">[{entry.job_id}]</span>}
                  {entry.printer_name && <span className="text-cyan-300 shrink-0">({entry.printer_name})</span>}
                  <span className="text-slate-200 break-words">{entry.message}</span>
                  {entry.details && <span className="text-slate-400 text-[10px]">— {entry.details}</span>}
                </div>
              );
            })
          )}
          <div ref={consoleEndRef} />
        </div>
        <div className="px-4 py-2 bg-slate-900/90 border-t border-slate-800 flex items-center justify-between text-[10px] text-slate-400">
          <span className="inline-flex items-center gap-1">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
            Tokens, signed file URLs, and customer PII are redacted automatically.
          </span>
          <span>Clear View hides display lines locally without erasing server audit logs.</span>
        </div>
      </div>
    </div>
  );
}
