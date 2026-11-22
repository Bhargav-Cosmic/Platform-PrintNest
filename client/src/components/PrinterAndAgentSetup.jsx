import React, { useState, useEffect, useRef } from 'react';
import {
  Download, Cpu, Printer, CheckCircle2, Clock, RefreshCw,
  Copy, Check, AlertCircle, ShieldCheck, Play, ArrowRight,
  ExternalLink, Trash2, Wifi, WifiOff, FileText, CheckCircle,
  HelpCircle, ChevronDown, ChevronUp, Sparkles, Layers,
  Info, Eye, X, AlertTriangle, Radio, HardDrive, CheckSquare, Square,
  Sliders, Tag
} from 'lucide-react';

export default function PrinterAndAgentSetup({
  shopId,
  authHeaders = {},
  socket = null,
  onStatusChange = null
}) {
  const [agentData, setAgentData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Step 2: Pairing Code State
  const [pairingCode, setPairingCode] = useState(null);
  const [pairingTimeRemaining, setPairingTimeRemaining] = useState('');
  const [generatingCode, setGeneratingCode] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  // Step 3: Printer Selection & Refresh
  const [selectedPrinter, setSelectedPrinter] = useState('');
  const [selectedPrinters, setSelectedPrinters] = useState([]);
  const [deviceTypes, setDeviceTypes] = useState({});
  const [savingPrinter, setSavingPrinter] = useState(false);
  const [refreshingPrinters, setRefreshingPrinters] = useState(false);

  // Step 4 & Per-Printer Actions: Test Prints & Capabilities
  const [sendingTestPrint, setSendingTestPrint] = useState(false);
  const [testingPrinterName, setTestingPrinterName] = useState(null);
  const [testPrintResult, setTestPrintResult] = useState(null);
  const [printerTestResults, setPrinterTestResults] = useState({});
  const [activeCapabilitiesModal, setActiveCapabilitiesModal] = useState(null);
  const [refreshingSpecificPrinter, setRefreshingSpecificPrinter] = useState(null);

  // Diagnostics & Actions
  const [revokingAgent, setRevokingAgent] = useState(false);
  const [showTroubleshooting, setShowTroubleshooting] = useState(false);
  const [heartbeatAgo, setHeartbeatAgo] = useState('Checking...');

  // Local Windows Agent auto-detection state
  const [localAgentOnline, setLocalAgentOnline] = useState(false);
  const [localAgentInfo, setLocalAgentInfo] = useState(null);
  const [connectingLocalAgent, setConnectingLocalAgent] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  // Poll local agent at http://127.0.0.1:4820
  const checkLocalAgent = async () => {
    try {
      const controller = new AbortController();
      const id = setTimeout(() => controller.abort(), 2000);
      const res = await fetch('http://127.0.0.1:4820/api/status', { signal: controller.signal });
      clearTimeout(id);
      const json = await res.json();
      if (json && json.success) {
        setLocalAgentOnline(true);
        setLocalAgentInfo(json.data);
        return;
      }
    } catch (_) {}
    setLocalAgentOnline(false);
  };

  useEffect(() => {
    checkLocalAgent();
    const localInterval = setInterval(checkLocalAgent, 6000);
    return () => clearInterval(localInterval);
  }, []);

  const handleCopyUrl = () => {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    if (origin) navigator.clipboard.writeText(origin);
    setCopiedUrl(true);
    setTimeout(() => setCopiedUrl(false), 2500);
  };

  // 1-Click Pair Local Agent
  const handleAutoPairLocalAgent = async () => {
    if (!pairingCode?.code) return;
    setConnectingLocalAgent(true);
    setError('');
    try {
      const serverUrl = window.location.origin;
      const res = await fetch('http://127.0.0.1:4820/api/pair', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: pairingCode.code, serverUrl })
      });
      const json = await res.json();
      if (json && json.success) {
        setSuccessMsg(json.message || 'Connected local agent successfully!');
        fetchStatus();
        checkLocalAgent();
      } else {
        throw new Error(json.message || 'Local agent pairing failed.');
      }
    } catch (err) {
      setError(`Could not automatically pair local agent: ${err.message}. Open http://127.0.0.1:4820 to enter code manually.`);
    } finally {
      setConnectingLocalAgent(false);
    }
  };

  // Safe fetch helper that guarantees informative error handling if non-JSON (like HTML) is returned
  const safeJsonFetch = async (url, options = {}) => {
    const res = await fetch(url, options);
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      const text = await res.text();
      throw new Error(res.ok ? 'Invalid response format from server.' : `Server returned error (${res.status}): ${text.slice(0, 100)}`);
    }
    return await res.json();
  };

  // Fetch agent status from backend
  const fetchStatus = async () => {
    try {
      const url = shopId ? `/api/admin/agent/status?shop_id=${encodeURIComponent(shopId)}` : '/api/admin/agent/status';
      const json = await safeJsonFetch(url, { headers: authHeaders });
      if (json.success && json.data) {
        setAgentData(json.data);
        setSelectedPrinters(json.data.selected_printers || (json.data.default_printer ? [json.data.default_printer] : []));
        setDeviceTypes(Object.fromEntries((json.data.detected_printers || []).map(printer => [printer.name, printer.device_type || 'printer'])));
        if (json.data.default_printer) {
          setSelectedPrinter(json.data.default_printer);
        }
        if (json.data.last_test_print) {
          setTestPrintResult(json.data.last_test_print);
        }
        if (json.data.printer_test_results) {
          setPrinterTestResults(prev => ({ ...prev, ...json.data.printer_test_results }));
        }
        if (onStatusChange) onStatusChange(json.data);
        setError('');
      } else if (!json.success && json.message) {
        setError(json.message);
      }
    } catch (err) {
      setError(err.message || 'Could not fetch agent status.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchStatus();
    const interval = setInterval(fetchStatus, 8000);
    return () => clearInterval(interval);
  }, [shopId]);

  // Real-time socket events
  useEffect(() => {
    if (!socket) return;

    const handleStatusChanged = (status) => {
      if (status.selected_printers) setSelectedPrinters(status.selected_printers);
      if (status.detected_printers) setDeviceTypes(Object.fromEntries(status.detected_printers.map(printer => [printer.name, printer.device_type || 'printer'])));
      if (status.printer_test_results) setPrinterTestResults(prev => ({ ...prev, ...status.printer_test_results }));
      setAgentData((prev) => ({
        ...prev,
        ...status,
        connected: status.connected !== undefined ? status.connected : prev?.connected,
        detected_printers: status.detected_printers || prev?.detected_printers || []
      }));
      if (status.default_printer) setSelectedPrinter(status.default_printer);
      if (onStatusChange) onStatusChange(status);
    };

    const handleTestPrintUpdate = (update) => {
      if (update.printer_name) {
        setPrinterTestResults(prev => ({ ...prev, [update.printer_name]: update }));
      }
      setTestPrintResult(update);
      setSendingTestPrint(false);
      setTestingPrinterName(null);
      if (update.status === 'ready') {
        setSuccessMsg(`Test print verified successfully on "${update.printer_name || 'Printer'}".`);
      } else if (update.status === 'failed') {
        setError(`Test print failed on "${update.printer_name || 'Printer'}": ${update.error_message || 'Spooler error'}`);
      }
    };

    socket.on('AGENT_STATUS_CHANGED', handleStatusChanged);
    socket.on('AGENT_TEST_PRINT_UPDATE', handleTestPrintUpdate);

    return () => {
      socket.off('AGENT_STATUS_CHANGED', handleStatusChanged);
      socket.off('AGENT_TEST_PRINT_UPDATE', handleTestPrintUpdate);
    };
  }, [socket]);

  // Heartbeat relative time counter
  useEffect(() => {
    const updateTime = () => {
      if (!agentData?.last_seen) {
        setHeartbeatAgo(agentData?.connected ? 'Live' : 'Never connected');
        return;
      }
      const secs = Math.max(0, Math.floor((Date.now() - new Date(agentData.last_seen).getTime()) / 1000));
      if (secs < 5) setHeartbeatAgo('Just now');
      else if (secs < 60) setHeartbeatAgo(`${secs}s ago`);
      else if (secs < 3600) setHeartbeatAgo(`${Math.floor(secs / 60)}m ago`);
      else setHeartbeatAgo(`${Math.floor(secs / 3600)}h ago`);
    };

    updateTime();
    const timer = setInterval(updateTime, 2000);
    return () => clearInterval(timer);
  }, [agentData?.last_seen, agentData?.connected]);

  // Pairing Code Countdown Timer
  useEffect(() => {
    if (!pairingCode?.expires_at) return;
    const interval = setInterval(() => {
      const remainingMs = new Date(pairingCode.expires_at).getTime() - Date.now();
      if (remainingMs <= 0) {
        setPairingTimeRemaining('Expired');
        setPairingCode(null);
        clearInterval(interval);
      } else {
        const mins = Math.floor(remainingMs / 60000);
        const secs = Math.floor((remainingMs % 60000) / 1000);
        setPairingTimeRemaining(`${mins}:${secs < 10 ? '0' : ''}${secs}`);
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [pairingCode]);

  // Step calculations & Connectivity state
  const isAgentInstalled = Boolean(agentData?.installed || agentData?.connected);
  const isAgentConnected = Boolean(agentData?.connected);
  const isAgentOnline = isAgentConnected;
  const isAgentConnecting = !isAgentOnline && (
    Boolean(pairingCode) || 
    generatingCode || 
    (Boolean(agentData?.installed) && Boolean(agentData?.last_seen) && (Date.now() - new Date(agentData.last_seen).getTime()) < 90000)
  );
  const isAgentOffline = !isAgentOnline && !isAgentConnecting;
  const detectedPrinters = agentData?.detected_printers || [];
  const hasPrinters = detectedPrinters.length > 0;
  const isPrinterSelected = Boolean(selectedPrinter);
  const isTestPrintComplete = testPrintResult?.status === 'ready' || Object.values(printerTestResults).some(r => r.status === 'ready');

  // Compute 4-step wizard progress
  const step1Complete = isAgentInstalled || isAgentConnected;
  const step2Complete = isAgentConnected;
  const step3Complete = isAgentConnected && hasPrinters && isPrinterSelected;
  const step4Complete = step3Complete && isTestPrintComplete;

  const completedStepsCount = [step1Complete, step2Complete, step3Complete, step4Complete].filter(Boolean).length;
  const progressPercent = Math.round((completedStepsCount / 4) * 100);

  // Generate 6-digit pairing code
  const handleGenerateCode = async () => {
    setGeneratingCode(true);
    setError('');
    setSuccessMsg('');
    try {
      const data = await safeJsonFetch('/api/admin/agent/pairing-code', {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ shop_id: shopId })
      });
      if (data.success && data.data) {
        setPairingCode(data.data);
      } else {
        throw new Error(data.message || 'Could not generate pairing code.');
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setGeneratingCode(false);
    }
  };

  const handleCopyCode = () => {
    if (!pairingCode?.code) return;
    navigator.clipboard.writeText(pairingCode.code);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2500);
  };

  // Select active default printer
  const handleSelectPrinters = async (printerNames, nextDeviceTypes = deviceTypes) => {
    if (!printerNames.length) return;
    setSelectedPrinters(printerNames);
    setSelectedPrinter(printerNames[0]);
    setSavingPrinter(true);
    setError('');
    try {
      const data = await safeJsonFetch('/api/admin/agent/select-printer', {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ printer_names: printerNames, device_types: nextDeviceTypes, shop_id: shopId })
      });
      if (data.success) {
        setSuccessMsg(`${printerNames.length} printer${printerNames.length === 1 ? '' : 's'} enabled for automatic printing.`);
        fetchStatus();
      } else {
        throw new Error(data.message || 'Failed to update printer.');
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingPrinter(false);
    }
  };

  const togglePrinterSelection = (printerName) => {
    if (selectedPrinters.includes(printerName)) {
      handleSelectPrinters(selectedPrinters.filter(name => name !== printerName));
      return;
    }
    const limit = agentData?.printer_limit || 1;
    if (selectedPrinters.length >= limit) {
      setError(`Your ${agentData?.subscription_plan || 'current'} plan allows up to ${limit} selected device${limit === 1 ? '' : 's'}.`);
      return;
    }
    handleSelectPrinters([...selectedPrinters, printerName]);
  };

  const handleDeviceTypeChange = (printerName, deviceType) => {
    const nextTypes = { ...deviceTypes, [printerName]: deviceType };
    setDeviceTypes(nextTypes);
    handleSelectPrinters(selectedPrinters.length ? selectedPrinters : [printerName], nextTypes);
  };

  // Refresh printers from Windows spooler
  const handleRefreshPrinters = async () => {
    setRefreshingPrinters(true);
    setError('');
    try {
      const data = await safeJsonFetch('/api/admin/agent/refresh-printers', {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ shop_id: shopId })
      });
      if (!data.success) throw new Error(data.message || 'Refresh failed.');
      setSuccessMsg('Signal sent to Windows Agent. Updating detected printers...');
      setTimeout(fetchStatus, 1500);
    } catch (err) {
      setError(err.message);
    } finally {
      setRefreshingPrinters(false);
    }
  };

  // Trigger test print
  const handleTestPrint = async () => {
    setSendingTestPrint(true);
    setError('');
    setSuccessMsg('');
    try {
      const data = await safeJsonFetch('/api/admin/agent/test-print', {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ printer_name: selectedPrinter, shop_id: shopId })
      });
      if (data.success) {
        setTestPrintResult(data.data);
      } else {
        throw new Error(data.message || 'Test print failed to start.');
      }
    } catch (err) {
      setError(err.message);
      setSendingTestPrint(false);
    }
  };

  // Revoke agent connection
  const handleRevokeAgent = async () => {
    if (!window.confirm('Are you sure you want to disconnect this print agent? You will need to generate a new pairing code to connect again.')) {
      return;
    }
    setRevokingAgent(true);
    setError('');
    try {
      const data = await safeJsonFetch('/api/admin/agent/revoke', {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ shop_id: shopId })
      });
      if (data.success) {
        setSuccessMsg('Agent access revoked successfully.');
        setPairingCode(null);
        setTestPrintResult(null);
        fetchStatus();
      } else {
        throw new Error(data.message || 'Failed to revoke agent.');
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setRevokingAgent(false);
    }
  };

  if (loading) {
    return (
      <div className="p-8 text-center text-slate-500 bg-white rounded-2xl border border-slate-200">
        <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-blue-600" />
        <p className="text-xs font-semibold">Loading Printer & Agent Setup...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Notifications */}
      {error && (
        <div className="p-3.5 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
            <span>{error}</span>
          </div>
          <button type="button" onClick={() => setError('')} className="text-red-500 font-bold hover:underline">Dismiss</button>
        </div>
      )}

      {successMsg && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
            <span>{successMsg}</span>
          </div>
          <button type="button" onClick={() => setSuccessMsg('')} className="text-emerald-600 font-bold hover:underline">Dismiss</button>
        </div>
      )}

      {/* Hero Header & Progress */}
      <div className="p-6 rounded-3xl bg-white border border-slate-200/90 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="px-2.5 py-0.5 rounded-full bg-blue-100 text-blue-800 text-[10.5px] font-extrabold uppercase tracking-wide">
                Hardware Setup
              </span>
              <span className="text-xs text-slate-400 font-mono">Windows 10 / 11</span>
            </div>
            <h2 className="text-xl font-black text-slate-900 tracking-tight">Printer & Agent Setup</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Connect your shop's Windows PC to your Xerox and printer hardware in 4 simple steps.
            </p>
          </div>

          {/* Live Agent Connectivity Pill */}
          <div className="flex items-center gap-2.5 bg-slate-50 px-3 py-2 rounded-2xl border border-slate-200">
            <div className={`w-3 h-3 rounded-full ${
              isAgentOnline
                ? 'bg-emerald-500 ring-4 ring-emerald-100 animate-pulse'
                : isAgentConnecting
                  ? 'bg-amber-500 ring-4 ring-amber-100 animate-pulse'
                  : 'bg-rose-400 ring-4 ring-rose-100'
            }`} />
            <div>
              <div className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                {isAgentOnline ? 'Agent Online' : isAgentConnecting ? 'Agent Connecting...' : 'Agent Offline'}
                {isAgentOnline && <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-1.5 py-0.2 rounded border border-emerald-200">Live</span>}
              </div>
              <div className="text-[10px] text-slate-500 font-mono">
                {isAgentOnline
                  ? `Ping: ${heartbeatAgo} · ${detectedPrinters.length} printer${detectedPrinters.length === 1 ? '' : 's'}`
                  : isAgentConnecting
                    ? (pairingCode ? `Pairing active (${pairingTimeRemaining})` : 'Awaiting agent handshake...')
                    : (isAgentInstalled ? 'Installed · Waiting for connection' : 'Not installed')
                }
              </div>
            </div>
          </div>
        </div>

        {/* 4-Step Progress Track */}
        <div className="pt-2">
          <div className="flex items-center justify-between text-xs font-bold mb-2">
            <span className="text-slate-700">Setup Progress: {progressPercent}%</span>
            <span className={step4Complete ? 'text-emerald-600 font-black' : 'text-slate-500 font-semibold'}>
              {step4Complete ? '🎉 100% Complete – Ready to Print' : `${completedStepsCount} of 4 steps completed`}
            </span>
          </div>
          <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
            <div
              className={`h-full transition-all duration-500 rounded-full ${step4Complete ? 'bg-emerald-500' : 'bg-blue-600'}`}
              style={{ width: `${progressPercent}%` }}
            />
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-2 pt-3 text-[11px]">
            <div className={`flex items-center gap-1.5 ${step1Complete ? 'text-emerald-700 font-bold' : 'text-slate-400'}`}>
              <CheckCircle2 className={`w-3.5 h-3.5 shrink-0 ${step1Complete ? 'text-emerald-600' : 'text-slate-300'}`} />
              <span>1. Install Agent</span>
            </div>
            <div className={`flex items-center gap-1.5 ${step2Complete ? 'text-emerald-700 font-bold' : 'text-slate-400'}`}>
              <CheckCircle2 className={`w-3.5 h-3.5 shrink-0 ${step2Complete ? 'text-emerald-600' : 'text-slate-300'}`} />
              <span>2. Pair Shop</span>
            </div>
            <div className={`flex items-center gap-1.5 ${step3Complete ? 'text-emerald-700 font-bold' : 'text-slate-400'}`}>
              <CheckCircle2 className={`w-3.5 h-3.5 shrink-0 ${step3Complete ? 'text-emerald-600' : 'text-slate-300'}`} />
              <span>3. Detect Printer</span>
            </div>
            <div className={`flex items-center gap-1.5 ${step4Complete ? 'text-emerald-700 font-bold' : 'text-slate-400'}`}>
              <CheckCircle2 className={`w-3.5 h-3.5 shrink-0 ${step4Complete ? 'text-emerald-600' : 'text-slate-300'}`} />
              <span>4. Test Print</span>
            </div>
          </div>
        </div>
      </div>

      {/* ======================================================== */}
      {/* 4-STEP SETUP WIZARD CARDS                                */}
      {/* ======================================================== */}

      {/* STEP 1: Download & Install */}
      <div className={`p-6 rounded-3xl bg-white border transition-all ${step1Complete ? 'border-emerald-200 bg-emerald-50/20' : 'border-slate-200'}`}>
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className={`w-6 h-6 rounded-full flex items-center justify-center font-bold text-xs ${step1Complete ? 'bg-emerald-600 text-white' : 'bg-blue-600 text-white'}`}>
                {step1Complete ? '✓' : '1'}
              </span>
              <h3 className="text-base font-bold text-slate-900">Step 1: Download & Install PrintNest Agent</h3>
            </div>
            <p className="text-xs text-slate-500 pl-8">
              Download our lightweight Windows application (.exe) on the computer connected to your Xerox machine.
            </p>
          </div>

          <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${step1Complete ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>
            {step1Complete ? 'Installed' : 'Action Required'}
          </span>
        </div>

        <div className="pl-8 pt-4 flex flex-wrap items-center gap-3">
          <a
            href={agentData?.download_url || "/api/agent/download"}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl font-bold text-xs text-white bg-blue-600 hover:bg-blue-700 shadow-sm transition"
            download="PrintNest-Agent-Setup.exe"
          >
            <Download className="w-4 h-4" />
            Download Windows Installer (.exe)
          </a>
          <span className="text-[11px] text-slate-500 font-mono">
            Size: ~{agentData?.installer_size || '23.80 MB'} · Windows 10 &amp; 11 64-bit
          </span>
        </div>

        <div className="pl-8 pt-3 grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-slate-600 text-[11px]">
          <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-100">
            <span className="font-bold block text-slate-800 mb-0.5">1. Run Setup</span>
            Open <code>PrintNest-Agent-Setup.exe</code> and click Install.
          </div>
          <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-100">
            <span className="font-bold block text-slate-800 mb-0.5">2. Runs in Background</span>
            Automatically docks to your Windows system tray.
          </div>
          <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-100">
            <span className="font-bold block text-slate-800 mb-0.5">3. Auto Starts</span>
            Starts automatically when your computer powers on.
          </div>
        </div>
      </div>

      {/* STEP 2: Secure Shop Pairing */}
      <div className={`p-6 rounded-3xl bg-white border transition-all ${step2Complete ? 'border-emerald-200 bg-emerald-50/20' : 'border-slate-200'}`}>
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className={`w-6 h-6 rounded-full flex items-center justify-center font-bold text-xs ${step2Complete ? 'bg-emerald-600 text-white' : 'bg-blue-600 text-white'}`}>
                {step2Complete ? '✓' : '2'}
              </span>
              <h3 className="text-base font-bold text-slate-900">Step 2: Generate Pairing Code & Connect</h3>
            </div>
            <p className="text-xs text-slate-500 pl-8">
              Generate a temporary, single-use 6-digit code to pair your installed Windows print agent.
            </p>
          </div>

          <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${step2Complete ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>
            {step2Complete ? 'Connected' : 'Pending'}
          </span>
        </div>

        <div className="pl-8 pt-4 space-y-4">
          {/* Live Local Agent Detection Banner */}
          {localAgentOnline && (
            <div className="p-4 rounded-2xl bg-gradient-to-r from-blue-50 to-indigo-50 border border-blue-200 flex flex-wrap items-center justify-between gap-3 shadow-xs">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center text-xl shadow-xs">
                  🖨️
                </div>
                <div>
                  <div className="text-xs font-black text-slate-900 flex items-center gap-2">
                    <span>Windows Print Agent Detected on this PC</span>
                    <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold border border-emerald-200">
                      Port 4820 Live
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 mt-0.5">
                    Current Agent Target: <code className="font-mono text-blue-900 bg-white px-1.5 py-0.5 rounded border border-blue-100">{localAgentInfo?.server_url || (typeof window !== 'undefined' ? window.location.origin : 'https://printnest-a56o.onrender.com')}</code>
                    {localAgentInfo?.connected ? ' · Live Connected' : ' · Ready for Cloud Pairing'}
                  </p>
                </div>
              </div>

              {pairingCode ? (
                <button
                  type="button"
                  onClick={handleAutoPairLocalAgent}
                  disabled={connectingLocalAgent}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-black text-white bg-blue-600 hover:bg-blue-700 shadow-sm transition disabled:opacity-50 cursor-pointer"
                >
                  {connectingLocalAgent ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5 fill-current" />}
                  <span>Connect Agent in 1 Click</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleGenerateCode}
                  disabled={generatingCode}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-black text-white bg-blue-600 hover:bg-blue-700 shadow-sm transition disabled:opacity-50 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Generate Code to Connect</span>
                </button>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleGenerateCode}
              disabled={generatingCode}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 transition disabled:opacity-50"
            >
              {generatingCode ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Cpu className="w-3.5 h-3.5" />}
              {pairingCode ? 'Generate New Code' : 'Generate 6-Digit Pairing Code'}
            </button>

            {pairingCode && (
              <div className="inline-flex items-center gap-3 px-4 py-2 rounded-2xl bg-blue-50 border border-blue-200">
                <span className="font-mono text-xl font-black text-blue-800 tracking-[0.25em]">
                  {pairingCode.code}
                </span>
                <button
                  type="button"
                  onClick={handleCopyCode}
                  className="p-1 text-blue-700 hover:text-blue-900 hover:bg-blue-100 rounded-md transition"
                  title="Copy Code"
                >
                  {copiedCode ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                </button>
                <span className="text-[10px] text-blue-600 font-medium">
                  Expires in: <strong>{pairingTimeRemaining || '15:00'}</strong>
                </span>
              </div>
            )}
          </div>

          {step2Complete ? (
            <div className="p-3.5 bg-emerald-50 rounded-2xl border border-emerald-200 text-xs text-emerald-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>
                  <strong>Your Windows PC is connected!</strong> Hardware device: <code>{agentData?.device_name || 'Windows Station'}</code> ({agentData?.version || 'v1.4.0'})
                </span>
              </div>
              <button
                type="button"
                onClick={handleRevokeAgent}
                disabled={revokingAgent}
                className="text-[11px] font-bold text-rose-600 hover:text-rose-800 underline cursor-pointer"
              >
                Disconnect Agent
              </button>
            </div>
          ) : (
            <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 text-xs text-slate-700 space-y-2.5">
              <div className="font-bold text-slate-900 flex flex-wrap items-center justify-between gap-2">
                <span>💡 Connect your PrintNest Windows Agent:</span>
                <div className="flex items-center gap-1.5">
                  <span className="text-[10.5px] text-slate-500 font-normal">Cloud Target:</span>
                  <code className="bg-white px-2 py-0.5 rounded border border-slate-200 font-mono text-blue-700 font-bold text-[11px]">
                    {typeof window !== 'undefined' ? window.location.origin : 'https://printnest-a56o.onrender.com'}
                  </code>
                  <button
                    type="button"
                    onClick={handleCopyUrl}
                    className="p-1 text-slate-600 hover:text-slate-900 hover:bg-slate-200 rounded transition"
                    title="Copy Cloud Server URL"
                  >
                    {copiedUrl ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-[11px]">
                <div className="p-3 bg-white rounded-xl border border-slate-200/80 space-y-1">
                  <strong className="block text-slate-900">Option A: Installed Agent Dashboard (Recommended)</strong>
                  <p className="text-slate-600">
                    Open <a href="http://127.0.0.1:4820" target="_blank" rel="noreferrer" className="text-blue-600 font-bold underline">http://127.0.0.1:4820</a>. Set Target URL to <code className="bg-slate-100 px-1 rounded">{typeof window !== 'undefined' ? window.location.origin : ''}</code>, paste your 6-digit code, and click <strong>Pair Shop</strong>.
                  </p>
                </div>
                <div className="p-3 bg-white rounded-xl border border-slate-200/80 space-y-1">
                  <strong className="block text-slate-900">Option B: Command Line (PowerShell)</strong>
                  <p className="text-slate-600">
                    In your terminal, navigate to the agent folder and run:
                    <br />
                    <code className="block bg-slate-100 p-1.5 rounded font-mono text-[10.5px] mt-1 text-slate-800">
                      node agent.js --pair {pairingCode?.code || '123456'}
                    </code>
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* STEP 3: Smart Printer Discovery & Device Management */}
      <div className={`p-6 rounded-3xl bg-white border transition-all ${step3Complete ? 'border-emerald-200 bg-emerald-50/20' : 'border-slate-200'}`}>
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className={`w-6 h-6 rounded-full flex items-center justify-center font-bold text-xs ${step3Complete ? 'bg-emerald-600 text-white' : 'bg-blue-600 text-white'}`}>
                {step3Complete ? '✓' : '3'}
              </span>
              <h3 className="text-base font-bold text-slate-900">Step 3: Smart Printer Discovery & Hardware Management</h3>
            </div>
            <p className="text-xs text-slate-500 pl-8">
              Printers are detected automatically via Windows Print Spooler and System.Printing. Selected devices ({selectedPrinters.length}/{agentData?.printer_limit || 1}) receive customer print jobs.
            </p>
          </div>

          <div className="flex items-center gap-2 pl-8 sm:pl-0">
            <button
              type="button"
              onClick={handleRefreshPrinters}
              disabled={refreshingPrinters || !isAgentConnected}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 bg-white hover:bg-slate-50 transition disabled:opacity-40 shadow-sm"
              title="Query Windows Print Spooler for all connected devices"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshingPrinters ? 'animate-spin text-blue-600' : ''}`} />
              Refresh Spooler
            </button>
          </div>
        </div>

        <div className="pl-0 sm:pl-8 pt-4 space-y-4">
          {!isAgentConnected ? (
            <div className="p-8 rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 text-center space-y-2">
              <div className="w-12 h-12 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center mx-auto shadow-inner">
                <Printer className="w-6 h-6" />
              </div>
              <h4 className="text-sm font-bold text-slate-800">Waiting for PrintNest Windows Agent</h4>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Once the Windows Agent connects in Step 2, physical and virtual devices (Canon, Brother, Xerox, HP, Epson) connected to your PC will automatically be discovered with full sensor & capability tracking.
              </p>
            </div>
          ) : detectedPrinters.length > 0 ? (
            <div className="space-y-4">
              {detectedPrinters.map((p, idx) => {
                const isSelected = selectedPrinters.includes(p.name);
                const isTesting = testingPrinterName === p.name || (sendingTestPrint && selectedPrinter === p.name);
                const testResult = printerTestResults[p.name] || (selectedPrinter === p.name ? testPrintResult : null);
                const hasAlerts = Array.isArray(p.alerts) && p.alerts.length > 0;
                const isBlocked = Boolean(p.has_blocking_alert);
                const isPhysical = p.classification === 'physical';
                const statusState = p.status?.state || (p.is_online ? 'idle' : 'offline');

                return (
                  <div
                    key={`${p.name}-${idx}`}
                    className={`rounded-2xl border transition-all overflow-hidden ${
                      isSelected
                        ? 'border-blue-500 bg-white shadow-md ring-2 ring-blue-500/15'
                        : 'border-slate-200 bg-slate-50/40 hover:border-slate-300 hover:bg-white'
                    }`}
                  >
                    {/* Device Header */}
                    <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-3">
                      <div className="flex items-start gap-3">
                        <button
                          type="button"
                          onClick={() => togglePrinterSelection(p.name)}
                          className={`mt-0.5 w-5 h-5 rounded flex items-center justify-center border transition shrink-0 ${
                            isSelected
                              ? 'bg-blue-600 border-blue-600 text-white'
                              : 'border-slate-300 bg-white hover:border-slate-400'
                          }`}
                          aria-label={`Select ${p.name}`}
                        >
                          {isSelected && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                        </button>

                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h4 className="text-sm font-bold text-slate-900">{p.name}</h4>
                            {p.is_default && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-200">
                                ★ Windows Default
                              </span>
                            )}
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                              isPhysical ? 'bg-indigo-50 text-indigo-700 border border-indigo-200' : 'bg-slate-100 text-slate-600 border border-slate-200'
                            }`}>
                              {p.classification || (isPhysical ? 'Physical' : 'Virtual')}
                            </span>
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-50 text-sky-700 border border-sky-200">
                              {p.manufacturer || 'Generic'}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 mt-1 font-mono">
                            <span>Driver: {p.driver_name || 'Generic Driver'}{p.driver_version ? ` (v${p.driver_version})` : ''}</span>
                            <span>•</span>
                            <span>Port: {p.port_name || (p.connection?.toUpperCase() || 'LOCAL')}</span>
                            {p.last_seen && (
                              <>
                                <span>•</span>
                                <span className="text-slate-400">Queried: {new Date(p.last_seen).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Status & Connection Badges */}
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold ${
                          statusState === 'idle'
                            ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                            : (statusState === 'busy'
                              ? 'bg-amber-100 text-amber-800 border border-amber-200 animate-pulse'
                              : (statusState === 'error'
                                ? 'bg-red-100 text-red-800 border border-red-200'
                                : 'bg-slate-100 text-slate-600 border border-slate-200'))
                        }`}>
                          <span className={`w-2 h-2 rounded-full ${
                            statusState === 'idle' ? 'bg-emerald-500' : (statusState === 'busy' ? 'bg-amber-500' : (statusState === 'error' ? 'bg-red-500' : 'bg-slate-400'))
                          }`} />
                          {statusState === 'idle' ? 'Online / Idle' : (statusState === 'busy' ? 'Printing / Busy' : (statusState === 'error' ? 'Device Alert' : 'Offline'))}
                        </span>

                        <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                          {p.connection ? p.connection.toUpperCase() : 'LOCAL'}
                        </span>
                      </div>
                    </div>

                    {/* Sensor / Hardware Alert Banner (Paper Jam, Cover Open, Paper Out) */}
                    {hasAlerts && (
                      <div className={`px-4 py-2.5 text-xs flex items-center justify-between gap-2 border-b ${
                        isBlocked ? 'bg-red-50 text-red-800 border-red-200' : 'bg-amber-50 text-amber-800 border-amber-200'
                      }`}>
                        <div className="flex items-center gap-2 font-medium">
                          <AlertTriangle className="w-4 h-4 shrink-0 text-red-600" />
                          <span>
                            <strong>Hardware Sensor Alert:</strong> {p.alerts.join(' • ')}
                            {isBlocked && ' — New print jobs are paused until the alert is cleared.'}
                          </span>
                        </div>
                      </div>
                    )}

                    {/* Capabilities & Specifications Overview */}
                    <div className="p-4 sm:p-5 bg-slate-50/50 space-y-3 text-xs">
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                        {/* Colour */}
                        <div className="p-2.5 bg-white rounded-xl border border-slate-200">
                          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Colour Support</span>
                          <span className={`font-bold block mt-0.5 ${
                            p.supports_color === true ? 'text-blue-700' : (p.supports_color === false ? 'text-slate-700' : 'text-slate-500')
                          }`}>
                            {p.supports_color === true ? 'Color & B&W' : (p.supports_color === false ? 'Monochrome Only' : 'Unknown')}
                          </span>
                        </div>

                        {/* Duplex */}
                        <div className="p-2.5 bg-white rounded-xl border border-slate-200">
                          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Two-Sided Printing</span>
                          <span className={`font-bold block mt-0.5 ${
                            p.supports_duplex === true ? 'text-purple-700' : (p.supports_duplex === false ? 'text-slate-700' : 'text-slate-500')
                          }`}>
                            {p.supports_duplex === true ? 'Duplex (Two-Sided)' : (p.supports_duplex === false ? 'Single-Sided Only' : 'Unknown')}
                          </span>
                        </div>

                        {/* Paper Trays */}
                        <div className="p-2.5 bg-white rounded-xl border border-slate-200">
                          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Paper Trays / Sources</span>
                          <span className="font-bold text-slate-800 block mt-0.5 truncate" title={p.trays?.join(', ') || 'Auto / Default'}>
                            {p.tray_records && p.tray_records.length > 0
                              ? `${p.tray_records.length} Tray${p.tray_records.length === 1 ? '' : 's'} (${p.tray_records.map(t => t.id === 'bypass' ? 'Bypass' : t.name.replace(/\s*\(.*\)/, '')).join(', ')})`
                              : (p.trays && p.trays.length > 0 ? `${p.trays.length} Trays` : 'Auto Select')}
                          </span>
                        </div>

                        {/* Paper Sizes */}
                        <div className="p-2.5 bg-white rounded-xl border border-slate-200">
                          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Supported Media</span>
                          <span className="font-bold text-slate-800 block mt-0.5 truncate" title={p.paper_sizes?.join(', ') || 'A4'}>
                            {p.paper_sizes && p.paper_sizes.length > 0
                              ? p.paper_sizes.slice(0, 3).join(', ') + (p.paper_sizes.length > 3 ? ` +${p.paper_sizes.length - 3}` : '')
                              : 'A4, Letter (Default)'}
                          </span>
                        </div>
                      </div>

                      {/* Controls and Action Buttons */}
                      <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/80">
                        <div className="flex flex-wrap items-center gap-3">
                          <label className="flex items-center gap-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => togglePrinterSelection(p.name)}
                              className="w-4 h-4 text-blue-600 rounded"
                            />
                            <span className="font-bold text-slate-800 text-xs">
                              Active for Customer Print Jobs
                            </span>
                          </label>

                          <div className="h-4 w-px bg-slate-300 hidden sm:block" />

                          <label className="flex items-center gap-1.5 text-xs text-slate-600">
                            <span>Service Role:</span>
                            <select
                              value={deviceTypes[p.name] || p.device_type || 'printer'}
                              onChange={(e) => handleDeviceTypeChange(p.name, e.target.value)}
                              className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
                            >
                              <option value="printer">General Document Printer</option>
                              <option value="xerox">High-Speed Xerox Machine</option>
                            </select>
                          </label>
                        </div>

                        {/* Individual Actions for this specific printer */}
                        <div className="flex items-center gap-2 ml-auto">
                          <button
                            type="button"
                            onClick={() => setActiveCapabilitiesModal(p)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:text-blue-600 transition shadow-sm"
                          >
                            <Sliders className="w-3.5 h-3.5" />
                            View Capabilities
                          </button>

                          <button
                            type="button"
                            onClick={() => handleRefreshPrinters()}
                            disabled={refreshingPrinters}
                            className="p-1.5 rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 transition shadow-sm"
                            title="Refresh status from spooler"
                          >
                            <RefreshCw className={`w-3.5 h-3.5 ${refreshingPrinters ? 'animate-spin' : ''}`} />
                          </button>

                          <button
                            type="button"
                            onClick={() => handleTestPrint(p.name)}
                            disabled={isTesting || !p.is_online || isBlocked}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl font-bold text-xs text-white bg-blue-600 hover:bg-blue-700 shadow-sm transition disabled:opacity-40 disabled:cursor-not-allowed"
                            title={isBlocked ? 'Cannot test: Hardware alert active' : (!p.is_online ? 'Cannot test: Printer offline' : `Send test page exclusively to ${p.name}`)}
                          >
                            {isTesting ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                            Test Print
                          </button>
                        </div>
                      </div>

                      {/* Individual Test Print Feedback Banner */}
                      {(isTesting || testResult) && (
                        <div className={`p-2.5 rounded-xl text-xs flex items-center justify-between gap-2 border ${
                          isTesting
                            ? 'bg-blue-50 text-blue-800 border-blue-200 animate-pulse'
                            : (testResult?.status === 'ready'
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : 'bg-red-50 text-red-800 border-red-200')
                        }`}>
                          <div className="flex items-center gap-2 font-medium">
                            {isTesting ? (
                              <RefreshCw className="w-3.5 h-3.5 animate-spin text-blue-600 shrink-0" />
                            ) : testResult?.status === 'ready' ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            ) : (
                              <AlertCircle className="w-3.5 h-3.5 text-red-600 shrink-0" />
                            )}
                            <span>
                              {isTesting && `Spooling diagnostic test page exclusively to "${p.name}"...`}
                              {!isTesting && testResult?.status === 'ready' && `Test Page Accepted by Windows Spooler for "${p.name}".`}
                              {!isTesting && testResult?.status === 'failed' && `Test Print Failed on "${p.name}": ${testResult.error_message || 'Print error'}`}
                            </span>
                          </div>

                          {testResult?.timestamp && (
                            <span className="text-[10px] text-slate-500 font-mono shrink-0">
                              {new Date(testResult.timestamp).toLocaleTimeString()}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="p-8 text-center bg-slate-50 rounded-2xl border border-dashed border-slate-200 text-xs text-slate-400 space-y-2">
              <Printer className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="font-semibold text-slate-700">No Windows Printers Reported</p>
              <p className="max-w-md mx-auto text-[11px] text-slate-500">
                Ensure your printer or Xerox photocopier is powered on, connected to your Windows computer, and has drivers installed. Click Refresh Spooler to detect again.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* STEP 4: Hardware Verification & Test Printing */}
      <div className={`p-6 rounded-3xl bg-white border transition-all ${step4Complete ? 'border-emerald-200 bg-emerald-50/20' : 'border-slate-200'}`}>
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className={`w-6 h-6 rounded-full flex items-center justify-center font-bold text-xs ${step4Complete ? 'bg-emerald-600 text-white' : 'bg-blue-600 text-white'}`}>
                {step4Complete ? '✓' : '4'}
              </span>
              <h3 className="text-base font-bold text-slate-900">Step 4: Hardware Verification & Test Printing</h3>
            </div>
            <p className="text-xs text-slate-500 pl-8">
              Verify end-to-end communication with your selected printers. Each test print targets only the specified device without fallback.
            </p>
          </div>

          <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${step4Complete ? 'bg-emerald-100 text-emerald-800 border border-emerald-200' : 'bg-slate-100 text-slate-600 border border-slate-200'}`}>
            {step4Complete ? 'Verified Live' : 'Pending Verification'}
          </span>
        </div>

        <div className="pl-0 sm:pl-8 pt-4 space-y-4">
          {selectedPrinters.length === 0 ? (
            <div className="p-4 bg-amber-50 rounded-2xl border border-amber-200 text-xs text-amber-800">
              Please select at least one active printer in <strong>Step 3</strong> to verify printing.
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {selectedPrinters.map(pName => {
                  const pObj = detectedPrinters.find(p => p.name === pName);
                  const result = printerTestResults[pName];
                  const isVerified = result?.status === 'ready';
                  const isTesting = testingPrinterName === pName;

                  return (
                    <div key={pName} className="p-3.5 bg-slate-50 rounded-2xl border border-slate-200 flex items-center justify-between gap-3">
                      <div>
                        <strong className="text-xs text-slate-900 block truncate">{pName}</strong>
                        <span className="text-[11px] text-slate-500">
                          {isVerified ? (
                            <span className="text-emerald-700 font-bold inline-flex items-center gap-1">
                              <CheckCircle2 className="w-3.5 h-3.5" /> Verified Operational
                            </span>
                          ) : (
                            <span className="text-slate-500">Awaiting diagnostic test</span>
                          )}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleTestPrint(pName)}
                        disabled={isTesting || (pObj && (!pObj.is_online || pObj.has_blocking_alert))}
                        className={`px-3 py-1.5 rounded-xl font-bold text-xs transition inline-flex items-center gap-1.5 ${
                          isVerified
                            ? 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                            : 'bg-blue-600 text-white hover:bg-blue-700 shadow-sm'
                        } disabled:opacity-40`}
                      >
                        {isTesting ? <RefreshCw className="w-3 h-3 animate-spin" /> : <Play className="w-3 h-3" />}
                        {isVerified ? 'Retest' : 'Test Now'}
                      </button>
                    </div>
                  );
                })}
              </div>

              {step4Complete ? (
                <div className="p-4 bg-emerald-50 rounded-2xl border border-emerald-200 text-xs text-emerald-900 space-y-1">
                  <div className="font-black text-sm flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-emerald-600" />
                    All Hardware Verified & Ready for Customer Orders!
                  </div>
                  <p className="text-emerald-800 text-[11px]">
                    Customer documents uploaded on your PrintNest storefront will automatically route to compatible, verified devices.
                  </p>
                </div>
              ) : (
                <p className="text-[11px] text-slate-500">
                  Click <strong>Test Now</strong> next to your selected printer. The agent will spool a diagnostic sheet to verify paper feed and spooler communication.
                </p>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Capabilities Modal / Drawer */}
      {activeCapabilitiesModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fadeIn">
          <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-5">
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
              <div>
                <div className="flex items-center gap-2">
                  <span className="p-2 rounded-xl bg-blue-50 text-blue-600">
                    <Printer className="w-5 h-5" />
                  </span>
                  <div>
                    <h3 className="text-base font-bold text-slate-900">{activeCapabilitiesModal.name}</h3>
                    <p className="text-xs text-slate-500 font-mono">
                      {activeCapabilitiesModal.manufacturer} • Driver: {activeCapabilitiesModal.driver_name || 'Generic'} {activeCapabilitiesModal.driver_version ? `(v${activeCapabilitiesModal.driver_version})` : ''}
                    </p>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setActiveCapabilitiesModal(null)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4 text-xs">
              <h4 className="font-bold text-slate-900 text-sm">Customer Print Settings & Driver Matrix</h4>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                  <span className="font-bold text-slate-500 uppercase text-[10px] block">Copies</span>
                  <span className="font-semibold text-slate-800 text-xs mt-0.5 block">Supported (1 to 999 copies)</span>
                </div>

                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                  <span className="font-bold text-slate-500 uppercase text-[10px] block">Colour Modes</span>
                  <span className="font-semibold text-slate-800 text-xs mt-0.5 block">
                    {activeCapabilitiesModal.supports_color === true ? 'Color & Monochrome Supported' : (activeCapabilitiesModal.supports_color === false ? 'Monochrome Only (B&W)' : 'Unknown / Passthrough')}
                  </span>
                </div>

                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                  <span className="font-bold text-slate-500 uppercase text-[10px] block">Duplex (Sides)</span>
                  <span className="font-semibold text-slate-800 text-xs mt-0.5 block">
                    {activeCapabilitiesModal.supports_duplex === true ? 'Simplex, Duplex Long-Edge, Duplex Short-Edge' : (activeCapabilitiesModal.supports_duplex === false ? 'Single-Sided Only' : 'Unknown')}
                  </span>
                </div>

                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                  <span className="font-bold text-slate-500 uppercase text-[10px] block">Paper Sizes</span>
                  <span className="font-semibold text-slate-800 text-xs mt-0.5 block">
                    {(activeCapabilitiesModal.paper_sizes || []).join(', ') || 'A4, Letter (Default)'}
                  </span>
                </div>

                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                  <span className="font-bold text-slate-500 uppercase text-[10px] block">Paper Trays / Sources</span>
                  <span className="font-semibold text-slate-800 text-xs mt-0.5 block">
                    {(activeCapabilitiesModal.tray_records || []).map(t => t.name).join(', ') || (activeCapabilitiesModal.trays || []).join(', ') || 'Auto / Default Tray'}
                  </span>
                </div>

                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                  <span className="font-bold text-slate-500 uppercase text-[10px] block">Media / Paper Types</span>
                  <span className="font-semibold text-slate-800 text-xs mt-0.5 block">
                    Plain paper supported per job; specialty media configured via driver defaults.
                  </span>
                </div>

                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                  <span className="font-bold text-slate-500 uppercase text-[10px] block">Orientation</span>
                  <span className="font-semibold text-slate-800 text-xs mt-0.5 block">Portrait & Landscape (Preprocessed)</span>
                </div>

                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                  <span className="font-bold text-slate-500 uppercase text-[10px] block">Page Imposition (N-Up)</span>
                  <span className="font-semibold text-slate-800 text-xs mt-0.5 block">1, 2, 4, 6, 8, 9, 16 pages per sheet</span>
                </div>

                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                  <span className="font-bold text-slate-500 uppercase text-[10px] block">Scaling & Margins</span>
                  <span className="font-semibold text-slate-800 text-xs mt-0.5 block">Fit to Area, 100% Actual, Custom Scale & Margins</span>
                </div>

                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                  <span className="font-bold text-slate-500 uppercase text-[10px] block">Quality & Resolution</span>
                  <span className="font-semibold text-slate-800 text-xs mt-0.5 block">
                    {(activeCapabilitiesModal.capabilities?.resolution?.values || []).join(', ') || 'Standard Windows Driver Resolution'}
                  </span>
                </div>
              </div>

              <div className="p-3 bg-blue-50/70 rounded-xl border border-blue-200 text-slate-700 text-xs space-y-1">
                <strong>Smart Routing Note:</strong> Customer jobs requesting settings incompatible with this printer (e.g. duplex on single-sided, or color on B&W) are rejected prior to spooling with clear error explanations.
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setActiveCapabilitiesModal(null)}
                className="px-5 py-2 rounded-xl text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 transition"
              >
                Close Matrix
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* LIVE AGENT STATUS & TROUBLESHOOTING                      */}
      {/* ======================================================== */}
      <div className="p-6 rounded-3xl bg-white border border-slate-200 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-black uppercase tracking-wider text-slate-800">
            Workstation Diagnostics & Status
          </h3>
          <button
            type="button"
            onClick={handleRevokeAgent}
            disabled={revokingAgent || !isAgentInstalled}
            className="text-red-600 hover:text-red-700 font-bold text-xs inline-flex items-center gap-1 transition disabled:opacity-30"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Revoke Agent Connection
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="p-3 bg-slate-50 rounded-2xl border border-slate-100">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Agent State</span>
            <span className={`font-black text-sm ${isAgentConnected ? 'text-emerald-700' : 'text-slate-700'}`}>
              {isAgentConnected ? 'Connected' : (isAgentInstalled ? 'Offline' : 'Not Installed')}
            </span>
          </div>

          <div className="p-3 bg-slate-50 rounded-2xl border border-slate-100">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">PC Name</span>
            <span className="font-mono font-bold text-xs text-slate-800 truncate block">
              {agentData?.device_name || '—'}
            </span>
          </div>

          <div className="p-3 bg-slate-50 rounded-2xl border border-slate-100">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Agent Version</span>
            <span className="font-mono text-xs font-bold text-slate-800">
              {agentData?.version || 'v1.4.0-win64'}
            </span>
          </div>

          <div className="p-3 bg-slate-50 rounded-2xl border border-slate-100">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Last Heartbeat</span>
            <span className="font-mono text-xs text-slate-800">
              {heartbeatAgo}
            </span>
          </div>
        </div>

        {/* Offline Troubleshooting Accordion */}
        <div className="pt-2">
          <button
            type="button"
            onClick={() => setShowTroubleshooting(!showTroubleshooting)}
            className="w-full flex items-center justify-between p-3 rounded-2xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-100 transition"
          >
            <span className="flex items-center gap-2">
              <HelpCircle className="w-4 h-4 text-blue-600" />
              Troubleshooting Guidance (What to do if agent is offline)
            </span>
            {showTroubleshooting ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>

          {showTroubleshooting && (
            <div className="p-4 bg-slate-50 rounded-b-2xl border-x border-b border-slate-200 text-xs text-slate-600 space-y-2">
              <p><b>1. Computer Powered On:</b> Ensure the Windows PC running PrintNest Agent is turned on and connected to the internet.</p>
              <p><b>2. Check System Tray:</b> Look for the PrintNest icon in the bottom-right Windows taskbar. If not visible, open <strong>PrintNest Agent</strong> from your Desktop shortcut.</p>
              <p><b>3. Printer Spooler Service:</b> Verify the physical printer is switched on, has paper, and no paper jams exist.</p>
              <p><b>4. Re-pair Device:</b> If you moved to a new PC, click <strong>Generate Pairing Code</strong> above and enter it into the agent.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
