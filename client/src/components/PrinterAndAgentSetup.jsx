import React, { useState, useEffect } from 'react';
import {
  Download, Cpu, Printer, CheckCircle2, RefreshCw,
  Copy, Check, AlertCircle, Play, ArrowRight, ArrowLeft,
  Trash2, HelpCircle, ChevronDown, ChevronUp, Sparkles,
  X, AlertTriangle, Sliders, Star, ShieldCheck, CheckCircle
} from 'lucide-react';

const VISUAL_AGENT_MIN_VERSION = '1.3.0';

function isVersionAtLeast(version, minimum) {
  const current = String(version || '').replace(/^v/i, '').split('.').map(value => Number.parseInt(value, 10));
  const required = minimum.split('.').map(value => Number.parseInt(value, 10));
  if (current.length < required.length || current.some(value => !Number.isFinite(value))) return false;
  for (let index = 0; index < required.length; index += 1) {
    if ((current[index] || 0) !== required[index]) return (current[index] || 0) > required[index];
  }
  return true;
}

export default function PrinterAndAgentSetup({
  shopId,
  authHeaders = {},
  socket = null,
  onStatusChange = null,
  viewMode = 'normal'
}) {
  const [agentData, setAgentData] = useState(null);
  const visualAgentSupported = Boolean(agentData?.supports_visual_automation);
  const publishedVisualAgentInstaller = isVersionAtLeast(agentData?.latest_version, VISUAL_AGENT_MIN_VERSION);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [savingMethod, setSavingMethod] = useState(false);

  // Wizard Step Navigation (1..4)
  const [activeStep, setActiveStep] = useState(1);

  // Step 1: Pairing Code State
  const [pairingCode, setPairingCode] = useState(null);
  const [pairingTimeRemaining, setPairingTimeRemaining] = useState('');
  const [generatingCode, setGeneratingCode] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  // Step 2 & 3: Printer Selection, Default, Roles & Configs
  const [selectedPrinter, setSelectedPrinter] = useState('');
  const [selectedPrinters, setSelectedPrinters] = useState([]);
  const [deviceTypes, setDeviceTypes] = useState({});
  const [deviceConfigs, setDeviceConfigs] = useState({});
  const [savingPrinter, setSavingPrinter] = useState(false);
  const [refreshingPrinters, setRefreshingPrinters] = useState(false);
  const [showVirtualPrinters, setShowVirtualPrinters] = useState(false);

  // Step 4: Test Prints & Capabilities
  const [sendingTestPrint, setSendingTestPrint] = useState(false);
  const [testingPrinterName, setTestingPrinterName] = useState(null);
  const [testPrintResult, setTestPrintResult] = useState(null);
  const [printerTestResults, setPrinterTestResults] = useState({});
  const [activeCapabilitiesModal, setActiveCapabilitiesModal] = useState(null);

  // Diagnostics & Actions
  const [revokingAgent, setRevokingAgent] = useState(false);
  const [showTroubleshooting, setShowTroubleshooting] = useState(false);
  const [heartbeatAgo, setHeartbeatAgo] = useState('Checking...');

  // Cloud & quick-connect pairing state (all controls live in Merchant Admin)
  const [connectTriggered, setConnectTriggered] = useState(false);

  const agentServerUrl = pairingCode?.agent_server_url
    || agentData?.agent_server_url
    || (typeof window !== 'undefined' ? window.location.origin : '');

  const protocolConnectUrl = pairingCode?.code
    ? `printnest://pair?code=${encodeURIComponent(pairingCode.code)}&server=${encodeURIComponent(agentServerUrl)}`
    : '';

  const handleLaunchProtocolConnect = () => {
    if (!protocolConnectUrl) return;
    setConnectTriggered(true);
    setError('');
    setSuccessMsg('Opening PrintNest Agent connector on this Windows PC — approve any browser prompt to complete pairing...');
    window.location.href = protocolConnectUrl;
  };

  const safeJsonFetch = async (url, options = {}) => {
    const res = await fetch(url, options);
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      const text = await res.text();
      throw new Error(res.ok ? 'Invalid response format from server.' : `Server returned error (${res.status}): ${text.slice(0, 100)}`);
    }
    return await res.json();
  };

  const fetchStatus = async () => {
    try {
      const url = shopId ? `/api/admin/agent/status?shop_id=${encodeURIComponent(shopId)}` : '/api/admin/agent/status';
      const json = await safeJsonFetch(url, { headers: authHeaders });
      if (json.success && json.data) {
        setAgentData(json.data);
        setSelectedPrinters(json.data.selected_printers || (json.data.default_printer ? [json.data.default_printer] : []));
        setDeviceConfigs(json.data.device_configs || {});
        setDeviceTypes(Object.fromEntries((json.data.detected_printers || []).map(printer => [
          printer.name,
          json.data.device_configs?.[printer.name]?.device_type || printer.device_type || 'printer'
        ])));
        if (json.data.default_printer) setSelectedPrinter(json.data.default_printer);
        if (json.data.last_test_print) setTestPrintResult(json.data.last_test_print);
        if (json.data.printer_test_results) setPrinterTestResults(prev => ({ ...prev, ...json.data.printer_test_results }));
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
    const interval = setInterval(fetchStatus, pairingCode?.code && !agentData?.connected ? 2500 : 8000);
    return () => clearInterval(interval);
  }, [shopId, Boolean(pairingCode?.code), Boolean(agentData?.connected)]);

  useEffect(() => {
    if (!socket) return;

    const handleStatusChanged = (status) => {
      if (status.selected_printers) setSelectedPrinters(status.selected_printers);
      if (status.device_configs) setDeviceConfigs(status.device_configs);
      if (status.detected_printers) {
        setDeviceTypes(Object.fromEntries(status.detected_printers.map(printer => [
          printer.name,
          status.device_configs?.[printer.name]?.device_type || printer.device_type || 'printer'
        ])));
      }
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
        setSuccessMsg(`Spooler accepted diagnostic test on "${update.printer_name || 'Printer'}" (physical output unverified until checked at desk).`);
      } else if (update.status === 'submitted') {
        setSuccessMsg(`Test PDF submitted to Windows spooler on "${update.printer_name || 'Printer'}".`);
      } else if (update.status === 'failed') {
        setError(`Test print failed on "${update.printer_name || 'Printer'}": ${update.error_message || 'Spooler error'}`);
      }
    };

    const handleAgentLogEntry = (entry) => {
      if (!entry?.message) return;
      setAgentData((prev) => ({
        ...prev,
        recent_agent_events: [...(prev?.recent_agent_events || []), entry].slice(-10)
      }));
    };

    socket.on('AGENT_STATUS_CHANGED', handleStatusChanged);
    socket.on('AGENT_TEST_PRINT_UPDATE', handleTestPrintUpdate);
    socket.on('AGENT_LOG_ENTRY', handleAgentLogEntry);

    return () => {
      socket.off('AGENT_STATUS_CHANGED', handleStatusChanged);
      socket.off('AGENT_TEST_PRINT_UPDATE', handleTestPrintUpdate);
      socket.off('AGENT_LOG_ENTRY', handleAgentLogEntry);
    };
  }, [socket]);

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

  // Deduplicate discovered printers safely by name
  const detectedPrinters = (() => {
    const raw = Array.isArray(agentData?.detected_printers) ? agentData.detected_printers : [];
    const seen = new Set();
    return raw.filter(p => {
      if (!p?.name || seen.has(p.name)) return false;
      seen.add(p.name);
      return true;
    });
  })();
  const physicalPrinters = detectedPrinters.filter(p => p.classification !== 'virtual');
  const virtualPrinters = detectedPrinters.filter(p => p.classification === 'virtual');

  // Honest 4-Step Validation Rules (Phase 5 & 7)
  const isAgentInstalled = Boolean(agentData?.installed || agentData?.connected);
  const isAgentConnected = Boolean(agentData?.connected);
  const sumatraHealth = agentData?.sumatra_health || null;
  const isSumatraPass = sumatraHealth?.status === 'PASS' && sumatraHealth?.pdfEngineVerified === true;
  const activePhysicalPrinters = physicalPrinters.filter(p => selectedPrinters.includes(p.name));
  const onlineActivePhysical = activePhysicalPrinters.filter(p => p.is_online !== false && !p.has_blocking_alert);
  const defaultPrinterObj = physicalPrinters.find(p => p.name === selectedPrinter) || activePhysicalPrinters[0] || null;
  const hasVerifiedTestPrint = activePhysicalPrinters.some(p => printerTestResults[p.name]?.status === 'ready')
    || (testPrintResult?.status === 'ready' && physicalPrinters.some(p => p.name === testPrintResult?.printer_name));

  const step1Complete = isAgentInstalled && isAgentConnected;
  const step2Complete = step1Complete && physicalPrinters.length > 0;
  const step3Complete = step2Complete && activePhysicalPrinters.length > 0;
  const step4Complete = step3Complete && isSumatraPass && hasVerifiedTestPrint;

  const completedStepsCount = [step1Complete, step2Complete, step3Complete, step4Complete].filter(Boolean).length;
  const progressPercent = Math.round((completedStepsCount / 4) * 100);

  const missingStepsSummary = (() => {
    const reasons = [];
    if (!isAgentConnected) reasons.push('Step 1: Windows Print Agent is offline or unpaired.');
    if (isAgentConnected && physicalPrinters.length === 0) reasons.push('Step 2: No physical printer/Xerox queue detected in Windows.');
    if (physicalPrinters.length > 0 && activePhysicalPrinters.length === 0) reasons.push('Step 3: Activate at least one printer or Xerox machine for customer orders.');
    if (activePhysicalPrinters.length > 0 && onlineActivePhysical.length === 0) reasons.push('Note: Activated machine(s) are currently powered off — jobs will queue and print automatically once powered on.');
    if (isAgentConnected && !isSumatraPass) reasons.push(`Step 4: SumatraPDF engine check is ${sumatraHealth?.status || 'UNKNOWN'} (${sumatraHealth?.error || 'run executable verification'}).`);
    if (activePhysicalPrinters.length > 0 && !hasVerifiedTestPrint) reasons.push('Step 4: Run a Test Print and confirm Windows Spooler acceptance.');
    return reasons;
  })();

  const handleGenerateCode = async () => {
    setGeneratingCode(true);
    setConnectTriggered(false);
    setError('');
    setSuccessMsg('');
    try {
      const data = await safeJsonFetch('/api/admin/agent/pairing-code', {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ shop_id: shopId })
      });
      if (data.success && data.data) setPairingCode(data.data);
      else throw new Error(data.message || 'Could not generate pairing code.');
    } catch (err) {
      setError(err.message);
    } finally {
      setGeneratingCode(false);
    }
  };

  const activatePrintMethod = async (method) => {
    setSavingMethod(true);
    setError('');
    try {
      const result = await safeJsonFetch('/api/admin/agent/method', {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ shop_id: shopId, method })
      });
      if (!result.success) throw new Error(result.message || 'Could not save the print-agent method.');
      const savedMethod = result.data?.print_agent_method || method;
      setAgentData(previous => ({
        ...previous,
        print_agent_method: savedMethod,
        print_execution_mode: result.data?.print_execution_mode || (savedMethod === 'method_b' ? 'interactive' : 'normal'),
        print_agent_method_saved: true
      }));
      setSuccessMsg(savedMethod === 'method_b'
        ? 'Method B (Automated Desktop UI Agent) selected. New jobs will route to the Method B agent.'
        : 'Method A (Normal Print Agent) selected. Jobs print in the background through the Windows driver.');
      fetchStatus();
    } catch (err) {
      setError(err.message || 'Could not save the print-agent method.');
    } finally {
      setSavingMethod(false);
    }
  };

  const handleCopyCode = () => {
    if (!pairingCode?.code) return;
    navigator.clipboard.writeText(pairingCode.code);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2500);
  };

  const savePrinterSelection = async ({
    nextSelected = selectedPrinters,
    nextDefault = selectedPrinter,
    nextTypes = deviceTypes,
    nextConfigs = deviceConfigs,
    customSuccess = null
  }) => {
    setSavingPrinter(true);
    setError('');
    try {
      const res = await fetch('/api/admin/agent/select-printer', {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          printer_names: nextSelected,
          default_printer: nextDefault,
          device_types: nextTypes,
          device_configs: nextConfigs,
          shop_id: shopId
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to update printer configuration.');
      }
      setSelectedPrinters(data.selected_printers || nextSelected);
      setSelectedPrinter(data.default_printer || '');
      if (data.device_configs) setDeviceConfigs(data.device_configs);
      setSuccessMsg(customSuccess || `${(data.selected_printers || []).length} printer(s) active for customer orders.`);
      fetchStatus();
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingPrinter(false);
    }
  };

  const togglePrinterSelection = (printer) => {
    if (printer.classification === 'virtual' && physicalPrinters.length > 0) {
      setError(`Virtual printer "${printer.name}" cannot be activated for physical customer print orders.`);
      return;
    }
    const isCurrentlyActive = selectedPrinters.includes(printer.name);
    if (isCurrentlyActive) {
      const next = selectedPrinters.filter(n => n !== printer.name);
      const nextDefault = selectedPrinter === printer.name ? (next[0] || '') : selectedPrinter;
      savePrinterSelection({
        nextSelected: next,
        nextDefault,
        customSuccess: `Deactivated "${printer.name}" while preserving its role and tray configuration.`
      });
      return;
    }
    const limit = agentData?.printer_limit || 10;
    if (selectedPrinters.length >= limit) {
      setError(`Your ${agentData?.subscription_plan || 'current'} plan allows up to ${limit} active device${limit === 1 ? '' : 's'}. Deactivate another printer first.`);
      return;
    }
    const next = [...selectedPrinters, printer.name];
    const nextDefault = selectedPrinter && next.includes(selectedPrinter) ? selectedPrinter : printer.name;
    savePrinterSelection({
      nextSelected: next,
      nextDefault,
      customSuccess: printer.is_online === false
        ? `Activated "${printer.name}" (currently offline — orders will print automatically when powered on).`
        : `Activated "${printer.name}" for customer orders.`
    });
  };

  const handleSetDefaultPrinter = (printerName) => {
    const nextSelected = selectedPrinters.includes(printerName) ? selectedPrinters : [printerName, ...selectedPrinters].slice(0, agentData?.printer_limit || 10);
    savePrinterSelection({
      nextSelected,
      nextDefault: printerName,
      customSuccess: `Primary default customer printer changed to "${printerName}".`
    });
  };

  const handleDeviceTypeChange = (printerName, deviceType) => {
    const nextTypes = { ...deviceTypes, [printerName]: deviceType };
    const nextConfigs = { ...deviceConfigs, [printerName]: { ...(deviceConfigs[printerName] || {}), device_type: deviceType } };
    setDeviceTypes(nextTypes);
    setDeviceConfigs(nextConfigs);
    savePrinterSelection({
      nextSelected: selectedPrinters,
      nextDefault: selectedPrinter,
      nextTypes,
      nextConfigs,
      customSuccess: `Updated role for "${printerName}" to ${deviceType === 'xerox' ? 'High-Speed Xerox' : 'General Printer'}.`
    });
  };

  const handleDefaultTrayChange = (printerName, trayRawName) => {
    const nextConfigs = { ...deviceConfigs, [printerName]: { ...(deviceConfigs[printerName] || {}), default_tray: trayRawName } };
    setDeviceConfigs(nextConfigs);
    savePrinterSelection({
      nextSelected: selectedPrinters,
      nextDefault: selectedPrinter,
      nextConfigs,
      customSuccess: `Mapped default tray for "${printerName}" to "${trayRawName || 'Auto Select'}".`
    });
  };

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
      setSuccessMsg('Refreshing Windows Print Spooler without changing existing device settings...');
      setTimeout(fetchStatus, 1500);
    } catch (err) {
      setError(err.message);
    } finally {
      setRefreshingPrinters(false);
    }
  };

  const handleTestPrint = async (targetPrinterName = selectedPrinter) => {
    const printerToTest = (typeof targetPrinterName === 'string' && targetPrinterName.trim()) ? targetPrinterName.trim() : selectedPrinter;
    if (!printerToTest) {
      setError('Select an online physical printer before sending a test print.');
      return;
    }
    setSendingTestPrint(true);
    setTestingPrinterName(printerToTest);
    setError('');
    setSuccessMsg('');
    try {
      const data = await safeJsonFetch('/api/admin/agent/test-print', {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ printer_name: printerToTest, shop_id: shopId })
      });
      if (data.success) {
        setTestPrintResult(data.data);
        setPrinterTestResults(prev => ({ ...prev, [printerToTest]: data.data }));
        setSuccessMsg(`Test PDF dispatched exclusively to "${printerToTest}". Checking spooler...`);
      } else {
        throw new Error(data.message || 'Test print failed to start.');
      }
    } catch (err) {
      setError(err.message);
      setSendingTestPrint(false);
      setTestingPrinterName(null);
    }
  };

  const handleRevokeAgent = async () => {
    if (!window.confirm('Disconnect this print agent? You will need a new 6-digit pairing code to reconnect.')) return;
    setRevokingAgent(true);
    setError('');
    try {
      const data = await safeJsonFetch('/api/admin/agent/revoke', {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ shop_id: shopId })
      });
      if (data.success) {
        setSuccessMsg('Agent access revoked.');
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
        <p className="text-xs font-semibold">Loading Print Station &amp; Agent Setup...</p>
      </div>
    );
  }

  const wizardSteps = [
    { num: 1, title: 'Install & Connect Agent', done: step1Complete },
    { num: 2, title: 'Detect Printers', done: step2Complete },
    { num: 3, title: 'Configure Print Devices', done: step3Complete },
    { num: 4, title: 'Test and Go Live', done: step4Complete }
  ];

  return (
    <div className="space-y-5 max-w-4xl">
      {error && (
        <div className="p-3.5 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-semibold">
            <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
            <span>{error}</span>
          </div>
          <button type="button" onClick={() => setError('')} className="text-red-500 font-bold hover:underline">Dismiss</button>
        </div>
      )}

      {successMsg && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-semibold">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
            <span>{successMsg}</span>
          </div>
          <button type="button" onClick={() => setSuccessMsg('')} className="text-emerald-600 font-bold hover:underline">Dismiss</button>
        </div>
      )}

      <section className="p-4 sm:p-5 rounded-2xl bg-blue-50 border border-blue-200 space-y-3" aria-label="Choose print agent method">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-sm font-extrabold text-slate-900">Choose one print system for this shop</div>
            <div className="text-xs text-slate-600">Both modes use this shop’s authenticated paired Windows agent. Only the selected mode receives new print jobs.</div>
          </div>
          <span className="rounded-full bg-white px-2.5 py-1 text-[11px] font-bold text-blue-800 border border-blue-200">{savingMethod ? 'Saving…' : 'One active mode'}</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => activatePrintMethod('method_a')}
            disabled={savingMethod}
            aria-pressed={Boolean(agentData?.print_agent_method !== 'method_b')}
            className={`rounded-2xl border-2 p-3.5 text-left transition flex items-start gap-3 ${agentData?.print_agent_method !== 'method_b' ? 'border-blue-600 bg-white ring-2 ring-blue-100' : 'border-slate-200 bg-white hover:border-blue-400'} disabled:opacity-60`}
          >
            <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 ${agentData?.print_agent_method !== 'method_b' ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-300 text-transparent'}`}>
              <Check className="h-3.5 w-3.5" />
            </span>
            <span className="flex-1">
              <span className="block text-sm font-extrabold text-slate-900">Method A · Normal Print Agent</span>
              <span className="block text-xs text-slate-600">Silent background print through the Windows driver bridge, with SumatraPDF fallback.</span>
            </span>
            <span className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-extrabold ${agentData?.print_agent_method !== 'method_b' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>
              {agentData?.print_agent_method !== 'method_b' ? 'Selected' : 'Select'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => activatePrintMethod('method_b')}
            disabled={savingMethod}
            aria-pressed={Boolean(agentData?.print_agent_method === 'method_b')}
            className={`rounded-2xl border-2 p-3.5 text-left transition flex items-start gap-3 ${agentData?.print_agent_method === 'method_b' ? 'border-indigo-600 bg-white ring-2 ring-indigo-100' : 'border-slate-200 bg-white hover:border-indigo-400'} disabled:opacity-60`}
          >
            <span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 ${agentData?.print_agent_method === 'method_b' ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-slate-300 text-transparent'}`}>
              <Check className="h-3.5 w-3.5" />
            </span>
            <span className="flex-1">
              <span className="block text-sm font-extrabold text-slate-900">Method B · Automated Desktop UI Agent</span>
              <span className="block text-xs text-slate-600">Separate desktop agent that opens the file reader, presses Ctrl+P, applies settings on screen, and clicks Print.</span>
              <span className="mt-1.5 block text-[10px] font-semibold text-amber-800">Configure pairing &amp; reader in the Method B tab.</span>
            </span>
            <span className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-extrabold ${agentData?.print_agent_method === 'method_b' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>
              {agentData?.print_agent_method === 'method_b' ? 'Selected' : 'Select'}
            </span>
          </button>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10px]">
          <div className="rounded-lg border border-slate-200 bg-white px-2.5 py-2">
            <span className="block text-slate-500">Selected shop mode</span>
            <strong className="text-slate-800">{agentData?.print_execution_mode === 'interactive' ? 'Automated UI' : 'Normal background'}</strong>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white px-2.5 py-2">
            <span className="block text-slate-500">Agent mode</span>
            <strong className="text-slate-800">{agentData?.agent_execution_mode || (agentData?.connected ? 'Synchronizing' : 'Offline')}</strong>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white px-2.5 py-2">
            <span className="block text-slate-500">SumatraPDF</span>
            <strong className={agentData?.capabilities?.sumatra_healthy ? 'text-emerald-700' : 'text-slate-600'}>{agentData?.capabilities?.sumatra_healthy ? 'Healthy' : 'Not verified'}</strong>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white px-2.5 py-2">
            <span className="block text-slate-500">Windows desktop</span>
            <strong className={agentData?.capabilities?.desktop_unlocked ? 'text-emerald-700' : 'text-slate-600'}>{agentData?.capabilities?.desktop_unlocked ? 'Unlocked' : 'Unavailable'}</strong>
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-xs font-extrabold text-slate-800">Recent agent events</span>
            <span className="text-[10px] text-slate-500">Last 10</span>
          </div>
          {agentData?.recent_agent_events?.length ? (
            <div className="max-h-36 space-y-1.5 overflow-auto">
              {agentData.recent_agent_events.slice(-10).reverse().map((entry, index) => (
                <div key={entry.id || `${entry.timestamp}-${index}`} className="flex flex-wrap items-center gap-x-2 text-[10px]">
                  <span className={`font-bold ${entry.level === 'ERROR' ? 'text-red-700' : entry.level === 'WARNING' ? 'text-amber-700' : entry.level === 'SUCCESS' ? 'text-emerald-700' : 'text-slate-500'}`}>{entry.level || 'INFO'}</span>
                  <span className="min-w-0 flex-1 text-slate-700">{entry.message}</span>
                  <time className="text-slate-400">{entry.timestamp ? new Date(entry.timestamp).toLocaleTimeString() : ''}</time>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-[10px] text-slate-500">No agent events reported yet.</p>
          )}
        </div>
        {agentData?.capabilities?.printer_supports?.length > 0 && (
          <div className="rounded-xl border border-slate-200 bg-white p-3">
            <div className="mb-2 text-xs font-extrabold text-slate-800">Detected printer capabilities</div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {agentData.capabilities.printer_supports.slice(0, 8).map((printer) => (
                <div key={printer.name} className="rounded-lg bg-slate-50 px-2.5 py-2 text-[10px]">
                  <div className="mb-1 truncate font-bold text-slate-700">{printer.name}</div>
                  <div className="flex flex-wrap gap-x-2 text-slate-500">
                    <span>Colour: {printer.color || 'unknown'}</span>
                    <span>Duplex: {printer.duplex || 'unknown'}</span>
                    <span>Trays: {printer.tray || 'unknown'}</span>
                    <span>Paper: {printer.paperSize || 'unknown'}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
        {!visualAgentSupported && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
            <span>
              {agentData?.connected ? <>Connected agent: <strong>v{agentData?.version || 'unknown'}</strong>. </> : <>Agent is not connected. </>}
              Published installer: <strong>v{agentData?.latest_version || 'unknown'}</strong>.
              {publishedVisualAgentInstaller
                ? ` Download and install v${agentData.latest_version}, then reconnect this PC.`
                : ` The required v${VISUAL_AGENT_MIN_VERSION} installer is not published yet.`}
            </span>
            {publishedVisualAgentInstaller && (
              <a
                href={agentData?.download_url || '/api/agent/download'}
                download="PrintNest-Agent-Setup.exe"
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-amber-900 px-3 py-2 font-bold text-white hover:bg-amber-800"
              >
                <Download className="h-3.5 w-3.5" /> Download agent update
              </a>
            )}
          </div>
        )}
        <p className="text-[11px] text-slate-600">Switching modes affects new jobs. Already queued or running jobs keep the mode they received.</p>
      </section>

      {/* Setup Wizard Overview Header */}
      <div className="p-6 rounded-3xl bg-white border border-slate-200/90 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="px-2.5 py-0.5 rounded-full bg-blue-100 text-blue-800 text-[10.5px] font-extrabold uppercase tracking-wide">
                4-Step Station Onboarding
              </span>
              <span className="text-xs text-slate-400 font-mono">Windows 10/11 · v{agentData?.latest_version || agentData?.version || '1.1.0'}</span>
            </div>
            <h2 className="text-xl font-black text-slate-900 tracking-tight">{viewMode === 'automated' ? 'Automated Print Agent' : 'Normal Print Agent'}</h2>
            <p className="mt-1 text-xs text-slate-500">{viewMode === 'automated'
              ? 'Run jobs through the visible Sumatra Print dialog and Windows UI Automation. Keep this PC signed in and unlocked.'
              : 'Pair this shop’s Windows agent, detect printers, choose the devices, and test the connection.'}</p>
          </div>

          <div className="flex items-center gap-2.5 bg-slate-50 px-3 py-2 rounded-2xl border border-slate-200">
            <div className={`w-3 h-3 rounded-full ${isAgentConnected ? 'bg-emerald-500 ring-4 ring-emerald-100 animate-pulse' : (pairingCode ? 'bg-amber-500 ring-4 ring-amber-100 animate-pulse' : 'bg-rose-500 ring-4 ring-rose-100')}`} />
            <div>
              <div className="text-xs font-black text-slate-800">
                {isAgentConnected ? 'Agent Online' : (pairingCode ? 'Waiting for PC Connection' : 'Agent Offline')}
              </div>
              <div className="text-[10px] text-slate-500 font-mono">
                {isAgentConnected
                  ? `${agentData?.device_name || 'Station'} · v${agentData?.version || '1.2.0'} · ${heartbeatAgo}`
                  : (pairingCode
                    ? `Code ${pairingCode.code} ready · Polling live`
                    : (isAgentInstalled ? 'Paired previously · PC offline or switched server' : 'Not paired'))}
              </div>
            </div>
          </div>
        </div>

        {/* Progress Bar */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs font-bold">
            <span className="text-slate-700">Setup Progress: {progressPercent}% ({completedStepsCount}/4 verified)</span>
            <span className={step4Complete ? 'text-emerald-700 font-black' : 'text-amber-700 font-bold'}>
              {step4Complete ? 'Setup completed — Ready to receive orders' : 'Mandatory verification checks remaining'}
            </span>
          </div>
          <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
            <div
              className={`h-full transition-all duration-500 rounded-full ${step4Complete ? 'bg-emerald-500' : 'bg-blue-600'}`}
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        </div>

        {/* Clickable 4-Step Tabs */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 pt-1">
          {wizardSteps.map((s) => {
            const isActive = activeStep === s.num;
            return (
              <button
                key={s.num}
                type="button"
                onClick={() => setActiveStep(s.num)}
                className={`p-2.5 rounded-2xl border text-left transition flex items-center gap-2 ${
                  isActive
                    ? 'border-blue-600 bg-blue-50/80 ring-2 ring-blue-500/20'
                    : (s.done ? 'border-emerald-200 bg-emerald-50/40' : 'border-slate-200 bg-slate-50/50 hover:bg-slate-100')
                }`}
              >
                <span className={`w-5 h-5 rounded-full text-[10px] font-black flex items-center justify-center shrink-0 ${
                  s.done ? 'bg-emerald-600 text-white' : (isActive ? 'bg-blue-600 text-white' : 'bg-slate-200 text-slate-600')
                }`}>
                  {s.done ? '✓' : s.num}
                </span>
                <span className="text-[11px] font-bold text-slate-800 truncate">{s.title}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* STEP 1: INSTALL AND CONNECT AGENT */}
      {activeStep === 1 && (
        <div className="p-6 rounded-3xl bg-white border border-slate-200 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-black text-slate-900">Step 1: Install &amp; Connect Windows Agent</h3>
              <p className="text-xs text-slate-500">Per-user installer bundles Node runtime and SumatraPDF 3.6.1 automatically with zero Admin prompts.</p>
            </div>
            <span className={`px-3 py-1 rounded-full text-[11px] font-bold ${step1Complete ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
              {step1Complete ? 'Connected & Authenticated' : 'Action Required'}
            </span>
          </div>

          {step1Complete && (
            <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0" />
                <div>
                  <div className="text-sm font-black text-emerald-900">
                    Connected to {agentData?.device_name || 'Shop PC'} (v{agentData?.version || '1.2.0'})
                  </div>
                  <div className="text-xs text-emerald-700">
                    {isSumatraPass ? `SumatraPDF v${sumatraHealth?.version || '3.6.1'} verified & available.` : 'Verifying SumatraPDF print engine...'} Click <strong>Next Step</strong> to pick printers.
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveStep(2)}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                Continue to Printers <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* 1A: First-time install */}
            <div className="lg:col-span-5 p-4 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col justify-between space-y-3">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-black text-slate-900 uppercase tracking-wide">1A. Install Windows Agent</div>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                    First-Time Setup
                  </span>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Install once on your counter Windows PC. <strong>Already installed?</strong> You do not need to re-download — generate a code on the right and connect immediately.
                </p>
                <a
                  href={agentData?.download_url || '/api/agent/download'}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl font-bold text-xs text-white bg-blue-600 hover:bg-blue-700 shadow-xs transition"
                  download="PrintNest-Agent-Setup.exe"
                >
                  <Download className="w-4 h-4" />
                  Download PrintNest Agent (.exe)
                </a>
                <div className="text-[11px] text-slate-500 font-mono">
                  Size: {agentData?.installer_size || '—'} · SumatraPDF 3.6.1 included
                </div>
              </div>

              <div className="p-3 rounded-xl bg-white border border-slate-200/90 text-[11px] text-slate-600 space-y-1">
                <div className="font-bold text-slate-800">Windows Start Menu Tools Included:</div>
                <div>• <strong>Pair or Re-Pair PrintNest Agent</strong> — Connect or switch shop/server</div>
                <div>• <strong>Check PrintNest Agent Status</strong> — View connection &amp; Sumatra health</div>
              </div>
            </div>

            {/* 1B: Generate Code & Connect Now */}
            <div className="lg:col-span-7 p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-black text-slate-900 uppercase tracking-wide">1B. Connect Agent to This Shop</div>
                <button
                  type="button"
                  onClick={handleGenerateCode}
                  disabled={generatingCode}
                  className="px-3.5 py-2 rounded-xl text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Cpu className={`w-3.5 h-3.5 ${generatingCode ? 'animate-spin' : ''}`} />
                  {pairingCode ? 'Regenerate Code' : 'Generate 6-Digit Code'}
                </button>
              </div>

              <div className="p-3 rounded-xl bg-white border border-slate-200">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block mb-1">6-Digit Pairing Code</span>
                  {pairingCode ? (
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xl font-black tracking-widest text-blue-700">{pairingCode.code}</span>
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-mono text-slate-500">{pairingTimeRemaining || '10:00'}</span>
                        <button
                          type="button"
                          onClick={handleCopyCode}
                          className="px-2 py-1 rounded-lg bg-blue-50 text-blue-700 text-[11px] font-bold inline-flex items-center gap-1 hover:bg-blue-100"
                        >
                          {copiedCode ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                          {copiedCode ? 'Copied' : 'Copy'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <span className="text-xs font-semibold text-slate-400">Click Generate Code above</span>
                  )}
              </div>

              {pairingCode ? (
                <div className="space-y-3 pt-1">
                  <div className="p-3.5 rounded-xl bg-blue-50/80 border border-blue-200 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-black text-blue-950">Option 1 — Instant Connect (Agent Already Installed)</div>
                        <div className="text-[11px] text-blue-800">
                          Sends the one-time pairing code securely to PrintNest Agent on this PC.
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleLaunchProtocolConnect}
                        className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black inline-flex items-center gap-1.5 shadow-xs"
                      >
                        <Play className="w-3.5 h-3.5" />
                        Connect Installed Agent Now
                      </button>
                    </div>
                    {connectTriggered && !isAgentConnected && (
                      <div className="text-[11px] font-semibold text-blue-900 bg-white/80 rounded-lg px-2.5 py-1.5 border border-blue-200 flex items-center gap-2">
                        <RefreshCw className="w-3.5 h-3.5 animate-spin text-blue-600 shrink-0" />
                        Waiting for PrintNest Agent confirmation and connection…
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="p-3.5 rounded-xl bg-white border border-dashed border-slate-300 text-xs text-slate-500">
                  Click <strong>Generate 6-Digit Code</strong> above, then choose <strong>Connect Installed Agent Now</strong> on the Windows PC.
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs pt-2 border-t border-slate-100">
            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/70">
              <span className="text-[10px] font-bold text-slate-400 uppercase block">Connection</span>
              <strong className={isAgentConnected ? 'text-emerald-700' : 'text-red-600'}>{isAgentConnected ? 'Authenticated' : 'Offline'}</strong>
            </div>
            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/70">
              <span className="text-[10px] font-bold text-slate-400 uppercase block">PC Name</span>
              <strong className="font-mono truncate block">{agentData?.device_name || '—'}</strong>
            </div>
            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/70">
              <span className="text-[10px] font-bold text-slate-400 uppercase block">Agent Version</span>
              <strong className="font-mono">{agentData?.connected ? `v${agentData?.version}` : (agentData?.version ? `v${agentData.version} (last seen)` : '—')}</strong>
            </div>
            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/70">
              <span className="text-[10px] font-bold text-slate-400 uppercase block">SumatraPDF</span>
              <strong className={isSumatraPass ? 'text-emerald-700' : 'text-amber-700'}>
                {isSumatraPass ? `Available (v${sumatraHealth?.version || '3.6.1'})` : (sumatraHealth?.status || (isAgentConnected ? 'Checking' : 'UNKNOWN'))}
              </strong>
            </div>
          </div>
        </div>
      )}

      {/* STEP 2: DETECT PRINTERS */}
      {activeStep === 2 && (
        <div className="p-6 rounded-3xl bg-white border border-slate-200 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-black text-slate-900">Step 2: Detect Windows Printers &amp; Xerox Queues</h3>
              <p className="text-xs text-slate-500">Physical devices and virtual software drivers are separated automatically. Refresh preserves all saved settings.</p>
            </div>
            <button
              type="button"
              onClick={handleRefreshPrinters}
              disabled={refreshingPrinters || !isAgentConnected}
              className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-40"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshingPrinters ? 'animate-spin text-blue-600' : ''}`} />
              Refresh Spooler
            </button>
          </div>

          {!isAgentConnected ? (
            <div className="p-6 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-800">
              Connect your Windows Print Agent in <strong>Step 1</strong> first to query live Windows printer queues.
            </div>
          ) : (
            <div className="space-y-4">
              <div>
                <div className="text-xs font-black uppercase tracking-wider text-slate-600 mb-2">
                  Physical Printers &amp; Xerox Copiers ({physicalPrinters.length})
                </div>
                {physicalPrinters.length === 0 ? (
                  <div className="p-4 rounded-2xl bg-red-50 border border-red-200 text-xs text-red-700">
                    No physical printers found in Windows Spooler. Connect your printer via USB/LAN and click Refresh Spooler.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {physicalPrinters.map((p) => (
                      <div key={p.name} className="p-3.5 rounded-2xl border border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-900 truncate">{p.name}</div>
                          <div className="text-[11px] text-slate-500 font-mono truncate">{p.manufacturer || 'Generic'} · {p.port_name || 'LOCAL'}</div>
                        </div>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                          p.is_online ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'
                        }`}>
                          {p.is_online ? 'Online' : 'Offline'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {virtualPrinters.length > 0 && (
                <div>
                  <div className="text-xs font-black uppercase tracking-wider text-slate-400 mb-2">
                    Virtual / Software Queues ({virtualPrinters.length}) — Excluded from customer physical default
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {virtualPrinters.map((p) => (
                      <div key={p.name} className="p-3 rounded-xl border border-slate-200 bg-slate-50/50 flex items-center justify-between text-xs text-slate-500">
                        <span className="truncate">{p.name}</span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-500">VIRTUAL</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* STEP 3: CONFIGURE PRINT DEVICES */}
      {activeStep === 3 && (
        <div className="p-6 rounded-3xl bg-white border border-slate-200 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-black text-slate-900">Step 3: Configure Print &amp; Xerox Devices</h3>
              <p className="text-xs text-slate-500">
                Active devices ({selectedPrinters.length}/{agentData?.printer_limit || 10}) receive customer orders automatically. You can activate/deactivate multiple machines whether currently Online or Offline; settings are always preserved.
              </p>
            </div>
            <button
              type="button"
              onClick={handleRefreshPrinters}
              disabled={refreshingPrinters || !isAgentConnected}
              className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-40"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshingPrinters ? 'animate-spin' : ''}`} />
              Refresh Spooler
            </button>
          </div>

          {physicalPrinters.length === 0 ? (
            <div className="p-6 rounded-2xl border border-dashed border-slate-300 bg-slate-50 text-center text-xs text-slate-500">
              No physical devices available yet. Complete Steps 1 &amp; 2 first.
            </div>
          ) : (
            <div className="space-y-4">
              {physicalPrinters.map((p) => {
                const isActive = selectedPrinters.includes(p.name);
                const isDefaultCustomerPrinter = selectedPrinter === p.name && isActive;
                const isTesting = testingPrinterName === p.name || (sendingTestPrint && selectedPrinter === p.name);
                const testResult = printerTestResults[p.name] || null;
                const isBlocked = Boolean(p.has_blocking_alert);
                const statusState = p.status?.state || (p.is_online ? 'idle' : 'offline');
                const trayList = (p.tray_records && p.tray_records.length > 0)
                  ? p.tray_records
                  : (p.trays || []).map((t, i) => ({ id: `t_${i}`, name: t, raw_name: t }));
                const savedTray = deviceConfigs[p.name]?.default_tray || '';

                return (
                  <div
                    key={p.name}
                    className={`rounded-2xl border transition-all overflow-hidden ${
                      isActive
                        ? 'border-blue-600 bg-white shadow-md ring-2 ring-blue-500/20'
                        : 'border-slate-200 bg-slate-100/60 opacity-90 hover:opacity-100'
                    }`}
                  >
                    <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="text-sm font-black text-slate-900">{p.name}</h4>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                            isActive ? 'bg-blue-600 text-white' : 'bg-slate-200 text-slate-600'
                          }`}>
                            {isActive ? 'Active for Orders' : 'Inactive'}
                          </span>
                          {isDefaultCustomerPrinter && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200 inline-flex items-center gap-1">
                              <Star className="w-3 h-3 fill-current" /> Primary Default
                            </span>
                          )}
                          {p.is_default && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-200">
                              Windows Default
                            </span>
                          )}
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 uppercase">
                            PHYSICAL
                          </span>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-50 text-sky-700 border border-sky-200">
                            {p.manufacturer || 'Generic'}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500 font-mono truncate">
                          Driver: {p.driver_name || 'Generic Driver'} · Port: {p.port_name || p.connection?.toUpperCase() || 'LOCAL'}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold ${
                          statusState === 'idle'
                            ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                            : (statusState === 'busy'
                              ? 'bg-amber-100 text-amber-800 border border-amber-200'
                              : 'bg-slate-200 text-slate-700 border border-slate-300')
                        }`}>
                          <span className={`w-2 h-2 rounded-full ${statusState === 'idle' ? 'bg-emerald-500' : (statusState === 'busy' ? 'bg-amber-500' : 'bg-slate-500')}`} />
                          {statusState === 'idle' ? 'Online' : (statusState === 'busy' ? 'Busy' : 'Offline')}
                        </span>

                        <button
                          type="button"
                          disabled={savingPrinter}
                          onClick={() => togglePrinterSelection(p)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                            isActive
                              ? 'bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100'
                              : 'bg-white border-slate-300 text-slate-700 hover:border-blue-500 hover:text-blue-700'
                          }`}
                        >
                          {isActive ? 'Deactivate' : 'Activate'}
                        </button>
                      </div>
                    </div>

                    <div className="p-4 bg-slate-50/60 space-y-3 text-xs">
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                        <div className="p-2.5 bg-white rounded-xl border border-slate-200">
                          <span className="text-[10px] font-bold text-slate-400 uppercase block">Colour</span>
                          <strong className={p.supports_color ? 'text-blue-700' : 'text-slate-700'}>
                            {p.supports_color === true ? 'Color & B&W' : (p.supports_color === false ? 'Monochrome' : 'Unknown')}
                          </strong>
                        </div>
                        <div className="p-2.5 bg-white rounded-xl border border-slate-200">
                          <span className="text-[10px] font-bold text-slate-400 uppercase block">Duplex</span>
                          <strong className={p.supports_duplex ? 'text-purple-700' : 'text-slate-700'}>
                            {p.supports_duplex === true ? 'Two-Sided' : (p.supports_duplex === false ? 'Single-Sided' : 'Unknown')}
                          </strong>
                        </div>
                        <div className="p-2.5 bg-white rounded-xl border border-slate-200">
                          <span className="text-[10px] font-bold text-slate-400 uppercase block">Paper Trays</span>
                          <strong className="truncate block" title={trayList.map(t => t.raw_name).join(', ')}>
                            {trayList.length ? trayList.map(t => t.name).join(', ') : 'Auto Select'}
                          </strong>
                        </div>
                        <div className="p-2.5 bg-white rounded-xl border border-slate-200">
                          <span className="text-[10px] font-bold text-slate-400 uppercase block">Paper Sizes</span>
                          <strong className="truncate block" title={(p.paper_sizes || []).join(', ')}>
                            {(p.paper_sizes || []).slice(0, 3).join(', ') || 'Unknown'}
                          </strong>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-slate-200/80">
                        <div className="flex flex-wrap items-center gap-3">
                          <label className="inline-flex items-center gap-1.5">
                            <span className="text-slate-500 font-semibold">Role:</span>
                            <select
                              value={deviceTypes[p.name] || p.device_type || 'printer'}
                              onChange={(e) => handleDeviceTypeChange(p.name, e.target.value)}
                              className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-bold text-slate-800"
                            >
                              <option value="printer">General Printer</option>
                              <option value="xerox">High-Speed Xerox</option>
                            </select>
                          </label>

                          {trayList.length > 0 && (
                            <label className="inline-flex items-center gap-1.5">
                              <span className="text-slate-500 font-semibold">Default Tray:</span>
                              <select
                                value={savedTray}
                                onChange={(e) => handleDefaultTrayChange(p.name, e.target.value)}
                                className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-bold text-slate-800"
                              >
                                <option value="">Auto Select</option>
                                {trayList.map(t => (
                                  <option key={t.raw_name} value={t.raw_name}>{t.name} ({t.raw_name})</option>
                                ))}
                              </select>
                            </label>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {isActive && !isDefaultCustomerPrinter && (
                            <button
                              type="button"
                              onClick={() => handleSetDefaultPrinter(p.name)}
                              className="px-2.5 py-1.5 rounded-xl border border-emerald-300 bg-emerald-50 text-emerald-800 text-xs font-bold hover:bg-emerald-100"
                            >
                              Set Default
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setActiveCapabilitiesModal(p)}
                            className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1"
                          >
                            <Sliders className="w-3.5 h-3.5" />
                            Capabilities
                          </button>
                          <button
                            type="button"
                            onClick={() => handleTestPrint(p.name)}
                            disabled={isTesting || !p.is_online || isBlocked}
                            className="px-3 py-1.5 rounded-xl font-bold text-xs text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-40 inline-flex items-center gap-1"
                          >
                            {isTesting ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                            Test Print
                          </button>
                        </div>
                      </div>

                      {testResult && (
                        <div className={`p-2.5 rounded-xl text-xs border flex items-center justify-between ${
                          testResult.status === 'ready'
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : (testResult.status === 'submitted'
                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                              : (testResult.status === 'spooling'
                                ? 'bg-blue-50 text-blue-800 border-blue-200'
                                : 'bg-red-50 text-red-800 border-red-200'))
                        }`}>
                          <span>
                            {testResult.status === 'ready' && `Spooler accepted test job ${testResult.job_id} (physical output unverified).`}
                            {testResult.status === 'submitted' && `Submitted test job ${testResult.job_id} to spooler.`}
                            {testResult.status === 'spooling' && `Spooling test page to ${p.name}...`}
                            {testResult.status === 'failed' && `Test Print Failed: ${testResult.error_message}`}
                          </span>
                          <span className="font-mono text-[10px]">{testResult.timestamp ? new Date(testResult.timestamp).toLocaleTimeString() : ''}</span>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}

              {virtualPrinters.length > 0 && (
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => setShowVirtualPrinters(v => !v)}
                    className="text-xs font-bold text-slate-500 hover:text-slate-800 inline-flex items-center gap-1"
                  >
                    {showVirtualPrinters ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    {showVirtualPrinters ? 'Hide' : 'Show'} Virtual Printers ({virtualPrinters.length})
                  </button>
                  {showVirtualPrinters && (
                    <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {virtualPrinters.map(vp => (
                        <div key={vp.name} className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-500 flex items-center justify-between">
                          <span className="truncate">{vp.name}</span>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-200 text-slate-600">Virtual (Blocked for Orders)</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* STEP 4: TEST AND GO LIVE */}
      {activeStep === 4 && (
        <div className="p-6 rounded-3xl bg-white border border-slate-200 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-black text-slate-900">Step 4: End-to-End Verification &amp; Go Live</h3>
              <p className="text-xs text-slate-500">Every mandatory hardware &amp; SumatraPDF check must pass before the station can be marked ready.</p>
            </div>
            <span className={`px-3 py-1 rounded-full text-xs font-black ${
              step4Complete ? 'bg-emerald-100 text-emerald-800 border border-emerald-200' : 'bg-red-100 text-red-800 border border-red-200'
            }`}>
              {step4Complete ? 'READY FOR ORDERS' : 'INCOMPLETE'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
              <div className="font-bold text-slate-800 flex items-center justify-between">
                <span>1. SumatraPDF Executable &amp; PDF Probe</span>
                <span className={isSumatraPass ? 'text-emerald-700 font-black' : 'text-red-600 font-black'}>
                  {sumatraHealth?.status || 'UNKNOWN'}
                </span>
              </div>
              <p className="text-[11px] text-slate-600 break-all">
                {isSumatraPass ? `v${sumatraHealth.version} verified at ${sumatraHealth.executablePath}` : (sumatraHealth?.error || 'Waiting for SumatraPDF health check')}
              </p>
            </div>

            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
              <div className="font-bold text-slate-800 flex items-center justify-between">
                <span>2. Physical Printer &amp; Spooler Test</span>
                <span className={hasVerifiedTestPrint ? 'text-emerald-700 font-black' : 'text-amber-700 font-black'}>
                  {hasVerifiedTestPrint ? 'PASS' : 'PENDING'}
                </span>
              </div>
              <p className="text-[11px] text-slate-600">
                {hasVerifiedTestPrint ? 'Windows Spooler accepted & cleared diagnostic PDF.' : 'Send a Test Print to an active physical printer below.'}
              </p>
            </div>
          </div>

          {onlineActivePhysical.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {onlineActivePhysical.map(p => {
                const res = printerTestResults[p.name];
                const isTesting = testingPrinterName === p.name;
                return (
                  <div key={p.name} className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 truncate">{p.name}</div>
                      <div className="text-[11px] text-slate-500">
                        {res?.status === 'ready' ? 'Spooler Verified (check paper at desk)' : (res?.status === 'failed' ? `Failed: ${res.error_message}` : 'Not tested yet')}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={isTesting}
                      onClick={() => handleTestPrint(p.name)}
                      className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shrink-0"
                    >
                      {isTesting ? 'Testing...' : 'Send Test PDF'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {step4Complete ? (
            <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs space-y-1">
              <div className="font-black text-sm flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-emerald-600" />
                Setup completed — Ready to receive orders
              </div>
              <p className="text-emerald-800">
                Agent connection, SumatraPDF executable validation, physical printer queue, and Windows Spooler test print are all verified.
              </p>
            </div>
          ) : (
            <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs space-y-1.5">
              <div className="font-bold">Setup is not complete yet. Resolve these items:</div>
              <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
                {missingStepsSummary.map((reason, idx) => <li key={idx}>{reason}</li>)}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* Wizard Next / Back Footer */}
      <div className="flex items-center justify-between pt-1">
        <button
          type="button"
          disabled={activeStep === 1}
          onClick={() => setActiveStep(s => Math.max(1, s - 1))}
          className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 inline-flex items-center gap-1.5 disabled:opacity-40"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back
        </button>

        <div className="flex items-center gap-2">
          {isAgentInstalled && (
            <button
              type="button"
              onClick={handleRevokeAgent}
              disabled={revokingAgent}
              className="px-3 py-2 rounded-xl text-xs font-bold text-red-600 hover:bg-red-50 inline-flex items-center gap-1"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Revoke Pairing
            </button>
          )}
          <button
            type="button"
            disabled={activeStep === 4}
            onClick={() => setActiveStep(s => Math.min(4, s + 1))}
            className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-40"
          >
            Next Step
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Capabilities Modal */}
      {activeCapabilitiesModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 max-w-xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">{activeCapabilitiesModal.name}</h3>
                <p className="text-xs text-slate-500 font-mono">
                  {activeCapabilitiesModal.manufacturer} · {activeCapabilitiesModal.driver_name || 'Generic Driver'}
                </p>
              </div>
              <button type="button" onClick={() => setActiveCapabilitiesModal(null)} className="p-1 text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                <span className="font-bold text-slate-500 uppercase text-[10px] block">Colour Modes</span>
                <strong>{activeCapabilitiesModal.supports_color === true ? 'Color & B&W' : (activeCapabilitiesModal.supports_color === false ? 'Monochrome Only' : 'Unknown')}</strong>
              </div>
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                <span className="font-bold text-slate-500 uppercase text-[10px] block">Duplex (Two-Sided)</span>
                <strong>{activeCapabilitiesModal.supports_duplex === true ? 'Long & Short Edge Duplex' : (activeCapabilitiesModal.supports_duplex === false ? 'Single-Sided Only' : 'Unknown')}</strong>
              </div>
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                <span className="font-bold text-slate-500 uppercase text-[10px] block">Driver Paper Sizes</span>
                <strong>{(activeCapabilitiesModal.paper_sizes || []).join(', ') || 'Unknown'}</strong>
              </div>
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                <span className="font-bold text-slate-500 uppercase text-[10px] block">Driver Trays</span>
                <strong>{(activeCapabilitiesModal.tray_records || []).map(t => t.raw_name).join(', ') || (activeCapabilitiesModal.trays || []).join(', ') || 'Auto Select'}</strong>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Offline Troubleshooting */}
      <div>
        <button
          type="button"
          onClick={() => setShowTroubleshooting(v => !v)}
          className="w-full flex items-center justify-between p-3 rounded-2xl bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50"
        >
          <span className="flex items-center gap-2">
            <HelpCircle className="w-4 h-4 text-blue-600" />
            Troubleshooting Guidance
          </span>
          {showTroubleshooting ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </button>
        {showTroubleshooting && (
          <div className="p-4 bg-white rounded-b-2xl border-x border-b border-slate-200 text-xs text-slate-600 space-y-1.5">
            <p><b>1.</b> Ensure PrintNest Agent is running on the shop counter Windows PC.</p>
            <p><b>2.</b> Check the <b>Diagnostics &amp; Console</b> tab to verify SumatraPDF 3.6.1 health check = PASS.</p>
            <p><b>3.</b> Make sure your physical printer is not set to &quot;Use Printer Offline&quot; in Windows.</p>
          </div>
        )}
      </div>
    </div>
  );
}
