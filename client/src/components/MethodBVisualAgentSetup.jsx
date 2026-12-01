import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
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
  const [selectedPrinters, setSelectedPrinters] = useState([]);
  const [defaultPrinter, setDefaultPrinter] = useState('');
  const [deviceConfigs, setDeviceConfigs] = useState({});
  const [readerPreference, setReaderPreference] = useState('auto');
  const [saving, setSaving] = useState(false);
  const [activating, setActivating] = useState(false);
  const [testingPrinter, setTestingPrinter] = useState('');
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const syncDeviceState = useCallback((data) => {
    if (!data) return;
    const detected = Array.isArray(data.detected_printers) ? data.detected_printers : [];
    const nextSelected = Array.isArray(data.selected_printers) && data.selected_printers.length > 0
      ? data.selected_printers
      : (data.default_printer ? [data.default_printer] : []);
    const nextDefault = data.default_printer || nextSelected[0] || detected[0]?.name || '';
    const nextConfigs = { ...(data.device_configs || {}) };
    for (const p of detected) {
      if (!nextConfigs[p.name]) {
        nextConfigs[p.name] = { device_type: p.device_type === 'xerox' ? 'xerox' : 'printer' };
      }
    }
    setSelectedPrinters(nextSelected);
    setDefaultPrinter(nextDefault);
    setDeviceConfigs(nextConfigs);
    setReaderPreference(data.reader_preference || 'auto');
  }, []);

  const fetchStatus = useCallback(async () => {
    try {
      const data = await safeJsonFetch('/api/admin/visual-agent/status', { headers: authHeaders });
      if (data.success) {
        setStatusData(data.data);
        syncDeviceState(data.data);
      }
    } catch (err) {
      setError(err.message || 'Could not load Method B status.');
    } finally {
      setLoading(false);
    }
  }, [authHeaders, syncDeviceState]);

  useEffect(() => {
    fetchStatus();
  }, [fetchStatus]);

  useEffect(() => {
    if (!socket) return;
    const onVisualStatus = (next) => {
      setStatusData((prev) => {
        const merged = prev ? { ...prev, ...next } : next;
        syncDeviceState(merged);
        return merged;
      });
    };
    const onTestUpdate = (testUpdate) => {
      setStatusData((prev) => (prev ? { ...prev, last_test_print: testUpdate } : prev));
      setTestingPrinter('');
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
  }, [socket, syncDeviceState]);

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

  const saveDeviceSelection = async ({
    nextSelected = selectedPrinters,
    nextDefault = defaultPrinter,
    nextConfigs = deviceConfigs,
    nextReader = readerPreference,
    msg = 'Method B device & reader settings saved.'
  } = {}) => {
    setSaving(true);
    setError('');
    setSuccessMsg('');
    try {
      const res = await safeJsonFetch('/api/admin/visual-agent/select-printer', {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          default_printer: nextDefault || nextSelected[0] || '',
          selected_printers: nextSelected,
          device_configs: nextConfigs,
          reader_preference: nextReader
        })
      });
      if (!res.success) throw new Error(res.message || 'Failed to save Method B settings.');
      setSuccessMsg(msg);
      fetchStatus();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const toggleDeviceActive = (printerName) => {
    const isSelected = selectedPrinters.includes(printerName);
    const nextSelected = isSelected
      ? selectedPrinters.filter((p) => p !== printerName)
      : [...selectedPrinters, printerName];
    const nextDefault = isSelected
      ? (defaultPrinter === printerName ? (nextSelected[0] || '') : defaultPrinter)
      : (defaultPrinter || printerName);
    setSelectedPrinters(nextSelected);
    setDefaultPrinter(nextDefault);
    saveDeviceSelection({
      nextSelected,
      nextDefault,
      msg: isSelected
        ? `Deactivated "${printerName}" in Method B.`
        : `Activated "${printerName}" for Method B jobs.`
    });
  };

  const handleRoleChange = (printerName, role) => {
    const nextConfigs = {
      ...deviceConfigs,
      [printerName]: { ...(deviceConfigs[printerName] || {}), device_type: role }
    };
    setDeviceConfigs(nextConfigs);
    saveDeviceSelection({
      nextConfigs,
      msg: `Set "${printerName}" role to ${role === 'xerox' ? 'High-Speed Xerox (B&W)' : 'General Printer (Color / Standard)'}.`
    });
  };

  const handleSetDefault = (printerName) => {
    const nextSelected = selectedPrinters.includes(printerName)
      ? selectedPrinters
      : [printerName, ...selectedPrinters];
    setSelectedPrinters(nextSelected);
    setDefaultPrinter(printerName);
    saveDeviceSelection({
      nextSelected,
      nextDefault: printerName,
      msg: `Default Method B device set to "${printerName}".`
    });
  };

  const handleTestPrint = async (printerName) => {
    const target = printerName || defaultPrinter || selectedPrinters[0];
    if (!target) {
      setError('Select at least one printer or Xerox device first.');
      return;
    }
    setTestingPrinter(target);
    setError('');
    setSuccessMsg('');
    try {
      const res = await safeJsonFetch('/api/admin/visual-agent/test-print', {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ printer_name: target })
      });
      if (!res.success) throw new Error(res.message || 'Failed to dispatch Method B test print.');
      setSuccessMsg(`Test print dispatched to Method B agent for "${target}".`);
    } catch (err) {
      setError(err.message);
      setTestingPrinter('');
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
  const detectedPrinters = Array.isArray(statusData?.detected_printers) ? statusData.detected_printers : [];
  const activePrinterCount = selectedPrinters.filter((name) => (deviceConfigs[name]?.device_type || 'printer') !== 'xerox').length;
  const activeXeroxCount = selectedPrinters.filter((name) => deviceConfigs[name]?.device_type === 'xerox').length;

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

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
            <span className="block text-slate-500 text-[11px]">Windows Desktop</span>
            <strong className={statusData?.desktop_unlocked ? 'text-emerald-700' : 'text-amber-700'}>
              {statusData?.desktop_unlocked === true ? 'Unlocked (Ready)' : (statusData?.desktop_unlocked === false ? 'Locked (Unlock PC)' : 'Unknown')}
            </strong>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
            <span className="block text-slate-500 text-[11px]">Detected Readers</span>
            <strong className="text-slate-800">
              {statusData?.available_readers?.length ? statusData.available_readers.join(', ') : 'Connect agent'}
            </strong>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
            <span className="block text-slate-500 text-[11px]">Active Devices</span>
            <strong className="text-slate-800">
              {activePrinterCount} Printer · {activeXeroxCount} Xerox
            </strong>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
            <span className="block text-slate-500 text-[11px]">Last Test Print</span>
            <strong className="text-slate-800">
              {statusData?.last_test_print ? `${statusData.last_test_print.status}` : 'None yet'}
            </strong>
          </div>
        </div>

        {/* Step 1: Download & Open Method B Agent */}
        <div className="rounded-2xl border border-slate-200 p-4 space-y-3 bg-slate-50/60">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-sm font-extrabold text-slate-900">1. Download &amp; Open Method B Agent on Your Windows PC</div>
              <p className="text-xs text-slate-600 mt-0.5">
                Download and double-click <strong className="text-slate-800">PrintNest-MethodB-Agent.exe</strong>. No Python or terminal setup required.
              </p>
            </div>
            <a
              href="/api/agent/visual/download"
              download="PrintNest-MethodB-Agent.exe"
              className="px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 inline-flex items-center gap-2 shrink-0"
            >
              <Download className="w-4 h-4" /> Download Method B Agent (.exe)
            </a>
          </div>
        </div>

        {/* Step 2: Connect with Pairing Code Only */}
        <div className="rounded-2xl border border-slate-200 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-indigo-600" />
              <span className="text-sm font-extrabold text-slate-900">2. Connect Method B Agent</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleGenerateCode}
                className="px-3.5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700"
              >
                Generate Pairing Code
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
            <div className="rounded-xl bg-indigo-50 border border-indigo-200 p-3.5 flex items-center justify-between gap-3">
              <div>
                <span className="block text-xs font-bold text-indigo-900">Pairing Code (paste into Method B window)</span>
                <span className="text-2xl font-black tracking-widest text-indigo-700 font-mono">{pairing.code}</span>
              </div>
              <button
                type="button"
                onClick={() => navigator.clipboard?.writeText(pairing.code)}
                className="px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Copy className="w-3.5 h-3.5" /> Copy Code
              </button>
            </div>
          )}
        </div>

        {/* Step 3: Detect & Select Printer + Xerox Devices */}
        <div className="rounded-2xl border border-slate-200 p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <Printer className="w-4 h-4 text-indigo-600" />
                <span className="text-sm font-extrabold text-slate-900">3. Select Printer &amp; Xerox Devices</span>
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Activate both a General Printer (for Color/Standard jobs) and a High-Speed Xerox (for B&amp;W Xerox jobs).
              </p>
            </div>
            <div className="flex items-center gap-2">
              <select
                value={readerPreference}
                onChange={(e) => {
                  const val = e.target.value;
                  setReaderPreference(val);
                  saveDeviceSelection({ nextReader: val, msg: `Reader preference updated to ${val}.` });
                }}
                className="rounded-xl border border-slate-300 px-2.5 py-1.5 text-xs font-semibold bg-white"
              >
                <option value="auto">Reader: Auto (Edge / Sumatra)</option>
                <option value="edge">Reader: Microsoft Edge</option>
                <option value="sumatra">Reader: SumatraPDF</option>
              </select>
              <button
                type="button"
                onClick={fetchStatus}
                className="px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:text-slate-900 inline-flex items-center gap-1"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Refresh
              </button>
            </div>
          </div>

          {detectedPrinters.length === 0 ? (
            <div className="rounded-xl bg-slate-50 border border-dashed border-slate-300 p-4 text-center text-xs text-slate-500">
              Connect the Method B agent on your Windows PC to automatically detect connected Printers and Xerox machines.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {detectedPrinters.map((printer) => {
                const isSelected = selectedPrinters.includes(printer.name);
                const isDefault = defaultPrinter === printer.name;
                const role = deviceConfigs[printer.name]?.device_type || (printer.device_type === 'xerox' ? 'xerox' : 'printer');
                const isVirtual = printer.classification === 'virtual';

                return (
                  <div
                    key={printer.name}
                    className={`rounded-2xl border-2 p-3.5 transition space-y-2.5 ${
                      isSelected ? 'border-indigo-600 bg-indigo-50/30' : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-extrabold text-slate-900 truncate" title={printer.name}>
                          {printer.name}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 mt-1">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${printer.is_online ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                            {printer.is_online ? 'Online' : 'Offline'}
                          </span>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600">
                            {isVirtual ? 'Virtual' : 'Physical'}
                          </span>
                          {isDefault && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-800">
                              Default
                            </span>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => toggleDeviceActive(printer.name)}
                        className={`shrink-0 px-2.5 py-1 rounded-xl text-[11px] font-extrabold inline-flex items-center gap-1 ${
                          isSelected
                            ? 'bg-indigo-600 text-white'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        {isSelected && <Check className="w-3 h-3" />}
                        {isSelected ? 'Active' : 'Select'}
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100">
                      <select
                        value={role}
                        disabled={saving}
                        onChange={(e) => handleRoleChange(printer.name, e.target.value)}
                        className="rounded-lg border border-slate-300 px-2 py-1 text-[11px] font-semibold bg-white"
                      >
                        <option value="printer">General Printer (Color / Standard)</option>
                        <option value="xerox">High-Speed Xerox (B&amp;W)</option>
                      </select>

                      <div className="flex items-center gap-1.5">
                        {!isDefault && isSelected && (
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => handleSetDefault(printer.name)}
                            className="px-2 py-1 rounded-lg border border-slate-200 text-[11px] font-bold text-slate-600 hover:bg-slate-50"
                          >
                            Set Default
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={!isConnected || testingPrinter === printer.name}
                          onClick={() => handleTestPrint(printer.name)}
                          className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold hover:bg-emerald-700 disabled:opacity-50 inline-flex items-center gap-1"
                        >
                          <Play className="w-3 h-3" />
                          {testingPrinter === printer.name ? 'Printing...' : 'Test'}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
