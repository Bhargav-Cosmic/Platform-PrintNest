import React, { useCallback, useEffect, useState } from 'react';
import {
  Copy,
  KeyRound,
  Play,
  Printer,
  RefreshCw,
  Unplug
} from 'lucide-react';

async function safeJsonFetch(url, options) {
  const res = await fetch(url, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok && !data.message) {
    throw new Error(`Request failed (${res.status})`);
  }
  return data;
}

export default function MethodBVisualAgentSetup({ authHeaders, shopId, socket, onMethodChanged }) {
  const [statusData, setStatusData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [pairing, setPairing] = useState(null);
  const [selectedPrinter, setSelectedPrinter] = useState('');
  const [readerPreference, setReaderPreference] = useState('auto');
  const [saving, setSaving] = useState(false);
  const [activating, setActivating] = useState(false);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const fetchStatus = useCallback(async () => {
    try {
      const data = await safeJsonFetch('/api/admin/visual-agent/status', { headers: authHeaders });
      if (data.success) {
        setStatusData(data.data);
        setSelectedPrinter(data.data.default_printer || data.data.detected_printers?.[0]?.name || '');
        setReaderPreference(data.data.reader_preference || 'auto');
      }
    } catch (err) {
      setError(err.message || 'Could not load Method B status.');
    } finally {
      setLoading(false);
    }
  }, [authHeaders]);

  useEffect(() => {
    fetchStatus();
  }, [fetchStatus]);

  useEffect(() => {
    if (!socket) return;
    const onVisualStatus = (next) => {
      setStatusData((prev) => (prev ? { ...prev, ...next } : prev));
    };
    const onTestUpdate = (testUpdate) => {
      setStatusData((prev) => (prev ? { ...prev, last_test_print: testUpdate } : prev));
      setTesting(false);
      if (testUpdate.status === 'ready') {
        setSuccessMsg(`Method B test print completed on "${testUpdate.printer_name}".`);
      } else if (testUpdate.status === 'failed') {
        setError(testUpdate.error_message || 'Method B test print failed.');
      }
    };
    socket.on('VISUAL_AGENT_STATUS_CHANGED', onVisualStatus);
    socket.on('VISUAL_AGENT_TEST_PRINT_UPDATE', onTestUpdate);
    return () => {
      socket.off('VISUAL_AGENT_STATUS_CHANGED', onVisualStatus);
      socket.off('VISUAL_AGENT_TEST_PRINT_UPDATE', onTestUpdate);
    };
  }, [socket]);

  const handleActivateMethod = async (method) => {
    setActivating(true);
    setError('');
    setSuccessMsg('');
    try {
      const res = await safeJsonFetch('/api/admin/agent/method', {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ method })
      });
      if (!res.success) throw new Error(res.message || 'Could not switch print method.');
      setStatusData((prev) => (prev ? {
        ...prev,
        print_agent_method: res.data.print_agent_method,
        print_execution_mode: res.data.print_execution_mode,
        is_active_method: res.data.print_agent_method === 'method_b'
      } : prev));
      setSuccessMsg(
        res.data.print_agent_method === 'method_b'
          ? 'Method B (Automated Desktop UI Agent) is now ACTIVE for new print jobs.'
          : 'Method A (Normal Print Agent) is now ACTIVE for new print jobs.'
      );
      onMethodChanged?.(res.data);
    } catch (err) {
      setError(err.message);
    } finally {
      setActivating(false);
    }
  };

  const handleGenerateCode = async () => {
    setError('');
    setSuccessMsg('');
    try {
      const res = await safeJsonFetch('/api/admin/visual-agent/pairing-code', {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ shop_id: shopId })
      });
      if (!res.success) throw new Error(res.message || 'Failed to generate Method B pairing code.');
      setPairing(res.data);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleSaveConfig = async () => {
    setSaving(true);
    setError('');
    setSuccessMsg('');
    try {
      const res = await safeJsonFetch('/api/admin/visual-agent/select-printer', {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          default_printer: selectedPrinter,
          selected_printers: selectedPrinter ? [selectedPrinter] : [],
          reader_preference: readerPreference
        })
      });
      if (!res.success) throw new Error(res.message || 'Failed to save Method B settings.');
      setSuccessMsg('Method B printer & reader settings saved.');
      fetchStatus();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleTestPrint = async () => {
    setTesting(true);
    setError('');
    setSuccessMsg('');
    try {
      const res = await safeJsonFetch('/api/admin/visual-agent/test-print', {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ printer_name: selectedPrinter })
      });
      if (!res.success) throw new Error(res.message || 'Failed to dispatch Method B test print.');
      setSuccessMsg(`Test print dispatched to Method B agent for "${selectedPrinter}". Watch the desktop reader open & press Ctrl+P.`);
    } catch (err) {
      setError(err.message);
      setTesting(false);
    }
  };

  const handleRevoke = async () => {
    if (!window.confirm('Disconnect Method B Automated Desktop UI Agent?')) return;
    setError('');
    try {
      const res = await safeJsonFetch('/api/admin/visual-agent/revoke', {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ shop_id: shopId })
      });
      if (!res.success) throw new Error(res.message || 'Could not disconnect Method B agent.');
      setPairing(null);
      setSuccessMsg('Method B agent disconnected.');
      fetchStatus();
    } catch (err) {
      setError(err.message);
    }
  };

  if (loading) {
    return (
      <div className="p-8 rounded-3xl bg-white border border-slate-200 text-center text-sm font-semibold text-slate-500">
        Loading Method B Automated Desktop UI Agent setup...
      </div>
    );
  }

  const isMethodBActive = statusData?.print_agent_method === 'method_b';
  const isConnected = Boolean(statusData?.connected);
  const serverUrl = statusData?.agent_server_url || window.location.origin;

  return (
    <div className="space-y-5">
      {error && (
        <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-800 flex items-center justify-between gap-2">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')} className="font-bold hover:underline">Dismiss</button>
        </div>
      )}
      {successMsg && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800 flex items-center justify-between gap-2">
          <span>{successMsg}</span>
          <button type="button" onClick={() => setSuccessMsg('')} className="font-bold hover:underline">Dismiss</button>
        </div>
      )}

      {/* Active Print System Selector */}
      <section className="p-5 rounded-3xl bg-indigo-50/70 border border-indigo-200 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-black text-slate-900">Active Print System for This Shop</h2>
            <p className="text-xs text-slate-600">
              Only the active method receives new customer print jobs. Method A and Method B have completely separate pairing and execution.
            </p>
          </div>
          <span className={`px-3 py-1 rounded-full text-xs font-extrabold ${isMethodBActive ? 'bg-indigo-600 text-white' : 'bg-slate-200 text-slate-700'}`}>
            {isMethodBActive ? 'Method B Active' : 'Method A Active'}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            disabled={activating}
            onClick={() => handleActivateMethod('method_a')}
            className={`p-4 rounded-2xl border-2 text-left transition ${!isMethodBActive ? 'border-blue-600 bg-white ring-2 ring-blue-100' : 'border-slate-200 bg-white hover:border-blue-300'}`}
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-extrabold text-slate-900">Method A · Normal Print Agent</span>
              <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${!isMethodBActive ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>
                {!isMethodBActive ? 'Active' : 'Activate'}
              </span>
            </div>
            <p className="text-xs text-slate-600 mt-1">Silent background printing via Windows driver bridge &amp; SumatraPDF.</p>
          </button>

          <button
            type="button"
            disabled={activating}
            onClick={() => handleActivateMethod('method_b')}
            className={`p-4 rounded-2xl border-2 text-left transition ${isMethodBActive ? 'border-indigo-600 bg-white ring-2 ring-indigo-100' : 'border-slate-200 bg-white hover:border-indigo-300'}`}
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-extrabold text-slate-900">Method B · Automated Desktop UI Agent</span>
              <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${isMethodBActive ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>
                {isMethodBActive ? 'Active' : 'Activate'}
              </span>
            </div>
            <p className="text-xs text-slate-600 mt-1">Opens file reader, presses Ctrl+P, selects print settings on screen, and clicks Print.</p>
          </button>
        </div>
      </section>

      {/* Method B Status & Pairing */}
      <section className="p-6 rounded-3xl bg-white border border-slate-200 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="px-2.5 py-0.5 rounded-full bg-indigo-100 text-indigo-800 text-[10.5px] font-extrabold uppercase">
                Method B · Separate Desktop UI Agent
              </span>
            </div>
            <h3 className="text-lg font-black text-slate-900">Windows Desktop UI Automation Setup</h3>
            <p className="text-xs text-slate-500">Keep the Windows PC signed in and unlocked while Method B is active.</p>
          </div>

          <div className="flex items-center gap-2.5 bg-slate-50 px-3.5 py-2 rounded-2xl border border-slate-200">
            <div className={`w-3 h-3 rounded-full ${isConnected ? 'bg-emerald-500 ring-4 ring-emerald-100' : 'bg-rose-500 ring-4 ring-rose-100'}`} />
            <div>
              <div className="text-xs font-black text-slate-800">{isConnected ? 'Method B Online' : 'Method B Offline'}</div>
              <div className="text-[10px] text-slate-500 font-mono">
                {isConnected ? `${statusData?.device_name || 'Windows Desktop'} · v${statusData?.version || '1.0.0'}` : (statusData?.installed ? 'Paired · Start agent on PC' : 'Not paired')}
              </div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
            <span className="block text-slate-500 text-[11px]">Windows Desktop</span>
            <strong className={statusData?.desktop_unlocked ? 'text-emerald-700' : 'text-amber-700'}>
              {statusData?.desktop_unlocked === true ? 'Unlocked (Ready)' : (statusData?.desktop_unlocked === false ? 'Locked (Unlock PC)' : 'Unknown')}
            </strong>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
            <span className="block text-slate-500 text-[11px]">Detected Readers</span>
            <strong className="text-slate-800">
              {statusData?.available_readers?.length ? statusData.available_readers.join(', ') : 'Connect agent to detect'}
            </strong>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
            <span className="block text-slate-500 text-[11px]">Last Test Print</span>
            <strong className="text-slate-800">
              {statusData?.last_test_print ? `${statusData.last_test_print.status} (${statusData.last_test_print.printer_name})` : 'None yet'}
            </strong>
          </div>
        </div>

        {/* Step 1: Generate Method B Pairing Code & Run Command */}
        <div className="rounded-2xl border border-slate-200 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-indigo-600" />
              <span className="text-sm font-extrabold text-slate-900">1. Pair Method B Desktop Agent</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleGenerateCode}
                className="px-3.5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700"
              >
                Generate Method B Code
              </button>
              {statusData?.installed && (
                <button
                  type="button"
                  onClick={handleRevoke}
                  className="px-3 py-2 rounded-xl border border-rose-200 text-rose-700 text-xs font-bold hover:bg-rose-50 inline-flex items-center gap-1"
                >
                  <Unplug className="w-3.5 h-3.5" /> Disconnect
                </button>
              )}
            </div>
          </div>

          {pairing && (
            <div className="rounded-xl bg-indigo-50 border border-indigo-200 p-3.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-indigo-900">Method B Pairing Code (expires in 10 min):</span>
                <span className="text-xl font-black tracking-widest text-indigo-700 font-mono">{pairing.code}</span>
              </div>
              <div className="rounded-lg bg-slate-900 text-slate-100 p-2.5 font-mono text-[11px] flex items-center justify-between gap-2">
                <code className="overflow-x-auto">
                  python -m visual_agent --server {pairing.agent_server_url || serverUrl} --pair {pairing.code}
                </code>
                <button
                  type="button"
                  onClick={() => navigator.clipboard?.writeText(`python -m visual_agent --server ${pairing.agent_server_url || serverUrl} --pair ${pairing.code}`)}
                  className="shrink-0 px-2 py-1 rounded bg-slate-700 hover:bg-slate-600 text-[10px] font-bold inline-flex items-center gap-1"
                >
                  <Copy className="w-3 h-3" /> Copy
                </button>
              </div>
            </div>
          )}

          <p className="text-[11px] text-slate-500">
            Easy setup: double-click <code className="bg-slate-100 px-1 rounded">Start-MethodB-Agent.bat</code> (or run <code className="bg-slate-100 px-1 rounded">python -m visual_agent</code> inside <code className="bg-slate-100 px-1 rounded">visual-agent/</code>) and paste the Server URL and 6-digit code in the setup window.
          </p>
        </div>

        {/* Step 2: Select Printer & Reader */}
        <div className="rounded-2xl border border-slate-200 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Printer className="w-4 h-4 text-indigo-600" />
              <span className="text-sm font-extrabold text-slate-900">2. Target Printer &amp; File Reader</span>
            </div>
            <button
              type="button"
              onClick={fetchStatus}
              className="text-xs font-bold text-slate-600 hover:text-slate-900 inline-flex items-center gap-1"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Refresh
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Target Windows Printer</label>
              <select
                value={selectedPrinter}
                onChange={(e) => setSelectedPrinter(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold bg-white"
              >
                <option value="">Select printer...</option>
                {(statusData?.detected_printers || []).map((p) => (
                  <option key={p.name} value={p.name}>
                    {p.name} {p.is_online ? '(Online)' : '(Offline)'}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Desktop File Reader</label>
              <select
                value={readerPreference}
                onChange={(e) => setReaderPreference(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold bg-white"
              >
                <option value="auto">Auto (Microsoft Edge / SumatraPDF)</option>
                <option value="edge">Microsoft Edge (Ctrl+P UI)</option>
                <option value="sumatra">SumatraPDF (Ctrl+P UI)</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveConfig}
              className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save Method B Settings'}
            </button>
            <button
              type="button"
              disabled={testing || !isConnected || !selectedPrinter}
              onClick={handleTestPrint}
              className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 disabled:opacity-50 inline-flex items-center gap-1.5"
            >
              <Play className="w-3.5 h-3.5" />
              {testing ? 'Running UI Test Print...' : 'Send Method B Test Print'}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
