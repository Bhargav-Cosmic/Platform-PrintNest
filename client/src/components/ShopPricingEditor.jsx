import React, { useState, useMemo } from 'react';
import {
  Printer, Copy, Check, RefreshCw, Sparkles, Calculator, ShieldCheck, Layers, ArrowRight
} from 'lucide-react';

const NUP_OPTIONS = [1, 2, 3, 4, 6, 8, 9, 16];

function PriceStepperCard({
  label,
  hint,
  value,
  onChange,
  accent = 'blue'
}) {
  const numericVal = Number.isFinite(Number(value)) ? Number(value) : 0;
  const ringCls = accent === 'violet'
    ? 'focus-within:border-violet-500 focus-within:ring-2 focus-within:ring-violet-100'
    : 'focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-100';

  const adjust = (delta) => {
    const next = Math.max(0, Math.round((numericVal + delta) * 100) / 100);
    onChange(next);
  };

  return (
    <div className="p-4 rounded-2xl bg-slate-50/90 border border-slate-200/90 space-y-2.5 transition hover:border-slate-300">
      <div className="flex items-start justify-between gap-2">
        <div>
          <span className="text-sm font-black text-slate-900 block">{label}</span>
          {hint && <span className="text-xs text-slate-500 block mt-0.5">{hint}</span>}
        </div>
        <span className="text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-500">
          per sheet
        </span>
      </div>

      <div className={`flex items-center justify-between gap-2 rounded-xl bg-white border border-slate-200 px-3 py-2 transition ${ringCls}`}>
        <button
          type="button"
          onClick={() => adjust(-0.5)}
          aria-label={`Decrease ${label}`}
          className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-black text-base flex items-center justify-center transition"
        >
          -
        </button>

        <div className="flex items-baseline justify-center gap-1 flex-1 min-w-0">
          <span className="text-lg font-black text-slate-400">₹</span>
          <input
            type="number"
            min="0"
            step="0.5"
            value={numericVal}
            onChange={(e) => {
              const raw = e.target.value;
              onChange(raw === '' ? 0 : Math.max(0, Number(raw)));
            }}
            className="w-20 text-center bg-transparent font-mono font-black text-2xl text-slate-900 focus:outline-none"
          />
        </div>

        <button
          type="button"
          onClick={() => adjust(0.5)}
          aria-label={`Increase ${label}`}
          className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-black text-base flex items-center justify-center transition"
        >
          +
        </button>
      </div>
    </div>
  );
}

export default function ShopPricingEditor({
  pricingData,
  setPricingData,
  authHeaders,
  currentShopId,
  showToast,
  setAdminError
}) {
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  // Live quote simulator state
  const [simDevice, setSimDevice] = useState('printer');
  const [simColor, setSimColor] = useState('bw');
  const [simSide, setSimSide] = useState('single');
  const [simPages, setSimPages] = useState(4);
  const [simNup, setSimNup] = useState(1);

  const p = pricingData?.pricing || {};

  // Clean canonical values directly matching user specification
  const printerBwSingle = Number(p.sides?.printer?.bw?.single ?? p.services?.printer_base ?? 3);
  const printerBwDouble = Number(p.sides?.printer?.bw?.double_long ?? printerBwSingle ?? 3);
  const printerColorSingle = Number(p.sides?.printer?.color?.single ?? p.color_single ?? 10);
  const printerColorDouble = Number(p.sides?.printer?.color?.double_long ?? printerColorSingle ?? 10);

  const xeroxBwSingle = Number(p.sides?.xerox?.bw?.single ?? p.services?.xerox_base ?? p.bw_single ?? 2);
  const xeroxBwDouble = Number(p.sides?.xerox?.bw?.double_long ?? xeroxBwSingle ?? 2);

  const buildUpdatedPayload = (nextRates) => {
    const pbS = nextRates.printerBwSingle ?? printerBwSingle;
    const pbD = nextRates.printerBwDouble ?? printerBwDouble;
    const pcS = nextRates.printerColorSingle ?? printerColorSingle;
    const pcD = nextRates.printerColorDouble ?? printerColorDouble;
    const xbS = nextRates.xeroxBwSingle ?? xeroxBwSingle;
    const xbD = nextRates.xeroxBwDouble ?? xeroxBwDouble;

    return {
      ...p,
      bw_single: xbS,
      bw_double: xbD,
      color_single: pcS,
      color_double: pcD,
      min_order_amount: 0,
      custom_margins_fee: 0,
      custom_scaling_fee: 0,
      services: {
        xerox_base: xbS,
        printer_base: pbS,
        min_order_amount: 0,
        service_charge: 0
      },
      sides: {
        printer: {
          bw: { single: pbS, double_long: pbD, double_short: pbD },
          color: { single: pcS, double_long: pcD, double_short: pcD }
        },
        xerox: {
          bw: { single: xbS, double_long: xbD, double_short: xbD },
          color: { single: pcS, double_long: pcD, double_short: pcD }
        }
      },
      paper_sizes: { A4: 0, A3: 0, A5: 0, Legal: 0, Letter: 0 },
      paper_types: { plain: 0, bond: 0, glossy: 0, cardstock: 0 },
      nup_discounts: { 1: 0, 2: 0, 3: 0, 4: 0, 6: 0, 8: 0, 9: 0, 16: 0 },
      volume_discounts: []
    };
  };

  const applyRatePatch = (patch) => {
    setPricingData({
      ...pricingData,
      pricing: buildUpdatedPayload(patch)
    });
  };

  const handleSave = async (overridePricing = null) => {
    setSaving(true);
    setAdminError('');
    try {
      const payloadToSave = overridePricing || buildUpdatedPayload({});
      const res = await fetch('/api/admin/pricing', {
        method: 'PUT',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ pricing: payloadToSave })
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.message || 'Could not save pricing rates.');
      }
      setPricingData(json.data);
      showToast(`Shop pricing saved cleanly! (Rate Card v${json.data.version})`);
    } catch (err) {
      setAdminError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleResetRecommended = () => {
    const clean = buildUpdatedPayload({
      printerBwSingle: 3,
      printerBwDouble: 3,
      printerColorSingle: 10,
      printerColorDouble: 10,
      xeroxBwSingle: 2,
      xeroxBwDouble: 2
    });
    setPricingData({ ...pricingData, pricing: clean });
    showToast('Loaded standard rates (Printer ₹3 / ₹10, Xerox ₹2). Click Save Pricing to apply.');
  };

  const handleReload = async () => {
    setRefreshing(true);
    setAdminError('');
    try {
      const res = await fetch('/api/admin/pricing', { headers: authHeaders });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message || 'Could not reload pricing.');
      setPricingData(json.data);
      showToast('Pricing reloaded from server.');
    } catch (err) {
      setAdminError(err.message);
    } finally {
      setRefreshing(false);
    }
  };

  const simQuote = useMemo(() => {
    const isDuplex = simSide === 'double';
    const effectiveColor = simDevice === 'xerox' ? 'bw' : simColor;
    const unitRate = simDevice === 'xerox'
      ? (isDuplex ? xeroxBwDouble : xeroxBwSingle)
      : (effectiveColor === 'color'
        ? (isDuplex ? printerColorDouble : printerColorSingle)
        : (isDuplex ? printerBwDouble : printerBwSingle));
    const facesPerSheet = simNup * (isDuplex ? 2 : 1);
    const sheets = Math.max(1, Math.ceil((Number(simPages) || 1) / facesPerSheet));
    const total = Math.round(sheets * unitRate * 100) / 100;
    return { effectiveColor, unitRate, facesPerSheet, sheets, total };
  }, [simDevice, simColor, simSide, simPages, simNup, printerBwSingle, printerBwDouble, printerColorSingle, printerColorDouble, xeroxBwSingle, xeroxBwDouble]);

  return (
    <div className="space-y-6 max-w-5xl">
      {/* Header Banner */}
      <div className="p-6 rounded-3xl bg-gradient-to-br from-slate-900 via-slate-800 to-blue-950 text-white shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-white/10 text-blue-200 border border-white/15">
                <Sparkles className="w-3.5 h-3.5" /> Clean Shop Rate Card
              </span>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-500/20 text-emerald-200 border border-emerald-400/30">
                Rate Card v{pricingData?.version || 1}
              </span>
            </div>
            <h3 className="text-xl sm:text-2xl font-black tracking-tight">Printer &amp; Xerox A4 Rates</h3>
            <p className="text-sm text-slate-300 max-w-2xl">
              Simple, transparent per-sheet rates for this shop. Multi-page N-up layouts (1, 2, 3, 4, 6, 8, 9, 16 per sheet) calculate automatically using the exact same per-sheet rate.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleResetRecommended}
              className="px-3.5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold border border-white/15 transition"
            >
              Reset Defaults (₹3 / ₹10 / ₹2)
            </button>
            <button
              type="button"
              disabled={saving || refreshing}
              onClick={handleReload}
              className="px-3.5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold border border-white/15 inline-flex items-center gap-1.5 transition"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Reload
            </button>
            <button
              type="button"
              id="btn-save-pricing"
              disabled={saving}
              onClick={() => handleSave()}
              className="px-5 py-2.5 rounded-xl bg-blue-500 hover:bg-blue-400 text-white text-sm font-black shadow-md inline-flex items-center gap-1.5 transition disabled:opacity-60"
            >
              {saving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
              {saving ? 'Saving Rates…' : 'Save Pricing'}
            </button>
          </div>
        </div>
      </div>

      {/* Main 2-Card Layout: Printer Devices | Xerox Devices */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Card 1: Printer Devices */}
        <div className="lg:col-span-7 p-6 rounded-3xl bg-white border border-slate-200 shadow-xs space-y-5">
          <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-blue-50 text-blue-600 border border-blue-100 flex items-center justify-center shrink-0">
                <Printer className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-base font-black text-slate-900">Printer Devices</h4>
                <p className="text-xs text-slate-500">A4 Digital Print · Black &amp; White and Color rates</p>
              </div>
            </div>
            <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
              A4 Print
            </span>
          </div>

          {/* A4 Black & White */}
          <div className="space-y-2.5">
            <div className="flex items-center gap-2">
              <span className="w-3 h-3 rounded-full bg-slate-800 inline-block" />
              <span className="text-sm font-black text-slate-800">A4 Black &amp; White</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <PriceStepperCard
                label="Single Sided"
                hint="Front page only (default ₹3)"
                value={printerBwSingle}
                onChange={(v) => applyRatePatch({ printerBwSingle: v })}
              />
              <PriceStepperCard
                label="Double Sided"
                hint="Front & back duplex (default ₹3)"
                value={printerBwDouble}
                onChange={(v) => applyRatePatch({ printerBwDouble: v })}
              />
            </div>
          </div>

          {/* A4 Color */}
          <div className="space-y-2.5 pt-2 border-t border-slate-100">
            <div className="flex items-center gap-2">
              <span className="w-3 h-3 rounded-full bg-gradient-to-tr from-cyan-500 via-pink-500 to-amber-400 inline-block" />
              <span className="text-sm font-black text-slate-800">A4 Color</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <PriceStepperCard
                label="Single Sided"
                hint="Front page only (default ₹10)"
                value={printerColorSingle}
                onChange={(v) => applyRatePatch({ printerColorSingle: v })}
              />
              <PriceStepperCard
                label="Double Sided"
                hint="Front & back duplex (default ₹10)"
                value={printerColorDouble}
                onChange={(v) => applyRatePatch({ printerColorDouble: v })}
              />
            </div>
          </div>
        </div>

        {/* Card 2: Xerox Devices */}
        <div className="lg:col-span-5 p-6 rounded-3xl bg-white border border-slate-200 shadow-xs space-y-5 flex flex-col justify-between">
          <div className="space-y-5">
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-violet-50 text-violet-600 border border-violet-100 flex items-center justify-center shrink-0">
                  <Copy className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-base font-black text-slate-900">Xerox Device</h4>
                  <p className="text-xs text-slate-500">A4 Black &amp; White photocopy machine</p>
                </div>
              </div>
              <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-violet-50 text-violet-700 border border-violet-200">
                A4 Xerox
              </span>
            </div>

            <div className="space-y-3.5">
              <PriceStepperCard
                label="A4 Black & White — Single Sided"
                hint="One-side A4 photocopy (default ₹2)"
                value={xeroxBwSingle}
                accent="violet"
                onChange={(v) => applyRatePatch({ xeroxBwSingle: v })}
              />
              <PriceStepperCard
                label="A4 Black & White — Double Sided"
                hint="Front & back both sides (default ₹2)"
                value={xeroxBwDouble}
                accent="violet"
                onChange={(v) => applyRatePatch({ xeroxBwDouble: v })}
              />
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-violet-50/70 border border-violet-200/80 text-xs text-violet-950 space-y-1">
            <div className="font-black flex items-center gap-1.5">
              <Layers className="w-4 h-4 text-violet-600" />
              N-Up (Pages Per Sheet) Billing Rule
            </div>
            <p className="text-violet-800/90 leading-relaxed">
              Whether a customer selects <strong>1, 2, 3, 4, 6, 8, 9, or 16 pages per sheet</strong>, billing simply counts the physical printed sheets at these exact rates — no extra discounts or complex surcharges.
            </p>
          </div>
        </div>
      </div>

      {/* Live Quote Check Simulator */}
      <div className="p-6 rounded-3xl bg-white border border-slate-200 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Calculator className="w-5 h-5 text-blue-600" />
            <div>
              <h4 className="text-sm font-black text-slate-900">Live Customer Price Preview</h4>
              <p className="text-xs text-slate-500">Test how customer settings calculate for this shop before saving.</p>
            </div>
          </div>
          <span className="text-xs font-mono text-slate-500 flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            Shop ID: <strong className="text-slate-800">{currentShopId}</strong>
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
          <div className="md:col-span-8 grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <span className="text-[11px] font-bold text-slate-500 uppercase block mb-1">Device</span>
              <div className="flex rounded-xl bg-slate-100 p-1">
                {[['printer', 'Printer'], ['xerox', 'Xerox']].map(([val, lbl]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setSimDevice(val)}
                    className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition ${simDevice === val ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'}`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="text-[11px] font-bold text-slate-500 uppercase block mb-1">Color</span>
              <div className="flex rounded-xl bg-slate-100 p-1">
                {[['bw', 'B&W'], ['color', 'Color']].map(([val, lbl]) => (
                  <button
                    key={val}
                    type="button"
                    disabled={simDevice === 'xerox' && val === 'color'}
                    onClick={() => setSimColor(val)}
                    className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition disabled:opacity-40 ${
                      (simDevice === 'xerox' ? 'bw' : simColor) === val ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="text-[11px] font-bold text-slate-500 uppercase block mb-1">Sides</span>
              <div className="flex rounded-xl bg-slate-100 p-1">
                {[['single', 'Single'], ['double', 'Double']].map(([val, lbl]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setSimSide(val)}
                    className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition ${simSide === val ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'}`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="text-[11px] font-bold text-slate-500 uppercase block mb-1">Document Pages</span>
              <input
                type="number"
                min="1"
                max="1000"
                value={simPages}
                onChange={(e) => setSimPages(Math.max(1, Number(e.target.value) || 1))}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm font-mono font-black text-slate-900"
              />
            </div>

            <div className="col-span-2 sm:col-span-4">
              <span className="text-[11px] font-bold text-slate-500 uppercase block mb-1">Pages Per Sheet (N-Up)</span>
              <div className="flex flex-wrap gap-1.5">
                {NUP_OPTIONS.map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setSimNup(n)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                      simNup === n
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {n}-up
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="md:col-span-4 p-5 rounded-2xl bg-gradient-to-br from-blue-50 to-indigo-50 border border-blue-200 flex flex-col justify-center">
            <span className="text-xs font-bold text-blue-700 uppercase">Customer Will Pay</span>
            <div className="text-3xl font-black font-mono text-slate-900 mt-1">₹{simQuote.total.toFixed(2)}</div>
            <p className="text-xs text-slate-600 mt-1.5 flex items-center gap-1 flex-wrap">
              <span>{simQuote.sheets} physical sheet{simQuote.sheets !== 1 ? 's' : ''}</span>
              <ArrowRight className="w-3 h-3 text-slate-400" />
              <span>× ₹{simQuote.unitRate} / sheet</span>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
